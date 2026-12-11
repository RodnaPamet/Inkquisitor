/**
 * The Mac Mini host (7.4, D47; owner decisions, 2026-12-11): deploy/apply.sh, deploy/check-drift.sh and the host's
 * fixed lists run ON the Mac Mini, as its own user, with no SSH (GitHub's runners cannot reach a computer at home).
 *
 * macOS's userland is BSD's, not GNU's, so the scripts are run here on a PATH that IS a BSD userland as far as they can
 * tell: only the tools a Mac has, each GNU-only flag refused the way BSD refuses it (`stat -c`, `df --output`,
 * `find -printf`, `readlink -f`, `xargs -r`, `date -d`, `sed -i`, `mktemp -t`, `head -n -N`, `grep -P`), and no
 * `sha256sum` (only `shasum`). Docker and curl are fakes that record what they were asked. What is tested is what an
 * apply on the Mac Mini does: its preflight (the env file is the user's, the tunnel's token is set, every image has an
 * arm64 build), the Mac Mini's compose file added and Caddy left out, no backup taken or scheduled, readiness checked
 * through the tunnel, the release recorded; and that the drift check reads the same release back.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';

const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');
const DEPLOY_SET = read('deploy/deploy-set.txt')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
/** The scripts that run on the Mac Mini. */
const MAC_SCRIPTS = ['deploy/apply.sh', 'deploy/check-drift.sh', 'deploy/vm-apply/remote.sh', 'deploy/vm-check/remote.sh', 'deploy/vm-check/check.sh'];

/** A tool's system binary (the system directories first: a session may shadow a tool with a wrapper of its own). */
const which = (tool: string) => {
    for (const dir of ['/usr/bin', '/bin']) if (existsSync(path.join(dir, tool))) return path.join(dir, tool);
    return execFileSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim();
};

/** Tools a Mac has, linked as they are: no GNU-only flag of theirs is used, or each would be refused below. */
const PLAIN_TOOLS = ['bash', 'sh', 'git', 'tar', 'awk', 'cut', 'sort', 'tr', 'tail', 'cat', 'mkdir', 'rm', 'mv', 'ln', 'ls', 'chmod', 'cp', 'diff', 'join', 'wc', 'dirname', 'basename', 'env', 'sleep', 'uniq', 'touch', 'du', 'id', 'printf', 'cmp'];

/** Each shim refuses the GNU-only spellings BSD refuses, then runs the real tool. */
function bsdShims(dir: string) {
    const shim = (name: string, body: string) => {
        writeFileSync(path.join(dir, name), `#!${which('bash')}\nset -u\n${body}\n`);
        chmodSync(path.join(dir, name), 0o755);
    };
    const refuse = (name: string, cases: string) =>
        shim(name, `for a in "$@"; do case "$a" in ${cases}) echo "${name}: illegal option -- \${a} (BSD)" >&2; exit 64 ;; esac; done\nexec ${which(name)} "$@"`);
    refuse('df', '--output*|--*');
    refuse('find', '-printf|-fprintf|-regextype');
    refuse('readlink', '-f|-e|-m|--*');
    refuse('xargs', '-r|--no-run-if-empty');
    refuse('date', '-d|--date*|-I*|--iso*');
    refuse('sed', '-i*|-r|--*');
    refuse('mktemp', '-t|--suffix*|-p|--tmpdir*');
    refuse('grep', '-P|--perl-regexp');
    // BSD head takes no negative count.
    shim('head', `prev=""; for a in "$@"; do if [[ "$prev" == -n && "$a" == -* ]]; then echo "head: illegal line count -- $a (BSD)" >&2; exit 64; fi; prev="$a"; done\nexec ${which('head')} "$@"`);
    // BSD stat: -f FORMAT with %Su (owner) and %Lp (permission bits); no -c.
    shim(
        'stat',
        `if [[ "\${1:-}" == -f ]]; then fmt="$2"; shift 2; fmt="\${fmt//%Su/%U}"; fmt="\${fmt//%Lp/%a}"; exec ${which('stat')} -c "$fmt" "$@"; fi\necho "stat: illegal option -- \${1:-} (BSD)" >&2; exit 1`,
    );
    // shasum, as macOS ships it; there is no sha256sum.
    shim('shasum', `[[ "\${1:-}" == -a && "\${2:-}" == 256 ]] || { echo "shasum: only -a 256 here" >&2; exit 64; }; shift 2; exec ${which('sha256sum')} "$@"`);
}

