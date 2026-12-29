'use strict';
/**
 * THE PYTHON AUDIT (Phase 14.2; the Security job of ci.yml): does a package of any lock under `bridges/` have a known
 * vulnerability? `pip-audit` answers, from PyPI's advisories; it is installed from a lock of its own
 * (`bridges/audit.lock`), and that lock is asked about too.
 *
 *   node scripts/audit-python-locks.js
 *
 * - THE LOCKS ARE FOUND, never listed: every tracked `*.lock` under `bridges/`. None at all is a failure. So is a list of
 *   Python packages in another form, or one with no lock: it would be left out in silence.
 * - EVERY PACKAGE OF A LOCK IS ASKED ABOUT, those for another system too. pip-audit leaves out what a marker
 *   (`; sys_platform == 'win32'`) says is not for the computer it runs on, so it is handed copies with no markers, and
 *   its answer is compared with the lock, package by package.
 * - NOTHING THAT IS AUDITED IS INSTALLED OR RUN (`--require-hashes --disable-pip`).
 * - It fails on any finding, and when the advisories cannot be read: no answer is not a good answer.
 * - A finding with no fix is IGNORED ONLY in `bridges/audit-ignored.json`: `[{ "id", "package", "reason", "until" }]`. After
 *   the day `until` the entry itself fails, whatever is found. It lets that finding pass for that package alone: the same
 *   finding in another package is a new one.
 *
 * What Blender brings along in its own Python is not in a lock of ours, and is not read.
 *
 * CommonJS with no dependencies, as `check-lock.js` is; `tests/unit/audit-python-locks.test.ts` requires it.
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const IGNORED = 'bridges/audit-ignored.json';
const OTHER_FORMS = /(?:^|\/)(?:requirements[^/]*\.txt|constraints[^/]*\.txt|Pipfile|pylock[^/]*\.toml|setup\.py|setup\.cfg|environment\.ya?ml)$/i;
const PIP_AUDIT = ['--strict', '--require-hashes', '--disable-pip', '--progress-spinner', 'off', '--format', 'json'];

/** One name in the form the package index compares. */
const canonical = (name) => name.toLowerCase().replace(/[-_.]+/g, '-');

/** The locks among a repository's files, and what stands under `bridges/` that nobody could audit. */
function locksOf(files) {
    const under = files.filter((f) => f.startsWith('bridges/'));
    const locks = under.filter((f) => f.endsWith('.lock')).sort();
    const problems = under.filter((f) => OTHER_FORMS.test(f)).map((f) => `${f}: a list of packages that is no lock with hashes`);
    for (const f of under) if (f.endsWith('.in') && !locks.includes(f.replace(/\.in$/, '.lock'))) problems.push(`${f}: has no lock beside it`);
    if (locks.length === 0) problems.push('no package lock was found under bridges/');
    return { locks, problems };
}

