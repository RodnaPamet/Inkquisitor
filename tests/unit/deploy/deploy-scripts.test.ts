/**
 * The deployment scripts (7.4, D47): deploy/apply.sh, deploy/check-drift.sh, the VM's two fixed lists and the backup
 * scripts. What is tested here is what can go wrong without a VM: a script that does not parse, a release that ships
 * less than the compose file mounts, an apply that skips its preflight or deploys a commit main never published, a
 * drift check that misses an edited host file, an env-file reader that executes what it reads. The scripts' VM half
 * is exercised by the VM apply workflow's preflight (docs/deployment.md).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';
import { EVIDENCE_DUMP_EXCLUDE, EVIDENCE_DUMP_PATTERN, EVIDENCE_TABLES, isEvidenceTable } from '@/lib/game/evidence/room';
import { REPO_ROOT } from '../../helpers/repo-files';

const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');
const SCRIPTS = [
    'deploy/apply.sh',
    'deploy/check-drift.sh',
    'deploy/vm-apply/remote.sh',
    'deploy/vm-check/remote.sh',
    'deploy/vm-check/check.sh',
    'deploy/backup/backup.sh',
    'deploy/backup/restore-drill.sh',
];
const DEPLOY_SET = read('deploy/deploy-set.txt')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

describe('the scripts', () => {
    it.each(SCRIPTS)('%s parses, and stops on the first error', (rel) => {
        const r = spawnSync('bash', ['-n', path.join(REPO_ROOT, rel)], { encoding: 'utf8' });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(read(rel)).toMatch(/^set -euo pipefail$/m);
    });

    it('the VM scripts never `source` a configuration file: a value is read, never executed', () => {
        for (const rel of SCRIPTS) expect([rel, /^\s*(source|\.)\s+\S+\.env\b/m.test(read(rel))]).toEqual([rel, false]);
        const dir = mkdtempSync(path.join(os.tmpdir(), 'config-value-'));
        const marker = path.join(dir, 'executed');
        const file = path.join(dir, 'backup.env');
        writeFileSync(file, `A=$(touch ${marker})\nB='two words'\n`);
        const probe = spawnSync('bash', ['-c', `source "${path.join(REPO_ROOT, 'deploy/backup/backup.sh')}"; config_value "$1" A; echo; config_value "$1" B`, 'probe', file], { encoding: 'utf8' });
        expect(existsSync(marker)).toBe(false);
        expect(probe.stdout).toBe(`$(touch ${marker})\ntwo words`);
    });
});

describe('the deploy set', () => {
    it('lists only files the repository holds', () => {
        for (const rel of DEPLOY_SET) expect([rel, spawnSync('git', ['ls-files', '--error-unmatch', rel], { cwd: REPO_ROOT }).status]).toEqual([rel, 0]);
    });

    it('holds every file the compose file mounts, and every script a release runs', () => {
        const mounted: string[] = [];
        const fromMountsDir: string[] = [];
        const services = ['deploy/docker-compose.prod.yml', 'deploy/docker-compose.mac.yml'].flatMap((f) => Object.values((parse(read(f), { merge: true }) as { services: Record<string, { volumes?: string[]; security_opt?: string[] }> }).services));
        for (const s of services) {
            for (const v of s.volumes ?? []) {
                if (v.startsWith('.')) mounted.push(path.posix.normalize(`deploy/${v.split(':')[0]}`));
                // A bind from the stable copies (remote.sh, stage_mounts): the path after the variable is the release's.
                const m = /^\$\{INKQUISITOR_MOUNTS_DIR:\?[^}]*\}\/([^:]+):/.exec(v);
                if (m) fromMountsDir.push(m[1]);
            }
            for (const o of s.security_opt ?? []) if (o.startsWith('seccomp=.')) mounted.push(path.posix.normalize(`deploy/${o.slice('seccomp='.length)}`));
        }
        expect(mounted.length + fromMountsDir.length).toBeGreaterThan(0);
        for (const m of [...mounted, ...fromMountsDir]) expect([m, DEPLOY_SET.some((p) => p === m || p.startsWith(`${m}/`))]).toEqual([m, true]);
        // What the host stages under <root>/<env>/mounts is exactly what those binds read: every file of each bound path.
        const staged = /^readonly MOUNTED_FILES=\(([^)]*)\)$/m.exec(read('deploy/vm-apply/remote.sh'))![1].trim().split(/\s+/).sort();
        const expected = DEPLOY_SET.filter((p) => fromMountsDir.some((m) => p === m || p.startsWith(`${m}/`))).sort();
        expect(fromMountsDir.sort()).toEqual(['deploy/caddy', 'deploy/clamav/clamd.conf', 'prisma/init-roles.sh']);
        expect(staged).toEqual(expected);
        // The drift check reads the same binds out of a release's compose files (deploy/vm-check/remote.sh): a bind it
        // missed would let a file added under that path pass as a copy a newer release left behind.
        const releaseBinds = /^release_binds\(\) \{\n[\s\S]*?\n\}$/m.exec(read('deploy/vm-check/remote.sh'))![0];
        const found = spawnSync('bash', ['-c', `${releaseBinds}\nrelease_binds "$1"`, 'probe', REPO_ROOT], { encoding: 'utf8' });
        expect([found.status, found.stdout.trim().split('\n').sort()]).toEqual([0, [...fromMountsDir].sort()]);
        for (const rel of [...SCRIPTS.filter((s) => s !== 'deploy/apply.sh' && s !== 'deploy/check-drift.sh' && s !== 'deploy/vm-check/check.sh'), 'deploy/docker-compose.prod.yml', 'deploy/docker-compose.mac.yml']) expect(DEPLOY_SET).toContain(rel);
    });

    it('the VM refuses a release tarball holding a path outside it', () => {
        expect(read('deploy/vm-apply/remote.sh')).toContain("grep -Ev '^(deploy/|prisma/init-roles\\.sh$|prisma/$)'");
        for (const rel of DEPLOY_SET) expect([rel, rel.startsWith('deploy/') || rel === 'prisma/init-roles.sh']).toEqual([rel, true]);
    });
});

describe('the apply order', () => {
    const remote = read('deploy/vm-apply/remote.sh');
    const body = remote.slice(remote.indexOf('apply() {'), remote.indexOf('rollback() {'));
    const at = (needle: string) => {
        const i = body.indexOf(needle);
        expect([needle, i >= 0]).toEqual([needle, true]);
        return i;
    };

    it('preflight, pull, backup, data services, migrate, record, roll, verify: in that order', () => {
        // Recorded BEFORE the roll: a failure from there on leaves `current` naming what runs (A-85).
        const order = ['preflight "$env"', 'pull --quiet', 'run bash "$(running_backup_script "$env")"', 'up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" postgres pgbouncer redis', 'run --rm --no-deps migrate', 'record_release', '--remove-orphans', 'wait_ready'].map(at);
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('a backup that did not complete stops the apply and the rollback: exit 3 ("not running") is a refusal there, never a skip', () => {
        const rollback = remote.slice(remote.indexOf('rollback() {'), remote.indexOf('backups_off_here() {'));
        for (const [name, part, said] of [['apply', body, 'nothing was migrated or rolled'], ['rollback', rollback, 'nothing was rolled back']] as const) {
            expect([name, /run bash "\$\(running_backup_script "\$env"\)" "\$env" \\\n\s+\|\| die "the backup did not complete/.test(part)]).toEqual([name, true]);
            expect([name, part.includes(said)]).toEqual([name, true]);
            expect([name, /== 3|code=\$\?/.test(part)]).toEqual([name, false]);
        }
    });

    it('stages the bound files before Postgres is created and before the roll, and reloads a changed Caddyfile after it', () => {
        // Their path no release moves (A-88), so a changed Caddyfile no longer recreates Caddy: a graceful reload loads it.
        const order = ['stage_mounts "$env" "$release" missing', 'postgres pgbouncer redis', 'stage_mounts "$env" "$release"\n', '--remove-orphans', 'reload_caddy_if_changed', 'wait_ready'].map(at);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        const rollback = remote.slice(remote.indexOf('rollback() {'), remote.indexOf('backups_off_here() {'));
        const r = ['stage_mounts "$env" "$release"', '--remove-orphans', 'reload_caddy_if_changed', 'wait_ready', 'record_release'].map((n) => rollback.indexOf(n));
        expect(r.every((i) => i >= 0)).toBe(true);
        expect(r).toEqual([...r].sort((a, b) => a - b));
        const reload = remote.slice(remote.indexOf('reload_caddy_if_changed() {'), remote.indexOf('# docker compose for one environment'));
        expect(reload).toContain('[[ "$INKQ_HOST" == vm && "$env" == production ]] || return 0');
        expect(reload).toContain('exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile');
    });

    it('a rollback runs no migration (forward-only)', () => {
        const rollback = remote.slice(remote.indexOf('rollback() {'), remote.indexOf('backup_now() {'));
        expect(rollback).not.toContain('migrate');
    });
});

/**
 * The backup before an apply or a rollback runs the RUNNING release's backup.sh, never the target's. backup.sh's
 * compose() reads the running release's compose file, and a script and its compose file change together: A-88 made the
 * compose file require INKQUISITOR_MOUNTS_DIR, which only a script of that release sets. A rollback that ran the
 * target (an older release's) script against the newer file was refused by Compose, which that script reads as exit 3,
 * and the rollback refused: rolling back from the first release with the change was impossible (review of A-84).
 *
 * The VM half has no VM here (its root is /opt/inkquisitor, as root), so remote.sh's own apply() and rollback() are run
 * in a harness: their text, read from the script, beside stubs for every step that would reach Docker or the host.
 * Each release's backup.sh records that it ran; the one a correct choice never runs exits 3, as the older script does.
 */