/** docker and curl: fakes that log each call and answer as a Mac Mini's would (arm64). */
function fakes(dir: string) {
    writeFileSync(
        path.join(dir, 'docker'),
        `#!${which('bash')}
printf 'docker %s\\n' "$*" >> "$FAKE_LOG"
case "$1" in
  version) echo "\${FAKE_ARCH:-arm64}"; exit 0 ;;
  network|ps|exec) exit 0 ;;
  buildx)
    [[ "$2" == version ]] && exit 0
    img="\${@: -1}"
    if [[ "$*" == *"{{json .Image}}"* ]]; then
      if [[ -n "\${FAKE_AMD64_ONLY:-}" && "$img" == "$FAKE_AMD64_ONLY"* ]]; then echo '{"architecture":"amd64","os":"linux"}';
      else echo '{"linux/amd64":{"architecture":"amd64","os":"linux"},"linux/arm64":{"architecture":"arm64","os":"linux"},"unknown/unknown":{"architecture":"unknown"}}'; fi
    fi
    exit 0 ;;
  compose)
    [[ "$2" == version ]] && exit 0
    if [[ "$*" == *"config --images"* ]]; then printf '%s\\n' $FAKE_IMAGES; fi
    exit 0 ;;
esac
exit 0
`,
    );
    writeFileSync(path.join(dir, 'curl'), `#!${which('bash')}\nprintf 'curl %s\\n' "$*" >> "$FAKE_LOG"\nexit 0\n`);
    chmodSync(path.join(dir, 'docker'), 0o755);
    chmodSync(path.join(dir, 'curl'), 0o755);
}

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' };

interface MacFixture {
    repo: string;
    commit: string;
    root: string;
    log: string;
    env: (extra?: Record<string, string>) => NodeJS.ProcessEnv;
    run: (script: string, extra?: Record<string, string>) => ReturnType<typeof spawnSync>;
    calls: () => string[];
}

function macFixture(): MacFixture {
    const base = mkdtempSync(path.join(os.tmpdir(), 'mac-host-'));
    const repo = path.join(base, 'checkout');
    const origin = path.join(base, 'origin.git');
    const root = path.join(base, 'home', 'inkquisitor');
    const log = path.join(base, 'calls.log');
    const shims = path.join(base, 'bsd-shims');
    const plain = path.join(base, 'bsd-bin');
    for (const d of [repo, shims, plain, path.join(root, 'env')]) mkdirSync(d, { recursive: true });
    bsdShims(shims);
    fakes(shims);
    for (const t of PLAIN_TOOLS) symlinkSync(which(t), path.join(plain, t));

    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
    git(repo, 'init', '-q', '-b', 'main');
    for (const rel of [...DEPLOY_SET, 'deploy/deploy-set.txt', ...MAC_SCRIPTS]) {
        mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
        cpSync(path.join(REPO_ROOT, rel), path.join(repo, rel));
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'fixture', '--no-verify');
    const commit = git(repo, 'rev-parse', 'HEAD');
    execFileSync('git', ['clone', '-q', '--bare', repo, origin]);
    git(repo, 'remote', 'add', 'origin', origin);
    git(repo, 'fetch', '-q', 'origin', 'main');

    // The env file: every name the example lists, the tunnel's token, the user's own and mode 600.
    const names = read('deploy/env/production.env.example')
        .split('\n')
        .filter((l) => /^[A-Z][A-Z0-9_]*=/.test(l))
        .map((l) => l.split('=')[0]);
    const envFile = path.join(root, 'env', 'production.env');
    writeFileSync(envFile, `${names.map((n) => (n === 'APP_URL' ? 'APP_URL=https://site.example.test' : `${n}=x`)).join('\n')}\nCLOUDFLARE_TUNNEL_TOKEN=x\n`);
    chmodSync(envFile, 0o600);

    const images = ['ghcr.io/rodnapamet/inkquisitor:sha-x', 'ghcr.io/rodnapamet/inkquisitor-postgres:16@sha256:aa', 'cloudflare/cloudflared:1@sha256:bb'];
    const env = (extra: Record<string, string> = {}) =>
        ({ PATH: `${shims}:${plain}`, HOME: path.join(base, 'home'), INKQ_ROOT: root, FAKE_LOG: log, FAKE_IMAGES: images.join(' '), TMPDIR: base, ...extra }) as unknown as NodeJS.ProcessEnv;
    const run = (script: string, extra: Record<string, string> = {}) => spawnSync(which('bash'), [script], { cwd: repo, encoding: 'utf8', env: env({ DEPLOY_TARGET: 'mac', ENVIRONMENT: 'production', ...extra }) });
    const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
    return { repo, commit, root, log, env, run, calls };
}

describe('the Mac Mini scripts', () => {
    it.each(MAC_SCRIPTS)('%s refuses a bash older than 4.4 (macOS ships 3.2) before doing anything', (rel) => {
        const text = read(rel);
        const gate = text.indexOf('BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4)');
        expect(gate).toBeGreaterThan(0);
        expect(gate).toBeLessThan(text.indexOf('cd "$(git rev-parse') < 0 ? Infinity : text.indexOf('cd "$(git rev-parse'));
    });
});

