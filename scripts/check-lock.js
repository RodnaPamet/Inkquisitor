'use strict';
/**
 * What `npm ci` will run, checked BEFORE it runs (owner decision 15, 2026-12-23).
 *
 * `npm ci` runs code the repository's own files name: the root's and every linked
 * package's lifecycle scripts, the install scripts of each package whose lock entry
 * says `hasInstallScript`, a `scripts` member written into a lock entry, a tarball's
 * `binding.gyp`, and the commands the lock links into `node_modules/.bin`, which
 * every later `npm run` finds first on `PATH`. The checks that hold all of that
 * ran in Jest (tests/unit/ci-workflow.test.ts), AFTER `npm ci` in the same job, so
 * an edit to package-lock.json or package.json could run an install script or put
 * a stub where a gate runner was, before the check that would refuse it. So every
 * CI job that installs runs this first, with nothing installed:
 *
 *   node scripts/check-lock.js
 *
 * CommonJS with no dependencies (node: built-ins and git only), as
 * scripts/sarif-gate.js is: the job runs it with bare `node` before `npm ci`, and
 * the Jest suite requires the same functions and planted cases from here, so there
 * is ONE implementation. For each lock of `CHECKED_LOCKS` (the root's, and the
 * desktop application's once `desktop/` holds one: Phase 10.1, D68) it reads,
 * from the checkout: package.json, package-lock.json, the lock's held list of
 * keys, git's file list and each linked package's package.json. It exits 1 naming
 * each problem, and 0 with a one-line summary.
 *
 * WHAT IT DEFENDS AGAINST (owner decision 14): an honest edit that would change
 * what `npm ci` runs without anybody noticing, a dependency change taken without
 * reading what it installs. A deliberate author with commit access can also edit
 * this file; review and the merge rules catch them, not this script.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/**
 * The `package.json` scripts the gates run, held exactly (review of round 3): `npm test` runs whatever `scripts.test`
 * says, so `"test": "true"` would make the Test check pass with every command in `ci.yml` untouched. A gate command's
 * script is listed here or the test below fails.
 */
const GATE_SCRIPTS = {
    test: 'jest --selectProjects unit rendered',
    'test:integration': 'jest --selectProjects integration --runInBand',
    'test:e2e': 'playwright test',
    lint: 'eslint .',
    'lint:shell': "git ls-files -z '*.sh' | xargs -0 shellcheck -S warning",
    // The heap: the whole project's types passed Node's default (about 4 GB on CI's runner) on 2026-12-31, and the
    // gate ran out of memory; the owner chose 8 GB, as for `next build`'s own check (next.config.mjs). Same check.
    typecheck: 'node --max-old-space-size=8192 node_modules/typescript/bin/tsc --noEmit && tsc --noEmit -p packages/ui/tsconfig.json',
    build: 'next build --webpack',
    'build:check': 'node scripts/check-build.js',
    'build:worker': 'node scripts/build-worker.mjs',
    'migrate:deploy': 'prisma migrate deploy',
};
/**
 * The scripts npm runs AROUND the ones `GATE_SCRIPTS` holds (review of round 6), held exactly: the two the package has
 * today as they are, every other one absent. `npm ci`, in every Node job before any gate, runs the package's own
 * `preinstall`, `install`, `postinstall`, `prepublish`, `preprepare`, `prepare` and `postprepare` (npm's `ci.js`), and,
 * when it changed `node_modules`, `predependencies`, `dependencies` and `postdependencies` (Arborist's reify); `npm test`
 * and `npm run <s>` run `pre<s>` before `<s>` and `post<s>` after it (npm's `run.js`). So
 * `"pretest": "echo exit 0 > node_modules/.bin/jest"`, or `postinstall` given the same write, changes what the Unit
 * tests gate runs with every script `GATE_SCRIPTS` holds untouched.
 */
const LIFECYCLE_SCRIPTS = { postinstall: 'prisma generate', prepare: 'husky' };
const NPM_CI_LIFECYCLE = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare', 'predependencies', 'dependencies', 'postdependencies'];
/** Every script name npm runs around a gate script or `npm ci`: npm ci's lifecycle, and `pre<s>` and `post<s>` for each script `s` a gate runs. */
const lifecycleNames = (gateScripts) => [...new Set([...NPM_CI_LIFECYCLE, ...gateScripts.flatMap((s) => [`pre${s}`, `post${s}`])])].sort();
/** The lifecycle scripts `package.json` does not hold as `held` does, around `gateScripts` and `npm ci`, as `<name>: <value>` (`null`: absent). */
function lifecycleNotHeld(scripts, held = LIFECYCLE_SCRIPTS, gateScripts = GATE_SCRIPTS) {
    return lifecycleNames(Object.keys(gateScripts))
        .map((name) => [name, Object.hasOwn(scripts, name) ? scripts[name] : undefined])
        .filter(([name, value]) => value !== (Object.hasOwn(held, name) ? held[name] : undefined))
        .map(([name, value]) => `${name}: ${JSON.stringify(value ?? null)}`);
}
/**
 * The workspace packages the root's `workspaces` globs name, as `package.json` paths (review of round 7). npm runs
 * each one's `preinstall`, `install`, `postinstall` and `prepare` (Arborist's rebuild: a workspace is a link, and
 * links run `prepare`), so `"postinstall": "printf … > ../../node_modules/.bin/jest"` in `packages/ui/package.json`
 * overwrote the Unit tests gate's own runner with every script the root holds untouched. The globs (an array, or the
 * `packages` member of an object) are read here over git's file list rather than the disk (`repoRelativeFiles`), so a
 * package is judged as CI checks it out. A pattern this reader cannot judge as npm's glob does (a negation, `**`, a
 * brace, a class, an extglob, an escape) is returned in `unread`, never guessed, and so is a symbolic link where npm
 * globs a folder or one of its parents (review of round 8): npm's glob follows `packages/x -> ../tools/x`, git lists
 * it as one path and nothing under it, so this reader would never see the package npm installs there. This list is
 * not the population the lifecycle rule holds (`lockedPackages` is); it is the check that the lock's population misses
 * no workspace the globs find (`workspacesNotLocked`).
 */
