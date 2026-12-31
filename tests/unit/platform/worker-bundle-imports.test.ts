/**
 * The standalone bundles (`npm run build:worker`: the worker, the exporter and their healthchecks) are ESM files that
 * leave every package external, so each package import must resolve under Node's ESM rules from the image's install.
 * A deep import into a package with no `exports` map must name its file: `import … from "next/server"` (reached through
 * the route-handler helpers) is refused by Node as written, and both `node dist/worker.mjs` and
 * `node dist/exporter.mjs` died with ERR_MODULE_NOT_FOUND before their first line. This builds the bundles into a
 * directory of their own and resolves every external import they make, as a file, the way Node will when it runs them.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
// Inside node_modules so the probe resolves packages exactly as a bundle in dist/ would.
const OUT = path.join(ROOT, 'node_modules', '.cache', `ink-worker-bundle-test-${process.pid}`);
const BUNDLES = ['worker.mjs', 'worker-healthcheck.mjs', 'exporter.mjs', 'exporter-healthcheck.mjs', 'ink-check-worker.mjs', 'restore-verify.mjs', 'embeddings-admin.mjs', 'embedding-calibration.mjs', 'continuity-report.mjs'];

/** The static and dynamic import specifiers esbuild left in a bundle (it writes each on a line of its own). */
function externalImports(source: string): string[] {
    const specs = new Set<string>();
    for (const m of source.matchAll(/^import\s+(?:[^'";]+?\s+from\s+)?"([^"]+)";$/gm)) specs.add(m[1]);
    for (const m of source.matchAll(/\bimport\("([^"]+)"\)/g)) specs.add(m[1]);
    return [...specs].sort();
}

const PROBE = `
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const unresolved = [];
for (const spec of JSON.parse(process.argv[2])) {
    let url;
    try { url = import.meta.resolve(spec); } catch { unresolved.push(spec); continue; }
    if (!url.startsWith('file:')) continue;
    try { if (!statSync(fileURLToPath(url)).isFile()) unresolved.push(spec); } catch { unresolved.push(spec); }
}
process.stdout.write(JSON.stringify(unresolved));
`;

describe('the standalone bundles', () => {
    beforeAll(() => {
        const built = spawnSync(process.execPath, ['scripts/build-worker.mjs'], {
            cwd: ROOT,
            env: { ...process.env, WORKER_BUNDLE_OUTDIR: OUT },
            encoding: 'utf8',
        });
        if (built.status !== 0) throw new Error(`build-worker failed (${built.status}): ${built.stderr.slice(0, 2000)}`);
        fs.writeFileSync(path.join(OUT, 'probe.mjs'), PROBE);
    }, 120_000);

    it('a plain build makes exactly these, so no image holds the tool host (Phase 13.2)', () => {
        expect(fs.readdirSync(OUT).filter((f) => f.endsWith('.mjs') && f !== 'probe.mjs').sort()).toEqual([...BUNDLES].sort());
    });

    describe('the desktop application’s, asked for by name', () => {
        const own = path.join(OUT, 'desktop');
        beforeAll(() => {
            const built = spawnSync(process.execPath, ['scripts/build-worker.mjs'], { cwd: ROOT, env: { ...process.env, WORKER_BUNDLE_OUTDIR: own, BUILD_TOOL_HOST: '1' }, encoding: 'utf8' });
            if (built.status !== 0) throw new Error(`build-worker failed (${built.status}): ${built.stderr.slice(0, 2000)}`);
        }, 120_000);

        // The host, and the thread it measures an asset's files in (14.1).
        it.each(['tool-host.mjs', 'asset-check-worker.mjs'])('%s: its external imports resolve too', (bundle) => {
            const specs = externalImports(fs.readFileSync(path.join(own, bundle), 'utf8'));
            expect(specs.length).toBeGreaterThan(0);
            const probed = spawnSync(process.execPath, [path.join(OUT, 'probe.mjs'), JSON.stringify(specs)], { cwd: OUT, encoding: 'utf8' });
            expect([probed.status, JSON.parse(probed.stdout)]).toEqual([0, []]);
        });

        // A real start-up, refused before it reaches Redis, the database or the author's folder.
        const start = (env: Record<string, string>) => spawnSync(process.execPath, [path.join(own, 'tool-host.mjs')], { cwd: own, env: { PATH: process.env.PATH ?? '', NODE_ENV: 'development', DATABASE_URL: 'postgresql://127.0.0.1:1/nobody', ...env }, encoding: 'utf8', timeout: 60_000 });
        it('it exits 1 in the online edition, and in the local one without a folder of its own', () => {
            const online = start({ FILE_STORAGE_ROOT: OUT });
            expect([online.status, online.stderr]).toEqual([1, expect.stringContaining('local edition only')]);
            const homeless = start({ INKQUISITOR_EDITION: 'local', APP_URL: 'http://localhost:3000', NEXTAUTH_URL: 'http://localhost:3000' });
            expect([homeless.status, homeless.stderr]).toEqual([1, expect.stringContaining('FILE_STORAGE_ROOT')]);
            expect(fs.existsSync(path.join(OUT, 'tool-host'))).toBe(false);
        }, 120_000);
    });

    afterAll(() => {
        fs.rmSync(OUT, { recursive: true, force: true });
    });

    it.each(BUNDLES)('%s: every external import resolves as Node’s ESM loader will', (bundle) => {
        const specs = externalImports(fs.readFileSync(path.join(OUT, bundle), 'utf8'));
        expect(specs.length).toBeGreaterThan(0);
        const probed = spawnSync(process.execPath, [path.join(OUT, 'probe.mjs'), JSON.stringify(specs)], { cwd: OUT, encoding: 'utf8' });
        expect(probed.status).toBe(0);
        expect(JSON.parse(probed.stdout)).toEqual([]);
    });

    // 12.9: the ink compiler is fed an author's text, so it lives in one bundle, the thread the exporter starts.
    it('only the ink check’s thread imports the ink compiler', () => {
        const importing = BUNDLES.filter((bundle) => externalImports(fs.readFileSync(path.join(OUT, bundle), 'utf8')).some((spec) => spec === 'inkjs' || spec.startsWith('inkjs/')));
        expect(importing).toEqual(['ink-check-worker.mjs']);
        expect(externalImports(fs.readFileSync(path.join(OUT, 'ink-check-worker.mjs'), 'utf8')).filter((spec) => spec.startsWith('inkjs'))).toEqual(['inkjs/full']);
    });

    it('the bundled thread compiles and plays a story, and refuses a file that is not ours', () => {
        const run = `
import { Worker } from 'node:worker_threads';
const answer = (files, knots) => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./ink-check-worker.mjs', import.meta.url), { workerData: { files, knots, turnsMax: 100 } });
    w.once('message', resolve); w.once('error', reject);
});
const knot = '=== k_aaaaaaaa ===\\n# ink_id:aaaaaaaa\\nA line.\\n-> DONE\\n';
const knots = [{ id: 'aaaaaaaa', file: 'main.ink', lines: [{ text: 'A line.', tags: ['ink_id:aaaaaaaa'] }], choices: [], after: [] }];
const good = await answer({ 'main.ink': knot }, knots);
const bad = await answer({ 'main.ink': 'INCLUDE /etc/hostname\\n' + knot }, knots);
process.stdout.write(JSON.stringify([good, bad]));
`;
        fs.writeFileSync(path.join(OUT, 'ink-run.mjs'), run);
        const ran = spawnSync(process.execPath, [path.join(OUT, 'ink-run.mjs')], { cwd: OUT, encoding: 'utf8', timeout: 60_000 });
        fs.rmSync(path.join(OUT, 'ink-run.mjs'));
        expect([ran.status, ran.stderr]).toEqual([0, '']);
        expect(JSON.parse(ran.stdout)).toEqual([
            { ok: true, turns: 1, knots: 1 },
            { ok: false, reason: 'INK_COMPILE_FAILED', knot: null, errors: expect.any(Number), refused: 1 },
        ]);
    }, 120_000);

    it('rewrites the deep import Node would refuse, and still keeps it external', () => {
        const worker = fs.readFileSync(path.join(OUT, 'worker.mjs'), 'utf8');
        const exporter = fs.readFileSync(path.join(OUT, 'exporter.mjs'), 'utf8');
        for (const source of [worker, exporter]) {
            expect(externalImports(source)).not.toContain('next/server');
        }
        expect(externalImports(worker)).toContain('next/server.js');
    });
});
