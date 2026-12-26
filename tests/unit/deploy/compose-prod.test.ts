/**
 * deploy/docker-compose.prod.yml, the repo-canonical production and staging stack (7.4, D47). Each assertion is one a
 * careless edit undoes with nothing failing until a deploy: a secret inlined or defaulted, a port published to the
 * world, an image that floats, an auto-updater, a service with no health check, the exporter's sandbox options lost,
 * the embedding model changed, a migration run from a web start. Parsed as YAML (anchors and merge keys resolved),
 * so each is on a value. Where the Docker CLI is installed, Compose itself also reads the file with dummy values.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';
import { EXPORT_MAX_BYTES } from '@/lib/export/options';
import { PRODUCTION_EMBEDDING } from '@/lib/launch/checklist';
import { SHUTDOWN_HTTP_DRAIN_MS, SHUTDOWN_TOTAL_CEILING_MS } from '@/lib/observability/shutdown-budget';
import { CHUNK_MAX_TOKENS } from '@/lib/sources/vocabulary';
import { REPO_ROOT } from '../../helpers/repo-files';

const FILE = path.join(REPO_ROOT, 'deploy/docker-compose.prod.yml');
const text = readFileSync(FILE, 'utf8');
/** The file with its comments removed: what Compose reads. */
const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

interface Service {
    image: string;
    profiles?: string[];
    ports?: string[];
    environment?: Record<string, string>;
    env_file?: unknown;
    healthcheck?: { test: string[] };
    security_opt?: string[];
    command?: string[];
    entrypoint?: string[];
    restart?: string;
    logging?: { driver: string; options: Record<string, string> };
    mem_limit?: string;
    networks?: unknown;
    stop_grace_period?: string;
}
const doc = parse(text, { merge: true }) as { name: string; services: Record<string, Service>; networks: Record<string, unknown>; volumes: Record<string, unknown> };
const services = doc.services;

const APP_SERVICES = ['web', 'worker', 'exporter', 'migrate'];
const LONG_RUNNING = Object.keys(services).filter((s) => s !== 'migrate');

