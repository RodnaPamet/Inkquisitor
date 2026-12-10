/**
 * The App images workflow (7.4, D47) publishes the two images the production compose file runs, under the commit
 * they were built from and nothing else: main only, each image built, gated by Trivy and pushed as the bytes Trivy
 * saw, never a moving tag a running stack could follow. It is no CI check and leaves ci.yml alone.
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
    jobs: Record<string, { if?: string; permissions?: Record<string, string>; steps: Step[] }>;
};
const job = wf.jobs.publish;
const steps = job.steps;
const index = (pred: (s: Step) => boolean) => steps.findIndex(pred);

describe('.github/workflows/app-images.yml', () => {
    it('runs on a push to main or a dispatch, and publishes only from main', () => {
        expect(wf.name).toBe('App images');
        expect(wf.on).toEqual({ push: { branches: ['main'] }, workflow_dispatch: null });
        expect(Object.keys(wf.jobs)).toEqual(['publish']);
        expect(job.if).toBe("github.ref == 'refs/heads/main'");
    });

    it('reads at the top; only the publishing job writes packages', () => {
        expect(wf.permissions).toEqual({ contents: 'read' });
        expect(job.permissions).toEqual({ contents: 'read', packages: 'write' });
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

    it('pushes one immutable tag a commit, the one deploy/apply.sh names, and never a moving one', () => {
        const push = steps.find((s) => (s.run ?? '').includes('docker push'))!.run!;
        expect(push).toContain('TAG="sha-${GITHUB_SHA}"');
        expect(text).not.toMatch(/:latest\b|:main\b|type=raw|docker\/metadata-action/);
        expect(wf.env).toEqual({ REGISTRY: 'ghcr.io', APP_IMAGE: 'rodnapamet/inkquisitor', EXPORTER_IMAGE: 'rodnapamet/inkquisitor-exporter' });
        const compose = fs.readFileSync(path.join(ROOT, 'deploy/docker-compose.prod.yml'), 'utf8');
        for (const image of ['ghcr.io/rodnapamet/inkquisitor:${INKQUISITOR_IMAGE_TAG', 'ghcr.io/rodnapamet/inkquisitor-exporter:${INKQUISITOR_IMAGE_TAG']) expect(compose).toContain(image);
        const apply = fs.readFileSync(path.join(ROOT, 'deploy/apply.sh'), 'utf8');
        expect(apply).toMatch(/INKQUISITOR_IMAGE_TAG="sha-\$\{?COMMIT\}?"/);
    });

    it('holds no secret but the token GitHub gives the run', () => {
        expect(text.match(/secrets\.[A-Z_]+/g)).toEqual(['secrets.GITHUB_TOKEN']);
        expect(text).not.toMatch(/\bvars\./);
    });
});