describe('the backup before a change is the running release\'s script', () => {
    const remote = read('deploy/vm-apply/remote.sh');
    /** A top-level function's whole text: from `name() {` to the first `}` at column 0 after it. */
    const fn = (name: string) => {
        const start = remote.indexOf(`\n${name}() {\n`);
        expect([name, start >= 0]).toEqual([name, true]);
        return remote.slice(start + 1, remote.indexOf('\n}\n', start) + 3);
    };
    const helpers = /^running_backup_script\(\) \{[^\n]*\}$/m.exec(remote)?.[0] ?? '';
    const STUBBED = ['preflight', 'check_env_arg', 'check_commit_arg', 'check_env_file', 'stage_mounts', 'reload_caddy_if_changed', 'clamav_container', 'recreate_clamav_if_conf_changed', 'wait_ready', 'check_not_exposed', 'install_backups', 'prune_releases', 'pre_migration_dump', 'docker'];
    const RUNNING = 'a'.repeat(40);
    const OTHER = 'b'.repeat(40);

    const host = (opts: { current: string; previous?: string; runningExit?: number }) => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'backup-choice-'));
        const root = path.join(dir, 'opt');
        const log = path.join(dir, 'calls.log');
        for (const [commit, exit] of [[RUNNING, opts.runningExit ?? 0], [OTHER, 3]] as const) {
            const script = path.join(root, 'releases', commit, 'deploy/backup/backup.sh');
            mkdirSync(path.dirname(script), { recursive: true });
            writeFileSync(script, `printf 'backup %s %s\\n' ${commit.slice(0, 1)} "$1" >> '${log}'\nexit ${exit}\n`);
        }
        const env = path.join(root, 'production');
        mkdirSync(env, { recursive: true });
        symlinkSync(path.join(root, 'releases', opts.current), path.join(env, 'current'));
        writeFileSync(path.join(env, 'current-commit'), `${opts.current}\n`);
        if (opts.previous) {
            symlinkSync(path.join(root, 'releases', opts.previous), path.join(env, 'previous'));
            writeFileSync(path.join(env, 'previous-commit'), `${opts.previous}\n`);
        }
        const harness = path.join(dir, 'harness.sh');
        writeFileSync(
            harness,
            [
                'set -euo pipefail',
                `INKQ_ROOT='${root}'; INKQ_HOST=vm; EDGE_NETWORK=edge; READY_TIMEOUT_SECONDS=1`,
                "die() { printf 'REFUSED: %s\\n' \"$*\" >&2; exit 1; }",
                'step() { :; }',
                'run() { "$@"; }',
                'backups_on() { return 0; }',
                ...STUBBED.map((s) => `${s}() { :; }`),
                `compose_in() { printf 'compose %s\\n' "\${*:4}" >> '${log}'; }`,
                `record_release() { printf 'record %s\\n' "$3" >> '${log}'; }`,
                helpers,
                fn('apply'),
                fn('rollback'),
                '"$@"',
            ].join('\n'),
        );
        const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
        return { run: (...args: string[]) => spawnSync('bash', [harness, ...args], { encoding: 'utf8' }), calls };
    };

    it('a rollback backs up with the release it leaves, never the older one it goes to', () => {
        const h = host({ current: RUNNING, previous: OTHER });
        const r = h.run('rollback', 'production');
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(h.calls()).toContain('backup a production');
        expect(h.calls().some((c) => c.startsWith('backup b'))).toBe(false);
        // Backed up before anything rolled, then recorded once up.
        expect(h.calls()[0]).toBe('backup a production');
        expect(h.calls()[h.calls().length - 1]).toBe(`record ${OTHER}`);
    });

    it('an apply backs up with the release that runs, never the one being applied', () => {
        const h = host({ current: RUNNING });
        const r = h.run('apply', 'production', OTHER, '/nonexistent.tar', 'x');
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        const calls = h.calls();
        expect(calls.some((c) => c.startsWith('backup b'))).toBe(false);
        const backup = calls.indexOf('backup a production');
        const migrate = calls.findIndex((c) => / run --rm --no-deps migrate$/.test(c));
        expect(backup).toBeGreaterThanOrEqual(0);
        expect(backup).toBeLessThan(migrate);
    });

    it('a backup the running release refuses (exit 3: its database is not running) still stops both', () => {
        for (const [action, args, said] of [
            ['rollback', [], 'nothing was rolled back'],
            ['apply', [OTHER, '/nonexistent.tar', 'x'], 'nothing was migrated or rolled'],
        ] as const) {
            const h = host({ current: RUNNING, previous: OTHER, runningExit: 3 });
            const r = h.run(action, 'production', ...args);
            expect([action, r.status]).toEqual([action, 1]);
            expect(r.stderr).toContain(`the backup did not complete (exit 3; 3 is a database that is not running): ${said}`);
            expect([action, h.calls().filter((c) => c.startsWith('record') || / migrate$/.test(c) || / --remove-orphans$/.test(c))]).toEqual([action, []]);
        }
    });
});