function workspacePackages(workspaces, files, links = []) {
    if (workspaces === undefined)
        return { packages: [], unread: [] };
    const declared = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
    if (!Array.isArray(declared))
        return { packages: [], unread: [`workspaces: ${JSON.stringify(workspaces)}`] };
    const patterns = [];
    const unread = [];
    for (const entry of declared) {
        // npm strips a leading `/` or `./`, and globs each pattern as a folder (`<pattern>/`)
        const pattern = typeof entry === 'string' ? entry.replace(/^\.?\/+/, '').replace(/\/+$/, '') : '';
        if (pattern === '' || /[!{}[\]()\\]|\*\*/.test(pattern))
            unread.push(`pattern: ${JSON.stringify(entry)}`);
        else
            patterns.push(pattern);
    }
    // the folder a pattern names and every parent it passes through: `packages/*` → `packages`, `packages/*`
    const positions = patterns.flatMap((p) => p.split('/').map((_, i, segments) => segments.slice(0, i + 1).join('/')));
    for (const link of links)
        if (positions.some((p) => path.posix.matchesGlob(link, p)))
            unread.push(`link at a workspace position: ${link}`);
    const packages = files.filter((f) => f.endsWith('/package.json') && patterns.some((p) => path.posix.matchesGlob(path.posix.dirname(f), p)));
    return { packages, unread };
}
/** A repository path or lock key with a `node_modules` segment: where npm installs, never a folder of the repository's own. */
const underNodeModules = (p) => p.split('/').includes('node_modules');
/** A lock path as npm resolves it against the root (`./zz/` → `zz`), or `null` for one this reader cannot place: absolute, leaving the repository, the root itself, a backslash. */
function lockPath(p) {
    const normal = path.posix.normalize(p).replace(/(?<=.)\/+$/, '');
    return normal === '' || normal === '.' || path.posix.isAbsolute(normal) || normal === '..' || normal.startsWith('../') || normal.includes('\\') ? null : normal;
}
/**
 * The folders of the repository npm ci treats as PACKAGES, from `package-lock.json`'s KEYS (reviews of round 8 and 9):
 * every `packages` key but the root's `''` with no `node_modules` segment, a link's target or not. npm ci needs no
 * `"link": true` to link one: a `file:` folder dependency recorded as an ordinary entry (`node_modules/zz:
 * { "version": "1.0.0" }`, with or without `"resolved": "zz"`) is still made a link to `zz` by the ideal tree, and the
 * folder's install scripts run when its own entry says `hasInstallScript` (measured on npm 11.19.1, review of round
 * 9). What npm ci cannot do is install a repository folder the lock holds no key for (measured: without the `zz` key,
 * or a workspace's `packages/ui`, it refuses the lock as out of sync, EUSAGE, a link or not), so the keys, not the
 * `link` flag, are the population: each workspace, each `file:` folder dependency (the root's `"zz": "file:zz"`, a
 * workspace's own), and a workspace reached through a symlink, under the path npm globbed. A key under `node_modules`
 * names no file of the repository, since git tracks none (`nodeModulesTracked`). Every entry whose `resolved` names a
 * folder, a link or not, must name one of those keys; an entry whose `resolved` is a `file:` archive is returned in
 * `tarballs` (a repository-local package installed from an archive: npm ci runs its scripts, and no file a diff shows
 * holds them); and what this reader cannot place is returned in `unread`: a key that is not canonical (npm reads
 * `./zz` and `zz/` as `zz`, measured, and `./node_modules/../zz` would hide `zz` behind a `node_modules` segment), a
 * key or folder leaving the repository, a `link` that is no boolean, a link that names no folder.
 */
function lockedPackages(lock) {
    const entries = lock?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries))
        return { folders: [], tarballs: [], unread: [`packages: ${JSON.stringify(entries)}`] };
    const folders = new Set();
    const named = [];
    const tarballs = [];
    const unread = [];
    for (const [key, entry] of Object.entries(entries)) {
        if (key === '')
            continue; // the root's own entry: its scripts are held by `LIFECYCLE_SCRIPTS`
        if (lockPath(key) !== key) {
            unread.push(`${key}: a key this reader cannot place`);
            continue;
        }
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
            unread.push(`${key}: ${JSON.stringify(entry)}`);
            continue;
        }
        if (!underNodeModules(key))
            folders.add(key);
        const { link, resolved } = entry;
        if (link !== undefined && typeof link !== 'boolean')
            unread.push(`${key}: link ${JSON.stringify(link)}`);
        else if (typeof resolved === 'string' && /^file:/i.test(resolved) && link !== true)
            tarballs.push(`${key}: ${resolved}`);
        else if (typeof resolved === 'string' && !/^[a-z][\w+.-]*:/i.test(resolved)) {
            const folder = lockPath(resolved.replace(/\\/g, '/'));
            if (folder === null)
                unread.push(`${key}: resolved ${JSON.stringify(resolved)}`);
            else
                named.push([key, folder]);
        }
        else if (link === true)
            unread.push(`${key}: link ${JSON.stringify(link)} resolved ${JSON.stringify(resolved)}`);
    }
    for (const [key, folder] of named)
        if (!folders.has(folder))
            unread.push(`${key}: names a folder the lock holds no package key for: ${folder}`);
    return { folders: [...folders].sort(), tarballs, unread };
}
/**
 * The workspaces the globs find that the lock does not hold as npm writes one, as `<problem>: <folder>` (reviews of
 * round 8 and 9): a folder with no key of its own, which `lockedPackages` would then not judge, and a folder no
 * `node_modules` entry LINKS to (`"link": true`, resolving to it), which is how npm writes every workspace. npm ci
 * refuses the first (measured: EUSAGE) and acts on the second anyway (measured on npm 11.19.1: with
 * `node_modules/@x/ui: { "version": "0.0.0" }` it still linked `packages/ui` and ran its `postinstall`), so a lock in
 * either shape was edited by hand, and is refused for it.
 */
