/**
 * The Mac Mini host (7.4, D47; owner decisions, 2026-12-11): deploy/apply.sh, deploy/check-drift.sh and the host's
 * fixed lists run ON the Mac Mini, as its own user, with no SSH (GitHub's runners cannot reach the Mac Mini: it accepts no inbound connection).
 *
 * macOS's userland is BSD's, not GNU's, so the scripts are run here on a PATH that IS a BSD userland as far as they can
 * tell: only the tools a Mac has, each GNU-only flag refused the way BSD refuses it (`stat -c`, `df --output`,
 * `find -printf`, `readlink -f`, `xargs -r`, `date -d`, `sed -i`, `mktemp -t` or with no template, `head -n -N`, `grep -P`, `ln -T`), and no
 * `sha256sum` (only `shasum`). Docker and curl are fakes that record what they were asked. What is tested is what an
 * apply on the Mac Mini does: its preflight (the env file is the user's, the tunnel's token is set, every image has an
 * arm64 build), the Mac Mini's compose file added and Caddy left out, no backup taken or scheduled, readiness checked
 * through the tunnel, the release recorded; and that the drift check reads the same release back.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, cpSync, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EVIDENCE_DUMP_EXCLUDE } from '@/lib/game/evidence/room';
import { REPO_ROOT } from '../../helpers/repo-files';

/** A file's inode, read through a descriptor, so a test that later writes the file never stats the path first. */
function inodeOf(file: string): number {
    const fd = openSync(file, 'r');
    try {
        return fstatSync(fd).ino;
    } finally {
        closeSync(fd);
    }
}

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
const PLAIN_TOOLS = ['bash', 'sh', 'git', 'tar', 'awk', 'cut', 'sort', 'tr', 'tail', 'cat', 'mkdir', 'rm', 'mv', 'ln', 'ls', 'chmod', 'cp', 'diff', 'join', 'wc', 'dirname', 'basename', 'env', 'sleep', 'uniq', 'touch', 'du', 'id', 'printf', 'cmp', 'rmdir'];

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
    // mktemp: BSD's own flags only, and a TEMPLATE every time (the scripts' rule for the Mac path: what a bare call
    // does is the one thing GNU and BSD document differently).
    shim(
        'mktemp',
        `t=""; for a in "$@"; do case "$a" in -t|--suffix*|-p|--tmpdir*) echo "mktemp: illegal option -- $a (BSD)" >&2; exit 64 ;; -*) ;; *) t="$a" ;; esac; done\n[[ -n "$t" ]] || { echo "mktemp: no template given (the Mac path names one every time)" >&2; exit 64; }\nexec ${which('mktemp')} "$@"`,
    );
    refuse('grep', '-P|--perl-regexp');
    // BSD ln has no -T (GNU's "never the directory form") and no long options; -n (do not follow a link) it has.
    refuse('ln', '-T|--*');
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

const DIGEST_A = `sha256:${'a'.repeat(64)}`;
const DIGEST_B = `sha256:${'b'.repeat(64)}`;
/** The pinned third-party images the fake compose file names (ours are added from INKQUISITOR_IMAGE_TAG). */
const PINNED_IMAGES = [`ghcr.io/rodnapamet/inkquisitor-postgres:16@${DIGEST_A}`, `cloudflare/cloudflared:1@${DIGEST_B}`];

/**
 * docker, curl and nc: fakes that log each call and answer as a Mac Mini's would (arm64). FAKE_* variables steer a
 * failure: a migration or a dump that fails, a configuration Compose refuses (with a credential in its message), an
 * image whose architectures cannot be read, an unpinned image, a container that answers from the Mac.
 */
