/**
 * The Python audit of the Security check (Phase 14.2; `scripts/audit-python-locks.js`): which locks it finds, what it asks
 * pip-audit, and that nothing but a whole and clean answer passes. No test reaches the network: pip-audit's answer is
 * played, in its own form (2.10.1, `--format json`).
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

interface Tool {
    audit(root: string, o: { run: (args: string[]) => { status: number | null; stdout: string }; today?: string }): string[];
    locksOf(files: readonly string[]): { locks: string[]; problems: string[] };
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { audit, locksOf } = require('../../scripts/audit-python-locks.js') as Tool;

const HASH = `--hash=sha256:${'a'.repeat(64)}`;
const LOCK = `# made by uv\nurllib3==1.26.4 \\\n    ${HASH} \\\n    ${HASH}\n    # via requests\ncolorama==0.4.6 ; sys_platform == 'win32' \\\n    ${HASH}\n`;
interface Finding {
    id: string;
    fix_versions: string[];
    aliases?: string[];
}
const BAD: Finding = { id: 'PYSEC-2021-108', fix_versions: ['1.26.5'], aliases: ['GHSA-q2q7-5pp4-w6pg', 'CVE-2021-33503'] };

let root: string;
let asked: string[][];
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-audited-'));
    asked = [];
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const checkout = (files: Record<string, string>) => {
    for (const [f, text] of Object.entries({ 'bridges/audit-ignored.json': '[]', ...files })) {
        fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
        fs.writeFileSync(path.join(root, f), text);
    }
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });
};
/** pip-audit, which knows the bad versions it is given. */
const knows = (vulns: Record<string, Finding[]> = {}) => (args: string[]) => {
    const text = fs.readFileSync(args[args.indexOf('--requirement') + 1]!, 'utf8');
    asked.push([...args.slice(0, -1).map((a) => (a.startsWith(os.tmpdir()) ? '<cache>' : a)), text]);
    const dependencies = text.trim().split('\n').map((l) => {
        const [name, version] = l.split(' ')[0]!.split('==');
        return { name, version, vulns: vulns[`${name}==${version}`] ?? [] };
    });
    return { status: dependencies.some((d) => d.vulns.length > 0) ? 1 : 0, stdout: JSON.stringify({ dependencies, fixes: [] }) };
};

it('finds every lock under bridges/ here, its own among them, and each .in has one', () => {
    const { locks, problems } = locksOf(repoRelativeFiles());
    expect(locks).toEqual(expect.arrayContaining(['bridges/audit.lock', 'bridges/blender/requirements.lock', 'bridges/checks.lock']));
    expect(problems).toEqual([]);
    expect(audit(REPO_ROOT, { run: knows() })).toEqual([]);
    expect(asked).toHaveLength(locks.length);
    expect(fs.readFileSync(path.join(REPO_ROOT, 'bridges/audit.lock'), 'utf8')).toMatch(/^pip-audit==2\.10\.1 \\$/m);
});

it('a lock of a new bridge with a known bad version fails, and names the package, the finding and the fix', () => {
    checkout({ 'bridges/new/requirements.lock': LOCK });
    expect(audit(root, { run: knows({ 'urllib3==1.26.4': [BAD, BAD] }) })).toEqual(['bridges/new/requirements.lock: urllib3 1.26.4: PYSEC-2021-108, fixed in 1.26.5']);
    // and what is only for another system is asked about too: the copy has no marker
    expect(audit(root, { run: knows({ 'colorama==0.4.6': [{ id: 'PYSEC-1', fix_versions: [] }] }) })).toEqual(['bridges/new/requirements.lock: colorama 0.4.6: PYSEC-1, no fix yet']);
    expect(asked[0]!.slice(0, -1)).toEqual(['--strict', '--require-hashes', '--disable-pip', '--progress-spinner', 'off', '--format', 'json', '--cache-dir', '<cache>', '--requirement']);
    expect(asked[0]!.at(-1)).toBe(`urllib3==1.26.4 ${HASH} ${HASH}\ncolorama==0.4.6 ${HASH}\n`);
});

it('two versions of one package, each for a system, are both asked about', () => {
    checkout({ 'bridges/new/requirements.lock': `numpy==1.0 ; sys_platform == 'win32' \\\n    ${HASH}\nnumpy==2.0 ; sys_platform != 'win32' \\\n    ${HASH}\n` });
    expect(audit(root, { run: knows({ 'numpy==2.0': [BAD] }) })).toEqual(['bridges/new/requirements.lock: numpy 2.0: PYSEC-2021-108, fixed in 1.26.5']);
    expect(asked.map((a) => a.at(-1))).toEqual([`numpy==1.0 ${HASH}\n`, `numpy==2.0 ${HASH}\n`]);
});