function workspacesNotLocked(packageFiles, lock) {
    const raw = lock?.packages;
    const entries = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const linkedTo = new Set(Object.entries(entries).flatMap(([key, entry]) => {
        const { link, resolved } = (entry ?? {});
        const folder = underNodeModules(key) && link === true && typeof resolved === 'string' ? lockPath(resolved.replace(/\\/g, '/')) : null;
        return folder === null ? [] : [folder];
    }));
    return packageFiles
        .map((file) => path.posix.dirname(file))
        .flatMap((folder) => [
        ...(Object.hasOwn(entries, folder) ? [] : [`a workspace the lock does not hold: ${folder}`]),
        ...(linkedTo.has(folder) ? [] : [`a workspace the lock does not link: ${folder}`]),
    ]);
}
/**
 * What a linked package holds that npm ci acts on, as `<where>: <what>` (reviews of round 7, 8 and 9), none of which
 * any package holds today. From its `package.json`, read from the disk (which follows a symlink): its scripts, since
 * npm ci runs a link's lifecycle from the file with the lock untouched (measured on npm 11.19.1: a `postinstall` added
 * to a workspace's file ran under `npm ci`), so none of `NPM_CI_LIFECYCLE` may be there; and `bin` or
 * `directories.bin`, which the next lock written from the file links. From its own lock entry: `bin`, since npm ci
 * links a link's commands into `node_modules/.bin` from the LOCK (measured: a `bin` in the file alone linked nothing,
 * the same `bin` in the lock entry did), and `npm run` puts that folder first on `PATH`, so
 * `"bin": { "node": "./fake.sh" }` there runs a stub for every gate runner that starts `#!/usr/bin/env node`; and a
 * `hasInstallScript` that is not `false`, since that flag is what makes npm ci run a folder dependency recorded as an
 * ordinary entry's install scripts (measured, review of round 9: the same `postinstall` ran with it and not without
 * it), and no package of the repository has one to run. A folder with no `package.json` or no lock entry is reported
 * too: this reader cannot judge what it cannot read.
 */
function linkedPackageNotHeld(folder, manifest, lockEntry) {
    const file = `${folder}/package.json`;
    const entry = `package-lock.json packages[${JSON.stringify(folder)}]`;
    const out = [];
    if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest))
        out.push(`${file}: ${manifest === undefined ? 'not found' : JSON.stringify(manifest)}`);
    else {
        const { scripts, bin, directories } = manifest;
        if (scripts !== undefined) {
            if (scripts === null || typeof scripts !== 'object' || Array.isArray(scripts))
                out.push(`${file}: scripts: ${JSON.stringify(scripts)}`);
            else
                for (const name of NPM_CI_LIFECYCLE)
                    if (Object.hasOwn(scripts, name))
                        out.push(`${file}: ${name}: ${JSON.stringify(scripts[name])}`);
        }
        if (Object.hasOwn(manifest, 'bin'))
            out.push(`${file}: bin: ${JSON.stringify(bin)}`);
        if (directories !== undefined && (directories === null || typeof directories !== 'object' || Object.hasOwn(directories, 'bin')))
            out.push(`${file}: directories: ${JSON.stringify(directories)}`);
    }
    if (lockEntry === null || typeof lockEntry !== 'object' || Array.isArray(lockEntry))
        out.push(`${entry}: ${lockEntry === undefined ? 'not found' : JSON.stringify(lockEntry)}`);
    else {
        const { bin, hasInstallScript } = lockEntry;
        if (Object.hasOwn(lockEntry, 'bin'))
            out.push(`${entry}: bin: ${JSON.stringify(bin)}`);
        if (hasInstallScript !== undefined && hasInstallScript !== false)
            out.push(`${entry}: hasInstallScript: ${JSON.stringify(hasInstallScript)}`);
    }
    return out;
}
/**
 * Every command the lock tells npm ci to link, by the entry that declares it, held EXACTLY (final review of the audit
 * change, tests-1). npm ci links a package's commands into `node_modules/.bin` from its LOCK entry's `bin`, a registry
 * package's as much as a linked folder's (measured on npm 10.9.9 and 11.19.1: `"bin": { "node": "index.js" }` added to
 * the entry `node_modules/client-only`, whose `index.js` is empty, linked `.bin/node` to it), and `npm run` puts that
 * folder first on `PATH`. So that one lock edit makes every gate runner that starts `#!/usr/bin/env node` (jest,
 * eslint, tsc, next, prisma, playwright) find the empty file, which execvp hands to `/bin/sh`, and exit 0 having run
 * nothing; `"bin": { "jest": "package.json" }`, or a target moved inside a real runner's own entry, does the same to one
 * gate. A list of commands to refuse would be a list of spellings (a gate's tests spawn `git`, `bash`, `docker`), so
 * every `bin` in the lock is held as it stands, by its entry and its targets: a new command, or a moved one, is shown
 * in this file's diff and reviewed here. When a dependency change moves this table, read what it links before taking
 * the lock's value: `lockBinsNotHeld` names each entry that differs.
 */