function fakes(dir: string) {
    writeFileSync(
        path.join(dir, 'docker'),
        `#!${which('bash')}
printf 'docker %s\\n' "$*" >> "$FAKE_LOG"
[[ "$1" == compose && "$2" != version ]] && printf '%s\\n' "\${INKQUISITOR_MOUNTS_DIR:-unset}" >> "$FAKE_LOG.mounts"
# FAKE_DURING_LOCK: a script run once, while the action holds the host's lock (its preflight's \`config --quiet\`).
if [[ -n "\${FAKE_DURING_LOCK:-}" && "$*" == *"config --quiet"* && ! -e "$FAKE_DURING_LOCK.out" ]]; then
  ${which('bash')} "$FAKE_DURING_LOCK" > "$FAKE_DURING_LOCK.out" 2>&1 || true
fi
case "$1" in
  version) echo "\${FAKE_ARCH:-arm64}"; exit 0 ;;
  network) exit 0 ;;
  inspect) echo '172.20.0.5 '; exit 0 ;;
  ps)
    # The project's running containers, once an \`up\` has started them.
    if [[ "$*" == *com.docker.compose.project* && -f "$FAKE_STATE" ]]; then
      echo 'inkquisitor-production-web-1 web'; echo 'inkquisitor-production-tei-1 tei'; echo 'inkquisitor-production-cloudflared-1 cloudflared'
    fi
    exit 0 ;;
  buildx)
    [[ "$2" == version ]] && exit 0
    img="\${@: -1}"
    if [[ "$*" == *"{{json .Image}}"* ]]; then
      if [[ -n "\${FAKE_NO_ARCH:-}" && "$img" == "$FAKE_NO_ARCH"* ]]; then exit 1; fi
      if [[ -n "\${FAKE_AMD64_ONLY:-}" && "$img" == "$FAKE_AMD64_ONLY"* ]]; then echo '{"architecture":"amd64","os":"linux"}';
      else echo '{"linux/amd64":{"architecture":"amd64","os":"linux"},"linux/arm64":{"architecture":"arm64","os":"linux"},"unknown/unknown":{"architecture":"unknown"}}'; fi
    fi
    exit 0 ;;
  compose)
    [[ "$2" == version ]] && exit 0
    if [[ "$*" == *"config --quiet"* && -n "\${FAKE_CONFIG_FAIL:-}" ]]; then
      echo 'error while interpolating services.web.environment.DATABASE_URL: required variable SECRET_THING is missing a value: SECRET_THING is required' >&2
      echo 'DATABASE_URL: postgresql://postgres:hunter2-not-a-secret@pgbouncer:5432/inkquisitor' >&2
      exit 15
    fi
    if [[ "$*" == *"config --images"* ]]; then
      printf '%s\\n' "ghcr.io/rodnapamet/inkquisitor:\${INKQUISITOR_IMAGE_TAG}" "ghcr.io/rodnapamet/inkquisitor-exporter:\${INKQUISITOR_IMAGE_TAG}" $FAKE_IMAGES \${FAKE_EXTRA_IMAGES:-}
    fi
    if [[ "$*" == *" exec -T postgres pg_dump "* ]]; then
      [[ -n "\${FAKE_FAIL_DUMP:-}" ]] && { echo 'pg_dump: error: connection failed' >&2; exit 1; }
      # Each argument on a line of its own: what pg_dump would be handed, word by word.
      printf '%s\\n' "$@" > "$FAKE_LOG.pg_dump"
      printf 'PGDMP-fake-dump'; exit 0
    fi
    if [[ "$*" == *" run --rm --no-deps migrate"* && -n "\${FAKE_FAIL_MIGRATE:-}" ]]; then echo 'Error: P3009 migrate found failed migrations' >&2; exit 1; fi
    if [[ "$*" == *" up -d "* ]]; then : > "$FAKE_STATE"; [[ -f "$FAKE_STATE.clamav" ]] || echo clamav-1 > "$FAKE_STATE.clamav"; fi
    # The clamav container's id: kept by a roll unless FAKE_CLAMAV_ROLL_RECREATES (its configuration moved), new on a recreate.
    if [[ "$*" == *" up -d "*"--remove-orphans"* && -n "\${FAKE_CLAMAV_ROLL_RECREATES:-}" ]]; then echo clamav-rolled > "$FAKE_STATE.clamav"; fi
    if [[ "$*" == *" up -d "*"--force-recreate clamav" ]]; then echo clamav-recreated > "$FAKE_STATE.clamav"; fi
    if [[ "$*" == *" ps -q clamav" ]]; then cat "$FAKE_STATE.clamav" 2> /dev/null || true; exit 0; fi
    if [[ "$*" == *" up -d "*"--remove-orphans"* && -n "\${FAKE_FAIL_ROLL:-}" ]]; then echo 'container inkquisitor-production-web-1 is unhealthy' >&2; exit 1; fi
    exit 0 ;;
esac
exit 0
`,
    );
    writeFileSync(path.join(dir, 'curl'), `#!${which('bash')}\nprintf 'curl %s\\n' "$*" >> "$FAKE_LOG"\nexit 0\n`);
    // age -R <recipients> [-o <out>]: refuses an empty recipients file or one holding "invalid", else writes an age
    // header and its input (to <out>, or stdout).
    writeFileSync(
        path.join(dir, 'age'),
        `#!${which('bash')}\nr=""; o=""\nwhile (( $# )); do case "$1" in -R) r="$2"; shift 2 ;; -o) o="$2"; shift 2 ;; *) shift ;; esac; done\nif [[ ! -s "$r" ]] || grep -q invalid "$r"; then echo 'age: error: malformed recipient' >&2; exit 1; fi\nif [[ -n "$o" ]]; then { printf 'age-encryption.org/v1\\n'; cat; } > "$o"; else printf 'age-encryption.org/v1\\n'; cat; fi\n`,
    );
    // nc -z -w 2 <target> <port>: closed unless FAKE_NC_OPEN names part of the target.
    writeFileSync(
        path.join(dir, 'nc'),
        `#!${which('bash')}\nprintf 'nc %s\\n' "$*" >> "$FAKE_LOG"\ntarget="\${@: -2:1}"\n[[ -n "\${FAKE_NC_OPEN:-}" && "$target" == *"$FAKE_NC_OPEN"* ]] && exit 0\nexit 1\n`,
    );
    for (const t of ['docker', 'curl', 'nc', 'age']) chmodSync(path.join(dir, t), 0o755);
}

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' };

interface MacFixture {
    base: string;
    repo: string;
    commit: string;
    root: string;
    log: string;
    env: (extra?: Record<string, string>) => NodeJS.ProcessEnv;
    run: (script: string, extra?: Record<string, string>) => ReturnType<typeof spawnSync>;
    /** deploy/vm-apply/remote.sh run directly, as INKQ_HOST=mac (what apply.sh pipes it to). */
    host: (args: string[], extra?: Record<string, string>) => ReturnType<typeof spawnSync>;
    /** The release tarball apply.sh would make for a commit, and its SHA-256. */
    release: (commit: string) => { tarball: string; sha: string };
    /** A further commit on main, pushed: a change to a release file (the Caddyfile, unless another is named). */
    nextCommit: (rel?: string) => string;
    calls: () => string[];
    clearCalls: () => void;
    /** The INKQUISITOR_MOUNTS_DIR each docker compose call ran with. */
    mountsDirs: () => string[];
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

    // The env file: every name the example lists, the user's own and mode 600; the tunnel's token in its own file.
    const names = read('deploy/env/production.env.example')
        .split('\n')
        .filter((l) => /^[A-Z][A-Z0-9_]*=/.test(l))
        .map((l) => l.split('=')[0]);
    const envFile = path.join(root, 'env', 'production.env');
    writeFileSync(envFile, `${names.map((n) => (n === 'APP_URL' ? 'APP_URL=https://site.example.test' : `${n}=x`)).join('\n')}\n`);
    chmodSync(envFile, 0o600);
    const tunnelFile = path.join(root, 'env', 'cloudflared.env');
    writeFileSync(tunnelFile, 'TUNNEL_TOKEN=x\n');
    chmodSync(tunnelFile, 0o600);
    // The owner's age public key: the pre-migration dump is always encrypted, so the preflight refuses without one.
    writeFileSync(path.join(root, 'env', 'dump-recipients.txt'), 'age1examplepublickeyonly\n');