it.each<[string, Record<string, string>, RegExp]>([
    ['no lock at all', { 'bridges/x/README.md': '' }, /no package lock was found/],
    ['a list with no lock', { 'bridges/x/requirements.in': 'numpy', 'bridges/y.lock': LOCK }, /requirements\.in: has no lock beside it/],
    ['a list in another form', { 'bridges/x/requirements-dev.txt': 'numpy', 'bridges/y.lock': LOCK }, /requirements-dev\.txt: a list of packages that is no lock/],
    ['a package with no hash', { 'bridges/y.lock': 'numpy==1.0\n' }, /numpy has no hash/],
    ['a package at no one version', { 'bridges/y.lock': `numpy>=1.0 \\\n    ${HASH}\n` }, /y\.lock:1: not a package at one version/],
    ['a package from an address', { 'bridges/y.lock': `x @ https://example.com/x.whl \\\n    ${HASH}\n` }, /y\.lock:1: not a package/],
    ['another file taken in', { 'bridges/y.lock': '-r other.txt\n' }, /y\.lock:1: not a package/],
    ['a lock in another form', { 'bridges/uv.lock': 'version = 1\n' }, /uv\.lock:1: not a package/],
    ['an empty lock', { 'bridges/y.lock': '# nothing\n' }, /y\.lock: holds no package/],
])('%s fails', (_, files, said) => {
    checkout(files);
    expect(audit(root, { run: knows() })).toEqual([expect.stringMatching(said)]);
});

it.each<[string, { status: number | null; stdout: string }, RegExp]>([
    ['an outage of the advisories', { status: 1, stdout: '' }, /gave no answer/],
    ['a program that did not start', { status: null, stdout: '' }, /gave no answer/],
    ['an answer that leaves a package out', { status: 0, stdout: JSON.stringify({ dependencies: [{ name: 'urllib3', version: '1.26.4', vulns: [] }] }) }, /colorama 0\.4\.6: not audited/],
    ['a package that was skipped', { status: 0, stdout: JSON.stringify({ dependencies: [{ name: 'urllib3', version: '1.26.4', vulns: [] }, { name: 'colorama', version: '0.4.6', skip_reason: 'not found' }] }) }, /colorama 0\.4\.6: not audited/],
    ['a clean answer that ended badly', { status: 2, stdout: JSON.stringify({ dependencies: [{ name: 'urllib3', version: '1.26.4', vulns: [] }, { name: 'colorama', version: '0.4.6', vulns: [] }] }) }, /ended with 2/],
])('%s fails', (_, answer, said) => {
    checkout({ 'bridges/y.lock': LOCK });
    expect(audit(root, { run: () => answer })).toEqual([expect.stringMatching(said)]);
});

it('a finding is ignored with a reason until a day, and not a day longer', () => {
    const entry = { id: BAD.id, package: 'urllib3', reason: 'No fix yet; the bridge opens no connection.', until: '2027-01-31' };
    const at = (list: unknown, today: string) => {
        checkout({ 'bridges/y.lock': LOCK, 'bridges/audit-ignored.json': typeof list === 'string' ? list : JSON.stringify(list) });
        return audit(root, { run: knows({ 'urllib3==1.26.4': [BAD] }), today });
    };
    expect(at([entry], '2027-01-31')).toEqual([]);
    expect(at([{ ...entry, id: 'CVE-2021-33503' }], '2027-01-31')).toEqual([]);
    // the package it names, and no other: the same finding elsewhere was never looked at
    expect(at([{ ...entry, package: 'colorama' }], '2027-01-31')).toEqual([expect.stringContaining(`urllib3 1.26.4: ${BAD.id}`)]);
    expect(at([entry], '2027-02-01')).toEqual([expect.stringContaining('was ignored until 2027-01-31, which is past'), expect.stringContaining(BAD.id)]);
    for (const bad of [{ ...entry, reason: ' ' }, { ...entry, until: 'later' }, { id: entry.id, package: 'urllib3', reason: 'x' }, { ...entry, id: '--help' }, null])
        expect(at([bad], '2026-12-29')).toEqual([expect.stringContaining('must say exactly id, package, reason and until'), expect.stringContaining(BAD.id)]);
    expect(at('{}', '2026-12-29')[0]).toContain('not a list');
});
