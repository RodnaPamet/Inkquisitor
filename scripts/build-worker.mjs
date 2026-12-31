/**
 * Bundle the standalone worker entry points with esbuild.
 *
 * The runtime image prunes dev dependencies and carries no TypeScript, so it
 * cannot run scripts/*.ts. This bundles each entry point — with every `src/`
 * import inlined — into one `.mjs` under dist/. node_modules stay external,
 * resolved at run time from the pruned production install, so every package
 * the worker imports must be a production `dependency`.
 *
 *   dist/worker.mjs               the BullMQ worker  (node dist/worker.mjs)
 *   dist/worker-healthcheck.mjs   its container healthcheck
 *   dist/exporter.mjs             the exporter (Phase 6.2: the export queue only; its own image)
 *   dist/exporter-healthcheck.mjs its container healthcheck
 *   dist/ink-check-worker.mjs     the thread the exporter compiles and plays a game's ink source in (12.9): the one
 *                                 bundle that imports inkjs
 *   dist/restore-verify.mjs       the restore drill's verification (7.4; deploy/backup/restore-drill.sh)
 *   dist/embeddings-admin.mjs     the embedding switch's status, retire and restart (7.4)
 *   dist/embedding-calibration.mjs the embedding model's calibration report and latency gate (7.4)
 *   dist/continuity-report.mjs    the deep continuity check's pilot report, counts only (reasoning roadmap I5.1)
 *   dist/tool-host.mjs            the desktop application's tool host (Phase 13.2), ONLY with BUILD_TOOL_HOST=1: the two
 *                                 images copy all of dist/, and neither may hold it
 *   dist/asset-check-worker.mjs   the thread the tool host measures an asset's files in (14.1), with it and never alone
 *
 * Lifted from inflect-compliance's `scripts/build-worker.mjs`, cut to the entry
 * points this repository has.
 */
import { build } from 'esbuild';
import { statSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where the bundles go: dist/, or `WORKER_BUNDLE_OUTDIR` (the test that proves
 * every bundle's imports resolve builds into a directory of its own).
 */
const outdir = process.env.WORKER_BUNDLE_OUTDIR || 'dist';

/**
 * Whether Node's ESM resolver, from this repository, finds `specifier` as a
 * FILE. `import.meta.resolve` maps a deep import into a package with no
 * `exports` map to a URL without asking whether a file is there, so the URL
 * is checked too (a directory is refused by the ESM loader as well).
 */
function resolvesAsEsm(specifier) {
    let url;
    try {
        url = import.meta.resolve(specifier);
    } catch {
        return false;
    }
    if (!url.startsWith('file:')) return true;
    try {
        return statSync(fileURLToPath(url)).isFile();
    } catch {
        return false;
    }
}

/**
 * A bundle is ESM, and every package stays an import Node resolves at run
 * time with its ESM rules: a deep import into a package with no `exports` map
 * must name its file. `next/server` is such an import (the route-handler
 * error and rate-limit helpers reach it), and Node refuses it as written
 * (ERR_MODULE_NOT_FOUND), so `node dist/worker.mjs` died before its first
 * line. A deep import that does not resolve as written but does with `.js`
 * is rewritten to that, still external; anything else is left to esbuild.
 */
const esmDeepImports = {
    name: 'esm-deep-imports',
    setup(b) {
        b.onResolve({ filter: /^(?:@[^/.][^/]*\/[^/]+|[^./@][^/]*)\/.+/ }, (args) => {
            if (args.kind !== 'import-statement' && args.kind !== 'dynamic-import') return undefined;
            const spec = args.path;
            if (resolvesAsEsm(spec)) return { path: spec, external: true };
            if (!/\.[cm]?js$/.test(spec) && resolvesAsEsm(`${spec}.js`)) return { path: `${spec}.js`, external: true };
            return undefined;
        });
    },
};

const common = {
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    // Every node_modules package stays external; only first-party code is inlined.
    packages: 'external',
    // Resolves the `@/*` path alias.
    tsconfig: 'tsconfig.json',
    logLevel: 'info',
    plugins: [esmDeepImports],
    // ESM has no `require`, `__filename` or `__dirname`; an inlined module that
    // reaches for one gets it from here. `__dirname` is dist/, the bundle's
    // directory, not the source module's.
    banner: {
        js:
            "import { createRequire as __createRequire } from 'module';" +
            "import { dirname as __nodeDirname } from 'path';" +
            "import { fileURLToPath as __nodeFileURLToPath } from 'url';" +
            'const require = __createRequire(import.meta.url);' +
            'const __filename = __nodeFileURLToPath(import.meta.url);' +
            'const __dirname = __nodeDirname(__filename);',
    },
};

await build({ ...common, entryPoints: ['scripts/worker.ts'], outfile: path.join(outdir, 'worker.mjs') });
await build({ ...common, entryPoints: ['scripts/worker-healthcheck.ts'], outfile: path.join(outdir, 'worker-healthcheck.mjs') });
await build({ ...common, entryPoints: ['scripts/exporter.ts'], outfile: path.join(outdir, 'exporter.mjs') });
await build({ ...common, entryPoints: ['scripts/exporter-healthcheck.ts'], outfile: path.join(outdir, 'exporter-healthcheck.mjs') });
// The thread an ink export is compiled and played back in (12.9): started by the exporter by its file, beside it.
await build({ ...common, entryPoints: ['scripts/ink-check-worker.ts'], outfile: path.join(outdir, 'ink-check-worker.mjs') });
// The restore drill's verification (7.4): run in the app image against a scratch restore, never by the stack itself.
await build({ ...common, entryPoints: ['scripts/restore-verify.ts'], outfile: path.join(outdir, 'restore-verify.mjs') });
// The embedding switch's operator commands (7.4): status, retire, restart (docs/deployment.md).
await build({ ...common, entryPoints: ['scripts/embeddings-admin.ts'], outfile: path.join(outdir, 'embeddings-admin.mjs') });
// The embedding model's offline calibration and latency gate (7.4): run where TEI is reachable.
await build({ ...common, entryPoints: ['scripts/embedding-calibration.ts'], outfile: path.join(outdir, 'embedding-calibration.mjs') });
// The deep continuity check's pilot report (reasoning roadmap I5.1): counts only, read-only; run in a web container.
await build({ ...common, entryPoints: ['scripts/continuity-report.ts'], outfile: path.join(outdir, 'continuity-report.mjs') });
// The tool host (Phase 13.2, D77) starts editors on the author's computer. Asked for by name, by whoever packages the
// desktop application; a plain build makes none (tests/guards/tool-host-stays-local.test.ts).
if (process.env.BUILD_TOOL_HOST === '1') {
    await build({ ...common, entryPoints: ['scripts/tool-host.ts'], outfile: path.join(outdir, 'tool-host.mjs') });
    // The thread it measures an asset's files in (14.1).
    await build({ ...common, entryPoints: ['scripts/asset-check-worker.ts'], outfile: path.join(outdir, 'asset-check-worker.mjs') });
}