const LOCK_BINS = {
    'node_modules/@anthropic-ai/sdk': { 'anthropic-ai-sdk': 'bin/cli' },
    'node_modules/@babel/parser': { parser: 'bin/babel-parser.js' },
    'node_modules/@electric-sql/pglite-socket': { 'pglite-server': 'dist/scripts/server.js' },
    'node_modules/@eslint/eslintrc/node_modules/js-yaml': { 'js-yaml': 'bin/js-yaml.js' },
    'node_modules/@istanbuljs/load-nyc-config/node_modules/js-yaml': { 'js-yaml': 'bin/js-yaml.js' },
    'node_modules/@playwright/test': { playwright: 'cli.js' },
    'node_modules/@typescript-eslint/typescript-estree/node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/acorn': { acorn: 'bin/acorn' },
    'node_modules/baseline-browser-mapping': { 'baseline-browser-mapping': 'dist/cli.cjs' },
    'node_modules/browserslist': { browserslist: 'cli.js' },
    'node_modules/bullmq/node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/docx/node_modules/nanoid': { nanoid: 'bin/nanoid.js' },
    'node_modules/ejs': { ejs: 'bin/cli.js' },
    'node_modules/esbuild': { esbuild: 'bin/esbuild' },
    'node_modules/eslint': { eslint: 'bin/eslint.js' },
    'node_modules/esprima': { esparse: 'bin/esparse.js', esvalidate: 'bin/esvalidate.js' },
    'node_modules/giget': { giget: 'dist/cli.mjs' },
    'node_modules/handlebars': { handlebars: 'bin/handlebars' },
    'node_modules/husky': { husky: 'bin.js' },
    // 12.9: inkjs's own command line, which compiles ink files from the disk. Nothing of ours runs it: the exporter's check
    // thread imports the compiler and hands it files from memory (src/lib/game/ink/check-thread.ts).
    'node_modules/inkjs': { 'inkjs-compiler': 'bin/inkjs-compiler.js' },
    'node_modules/import-local': { 'import-local-fixture': 'fixtures/cli.js' },
    'node_modules/is-bun-module/node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/istanbul-lib-instrument/node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/jake': { jake: 'bin/cli.js' },
    'node_modules/jest': { jest: 'bin/jest.js' },
    'node_modules/jest-cli': { jest: 'bin/jest.js' },
    'node_modules/jest-snapshot/node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/jiti': { jiti: 'lib/jiti-cli.mjs' },
    'node_modules/js-yaml': { 'js-yaml': 'bin/js-yaml.mjs' },
    'node_modules/jsesc': { jsesc: 'bin/jsesc' },
    'node_modules/json5': { json5: 'lib/cli.js' },
    'node_modules/loose-envify': { 'loose-envify': 'cli.js' },
    'node_modules/lz-string': { 'lz-string': 'bin/bin.js' },
    'node_modules/make-dir/node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/mammoth': { mammoth: 'bin/mammoth' },
    'node_modules/mime': { mime: 'cli.js' },
    'node_modules/msgpackr-extract': { 'download-msgpackr-prebuilds': 'bin/download-prebuilds.js' },
    'node_modules/nanoid': { nanoid: 'bin/nanoid.cjs' },
    'node_modules/napi-postinstall': { 'napi-patch': 'lib/patch.js', 'napi-postinstall': 'lib/cli.js' },
    'node_modules/next': { next: 'dist/bin/next' },
    'node_modules/node-gyp-build-optional-packages': { 'node-gyp-build-optional-packages': 'bin.js', 'node-gyp-build-optional-packages-optional': 'optional.js', 'node-gyp-build-optional-packages-test': 'build-test.js' },
    'node_modules/pino': { pino: 'bin.js' },
    'node_modules/pino-pretty': { 'pino-pretty': 'bin.js' },
    'node_modules/playwright': { playwright: 'cli.js' },
    'node_modules/playwright-core': { 'playwright-core': 'cli.js' },
    'node_modules/prisma': { prisma: 'build/index.js' },
    'node_modules/resolve': { resolve: 'bin/resolve' },
    'node_modules/rollup': { rollup: 'dist/bin/rollup' },
    'node_modules/safe-regex2': { 'safe-regex2': 'bin/safe-regex2.js' },
    'node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/sentry': { sentry: 'dist/bin.cjs' },
    'node_modules/sharp/node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/test-exclude/node_modules/glob': { glob: 'dist/esm/bin.mjs' },
    'node_modules/tldts': { tldts: 'bin/cli.js' },
    'node_modules/ts-jest': { 'ts-jest': 'cli.js' },
    'node_modules/ts-jest/node_modules/semver': { semver: 'bin/semver.js' },
    'node_modules/tsconfig-paths/node_modules/json5': { json5: 'lib/cli.js' },
    'node_modules/tsx': { tsx: 'dist/cli.mjs' },
    'node_modules/typescript': { tsc: 'bin/tsc', tsserver: 'bin/tsserver' },
    'node_modules/uglify-js': { uglifyjs: 'bin/uglifyjs' },
    'node_modules/update-browserslist-db': { 'update-browserslist-db': 'cli.js' },
    'node_modules/uuid': { uuid: 'dist/esm/bin/uuid' },
    'node_modules/wawoff2': { 'woff2_compress.js': 'bin/woff2_compress.js', 'woff2_decompress.js': 'bin/woff2_decompress.js' },
    'node_modules/which': { 'node-which': 'bin/node-which' },
    'node_modules/write-good': { 'write-good': 'bin/write-good.js', writegood: 'bin/write-good.js' },
    'node_modules/yaml': { yaml: 'bin.mjs' },
};
/**
 * The lock entries that install a package under another name (an npm alias, `"string-width-cjs": "npm:string-width@…"`
 * in a dependency's manifest), held exactly: the entry's `name` is the package whose registry tarball npm ci fetches,
 * so an alias added by hand to an existing entry (`"name": "<another published package>"`) would install that package,
 * install scripts and all, where this one was. Each is a transitive dependency's own alias.
 */
const LOCK_ALIASES = {
    'node_modules/@jest/react-is-18': 'react-is',
    'node_modules/@jest/react-is-19': 'react-is',
    'node_modules/react-is-18': 'react-is',
    'node_modules/react-is-19': 'react-is',
    'node_modules/string-width-cjs': 'string-width',
    'node_modules/strip-ansi-cjs': 'strip-ansi',
    'node_modules/wrap-ansi-cjs': 'wrap-ansi',
};
/** The registry npm ci fetches every package of this repository from; a lock entry naming any other origin is refused. */
const NPM_REGISTRY = 'https://registry.npmjs.org';
/** An npm package name, scoped or not (lower case, as the registry publishes them). */
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
/** A published version: semver, a pre-release and build metadata allowed, never a range or another spec. */
const PUBLISHED_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** The integrity npm writes for a registry tarball. */
const SHA512_INTEGRITY = /^sha512-[A-Za-z0-9+/]+={0,2}$/;
/** The registry tarball of `name` at `version`, as npm writes it in a lock (`@scope/x` → `…/@scope/x/-/x-1.0.0.tgz`), or `null` for a name or version that is none. */
function registryTarball(name, version) {
    if (typeof name !== 'string' || !PACKAGE_NAME.test(name) || typeof version !== 'string' || !PUBLISHED_VERSION.test(version))
        return null;
    return `${NPM_REGISTRY}/${name}/-/${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`;
}
/**
 * Where each lock entry tells npm ci to fetch from, as problem lines (final review, tests-1). npm ci downloads an entry's
 * `resolved` URL as it stands and, when the entry says `hasInstallScript`, runs the tarball's install scripts, with
 * `node_modules/.bin` writable: measured on npm 10.9.9 and 11.19.1, an entry resolved to `http://127.0.0.1:8765/client-only-0.0.1.tgz`
 * with that tarball's `integrity` ran its `postinstall`, which wrote a stub over `node_modules/.bin/jest`, and `npm test`
 * exited 0. So every entry under `node_modules` is one of three shapes, and nothing else: a link to a repository folder
 * (`"link": true`, judged by `lockedPackages` and `linkedPackageNotHeld`); a package bundled in its parent's tarball
 * (`"inBundle": true`, naming no `resolved` or `integrity` of its own); or the registry tarball of the entry's own
 * package (its key's last segment, or a held alias's `name`) at a published version, with its sha512 `integrity`. That
 * refuses another host, a `git+…` or `github:` source (npm runs a git dependency's `prepare`), another package's
 * tarball on the registry (anyone may publish one), an entry with no `resolved` (npm would resolve its `version` as a
 * spec), and a repository folder key resolved to a URL.
 */