    const env = (extra: Record<string, string> = {}) =>
        ({
            PATH: `${shims}:${plain}`,
            HOME: path.join(base, 'home'),
            INKQ_ROOT: root,
            FAKE_LOG: log,
            FAKE_STATE: path.join(base, 'running'),
            FAKE_IMAGES: PINNED_IMAGES.join(' '),
            TMPDIR: base,
            ...extra,
        }) as unknown as NodeJS.ProcessEnv;
    const run = (script: string, extra: Record<string, string> = {}) => spawnSync(which('bash'), [script], { cwd: repo, encoding: 'utf8', env: env({ DEPLOY_TARGET: 'mac', ENVIRONMENT: 'production', ...extra }) });
    const host = (args: string[], extra: Record<string, string> = {}) =>
        spawnSync(which('bash'), ['deploy/vm-apply/remote.sh', ...args], { cwd: repo, encoding: 'utf8', env: env({ INKQ_HOST: 'mac', ...extra }) });
    let n = 0;
    const release = (c: string) => {
        const tarball = path.join(base, `release-${++n}.tar`);
        const set = read('deploy/deploy-set.txt').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
        execFileSync('git', ['archive', '--format=tar', '-o', tarball, c, '--', ...set], { cwd: repo });
        return { tarball, sha: createHash('sha256').update(readFileSync(tarball)).digest('hex') };
    };
    const nextCommit = (rel = 'deploy/caddy/Caddyfile') => {
        const file = path.join(repo, rel);
        writeFileSync(file, `${readFileSync(file, 'utf8')}# next\n`);
        git(repo, 'commit', '-q', '-am', 'next', '--no-verify');
        git(repo, 'push', '-q', 'origin', 'main');
        return git(repo, 'rev-parse', 'HEAD');
    };
    const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
    const clearCalls = () => writeFileSync(log, '');
    const mountsDirs = () => (existsSync(`${log}.mounts`) ? readFileSync(`${log}.mounts`, 'utf8').split('\n').filter(Boolean) : []);
    return { base, repo, commit, root, log, env, run, host, release, nextCommit, calls, clearCalls, mountsDirs };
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
    it('preflights: the user\'s env file, the tunnel\'s own file, every image pinned and for arm64, the Mac Mini\'s compose file and no Caddy', () => {
        const f = macFixture();
        const r = f.run('deploy/apply.sh');
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(r.stdout).toContain(`apply: mac production PREFLIGHT, images sha-${f.commit}`);
        expect(r.stdout).toContain('images: published, each pinned and built for arm64; configuration: accepted');
        expect(r.stdout).toContain('exposure: nothing running yet (checked again after the roll)');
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
        expect(r.stderr).toMatch(/REFUSED: ghcr\.io\/rodnapamet\/inkquisitor-postgres:16@sha256:a{64} has no arm64 build \(it has: amd64 \)/);
    });

    it('refuses an image whose architectures the registry does not say, rather than waving it through', () => {
        const f = macFixture();
        const r = f.run('deploy/apply.sh', { FAKE_NO_ARCH: 'cloudflare/cloudflared' });
        expect(r.status).toBe(1);
        expect(r.stderr).toMatch(/the registry did not say which architectures cloudflare\/cloudflared:1@sha256:b{64} is built for: refused/);
    });

    it('refuses an image that is not pinned to one build (a bare tag, or a tag with no digest)', () => {
        const f = macFixture();
        for (const image of ['redis:7.4.12-alpine', 'redis', `redis@${DIGEST_A}`]) {
            const r = f.run('deploy/apply.sh', { FAKE_EXTRA_IMAGES: image });
            expect([image, r.status]).toEqual([image, 1]);
            expect(r.stderr).toContain(`REFUSED: ${image} is not pinned to one build`);
        }
        // Another commit's tag of our own images is not this commit's.
        const r = f.run('deploy/apply.sh', { FAKE_EXTRA_IMAGES: `ghcr.io/rodnapamet/inkquisitor:sha-${'0'.repeat(40)}` });
        expect(r.stderr).toContain('is not pinned to one build');
    });