describe('the production compose file', () => {
    it('is named per environment and runs the stack D47 decided, with no scheduler container and no auto-updater', () => {
        expect(doc.name).toBe('inkquisitor-${DEPLOY_ENVIRONMENT:?DEPLOY_ENVIRONMENT is required (production or staging); deploy/apply.sh sets it}');
        expect(Object.keys(services).sort()).toEqual(['caddy', 'clamav', 'exporter', 'migrate', 'pgbouncer', 'postgres', 'redis', 'tei', 'web', 'worker']);
        expect(code).not.toMatch(/watchtower|ouroboros|diun/i);
    });

    it('the app containers get a stop grace their shutdown fits in, not Docker’s 10 s (audit A-80)', () => {
        const seconds = (v: string | undefined) => {
            const m = /^(\d+)s$/.exec(v ?? '');
            if (!m) throw new Error(`a stop_grace_period in seconds: ${v}`);
            return Number(m[1]);
        };
        // The web tier: Next's HTTP drain, then every shutdown stage, with two seconds to spare.
        expect(seconds(services.web.stop_grace_period)).toBeGreaterThanOrEqual((SHUTDOWN_HTTP_DRAIN_MS + SHUTDOWN_TOTAL_CEILING_MS) / 1000 + 2);
        // The worker and the exporter wait for the job in hand to reach its next step after the abort.
        for (const name of ['worker', 'exporter']) expect([name, seconds(services[name].stop_grace_period)]).toEqual([name, expect.any(Number)]);
        expect(seconds(services.worker.stop_grace_period)).toBeGreaterThanOrEqual(seconds(services.web.stop_grace_period));
        expect(seconds(services.exporter.stop_grace_period)).toBeGreaterThanOrEqual(seconds(services.web.stop_grace_period));
    });

    it('every secret is a `:?` reference: never inlined, never defaulted', () => {
        for (const name of ['POSTGRES_PASSWORD', 'REDIS_PASSWORD', 'DATA_ENCRYPTION_KEY', 'AUTH_SECRET']) {
            const refs = code.match(new RegExp(`\\$\\{${name}[^}]*\\}`, 'g')) ?? [];
            expect([name, refs.length > 0]).toEqual([name, true]);
            for (const r of refs) expect(r.startsWith(`\${${name}:?`)).toBe(true);
        }
        expect(code).not.toMatch(/\$\{[A-Z_]*(PASSWORD|SECRET|KEY)[A-Z_]*:-/);
    });

    it('only Caddy publishes ports, and only 80 and 443; any other published port would bind 127.0.0.1', () => {
        for (const [name, s] of Object.entries(services)) {
            if (name === 'caddy') expect(s.ports).toEqual(['80:80', '443:443', '443:443/udp']);
            else for (const p of s.ports ?? []) expect([name, p.startsWith('127.0.0.1:')]).toEqual([name, true]);
        }
        expect(services.caddy.profiles).toEqual(['edge']);
    });

    it('every image is pinned: ours by the commit apply.sh names, every other by version and digest', () => {
        for (const [name, s] of Object.entries(services)) {
            if (APP_SERVICES.includes(name)) {
                const repo = name === 'exporter' ? 'inkquisitor-exporter' : 'inkquisitor';
                expect(s.image).toMatch(new RegExp(`^ghcr\\.io/rodnapamet/${repo}:\\$\\{INKQUISITOR_IMAGE_TAG:\\?`));
            } else {
                expect([name, s.image]).toEqual([name, expect.stringMatching(/^[a-z0-9./_-]+:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}$/)]);
            }
        }
    });

    it('the Postgres image is the one deploy/postgres builds, by its immutable per-build tag', () => {
        expect(services.postgres.image).toMatch(/^ghcr\.io\/rodnapamet\/inkquisitor-postgres:16-alpine-pgvector[0-9.]+-\d{8}-[0-9a-f]{9}@sha256:/);
    });

    it('every long-running service has a health check and a restart policy, and rotates its logs', () => {
        for (const name of LONG_RUNNING) {
            const s = services[name];
            expect([name, Array.isArray(s.healthcheck?.test)]).toEqual([name, true]);
            expect([name, s.restart]).toEqual([name, 'unless-stopped']);
            expect([name, s.logging?.driver, s.logging?.options['max-size']]).toEqual([name, 'json-file', '10m']);
        }
        // the app's health checks call the product's probes, not a port
        expect(services.web.healthcheck!.test.join(' ')).toContain('/api/readyz');
        expect(services.worker.healthcheck!.test.join(' ')).toContain('dist/worker-healthcheck.mjs');
        expect(services.exporter.healthcheck!.test.join(' ')).toContain('dist/exporter-healthcheck.mjs');
    });

    it('the exporter keeps its sandbox options: the pinned seccomp profile, never unconfined seccomp', () => {
        expect(services.exporter.security_opt).toEqual(['seccomp=./exporter/seccomp.json', 'apparmor=unconfined', 'systempaths=unconfined', 'no-new-privileges:true']);
    });

    it('the exporter holds no capability, a read-only root with /tmp in memory, and a process bound (7.4 review)', () => {
        const e = services.exporter as Service & Record<string, unknown>;
        expect(e.cap_drop).toEqual(['ALL']);
        expect(e.cap_add).toBeUndefined();
        expect(e.privileged).toBeUndefined();
        expect(e.read_only).toBe(true);
        // Sized (issue #96): it takes one EPUB the export may hand out, and stays well inside the container's memory.
        expect(e.tmpfs).toEqual(['/tmp:size=256m']);
        expect(256 * 1024 * 1024).toBeGreaterThan(EXPORT_MAX_BYTES);
        expect(256).toBeLessThan(Number(/^(\d+)m$/.exec(String(e.mem_limit))![1]) / 4);
        expect(typeof e.pids_limit).toBe('number');
        expect(e.pids_limit as number).toBeGreaterThanOrEqual(512);
        expect(code).not.toMatch(/seccomp[=:]unconfined|privileged:\s*true/);
    });

    it('migrations run only as the `migrate` tool, never from a web start', () => {
        expect(services.migrate.profiles).toEqual(['tools']);
        expect(services.migrate.entrypoint).toEqual(['./node_modules/.bin/prisma', 'migrate', 'deploy']);
        expect(services.web.environment?.MIGRATE_ON_START).toBe('0');
    });

    it('every app service reads the env file and gets the production embedding model from this file', () => {
        for (const name of APP_SERVICES) {
            const e = services[name].environment!;
            expect(services[name].env_file).toEqual([{ path: expect.stringContaining('${INKQUISITOR_ENV_FILE:?'), required: true }]);
            expect([name, e.EMBEDDING_PROVIDER, e.EMBEDDING_TEI_MODEL, e.EMBEDDING_TEI_DIMENSIONS, e.EMBEDDING_TEI_QUERY_PREFIX, e.EMBEDDING_TEI_PASSAGE_PREFIX]).toEqual([
                name,
                'tei',
                PRODUCTION_EMBEDDING.model,
                String(PRODUCTION_EMBEDDING.dimensions),
                PRODUCTION_EMBEDDING.queryPrefix,
                PRODUCTION_EMBEDDING.passagePrefix,
            ]);
            expect(e.NODE_ENV).toBe('production');
        }
        const tei = services.tei.command!;
        expect(tei.slice(0, 2)).toEqual(['--model-id', PRODUCTION_EMBEDDING.model]);
        expect(tei[tei.indexOf('--revision') + 1]).toMatch(/^\$\{TEI_MODEL_REVISION:\?/);
        // TEI gets no env file: no secret of the stack reaches it
        expect(services.tei.env_file).toBeUndefined();
    });

    it('the edge network is the only one shared by the two projects', () => {
        expect(doc.networks.edge).toEqual({ name: 'inkquisitor-edge', external: true });
        for (const [name, s] of Object.entries(services)) {
            const nets = s.networks === undefined ? [] : Array.isArray(s.networks) ? s.networks : Object.keys(s.networks as object);
            if (nets.includes('edge')) expect(['caddy', 'web']).toContain(name);
        }
    });

    it('the Caddyfile serves the domains D47 named, and staging is not indexed', () => {
        const caddy = readFileSync(path.join(REPO_ROOT, 'deploy/caddy/Caddyfile'), 'utf8');
        expect(caddy).toMatch(/^prosveta\.club \{/m);
        expect(caddy).toMatch(/reverse_proxy web-production:3000/);
        expect(caddy).toMatch(/^staging\.prosveta\.club \{[\s\S]*?X-Robots-Tag "noindex, nofollow"[\s\S]*?reverse_proxy web-staging:3000/m);
    });

    it('Compose itself accepts the file with every required variable set, and refuses it with one missing', () => {
        const probe = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' });
        if (probe.error || probe.status !== 0) {
            // CI's runners carry the Docker CLI; a machine without it is checked by the parsed assertions above.
            expect(process.env.CI).toBeFalsy();
            return;
        }
        const dir = mkdtempSync(path.join(os.tmpdir(), 'compose-prod-'));
        const envFile = path.join(dir, 'production.env');
        const vars = ['POSTGRES_PASSWORD=p0', 'REDIS_PASSWORD=r0', 'DATA_ENCRYPTION_KEY=k0', 'AUTH_SECRET=a0', `TEI_MODEL_REVISION=${'0'.repeat(40)}`];
        writeFileSync(envFile, `${vars.join('\n')}\n`);
        const run = (extra: Record<string, string>) =>
            spawnSync('docker', ['compose', '--env-file', envFile, '--file', FILE, '--profile', 'edge', '--profile', 'tools', 'config', '--quiet'], {
                encoding: 'utf8',
                env: { PATH: process.env.PATH, HOME: process.env.HOME, DEPLOY_ENVIRONMENT: 'production', INKQUISITOR_IMAGE_TAG: `sha-${'0'.repeat(40)}`, INKQUISITOR_ENV_FILE: envFile, INKQUISITOR_MOUNTS_DIR: path.join(dir, 'mounts'), ...extra } as unknown as NodeJS.ProcessEnv,
            });
        expect(run({}).status).toBe(0);
        writeFileSync(envFile, `${vars.slice(1).join('\n')}\n`);
        const refused = run({});
        expect(refused.status).not.toBe(0);
        expect(refused.stderr).toContain('POSTGRES_PASSWORD');
    });
});

describe('the Mac Mini\'s compose file (deploy/docker-compose.mac.yml)', () => {
    const macText = readFileSync(path.join(REPO_ROOT, 'deploy/docker-compose.mac.yml'), 'utf8');
    const mac = (parse(macText, { merge: true }) as { services: Record<string, Service & Record<string, unknown>> }).services;

    it('holds exactly its four differences: the tunnel, TEI\'s arm64 build of the same release, the 16 GB budget and ClamAV\'s reload', () => {
        expect(Object.keys(mac).sort()).toEqual(['clamav', 'cloudflared', 'postgres', 'tei', 'web', 'worker']);
        expect(Object.keys(mac.tei).sort()).toEqual(['command', 'image', 'mem_limit']);
        const version = (image: string) => /:(?:cpu-(?:arm64-)?)?([0-9.]+)@/.exec(image)?.[1];
        expect(mac.tei.image).toMatch(/^ghcr\.io\/huggingface\/text-embeddings-inference:cpu-arm64-[0-9.]+@sha256:[0-9a-f]{64}$/);
        expect(version(mac.tei.image)).toBe(version(services.tei.image));
        // The base file's command restated whole (Compose replaces it), with only the batch-token bound its own.
        expect(services.tei.command!.slice(-2)).toEqual(['--max-batch-tokens', '3072']);
        expect(mac.tei.command).toEqual([...services.tei.command!.slice(0, -1), '2560']);
        for (const name of ['web', 'worker', 'postgres', 'clamav']) {
            const allowed = name === 'web' || name === 'worker' ? ['environment', 'mem_limit'] : name === 'clamav' ? ['mem_limit', 'volumes'] : ['mem_limit'];
            expect([name, Object.keys(mac[name]).sort()]).toEqual([name, allowed]);
        }
        expect(mac.web.environment).toEqual({ NODE_OPTIONS: '--max-old-space-size=896' });
        expect(mac.worker.environment).toEqual({ NODE_OPTIONS: '--max-old-space-size=768' });
        // ClamAV's one addition is its clamd.conf, bound read-only over the image's (tests/unit/deploy/clamd-conf.test.ts).
        expect((mac.clamav as { volumes?: string[] }).volumes).toEqual([expect.stringMatching(/^\$\{INKQUISITOR_MOUNTS_DIR:\?[^}]*\}\/deploy\/clamav\/clamd\.conf:\/etc\/clamav\/clamd\.conf:ro$/)]);
    });

    it('bounds the embedding service above a whole source passage on both hosts, or its end is in no vector', () => {
        // With --auto-truncate a smaller bound cuts the text with no error, and no revision records it
        // (docs/deployment.md, "Memory"). A tenth over our estimate is for the prefix and the model's own count.
        for (const [host, command] of [['vm', services.tei.command!], ['mac', mac.tei.command!]] as const) {
            const at = command.indexOf('--max-batch-tokens');
            const bound = at === -1 ? Infinity : Number(command[at + 1]); // no flag: TEI's own 16384
            expect([host, bound >= CHUNK_MAX_TOKENS * 1.1]).toEqual([host, true]);
            // Above 3072 the service was killed at warm-up, or sat at its cap, on the amd64 build ("Memory", measured).
            expect([host, bound <= 3072]).toEqual([host, true]);
        }
    });

    it('fits a 16 GB Mac Mini: every limit on the Mac sums under the 12 GB OrbStack is given, with room for its own Linux', () => {
        const mb = (v: string | undefined) => {
            const m = /^(\d+)m$/.exec(v ?? '');
            if (!m) throw new Error(`a mem_limit in MB: ${v}`);
            return Number(m[1]);
        };
        const onMac = Object.keys(services).filter((n) => n !== 'caddy' && n !== 'migrate');
        let total = mb(mac.cloudflared.mem_limit);
        for (const n of onMac) total += mb(mac[n]?.mem_limit ?? services[n].mem_limit);
        // 11.25 GB of caps (owner decision 16, 2026-12-26): OrbStack's own Linux keeps about 768 MB of its 12 GB.
        expect(total).toBeLessThanOrEqual(11.25 * 1024);
        // Each V8 heap stays below its container's limit.
        for (const n of ['web', 'worker']) {
            const heap = Number(/--max-old-space-size=(\d+)/.exec(mac[n].environment!.NODE_OPTIONS)?.[1]);
            expect(heap).toBeLessThan(mb(mac[n].mem_limit) * 0.75);
        }
    });

    it('the tunnel: pinned by version and digest, its token in its OWN env file and in no other container\'s, health-checked, no port', () => {
        const c = mac.cloudflared;
        expect(c.image).toMatch(/^cloudflare\/cloudflared:[0-9.]+@sha256:[0-9a-f]{64}$/);
        expect(c.environment).toBeUndefined();
        expect(c.env_file).toEqual([{ path: expect.stringMatching(/^\$\{INKQUISITOR_TUNNEL_ENV_FILE:\?/), required: true }]);
        expect(c.ports).toBeUndefined();
        expect(c.networks).toBeUndefined();
        expect(c.restart).toBe('unless-stopped');
        expect(c.healthcheck?.test).toEqual(['CMD', 'cloudflared', 'tunnel', '--metrics', '127.0.0.1:20241', 'ready']);
        expect(c.command).toEqual(['tunnel', '--metrics', '127.0.0.1:20241', 'run']);
        // Neither compose file names the token to any other service, and the app's env file example carries none.
        expect(code).not.toMatch(/TUNNEL_TOKEN/);
        const example = readFileSync(path.join(REPO_ROOT, 'deploy/env/production.env.example'), 'utf8');
        expect(example).not.toMatch(/^#?\s*(CLOUDFLARE_)?TUNNEL_TOKEN=/m);
        const tunnelExample = readFileSync(path.join(REPO_ROOT, 'deploy/env/cloudflared.env.example'), 'utf8');
        expect(tunnelExample).toMatch(/^TUNNEL_TOKEN=$/m);
    });

    it('ClamAV is one multi-platform pin for both hosts (the Debian build; the Alpine one has no arm64)', () => {
        expect(services.clamav.image).toMatch(/^clamav\/clamav-debian:[0-9.]+@sha256:[0-9a-f]{64}$/);
    });

    it('Compose merges the two files with the tunnel\'s env file named, and refuses them without it', () => {
        const probe = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' });
        if (probe.error || probe.status !== 0) {
            expect(process.env.CI).toBeFalsy();
            return;
        }
        const dir = mkdtempSync(path.join(os.tmpdir(), 'compose-mac-'));
        const envFile = path.join(dir, 'production.env');
        const vars = ['POSTGRES_PASSWORD=p0', 'REDIS_PASSWORD=r0', 'DATA_ENCRYPTION_KEY=k0', 'AUTH_SECRET=a0', `TEI_MODEL_REVISION=${'0'.repeat(40)}`];
        const tunnelFile = path.join(dir, 'cloudflared.env');
        const run = (withTunnel: boolean) =>
            spawnSync('docker', ['compose', '--env-file', envFile, '--file', FILE, '--file', path.join(REPO_ROOT, 'deploy/docker-compose.mac.yml'), 'config', '--images'], {
                encoding: 'utf8',
                env: { PATH: process.env.PATH, HOME: process.env.HOME, DEPLOY_ENVIRONMENT: 'production', INKQUISITOR_IMAGE_TAG: `sha-${'0'.repeat(40)}`, INKQUISITOR_ENV_FILE: envFile, INKQUISITOR_MOUNTS_DIR: path.join(dir, 'mounts'), ...(withTunnel ? { INKQUISITOR_TUNNEL_ENV_FILE: tunnelFile } : {}) } as unknown as NodeJS.ProcessEnv,
            });
        writeFileSync(tunnelFile, 'TUNNEL_TOKEN=t0\n');
        writeFileSync(envFile, `${vars.join('\n')}\n`);
        const ok = run(true);
        expect(ok.status).toBe(0);
        expect(ok.stdout).toContain(mac.tei.image);
        expect(ok.stdout).toContain(mac.cloudflared.image);
        expect(ok.stdout).not.toContain(services.tei.image);
        const refused = run(false);
        expect(refused.status).not.toBe(0);
        expect(refused.stderr).toContain('INKQUISITOR_TUNNEL_ENV_FILE');
    });
});

/**
 * Compose hashes a bind mount's source PATH into its service's configuration, so a mount from inside the release
 * directory (releases/<commit>/…) recreated its service on every apply of a new commit: Postgres before the migration,
 * under the old web tier, and on the VM Caddy, cutting both environments. Every file a container binds now comes from
 * ${INKQUISITOR_MOUNTS_DIR}, which no release moves.
 */
describe('an apply of another commit recreates no service whose image did not move', () => {
    const files = ['deploy/docker-compose.prod.yml', 'deploy/docker-compose.mac.yml'];
    const binds = files.flatMap((f) =>
        Object.entries((parse(readFileSync(path.join(REPO_ROOT, f), 'utf8'), { merge: true }) as { services: Record<string, { volumes?: string[] }> }).services).flatMap(([name, s]) =>
            // The source: everything before the first `:` outside a `${…}` (a `:?` message holds one).
            (s.volumes ?? []).map((v) => [name, /^(?:\$\{[^}]*\}|[^:])*/.exec(v)![0]] as const),
        ),
    );

    it('binds nothing from a path relative to the release: a named volume, or a file under INKQUISITOR_MOUNTS_DIR', () => {
        const sources = binds.filter(([, src]) => src.startsWith('.') || src.startsWith('/') || src.startsWith('$'));
        expect(sources.length).toBeGreaterThan(0);
        for (const [name, src] of sources) expect([name, src]).toEqual([name, expect.stringMatching(/^\$\{INKQUISITOR_MOUNTS_DIR:\?[^}]*\}\//)]);
    });

    it('Compose gives every service the same configuration hash from two release directories (where the CLI is installed)', () => {
        const probe = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' });
        if (probe.error || probe.status !== 0) {
            expect(process.env.CI).toBeFalsy();
            return;
        }
        const root = mkdtempSync(path.join(os.tmpdir(), 'compose-releases-'));
        const envFile = path.join(root, 'production.env');
        writeFileSync(envFile, `POSTGRES_PASSWORD=p0\nREDIS_PASSWORD=r0\nDATA_ENCRYPTION_KEY=k0\nAUTH_SECRET=a0\nTEI_MODEL_REVISION=${'0'.repeat(40)}\n`);
        writeFileSync(path.join(root, 'cloudflared.env'), 'TUNNEL_TOKEN=t0\n');
        const set = readFileSync(path.join(REPO_ROOT, 'deploy/deploy-set.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
        const hashes = (commit: string, mac: boolean) => {
            const release = path.join(root, 'releases', commit);
            for (const rel of set) {
                mkdirSync(path.dirname(path.join(release, rel)), { recursive: true });
                cpSync(path.join(REPO_ROOT, rel), path.join(release, rel));
            }
            const fileArgs = ['--file', path.join(release, 'deploy/docker-compose.prod.yml'), ...(mac ? ['--file', path.join(release, 'deploy/docker-compose.mac.yml')] : ['--profile', 'edge'])];
            const r = spawnSync('docker', ['compose', '--project-name', 'inkquisitor-production', '--project-directory', path.join(release, 'deploy'), '--env-file', envFile, ...fileArgs, '--profile', 'tools', 'config', '--hash', '*'], {
                encoding: 'utf8',
                env: {
                    PATH: process.env.PATH,
                    HOME: process.env.HOME,
                    DEPLOY_ENVIRONMENT: 'production',
                    INKQUISITOR_IMAGE_TAG: `sha-${'0'.repeat(40)}`,
                    INKQUISITOR_ENV_FILE: envFile,
                    INKQUISITOR_TUNNEL_ENV_FILE: path.join(root, 'cloudflared.env'),
                    INKQUISITOR_MOUNTS_DIR: path.join(root, 'production', 'mounts'),
                } as unknown as NodeJS.ProcessEnv,
            });
            expect([commit, r.status, r.stderr]).toEqual([commit, 0, '']);
            return r.stdout.split('\n').filter(Boolean).sort();
        };
        for (const mac of [false, true]) {
            const first = hashes(mac ? 'a'.repeat(40) : 'c'.repeat(40), mac);
            expect(first.some((l) => l.startsWith('postgres '))).toBe(true);
            if (!mac) expect(first.some((l) => l.startsWith('caddy '))).toBe(true);
            expect(hashes(mac ? 'b'.repeat(40) : 'd'.repeat(40), mac)).toEqual(first);
        }
    });
});