function registryEntriesNotHeld(lock, aliases = LOCK_ALIASES) {
    const entries = lock?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries))
        return [`packages: ${JSON.stringify(entries)}`];
    const out = [];
    for (const [key, entry] of Object.entries(entries)) {
        if (key === '' || entry === null || typeof entry !== 'object' || Array.isArray(entry))
            continue; // the root's own entry, or one `lockedPackages` reports
        const { link, inBundle, resolved, integrity, version, name } = entry;
        if (!underNodeModules(key)) {
            if (typeof resolved === 'string' && /^[a-z][\w+.-]*:/i.test(resolved))
                out.push(`${key}: a repository folder resolved to ${JSON.stringify(resolved)}`);
            continue;
        }
        if (link === true)
            continue;
        if (inBundle === true) {
            if (resolved !== undefined || integrity !== undefined)
                out.push(`${key}: a bundled package that names a source of its own: resolved ${JSON.stringify(resolved)} integrity ${JSON.stringify(integrity)}`);
            continue;
        }
        const held = Object.hasOwn(aliases, key) ? aliases[key] : undefined;
        if (name !== held)
            out.push(`${key}: name ${JSON.stringify(name ?? null)} (held: ${JSON.stringify(held ?? null)})`);
        const tarball = registryTarball(held ?? key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length), version);
        if (tarball === null)
            out.push(`${key}: no published package and version to fetch: version ${JSON.stringify(version)}`);
        else if (resolved !== tarball)
            out.push(`${key}: resolved ${JSON.stringify(resolved ?? null)}, not its own registry tarball ${tarball}`);
        if (typeof integrity !== 'string' || !SHA512_INTEGRITY.test(integrity))
            out.push(`${key}: integrity ${JSON.stringify(integrity ?? null)}`);
    }
    return out;
}
/** A `bin` value compared by what it says, whatever its key order or the realm that built it: `null` for none. */
const binKey = (bin) => bin !== null && typeof bin === 'object' && !Array.isArray(bin) ? JSON.stringify(Object.entries(bin).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : JSON.stringify(bin ?? null);
/** The lock's `bin` fields that are not `held`'s, both ways, as `<entry>: …` (an entry the lock does not hold, a command it does not link). */
function lockBinsNotHeld(lock, held = LOCK_BINS) {
    const entries = lock?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries))
        return [`packages: ${JSON.stringify(entries)}`];
    const out = [];
    for (const [key, entry] of Object.entries(entries)) {
        const has = entry !== null && typeof entry === 'object' && Object.hasOwn(entry, 'bin');
        const want = Object.hasOwn(held, key) ? held[key] : undefined;
        if (!has && want === undefined)
            continue;
        const bin = has ? entry.bin : undefined;
        if (binKey(bin) !== binKey(want))
            out.push(`${key}: bin ${JSON.stringify(bin ?? null)} (held: ${JSON.stringify(want ?? null)})`);
    }
    for (const key of Object.keys(held))
        if (!Object.hasOwn(entries, key))
            out.push(`${key}: held bin ${JSON.stringify(held[key])} for an entry the lock does not hold`);
    return out;
}
/**
 * The lock entries whose `hasInstallScript` flag is set, held EXACTLY, by their keys (fs review, tests-1). The flag is
 * what makes npm ci read a package's install scripts from its TARBALL's `package.json` (Arborist's rebuild loads that
 * file only for a node whose entry says `hasInstallScript`; measured on npm 11.19.1 in a scratch project, the lock
 * edited and `package.json` left alone: an entry `node_modules/zz-stub-runner` that existed only in the lock, hung under
 * another entry's `dependencies` and resolved to that package's own registry tarball with its sha512 `integrity`, was
 * installed and its `postinstall` ran; with the flag removed it was installed and that `postinstall` did not run).
 * Anyone may publish a package to the registry, so `registryEntriesNotHeld` cannot refuse such an entry (it IS its own
 * registry tarball), and that `postinstall` can write a stub over `node_modules/.bin/jest`. So the set of entries that
 * carry the flag is held as it stands, both ways: a new entry carrying it, the flag added to an existing entry, a value
 * that is not `true`, and a held entry that lost it (or left the lock) are each a problem. The root's own entry (`''`)
 * carries it for `package.json`'s own `postinstall`, which `LIFECYCLE_SCRIPTS` holds.
 *
 * The flag is NOT the only way npm ci runs a package's code at install, and an entry with no flag is not one that runs
 * nothing (repair review of fs, tests-1, measured on npm 11.19.1 with the flag absent): Arborist takes the lock entry
 * itself as the package's manifest, so a `scripts` member written into an entry runs (`lockMembersNotHeld` refuses
 * every member npm does not write), and it checks EVERY node for a `binding.gyp` in its tarball, running
 * `node-gyp rebuild` there (its `<!(cmd)` expansions included) when the package declares no `install` or
 * `preinstall`, which no field of the lock shows. That last door is closed by holding WHICH packages the lock installs
 * at all (`LOCK_KEYS_FILE`): a package's tarball is fixed by its `integrity`, and its name (the key, or a held alias)
 * by `registryEntriesNotHeld`, so a new package whose tarball carries one cannot enter the lock without a new key. A new
 * VERSION of a package the lock already holds is its own publisher's to make, and is read in the lock's diff like any
 * dependency change.
 */
