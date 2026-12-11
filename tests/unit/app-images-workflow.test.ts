/**
 * The App images workflow (7.4, D47) publishes the two images the production compose file runs, under the commit
 * they were built from and nothing else: main only, each image built for linux/amd64 and linux/arm64 on a runner of
 * that architecture, gated by Trivy and pushed as the bytes Trivy saw, then the commit's tag as one index over both;
 * never a moving tag a running stack could follow. It is no CI check and leaves ci.yml alone.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';

const ROOT = path.resolve(__dirname, '../..');
const text = fs.readFileSync(path.join(ROOT, '.github/workflows/app-images.yml'), 'utf8');

interface Step {
    name?: string;
    uses?: string;
    run?: string;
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
        for (const l of uses) expect(l.trim()).toMatch(/uses: [a-z0-9-]+\/[a-z0-9-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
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
});
