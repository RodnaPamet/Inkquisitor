/**
 * The deployment scripts (7.4, D47): deploy/apply.sh, deploy/check-drift.sh, the VM's two fixed lists and the backup
 * scripts. What is tested here is what can go wrong without a VM: a script that does not parse, a release that ships
 * less than the compose file mounts, an apply that skips its preflight or deploys a commit main never published, a
 * drift check that misses an edited host file, an env-file reader that executes what it reads. The scripts' VM half
 * is exercised by the VM apply workflow's preflight (docs/deployment.md).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';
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
        const services = ['deploy/docker-compose.prod.yml', 'deploy/docker-compose.mac.yml'].flatMap((f) => Object.values((parse(read(f), { merge: true }) as { services: Record<string, { volumes?: string[]; security_opt?: string[] }> }).services));
        for (const s of services) {
            for (const v of s.volumes ?? []) if (v.startsWith('.')) mounted.push(path.posix.normalize(`deploy/${v.split(':')[0]}`));
            for (const o of s.security_opt ?? []) if (o.startsWith('seccomp=.')) mounted.push(path.posix.normalize(`deploy/${o.slice('seccomp='.length)}`));
        }
        expect(mounted.length).toBeGreaterThan(0);
        for (const m of mounted) expect([m, DEPLOY_SET.some((p) => p === m || p.startsWith(`${m}/`))]).toEqual([m, true]);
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

    it('preflight, pull, backup, data services, migrate, roll, verify, record: in that order', () => {
        const order = ['preflight "$env"', 'pull --quiet', 'backup/backup.sh', 'up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" postgres pgbouncer redis', 'run --rm --no-deps migrate', '--remove-orphans', 'wait_ready', 'record_release'].map(at);
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('a failed backup stops the apply before any migration', () => {
        expect(body).toMatch(/\[\[ "\$code" == 0 \|\| "\$code" == 3 \]\] \|\| die "the backup failed: nothing was migrated or rolled"/);
    });

    it('a rollback runs no migration (forward-only)', () => {
        const rollback = remote.slice(remote.indexOf('rollback() {'), remote.indexOf('backup_now() {'));
        expect(rollback).not.toContain('migrate');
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