const LOCK_INSTALL_SCRIPTS = new Set([
    '',
    'node_modules/@babel/polyfill/node_modules/core-js',
    'node_modules/@parcel/watcher',
    'node_modules/@prisma/engines',
    'node_modules/@swc/core',
    'node_modules/core-js',
    'node_modules/es5-ext',
    'node_modules/esbuild',
    'node_modules/fsevents',
    'node_modules/msgpackr-extract',
    'node_modules/prisma',
]);
/** The lock's `hasInstallScript` flags that are not `held`'s, both ways, as `<entry>: …` (a flag not held, a held flag not `true` or gone). */
function lockInstallScriptsNotHeld(lock, held = LOCK_INSTALL_SCRIPTS) {
    const entries = lock?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries))
        return [`packages: ${JSON.stringify(entries)}`];
    const out = [];
    for (const [key, entry] of Object.entries(entries)) {
        const has = entry !== null && typeof entry === 'object' && Object.hasOwn(entry, 'hasInstallScript');
        const flag = has ? entry.hasInstallScript : undefined;
        // `false`, or no flag, reads no install script from the tarball (a lock entry's own `scripts` and a tarball's
        // `binding.gyp` are other doors: `lockMembersNotHeld`, `lockKeysNotHeld`); any other value is read as one that does
        const runs = has && flag !== false;
        if (held.has(key) ? flag !== true : runs)
            out.push(`${key}: hasInstallScript ${JSON.stringify(flag ?? null)} (held: ${held.has(key)})`);
    }
    for (const key of held)
        if (!Object.hasOwn(entries, key))
            out.push(`${key}: held hasInstallScript for an entry the lock does not hold`);
    return out;
}
/**
 * The members npm itself writes into a lock entry, and nothing else (repair review of fs, tests-1): Arborist's
 * `Shrinkwrap.metaFromNode` (npm 11.19.1) writes the package's `version`, its dependency maps, `bundleDependencies`,
 * `acceptDependencies`, `funding`, `engines`, `os`, `cpu`, `libc`, `integrity`, `license`, `hasInstallScript`, `bin`,
 * `deprecated` and `workspaces`, a `name` for an alias or a top, `inBundle`, `resolved`, `link` and the dependency
 * flags `peer`, `dev`, `optional` and `devOptional`, and `devDependencies` only for a top (`devDependencies` is held to
 * an entry outside `node_modules`: the root, a workspace's folder). npm ci takes the entry as the package's manifest,
 * so a member it never writes is a member somebody wrote by hand to be read: `scripts` (measured: a
 * `"scripts": { "postinstall": … }` added to `node_modules/is-number`, no `hasInstallScript`, ran under `npm ci`) and
 * `gypfile` first. Two that npm does write are refused too, since no entry carries them today and each lets an
 * install reach packages no key of this lock names: `hasShrinkwrap` (reify reads the package's own
 * `npm-shrinkwrap.json` from its tarball and installs the subtree it names) and `extraneous`.
 */
const LOCK_ENTRY_MEMBERS = new Set([
    'version',
    'resolved',
    'integrity',
    'name',
    'license',
    'dependencies',
    'optionalDependencies',
    'peerDependencies',
    'peerDependenciesMeta',
    'bundleDependencies',
    'acceptDependencies',
    'devDependencies',
    'engines',
    'os',
    'cpu',
    'libc',
    'funding',
    'deprecated',
    'bin',
    'hasInstallScript',
    'workspaces',
    'inBundle',
    'link',
    'dev',
    'optional',
    'devOptional',
    'peer',
]);
/** The members of a lockfile version 3 lock: anything else (a v1 `dependencies` tree beside `packages`) is refused. */
const LOCK_FILE_MEMBERS = ['lockfileVersion', 'name', 'packages', 'requires', 'version'];
/** Each member of the lock, or of one of its entries, that npm does not write there, as `<entry>: member <name>` (`<lock>` for the file itself). */
function lockMembersNotHeld(lock) {
    if (lock === null || typeof lock !== 'object' || Array.isArray(lock))
        return [`<lock>: ${JSON.stringify(lock)}`];
    const out = [];
    for (const member of Object.keys(lock))
        if (!LOCK_FILE_MEMBERS.includes(member))
            out.push(`<lock>: member ${member}`);
    const { lockfileVersion, packages } = lock;
    if (lockfileVersion !== 3)
        out.push(`<lock>: lockfileVersion ${JSON.stringify(lockfileVersion ?? null)}`);
    if (packages === null || typeof packages !== 'object' || Array.isArray(packages))
        return [...out, `packages: ${JSON.stringify(packages)}`];
    for (const [key, entry] of Object.entries(packages)) {
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
            out.push(`${key}: ${JSON.stringify(entry)}`);
            continue;
        }
        for (const member of Object.keys(entry)) {
            if (!LOCK_ENTRY_MEMBERS.has(member))
                out.push(`${key}: member ${member}`);
            else if (member === 'devDependencies' && underNodeModules(key))
                out.push(`${key}: member devDependencies (npm writes it only for a top)`);
        }
    }
    return out;
}
/**
 * Every key of `package-lock.json`'s `packages`, held EXACTLY, as the sorted list in `LOCK_KEYS_FILE` (repair review of
 * fs, tests-1). A `binding.gyp` in a tarball runs at `npm ci` with nothing in the lock to show it (see
 * `LOCK_INSTALL_SCRIPTS`), and a package the lock alone names (hung under another entry's `dependencies`, its own
 * registry tarball) is installed though no `package.json` asks for it, so which packages the lock installs is held
 * here, both ways: a new key and a key gone are each a problem, shown in the list's diff. When a dependency change
 * moves the list, read what each new package is (its tarball, a `binding.gyp` or an install script in it) before
 * taking the lock's keys with `LOCK_KEYS_REGENERATE`.
 */