/** A scratch repository holding the deploy set, with `origin/main` at its one commit. */
function fixtureRepo(): { dir: string; commit: string } {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'deploy-fixture-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' } }).trim();
    git('init', '-q', '-b', 'main');
    for (const rel of [...DEPLOY_SET, 'deploy/deploy-set.txt', 'deploy/apply.sh', 'deploy/check-drift.sh', 'deploy/vm-check/check.sh']) {
        mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        cpSync(path.join(REPO_ROOT, rel), path.join(dir, rel));
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'fixture', '--no-verify');
    const commit = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', commit);
    return { dir, commit };
}

describe('deploy/apply.sh (DRY_RUN, against a scratch repository)', () => {
    const { dir, commit } = fixtureRepo();
    const apply = (env: Record<string, string>) => spawnSync('bash', ['deploy/apply.sh'], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, DRY_RUN: '1', ...env } as unknown as NodeJS.ProcessEnv });

    it('preflights by default, naming the commit, its image tag and the release it would ship', () => {
        const r = apply({ ENVIRONMENT: 'staging' });
        expect(r.stderr).toBe('');
        expect(r.stdout).toContain(`apply: vm staging PREFLIGHT, images sha-${commit}`);
        expect(r.stdout).toMatch(new RegExp(`would upload .* \\(${DEPLOY_SET.length} files, sha256 [0-9a-f]{64}\\)`));
        expect(r.stdout).toMatch(new RegExp(`would run on the VM: sudo bash -s -- preflight staging ${commit} "\\$HOME/inkquisitor-release-${commit}\\.tar" [0-9a-f]{64}`));
        expect(r.stdout).toContain('preflight only. Run again with CONFIRM=1 to apply.');
    });

    it('applies only with CONFIRM=1', () => {
        expect(apply({ ENVIRONMENT: 'production', CONFIRM: '1' }).stdout).toContain(`would run on the VM: sudo bash -s -- apply production ${commit}`);
    });

    it('refuses a commit that is not on origin/main, an unknown environment or action, and a write without CONFIRM=1', () => {
        execFileSync('git', ['update-ref', 'refs/remotes/origin/main', `${commit}~0`], { cwd: dir });
        execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'unpublished', '--no-verify'], { cwd: dir, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' } });
        const off = apply({ ENVIRONMENT: 'staging' });
        expect(off.status).toBe(1);
        expect(off.stderr).toMatch(/is not on origin\/main/);
        expect(apply({ ENVIRONMENT: 'qa' }).stderr).toMatch(/ENVIRONMENT must be production or staging/);
        expect(apply({ ENVIRONMENT: 'staging', DEPLOY_TARGET: 'laptop' }).stderr).toMatch(/DEPLOY_TARGET must be mac or vm/);
        expect(apply({ ENVIRONMENT: 'staging', DEPLOY_TARGET: 'mac' }).stderr).toMatch(/there is no staging on the Mac Mini/);
        expect(apply({ ENVIRONMENT: 'staging', ACTION: 'shell' }).stderr).toMatch(/ACTION must be/);
        expect(apply({ ENVIRONMENT: 'staging', ACTION: 'rollback' }).stderr).toMatch(/run it with CONFIRM=1/);
        expect(apply({ ENVIRONMENT: 'staging', ACTION: 'rollback', CONFIRM: '1' }).stdout).toContain('would run on the VM: sudo bash -s -- rollback staging');
    });
});