    it('refuses staging, an env file another user could read, and a tunnel token anywhere but its own file', () => {
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { ENVIRONMENT: 'staging' }).stderr).toMatch(/there is no staging on the Mac Mini/);
        const envFile = path.join(f.root, 'env', 'production.env');
        const tunnelFile = path.join(f.root, 'env', 'cloudflared.env');
        chmodSync(envFile, 0o644);
        expect(f.run('deploy/apply.sh').stderr).toMatch(/production\.env must be owned by .+, mode 600/);
        chmodSync(envFile, 0o600);
        // The token in the app's env file would reach web, worker, exporter and migrate.
        const appEnv = readFileSync(envFile, 'utf8');
        for (const line of ['CLOUDFLARE_TUNNEL_TOKEN=x', 'TUNNEL_TOKEN=x']) {
            writeFileSync(envFile, `${appEnv}${line}\n`);
            expect([line, f.run('deploy/apply.sh').stderr]).toEqual([line, expect.stringMatching(/production\.env holds the tunnel token: move it to .+cloudflared\.env/)]);
        }
        writeFileSync(envFile, appEnv);
        chmodSync(tunnelFile, 0o640);
        expect(f.run('deploy/apply.sh').stderr).toMatch(/cloudflared\.env must be owned by .+, mode 600/);
        writeFileSync(tunnelFile, 'TUNNEL_TOKEN=\n');
        chmodSync(tunnelFile, 0o600);
        expect(f.run('deploy/apply.sh').stderr).toMatch(/cloudflared\.env leaves unset: TUNNEL_TOKEN/);
        rmSync(tunnelFile);
        expect(f.run('deploy/apply.sh').stderr).toMatch(/no .+cloudflared\.env: copy deploy\/env\/cloudflared\.env\.example/);
    });

    it('applies with CONFIRM=1: no backup, migrate before the roll, ready through the tunnel, recorded; drift reads it back', () => {
        const f = macFixture();
        const r = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(r.stdout).toContain('no backup before the migration: backups are off on this host (D47)');
        expect(r.stdout).toContain('backups: off on this host (D47): no schedule, no heartbeat');
        expect(r.stdout).toContain('https://site.example.test/api/readyz: ready through the Cloudflare Tunnel');
        expect(r.stdout).toContain('exposure: no container answers from the Mac except through the tunnel');
        // The first apply has no running database to dump.
        expect(r.stdout).not.toContain('a local dump before the migration');
        const calls = f.calls();
        const at = (re: RegExp) => calls.findIndex((c) => re.test(c));
        const order = [/ pull --quiet$/, / up -d --wait .* postgres pgbouncer redis$/, / run --rm --no-deps migrate$/, / up -d --wait .*--remove-orphans$/, /exec -T web wget/, /^curl .*https:\/\/site\.example\.test\/api\/readyz$/].map(at);
        expect(order.every((i) => i >= 0)).toBe(true);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        // The exposure probe ran after the roll, by container IP and by .orb.local name.
        const probes = calls.map((c, i) => [c, i] as const).filter(([c]) => c.startsWith('nc -z'));
        expect(probes.some(([c]) => c.includes('172.20.0.5 3000'))).toBe(true);
        expect(probes.some(([c]) => c.includes('web.inkquisitor-production.orb.local 3000'))).toBe(true);
        expect(probes.every(([, i]) => i > order[order.length - 1])).toBe(true);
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
    it('a failed migration stops the apply under the public log too: nothing is rolled and nothing is recorded (7.4 review)', () => {
        const f = macFixture();
        const { tarball, sha } = f.release(f.commit);
        const r = f.host(['apply', 'production', f.commit, tarball, sha], { APPLY_PUBLIC_LOG: '1', FAKE_FAIL_MIGRATE: '1' });
        expect(r.status).not.toBe(0);
        expect(r.stdout).toMatch(/failed \(exit 1\); the output is in .+ on the host/);
        expect(r.stdout).not.toContain('rolling the services');
        const calls = f.calls();
        const migrate = calls.findIndex((c) => / run --rm --no-deps migrate$/.test(c));
        expect(migrate).toBeGreaterThan(0);
        expect(calls.slice(migrate + 1).filter((c) => / up -d .*--remove-orphans$/.test(c) || c.startsWith('curl'))).toEqual([]);
        expect(existsSync(path.join(f.root, 'production', 'current-commit'))).toBe(false);
        // The tool's own words went to the host's log, not the public output.
        expect(`${r.stdout}${r.stderr}`).not.toContain('P3009');
        const logs = readdirSync(path.join(f.root, 'log'));
        expect(logs.some((l) => readFileSync(path.join(f.root, 'log', l), 'utf8').includes('P3009'))).toBe(true);
    });

    it('rolls back to the previous release: a second commit applied, then ACTION=rollback (7.4 review: SC2318 killed it)', () => {
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        const second = f.nextCommit();
        const applied = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect(applied.stderr).toBe('');
        expect(readFileSync(path.join(f.root, 'production', 'current-commit'), 'utf8').trim()).toBe(second);
        f.clearCalls();
        const back = f.run('deploy/apply.sh', { ACTION: 'rollback', CONFIRM: '1' });
        expect(back.stderr).toBe('');
        expect(back.status).toBe(0);
        expect(back.stdout).toContain(`rolled back: production runs ${f.commit}`);
        expect(readFileSync(path.join(f.root, 'production', 'current-commit'), 'utf8').trim()).toBe(f.commit);
        // No migration on the way back (forward-only), and the previous release's own compose files.
        expect(f.calls().some((c) => c.includes(' migrate'))).toBe(false);
        expect(f.calls().some((c) => c.includes(`releases/${f.commit}/deploy/docker-compose.mac.yml`))).toBe(true);
    });

    it('dumps the running database before a migration, always encrypted: older than 35 days goes first, then all but the newest three', () => {
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        const dir = path.join(f.root, 'dumps', 'production');
        mkdirSync(dir, { recursive: true });
        const day = 24 * 60 * 60 * 1000;
        const plant = (name: string, ageDays: number) => {
            const p = path.join(dir, name);
            writeFileSync(p, 'old');
            const t = new Date(Date.now() - ageDays * day);
            utimesSync(p, t, t);
        };
        // Four recent encrypted dumps, one older than the bound, a plain one an earlier release left, a killed dump's part.
        for (let i = 1; i <= 4; i++) plant(`2026010${i}T000000Z-before-00000000000${i}.dump.age`, 5 - i);
        plant('20251101T000000Z-before-000000000009.dump.age', 36);
        plant('20261201T000000Z-before-000000000008.dump', 1);
        plant('20261201T000000Z-before-000000000007.dump.age.partial', 1);
        f.clearCalls();
        // A file an unquoted star would match in the apply's own directory: the word pg_dump gets would be this name.
        const trap = path.join(f.repo, `${EVIDENCE_DUMP_EXCLUDE.slice(0, -1)}1`);
        writeFileSync(trap, '');
        const r = f.run('deploy/apply.sh', { CONFIRM: '1' });
        rmSync(trap);
        expect(r.stderr).toBe('');
        expect(r.stdout).toContain('pre-migration dump: kept, encrypted (the newest 3 are kept; one older than 35 days goes at the next apply)');
        const calls = f.calls();
        const dump = calls.findIndex((c) => / exec -T postgres pg_dump -U postgres --format=custom --exclude-table-data="Evidence"\* inkquisitor$/.test(c));
        // The evidence room's rows are left out (17.1, D82), by ONE word, exactly room.ts's, its quotes and star intact.
        const words = readFileSync(`${f.log}.pg_dump`, 'utf8').split('\n').filter(Boolean);
        expect(words.slice(words.indexOf('pg_dump'))).toEqual(['pg_dump', '-U', 'postgres', '--format=custom', EVIDENCE_DUMP_EXCLUDE, 'inkquisitor']);
        const migrate = calls.findIndex((c) => / run --rm --no-deps migrate$/.test(c));
        expect(dump).toBeGreaterThan(0);
        expect(dump).toBeLessThan(migrate);
        const kept = readdirSync(dir).sort();
        expect(kept).toEqual([
            '20260103T000000Z-before-000000000003.dump.age',
            '20260104T000000Z-before-000000000004.dump.age',
            expect.stringMatching(new RegExp(`-before-${f.commit.slice(0, 12)}\\.dump\\.age$`)),
        ]);
        const fresh = path.join(dir, kept[2]);
        // Encrypted to the key, never written plain: the age header, then what pg_dump wrote.
        expect(readFileSync(fresh, 'utf8')).toBe('age-encryption.org/v1\nPGDMP-fake-dump');
        expect(statSync(fresh).mode & 0o777).toBe(0o600);
        expect(statSync(dir).mode & 0o777).toBe(0o700);
    });

    it('deletes a dump older than 35 days even when the newest three would keep it: the age bound is its own rule (A-91)', () => {
        // The privacy policy promises both halves (legal.privacy.sections.retention.i11): fewer dumps than the count
        // keeps, so only the age bound can take the old one.
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        const dir = path.join(f.root, 'dumps', 'production');
        mkdirSync(dir, { recursive: true });
        const day = 24 * 60 * 60 * 1000;
        const plant = (name: string, ageDays: number) => {
            const p = path.join(dir, name);
            writeFileSync(p, 'old');
            const t = new Date(Date.now() - ageDays * day);
            utimesSync(p, t, t);
        };
        plant('20251101T000000Z-before-000000000009.dump.age', 36);
        plant('20251103T000000Z-before-000000000008.dump.age', 34);
        const r = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(readdirSync(dir).sort()).toEqual([
            '20251103T000000Z-before-000000000008.dump.age',
            expect.stringMatching(new RegExp(`-before-${f.commit.slice(0, 12)}\\.dump\\.age$`)),
        ]);
    });

    it('refuses to apply without the dump key: no file, an empty one, a key age refuses, or no age at all', () => {
        const f = macFixture();
        const recipients = path.join(f.root, 'env', 'dump-recipients.txt');
        rmSync(recipients);
        const none = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect(none.status).toBe(1);
        expect(none.stderr).toMatch(/no .+dump-recipients\.txt: the pre-migration dump is always encrypted/);
        // Refused in the preflight: nothing was pulled, started or migrated.
        expect(f.calls().some((c) => / (pull|up|run) /.test(c))).toBe(false);
        writeFileSync(recipients, '');
        expect(f.run('deploy/apply.sh').stderr).toMatch(/no .+dump-recipients\.txt/);
        writeFileSync(recipients, 'invalid\n');
        expect(f.run('deploy/apply.sh').stderr).toMatch(/age refuses the key\(s\) in .+dump-recipients\.txt/);
        writeFileSync(recipients, 'age1examplepublickeyonly\n');
        rmSync(path.join(f.base, 'bsd-shims', 'age'));
        expect(f.run('deploy/apply.sh').stderr).toMatch(/age is not installed \(brew install age\)/);
    });

    it('a failed dump stops the apply before anything is migrated', () => {
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        f.clearCalls();
        const r = f.run('deploy/apply.sh', { CONFIRM: '1', FAKE_FAIL_DUMP: '1' });
        expect(r.status).toBe(1);
        expect(r.stderr).toMatch(/the pre-migration dump failed: nothing was migrated or rolled/);
        expect(f.calls().some((c) => / migrate$/.test(c) || / --remove-orphans$/.test(c))).toBe(false);
        expect(readdirSync(path.join(f.root, 'dumps', 'production'))).toEqual([]);
    });

    it('records the release before the roll: a roll that fails leaves current naming what runs, and a rollback returns one release (A-85)', () => {
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        const second = f.nextCommit();
        const failed = f.run('deploy/apply.sh', { CONFIRM: '1', FAKE_FAIL_ROLL: '1' });
        expect(failed.status).not.toBe(0);
        const read = (name: string) => readFileSync(path.join(f.root, 'production', name), 'utf8').trim();
        expect(read('current-commit')).toBe(second);
        expect(read('previous-commit')).toBe(f.commit);
        const back = f.run('deploy/apply.sh', { ACTION: 'rollback', CONFIRM: '1' });
        expect(back.stderr).toBe('');
        expect(back.stdout).toContain(`rolled back: production runs ${f.commit}`);
    });

    it('binds every container file from <root>/production/mounts, copied from the release in place (A-88)', () => {
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        const mounts = path.join(f.root, 'production', 'mounts');
        expect(new Set(f.mountsDirs())).toEqual(new Set([mounts]));
        const release = path.join(f.root, 'releases', f.commit);
        for (const rel of ['prisma/init-roles.sh', 'deploy/caddy/Caddyfile']) expect(readFileSync(path.join(mounts, rel), 'utf8')).toBe(readFileSync(path.join(release, rel), 'utf8'));
        const caddy = path.join(mounts, 'deploy/caddy/Caddyfile');
        const inode = inodeOf(caddy);
        const second = f.nextCommit(); // changes the Caddyfile
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        expect(readFileSync(caddy, 'utf8')).toBe(readFileSync(path.join(f.root, 'releases', second, 'deploy/caddy/Caddyfile'), 'utf8'));
        // Written into the same file: a container bound to the directory sees it.
        expect(inodeOf(caddy)).toBe(inode);
        // The drift check reads the copies too: one edited by hand is drift.
        expect(f.run('deploy/check-drift.sh').status).toBe(0);
        writeFileSync(caddy, 'edited by hand\n');
        const drift = f.run('deploy/check-drift.sh');
        expect(drift.status).toBe(1);
        expect(drift.stdout).toContain('mounts/deploy/caddy/Caddyfile: differs from the release (the copy a container binds)');
    });

    it('reports a file added by hand under the bound copies as drift: in a bound directory at any depth, and anywhere the release has a directory (round 3 review)', () => {
        // Caddy binds all of deploy/caddy, so a file added there is inside the Caddy container. Only a copy a newer
        // release left after a rollback is skipped (the rollback case below), never one a bind of the running release covers.
        const f = macFixture();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        expect(f.run('deploy/check-drift.sh').status).toBe(0);
        const mounts = path.join(f.root, 'production', 'mounts');
        for (const rel of ['deploy/caddy/extra.caddy', 'deploy/caddy/sites/extra.caddy', 'prisma/extra.sql', 'notes.txt']) {
            const added = path.join(mounts, rel);
            mkdirSync(path.dirname(added), { recursive: true });
            writeFileSync(added, 'added by hand\n');
            const drift = f.run('deploy/check-drift.sh');
            expect([rel, drift.status, drift.stdout]).toEqual([rel, 1, expect.stringContaining(`mounts/${rel}: differs from the release (the copy a container binds)`)]);
            rmSync(added);
        }
        expect(f.run('deploy/check-drift.sh').status).toBe(0);
    });

    it('recreates ClamAV after the roll when its clamd.conf changed and the roll kept it, and at no other time (owner decision 9)', () => {
        const f = macFixture();
        const recreations = () => f.calls().filter((c) => / up -d .*--force-recreate clamav$/.test(c));
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        const conf = path.join(f.root, 'production', 'mounts', 'deploy/clamav/clamd.conf');
        expect(readFileSync(conf, 'utf8')).toBe(readFileSync(path.join(f.root, 'releases', f.commit, 'deploy/clamav/clamd.conf'), 'utf8'));
        const inode = inodeOf(conf);
        expect(recreations()).toEqual([]);
        // A release that changes another file leaves ClamAV alone.
        f.nextCommit();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1' }).status).toBe(0);
        expect(recreations()).toEqual([]);
        // One that changes clamd.conf: written into the same file, and ClamAV recreated once, after the roll.
        const changed = f.nextCommit('deploy/clamav/clamd.conf');
        f.clearCalls();
        const applied = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect([applied.status, applied.stderr]).toEqual([0, '']);
        expect(applied.stdout).toContain('clamav: recreated with the changed clamd.conf');
        expect(readFileSync(conf, 'utf8')).toBe(readFileSync(path.join(f.root, 'releases', changed, 'deploy/clamav/clamd.conf'), 'utf8'));
        expect(inodeOf(conf)).toBe(inode);
        const calls = f.calls();
        const roll = calls.findIndex((c) => / up -d .*--remove-orphans$/.test(c));
        expect(recreations()).toHaveLength(1);
        expect(calls.indexOf(recreations()[0])).toBeGreaterThan(roll);
        expect(roll).toBeGreaterThanOrEqual(0);
        // When the roll already recreated it (its configuration moved), it is not recreated a second time.
        f.nextCommit('deploy/clamav/clamd.conf');
        f.clearCalls();
        expect(f.run('deploy/apply.sh', { CONFIRM: '1', FAKE_CLAMAV_ROLL_RECREATES: '1' }).status).toBe(0);
        expect(recreations()).toEqual([]);
    });

    it('rolls back to a release that ships no copy of a file a newer one binds: the newer copy is left in place, and no drift (round 3 review)', () => {
        // ACTION=rollback pipes the checkout's own remote.sh, whose bound-file list may name a file the older release
        // never shipped (clamd.conf, owner decision 9, rolled back to a release before it): that one is skipped.
        const f = macFixture();
        const git = (...args: string[]) => execFileSync('git', args, { cwd: f.repo, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
        const conf = 'deploy/clamav/clamd.conf';
        const file = (rel: string) => path.join(f.repo, rel);
        const newer = {
            set: readFileSync(file('deploy/deploy-set.txt'), 'utf8'),
            mac: readFileSync(file('deploy/docker-compose.mac.yml'), 'utf8'),
            remote: readFileSync(file('deploy/vm-apply/remote.sh'), 'utf8'),
            conf: readFileSync(file(conf), 'utf8'),
        };
        // The older release: clamd.conf in neither its deploy set, its Mac Mini compose file nor its bound-file list.
        const olderMac = newer.mac.replace(/\n {8}# \(4\):[^\n]*\n {8}volumes:\n {12}- [^\n]*clamd\.conf:\/etc\/clamav\/clamd\.conf:ro/, '');
        const olderRemote = newer.remote.replace(' deploy/clamav/clamd.conf)', ')');
        expect(olderMac).not.toContain('clamd.conf:/etc/clamav/clamd.conf');
        expect(olderRemote).toContain('readonly MOUNTED_FILES=(prisma/init-roles.sh deploy/caddy/Caddyfile)');
        writeFileSync(file('deploy/deploy-set.txt'), newer.set.split('\n').filter((l) => l.trim() !== conf).join('\n'));
        writeFileSync(file('deploy/docker-compose.mac.yml'), olderMac);
        writeFileSync(file('deploy/vm-apply/remote.sh'), olderRemote);
        git('rm', '-q', conf);
        git('commit', '-q', '-am', 'older', '--no-verify');
        git('push', '-q', 'origin', 'main');
        const older = git('rev-parse', 'HEAD');
        const first = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect([first.status, first.stderr]).toEqual([0, '']);
        expect(existsSync(path.join(f.root, 'releases', older, conf))).toBe(false);
        // The newer release: the file shipped and bound again.
        writeFileSync(file('deploy/deploy-set.txt'), newer.set);
        writeFileSync(file('deploy/docker-compose.mac.yml'), newer.mac);
        writeFileSync(file('deploy/vm-apply/remote.sh'), newer.remote);
        mkdirSync(path.dirname(file(conf)), { recursive: true });
        writeFileSync(file(conf), newer.conf);
        git('add', '-A');
        git('commit', '-q', '-m', 'newer', '--no-verify');
        git('push', '-q', 'origin', 'main');
        const second = git('rev-parse', 'HEAD');
        const applied = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect([applied.status, applied.stderr]).toEqual([0, '']);
        const copy = path.join(f.root, 'production', 'mounts', conf);
        expect(readFileSync(copy, 'utf8')).toBe(newer.conf);
        // Back to the older release, with the newer checkout's remote.sh.
        f.clearCalls();
        const back = f.run('deploy/apply.sh', { ACTION: 'rollback', CONFIRM: '1' });
        expect([back.status, back.stderr]).toEqual([0, '']);
        expect(back.stdout).toContain(`rolled back: production runs ${older}`);
        expect(readFileSync(path.join(f.root, 'production', 'current-commit'), 'utf8').trim()).toBe(older);
        expect(readFileSync(path.join(f.root, 'production', 'previous-commit'), 'utf8').trim()).toBe(second);
        expect(f.calls().some((c) => c.includes(`releases/${older}/deploy/docker-compose.mac.yml`) && / up -d .*--remove-orphans$/.test(c))).toBe(true);
        // The copy stays as it was (nothing in the older release binds it; a rollback that failed part way would
        // leave the newer containers binding it), and it is not drift: the running release ships no such file, has no
        // directory where it sits and binds nothing that holds it.
        expect(readFileSync(copy, 'utf8')).toBe(newer.conf);
        const drift = f.run('deploy/check-drift.sh');
        expect([drift.status, drift.stdout]).toEqual([0, expect.not.stringContaining('mounts/deploy/clamav')]);
        // Rolled forward again, it is the release's copy once more.
        f.clearCalls();
        const forward = f.run('deploy/apply.sh', { CONFIRM: '1' });
        expect([forward.status, forward.stderr]).toEqual([0, '']);
        expect(readFileSync(copy, 'utf8')).toBe(newer.conf);
    });

    it('refuses a deploy root inside a git work tree, before writing anything (A-86)', () => {
        const f = macFixture();
        // A root that is a link INTO a checkout is inside it: the walk reads the path as the filesystem has it.
        const target = path.join(f.repo, 'linked-target');
        mkdirSync(target);
        const link = path.join(f.base, 'linked-root');
        symlinkSync(target, link);
        // The work tree as the filesystem names it (a macOS temporary directory is itself behind a link).
        const tree = realpathSync(f.repo);
        // ~/inkquisitor IS the checkout `git clone …/Inkquisitor` makes in ~ on macOS's case-insensitive disk.
        for (const inside of [f.repo, path.join(f.repo, 'deploy-root'), path.join(f.repo, 'a', 'b'), link, path.join(link, 'not-yet')]) {
            const before = existsSync(inside) ? readdirSync(inside).sort() : null;
            const r = f.run('deploy/apply.sh', { CONFIRM: '1', INKQ_ROOT: inside });
            expect([inside, r.status]).toEqual([inside, 1]);
            expect(r.stderr).toContain(`the deploy root ${inside} is inside the git work tree at ${tree}`);
            expect(existsSync(inside) ? readdirSync(inside).sort() : null).toEqual(before);
        }
        expect(readdirSync(target)).toEqual([]);
        expect(f.calls().some((c) => c.startsWith('docker compose --project-name'))).toBe(false);
    });

    it('refuses to go on while a container answers from the Mac, by IP or as an .orb.local name (OrbStack\'s access left on)', () => {
        for (const open of ['172.20.0.5', 'orb.local']) {
            const f = macFixture();
            writeFileSync(path.join(f.base, 'running'), '');
            const r = f.run('deploy/apply.sh', { FAKE_NC_OPEN: open });
            expect([open, r.status]).toEqual([open, 1]);
            expect(r.stderr).toMatch(/the Mac reaches the stack around the tunnel: web:3000 .*Turn off OrbStack's container domains and IP access/);
        }
        // After a roll, too: the apply stops, with the release it rolled recorded as what runs (A-85).
        const f = macFixture();
        const r = f.run('deploy/apply.sh', { CONFIRM: '1', FAKE_NC_OPEN: 'orb.local' });
        expect(r.status).toBe(1);
        expect(r.stderr).toMatch(/the Mac reaches the stack around the tunnel/);
        expect(readFileSync(path.join(f.root, 'production', 'current-commit'), 'utf8').trim()).toBe(f.commit);
    });

    it('under the public log, a configuration Compose refuses is named by its variables only, never printed', () => {
        const f = macFixture();
        const { tarball, sha } = f.release(f.commit);
        const r = f.host(['preflight', 'production', f.commit, tarball, sha], { APPLY_PUBLIC_LOG: '1', FAKE_CONFIG_FAIL: '1' });
        expect(r.status).toBe(1);
        expect(r.stderr).toMatch(/Compose refuses the configuration \(unset: SECRET_THING ; the whole message is in .+ on the host\)/);
        expect(`${r.stdout}${r.stderr}`).not.toContain('hunter2');
        expect(`${r.stdout}${r.stderr}`).not.toContain('DATABASE_URL');
    });

    it('refuses a release tarball holding a path outside the deploy set', () => {
        const f = macFixture();
        const staging = path.join(f.base, 'evil');
        mkdirSync(path.join(staging, 'deploy'), { recursive: true });
        writeFileSync(path.join(staging, 'deploy', 'docker-compose.prod.yml'), 'x');
        writeFileSync(path.join(staging, 'evil.sh'), 'x');
        const tarball = path.join(f.base, 'evil.tar');
        execFileSync('tar', ['-cf', tarball, '-C', staging, 'deploy', 'evil.sh']);
        const sha = createHash('sha256').update(readFileSync(tarball)).digest('hex');
        const r = f.host(['preflight', 'production', f.commit, tarball, sha]);
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('the release tarball holds a path outside the deploy set');
        expect(existsSync(path.join(f.root, 'releases', f.commit))).toBe(false);
    });

    it('runs one action at a time: a live holder refuses, a dead one is taken over, and the lock goes when the action ends', () => {
        const f = macFixture();
        const lock = path.join(f.root, '.apply.lock');
        const present = (p: string) => {
            try {
                lstatSync(p);
                return true;
            } catch {
                return false;
            }
        };
        symlinkSync(`pid-${process.pid}`, lock);
        const held = f.run('deploy/apply.sh');
        expect(held.status).toBe(1);
        expect(held.stderr).toContain(`another action is running on this host (pid ${process.pid})`);
        expect(f.calls().some((c) => c.startsWith('docker compose --project-name'))).toBe(false);
        rmSync(lock);
        symlinkSync('pid-2147483646', lock);
        const taken = f.run('deploy/apply.sh');
        expect(taken.stderr).toBe('');
        expect(taken.status).toBe(0);
        expect(present(lock)).toBe(false);
        expect(present(`${lock}.takeover`)).toBe(false);
    });

    it('a lock whose holder is still writing it is live, never stale; nor is one another taker is taking over (A-122)', () => {
        const f = macFixture();
        const lock = path.join(f.root, '.apply.lock');
        // An earlier release's lock: a directory whose pid file is not written yet (taken a moment ago).
        mkdirSync(lock);
        writeFileSync(path.join(lock, 'marker'), '');
        const r = f.run('deploy/apply.sh');
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('an apply lock left by an earlier release is in the way');
        expect(existsSync(path.join(lock, 'marker'))).toBe(true);
        rmSync(lock, { recursive: true });
        // A stale lock another action is already taking over: the second taker waits, removing neither.
        symlinkSync('pid-2147483646', lock);
        mkdirSync(`${lock}.takeover`);
        const second = f.run('deploy/apply.sh');
        expect(second.status).toBe(1);
        expect(second.stderr).toContain('another action is taking over a stale apply lock');
        expect(lstatSync(lock).isSymbolicLink()).toBe(true);
        expect(existsSync(`${lock}.takeover`)).toBe(true);
        expect(f.calls().some((c) => c.startsWith('docker compose --project-name'))).toBe(false);
    });

    // An apply of an OLDER commit pipes that commit's own remote.sh, so its lock code runs beside this one. This is
    // take_lock as every release before the link lock wrote it (deploy/vm-apply/remote.sh at fa0f5355), verbatim.
    const EARLIER_RELEASE_TAKE_LOCK = `take_lock() {
    local lock="\${INKQ_ROOT}/.apply.lock" holder
    mkdir -p "$INKQ_ROOT"
    if ! mkdir "$lock" 2> /dev/null; then
        holder="$(cat "\${lock}/pid" 2> /dev/null || true)"
        if [[ -n "$holder" ]] && kill -0 "$holder" 2> /dev/null; then die "another action is running on this host (pid \${holder}): wait for it to finish"; fi
        rm -rf "\${lock:?}"
        mkdir "$lock" 2> /dev/null || die "could not take the apply lock (\${lock})"
    fi
    printf '%s\\n' "$$" > "\${lock}/pid"
    trap 'rm -rf "\${INKQ_ROOT:?}/.apply.lock"' EXIT
}`;

    it('an earlier release\'s lock code, run while an action holds the lock, reads a live holder and refuses (deploy-1)', () => {
        const f = macFixture();
        const hook = path.join(f.base, 'earlier-release.sh');
        writeFileSync(
            hook,
            [
                'set -euo pipefail',
                'die() { printf \'REFUSED: %s\\n\' "$*" >&2; exit 1; }',
                EARLIER_RELEASE_TAKE_LOCK,
                'if ( take_lock ); then echo "AN EARLIER RELEASE TOOK THE LOCK"; fi',
                '[[ -L "$INKQ_ROOT/.apply.lock" ]] && echo "the lock is still a link"',
                'cat "$INKQ_ROOT/.apply.lock/pid"',
                '',
            ].join('\n'),
        );
        const r = f.run('deploy/apply.sh', { FAKE_DURING_LOCK: hook });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        const during = readFileSync(`${hook}.out`, 'utf8');
        const refused = /REFUSED: another action is running on this host \(pid (\d+)\): wait for it to finish/.exec(during);
        expect([during, refused === null]).toEqual([during, false]);
        expect(during).not.toContain('TOOK THE LOCK');
        expect(during).toContain('the lock is still a link');
        // The holder it read is the action's own: the pid its link names.
        expect(during.trim().split('\n').pop()).toBe(refused![1]);
        // And the action, done, took its lock and its holder's directory away.
        expect(existsSync(path.join(f.root, '.apply.lock'))).toBe(false);
        expect(readdirSync(f.root).filter((n) => n.startsWith('pid-') || n.startsWith('.apply.lock'))).toEqual([]);
    });

    it('a directory lock an earlier release takes in the moment before the link is not taken for this action\'s (deploy-1)', () => {
        const f = macFixture();
        const lock = path.join(f.root, '.apply.lock');
        // ln, as an earlier release's take_lock wins the moment between this one's check and its link.
        const race = path.join(f.base, 'race-bin');
        mkdirSync(race);
        writeFileSync(
            path.join(race, 'ln'),
            `#!${which('bash')}\nlast="\${!#}"\nif [[ "$last" == */.apply.lock && ! -e "$last" ]]; then mkdir "$last"; printf '%s\\n' "${process.pid}" > "$last/pid"; fi\nexec ${which('ln')} "$@"\n`,
        );
        chmodSync(path.join(race, 'ln'), 0o755);
        const r = f.run('deploy/apply.sh', { PATH: `${race}:${f.env().PATH}` });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('an apply lock left by an earlier release is in the way');
        expect(f.calls().some((c) => c.startsWith('docker compose --project-name'))).toBe(false);
        // The earlier release's lock is left exactly as it made it: no link of this action's inside it.
        expect(readdirSync(lock)).toEqual(['pid']);
        expect(readFileSync(path.join(lock, 'pid'), 'utf8')).toBe(`${process.pid}\n`);
        expect(readdirSync(f.root).filter((n) => n.startsWith('pid-'))).toEqual([]);
    });
});