const LOCK_KEYS_FILE = 'tests/fixtures/npm/package-lock-keys.json';
const LOCK_KEYS_REGENERATE_OF = (folder, keysFile) => `node -e "const l=require('./${folder === '' ? '' : `${folder}/`}package-lock.json');require('fs').writeFileSync('${keysFile}',JSON.stringify(Object.keys(l.packages).sort((a,b)=>a<b?-1:a>b?1:0),null,1)+'\\n')"`;
const LOCK_KEYS_REGENERATE = LOCK_KEYS_REGENERATE_OF('', LOCK_KEYS_FILE);
/** The lock's keys that `held` does not name and `held`'s that the lock does not hold, as `<key>: …`. */
function lockKeysNotHeld(lock, held, keysFile = LOCK_KEYS_FILE) {
    const entries = lock?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries))
        return [`packages: ${JSON.stringify(entries)}`];
    const keys = new Set(held);
    const out = [];
    for (const key of Object.keys(entries))
        if (!keys.has(key))
            out.push(`${key}: a lock entry ${keysFile} does not hold`);
    for (const key of held)
        if (!Object.hasOwn(entries, key))
            out.push(`${key}: held in ${keysFile} for an entry the lock does not hold`);
    return out;
}
/**
 * The files npm reads that change what every npm-run gate runs without a line of `ci.yml` or a script changing (review
 * of round 7), as repository paths, from git's file list: a committed `.npmrc` (npm reads the project's for every
 * `npm ci`, `npm test` and `npm run`, and `script-shell=/bin/true` there makes each gate run `true` and pass), and a
 * `binding.gyp` (in the root's or a workspace's folder with no `install` or `preinstall` script, npm ci runs
 * `node-gyp rebuild` there as its default `install`, and gyp runs the commands the file names). None is tracked today,
 * so any one, in any folder, is refused.
 */
const npmFilesTracked = (files) => files.filter((f) => ['.npmrc', 'binding.gyp'].includes(path.posix.basename(f)));
/**
 * The repository paths under a `node_modules` folder (review of round 9). None is tracked or left unignored today, so
 * `npm ci`, which empties `node_modules` before it installs, starts from nothing the checkout holds there, and a lock
 * key under `node_modules` can never name a file of the repository: which is what lets `lockedPackages` leave such keys
 * out of the population it judges.
 */
const nodeModulesTracked = (files) => files.filter(underNodeModules);
/**
 * Every way into what `npm ci` installs from the repository that this file holds, judged together over one repository
 * (review of round 9: a line of the real-tree test that nothing planted could reach went unproved), as problem lines,
 * every one at once: what neither the globs' reader nor the lock's can place, a `file:` archive, a workspace the lock
 * does not hold or link, a path under `node_modules` the checkout holds, and what each package the lock's keys name
 * holds, read through `manifestOf` (the disk, for the real tree), and every registry entry fetched from anywhere but its
 * own registry tarball (`registryEntriesNotHeld`). The commands the lock links are held beside it, by `lockBinsNotHeld`
 * against `LOCK_BINS`, since that table is the real lock's and not a property of any repository.
 */
function npmInstallNotHeld(repo) {
    const found = workspacePackages(repo.workspaces, repo.files, repo.links);
    const locked = lockedPackages(repo.lock);
    const entries = repo.lock?.packages;
    return [
        ...found.unread,
        ...locked.unread,
        ...locked.tarballs.map((t) => `file: archive: ${t}`),
        ...workspacesNotLocked(found.packages, repo.lock),
        ...nodeModulesTracked(repo.files).map((f) => `a path under node_modules: ${f}`),
        ...locked.folders.flatMap((folder) => linkedPackageNotHeld(folder, repo.manifestOf(folder), entries?.[folder])),
        ...registryEntriesNotHeld(repo.lock, repo.aliases),
        ...lockMembersNotHeld(repo.lock),
    ];
}

/**
 * THE LOCKS THE PRODUCT INSTALLS FROM (Phase 10.1, D68), each with its own held tables: the root's, and `desktop/`'s,
 * whose package is Electron's and never a workspace of the root (an Electron download beside every web build, and one
 * lock deciding both). An entry whose folder holds neither a package.json nor a lock is skipped, since nothing can be
 * installed there; one of the two alone is a problem. The desktop tables are EMPTY until its package lands (Phase 11.5):
 * a command its lock links, an alias, an install script (Electron's own download is one) or a lifecycle script is then
 * read and listed here in the change that brings it, as the root's are. A gate script is listed in the change that makes
 * a CI job run it.
 *
 * NOT here, and why: `site/` (docs-site.yml, contents: read, not a required check) and `release/` (release.yml, main
 * only) each install outside every required check, and no lock of theirs reaches the product. A new package-lock.json
 * anywhere is triaged between the two in tests/unit/checked-locks.test.ts.
 */
const CHECKED_LOCKS = [
    {
        folder: '',
        required: true,
        gateScripts: GATE_SCRIPTS,
        lifecycleScripts: LIFECYCLE_SCRIPTS,
        bins: LOCK_BINS,
        aliases: LOCK_ALIASES,
        installScripts: LOCK_INSTALL_SCRIPTS,
        keysFile: LOCK_KEYS_FILE,
    },
    {
        folder: 'desktop',
        required: false,
        gateScripts: {},
        lifecycleScripts: {},
        bins: {},
        aliases: {},
        installScripts: new Set(),
        keysFile: 'tests/fixtures/npm/desktop-lock-keys.json',
    },
];

/** Whether a checkout holds neither file of an optional lock: nothing can be installed in its folder. */
const lockAbsent = (root, held) => !held.required && !['package.json', 'package-lock.json'].some((f) => fs.existsSync(path.join(root, held.folder, f)));

/**
 * A folder with a lock of its own that the ROOT would install too, as problem lines: named by a workspace glob, or by a
 * key of the root's lock. Its package would then be installed from two locks, one of them unread for it.
 */
function lockFoldersNotApart(pkg, lock, folders) {
    const entries = lock?.packages !== null && typeof lock?.packages === 'object' ? lock.packages : {};
    return folders.flatMap((folder) => [
        ...workspacePackages(pkg?.workspaces, [`${folder}/package.json`]).packages.map(() => `package.json: a workspace pattern names ${folder}/, which has a lock of its own`),
        ...Object.keys(entries)
            .filter((key) => key === folder || key.startsWith(`${folder}/`))
            .map((key) => `package-lock.json: ${key}: under ${folder}/, which has a lock of its own`),
    ]);
}

/** The repository's paths as git lists them (tracked, and untracked but not ignored), as `repoRelativeFiles` does. */
function gitFiles(root) {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    return out.split('\0').filter((f) => f !== '' && fs.existsSync(path.join(root, f)));
}

/** The gate scripts package.json does not hold as `held` does, as `<name>: <value>` (`null`: absent). */
function gateScriptsNotHeld(scripts, held = GATE_SCRIPTS) {
    return Object.keys(held)
        .filter((name) => (Object.hasOwn(scripts, name) ? scripts[name] : undefined) !== held[name])
        .map((name) => `package.json: ${name}: ${JSON.stringify(Object.hasOwn(scripts, name) ? scripts[name] : null)} (held: ${JSON.stringify(held[name])})`);
}