/** A lock's packages, each with its hashes. Throws on a line it does not know: a package may be written in it. */
function packagesOf(text, file) {
    const out = [];
    for (const [i, line] of text.split(/\r?\n/).entries()) {
        if (/^\s*(?:#.*)?$/.test(line)) continue;
        const hash = /^\s+--hash=(sha256:[0-9a-f]{64})\s*\\?$/.exec(line);
        if (hash && out.length > 0) {
            out[out.length - 1].hashes.push(hash[1]);
            continue;
        }
        const pinned = /^([A-Za-z0-9][A-Za-z0-9._-]*)==([A-Za-z0-9.!+_-]+)\s*(?:;[^\\#]*)?\\?$/.exec(line);
        if (!pinned) throw new Error(`${file}:${i + 1}: not a package at one version, and not a hash`);
        out.push({ name: canonical(pinned[1]), version: pinned[2], hashes: [] });
    }
    if (out.length === 0) throw new Error(`${file}: holds no package`);
    const bare = out.find((p) => p.hashes.length === 0);
    if (bare) throw new Error(`${file}: ${bare.name} has no hash`);
    return out;
}

/** A lock's packages in the lots pip-audit is asked about: none twice in one (a lock may hold two versions for two systems). */
function lotsOf(packages) {
    const seen = new Map();
    const lots = [];
    for (const p of packages) {
        const nth = seen.get(p.name) ?? 0;
        seen.set(p.name, nth + 1);
        (lots[nth] ??= []).push(p);
    }
    return lots;
}
/** A lot as the file pip-audit reads: no markers. */
const fileOf = (lot) => lot.map((p) => `${p.name}==${p.version} ${p.hashes.map((h) => `--hash=${h}`).join(' ')}\n`).join('');

/** What is ignored today, and what is wrong with the file. */
function ignoredOf(text, today) {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const problems = [];
    let list;
    try {
        list = JSON.parse(text);
    } catch {
        list = null;
    }
    if (!Array.isArray(list)) return { entries: [], problems: [`${IGNORED}: not a list`] };
    const entries = [];
    list.forEach((e, i) => {
        const said = (key) => e !== null && typeof e === 'object' && typeof e[key] === 'string' && e[key].trim() !== '';
        const whole = ['id', 'package', 'reason', 'until'].every(said) && Object.keys(e).length === 4;
        if (!whole || !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(e.id) || !day.test(e.until) || Number.isNaN(Date.parse(e.until))) problems.push(`${IGNORED}: entry ${i + 1} must say exactly id, package, reason and until (a day, 2027-01-31)`);
        else if (e.until < today) problems.push(`${IGNORED}: ${e.id} (${e.package}) was ignored until ${e.until}, which is past`);
        else entries.push({ id: e.id, package: canonical(e.package) });
    });
    return { entries, problems };
}

/** What pip-audit's answer says about the packages it was asked about: every finding nobody ignored, and every package it left out. */
function judge(packages, status, stdout, ignored) {
    let said;
    try {
        said = JSON.parse(stdout).dependencies;
    } catch {
        said = null;
    }
    if (!Array.isArray(said)) return ['pip-audit gave no answer: the advisories could not be read, or the lock could not'];
    const answered = new Map(said.map((d) => [`${canonical(String(d.name))}==${d.version}`, d]));
    const problems = [];
    let passed = false;
    for (const p of packages) {
        const d = answered.get(`${p.name}==${p.version}`);
        if (!d || !Array.isArray(d.vulns)) problems.push(`${p.name} ${p.version}: not audited`);
        else for (const v of d.vulns) {
            // The same finding has a name in each list of advisories.
            if (ignored.some((e) => e.package === p.name && [v.id, ...(v.aliases ?? [])].includes(e.id))) passed = true;
            else problems.push(`${p.name} ${p.version}: ${v.id}${v.fix_versions?.length > 0 ? `, fixed in ${v.fix_versions.join(', ')}` : ', no fix yet'}`);
        }
    }
    // It ends with 1 for a finding, the ignored ones too.
    if (problems.length === 0 && status !== (passed ? 1 : 0)) problems.push(`pip-audit ended with ${status}`);
    // PyPI may name one finding twice.
    return [...new Set(problems)];
}

const runPipAudit = (args) => {
    const r = spawnSync('python', ['-I', '-m', 'pip_audit', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
    return { status: r.status, stdout: r.stdout ?? '' };
};

/** Audit a checkout. `run` starts pip-audit; the problems are what fails the check. */
function audit(root, { run = runPipAudit, today = new Date().toISOString().slice(0, 10), log = () => {} } = {}) {
    const files = execFileSync('git', ['ls-files', '-z', '--', 'bridges'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
    const { locks, problems } = locksOf(files);
    const ignored = ignoredOf(fs.readFileSync(path.join(root, IGNORED), 'utf8'), today);
    problems.push(...ignored.problems);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-audit-'));
    try {
        for (const lock of locks) {
            let packages;
            try {
                packages = packagesOf(fs.readFileSync(path.join(root, lock), 'utf8'), lock);
            } catch (err) {
                problems.push(err.message);
                continue;
            }
            const found = [];
            for (const [nth, lot] of lotsOf(packages).entries()) {
                const file = path.join(fs.mkdtempSync(path.join(dir, 'lot-')), `${nth}-${path.basename(lock)}`);
                fs.writeFileSync(file, fileOf(lot));
                const { status, stdout } = run([...PIP_AUDIT, '--cache-dir', path.join(dir, 'cache'), '--requirement', file]);
                found.push(...judge(lot, status, stdout, ignored.entries));
            }
            log(`${lock}: ${packages.length} packages, ${found.length === 0 ? 'no known vulnerability' : `${found.length} to look at`}`);
            problems.push(...found.map((f) => `${lock}: ${f}`));
        }
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    return problems;
}

module.exports = { audit, ignoredOf, judge, locksOf, packagesOf };

if (require.main === module) {
    const problems = audit(path.resolve(__dirname, '..'), { log: (line) => process.stdout.write(`${line}\n`) });
    for (const p of problems) process.stderr.write(`${p}\n`);
    process.exit(problems.length === 0 ? 0 : 1);
}