describe('deploy/apply.sh on the Mac Mini (a BSD userland, fake Docker)', () => {
    it('preflights: the user\'s env file, the tunnel token, every image for arm64, the Mac Mini\'s compose file and no Caddy', () => {
        const f = macFixture();
        const r = f.run('deploy/apply.sh');
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(r.stdout).toContain(`apply: mac production PREFLIGHT, images sha-${f.commit}`);
        expect(r.stdout).toContain('images: published, each for arm64; configuration: accepted');
        expect(r.stdout).toContain('preflight passed');
        const compose = f.calls().filter((c) => c.startsWith('docker compose --project-name'));
        expect(compose.length).toBeGreaterThan(0);
        for (const c of compose) {
            expect(c).toContain('/deploy/docker-compose.mac.yml');
            expect(c).not.toContain('--profile edge');
        }
        // nothing that runs was touched: no pull, no up, no migration
        expect(f.calls().filter((c) => / (pull|up|run) /.test(c))).toEqual([]);
        expect(existsSync(path.join(f.root, 'releases', f.commit, 'deploy/docker-compose.mac.yml'))).toBe(true);
    });

    it('refuses an image with no arm64 build, naming it', () => {
        const f = macFixture();
        const r = f.run('deploy/apply.sh', { FAKE_AMD64_ONLY: 'ghcr.io/rodnapamet/inkquisitor-postgres' });
        expect(r.status).toBe(1);
        expect(r.stderr).toMatch(/REFUSED: ghcr\.io\/rodnapamet\/inkquisitor-postgres:16@sha256:aa has no arm64 build \(it has: amd64 \)/);
    });

    it('refuses staging, an env file another user could read, and an env file without the tunnel token', () => {
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { ENVIRONMENT: 'staging' }).stderr).toMatch(/there is no staging on the Mac Mini/);
        const envFile = path.join(f.root, 'env', 'production.env');
        chmodSync(envFile, 0o644);
        expect(f.run('deploy/apply.sh').stderr).toMatch(/production\.env must be owned by .+, mode 600/);
        chmodSync(envFile, 0o600);
        writeFileSync(envFile, readFileSync(envFile, 'utf8').replace(/^CLOUDFLARE_TUNNEL_TOKEN=x\n/m, ''));
        expect(f.run('deploy/apply.sh').stderr).toMatch(/leaves unset: CLOUDFLARE_TUNNEL_TOKEN/);
    });

    it('applies with CONFIRM=1: no backup, migrate before the roll, ready through the tunnel, recorded; drift reads it back', () => {
        const f = macFixture();
        const r = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(r.stdout).toContain('no backup before the migration: backups are off on this host (D47)');
        expect(r.stdout).toContain('backups: off on this host (D47): no schedule, no heartbeat');
        expect(r.stdout).toContain('https://site.example.test/api/readyz: ready through the Cloudflare Tunnel');
        const calls = f.calls();
        const at = (re: RegExp) => calls.findIndex((c) => re.test(c));
        const order = [/ pull --quiet$/, / up -d --wait .* postgres pgbouncer redis$/, / run --rm --no-deps migrate$/, / up -d --wait .*--remove-orphans$/, /exec -T web wget/, /^curl .*https:\/\/site\.example\.test\/api\/readyz$/].map(at);
        expect(order.every((i) => i >= 0)).toBe(true);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        expect(calls.some((c) => /backup|systemctl/.test(c))).toBe(false);
        expect(readFileSync(path.join(f.root, 'production', 'current-commit'), 'utf8').trim()).toBe(f.commit);

        const clean = f.run('deploy/check-drift.sh');
        expect(clean.stdout).toContain("the host's release files are exactly");
        expect(clean.status).toBe(0);
        writeFileSync(path.join(f.root, 'releases', f.commit, 'deploy/docker-compose.mac.yml'), 'edited by hand\n');
        const drift = f.run('deploy/check-drift.sh');
        expect(drift.status).toBe(1);
        expect(drift.stdout).toContain('deploy/docker-compose.mac.yml: changed on the host');
    });

    it('refuses the backup actions: backups are off while self-hosted (D47)', () => {
        const f = macFixture();
        for (const action of ['backup-now', 'restore-drill']) {
            const r = f.run('deploy/apply.sh', { ACTION: action, CONFIRM: '1' });
            expect([action, r.status]).toEqual([action, 1]);
            expect(r.stderr).toMatch(/backups are off while the service is self-hosted on the Mac Mini \(D47\)/);
        }
    });

    it('reads the host checks locally: release, backups and disk', () => {
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        const check = (name: string) => spawnSync(which('bash'), ['deploy/vm-check/check.sh', name, 'production'], { cwd: f.repo, encoding: 'utf8', env: f.env({ DEPLOY_TARGET: 'mac' }) });
        expect(check('release').stdout).toContain(`current-commit: ${f.commit}`);
        expect(check('backups').stdout).toContain('backups: off on this host (D47)');
        const disk = check('disk');
        expect(disk.stderr).toBe('');
        expect(disk.stdout).toMatch(/^free \d+\.\d GiB of \d+\.\d GiB/m);
    });
});