/**
 * Every problem with what `npm ci` would run in one checked lock's folder, all at once: the gate scripts and the scripts
 * npm runs around them and `npm ci` (package.json), what the lock links and installs (`npmInstallNotHeld`), the commands
 * it links (its `bins`), the entries whose install scripts it runs (`installScripts`) and the packages it installs at all
 * (`keysFile`). Paths are the folder's own, as its npm reads them; a problem outside the root's folder is named by it. A
 * file this reader cannot read is a problem, never a pass.
 */
function lockProblems(root, held, files) {
    const at = held.folder === '' ? '' : `${held.folder}/`;
    const readJson = (rel) => {
        const file = path.join(root, rel);
        if (!fs.existsSync(file)) return { value: undefined, problem: `${rel}: not found` };
        try {
            return { value: JSON.parse(fs.readFileSync(file, 'utf8')), problem: null };
        } catch (e) {
            return { value: undefined, problem: `${rel}: not JSON (${e instanceof Error ? e.message : String(e)})` };
        }
    };
    const pkg = readJson(`${at}package.json`);
    const lock = readJson(`${at}package-lock.json`);
    const keys = readJson(held.keysFile);
    const unread = [pkg.problem, lock.problem, keys.problem].filter((p) => p !== null);
    if (unread.length > 0) return unread;
    const declared = pkg.value !== null && typeof pkg.value === 'object' ? pkg.value.scripts : null;
    // a package no gate runs a script of may declare none
    const scripts = declared === undefined && Object.keys(held.gateScripts).length === 0 ? {} : declared;
    if (scripts === null || typeof scripts !== 'object' || Array.isArray(scripts)) return [`${at}package.json: scripts: ${JSON.stringify(scripts ?? null)}`];
    if (!Array.isArray(keys.value) || !keys.value.every((k) => typeof k === 'string')) return [`${held.keysFile}: not a list of keys`];
    const inside = files.filter((f) => f.startsWith(at)).map((f) => f.slice(at.length));
    const links = inside.filter((f) => fs.lstatSync(path.join(root, at, f)).isSymbolicLink());
    const manifestOf = (folder) => {
        const file = path.join(root, at, folder, 'package.json');
        if (!fs.existsSync(file)) return undefined;
        try {
            return JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch {
            return null;
        }
    };
    const keyProblems = lockKeysNotHeld(lock.value, keys.value, held.keysFile);
    return [
        ...gateScriptsNotHeld(scripts, held.gateScripts),
        ...lifecycleNotHeld(scripts, held.lifecycleScripts, held.gateScripts),
        ...npmInstallNotHeld({ workspaces: pkg.value.workspaces, files: inside, links, lock: lock.value, manifestOf, aliases: held.aliases }),
        ...lockBinsNotHeld(lock.value, held.bins),
        ...lockInstallScriptsNotHeld(lock.value, held.installScripts),
        ...keyProblems,
        ...(keyProblems.length > 0 ? [`Read what each new package is (its tarball, a binding.gyp or an install script in it), then: ${LOCK_KEYS_REGENERATE_OF(held.folder, held.keysFile)}`] : []),
    ].map((problem) => (at === '' ? problem : `${at} ${problem}`));
}

/**
 * Every problem with what `npm ci` would run from the checkout at `root`, as problem lines, all at once: each checked
 * lock's own (`lockProblems`), a folder with a lock of its own that the root would install too (`lockFoldersNotApart`),
 * and the files npm reads that a diff of those does not show (`.npmrc`, `binding.gyp`), anywhere in the tree.
 */
function repositoryInstallProblems(root) {
    const files = gitFiles(root);
    const present = CHECKED_LOCKS.filter((held) => !lockAbsent(root, held));
    const rootJson = (rel) => {
        try {
            return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
        } catch {
            return undefined; // reported by the root's own `lockProblems`
        }
    };
    return [
        ...present.flatMap((held) => lockProblems(root, held, files)),
        ...lockFoldersNotApart(rootJson('package.json'), rootJson('package-lock.json'), CHECKED_LOCKS.map((held) => held.folder).filter((folder) => folder !== '')),
        ...npmFilesTracked(files).map((f) => `a file npm reads: ${f}`),
    ];
}

function main(root = process.cwd()) {
    let problems;
    try {
        problems = repositoryInstallProblems(root);
    } catch (e) {
        problems = [`the check could not read the checkout: ${e instanceof Error ? e.message : String(e)}`];
    }
    if (problems.length > 0) {
        process.stderr.write(`check-lock: ${problems.length} problem(s) with what npm ci would run; nothing was installed.\n`);
        for (const p of problems) process.stderr.write(`  ${p}\n`);
        return 1;
    }
    const checked = CHECKED_LOCKS.filter((held) => !lockAbsent(root, held)).map((held) => path.posix.join(held.folder, 'package-lock.json'));
    process.stdout.write(`check-lock: package.json and package-lock.json hold what npm ci runs (${checked.join(', ')}).\n`);
    return 0;
}

module.exports = {
    GATE_SCRIPTS,
    LIFECYCLE_SCRIPTS,
    NPM_CI_LIFECYCLE,
    LOCK_BINS,
    LOCK_ALIASES,
    NPM_REGISTRY,
    LOCK_INSTALL_SCRIPTS,
    LOCK_ENTRY_MEMBERS,
    LOCK_FILE_MEMBERS,
    LOCK_KEYS_FILE,
    LOCK_KEYS_REGENERATE,
    CHECKED_LOCKS,
    lockFoldersNotApart,
    lifecycleNames,
    lifecycleNotHeld,
    gateScriptsNotHeld,
    workspacePackages,
    underNodeModules,
    lockPath,
    lockedPackages,
    workspacesNotLocked,
    linkedPackageNotHeld,
    registryTarball,
    registryEntriesNotHeld,
    lockBinsNotHeld,
    lockInstallScriptsNotHeld,
    lockMembersNotHeld,
    lockKeysNotHeld,
    npmFilesTracked,
    nodeModulesTracked,
    npmInstallNotHeld,
    repositoryInstallProblems,
    main,
};

if (require.main === module) process.exit(main());