describe('deploy/check-drift.sh (against a manifest of the scratch repository)', () => {
    const { dir, commit } = fixtureRepo();
    const manifest = () => {
        const files = DEPLOY_SET.slice().sort();
        const sums = execFileSync('sha256sum', files, { cwd: dir, encoding: 'utf8' });
        return `commit ${commit}\n${sums}`;
    };
    const drift = (text: string) => {
        const f = path.join(dir, '..', `manifest-${process.pid}-${Math.random()}.txt`);
        writeFileSync(f, text);
        return spawnSync('bash', ['deploy/check-drift.sh'], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: 'production', DRIFT_MANIFEST_FILE: f } as unknown as NodeJS.ProcessEnv });
    };

    it('the VM running exactly its commit\'s files is no drift', () => {
        const r = drift(manifest());
        expect(r.stdout).toContain("the host's release files are exactly");
        expect(r.status).toBe(0);
    });

    it('a host file edited, deleted or added is drift, named, exit 1', () => {
        const lines = manifest().split('\n');
        const edited = lines.map((l) => (l.endsWith('deploy/docker-compose.prod.yml') ? `${'f'.repeat(64)}  deploy/docker-compose.prod.yml` : l)).filter((l) => !l.endsWith('deploy/caddy/Caddyfile'));
        edited.push(`${'e'.repeat(64)}  deploy/hand-made.yml`);
        const r = drift(edited.join('\n'));
        expect(r.status).toBe(1);
        expect(r.stdout).toContain('deploy/docker-compose.prod.yml: changed on the host');
        expect(r.stdout).toContain('deploy/caddy/Caddyfile: missing on the host');
        expect(r.stdout).toContain('deploy/hand-made.yml: extra on the host');
    });

    it('a manifest naming no commit cannot be judged (exit 2)', () => {
        expect(drift('nothing\n').status).toBe(2);
    });
});

