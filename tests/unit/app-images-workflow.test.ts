/**
 * The App images workflow (7.4, D47) publishes the two images the production compose file runs, under the commit
 * they were built from and nothing else: main only, each image built for linux/amd64 and linux/arm64 on a runner of
 * that architecture, gated by Trivy and pushed as the bytes Trivy saw, then the commit's tag as one index over both;
 * never a moving tag a running stack could follow. It is no CI check and leaves ci.yml alone.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';

const ROOT = path.resolve(__dirname, '../..');
const text = fs.readFileSync(path.join(ROOT, '.github/workflows/app-images.yml'), 'utf8');

interface Step {
    name?: string;
    id?: string;
    if?: string;
    uses?: string;
    run?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
}
const wf = parse(text) as {
    name: string;
    on: Record<string, unknown>;
    permissions: Record<string, string>;
    env: Record<string, string>;
    jobs: Record<string, { if?: string; needs?: string[]; 'runs-on'?: string; strategy?: { matrix: { include: { arch: string; runner: string }[] } }; permissions?: Record<string, string>; steps: Step[] }>;
};
const job = wf.jobs.publish;
const steps = job.steps;
const index = (pred: (s: Step) => boolean) => steps.findIndex(pred);

describe('.github/workflows/app-images.yml', () => {
    it('runs on a push to main or a dispatch, and publishes only from main', () => {
        expect(wf.name).toBe('App images');
        expect(wf.on).toEqual({ push: { branches: ['main'] }, workflow_dispatch: null });
        expect(Object.keys(wf.jobs)).toEqual(['publish', 'index']);
        expect(job.if).toBe("github.ref == 'refs/heads/main'");
        expect(wf.jobs.index.if).toBe("github.ref == 'refs/heads/main'");
        expect(wf.jobs.index.needs).toEqual(['publish']);
    });

    it('reads at the top; only the publishing jobs write packages', () => {
        expect(wf.permissions).toEqual({ contents: 'read' });
        expect(job.permissions).toEqual({ contents: 'read', packages: 'write' });
        expect(wf.jobs.index.permissions).toEqual({ contents: 'read', packages: 'write' });
    });

    it('builds each architecture on a runner of its own: amd64 for the VM, arm64 for the Mac Mini (D47)', () => {
        expect(job.strategy?.matrix.include).toEqual([
            { arch: 'amd64', runner: 'ubuntu-24.04' },
            { arch: 'arm64', runner: 'ubuntu-24.04-arm' },
        ]);
        expect(job['runs-on']).toBe('${{ matrix.runner }}');
        for (const b of steps.filter((s) => s.uses?.startsWith('docker/build-push-action@'))) expect(b.with?.platforms).toBe('linux/${{ matrix.arch }}');
    });

    it('builds both images without pushing, gates each with Trivy, and logs in only after both gates', () => {
        const builds = steps.filter((s) => s.uses?.startsWith('docker/build-push-action@'));
        expect(builds.map((s) => s.with?.file)).toEqual(['Dockerfile', 'deploy/exporter/Dockerfile']);
        for (const b of builds) expect(b.with).toMatchObject({ push: false, load: true });
        const gates = steps.filter((s) => s.uses?.startsWith('aquasecurity/trivy-action@'));
        expect(gates).toHaveLength(2);
        for (const g of gates) expect(g.with).toMatchObject({ 'exit-code': '1', severity: 'CRITICAL,HIGH', 'ignore-unfixed': true });
        const lastGate = Math.max(...gates.map((g) => steps.indexOf(g)));
        expect(index((s) => s.uses?.startsWith('docker/login-action@') ?? false)).toBeGreaterThan(lastGate);
        expect(index((s) => (s.run ?? '').includes('docker push'))).toBeGreaterThan(lastGate);
        // each gate scans the tag its build loaded
        expect(gates.map((g) => g.with?.['image-ref'])).toEqual(builds.map((b) => b.with?.tags));
    });

    it('pushes immutable tags only: each architecture\'s, then the one deploy/apply.sh names as an index over both', () => {
        const push = steps.find((s) => (s.run ?? '').includes('docker push'))!.run!;
        expect(push).toContain('TAG="sha-${GITHUB_SHA}-${ARCH}"');
        const index = wf.jobs.index.steps.find((s) => (s.run ?? '').includes('imagetools create'))!.run!;
        expect(index).toContain('TAG="sha-${GITHUB_SHA}"');
        expect(index).toContain('docker buildx imagetools create --tag "${REMOTE}" "${REMOTE}-amd64" "${REMOTE}-arm64"');
        expect(index).toContain('[ "${PLATFORMS}" != "amd64 arm64" ]');
        expect(index).not.toContain('docker push');
        expect(text).not.toMatch(/:latest\b|:main\b|type=raw|docker\/metadata-action/);
        expect(wf.env).toEqual({ REGISTRY: 'ghcr.io', APP_IMAGE: 'rodnapamet/inkquisitor', EXPORTER_IMAGE: 'rodnapamet/inkquisitor-exporter' });
        const compose = fs.readFileSync(path.join(ROOT, 'deploy/docker-compose.prod.yml'), 'utf8');
        for (const image of ['ghcr.io/rodnapamet/inkquisitor:${INKQUISITOR_IMAGE_TAG', 'ghcr.io/rodnapamet/inkquisitor-exporter:${INKQUISITOR_IMAGE_TAG']) expect(compose).toContain(image);
        const apply = fs.readFileSync(path.join(ROOT, 'deploy/apply.sh'), 'utf8');
        expect(apply).toMatch(/INKQUISITOR_IMAGE_TAG="sha-\$\{?COMMIT\}?"/);
    });

    it('holds no secret but the token GitHub gives the run', () => {
        expect([...new Set(text.match(/secrets\.[A-Z_]+/g))]).toEqual(['secrets.GITHUB_TOKEN']);
        expect(text).not.toMatch(/\bvars\./);
    });

    it('runs every third-party action by full commit SHA, with its release in a comment (7.4 review)', () => {
        const uses = text.split('\n').filter((l) => /^\s*(- )?uses: /.test(l));
        expect(uses.length).toBeGreaterThan(0);
        // owner/repo, or owner/repo/<sub-action> (actions/cache/restore), at a commit
        for (const l of uses) expect(l.trim()).toMatch(/uses: [a-z0-9-]+\/[a-z0-9-]+(\/[a-z0-9-]+)?@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    });

    it('never overwrites a published tag: each push and the index ask first, and keep what is there (first write wins)', () => {
        const push = steps.find((s) => (s.run ?? '').includes('docker push'))!.run!;
        const ask = push.indexOf('if docker buildx imagetools inspect "${REMOTE}"');
        expect(ask).toBeGreaterThan(0);
        expect(ask).toBeLessThan(push.indexOf('docker push'));
        expect(push.slice(ask, push.indexOf('docker push'))).toContain('continue');
        const index = wf.jobs.index.steps.find((s) => (s.run ?? '').includes('imagetools create'))!.run!;
        const guard = index.indexOf('if ! docker buildx imagetools inspect "${REMOTE}"');
        expect(guard).toBeGreaterThan(0);
        expect(guard).toBeLessThan(index.indexOf('docker buildx imagetools create'));
    });

    // #128: an image build must not ask Maven Central (or any third party) on every run.
    // A cached `apk add --upgrade` layer would ship without the day's Alpine fixes until the base digest moved, and a
    // Trivy-fixable HIGH would then fail every merge's run: published images build every layer fresh.
    it('builds every published image with no layer cache, so its package layer is always fresh', () => {
        const builds = steps.filter((s) => s.uses?.startsWith('docker/build-push-action@'));
        expect(builds).toHaveLength(2);
        for (const b of builds) {
            expect(b.with?.['no-cache']).toBe(true);
            expect(b.with).not.toHaveProperty('cache-from');
            expect(b.with).not.toHaveProperty('cache-to');
        }
        expect(text).not.toMatch(/cache-(from|to):/);
    });

    it('keeps the EPUBCheck downloads in the Actions cache, keyed on the pinning script, and hands them to the exporter build (#128)', () => {
        const restore = steps.find((s) => s.uses?.startsWith('actions/cache/restore@'))!;
        const fetch = steps.find((s) => (s.run ?? '').includes('scripts/fetch-epubcheck.sh'))!;
        const save = steps.find((s) => s.uses?.startsWith('actions/cache/save@'))!;
        const exporter = steps.find((s) => s.with?.file === 'deploy/exporter/Dockerfile')!;
        const dir = '${{ runner.temp }}/epubcheck-downloads';
        const key = "epubcheck-downloads-${{ hashFiles('scripts/fetch-epubcheck.sh') }}";
        expect(restore.with).toEqual({ path: dir, key });
        expect(save.with).toEqual({ path: dir, key });
        // fetched (by the script, which checks every SHA-256) and saved only on a miss
        const miss = `steps.${restore.id}.outputs.cache-hit != 'true'`;
        expect(fetch.if).toBe(miss);
        expect(save.if).toBe(miss);
        expect(fetch.env).toEqual({ EPUBCHECK_DOWNLOADS: dir });
        expect(fetch.run).toBe('bash scripts/fetch-epubcheck.sh "${RUNNER_TEMP}/epubcheck"');
        expect(exporter.with?.['build-contexts']).toBe(`epubcheck-downloads=${dir}`);
        const order = [restore, fetch, save, exporter].map((s) => steps.indexOf(s));
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        // the app image has no use for them
        expect(steps.find((s) => s.with?.file === 'Dockerfile')!.with?.['build-contexts']).toBeUndefined();
    });

    it('the exporter Dockerfile takes that context in place of an EMPTY stage of the same name, so a plain build still fetches (#128)', () => {
        const dockerfile = fs.readFileSync(path.join(ROOT, 'deploy/exporter/Dockerfile'), 'utf8');
        expect(dockerfile).toMatch(/^FROM scratch AS epubcheck-downloads$/m);
        const stage = dockerfile.slice(dockerfile.indexOf('FROM node:24-alpine AS epubcheck'), dockerfile.indexOf('FROM node:24-alpine AS runner'));
        const copy = stage.indexOf('COPY --from=epubcheck-downloads / /tmp/epubcheck-downloads/');
        const env = stage.indexOf('ENV EPUBCHECK_DOWNLOADS=/tmp/epubcheck-downloads');
        const run = stage.indexOf('RUN bash /tmp/fetch-epubcheck.sh /opt/epubcheck');
        expect(copy).toBeGreaterThan(0);
        expect(copy).toBeLessThan(env);
        expect(env).toBeLessThan(run);
        // only the verified tree leaves the stage
        expect(dockerfile.match(/--from=epubcheck(?![\w-])/g)).toEqual(['--from=epubcheck']);
        expect(dockerfile).toContain('COPY --from=epubcheck /opt/epubcheck /opt/epubcheck');
    });

    // #119: the push step, run for real with a stand-in `docker` whose push answers from a script.
    describe('the push step, against a stand-in docker (#119)', () => {
        const push = steps.find((s) => (s.run ?? '').includes('docker push'))!;
        let tmp: string;
        beforeEach(() => {
            tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-app-images-push-'));
            fs.mkdirSync(path.join(tmp, 'bin'));
            fs.mkdirSync(path.join(tmp, 'published'));
            // `docker push` answers each line of push-outcomes in turn: ok (publishes), blob (unknown blob),
            // blob-but-published (fails, yet the manifest landed), other (any other failure).
            fs.writeFileSync(
                path.join(tmp, 'bin', 'docker'),
                `#!/usr/bin/env bash
S="${tmp}"
key() { printf '%s' "$1" | tr '/:' '__'; }
echo "$*" >> "$S/calls"
case "$1 $2" in
  "image inspect"|"tag "*) exit 0;;
  "buildx imagetools") [ -e "$S/published/$(key "$4")" ]; exit;;
  "push "*)
    n=$(( $(cat "$S/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$S/n"
    outcome=$(sed -n "\${n}p" "$S/push-outcomes"); outcome=\${outcome:-ok}
    case "$outcome" in
      ok) touch "$S/published/$(key "$2")"; echo "digest: sha256:0"; exit 0;;
      blob) echo "unknown blob" >&2; exit 1;;
      blob-but-published) touch "$S/published/$(key "$2")"; echo "unknown blob" >&2; exit 1;;
      *) echo "denied: permission_denied" >&2; exit 1;;
    esac;;
esac
exit 2
`,
                { mode: 0o755 },
            );
            fs.writeFileSync(path.join(tmp, 'bin', 'sleep'), `#!/usr/bin/env bash\necho "$1" >> "${tmp}/slept"\n`, { mode: 0o755 });
        });
        afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

        function run(outcomes: string[], published: string[] = []) {
            fs.writeFileSync(path.join(tmp, 'push-outcomes'), outcomes.join('\n') + '\n');
            for (const p of published) fs.writeFileSync(path.join(tmp, 'published', p.replace(/[/:]/g, '_')), '');
            const r = spawnSync('bash', ['-c', push.run!], {
                encoding: 'utf8',
                env: { NODE_ENV: 'test', PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, GITHUB_SHA: 'abc', ...wf.env, ...push.env, ARCH: 'amd64', RUNNER_TEMP: tmp, GITHUB_STEP_SUMMARY: path.join(tmp, 'summary') },
            });
            const calls = fs.readFileSync(path.join(tmp, 'calls'), 'utf8').trim().split('\n');
            const read = (f: string) => (fs.existsSync(path.join(tmp, f)) ? fs.readFileSync(path.join(tmp, f), 'utf8') : '');
            return { status: r.status, pushes: calls.filter((c) => c.startsWith('push ')), summary: read('summary'), slept: read('slept').trim().split('\n').filter(Boolean) };
        }
        const APP = 'ghcr.io/rodnapamet/inkquisitor:sha-abc-amd64';
        const EXPORTER = 'ghcr.io/rodnapamet/inkquisitor-exporter:sha-abc-amd64';

        it('pushes each image once when nothing fails', () => {
            const r = run([]);
            expect(r.status).toBe(0);
            expect(r.pushes).toEqual([`push ${APP}`, `push ${EXPORTER}`]);
            expect(r.slept).toEqual([]);
        });

        it('retries a push that ended `unknown blob`, backing off, and publishes', () => {
            const r = run(['blob', 'blob', 'ok', 'ok']);
            expect(r.status).toBe(0);
            expect(r.pushes).toEqual([`push ${APP}`, `push ${APP}`, `push ${APP}`, `push ${EXPORTER}`]);
            expect(r.slept).toEqual(['20', '40']);
            expect(r.summary).toContain(`| \`${APP}\` | pushed (attempt 3) |`);
        });

        it('stops after three attempts', () => {
            const r = run(['blob', 'blob', 'blob', 'ok']);
            expect(r.status).toBe(1);
            expect(r.pushes).toEqual([`push ${APP}`, `push ${APP}`, `push ${APP}`]);
        });

        it('never retries any other failure', () => {
            const r = run(['other']);
            expect(r.status).toBe(1);
            expect(r.pushes).toEqual([`push ${APP}`]);
            expect(r.slept).toEqual([]);
        });

        it('asks again before a retry, and keeps a tag that is published by then rather than push over it', () => {
            const r = run(['blob-but-published', 'ok']);
            expect(r.status).toBe(0);
            expect(r.pushes).toEqual([`push ${APP}`, `push ${EXPORTER}`]);
            expect(r.summary).toContain(`| \`${APP}\` | already published: kept |`);
        });

        it('pushes nothing over a tag published before the step', () => {
            const r = run([], [APP, EXPORTER]);
            expect(r.status).toBe(0);
            expect(r.pushes).toEqual([]);
        });
    });
});
