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
const BUNDLES = ['worker.mjs', 'worker-healthcheck.mjs', 'exporter.mjs', 'exporter-healthcheck.mjs', 'restore-verify.mjs', 'embeddings-admin.mjs', 'embedding-calibration.mjs', 'continuity-report.mjs'];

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

    it('rewrites the deep import Node would refuse, and still keeps it external', () => {
        const worker = fs.readFileSync(path.join(OUT, 'worker.mjs'), 'utf8');
        const exporter = fs.readFileSync(path.join(OUT, 'exporter.mjs'), 'utf8');
        for (const source of [worker, exporter]) {
            expect(externalImports(source)).not.toContain('next/server');
        }
        expect(externalImports(worker)).toContain('next/server.js');
    });
});