/**
 * backup.sh's exit 3 means one thing, "Compose read the stack and its database is not running" (the nightly timer before
 * a stack exists). A Compose that cannot read the current release (an env file missing a variable it requires, a daemon
 * out of reach) used to read as the same 3, and the apply, which takes 3 as "nothing to back up", migrated with no
 * backup (A-84). Run against a fake Docker, with the script's own roots moved into a scratch directory.
 */
describe('deploy/backup/backup.sh: a Compose failure is a failure, not "nothing to back up"', () => {
    const scratch = () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'backup-sh-'));
        const root = path.join(dir, 'opt');
        const bin = path.join(dir, 'bin');
        const release = path.join(root, 'releases', 'c'.repeat(40));
        for (const d of [path.join(root, 'env'), path.join(release, 'deploy'), path.join(root, 'production'), bin]) mkdirSync(d, { recursive: true });
        writeFileSync(path.join(release, 'deploy/docker-compose.prod.yml'), 'services: {}\n');
        symlinkSync(release, path.join(root, 'production', 'current'));
        writeFileSync(path.join(root, 'production', 'current-commit'), `${'c'.repeat(40)}\n`);
        writeFileSync(path.join(root, 'env', 'recipients.txt'), 'age1notarealkey\n');
        writeFileSync(path.join(root, 'env', 'backup.env'), `BACKUP_AGE_RECIPIENTS_FILE=${path.join(root, 'env', 'recipients.txt')}\n`);
        // docker: `compose … ps` fails under FAKE_PS_FAIL (Compose refusing the release), else lists FAKE_RUNNING.
        writeFileSync(path.join(bin, 'docker'), `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${dir}/docker.log"\nif [[ "$*" == *" ps --status running --services"* ]]; then [[ -n "\${FAKE_PS_FAIL:-}" ]] && { echo 'required variable AUTH_SECRET is missing a value' >&2; exit 1; }; printf '%s\\n' \${FAKE_RUNNING:-}; exit 0; fi\nexit 0\n`);
        writeFileSync(path.join(bin, 'age'), '#!/usr/bin/env bash\nexit 0\n');
        for (const t of ['docker', 'age']) chmodSync(path.join(bin, t), 0o755);
        const run = (env: Record<string, string>) =>
            spawnSync('bash', [path.join(REPO_ROOT, 'deploy/backup/backup.sh'), 'production'], {
                encoding: 'utf8',
                env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, INKQ_ROOT: root, BACKUP_ROOT: path.join(dir, 'backups'), STATE_DIR: path.join(dir, 'state'), ...env } as unknown as NodeJS.ProcessEnv,
            });
        return { dir, run, log: () => readFileSync(path.join(dir, 'docker.log'), 'utf8') };
    };

    it('exits 3 only when Compose answered and Postgres is not among the running services', () => {
        const s = scratch();
        const r = s.run({ FAKE_RUNNING: 'redis web' });
        expect(r.status).toBe(3);
        expect(r.stdout).toContain('the production database is not running: nothing to back up');
        // The stack it asked about is the current release's, with the stable mounts named.
        expect(s.log()).toMatch(/--project-name inkquisitor-production .*\/production\/current\/deploy\/docker-compose\.prod\.yml ps --status running --services/);
    });

    it('fails (exit 1) when Compose cannot read the current release, and says so without its words', () => {
        const s = scratch();
        const r = s.run({ FAKE_PS_FAIL: '1' });
        expect(r.status).toBe(1);
        expect(r.stdout).toContain('Compose could not read the production stack');
        expect(r.stdout).not.toContain('nothing to back up');
        expect(`${r.stdout}${r.stderr}`).not.toContain('AUTH_SECRET');
    });
});

/**
 * A release is exactly the deploy set AS ITS OWN COMMIT LISTS IT (A-87). Both scripts used to read the checkout's
 * deploy/deploy-set.txt and archive another commit with it: a file the set gained since is not in the older commit
 * (git archive fails), and one it lost since is still in the older release (reported "extra on the host").
 */
describe('the deploy set is read from the commit, never from the checkout', () => {
    const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' } }).trim();
    const manifestOf = (dir: string, commit: string) => {
        const set = execFileSync('git', ['show', `${commit}:deploy/deploy-set.txt`], { cwd: dir, encoding: 'utf8' }).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).sort();
        const sums = set.map((rel) => `${execFileSync('bash', ['-c', `git show "$1:$2" | sha256sum | cut -d' ' -f1`, 'sum', commit, rel], { cwd: dir, encoding: 'utf8' }).trim()}  ${rel}`).join('\n');
        return `commit ${commit}\n${sums}\n`;
    };
    /** C1 (what the host runs), then C2 adding a file to the set, then C3 dropping one: the checkout is at C3. */
    const history = () => {
        const { dir, commit: c1 } = fixtureRepo();
        writeFileSync(path.join(dir, 'deploy/added-later.txt'), 'new\n');
        writeFileSync(path.join(dir, 'deploy/deploy-set.txt'), `${readFileSync(path.join(dir, 'deploy/deploy-set.txt'), 'utf8')}deploy/added-later.txt\n`);
        git(dir, 'add', '-A');
        git(dir, 'commit', '-q', '-m', 'add a file to the set', '--no-verify');
        const set = readFileSync(path.join(dir, 'deploy/deploy-set.txt'), 'utf8');
        writeFileSync(path.join(dir, 'deploy/deploy-set.txt'), set.replace('deploy/env/staging.env.example\n', ''));
        git(dir, 'commit', '-q', '-am', 'drop a file from the set', '--no-verify');
        git(dir, 'update-ref', 'refs/remotes/origin/main', git(dir, 'rev-parse', 'HEAD'));
        return { dir, c1 };
    };

    it('check-drift: a host running an older commit exactly is no drift, whatever the set has become since', () => {
        const { dir, c1 } = history();
        const f = path.join(dir, '..', `manifest-${process.pid}-${Math.random()}.txt`);
        writeFileSync(f, manifestOf(dir, c1));
        const r = spawnSync('bash', ['deploy/check-drift.sh'], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: 'production', DRIFT_MANIFEST_FILE: f } as unknown as NodeJS.ProcessEnv });
        expect(r.stderr).toBe('');
        expect(r.stdout).toContain("the host's release files are exactly");
        expect(r.stdout).not.toContain('extra on the host');
        expect(r.status).toBe(0);
        // What main would deploy next includes the file the set gained.
        expect(r.stdout).toContain('  deploy/added-later.txt');
    });

    it('apply: an older COMMIT ships its own set (its file count), with no file it never had', () => {
        const { dir, c1 } = history();
        const r = spawnSync('bash', ['deploy/apply.sh'], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, DRY_RUN: '1', ENVIRONMENT: 'staging', COMMIT: c1 } as unknown as NodeJS.ProcessEnv });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(r.stdout).toMatch(new RegExp(`would upload .* \\(${DEPLOY_SET.length} files, sha256 [0-9a-f]{64}\\)`));
    });
});

/**
 * THE EVIDENCE ROOM'S ROWS ARE IN NO DUMP (17.1, D82): the hosted backup and the Mac Mini's pre-migration dump pass
 * pg_dump the same exclusion as `EVIDENCE_DUMP_EXCLUDE`, as one argv word, and the backup's row counts leave the same
 * tables out. The pattern is spelt once in each script and once in TypeScript; this holds the three equal. That a dump
 * taken so holds no evidence row, and that its counts agree with a restore of it, is
 * `tests/integration/evidence-room.test.ts`'s (a real PostgreSQL); the Mac's own run, `mac-host.test.ts`'s.
 */
describe('the dumps leave the evidence room\'s rows out', () => {
    const DUMPERS = ['deploy/backup/backup.sh', 'deploy/vm-apply/remote.sh'];
    const code = (rel: string) => read(rel).split('\n').filter((l) => !/^\s*#/.test(l));

    it.each(DUMPERS)('%s spells the exclusion exactly as room.ts does, once', (rel) => {
        const spelt = code(rel).filter((l) => /^readonly EVIDENCE_DUMP_EXCLUDE=/.test(l));
        expect(spelt).toEqual([`readonly EVIDENCE_DUMP_EXCLUDE='${EVIDENCE_DUMP_EXCLUDE}'`]);
        expect(EVIDENCE_DUMP_EXCLUDE).toBe(`--exclude-table-data=${EVIDENCE_DUMP_PATTERN}`);
        // Single quotes hold it literally: nothing in it a single-quoted word would end at.
        expect(EVIDENCE_DUMP_EXCLUDE.includes("'")).toBe(false);
    });

    it.each(DUMPERS)('%s passes it, double-quoted, to every pg_dump it runs', (rel) => {
        // Every line that runs pg_dump (the backup's through db_pg_dump, whose definition only forwards "$@").
        const runs = code(rel).filter((l) => /\bpg_dump\b/.test(l) && !/^\s*db_pg_dump\(\)/.test(l) && !/^\s*readonly /.test(l));
        expect(runs.length).toBeGreaterThan(0);
        for (const line of runs) expect([line.trim(), line.includes('"$EVIDENCE_DUMP_EXCLUDE"')]).toEqual([line.trim(), true]);
        // Never bare, never inside other quotes or braces that would change what reaches pg_dump.
        expect(code(rel).filter((l) => /EVIDENCE_DUMP_EXCLUDE/.test(l) && !/^readonly /.test(l)).every((l) => !/(^|[^"])\$\{?EVIDENCE_DUMP_EXCLUDE\}?(?!")/.test(l))).toBe(true);
    });

    it('the backup\'s counts leave out exactly the tables isEvidenceTable names', () => {
        const counting = code('deploy/backup/backup.sh').filter((l) => /string_agg\(format\('SELECT %L/.test(l));
        expect(counting).toHaveLength(1);
        const like = /c\.relname NOT LIKE '([^'%_]+)%'/.exec(counting[0]);
        expect(like).not.toBeNull();
        const prefix = like![1];
        // LIKE is case-sensitive in PostgreSQL, as startsWith is: the two leave out the same names.
        for (const name of [...EVIDENCE_TABLES, 'Evidence', 'EvidenceLater', 'evidenceitem', 'Export', 'EngineReceipt', 'BookEvidence']) {
            expect([name, name.startsWith(prefix)]).toEqual([name, isEvidenceTable(name)]);
        }
    });

    it('backup.sh hands pg_dump the exclusion as one word, its quotes and star intact, and counts with the room left out, all of them read when psql ends first', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'evidence-dump-'));
        // A file an unquoted star would match: the word would then be this name, not the pattern.
        writeFileSync(path.join(dir, `${EVIDENCE_DUMP_EXCLUDE.slice(0, -1)}1`), '');
        const script = [
            'set -euo pipefail',
            `source "${path.join(REPO_ROOT, 'deploy/backup/backup.sh')}"`,
            // pg_dump: each argument on its own line. psql: the snapshot, then the counts the query would answer.
            `db_pg_dump() { printf '%s\\n' "$@" > "${dir}/pg_dump.args"; printf PGDMP; }`,
            // It ends at `\\q` at once, as psql may before its last lines are read: those lines are still the script's.
            `db_psql() { local l; while IFS= read -r l; do case "$l" in *pg_export_snapshot*) echo 00000003-0000001B-1 ;; *gexec*) printf '%s\\n' "$l" > "${dir}/count.sql" ;; *__END__*) printf 'Workspace\\t2\\nmigrations\\t9\\n__END__\\n' ;; '\\q') return 0 ;; esac; done; }`,
            `snapshot_dump "${dir}/db.dump" "${dir}/counts.tsv"`,
        ].join('\n');
        const r = spawnSync('bash', ['-c', script], { cwd: dir, encoding: 'utf8' });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(readFileSync(path.join(dir, 'pg_dump.args'), 'utf8').split('\n').filter(Boolean)).toEqual(['--snapshot=00000003-0000001B-1', EVIDENCE_DUMP_EXCLUDE]);
        expect(readFileSync(path.join(dir, 'count.sql'), 'utf8')).toContain("AND c.relname NOT LIKE 'Evidence%'");
        expect(readFileSync(path.join(dir, 'counts.tsv'), 'utf8')).toBe('Workspace\t2\nmigrations\t9\n');
    });
});
