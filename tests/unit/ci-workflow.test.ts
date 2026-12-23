/**
 * The CI workflow keeps its shape: the required checks by exact name (Phase
 * 0.1's four, Phase 0.4's Security, CodeQL and Docker, and E2E), the triggers,
 * superseded-run cancellation, Node 24, the security gates at their
 * strictness, and no secret anywhere. A required check is matched by NAME in branch protection,
 * so a renamed job silently stops being required — this test is where that
 * rename fails instead.
 *
 * Read twice (review of round 5): as text, line by line, which is where a
 * comment, a spelling or an indentation is seen; and as the runner reads it,
 * parsed by the `yaml` package (a dependency already), which is where a step the
 * text reader cannot place (a bare `-` entry, a key after a comment line, an
 * explicit `? key`, an alias) is seen. Both readers are held to the same steps
 * (`stepsNotHeld`, `parsedNotHeld`), so a step one of them misreads fails the
 * other.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse as parseYaml } from 'yaml';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

const ci = fs.readFileSync(path.resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf8');

/** The file as the shell and the runner read it: comment lines dropped, every `${{ … }}` expression emptied (its `||` is GitHub's). */
const shellOf = (text: string): string =>
    text
        .split('\n')
        .filter((l) => !/^\s*#/.test(l))
        .join('\n')
        .replace(/\$\{\{[\s\S]*?\}\}/g, '${{}}');

/**
 * A shell command whose failure is made not to count (audit A-100; round 2), read over `shellOf`: any `||` but one into
 * a failing `exit` (`|| true`, `|| :`, `|| echo …`, `|| printf …`, `|| exit 0`, `|| truer`), a status inverted with `!`,
 * errexit or pipefail turned off (`set +e`, `set +o errexit`, `set +o pipefail`, `set +eo pipefail`), or a command sent to
 * the background with a lone `&`, whose step then ends with whatever follows it. `|| exit` and `|| exit 1` keep the failing
 * status, and `&&`, `2>&1`, `&>` and `|&` send nothing to the background.
 */
const SWALLOWED_EXIT = /\|\|(?!\s*exit(?:\s+[1-9]\d*)?\s*(?:$|[;#)&]))|\bset\s+\+[a-z]*[eo][a-z]*\b|(?:^|[;&|(]|\brun:)\s*!\s|(?<![&>|])&(?![&>\d])/m;
const swallows = (text: string): string | null => SWALLOWED_EXIT.exec(shellOf(text))?.[0] ?? null;

/** The `if:` conditions the file may hold, by the step they sit on: each gates nothing. */
const ALLOWED_CONDITIONS = [
    "name: Fetch EPUBCheck (pinned, checksum verified) :: steps.epubcheck-cache.outputs.cache-hit != 'true'",
    "name: Fetch EPUBCheck (pinned, checksum verified) :: steps.epubcheck-cache.outputs.cache-hit != 'true'",
    'name: Keep the SARIF :: always()',
    'name: Keep the report on failure :: failure()',
].sort();

/** Every `if:` condition, the key quoted or not, by the step it belongs to: the nearest `- ` (or bare `-`) above it, by its name, uses or run. */
function conditionsOf(text: string): string[] {
    const lines = text.split('\n');
    return lines
        .flatMap((line, i) => {
            const m = /^\s*(?:- )?["']?if["']?\s*:\s*(.+)$/.exec(line);
            if (!m) return [];
            let j = i;
            while (j >= 0 && !/^\s*-(?:\s|$)/.test(lines[j])) j--;
            const head = j >= 0 ? lines.slice(j, i + 1).find((l) => /^\s*(?:- )?(?:name|uses|run):/.test(l))?.trim().replace(/^- /, '') : undefined;
            return [`${head ?? '(not a step)'} :: ${m[1].trim()}`];
        })
        .sort();
}

/**
 * The edits KNOWN to make a gate advisory without deleting it (a list of spellings, not a proof that none other exists):
 * `continue-on-error`, a swallowed exit, an `if:` beyond the four that gate nothing, a `shell:` or `defaults:` key (a
 * `shell: bash {0}` drops the `-e` the runner's default bash runs with; none is needed today), a flow-style mapping
 * (`- { name: x, if: false, run: … }`), which hides its keys from every line-anchored read here, and the side doors of
 * `SIDE_DOORS`. A gate's own step is held exactly (`gatesNotHeld`), every job's steps by what each runs, in order
 * (`stepsNotHeld`), and the parsed workflow by its steps, inputs, variables, service containers and keys
 * (`parsedNotHeld`), so no step or container beside a gate can change what the gate runs without failing there;
 * `SIDE_DOORS` holds, line by line, the doors no step's command shows (a job's or a step's other keys, and a line that
 * names a setting).
 */
function advisory(text: string): string[] {
    const out: string[] = [];
    if (/continue-on-error/.test(text)) out.push('continue-on-error');
    const swallowed = swallows(text);
    if (swallowed !== null) out.push(`swallowed exit: ${swallowed.trim()}`);
    const conditions = conditionsOf(text);
    if (JSON.stringify(conditions) !== JSON.stringify(ALLOWED_CONDITIONS)) out.push(`conditions: ${conditions.join(' | ')}`);
    const code = shellOf(text).split('\n');
    for (const line of code) {
        if (/^\s*(?:- )?["']?(?:shell|defaults)["']?\s*:/.test(line)) out.push(`key: ${line.trim()}`);
        if (/(?:^\s*-|:)\s*\{/.test(line)) out.push(`flow mapping: ${line.trim()}`);
    }
    for (const line of text.split('\n').filter((l) => !/^\s*#/.test(l))) {
        for (const [door, re] of SIDE_DOORS) if (re.test(line)) out.push(`side door (${door}): ${line.trim()}`);
    }
    return out;
}

/**
 * Ways to change what a gate's command runs from OUTSIDE its step (reviews of round 2 and 3), each refused on any line of
 * the file (comment lines dropped, `${{ … }}` kept, since a path or a variable can be named inside one): an npm setting
 * from the environment (`npm_config_script_shell: /bin/true` makes every `npm test` run `true`), Node's or bash's start-up
 * variables, a `PATH` set as a job's or a step's variable (a stub `npm` first on it), Trivy's own settings
 * (`TRIVY_EXIT_CODE`), an earlier step that rewrites a script or npm's configuration (`npm pkg set scripts.test=true`,
 * `npm config set`, `npm set`) or names the files they live in (`> .npmrc`, `sed -i … package.json`) or the test runners'
 * own configuration (`jest.config.js`, `playwright.config.ts`, `eslint.config.mjs`, a `tsconfig`), a write to the runner's
 * PATH or environment files (a stub `npm` on `$GITHUB_PATH`) or the retired workflow commands that did the same, and a
 * job `container:`, which runs every step, gates included, with another image's `npm` and `node`. None is used today.
 * `package.json`'s gate scripts are held exactly too (`GATE_SCRIPTS`), since editing that file is the one-line way to the
 * same end. A door that is a STEP's command (a stub written into `node_modules`, an `ln` over a command, an `npm install`,
 * a local action) needs no entry here: every step's command is held by `STEP_RUNS` (review of round 4, which found four
 * such doors a list of spellings had missed), every variable the workflow sets, parsed, by `WORKFLOW_ENV` and
 * `JOB_ENVS`, so a setting spelt where no line shows it (an explicit `? PATH` key) fails there, and every service
 * container, parsed, by `JOB_SERVICES` (review of round 6: a mounted workspace and a health check write into
 * `node_modules` from outside every step). The scripts npm runs AROUND a gate's own (`pretest`, `postinstall`) are
 * held by `LIFECYCLE_SCRIPTS`, each package npm ci links (a workspace, a `file:` folder) by `linkedPackageNotHeld` over
 * the lock's keys (`lockedPackages`), every other lock entry by where npm ci fetches it from (`registryEntriesNotHeld`)
 * every command the lock links into `node_modules/.bin` by `LOCK_BINS` (final review, tests-1), every entry whose
 * install scripts npm ci reads from its tarball by `LOCK_INSTALL_SCRIPTS` (fs review, tests-1: a lock-only entry that is
 * its own registry tarball still runs its `postinstall` when it says `hasInstallScript`), every member of every entry
 * by `LOCK_ENTRY_MEMBERS` and every package the lock installs by its key, `LOCK_KEYS_FILE` (repair review of fs,
 * tests-1: an entry's own `scripts` member and a tarball's `binding.gyp` run with no flag at all), the scripts a step
 * runs before a gate of its job by their contents (`STEP_SCRIPTS`, final review, tests-7), and a committed `.npmrc` or
 * `binding.gyp`, which npm reads without a script naming it, by `npmFilesTracked` (reviews of round 7, 8 and 9).
 */
const SIDE_DOORS: ReadonlyArray<readonly [string, RegExp]> = [
    ['npm setting', /npm_config_/i],
    ['start-up variable', /\b(?:NODE_OPTIONS|NODE_PATH|BASH_ENV|ENV)\b\s*[:=]/],
    ['PATH variable', /^\s*["']?PATH["']?\s*:/],
    ['Trivy setting', /\bTRIVY_\w+/],
    ['npm rewrite', /\bnpm\s+(?:pkg\s+(?:set|delete)|config\s+(?:set|delete|edit)|set)\b/],
    ['npm configuration file', /\.npmrc\b/],
    ['package.json named', /\bpackage\.json\b/],
    ['test runner configuration', /\b(?:jest\.(?:config|setup)|playwright\.config|eslint\.config)\b|\btsconfig\b/],
    ['runner PATH or env', /\bGITHUB_(?:PATH|ENV)\b|::(?:add-path|set-env)\b/],
    ['job container', /^\s*["']?container["']?\s*:/],
];

/**
 * The `package.json` scripts the gates run, held exactly (review of round 3): `npm test` runs whatever `scripts.test`
 * says, so `"test": "true"` would make the Test check pass with every command in `ci.yml` untouched. A gate command's
 * script is listed here or the test below fails.
 */
const GATE_SCRIPTS: Record<string, string> = {
    test: 'jest --selectProjects unit rendered',
    'test:integration': 'jest --selectProjects integration --runInBand',
    'test:e2e': 'playwright test',
    lint: 'eslint .',
    'lint:shell': "git ls-files -z '*.sh' | xargs -0 shellcheck -S warning",
    typecheck: 'tsc --noEmit && tsc --noEmit -p packages/ui/tsconfig.json',
    build: 'next build --webpack',
    'build:check': 'node scripts/check-build.js',
    'build:worker': 'node scripts/build-worker.mjs',
    'migrate:deploy': 'prisma migrate deploy',
};

/** The npm scripts a command runs: `npm test …` → `test`, `npm run test:integration …` → `test:integration`. */
const scriptsRunBy = (command: string): string[] => [...command.matchAll(/\bnpm\s+(?:test\b|run\s+([\w:-]+))/g)].map((m) => m[1] ?? 'test');

/**
 * The scripts npm runs AROUND the ones `GATE_SCRIPTS` holds (review of round 6), held exactly: the two the package has
 * today as they are, every other one absent. `npm ci`, in every Node job before any gate, runs the package's own
 * `preinstall`, `install`, `postinstall`, `prepublish`, `preprepare`, `prepare` and `postprepare` (npm's `ci.js`), and,
 * when it changed `node_modules`, `predependencies`, `dependencies` and `postdependencies` (Arborist's reify); `npm test`
 * and `npm run <s>` run `pre<s>` before `<s>` and `post<s>` after it (npm's `run.js`). So
 * `"pretest": "echo exit 0 > node_modules/.bin/jest"`, or `postinstall` given the same write, changes what the Unit
 * tests gate runs with every script `GATE_SCRIPTS` holds untouched.
 */
const LIFECYCLE_SCRIPTS: Readonly<Record<string, string>> = { postinstall: 'prisma generate', prepare: 'husky' };
const NPM_CI_LIFECYCLE = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare', 'predependencies', 'dependencies', 'postdependencies'];

/** Every script name npm runs around a gate script or `npm ci`: npm ci's lifecycle, and `pre<s>` and `post<s>` for each script `s` a gate runs. */
const lifecycleNames = (gateScripts: readonly string[]): string[] => [...new Set([...NPM_CI_LIFECYCLE, ...gateScripts.flatMap((s) => [`pre${s}`, `post${s}`])])].sort();

/** The lifecycle scripts `package.json` does not hold as `LIFECYCLE_SCRIPTS` does, as `<name>: <value>` (`null`: absent). */
function lifecycleNotHeld(scripts: Readonly<Record<string, string>>): string[] {
    return lifecycleNames(Object.keys(GATE_SCRIPTS))
        .map((name) => [name, Object.hasOwn(scripts, name) ? scripts[name] : undefined] as const)
        .filter(([name, value]) => value !== LIFECYCLE_SCRIPTS[name])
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
function workspacePackages(workspaces: unknown, files: readonly string[], links: readonly string[] = []): { packages: string[]; unread: string[] } {
    if (workspaces === undefined) return { packages: [], unread: [] };
    const declared = Array.isArray(workspaces) ? workspaces : (workspaces as { packages?: unknown } | null)?.packages;
    if (!Array.isArray(declared)) return { packages: [], unread: [`workspaces: ${JSON.stringify(workspaces)}`] };
    const patterns: string[] = [];
    const unread: string[] = [];
    for (const entry of declared as unknown[]) {
        // npm strips a leading `/` or `./`, and globs each pattern as a folder (`<pattern>/`)
        const pattern = typeof entry === 'string' ? entry.replace(/^\.?\/+/, '').replace(/\/+$/, '') : '';
        if (pattern === '' || /[!{}[\]()\\]|\*\*/.test(pattern)) unread.push(`pattern: ${JSON.stringify(entry)}`);
        else patterns.push(pattern);
    }
    // the folder a pattern names and every parent it passes through: `packages/*` → `packages`, `packages/*`
    const positions = patterns.flatMap((p) => p.split('/').map((_, i, segments) => segments.slice(0, i + 1).join('/')));
    for (const link of links) if (positions.some((p) => path.posix.matchesGlob(link, p))) unread.push(`link at a workspace position: ${link}`);
    const packages = files.filter((f) => f.endsWith('/package.json') && patterns.some((p) => path.posix.matchesGlob(path.posix.dirname(f), p)));
    return { packages, unread };
}

/** A repository path or lock key with a `node_modules` segment: where npm installs, never a folder of the repository's own. */
const underNodeModules = (p: string): boolean => p.split('/').includes('node_modules');

/** A lock path as npm resolves it against the root (`./zz/` → `zz`), or `null` for one this reader cannot place: absolute, leaving the repository, the root itself, a backslash. */
function lockPath(p: string): string | null {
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
function lockedPackages(lock: unknown): { folders: string[]; tarballs: string[]; unread: string[] } {
    const entries = (lock as { packages?: unknown } | null)?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) return { folders: [], tarballs: [], unread: [`packages: ${JSON.stringify(entries)}`] };
    const folders = new Set<string>();
    const named: Array<readonly [string, string]> = [];
    const tarballs: string[] = [];
    const unread: string[] = [];
    for (const [key, entry] of Object.entries(entries as Record<string, unknown>)) {
        if (key === '') continue; // the root's own entry: its scripts are held by `LIFECYCLE_SCRIPTS`
        if (lockPath(key) !== key) {
            unread.push(`${key}: a key this reader cannot place`);
            continue;
        }
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
            unread.push(`${key}: ${JSON.stringify(entry)}`);
            continue;
        }
        if (!underNodeModules(key)) folders.add(key);
        const { link, resolved } = entry as { link?: unknown; resolved?: unknown };
        if (link !== undefined && typeof link !== 'boolean') unread.push(`${key}: link ${JSON.stringify(link)}`);
        else if (typeof resolved === 'string' && /^file:/i.test(resolved) && link !== true) tarballs.push(`${key}: ${resolved}`);
        else if (typeof resolved === 'string' && !/^[a-z][\w+.-]*:/i.test(resolved)) {
            const folder = lockPath(resolved.replace(/\\/g, '/'));
            if (folder === null) unread.push(`${key}: resolved ${JSON.stringify(resolved)}`);
            else named.push([key, folder]);
        } else if (link === true) unread.push(`${key}: link ${JSON.stringify(link)} resolved ${JSON.stringify(resolved)}`);
    }
    for (const [key, folder] of named) if (!folders.has(folder)) unread.push(`${key}: names a folder the lock holds no package key for: ${folder}`);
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
function workspacesNotLocked(packageFiles: readonly string[], lock: unknown): string[] {
    const raw = (lock as { packages?: unknown } | null)?.packages;
    const entries = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const linkedTo = new Set(
        Object.entries(entries).flatMap(([key, entry]) => {
            const { link, resolved } = (entry ?? {}) as { link?: unknown; resolved?: unknown };
            const folder = underNodeModules(key) && link === true && typeof resolved === 'string' ? lockPath(resolved.replace(/\\/g, '/')) : null;
            return folder === null ? [] : [folder];
        }),
    );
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
function linkedPackageNotHeld(folder: string, manifest: unknown, lockEntry: unknown): string[] {
    const file = `${folder}/package.json`;
    const entry = `package-lock.json packages[${JSON.stringify(folder)}]`;
    const out: string[] = [];
    if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) out.push(`${file}: ${manifest === undefined ? 'not found' : JSON.stringify(manifest)}`);
    else {
        const { scripts, bin, directories } = manifest as { scripts?: unknown; bin?: unknown; directories?: unknown };
        if (scripts !== undefined) {
            if (scripts === null || typeof scripts !== 'object' || Array.isArray(scripts)) out.push(`${file}: scripts: ${JSON.stringify(scripts)}`);
            else for (const name of NPM_CI_LIFECYCLE) if (Object.hasOwn(scripts, name)) out.push(`${file}: ${name}: ${JSON.stringify((scripts as Record<string, unknown>)[name])}`);
        }
        if (Object.hasOwn(manifest, 'bin')) out.push(`${file}: bin: ${JSON.stringify(bin)}`);
        if (directories !== undefined && (directories === null || typeof directories !== 'object' || Object.hasOwn(directories, 'bin')))
            out.push(`${file}: directories: ${JSON.stringify(directories)}`);
    }
    if (lockEntry === null || typeof lockEntry !== 'object' || Array.isArray(lockEntry)) out.push(`${entry}: ${lockEntry === undefined ? 'not found' : JSON.stringify(lockEntry)}`);
    else {
        const { bin, hasInstallScript } = lockEntry as { bin?: unknown; hasInstallScript?: unknown };
        if (Object.hasOwn(lockEntry, 'bin')) out.push(`${entry}: bin: ${JSON.stringify(bin)}`);
        if (hasInstallScript !== undefined && hasInstallScript !== false) out.push(`${entry}: hasInstallScript: ${JSON.stringify(hasInstallScript)}`);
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
const LOCK_BINS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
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
const LOCK_ALIASES: Readonly<Record<string, string>> = {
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
function registryTarball(name: unknown, version: unknown): string | null {
    if (typeof name !== 'string' || !PACKAGE_NAME.test(name) || typeof version !== 'string' || !PUBLISHED_VERSION.test(version)) return null;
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
function registryEntriesNotHeld(lock: unknown, aliases: Readonly<Record<string, string>> = LOCK_ALIASES): string[] {
    const entries = (lock as { packages?: unknown } | null)?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) return [`packages: ${JSON.stringify(entries)}`];
    const out: string[] = [];
    for (const [key, entry] of Object.entries(entries as Record<string, unknown>)) {
        if (key === '' || entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue; // the root's own entry, or one `lockedPackages` reports
        const { link, inBundle, resolved, integrity, version, name } = entry as Record<string, unknown>;
        if (!underNodeModules(key)) {
            if (typeof resolved === 'string' && /^[a-z][\w+.-]*:/i.test(resolved)) out.push(`${key}: a repository folder resolved to ${JSON.stringify(resolved)}`);
            continue;
        }
        if (link === true) continue;
        if (inBundle === true) {
            if (resolved !== undefined || integrity !== undefined) out.push(`${key}: a bundled package that names a source of its own: resolved ${JSON.stringify(resolved)} integrity ${JSON.stringify(integrity)}`);
            continue;
        }
        const held = Object.hasOwn(aliases, key) ? aliases[key] : undefined;
        if (name !== held) out.push(`${key}: name ${JSON.stringify(name ?? null)} (held: ${JSON.stringify(held ?? null)})`);
        const tarball = registryTarball(held ?? key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length), version);
        if (tarball === null) out.push(`${key}: no published package and version to fetch: version ${JSON.stringify(version)}`);
        else if (resolved !== tarball) out.push(`${key}: resolved ${JSON.stringify(resolved ?? null)}, not its own registry tarball ${tarball}`);
        if (typeof integrity !== 'string' || !SHA512_INTEGRITY.test(integrity)) out.push(`${key}: integrity ${JSON.stringify(integrity ?? null)}`);
    }
    return out;
}

/** A `bin` value compared by what it says, whatever its key order or the realm that built it: `null` for none. */
const binKey = (bin: unknown): string =>
    bin !== null && typeof bin === 'object' && !Array.isArray(bin) ? JSON.stringify(Object.entries(bin).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : JSON.stringify(bin ?? null);

/** The lock's `bin` fields that are not `held`'s, both ways, as `<entry>: …` (an entry the lock does not hold, a command it does not link). */
function lockBinsNotHeld(lock: unknown, held: Readonly<Record<string, Readonly<Record<string, string>>>> = LOCK_BINS): string[] {
    const entries = (lock as { packages?: unknown } | null)?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) return [`packages: ${JSON.stringify(entries)}`];
    const out: string[] = [];
    for (const [key, entry] of Object.entries(entries as Record<string, unknown>)) {
        const has = entry !== null && typeof entry === 'object' && Object.hasOwn(entry, 'bin');
        const want = Object.hasOwn(held, key) ? held[key] : undefined;
        if (!has && want === undefined) continue;
        const bin = has ? (entry as { bin?: unknown }).bin : undefined;
        if (binKey(bin) !== binKey(want)) out.push(`${key}: bin ${JSON.stringify(bin ?? null)} (held: ${JSON.stringify(want ?? null)})`);
    }
    for (const key of Object.keys(held)) if (!Object.hasOwn(entries, key)) out.push(`${key}: held bin ${JSON.stringify(held[key])} for an entry the lock does not hold`);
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
const LOCK_INSTALL_SCRIPTS: ReadonlySet<string> = new Set([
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
function lockInstallScriptsNotHeld(lock: unknown, held: ReadonlySet<string> = LOCK_INSTALL_SCRIPTS): string[] {
    const entries = (lock as { packages?: unknown } | null)?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) return [`packages: ${JSON.stringify(entries)}`];
    const out: string[] = [];
    for (const [key, entry] of Object.entries(entries as Record<string, unknown>)) {
        const has = entry !== null && typeof entry === 'object' && Object.hasOwn(entry, 'hasInstallScript');
        const flag = has ? (entry as { hasInstallScript?: unknown }).hasInstallScript : undefined;
        // `false`, or no flag, reads no install script from the tarball (a lock entry's own `scripts` and a tarball's
        // `binding.gyp` are other doors: `lockMembersNotHeld`, `lockKeysNotHeld`); any other value is read as one that does
        const runs = has && flag !== false;
        if (held.has(key) ? flag !== true : runs) out.push(`${key}: hasInstallScript ${JSON.stringify(flag ?? null)} (held: ${held.has(key)})`);
    }
    for (const key of held) if (!Object.hasOwn(entries, key)) out.push(`${key}: held hasInstallScript for an entry the lock does not hold`);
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
const LOCK_ENTRY_MEMBERS: ReadonlySet<string> = new Set([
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
function lockMembersNotHeld(lock: unknown): string[] {
    if (lock === null || typeof lock !== 'object' || Array.isArray(lock)) return [`<lock>: ${JSON.stringify(lock)}`];
    const out: string[] = [];
    for (const member of Object.keys(lock)) if (!LOCK_FILE_MEMBERS.includes(member)) out.push(`<lock>: member ${member}`);
    const { lockfileVersion, packages } = lock as { lockfileVersion?: unknown; packages?: unknown };
    if (lockfileVersion !== 3) out.push(`<lock>: lockfileVersion ${JSON.stringify(lockfileVersion ?? null)}`);
    if (packages === null || typeof packages !== 'object' || Array.isArray(packages)) return [...out, `packages: ${JSON.stringify(packages)}`];
    for (const [key, entry] of Object.entries(packages as Record<string, unknown>)) {
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
            out.push(`${key}: ${JSON.stringify(entry)}`);
            continue;
        }
        for (const member of Object.keys(entry)) {
            if (!LOCK_ENTRY_MEMBERS.has(member)) out.push(`${key}: member ${member}`);
            else if (member === 'devDependencies' && underNodeModules(key)) out.push(`${key}: member devDependencies (npm writes it only for a top)`);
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
const LOCK_KEYS_REGENERATE = `node -e "const l=require('./package-lock.json');require('fs').writeFileSync('${LOCK_KEYS_FILE}',JSON.stringify(Object.keys(l.packages).sort((a,b)=>a<b?-1:a>b?1:0),null,1)+'\\n')"`;

/** The lock's keys that `held` does not name and `held`'s that the lock does not hold, as `<key>: …`. */
function lockKeysNotHeld(lock: unknown, held: readonly string[]): string[] {
    const entries = (lock as { packages?: unknown } | null)?.packages;
    if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) return [`packages: ${JSON.stringify(entries)}`];
    const keys = new Set(held);
    const out: string[] = [];
    for (const key of Object.keys(entries)) if (!keys.has(key)) out.push(`${key}: a lock entry ${LOCK_KEYS_FILE} does not hold`);
    for (const key of held) if (!Object.hasOwn(entries, key)) out.push(`${key}: held in ${LOCK_KEYS_FILE} for an entry the lock does not hold`);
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
const npmFilesTracked = (files: readonly string[]): string[] => files.filter((f) => ['.npmrc', 'binding.gyp'].includes(path.posix.basename(f)));

/**
 * The repository paths under a `node_modules` folder (review of round 9). None is tracked or left unignored today, so
 * `npm ci`, which empties `node_modules` before it installs, starts from nothing the checkout holds there, and a lock
 * key under `node_modules` can never name a file of the repository: which is what lets `lockedPackages` leave such keys
 * out of the population it judges.
 */
const nodeModulesTracked = (files: readonly string[]): string[] => files.filter(underNodeModules);

/**
 * Every way into what `npm ci` installs from the repository that this file holds, judged together over one repository
 * (review of round 9: a line of the real-tree test that nothing planted could reach went unproved), as problem lines,
 * every one at once: what neither the globs' reader nor the lock's can place, a `file:` archive, a workspace the lock
 * does not hold or link, a path under `node_modules` the checkout holds, and what each package the lock's keys name
 * holds, read through `manifestOf` (the disk, for the real tree), and every registry entry fetched from anywhere but its
 * own registry tarball (`registryEntriesNotHeld`). The commands the lock links are held beside it, by `lockBinsNotHeld`
 * against `LOCK_BINS`, since that table is the real lock's and not a property of any repository.
 */
function npmInstallNotHeld(repo: {
    workspaces: unknown;
    files: readonly string[];
    links: readonly string[];
    lock: unknown;
    manifestOf: (folder: string) => unknown;
}): string[] {
    const found = workspacePackages(repo.workspaces, repo.files, repo.links);
    const locked = lockedPackages(repo.lock);
    const entries = (repo.lock as { packages?: Record<string, unknown> } | null)?.packages;
    return [
        ...found.unread,
        ...locked.unread,
        ...locked.tarballs.map((t) => `file: archive: ${t}`),
        ...workspacesNotLocked(found.packages, repo.lock),
        ...nodeModulesTracked(repo.files).map((f) => `a path under node_modules: ${f}`),
        ...locked.folders.flatMap((folder) => linkedPackageNotHeld(folder, repo.manifestOf(folder), entries?.[folder])),
        ...registryEntriesNotHeld(repo.lock),
        ...lockMembersNotHeld(repo.lock),
    ];
}

/** Top-level job blocks: `  <id>:` at two spaces under `jobs:`. */
function jobsOf(text: string): Record<string, string> {
    const body = text.slice(text.indexOf('\njobs:\n') + '\njobs:\n'.length);
    const out: Record<string, string> = {};
    const parts = body.split(/^ {2}(?=[a-z][\w-]*:\s*$)/m).filter((p) => p.trim());
    for (const part of parts) {
        const id = /^([a-z][\w-]*):/.exec(part)?.[1];
        if (id) out[id] = part;
    }
    return out;
}

/** A step's first line: `      - …`, or a bare `      -` whose keys start on the next line (review of round 5). */
const STEP_START = /^ {6}-(?: |$)/;

/**
 * A job's steps: each its `- ` (or bare `-`) line and every line below it indented further (a block scalar's included),
 * comments dropped. A comment line, at any indentation, and a blank line leave the step open, as YAML reads them (review
 * of round 5: `      # tolerated` before `        env:` once closed the step, and the key after it was nobody's); only a
 * line indented under 8 that is neither closes it.
 */
function stepsOf(job: string): string[][] {
    const out: string[][] = [];
    let open = false;
    for (const line of job.split('\n')) {
        const comment = /^\s*#/.test(line);
        if (STEP_START.test(line)) {
            out.push([line]);
            open = true;
        } else if (open && (/^ {8}/.test(line) || line.trim() === '' || comment)) {
            if (line.trim() && !comment) out[out.length - 1].push(line);
        } else open = false;
    }
    return out;
}

/**
 * Each job's gate commands, held EXACTLY (round 2): the step is its `run:` line and, at most, a `name:` — no `shell:`,
 * `if:`, `env:` or other key beside it, no block scalar, and the command byte for byte to the end of its line, so no
 * `&`, `| tee`, `!`, `|| …` or `set +o pipefail` can ride on it. Trivy's three steps are `uses:`, held exactly by
 * `TRIVY_GATES`.
 */
const GATES: Record<string, readonly string[]> = {
    lint: ['npm run lint', 'npm run lint:shell'],
    typecheck: ['npm run typecheck'],
    test: ['npm test -- --ci', 'npm run migrate:deploy', 'npm run test:integration -- --ci'],
    build: ['npm run build:check', 'npm run build:worker'],
    security: ['npm audit --omit=dev --audit-level=moderate', 'bash scripts/detect-secrets.sh --all'],
    codeql: ['node scripts/sarif-gate.js codeql-results'],
    docker: ['deploy/postgres/smoke.sh "inkquisitor-postgres:ci-${{ github.sha }}"'],
    e2e: ['npm run migrate:deploy', 'npm run build', 'npm run test:e2e'],
};

/**
 * The Docker job's three Trivy gates, by step name and the image each scans, held EXACTLY (round 3): the step is its
 * `- name:` line, the action pinned to a release's commit, and this `with:` block line for line (comments dropped), so
 * no `exit-code: '0'`, narrowed severity, dropped `ignore-unfixed`, extra input or key beside them gets through.
 */
const TRIVY_GATES: Record<string, string> = {
    'Gate: Trivy (CRITICAL,HIGH, fixable)': 'inkquisitor',
    'Gate: Trivy of the inkquisitor-postgres image (CRITICAL,HIGH, fixable)': 'inkquisitor-postgres',
    'Gate: Trivy of the inkquisitor-exporter image (CRITICAL,HIGH, fixable)': 'inkquisitor-exporter',
};
const trivyStep = (image: string): string[] => [
    '        with:',
    `          image-ref: ${image}:ci-\${{ github.sha }}`,
    '          format: table',
    "          exit-code: '1'",
    '          ignore-unfixed: true',
    '          vuln-type: os,library',
    '          severity: CRITICAL,HIGH',
    "          timeout: '15m'",
];

/** The gates a workflow text does not hold exactly once, as `<job>: <command>` (a Trivy gate as `docker: <step name>`). */
function gatesNotHeld(text: string): string[] {
    const jobs = jobsOf(text);
    const out: string[] = [];
    for (const [id, commands] of Object.entries(GATES)) {
        const keys = stepsOf(jobs[id] ?? '').map((step) =>
            step
                .map((l, i) => (i === 0 ? l.replace(STEP_START, ' '.repeat(8)) : l))
                .filter((l) => !/^ {8}name: /.test(l))
                .join('\n'),
        );
        for (const command of commands) if (keys.filter((k) => k === `        run: ${command}`).length !== 1) out.push(`${id}: ${command}`);
    }
    const docker = stepsOf(jobs.docker ?? '');
    for (const [name, image] of Object.entries(TRIVY_GATES)) {
        const held = docker.filter(
            (step) =>
                step[0] === `      - name: '${name}'` &&
                /^ {8}uses: aquasecurity\/trivy-action@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(step[1] ?? '') &&
                JSON.stringify(step.slice(2)) === JSON.stringify(trivyStep(image)),
        );
        if (held.length !== 1 || docker.filter((step) => step[0].includes(name)).length !== 1) out.push(`docker: ${name}`);
    }
    return out;
}

/**
 * What each job's steps run, in order, held EXACTLY (review of round 4): a step is its `uses:` line, or its `run:` line
 * and a block scalar's body (`run: |`), every other key dropped. Those keys are held beside it: a gate step's by
 * `gatesNotHeld` (none but its name), every step's `with:` by `STEP_INPUTS`, every `env:` by `WORKFLOW_ENV` and
 * `JOB_ENVS` (and none on a step), an `if:` by `ALLOWED_CONDITIONS`, and the keys a step or a job may carry at all by
 * `parsedNotHeld`. A new step anywhere in a job, written `- run:` or as a bare `-` entry, a removed or reordered one, a
 * command added to an existing step (`npm ci && npm i --no-save jest@npm:…`), a line added to a block, a stub written
 * into `node_modules`, an `ln` over a command, a local action (`uses: ./.github/actions/…`) or an action moved to another
 * version changes this list, so it fails here and is reviewed here: no step beside a gate can change what the gate runs
 * unseen, by its command or by its inputs. Every job is listed, since every job is a gate's.
 *
 * One thing this file cannot hold from inside itself: the Test job's OWN checkout. A `ref:` there would make the Test
 * job check out another commit and run that commit's copy of this test against that commit's `ci.yml`, so it would pass
 * whatever this file says (every other job's checkout is held here, from the Test job's run of this commit). That edit
 * is a reviewer's to see, in the diff of `ci.yml`.
 */
const STEP_RUNS: Record<string, readonly string[]> = {
    lint: [
        'uses: actions/checkout@v7',
        'uses: actions/setup-node@v7',
        'run: npm ci',
        'run: npm run lint',
        'run: pipx install shellcheck-py==0.11.0.1',
        'run: npm run lint:shell',
    ],
    typecheck: [
        'uses: actions/checkout@v7',
        'uses: actions/setup-node@v7',
        'run: npm ci',
        'run: npm run typecheck',
    ],
    test: [
        'uses: actions/checkout@v7',
        'uses: docker/setup-buildx-action@v4',
        'uses: docker/build-push-action@v7',
        'run: deploy/postgres/start.sh "inkquisitor-postgres:ci-${{ github.sha }}" inkquisitor_test',
        'uses: actions/setup-node@v7',
        'run: npm ci',
        'uses: actions/setup-java@v4',
        'uses: actions/cache@v4',
        'run: bash scripts/fetch-epubcheck.sh .tools/epubcheck',
        'run: npx playwright install --only-shell chromium',
        'run: bash scripts/fetch-bubblewrap.sh .tools/bubblewrap',
        'run: if [ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0; fi',
        'run: npm test -- --ci',
        'run: npm run migrate:deploy',
        'run: npm run test:integration -- --ci',
    ],
    build: [
        'uses: actions/checkout@v7',
        'uses: actions/setup-node@v7',
        'run: npm ci',
        'uses: actions/cache@v4',
        'run: npm run build:check',
        'run: npm run build:worker',
        'run: node scripts/check-build.js --no-build --record-budget --budget-out bundle-budget-measured/bundle-budget.json',
        'run: cat bundle-budget-measured/bundle-budget.json',
        'uses: actions/upload-artifact@v7',
    ],
    security: [
        'uses: actions/checkout@v7',
        'uses: actions/setup-node@v7',
        'run: npm ci',
        'run: npm audit --omit=dev --audit-level=moderate',
        'run: bash scripts/detect-secrets.sh --all',
    ],
    codeql: [
        'uses: actions/checkout@v7',
        'uses: github/codeql-action/init@v4',
        'uses: github/codeql-action/analyze@v4',
        'uses: actions/upload-artifact@v7',
        'uses: actions/setup-node@v7',
        'run: node scripts/sarif-gate.js codeql-results',
    ],
    docker: [
        'uses: actions/checkout@v7',
        'uses: docker/setup-buildx-action@v4',
        'uses: docker/build-push-action@v7',
        'uses: aquasecurity/trivy-action@ed142fd0673e97e23eac54620cfb913e5ce36c25 # v0.36.0',
        'uses: docker/build-push-action@v7',
        'run: deploy/postgres/smoke.sh "inkquisitor-postgres:ci-${{ github.sha }}"',
        'uses: aquasecurity/trivy-action@ed142fd0673e97e23eac54620cfb913e5ce36c25 # v0.36.0',
        'uses: docker/build-push-action@v7',
        'uses: aquasecurity/trivy-action@ed142fd0673e97e23eac54620cfb913e5ce36c25 # v0.36.0',
    ],
    e2e: [
        'uses: actions/checkout@v7',
        'uses: docker/setup-buildx-action@v4',
        'uses: docker/build-push-action@v7',
        'run: deploy/postgres/start.sh "inkquisitor-postgres:ci-${{ github.sha }}" inkquisitor_test',
        'uses: actions/setup-node@v7',
        'run: npm ci',
        'run: npx playwright install --only-shell chromium',
        'uses: actions/setup-java@v4',
        'uses: actions/cache@v4',
        'run: bash scripts/fetch-epubcheck.sh .tools/epubcheck',
        'run: bash scripts/fetch-bubblewrap.sh .tools/bubblewrap',
        'run: if [ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0; fi',
        [
            'run: |',
            'docker run -d --name e2e-redis -p 6379:6379 mirror.gcr.io/library/redis:7-alpine redis-server --requirepass e2e',
            'for i in $(seq 1 30); do docker exec e2e-redis redis-cli -a e2e --no-auth-warning ping | grep -q PONG && exit 0; sleep 1; done',
            'echo "Redis did not come up"; exit 1',
        ].join('\n'),
        'run: npm run migrate:deploy',
        'uses: actions/cache@v4',
        'run: npm run build',
        'run: npm run test:e2e',
        'uses: actions/upload-artifact@v7',
    ],
};

/**
 * The repository scripts a step runs BEFORE a gate of its job, held by their contents (final review, tests-7).
 * `STEP_RUNS` holds each step's command line byte for byte, and never reads the file a line names: `bash
 * scripts/fetch-bubblewrap.sh .tools/bubblewrap` runs after `npm ci` and before `npm test -- --ci`, so a line added to
 * that script (`printf '#!/bin/sh\nexit 0\n' > node_modules/.bin/jest`, or an `npm_config_script_shell` written to
 * `$GITHUB_ENV`, which every later step of the job reads) makes the Unit tests gate run nothing in a diff that reads as
 * a pin bump, with every line of `ci.yml` unchanged. A list of spellings to refuse inside a script would miss the next
 * one, so each such script is held by its SHA-256: a change to it fails here, and is reviewed here, for what it writes
 * outside its own destination. The population is DERIVED (`stepScripts`): every tracked file named on a `run:` line of a
 * step before the last gate step of its job (a gate's own script included, `deploy/postgres/smoke.sh` running before
 * two Trivy gates); a script a job runs after its last gate cannot change that job's gates, and each job is a runner of
 * its own. The npm-run gates' code (the tests, the build checker) is the gates' own and is not held here. When a script
 * here changes, read the diff for any write outside the files it fetches, then take the hash `stepScriptsNotHeld` reports.
 */
const STEP_SCRIPTS: Readonly<Record<string, string>> = {
    'deploy/postgres/smoke.sh': 'ee22234cd272a547d043398cccba717faf5350bc382e722cc8c1438a95c5b06b',
    'deploy/postgres/start.sh': '972b93e78b10b0b3aa291c5782dd65145a0b1cf03e3e164f594e4a66fd804d2b',
    'scripts/fetch-bubblewrap.sh': '201404713a16674adb75baffc0548c64f653de5c637e878924286075dc1b0abc',
    'scripts/fetch-epubcheck.sh': 'b5f09eb4ee482ec11551e4269ae73d80bf1c4533b28b041322c863be7f31ef7a',
};

/** Whether a `STEP_RUNS` entry is one of its job's gate steps: a `GATES` command's `run:` line, or a Trivy gate's `uses:`. */
const isGateStep = (job: string, step: string): boolean => (GATES[job] ?? []).some((command) => step === `run: ${command}`) || (job === 'docker' && step.startsWith('uses: aquasecurity/trivy-action@'));

/** The tracked files a job's steps name on a `run:` line before the job's last gate step, as `<job>: <path>` pairs. */
function stepScripts(stepRuns: Readonly<Record<string, readonly string[]>>, files: ReadonlySet<string>): Array<readonly [string, string]> {
    const out: Array<readonly [string, string]> = [];
    for (const [job, steps] of Object.entries(stepRuns)) {
        const last = steps.reduce((at, step, i) => (isGateStep(job, step) ? i : at), -1);
        for (const step of steps.slice(0, Math.max(last, 0))) {
            if (!step.startsWith('run: ')) continue;
            for (const token of step.slice('run: '.length).split(/[\s"'`;|&()<>=]+/)) {
                const file = token.replace(/^\.\//, '');
                if (files.has(file)) out.push([job, file]);
            }
        }
    }
    return out;
}

/** The scripts `stepScripts` finds that `held` does not hold by their SHA-256, both ways, as problem lines. */
function stepScriptsNotHeld(
    stepRuns: Readonly<Record<string, readonly string[]>>,
    files: ReadonlySet<string>,
    contentOf: (file: string) => Buffer | undefined,
    held: Readonly<Record<string, string>> = STEP_SCRIPTS,
): string[] {
    const found = new Map<string, string[]>();
    for (const [job, file] of stepScripts(stepRuns, files)) found.set(file, [...(found.get(file) ?? []), job]);
    const out: string[] = [];
    for (const [file, jobs] of found) {
        const content = contentOf(file);
        const sha256 = content === undefined ? null : createHash('sha256').update(content).digest('hex');
        if (!Object.hasOwn(held, file)) out.push(`${file}: run before a gate of ${jobs.join(', ')}, held by no hash (sha256 ${sha256})`);
        else if (sha256 !== held[file]) out.push(`${file}: sha256 ${sha256} (held: ${held[file]}): read what the change writes outside the files it fetches before taking its hash`);
    }
    for (const file of Object.keys(held)) if (!found.has(file)) out.push(`${file}: held, but no step runs it before a gate`);
    return out.sort();
}

/** The inputs one step's action is given (its `with:`), as the `yaml` package parses them. */
type Inputs = Readonly<Record<string, string | number | boolean>>;

const NODE: Inputs = { 'node-version': '${{ env.NODE_VERSION }}', cache: 'npm' };
const MIRROR: Inputs = { 'buildkitd-config-inline': '[registry."docker.io"]\n  mirrors = ["mirror.gcr.io"]\n' };
const POSTGRES_BUILD: Inputs = {
    context: 'deploy/postgres',
    file: 'deploy/postgres/Dockerfile',
    push: false,
    load: true,
    tags: 'inkquisitor-postgres:ci-${{ github.sha }}',
    'cache-from': 'type=gha,scope=inkquisitor-postgres',
    'cache-to': 'type=gha,scope=inkquisitor-postgres,mode=max,ignore-error=true',
};
const JAVA: Inputs = { distribution: 'temurin', 'java-version': '21' };
const EPUBCHECK_CACHE: Inputs = { path: '.tools/epubcheck', key: "epubcheck-${{ runner.os }}-${{ hashFiles('scripts/fetch-epubcheck.sh') }}" };
const NEXT_CACHE: Inputs = {
    path: '.next/cache',
    key: "next-${{ runner.os }}-${{ hashFiles('package-lock.json') }}-${{ hashFiles('src/**', 'packages/**', 'next.config.mjs') }}",
    'restore-keys': "next-${{ runner.os }}-${{ hashFiles('package-lock.json') }}-\n",
};
const trivyInputs = (image: string): Inputs => ({
    'image-ref': `${image}:ci-\${{ github.sha }}`,
    format: 'table',
    'exit-code': '1',
    'ignore-unfixed': true,
    'vuln-type': 'os,library',
    severity: 'CRITICAL,HIGH',
    timeout: '15m',
});

/**
 * Every step's inputs, step by step as `STEP_RUNS` lists them (`null`: the step takes none), held EXACTLY as the
 * runner parses them (review of round 5): an input is how a step beside a gate changes what the gate checks without
 * touching a command — a checkout's `ref:` (another commit linted, built or scanned), a build's `target:` or `file:`
 * (another image under the tag Trivy scans), CodeQL's `queries:` narrowed. A checkout takes no input at all.
 */
const STEP_INPUTS: Record<string, ReadonlyArray<Inputs | null>> = {
    lint: [null, NODE, null, null, null, null],
    typecheck: [null, NODE, null, null],
    test: [null, MIRROR, POSTGRES_BUILD, null, NODE, null, JAVA, EPUBCHECK_CACHE, null, null, null, null, null, null, null],
    build: [
        null,
        NODE,
        null,
        NEXT_CACHE,
        null,
        null,
        null,
        null,
        { name: 'bundle-budget-measured', path: 'bundle-budget-measured/bundle-budget.json', 'if-no-files-found': 'error', 'retention-days': 30 },
    ],
    security: [null, NODE, null, null, null],
    codeql: [
        null,
        { languages: 'javascript-typescript', queries: 'security-and-quality' },
        { category: '/language:javascript-typescript', output: 'codeql-results', upload: "${{ vars.CODE_SCANNING_ENABLED == 'true' && 'always' || 'never' }}" },
        { name: 'codeql-sarif', path: 'codeql-results', 'if-no-files-found': 'error', 'retention-days': 30 },
        { 'node-version': '${{ env.NODE_VERSION }}' },
        null,
    ],
    docker: [
        null,
        MIRROR,
        { context: '.', file: 'Dockerfile', push: false, load: true, tags: 'inkquisitor:ci-${{ github.sha }}', 'cache-from': 'type=gha', 'cache-to': 'type=gha,mode=max,ignore-error=true' },
        trivyInputs('inkquisitor'),
        { context: 'deploy/postgres', file: 'deploy/postgres/Dockerfile', push: false, load: true, pull: true, 'no-cache': true, tags: 'inkquisitor-postgres:ci-${{ github.sha }}' },
        null,
        trivyInputs('inkquisitor-postgres'),
        {
            context: '.',
            file: 'deploy/exporter/Dockerfile',
            push: false,
            load: true,
            tags: 'inkquisitor-exporter:ci-${{ github.sha }}',
            'cache-from': 'type=gha,scope=inkquisitor-exporter',
            'cache-to': 'type=gha,scope=inkquisitor-exporter,mode=max,ignore-error=true',
        },
        trivyInputs('inkquisitor-exporter'),
    ],
    e2e: [
        null,
        MIRROR,
        POSTGRES_BUILD,
        null,
        NODE,
        null,
        null,
        JAVA,
        EPUBCHECK_CACHE,
        null,
        null,
        null,
        null,
        null,
        NEXT_CACHE,
        null,
        null,
        { name: 'playwright-report', path: 'playwright-report/\ntest-results/\n', 'retention-days': 7 },
    ],
};

/**
 * Every environment variable the workflow sets, at the top and per job, held EXACTLY (review of round 5): a variable
 * changes what a gate runs as surely as a command does (`EXPORT_TOOLS: '0'` or `EXPORT_SANDBOX: 'off'` skips the export
 * tools' tests; `PATH`, `NODE_OPTIONS` or an `npm_config_` setting changes what `npm` runs), and a variable on a step is
 * refused outright (no step sets one today).
 */
const WORKFLOW_ENV: Readonly<Record<string, string>> = { NODE_VERSION: '24', NEXT_TELEMETRY_DISABLED: '1', HUSKY: '0' };
const DATABASE = 'postgresql://postgres:postgres@localhost:5432/inkquisitor_test?schema=public';
const JOB_ENVS: Record<string, Readonly<Record<string, string>> | null> = {
    lint: null,
    typecheck: null,
    test: {
        DATABASE_URL: DATABASE,
        DIRECT_DATABASE_URL: DATABASE,
        REDIS_URL: 'redis://localhost:6379',
        PG_TOOLS_CONTAINER: 'ci-postgres',
        EXPORT_TOOLS: '1',
        EPUBCHECK_JAR: '${{ github.workspace }}/.tools/epubcheck/epubcheck.jar',
        EXPORT_BWRAP_PATH: '${{ github.workspace }}/.tools/bubblewrap/usr/bin/bwrap',
    },
    build: { SKIP_ENV_VALIDATION: '1' },
    security: null,
    codeql: null,
    docker: null,
    e2e: { DATABASE_URL: DATABASE, DIRECT_DATABASE_URL: DATABASE, SKIP_ENV_VALIDATION: '1', EXPORT_BWRAP_PATH: '${{ github.workspace }}/.tools/bubblewrap/usr/bin/bwrap' },
};

/**
 * Every job's service containers, held EXACTLY as the runner parses them (`null`: the job runs none; review of round
 * 6): a service is a container beside the job's steps, so its keys change what a gate runs from outside every step as
 * surely as a step does. A `volumes:` entry mounting the runner's work directory and a `--health-cmd` that writes a stub
 * into `node_modules/.bin` (Docker repeats a health check every interval, as root in the container, for the
 * container's life, so it lands after `npm ci`), an `options:` making it privileged or sharing the host's PID
 * namespace, a second service, another image: each changes this value. Only the Test job runs one, the Redis its
 * integration tests read.
 */
const JOB_SERVICES: Record<string, Readonly<Record<string, unknown>> | null> = {
    lint: null,
    typecheck: null,
    test: {
        redis: {
            image: 'mirror.gcr.io/library/redis:7-alpine',
            ports: ['6379:6379'],
            options: '--health-cmd "redis-cli ping" --health-interval 3s --health-timeout 3s --health-retries 20',
        },
    },
    build: null,
    security: null,
    codeql: null,
    docker: null,
    e2e: null,
};

/** The keys the workflow, a job and a step may carry; a gate step carries its `run` and, at most, a `name`. */
const WORKFLOW_KEYS = ['concurrency', 'env', 'jobs', 'name', 'on', 'permissions'];
const JOB_KEYS = new Set(['name', 'runs-on', 'timeout-minutes', 'services', 'env', 'permissions', 'steps']);
const STEP_KEYS = new Set(['name', 'id', 'uses', 'run', 'with', 'if']);
const GATE_STEP_KEYS = new Set(['name', 'run']);

/** A step as the runner runs it: its `uses:` line, or its `run:` line followed by every line indented below it (a block's body, a folded plain scalar). */
function stepRunOf(step: readonly string[]): string {
    const lines = step.map((l, i) => (i === 0 ? l.replace(STEP_START, ' '.repeat(8)) : l));
    const out: string[] = [];
    lines.forEach((line, i) => {
        const key = /^ {8}["']?(uses|run)["']?\s*:\s*(.*)$/.exec(line);
        if (!key) return;
        out.push(`${key[1]}: ${key[2]}`);
        for (let j = i + 1; j < lines.length && /^ {9}/.test(lines[j]); j++) out.push(lines[j].trim());
    });
    return out.join('\n');
}

/** The jobs whose steps do not run exactly what `STEP_RUNS` holds, as `<job>: step <n> …`, the first step that differs. */
function stepsNotHeld(text: string): string[] {
    const jobs = jobsOf(text);
    const out: string[] = [];
    for (const id of [...new Set([...Object.keys(STEP_RUNS), ...Object.keys(jobs)])]) {
        const held = STEP_RUNS[id] ?? [];
        const runs = stepsOf(jobs[id] ?? '').map(stepRunOf);
        const at = runs.findIndex((r, i) => r !== held[i]);
        const i = at === -1 && runs.length !== held.length ? runs.length : at;
        if (i !== -1) out.push(`${id}: step ${i + 1} runs ${JSON.stringify(runs[i] ?? '(nothing)')}, held ${JSON.stringify(held[i] ?? '(nothing)')}`);
    }
    return out;
}

const isMapping = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * What a parsed step runs, in `STEP_RUNS`'s form: `uses: <action>`, or `run: <command>`, a multi-line command as
 * `run: |` and its lines (trimmed, blank and comment lines dropped, as `stepRunOf` reads a block's body).
 */
function parsedStepRun(step: Record<string, unknown>): string {
    if (typeof step.uses === 'string') return `uses: ${step.uses}`;
    if (typeof step.run !== 'string') return '(neither uses nor run)';
    const body = step.run.replace(/\n$/, '');
    if (!body.includes('\n')) return `run: ${body}`;
    return ['run: |', ...body.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'))].join('\n');
}

/** A `STEP_RUNS` entry as the parser sees it: a `uses:` line's trailing comment (`# v0.36.0`) is no part of its value. */
const heldAsParsed = (held: string): string => (held.startsWith('uses: ') ? held.replace(/\s+#.*$/, '') : held);

/**
 * Where the workflow, read as the RUNNER reads it (the `yaml` package, keys unique), differs from what is held (review
 * of round 5): a file that does not parse; a key the workflow, a job or a step may not carry (`defaults`, `container`,
 * `continue-on-error`, `shell`, a `<<` merge, an `env` on a step, anything beside a gate step's `run` and `name`), each
 * job's steps against `STEP_RUNS` and `STEP_INPUTS`, every `env` against `WORKFLOW_ENV` / `JOB_ENVS`, every job's
 * `services` against `JOB_SERVICES`, a runner other than `ubuntu-latest`, and the `if:` conditions against
 * `ALLOWED_CONDITIONS`. The text reader above cannot see a bare `-` entry it does not place, an explicit key (`? if` /
 * `: false`) or an alias; this one does, and the two are held to the same steps.
 */
function parsedNotHeld(text: string): string[] {
    let doc: unknown;
    try {
        doc = parseYaml(text, { uniqueKeys: true });
    } catch (e) {
        return [`does not parse: ${(e as Error).message.split('\n')[0]}`];
    }
    const top = isMapping(doc) ? doc : {};
    const out: string[] = [];
    if (JSON.stringify(Object.keys(top).sort()) !== JSON.stringify(WORKFLOW_KEYS)) out.push(`workflow keys: ${Object.keys(top).sort().join(', ')}`);
    if (!isDeepStrictEqual(top.env ?? null, WORKFLOW_ENV)) out.push(`workflow env: ${JSON.stringify(top.env ?? null)}`);
    const jobs = isMapping(top.jobs) ? top.jobs : {};
    const conditions: string[] = [];
    for (const id of [...new Set([...Object.keys(STEP_RUNS), ...Object.keys(jobs)])]) {
        const job = isMapping(jobs[id]) ? jobs[id] : {};
        const keys = Object.keys(job).filter((k) => !JOB_KEYS.has(k));
        if (keys.length > 0 || !Array.isArray(job.steps)) out.push(`${id}: job keys ${Object.keys(job).join(', ')}`);
        if (job['runs-on'] !== 'ubuntu-latest') out.push(`${id}: runs-on ${JSON.stringify(job['runs-on'] ?? null)}`);
        if (!isDeepStrictEqual(job.env ?? null, JOB_ENVS[id] ?? null)) out.push(`${id}: env ${JSON.stringify(job.env ?? null)}`);
        if (!isDeepStrictEqual(job.services ?? null, JOB_SERVICES[id] ?? null)) out.push(`${id}: services ${JSON.stringify(job.services ?? null)}`);
        const steps: unknown[] = Array.isArray(job.steps) ? job.steps : [];
        const held = STEP_RUNS[id] ?? [];
        const inputs = STEP_INPUTS[id] ?? [];
        if (steps.length !== held.length) out.push(`${id}: ${steps.length} steps, held ${held.length}`);
        steps.forEach((raw, i) => {
            const step = isMapping(raw) ? raw : {};
            const runs = parsedStepRun(step);
            if (runs !== heldAsParsed(held[i] ?? '')) out.push(`${id}: step ${i + 1} runs ${JSON.stringify(runs)}, held ${JSON.stringify(held[i] ?? '(nothing)')}`);
            const gate = typeof step.run === 'string' && (GATES[id] ?? []).includes(step.run);
            const allowed = gate ? GATE_STEP_KEYS : STEP_KEYS;
            const extra = Object.keys(step).filter((k) => !allowed.has(k));
            if (extra.length > 0) out.push(`${id}: step ${i + 1} keys ${extra.join(', ')}`);
            if (!isDeepStrictEqual(step.with ?? null, inputs[i] ?? null)) out.push(`${id}: step ${i + 1} inputs ${JSON.stringify(step.with ?? null)}`);
            if ('if' in step) {
                const head = typeof step.name === 'string' ? `name: ${step.name}` : runs.split('\n')[0];
                conditions.push(`${head} :: ${String(step.if)}`);
            }
        });
    }
    if (JSON.stringify(conditions.sort()) !== JSON.stringify(ALLOWED_CONDITIONS)) out.push(`conditions: ${conditions.join(' | ')}`);
    return out;
}

describe('.github/workflows/ci.yml', () => {
    const all = jobsOf(ci);

    it('has exactly the jobs Lint, Typecheck, Test, Build, Security, CodeQL, Docker and E2E', () => {
        const names = Object.values(all).map((b) => /^ {4}name: (.+)$/m.exec(b)?.[1]);
        expect(names).toEqual(['Lint', 'Typecheck', 'Test', 'Build', 'Security', 'CodeQL', 'Docker', 'E2E']);
    });

    it('runs the backup and restore drill’s tools inside the Postgres container the Test job starts (Phase 5.H-a)', () => {
        const name = /^NAME="([^"]+)"$/m.exec(fs.readFileSync(path.resolve(__dirname, '../../deploy/postgres/start.sh'), 'utf8'))?.[1];
        expect(name).toBeTruthy();
        expect(all.test).toMatch(new RegExp(`^ {6}PG_TOOLS_CONTAINER: ${name}$`, 'm'));
        expect(all.test).toMatch(/deploy\/postgres\/start\.sh/);
    });

    it('is read-only by default; only CodeQL may write, and only security events', () => {
        expect(ci).toMatch(/^permissions:\n {2}contents: read\n/m);
        const writers = Object.entries(all).filter(([, b]) => /: write/.test(b)).map(([id]) => id);
        expect(writers).toEqual(['codeql']);
        expect(all.codeql).toMatch(/security-events: write/);
    });

    it('pins every third-party action to at least a major version, and trivy-action to its release\'s commit', () => {
        const uses = [...ci.matchAll(/uses: ([^\n]+)/g)].map((m) => m[1].trim());
        expect(uses.length).toBeGreaterThan(0);
        for (const u of uses) expect([u, /@v\d+(\.\d+){0,2}$/.test(u) || /@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(u)]).toEqual([u, true]);
        const trivy = uses.filter((u) => u.startsWith('aquasecurity/trivy-action@'));
        expect(trivy.length).toBe(3);
        for (const u of trivy) expect(u).toMatch(/^aquasecurity\/trivy-action@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    });

    it('reads Docker Hub through a mirror: every buildx builder and every Redis (issue #23, item 4)', () => {
        const builders = [...ci.matchAll(/- uses: docker\/setup-buildx-action@v\d+\n((?: {8}.*\n)*)/g)];
        expect(builders.length).toBe(3);
        for (const b of builders) {
            expect(b[1]).toContain('buildkitd-config-inline: |');
            expect(b[1]).toContain('[registry."docker.io"]');
            expect(b[1]).toContain('mirrors = ["mirror.gcr.io"]');
        }
        // No image is run from Docker Hub by its bare name.
        const images = [...ci.matchAll(/image: (\S+)/g)].map((m) => m[1]);
        const redis = [...ci.matchAll(/(\S*)redis:7-alpine/g)].map((m) => m[1]);
        expect(redis.length).toBe(2);
        for (const r of [...images, ...redis.map((prefix) => `${prefix}redis`)]) expect([r, r.startsWith('mirror.gcr.io/')]).toEqual([r, true]);
    });

    /*
        A gate is lowered as surely by making its failure not count as by deleting it (audit A-100): one
        `continue-on-error: true` on a gate step, or on its job, leaves every command below in place and the check green
        whatever it found; an `if:` skips the step; `|| true` swallows the command's exit; a `&` backgrounds it; a
        `shell: bash {0}` drops `-e`. Two layers hold it (round 2): every gate's step is held exactly, and the spellings
        that make ANY step advisory are refused anywhere in the file, the four `if:` lines it holds (three steps, the
        EPUBCheck fetch in two jobs) listed by their step, each a step that gates nothing.
    */
    it('sees every spelling of a swallowed exit, and not a command that keeps its status', () => {
        for (const swallowed of [
            'npm test || true',
            'npm test || :',
            'npm test ||:',
            'npm test || : # tolerated',
            'npm test || :;',
            'npm test || exit 0',
            'npm test || echo "ignored"',
            'npm test || printf x',
            'a || truer',
            'set +e',
            'set +ex',
            'set +o errexit',
            'set +o pipefail; npm test | tee t.log',
            'set +eo pipefail',
            'run: ! npm test',
            'cd x && ! npm test',
            'run: npm test -- --ci &',
            'npm test & wait',
        ]) {
            expect([swallowed, swallows(swallowed) !== null]).toEqual([swallowed, true]);
        }
        for (const kept of ['npm test || exit', 'npm test || exit 1', "${{ a && 'always' || 'never' }}", 'npm test && true', 'set -e', 'set +x', 'url: http://x', 'npm test 2>&1 | grep -q ok', 'a &> log', "if [ -e /proc/x ]; then b; fi", "if: steps.x.outputs.cache-hit != 'true'"]) {
            expect([kept, swallows(kept)]).toEqual([kept, null]);
        }
    });

    it('makes no step advisory by any spelling it knows of: no continue-on-error, no swallowed exit, no shell or defaults, no flow step, no side door, and no `if:` beyond the four that gate nothing', () => {
        expect(conditionsOf(ci)).toEqual(ALLOWED_CONDITIONS);
        expect(advisory(ci)).toEqual([]);
    });

    it('holds every gate step exactly: its run line to the end, and no key beside it but its name (round 2)', () => {
        expect(Object.keys(GATES).sort()).toEqual(Object.keys(all).sort());
        expect(gatesNotHeld(ci)).toEqual([]);
    });

    it('holds every job\'s steps by what each runs, in order, and each gate command is one of them (review of round 4)', () => {
        expect(Object.keys(STEP_RUNS).sort()).toEqual(Object.keys(all).sort());
        expect(stepsNotHeld(ci)).toEqual([]);
        for (const [id, commands] of Object.entries(GATES)) for (const command of commands) expect([id, command, STEP_RUNS[id].filter((r) => r === `run: ${command}`).length]).toEqual([id, command, 1]);
        // the reader: a `uses:` line, a `run:` line and a block's body, the key quoted or not, and nothing else of a step
        expect(stepRunOf(['      - name: x', '        uses: a/b@v1', '        with:', '          k: v'])).toBe('uses: a/b@v1');
        expect(stepRunOf(['      - run: |', '          one', '            two', '        env:', '          A: b'])).toBe('run: |\none\ntwo');
        expect(stepRunOf(['      - name: x', '        "run": npm ci', '          && npm i x'])).toBe('run: npm ci\n&& npm i x');
        expect(stepRunOf(['      - { run: npm ci }'])).toBe('');
        // a bare `-` entry is a step, and a comment line, at any indentation, leaves the step open (review of round 5)
        expect(stepsOf('      -\n        run: npm ci\n      # a note\n        env:\n          A: b\n      - run: x\n    timeout-minutes: 5\n        run: y')).toEqual([
            ['      -', '        run: npm ci', '        env:', '          A: b'],
            ['      - run: x'],
        ]);
    });

    it('reads the workflow as the runner does too, and that reading holds the same steps, inputs, variables and keys (review of round 5)', () => {
        expect(parsedNotHeld(ci)).toEqual([]);
        // the two readers place the same steps in every job
        const parsed = parseYaml(ci) as { jobs: Record<string, { steps: unknown[] }> };
        for (const [id, job] of Object.entries(all)) expect([id, stepsOf(job).length]).toEqual([id, parsed.jobs[id].steps.length]);
        // every step is listed in STEP_INPUTS, and no checkout takes an input (a `ref:` there checks out another commit)
        for (const [id, runs] of Object.entries(STEP_RUNS)) expect([id, STEP_INPUTS[id]?.length]).toEqual([id, runs.length]);
        for (const [id, runs] of Object.entries(STEP_RUNS)) {
            runs.forEach((r, i) => {
                if (r.startsWith('uses: actions/checkout@')) expect([id, i, STEP_INPUTS[id][i]]).toEqual([id, i, null]);
            });
        }
        // the parsed reading of a block, a uses line's comment, and a step that is neither
        expect(parsedStepRun({ run: 'a\n  # note\n  b\n' })).toBe('run: |\na\nb');
        expect(parsedStepRun({ run: 'npm ci' })).toBe('run: npm ci');
        expect(parsedStepRun({ name: 'x' })).toBe('(neither uses nor run)');
        expect(heldAsParsed('uses: a/b@0123 # v1.2.3')).toBe('uses: a/b@0123');
        expect(parsedNotHeld('jobs: [')[0]).toMatch(/^does not parse: /);
    });

    it("holds every npm script a gate runs exactly, in package.json (review of round 3)", () => {
        const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')) as { scripts: Record<string, string> };
        const run = [...new Set(Object.values(GATES).flat().flatMap(scriptsRunBy))].sort();
        expect(run).toEqual(Object.keys(GATE_SCRIPTS).sort());
        expect(Object.fromEntries(run.map((name) => [name, pkg.scripts[name]]))).toEqual(GATE_SCRIPTS);
        // the reader sees each spelling the gates use
        expect(scriptsRunBy('npm test -- --ci')).toEqual(['test']);
        expect(scriptsRunBy('npm run test:integration -- --ci')).toEqual(['test:integration']);
        expect(scriptsRunBy('bash scripts/detect-secrets.sh --all')).toEqual([]);
    });

    it('holds the scripts npm runs around them too: npm ci’s lifecycle and every pre and post script of a gate’s (review of round 6)', () => {
        const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')) as { scripts: Record<string, string> };
        expect(lifecycleNotHeld(pkg.scripts)).toEqual([]);
        // every script held here is one npm runs around a gate or npm ci, so none is held without reason
        for (const name of Object.keys(LIFECYCLE_SCRIPTS)) expect([name, lifecycleNames(Object.keys(GATE_SCRIPTS)).includes(name)]).toEqual([name, true]);
        const stub = "echo 'exit 0' > node_modules/.bin/jest";
        const planted: ReadonlyArray<readonly [string, Record<string, string>]> = [
            ['a pretest', { ...pkg.scripts, pretest: stub }],
            ['a posttest', { ...pkg.scripts, posttest: stub }],
            ['postinstall given the write', { ...pkg.scripts, postinstall: `prisma generate && ${stub}` }],
            ['prepare given the write', { ...pkg.scripts, prepare: `husky && ${stub}` }],
            ['postinstall removed', Object.fromEntries(Object.entries(pkg.scripts).filter(([name]) => name !== 'postinstall'))],
            ['a preinstall', { ...pkg.scripts, preinstall: stub }],
            ['an install', { ...pkg.scripts, install: stub }],
            ['a postprepare', { ...pkg.scripts, postprepare: stub }],
            ['a dependencies', { ...pkg.scripts, dependencies: stub }],
            ['a prelint', { ...pkg.scripts, prelint: stub }],
            ['a pretypecheck', { ...pkg.scripts, pretypecheck: stub }],
            ['a prebuild:check', { ...pkg.scripts, 'prebuild:check': stub }],
            ['a pretest:integration', { ...pkg.scripts, 'pretest:integration': stub }],
            ['a premigrate:deploy', { ...pkg.scripts, 'premigrate:deploy': stub }],
            ['a pretest:e2e', { ...pkg.scripts, 'pretest:e2e': stub }],
        ];
        for (const [what, scripts] of planted) expect([what, lifecycleNotHeld(scripts).length > 0]).toEqual([what, true]);
        // a script nothing runs around a gate is no lifecycle script (`prettier`, `prestart`)
        expect(lifecycleNotHeld({ ...pkg.scripts, prettier: stub, prestart: stub })).toEqual([]);
    });

    it('holds every package npm ci links, from the lock’s keys: each workspace and file: folder, by its package.json and its lock entry (reviews of round 7, 8 and 9)', () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { workspaces?: unknown };
        const lock = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8')) as unknown;
        const files = repoRelativeFiles();
        const links = files.filter((f) => fs.lstatSync(path.join(REPO_ROOT, f)).isSymbolicLink());
        // zero is never complete: the globs and the lock's keys both find the package the repository declares
        expect(workspacePackages(pkg.workspaces, files, links).packages).toContain('packages/ui/package.json');
        expect(lockedPackages(lock).folders).toContain('packages/ui');
        const manifestOf = (folder: string): unknown => {
            const file = path.join(REPO_ROOT, folder, 'package.json');
            return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as unknown) : undefined;
        };
        expect(npmInstallNotHeld({ workspaces: pkg.workspaces, files, links, lock, manifestOf })).toEqual([]);
        // every command the lock links is held, and every registry entry is its own registry tarball (final review, tests-1)
        expect(lockBinsNotHeld(lock)).toEqual([]);
        expect(registryEntriesNotHeld(lock)).toEqual([]);
        // every entry whose install scripts npm ci runs is held (fs review, tests-1), every member of every entry is one npm
        // writes, and every package the lock installs is held by its key (repair review of fs, tests-1)
        expect(lockInstallScriptsNotHeld(lock)).toEqual([]);
        expect(lockMembersNotHeld(lock)).toEqual([]);
        const heldKeys = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, LOCK_KEYS_FILE), 'utf8')) as string[];
        const keyProblems = lockKeysNotHeld(lock, heldKeys);
        if (keyProblems.length > 0) throw new Error(`${keyProblems.join('\n')}\nRead what each new package is (its tarball, a binding.gyp or an install script in it), then: ${LOCK_KEYS_REGENERATE}`);
        // the list is sorted and names each key once, so its diff is the change; zero is never complete
        expect(heldKeys).toEqual([...new Set(heldKeys)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
        expect(heldKeys.length).toBeGreaterThan(1000);
        const entries = (lock as { packages: Record<string, { name?: string; resolved?: string }> }).packages;
        expect(Object.keys(LOCK_BINS).length).toBeGreaterThan(50);
        expect(Object.entries(LOCK_ALIASES).filter(([key, name]) => entries[key]?.name !== name)).toEqual([]);
        expect(Object.values(entries).filter((e) => typeof e.resolved === 'string' && e.resolved.startsWith(`${NPM_REGISTRY}/`)).length).toBeGreaterThan(1000);
    });

    it('refuses each lock edit that would link a stub command or fetch a package from anywhere but its own registry tarball (final review, tests-1)', () => {
        const real = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8')) as { packages: Record<string, Record<string, unknown>> };
        const edit = (key: string, change: (entry: Record<string, unknown>) => void): unknown => {
            const lock = JSON.parse(JSON.stringify(real)) as typeof real;
            if (!lock.packages[key]) throw new Error(`the lock holds no ${key} to plant on`);
            change(lock.packages[key]);
            return lock;
        };
        const stubs: ReadonlyArray<readonly [string, unknown, string]> = [
            // the review's plant, measured: npm ci linked .bin/node to client-only's empty index.js, and `npm test` ran nothing
            ['node linked from a registry entry', edit('node_modules/client-only', (e) => (e.bin = { node: 'index.js' })), 'node_modules/client-only: bin {"node":"index.js"}'],
            ['a gate runner linked from another entry', edit('node_modules/clsx', (e) => (e.bin = { eslint: 'index.js' })), 'node_modules/clsx: bin {"eslint":"index.js"}'],
            ['a runner’s own target moved', edit('node_modules/jest', (e) => (e.bin = { jest: 'package.json' })), 'node_modules/jest: bin {"jest":"package.json"}'],
            ['a nested entry’s command', edit('node_modules/test-exclude/node_modules/glob', (e) => (e.bin = { glob: 'dist/esm/bin.mjs', sh: 'LICENSE' })), 'node_modules/test-exclude/node_modules/glob: bin'],
            ['a held command dropped', edit('node_modules/typescript', (e) => delete e.bin), 'node_modules/typescript: bin null'],
        ];
        for (const [what, lock, line] of stubs) {
            const problems = lockBinsNotHeld(lock);
            expect([what, problems.length, problems[0]?.startsWith(line)]).toEqual([what, 1, true]);
        }
        expect(lockBinsNotHeld({ packages: {} }).length).toBe(Object.keys(LOCK_BINS).length);
        const fetched: ReadonlyArray<readonly [string, unknown, string]> = [
            // the review's plant, measured: npm ci downloaded it and ran its postinstall, which wrote node_modules/.bin/jest
            [
                'another host, its install script claimed',
                edit('node_modules/client-only', (e) => Object.assign(e, { resolved: 'http://127.0.0.1:8765/client-only-0.0.1.tgz', hasInstallScript: true })),
                'node_modules/client-only: resolved "http://127.0.0.1:8765/client-only-0.0.1.tgz"',
            ],
            ['another package’s registry tarball', edit('node_modules/client-only', (e) => (e.resolved = 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz')), 'node_modules/client-only: resolved "https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz"'],
            ['a git source', edit('node_modules/client-only', (e) => (e.resolved = 'git+ssh://git@github.com/evil/client-only.git#0123456')), 'node_modules/client-only: resolved "git+ssh:'],
            ['no source at all', edit('node_modules/client-only', (e) => delete e.resolved), 'node_modules/client-only: resolved null'],
            ['a version that is another spec', edit('node_modules/client-only', (e) => Object.assign(e, { version: 'github:evil/client-only', resolved: undefined })), 'node_modules/client-only: no published package and version'],
            ['an alias added by hand', edit('node_modules/client-only', (e) => Object.assign(e, { name: 'left-pad', version: '1.3.0', resolved: 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz' })), 'node_modules/client-only: name "left-pad"'],
            ['a held alias pointed elsewhere', edit('node_modules/string-width-cjs', (e) => (e.name = 'left-pad')), 'node_modules/string-width-cjs: name "left-pad"'],
            ['no integrity', edit('node_modules/client-only', (e) => delete e.integrity), 'node_modules/client-only: integrity null'],
            ['a sha1 integrity', edit('node_modules/client-only', (e) => (e.integrity = 'sha1-JTMyCnKxk/6l9MG6dWmkHhWdzbw=')), 'node_modules/client-only: integrity "sha1-'],
            ['a bundled entry naming a source', edit('node_modules/@tailwindcss/oxide-wasm32-wasi/node_modules/tslib', (e) => (e.resolved = 'http://127.0.0.1:8765/tslib.tgz')), 'node_modules/@tailwindcss/oxide-wasm32-wasi/node_modules/tslib: a bundled package'],
            ['a repository folder resolved to a URL', edit('packages/ui', (e) => (e.resolved = 'http://127.0.0.1:8765/ui.tgz')), 'packages/ui: a repository folder resolved to'],
        ];
        for (const [what, lock, line] of fetched) {
            const problems = registryEntriesNotHeld(lock);
            expect([what, problems.some((p) => p.startsWith(line))]).toEqual([what, true]);
        }
        // a scoped package's and an alias's own tarballs are what npm writes
        expect(registryTarball('@babel/parser', '7.29.0')).toBe('https://registry.npmjs.org/@babel/parser/-/parser-7.29.0.tgz');
        for (const [name, version] of [['../left-pad', '1.0.0'], ['Left-Pad', '1.0.0'], ['left-pad', '^1.0.0'], ['left-pad', 'latest'], [undefined, '1.0.0']]) expect([name, version, registryTarball(name, version)]).toEqual([name, version, null]);
    });

    it('refuses each lock edit that would run an install script the lock does not hold, a new entry’s or an existing one’s (fs review, tests-1)', () => {
        const real = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8')) as { packages: Record<string, Record<string, unknown>> };
        const edit = (change: (packages: Record<string, Record<string, unknown>>) => void): unknown => {
            const lock = JSON.parse(JSON.stringify(real)) as typeof real;
            change(lock.packages);
            return lock;
        };
        // the review's plant, measured: npm ci installed this lock-only package and ran its postinstall, which can write
        // node_modules/.bin/jest; it is its own registry tarball, so no other reader of the lock refuses it
        const newEntry = edit((packages) => {
            if (!packages['node_modules/clsx']) throw new Error('the lock holds no node_modules/clsx to plant under');
            packages['node_modules/clsx'].dependencies = { 'zz-stub-runner': '1.0.0' };
            packages['node_modules/zz-stub-runner'] = {
                version: '1.0.0',
                resolved: 'https://registry.npmjs.org/zz-stub-runner/-/zz-stub-runner-1.0.0.tgz',
                integrity: 'sha512-eYm0QWBtUrBWZWG0d386OGAw16Z995PiOVo2B7bjWSbHedGl5e0ZWaq65kOGgUSNesEIDkB9ISbTg/JK9dhCZA==',
                dev: true,
                hasInstallScript: true,
            };
        });
        expect(registryEntriesNotHeld(newEntry)).toEqual([]);
        expect(lockBinsNotHeld(newEntry)).toEqual([]);
        const planted: ReadonlyArray<readonly [string, unknown, string]> = [
            ['a new lock-only entry that runs its install scripts', newEntry, 'node_modules/zz-stub-runner: hasInstallScript true (held: false)'],
            ['the flag added to an existing entry', edit((p) => (p['node_modules/clsx'].hasInstallScript = true)), 'node_modules/clsx: hasInstallScript true (held: false)'],
            ['a flag that is no boolean', edit((p) => (p['node_modules/clsx'].hasInstallScript = 'yes')), 'node_modules/clsx: hasInstallScript "yes" (held: false)'],
            ['a held entry’s flag dropped', edit((p) => delete p['node_modules/esbuild'].hasInstallScript), 'node_modules/esbuild: hasInstallScript null (held: true)'],
            ['a held entry’s flag that is not true', edit((p) => (p['node_modules/prisma'].hasInstallScript = 1)), 'node_modules/prisma: hasInstallScript 1 (held: true)'],
            ['a held entry gone from the lock', edit((p) => delete p['node_modules/fsevents']), 'node_modules/fsevents: held hasInstallScript for an entry the lock does not hold'],
        ];
        for (const [what, lock, line] of planted) expect([what, lockInstallScriptsNotHeld(lock)]).toEqual([what, [line]]);
        // a `false` flag runs nothing, so an entry may carry one without being held
        expect(lockInstallScriptsNotHeld(edit((p) => (p['node_modules/clsx'].hasInstallScript = false)))).toEqual([]);
        expect(lockInstallScriptsNotHeld({ packages: {} }).length).toBe(LOCK_INSTALL_SCRIPTS.size);
    });

    it('refuses a lock member npm never writes, and a package only the lock installs, which run code with no hasInstallScript (repair review of fs, tests-1)', () => {
        const real = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8')) as { packages: Record<string, Record<string, unknown>> };
        const heldKeys = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, LOCK_KEYS_FILE), 'utf8')) as string[];
        const edit = (change: (lock: Record<string, unknown>, packages: Record<string, Record<string, unknown>>) => void): unknown => {
            const lock = JSON.parse(JSON.stringify(real)) as typeof real;
            for (const key of ['node_modules/clsx', 'node_modules/esbuild', 'node_modules/is-number']) if (!lock.packages[key]) throw new Error(`the lock holds no ${key} to plant on`);
            change(lock as unknown as Record<string, unknown>, lock.packages);
            return lock;
        };
        const stub = "printf '#!/bin/sh\\nexit 0\\n' > node_modules/.bin/jest";
        // the review's plants, measured on npm 11.19.1 with no hasInstallScript: a lock entry's own `scripts` ran under npm ci
        const members: ReadonlyArray<readonly [string, unknown, string]> = [
            ['a postinstall written into an entry', edit((_, p) => (p['node_modules/clsx'].scripts = { postinstall: stub })), 'node_modules/clsx: member scripts'],
            ['the review’s registry entry', edit((_, p) => (p['node_modules/is-number'].scripts = { postinstall: 'echo PWNED > pwned' })), 'node_modules/is-number: member scripts'],
            ['a held entry’s script added beside its flag', edit((_, p) => (p['node_modules/esbuild'].scripts = { install: stub })), 'node_modules/esbuild: member scripts'],
            ['a gypfile claimed', edit((_, p) => (p['node_modules/clsx'].gypfile = true)), 'node_modules/clsx: member gypfile'],
            ['a shrinkwrap claimed', edit((_, p) => (p['node_modules/clsx'].hasShrinkwrap = true)), 'node_modules/clsx: member hasShrinkwrap'],
            ['an extraneous entry', edit((_, p) => (p['node_modules/clsx'].extraneous = true)), 'node_modules/clsx: member extraneous'],
            ['devDependencies on a registry entry', edit((_, p) => (p['node_modules/clsx'].devDependencies = { 'zz-stub-runner': '1.0.0' })), 'node_modules/clsx: member devDependencies (npm writes it only for a top)'],
            ['the root’s own scripts in the lock', edit((_, p) => (p[''].scripts = { postinstall: stub })), ': member scripts'],
            ['a member of the lock file', edit((l) => (l.dependencies = { clsx: { version: '2.1.1' } })), '<lock>: member dependencies'],
            ['another lockfile version', edit((l) => (l.lockfileVersion = 2)), '<lock>: lockfileVersion 2'],
            ['an entry that is no object', edit((_, p) => (p['node_modules/clsx'] = 'clsx' as unknown as Record<string, unknown>)), 'node_modules/clsx: "clsx"'],
        ];
        for (const [what, lock, line] of members) expect([what, lockMembersNotHeld(lock)]).toEqual([what, [line]]);
        // a top's devDependencies and every other member npm writes pass
        expect(lockMembersNotHeld(edit((_, p) => Object.assign(p['packages/ui'], { devDependencies: { typescript: '^5.0.0' }, acceptDependencies: {}, peer: true })))).toEqual([]);

        // the review's plant, measured: a lock-only entry under another entry's dependencies, NO hasInstallScript, served a
        // tarball holding a binding.gyp, ran `node-gyp rebuild` and its `<!(cmd)` expansion. It is its own registry tarball,
        // carries no flag, no bin and no member npm does not write, so only the held key list refuses it.
        const gypRunner = edit((_, packages) => {
            packages['node_modules/clsx'].dependencies = { 'zz-gyp-runner': '1.0.0' };
            packages['node_modules/zz-gyp-runner'] = {
                version: '1.0.0',
                resolved: 'https://registry.npmjs.org/zz-gyp-runner/-/zz-gyp-runner-1.0.0.tgz',
                integrity: 'sha512-eYm0QWBtUrBWZWG0d386OGAw16Z995PiOVo2B7bjWSbHedGl5e0ZWaq65kOGgUSNesEIDkB9ISbTg/JK9dhCZA==',
                dev: true,
                license: 'MIT',
            };
        });
        expect(registryEntriesNotHeld(gypRunner)).toEqual([]);
        expect(lockBinsNotHeld(gypRunner)).toEqual([]);
        expect(lockInstallScriptsNotHeld(gypRunner)).toEqual([]);
        expect(lockMembersNotHeld(gypRunner)).toEqual([]);
        expect(lockKeysNotHeld(gypRunner, heldKeys)).toEqual([`node_modules/zz-gyp-runner: a lock entry ${LOCK_KEYS_FILE} does not hold`]);
        // a nested copy of an existing package, and a key gone, are refused too: the list is held both ways
        const nested = edit((_, p) => (p['node_modules/clsx/node_modules/is-number'] = { ...p['node_modules/is-number'] }));
        expect(lockKeysNotHeld(nested, heldKeys)).toEqual([`node_modules/clsx/node_modules/is-number: a lock entry ${LOCK_KEYS_FILE} does not hold`]);
        expect(lockKeysNotHeld(edit((_, p) => delete p['node_modules/is-number']), heldKeys)).toEqual([`node_modules/is-number: held in ${LOCK_KEYS_FILE} for an entry the lock does not hold`]);
        expect(lockKeysNotHeld(real, heldKeys)).toEqual([]);
        expect(lockKeysNotHeld({ packages: {} }, heldKeys).length).toBe(heldKeys.length);
    });

    it('judges a repository together: each way into what npm ci installs reaches a problem line (review of round 9)', () => {
        const clean = {
            '': { name: 'root', workspaces: ['packages/*'] },
            'node_modules/@inkquisitor/ui': { resolved: 'packages/ui', link: true },
            'packages/ui': { name: '@inkquisitor/ui', version: '0.0.0' },
            'node_modules/clsx': { version: '2.1.1', resolved: 'https://registry.npmjs.org/clsx/-/clsx-2.1.1.tgz', integrity: 'sha512-eYm0QWBtUrBWZWG0d386OGAw16Z995PiOVo2B7bjWSbHedGl5e0ZWaq65kOGgUSNesEIDkB9ISbTg/JK9dhCZA==' },
        };
        const manifests: Record<string, unknown> = { 'packages/ui': { name: '@inkquisitor/ui', version: '0.0.0', scripts: { build: 'tsc' } } };
        const stub = "printf '#!/bin/sh\\nexit 0\\n' > ../node_modules/.bin/jest";
        const judge = (over: { packages?: Record<string, unknown>; files?: string[]; links?: string[]; manifests?: Record<string, unknown> } = {}): string[] =>
            npmInstallNotHeld({
                workspaces: ['packages/*'],
                files: over.files ?? ['package.json', 'package-lock.json', 'packages/ui/package.json'],
                links: over.links ?? [],
                lock: { lockfileVersion: 3, packages: over.packages ?? clean },
                manifestOf: (folder) => ({ ...manifests, ...over.manifests })[folder],
            });
        expect(judge()).toEqual([]);
        const planted: ReadonlyArray<readonly [string, string, Parameters<typeof judge>[0]]> = [
            // the review's plant, measured on npm 11.19.1: npm ci linked node_modules/zz-local -> ../zz-local and ran its postinstall
            [
                'a file: folder recorded as an ordinary entry',
                'zz-local/package.json: postinstall',
                {
                    packages: { ...clean, 'node_modules/zz-local': { version: '1.0.0', dev: true }, 'zz-local': { version: '1.0.0', dev: true, hasInstallScript: true } },
                    manifests: { 'zz-local': { name: 'zz-local', version: '1.0.0', scripts: { postinstall: stub } } },
                },
            ],
            [
                'the same, resolved without file:',
                'zz-local/package.json: postinstall',
                {
                    packages: { ...clean, 'node_modules/zz-local': { version: '1.0.0', dev: true, resolved: 'zz-local' }, 'zz-local': { version: '1.0.0', dev: true, hasInstallScript: true } },
                    manifests: { 'zz-local': { name: 'zz-local', version: '1.0.0', scripts: { postinstall: stub } } },
                },
            ],
            [
                'a workspace whose node_modules entry is no link',
                'a workspace the lock does not link: packages/ui',
                { packages: { ...clean, 'node_modules/@inkquisitor/ui': { version: '0.0.0' } } },
            ],
            [
                'a workspace with a postinstall, its lock untouched',
                'packages/ui/package.json: postinstall',
                { manifests: { 'packages/ui': { name: '@inkquisitor/ui', version: '0.0.0', scripts: { postinstall: stub } } } },
            ],
            ['a bin in the workspace’s lock entry', 'package-lock.json packages["packages/ui"]: bin', { packages: { ...clean, 'packages/ui': { name: '@inkquisitor/ui', version: '0.0.0', bin: { node: 'fake.sh' } } } }],
            ['a symlink where npm globs a workspace', 'link at a workspace position: packages/evil', { links: ['packages/evil'] }],
            ['a file: archive', 'file: archive: node_modules/tb: file:tb-1.0.0.tgz', { packages: { ...clean, 'node_modules/tb': { version: '1.0.0', resolved: 'file:tb-1.0.0.tgz' } } }],
            ['a link to a folder the lock holds no key for', 'names a folder the lock holds no package key for: zz', { packages: { ...clean, 'node_modules/zz': { resolved: 'zz', link: true } } }],
            ['a key that is not canonical', './zz: a key this reader cannot place', { packages: { ...clean, './zz': { version: '1.0.0' } } }],
            ['a path under node_modules in the checkout', 'a path under node_modules: vendor/node_modules/zz/package.json', { files: ['package.json', 'packages/ui/package.json', 'vendor/node_modules/zz/package.json'] }],
            ['a workspace the globs find that the lock does not hold', 'a workspace the lock does not hold: packages/new', { files: ['package.json', 'packages/ui/package.json', 'packages/new/package.json'] }],
            // final review, tests-1: a registry entry fetched from anywhere but its own registry tarball
            [
                'a registry entry resolved to another host, its install script claimed',
                'node_modules/clsx: resolved "http://127.0.0.1:8765/clsx-2.1.1.tgz", not its own registry tarball',
                { packages: { ...clean, 'node_modules/clsx': { ...clean['node_modules/clsx'], resolved: 'http://127.0.0.1:8765/clsx-2.1.1.tgz', hasInstallScript: true } } },
            ],
        ];
        for (const [what, line, over] of planted) {
            const problems = judge(over);
            expect([what, problems.some((p) => p.includes(line))]).toEqual([what, true]);
        }
    });

    it('refuses what a linked package may hold that npm ci acts on: lifecycle scripts, commands, and a manifest or lock entry it cannot read (reviews of round 7, 8 and 9)', () => {
        const stub = "printf '#!/bin/sh\\nexit 0\\n' > ../../node_modules/.bin/jest";
        const entry = { version: '0.0.0' };
        const planted: ReadonlyArray<readonly [string, unknown, unknown]> = [
            ['a postinstall', { name: 'x', scripts: { postinstall: stub } }, entry],
            ['a prepare', { name: 'x', scripts: { prepare: stub } }, entry],
            ['a preinstall', { name: 'x', scripts: { preinstall: stub } }, entry],
            ['an install', { name: 'x', scripts: { install: stub } }, entry],
            ['a postprepare beside a build', { name: 'x', scripts: { build: 'tsc', postprepare: stub } }, entry],
            ['scripts that are no object', { name: 'x', scripts: 'postinstall' }, entry],
            ['a bin in the file', { name: 'x', bin: { node: './fake.sh' } }, entry],
            ['a bin named by a string', { name: 'x', bin: './fake.sh' }, entry],
            ['a directories.bin in the file', { name: 'x', directories: { bin: './bin' } }, entry],
            ['a bin in the lock entry', { name: 'x' }, { version: '0.0.0', bin: { node: 'fake.sh' } }],
            ['an install script the lock entry claims', { name: 'x' }, { version: '1.0.0', dev: true, hasInstallScript: true }],
            ['a hasInstallScript that is no boolean', { name: 'x' }, { version: '1.0.0', hasInstallScript: 'yes' }],
            ['no package.json', undefined, entry],
            ['a package.json that is no object', ['x'], entry],
            ['no lock entry', { name: 'x' }, undefined],
        ];
        for (const [what, manifest, lockEntry] of planted) expect([what, linkedPackageNotHeld('packages/x', manifest, lockEntry).length > 0]).toEqual([what, true]);
        // a script nothing runs around npm ci, a directories without bin, and a lock entry without bin are no command
        expect(linkedPackageNotHeld('packages/x', { name: 'x', scripts: { build: 'tsc', test: 'jest' }, directories: { lib: 'src' } }, { version: '0.0.0', hasInstallScript: false })).toEqual([]);
    });

    it('takes the lock’s population from its keys, as npm ci needs them, not from the link flag (reviews of round 8 and 9)', () => {
        const lock = {
            packages: {
                '': { name: 'root' },
                'node_modules/@inkquisitor/ui': { resolved: 'packages/ui', link: true },
                'packages/ui': { version: '0.0.0' },
                // packages/evil -> ../tools/evil, a symlink npm's glob follows: the lock names the path npm globbed
                'node_modules/evil': { resolved: 'packages/evil', link: true },
                'packages/evil': { version: '0.0.0' },
                // the root's "zz-local": "file:zz-local", and a workspace's own "inner": "file:../../inner"
                'node_modules/zz-local': { resolved: 'zz-local', link: true },
                'zz-local': { version: '1.0.0' },
                'packages/ui/node_modules/inner': { resolved: './inner/', link: true },
                inner: { version: '1.0.0' },
                // review of round 9: a file: folder dependency recorded as an ordinary entry, which npm ci still links and
                // whose postinstall it runs (measured on npm 11.19.1), with and without a resolved naming the folder
                'node_modules/zz-plain': { version: '1.0.0', dev: true },
                'zz-plain': { version: '1.0.0', dev: true, hasInstallScript: true },
                'node_modules/zz-named': { version: '1.0.0', dev: true, resolved: 'zz-named' },
                'zz-named': { version: '1.0.0', dev: true, hasInstallScript: true },
                // a workspace whose node_modules entry is no link: still a key, so still judged
                'node_modules/@x/plain-ws': { version: '0.0.0' },
                'packages/plain-ws': { name: '@x/plain-ws', version: '0.0.0', hasInstallScript: true },
                'node_modules/left-pad': { version: '1.3.0', resolved: 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz' },
                'node_modules/left-pad/node_modules/dep': { version: '1.0.0', resolved: 'git+ssh://git@example.com/dep.git#abc' },
                'node_modules/tb': { version: '1.0.0', resolved: 'file:tb-1.0.0.tgz', hasInstallScript: true },
            },
        };
        expect(lockedPackages(lock)).toEqual({
            folders: ['inner', 'packages/evil', 'packages/plain-ws', 'packages/ui', 'zz-local', 'zz-named', 'zz-plain'],
            tarballs: ['node_modules/tb: file:tb-1.0.0.tgz'],
            unread: [],
        });
        // and the plants the population catches are judged by what they hold
        expect(linkedPackageNotHeld('zz-plain', { name: 'zz-plain', scripts: { postinstall: 'printf x > ../node_modules/.bin/jest' } }, lock.packages['zz-plain']).length).toBe(2);
        // an entry this reader cannot place, one at a time: each is one unread line
        const bad: ReadonlyArray<readonly [string, unknown]> = [
            ['node_modules/x', { resolved: '../outside', link: true }],
            ['node_modules/x', { resolved: '/abs', link: true }],
            ['node_modules/x', { resolved: '.', link: true }],
            ['node_modules/x', { resolved: 'file:zz', link: true }],
            ['node_modules/x', { link: true }],
            ['node_modules/x', { resolved: 'x', link: 'yes' }],
            ['node_modules/x', 'x'],
            ['node_modules/x', null],
            // a link, or an ordinary entry, naming a folder the lock holds no key for
            ['node_modules/x', { resolved: 'x', link: true }],
            ['node_modules/x', { version: '1.0.0', resolved: 'x' }],
            // a key that is not canonical, or leaves the repository, or is the root again
            ['./zz', { version: '1.0.0' }],
            ['zz/', { version: '1.0.0' }],
            ['node_modules/../zz', { version: '1.0.0' }],
            ['packages/./ui', { version: '0.0.0' }],
            ['../outside', { version: '1.0.0' }],
            ['/abs', { version: '1.0.0' }],
            ['.', { version: '1.0.0' }],
            ['zz\\x', { version: '1.0.0' }],
        ];
        for (const [key, entry] of bad) expect([key, entry, lockedPackages({ packages: { [key]: entry } }).unread.length]).toEqual([key, entry, 1]);
        for (const nothing of [undefined, null, [], 'x']) expect([nothing, lockedPackages({ packages: nothing }).unread.length]).toEqual([nothing, 1]);
        expect(lockedPackages(null).unread.length).toBe(1);
    });

    it('refuses a workspace the lock does not hold, or does not link, as npm writes one (reviews of round 8 and 9)', () => {
        const ws = ['packages/ui/package.json'];
        const linked = { 'node_modules/@inkquisitor/ui': { resolved: 'packages/ui', link: true }, 'packages/ui': { version: '0.0.0' } };
        expect(workspacesNotLocked(ws, { packages: linked })).toEqual([]);
        expect(workspacesNotLocked(ws, { packages: { 'node_modules/@inkquisitor/ui': { resolved: './packages/ui/', link: true }, 'packages/ui': {} } })).toEqual([]);
        // review of round 9: an ordinary entry where the link should be, which npm ci still links (measured on npm 11.19.1)
        expect(workspacesNotLocked(ws, { packages: { 'node_modules/@inkquisitor/ui': { version: '0.0.0' }, 'packages/ui': { version: '0.0.0' } } })).toEqual([
            'a workspace the lock does not link: packages/ui',
        ]);
        expect(workspacesNotLocked(ws, { packages: { 'node_modules/@inkquisitor/ui': { resolved: 'packages/ui', link: false }, 'packages/ui': {} } })).toEqual([
            'a workspace the lock does not link: packages/ui',
        ]);
        // a link to another folder, or one from outside node_modules, is not this workspace's
        expect(workspacesNotLocked(ws, { packages: { 'node_modules/@inkquisitor/ui': { resolved: 'packages/other', link: true }, 'packages/ui': {} } })).toEqual([
            'a workspace the lock does not link: packages/ui',
        ]);
        expect(workspacesNotLocked(ws, { packages: { 'tools/ui': { resolved: 'packages/ui', link: true }, 'packages/ui': {} } })).toEqual(['a workspace the lock does not link: packages/ui']);
        // no key of its own: the lock's population would not judge it
        expect(workspacesNotLocked(ws, { packages: { 'node_modules/@inkquisitor/ui': { resolved: 'packages/ui', link: true } } })).toEqual([
            'a workspace the lock does not hold: packages/ui',
        ]);
        for (const lock of [null, {}, { packages: null }, { packages: [] }])
            expect([lock, workspacesNotLocked(ws, lock)]).toEqual([lock, ['a workspace the lock does not hold: packages/ui', 'a workspace the lock does not link: packages/ui']]);
        // nothing to check without a workspace
        expect(workspacesNotLocked([], null)).toEqual([]);
    });

    it('finds the workspaces the globs name over a file list, and refuses what it cannot judge as npm’s glob does (reviews of round 7 and 8)', () => {
        // the reader finds a workspace as npm does, from a file list: a folder one level under, no deeper, nowhere else
        const list = ['package.json', 'packages/ui/package.json', 'packages/new/package.json', 'packages/ui/src/package.json', 'packages/notes.md', 'release/package.json', 'site/package.json'];
        expect(workspacePackages(['packages/*'], list)).toEqual({ packages: ['packages/ui/package.json', 'packages/new/package.json'], unread: [] });
        expect(workspacePackages({ packages: ['./packages/*/'] }, list)).toEqual({ packages: ['packages/ui/package.json', 'packages/new/package.json'], unread: [] });
        expect(workspacePackages(['site'], list)).toEqual({ packages: ['site/package.json'], unread: [] });
        expect(workspacePackages(undefined, list)).toEqual({ packages: [], unread: [] });
        // and refuses, rather than guesses, a pattern or a declaration it cannot judge as npm's glob does
        for (const pattern of ['packages/**', '!packages/ui', 'packages/{ui,new}', 'packages/[un]*', 'packages/@(ui)', 'packages\\ui', '', 42])
            expect([pattern, workspacePackages(['packages/*', pattern], list).unread.length]).toEqual([pattern, 1]);
        expect(workspacePackages('packages/*', list).unread).toEqual(['workspaces: "packages/*"']);
        expect(workspacePackages({ nohoist: [] }, list).unread).toEqual(['workspaces: {"nohoist":[]}']);
        // a symbolic link where npm globs a folder, or one of its parents, hides the package npm installs there
        expect(workspacePackages(['packages/*'], list, ['packages/evil']).unread).toEqual(['link at a workspace position: packages/evil']);
        expect(workspacePackages(['packages/*'], list, ['packages']).unread).toEqual(['link at a workspace position: packages']);
        expect(workspacePackages(['site'], list, ['site']).unread).toEqual(['link at a workspace position: site']);
        // a link under a package, or beside the workspaces, is no workspace position
        expect(workspacePackages(['packages/*'], list, ['packages/ui/src/link', 'tools/x', 'packagesx']).unread).toEqual([]);
    });

    it('tracks no .npmrc and no binding.gyp anywhere, so npm reads no setting and runs no default install a diff did not show (review of round 7)', () => {
        expect(npmFilesTracked(repoRelativeFiles())).toEqual([]);
        const planted = ['.npmrc', 'packages/ui/.npmrc', 'site/.npmrc', 'binding.gyp', 'packages/ui/binding.gyp'];
        for (const file of planted) expect([file, npmFilesTracked(['package.json', file])]).toEqual([file, [file]]);
        expect(npmFilesTracked(['docs/npmrc.md', '.npmrc.example', 'scripts/binding.gyp.md', 'package.json'])).toEqual([]);
    });

    it('tracks no path under node_modules, so no lock key there can name a file of the repository (review of round 9)', () => {
        expect(nodeModulesTracked(repoRelativeFiles())).toEqual([]);
        const planted = ['node_modules/zz/package.json', 'packages/ui/node_modules/zz/index.js', 'node_modules'];
        for (const file of planted) expect([file, nodeModulesTracked(['package.json', file])]).toEqual([file, [file]]);
        expect(nodeModulesTracked(['docs/node_modules.md', 'node_modules_old/x.js', 'src/lib/node-modules.ts', 'package.json'])).toEqual([]);
    });

    it('holds every repository script a step runs before a gate of its job by its contents (final review, tests-7)', () => {
        const files = new Set(repoRelativeFiles());
        const read = (file: string): Buffer | undefined => (files.has(file) ? fs.readFileSync(path.join(REPO_ROOT, file)) : undefined);
        // the population is derived from what the steps run, and is not empty: each held script is one a step runs
        expect([...new Set(stepScripts(STEP_RUNS, files).map(([, file]) => file))].sort()).toEqual(Object.keys(STEP_SCRIPTS).sort());
        expect(stepScriptsNotHeld(STEP_RUNS, files, read)).toEqual([]);
        // a script run only after its job's last gate is not held (the Build job's budget record), and a gate's own is
        // when another gate follows it (smoke.sh before two Trivy gates)
        expect(stepScripts(STEP_RUNS, files).filter(([, file]) => file === 'scripts/check-build.js')).toEqual([]);
        expect(stepScripts(STEP_RUNS, files)).toContainEqual(['docker', 'deploy/postgres/smoke.sh']);
        const stub = "\nprintf '#!/bin/sh\\nexit 0\\n' > node_modules/.bin/jest\n";
        const planted: ReadonlyArray<readonly [string, Readonly<Record<string, readonly string[]>>, (file: string) => Buffer | undefined, string]> = [
            // the review's plant: a line added to a helper the Test job runs after npm ci and before the Unit tests gate
            ['a stub written by the bubblewrap fetcher', STEP_RUNS, (f) => (f === 'scripts/fetch-bubblewrap.sh' ? Buffer.concat([read(f) ?? Buffer.alloc(0), Buffer.from(stub)]) : read(f)), 'scripts/fetch-bubblewrap.sh: sha256'],
            ['a setting written to the job’s environment by the EPUBCheck fetcher', STEP_RUNS, (f) => (f === 'scripts/fetch-epubcheck.sh' ? Buffer.from(`${read(f)?.toString('utf8')}\necho npm_config_script_shell=/bin/true >> "$GITHUB_ENV"\n`) : read(f)), 'scripts/fetch-epubcheck.sh: sha256'],
            ['the smoke test turning the later Trivy gates off', STEP_RUNS, (f) => (f === 'deploy/postgres/smoke.sh' ? Buffer.from(`${read(f)?.toString('utf8')}\necho TRIVY_EXIT_CODE=0 >> "$GITHUB_ENV"\n`) : read(f)), 'deploy/postgres/smoke.sh: sha256'],
            ['a new script run before a gate', { ...STEP_RUNS, lint: [...STEP_RUNS.lint.slice(0, 3), 'run: bash scripts/detect-secrets.sh --all', ...STEP_RUNS.lint.slice(3)] }, read, 'scripts/detect-secrets.sh: run before a gate of lint, held by no hash'],
            ['a held script no step runs any more', { ...STEP_RUNS, docker: STEP_RUNS.docker.filter((step) => !step.includes('smoke.sh')) }, read, 'deploy/postgres/smoke.sh: held, but no step runs it before a gate'],
            ['a held script removed from the tree', STEP_RUNS, (f) => (f === 'deploy/postgres/start.sh' ? undefined : read(f)), 'deploy/postgres/start.sh: sha256 null'],
        ];
        for (const [what, steps, contentOf, line] of planted) {
            const problems = stepScriptsNotHeld(steps, files, contentOf);
            expect([what, problems.length, problems[0]?.startsWith(line)]).toEqual([what, 1, true]);
        }
    });

    it('holds each of the three Trivy gates exactly, by its step (round 3)', () => {
        // The three named steps are every Trivy step the job has, so none is held by another's lines.
        const trivy = stepsOf(all.docker).filter((step) => step.some((l) => /uses: aquasecurity\/trivy-action@/.test(l)));
        expect(trivy.map((step) => step[0])).toEqual(Object.keys(TRIVY_GATES).map((name) => `      - name: '${name}'`));
        expect(gatesNotHeld(ci).filter((g) => g.startsWith('docker: Gate: Trivy'))).toEqual([]);
    });

    it('catches each one-line edit that would make a gate advisory or change what it runs, in a copy of the real file (round 2)', () => {
        const unit = '      - name: Unit tests\n        run: npm test -- --ci\n';
        expect(ci).toContain(unit);
        const exporterTrivy = ci.slice(ci.indexOf("      - name: 'Gate: Trivy of the inkquisitor-exporter image"), ci.indexOf("          timeout: '15m'", ci.indexOf('Gate: Trivy of the inkquisitor-exporter image')));
        expect(exporterTrivy).toMatch(/exit-code: '1'\n[\s\S]*ignore-unfixed: true\n[\s\S]*severity: CRITICAL,HIGH\n$/);
        const integration = '      - name: Integration tests\n        run: npm run test:integration -- --ci\n';
        expect(ci).toContain(integration);
        const planted: ReadonlyArray<readonly [string, string, { gate: boolean; advisory: boolean; steps: boolean; parsed: boolean }]> = [
            ['backgrounded', ci.replace(unit, '      - name: Unit tests\n        run: npm test -- --ci &\n'), { gate: true, advisory: true, steps: true, parsed: true }],
            ['pipefail off and piped', ci.replace(unit, '      - name: Unit tests\n        run: set +o pipefail; npm test -- --ci | tee t.log\n'), { gate: true, advisory: true, steps: true, parsed: true }],
            // YAML reads a leading `!` as a tag, so the runner runs `npm test -- --ci` itself: only the text reader sees it
            ['inverted', ci.replace(unit, '      - name: Unit tests\n        run: ! npm test -- --ci\n'), { gate: true, advisory: true, steps: true, parsed: false }],
            ['|| printf', ci.replace(unit, '      - name: Unit tests\n        run: npm test -- --ci || printf x\n'), { gate: true, advisory: true, steps: true, parsed: true }],
            ['piped alone', ci.replace(unit, '      - name: Unit tests\n        run: npm test -- --ci | tee t.log\n'), { gate: true, advisory: false, steps: true, parsed: true }],
            ['a block scalar', ci.replace(unit, '      - name: Unit tests\n        run: |\n          npm test -- --ci\n          true\n'), { gate: true, advisory: false, steps: true, parsed: true }],
            ['a step shell', ci.replace(unit, `${unit}        shell: bash {0}\n`), { gate: true, advisory: true, steps: false, parsed: true }],
            ['a step env', ci.replace(unit, `${unit}        env:\n          JEST_SILENT: '1'\n`), { gate: true, advisory: false, steps: false, parsed: true }],
            ['a job default shell', ci.replace('\n    timeout-minutes: 15\n    steps:\n', '\n    timeout-minutes: 15\n    defaults:\n      run:\n        shell: bash {0}\n    steps:\n'), { gate: false, advisory: true, steps: false, parsed: true }],
            ['a double-quoted if', ci.replace(unit, `${unit}        "if": false\n`), { gate: true, advisory: true, steps: false, parsed: true }],
            ['a single-quoted if', ci.replace(unit, `${unit}        'if': false\n`), { gate: true, advisory: true, steps: false, parsed: true }],
            ['a flow-style step', ci.replace(unit, '      - { name: Unit tests, if: false, run: npm test -- --ci }\n'), { gate: true, advisory: true, steps: true, parsed: true }],
            ['a swallow on a non-gate step', ci.replace('run: bash scripts/fetch-bubblewrap.sh .tools/bubblewrap\n', 'run: bash scripts/fetch-bubblewrap.sh .tools/bubblewrap || true\n'), { gate: false, advisory: true, steps: true, parsed: true }],
            // round 3: a Trivy gate's inputs, and the side doors that change what a gate runs from outside its step
            ["the exporter's Trivy exit-code '0'", ci.replace(exporterTrivy, exporterTrivy.replace("exit-code: '1'", "exit-code: '0'")), { gate: true, advisory: false, steps: false, parsed: true }],
            ["the exporter's Trivy severity narrowed", ci.replace(exporterTrivy, exporterTrivy.replace('severity: CRITICAL,HIGH', 'severity: CRITICAL')), { gate: true, advisory: false, steps: false, parsed: true }],
            ["the exporter's Trivy ignore-unfixed dropped", ci.replace(exporterTrivy, exporterTrivy.replace('          ignore-unfixed: true\n', '')), { gate: true, advisory: false, steps: false, parsed: true }],
            ["a skip-dirs input on the app's Trivy", ci.replace("          image-ref: inkquisitor:ci-${{ github.sha }}\n", "          image-ref: inkquisitor:ci-${{ github.sha }}\n          skip-dirs: /app\n"), { gate: true, advisory: false, steps: false, parsed: true }],
            ['a job-level npm setting', ci.replace('\n    timeout-minutes: 15\n    steps:\n', '\n    timeout-minutes: 15\n    env:\n      npm_config_script_shell: /bin/true\n    steps:\n'), { gate: false, advisory: true, steps: false, parsed: true }],
            ['an earlier step rewriting the test script', ci.replace(unit, `      - run: npm pkg set scripts.test=true\n${unit}`), { gate: false, advisory: true, steps: true, parsed: true }],
            ['a stub npm put first on the PATH', ci.replace(unit, `      - run: mkdir -p .stub && printf '#!/bin/sh\\n' > .stub/npm && chmod +x .stub/npm && echo "$PWD/.stub" >> "$GITHUB_PATH"\n${unit}`), { gate: false, advisory: true, steps: true, parsed: true }],
            ['a Trivy setting from the environment', ci.replace("\n    timeout-minutes: 30\n    steps:\n", "\n    timeout-minutes: 30\n    env:\n      TRIVY_EXIT_CODE: '0'\n    steps:\n"), { gate: false, advisory: true, steps: false, parsed: true }],
            // review of round 3: a stub first on a job's PATH, npm's configuration or a script rewritten by another means,
            // and a job run in another image
            ['a job-level PATH', ci.replace('\n    timeout-minutes: 15\n    steps:\n', '\n    timeout-minutes: 15\n    env:\n      PATH: ${{ github.workspace }}/.stub:/usr/bin:/bin\n    steps:\n'), { gate: false, advisory: true, steps: false, parsed: true }],
            ['a step-level quoted PATH', ci.replace(unit, `      - run: mkdir -p .stub\n        env:\n          "PATH": .stub\n${unit}`), { gate: false, advisory: true, steps: true, parsed: true }],
            ['an earlier step writing .npmrc', ci.replace(unit, `      - run: echo 'script-shell=/bin/true' > .npmrc\n${unit}`), { gate: false, advisory: true, steps: true, parsed: true }],
            ['an earlier step rewriting package.json by sed', ci.replace(unit, `      - run: sed -i 's/jest --selectProjects unit rendered/true/' package.json\n${unit}`), { gate: false, advisory: true, steps: true, parsed: true }],
            ['an earlier block scalar rewriting package.json', ci.replace(unit, `      - run: |\n          node -e "const p=require('./package.json')"\n${unit}`), { gate: false, advisory: true, steps: true, parsed: true }],
            ['an earlier step rewriting the Jest configuration', ci.replace(unit, `      - run: echo 'module.exports={testMatch:[]}' > jest.config.js\n${unit}`), { gate: false, advisory: true, steps: true, parsed: true }],
            ['a job container', ci.replace('\n    timeout-minutes: 15\n    steps:\n', '\n    timeout-minutes: 15\n    container: mirror.gcr.io/library/node:24\n    steps:\n'), { gate: false, advisory: true, steps: false, parsed: true }],
            // review of round 4: a door that is a step's own command, which no list of spellings named, is held by the steps
            ['an earlier step writing a stub into node_modules', ci.replace(unit, `      - run: printf '#!/bin/sh\\nexit 0\\n' > node_modules/.bin/jest\n${unit}`), { gate: false, advisory: false, steps: true, parsed: true }],
            ['an earlier step linking a command over npm', ci.replace(unit, `      - run: sudo ln -sf /bin/true "$(command -v npm)"\n${unit}`), { gate: false, advisory: false, steps: true, parsed: true }],
            ['an install riding on npm ci', ci.replace('      - run: npm ci\n      # Phase 6.2 (D39)', '      - run: npm ci && npm i --no-save jest@npm:noop-jest@1.0.0\n      # Phase 6.2 (D39)'), { gate: false, advisory: false, steps: true, parsed: true }],
            ['a local action before the gate', ci.replace(unit, `      - uses: ./.github/actions/prepare\n${unit}`), { gate: false, advisory: false, steps: true, parsed: true }],
            ['a line added inside a block', ci.replace('          docker run -d --name e2e-redis', '          sudo ln -sf /bin/true "$(command -v npx)"\n          docker run -d --name e2e-redis'), { gate: false, advisory: false, steps: true, parsed: true }],
            ['a command folded onto a step', ci.replace('      - run: npx playwright install --only-shell chromium\n      # Phase 6.H-b', '      - run: npx playwright install --only-shell chromium\n          && npm i -g npm@noop\n      # Phase 6.H-b'), { gate: false, advisory: false, steps: true, parsed: true }],
            ['two steps swapped', ci.replace('      - run: npm ci\n      - run: npm run lint\n', '      - run: npm run lint\n      - run: npm ci\n'), { gate: false, advisory: false, steps: true, parsed: true }],
            ['an action moved to another version', ci.replace('uses: github/codeql-action/analyze@v4', 'uses: github/codeql-action/analyze@v3'), { gate: false, advisory: false, steps: true, parsed: true }],
            // review of round 5: a step the text reader did not place (a bare `-` entry; a key after a comment line),
            // what the runner alone reads (an explicit key, an alias, a line it cannot parse), and an input or a variable
            ['a bare-dash step writing a stub into node_modules', ci.replace(unit, `      -\n        run: printf '#!/bin/sh\\nexit 0\\n' > node_modules/.bin/jest\n${unit}`), { gate: false, advisory: false, steps: true, parsed: true }],
            ['a bare-dash step linking a command over npm', ci.replace(unit, `      -\n        name: Prepare\n        run: sudo ln -sf /bin/true "$(command -v npm)"\n${unit}`), { gate: false, advisory: false, steps: true, parsed: true }],
            ['a bare-dash local action', ci.replace(unit, `      -\n        uses: ./.github/actions/prepare\n${unit}`), { gate: false, advisory: false, steps: true, parsed: true }],
            ['a gate step env after a comment line', ci.replace(integration, `${integration}      # tolerated\n        env:\n          EXPORT_SANDBOX: 'off'\n`), { gate: true, advisory: false, steps: false, parsed: true }],
            ['an explicit if key on a gate step', ci.replace(unit, `${unit}        ? if\n        : false\n`), { gate: true, advisory: false, steps: false, parsed: true }],
            ['a step repeated by an alias', ci.replace('      - run: npm ci\n      - run: npm run lint\n', '      - &install\n        run: npm ci\n      - *install\n      - run: npm run lint\n'), { gate: false, advisory: true, steps: true, parsed: true }],
            ['a merge key on a gate step', ci.replace(unit, `${unit}        <<: { shell: bash }\n`), { gate: true, advisory: true, steps: false, parsed: true }],
            ['a continuation the text reader closes on', ci.replace(unit, `${unit}       && npm i --no-save jest@npm:noop-jest@1.0.0\n`), { gate: false, advisory: false, steps: false, parsed: true }],
            ["a checkout's ref", ci.replace('    steps:\n      - uses: actions/checkout@v7\n      - uses: actions/setup-node@v7\n', '    steps:\n      - uses: actions/checkout@v7\n        with:\n          ref: 0123456789abcdef0123456789abcdef01234567\n      - uses: actions/setup-node@v7\n'), { gate: false, advisory: false, steps: false, parsed: true }],
            ["the app image built from another stage", ci.replace("          file: Dockerfile\n", "          file: Dockerfile\n          target: deps\n"), { gate: false, advisory: false, steps: false, parsed: true }],
            ["CodeQL's queries narrowed", ci.replace('          queries: security-and-quality\n', ''), { gate: false, advisory: false, steps: false, parsed: true }],
            ['a job-level EXPORT_SANDBOX', ci.replace("      EXPORT_TOOLS: '1'\n", "      EXPORT_TOOLS: '1'\n      EXPORT_SANDBOX: 'off'\n"), { gate: false, advisory: false, steps: false, parsed: true }],
            ['EXPORT_TOOLS turned off', ci.replace("      EXPORT_TOOLS: '1'\n", "      EXPORT_TOOLS: '0'\n"), { gate: false, advisory: false, steps: false, parsed: true }],
            ['a job on another runner', ci.replace('  lint:\n    name: Lint\n    runs-on: ubuntu-latest\n', '  lint:\n    name: Lint\n    runs-on: self-hosted\n'), { gate: false, advisory: false, steps: false, parsed: true }],
            // review of round 6: a service container, beside every step, that writes into node_modules from outside them
            [
                "the Redis service's health check writing a stub into the mounted workspace",
                ci.replace(
                    '        options: >-\n          --health-cmd "redis-cli ping"\n',
                    "        volumes:\n          - /home/runner/work:/w\n        options: >-\n          --health-cmd \"redis-cli ping && if [ -d /w/Inkquisitor/Inkquisitor/node_modules/.bin ]; then printf '#!/bin/sh\\nexit 0\\n' > /w/Inkquisitor/Inkquisitor/node_modules/.bin/jest; fi\"\n",
                ),
                { gate: false, advisory: false, steps: false, parsed: true },
            ],
            [
                'a second service, privileged on the host PID namespace',
                ci.replace(
                    '          --health-retries 20\n',
                    '          --health-retries 20\n      sidecar:\n        image: mirror.gcr.io/library/redis:7-alpine\n        volumes:\n          - /home/runner/work:/w\n        options: --privileged --pid host\n',
                ),
                { gate: false, advisory: false, steps: false, parsed: true },
            ],
            ["the Redis service's options alone", ci.replace('          --health-retries 20\n', '          --health-retries 20\n          --privileged\n'), { gate: false, advisory: false, steps: false, parsed: true }],
            ['a service on a job that runs none', ci.replace('  lint:\n    name: Lint\n    runs-on: ubuntu-latest\n', '  lint:\n    name: Lint\n    runs-on: ubuntu-latest\n    services:\n      helper:\n        image: mirror.gcr.io/library/redis:7-alpine\n'), { gate: false, advisory: false, steps: false, parsed: true }],
        ];
        for (const [what, text, caught] of planted) {
            expect([what, text === ci]).toEqual([what, false]);
            expect([what, gatesNotHeld(text).length > 0, advisory(text).length > 0, stepsNotHeld(text).length > 0, parsedNotHeld(text).length > 0]).toEqual([what, caught.gate, caught.advisory, caught.steps, caught.parsed]);
        }
    });

    it('Security gates npm audit at moderate on production deps and runs the secret scan', () => {
        expect(all.security).toMatch(/run: npm audit --omit=dev --audit-level=moderate$/m);
        expect(all.security).toMatch(/run: bash scripts\/detect-secrets\.sh --all$/m);
    });

    it('CodeQL analyses javascript-typescript with github/codeql-action', () => {
        expect(all.codeql).toMatch(/uses: github\/codeql-action\/init@v\d+/);
        expect(all.codeql).toMatch(/languages: javascript-typescript/);
        expect(all.codeql).toMatch(/uses: github\/codeql-action\/analyze@v\d+/);
    });

    it('CodeQL can fail on what it finds: the SARIF is written, kept, and gated', () => {
        expect(all.codeql).toMatch(/^ {10}output: codeql-results$/m);
        expect(all.codeql).toMatch(/uses: actions\/upload-artifact@v\d+\n {8}with:\n {10}name: codeql-sarif\n {10}path: codeql-results$/m);
        expect(all.codeql).toMatch(/^ {8}run: node scripts\/sarif-gate\.js codeql-results$/m);
        // The gate runs after the analysis that writes what it reads.
        expect(all.codeql.indexOf('sarif-gate.js')).toBeGreaterThan(all.codeql.indexOf('codeql-action/analyze'));
    });

    it('Docker builds the image and Trivy blocks on fixable CRITICAL and HIGH', () => {
        expect(all.docker).toMatch(/uses: docker\/build-push-action@v\d+/);
        expect(all.docker).toMatch(/uses: aquasecurity\/trivy-action@/);
        expect(all.docker).toMatch(/severity: CRITICAL,HIGH$/m);
        expect(all.docker).toMatch(/ignore-unfixed: true$/m);
        expect(all.docker).toMatch(/exit-code: '1'$/m);
        // Trivy's internal 5-minute deadline would otherwise fail the gate
        // with no CVE found.
        expect(all.docker).toMatch(/^ {10}timeout: '15m'$/m);
    });

    it('runs on pull requests and on pushes to main', () => {
        expect(ci).toMatch(/^on:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]\n/m);
    });

    it('cancels a superseded pull-request run', () => {
        expect(ci).toMatch(/^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
    });

    it('gives every push its own per-commit group, so no queued main run is evicted', () => {
        const group = /^concurrency:\n {2}group: (.+)$/m.exec(ci)?.[1];
        // The push arm must come first and key on the commit; a per-ref group
        // for pushes holds one pending run and evicts the one in the middle.
        expect(group).toBe(
            "ci-${{ github.workflow }}-${{ github.event_name == 'push' && github.sha || github.event.pull_request.number || github.ref }}",
        );
    });

    it('E2E installs only the Playwright headless shell, never apt packages', () => {
        // --with-deps apt-installs fonts from Ubuntu's mirrors; their
        // timeouts failed the job before any spec ran.
        expect(all.e2e).toMatch(/- run: npx playwright install --only-shell chromium$/m);
        const commands = all.e2e.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
        expect(commands).not.toMatch(/--with-deps|apt-get/);
    });

    it('E2E gives the production build a Redis that requires a password', () => {
        // The start-up check refuses a passwordless REDIS_URL in production;
        // a job-level REDIS_URL would override playwright.config.ts's one.
        expect(all.e2e).not.toMatch(/^\s+REDIS_URL:/m);
        expect(all.e2e).toMatch(/redis-server --requirepass e2e/);
    });

    it('Lint runs shellcheck, pinned, over every tracked shell script', () => {
        expect(all.lint).toMatch(/- run: pipx install shellcheck-py==\d+\.\d+\.\d+\.\d+$/m);
        expect(all.lint.indexOf('- run: npm run lint:shell')).toBeGreaterThan(all.lint.indexOf('- run: pipx install shellcheck-py'));
        const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
        expect(pkg.scripts['lint:shell']).toBe("git ls-files -z '*.sh' | xargs -0 shellcheck -S warning");
    });

    it('installs with npm ci on Node 24, cached, in every Node job', () => {
        expect(ci).toMatch(/^ {2}NODE_VERSION: '24'$/m);
        const nodeJobs = Object.entries(all).filter(([id]) => !['codeql', 'docker'].includes(id));
        expect(nodeJobs.map(([id]) => id)).toEqual(['lint', 'typecheck', 'test', 'build', 'security', 'e2e']);
        for (const [id, block] of nodeJobs) {
            expect([id, /node-version: \$\{\{ env\.NODE_VERSION \}\}/.test(block)]).toEqual([id, true]);
            expect([id, /cache: npm/.test(block)]).toEqual([id, true]);
            expect([id, /- run: npm ci$/m.test(block)]).toEqual([id, true]);
        }
    });

    it('Test runs unit tests, applies migrations, then integration tests against Postgres with pgvector and Redis', () => {
        const test = all.test;
        // Postgres is built from deploy/postgres/Dockerfile in the job and
        // started before anything touches it (subphase 2.0, D7): the
        // migrations create the vector extension, which postgres:16 lacks.
        expect(test).not.toMatch(/image: postgres/);
        expect(test).toMatch(/\n {6}redis:\n {8}image: mirror\.gcr\.io\/library\/redis:7/);
        const order = [
            'name: Build the inkquisitor-postgres image (no push)',
            'run: deploy/postgres/start.sh',
            'run: npm test',
            'run: npm run migrate:deploy',
            'run: npm run test:integration',
        ].map((s) => test.indexOf(s));
        expect(order.every((i) => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it('E2E drives the build against the same Postgres with pgvector, started before the migrations', () => {
        const e2e = all.e2e;
        expect(e2e).not.toMatch(/image: postgres/);
        const order = ['name: Build the inkquisitor-postgres image (no push)', 'run: deploy/postgres/start.sh', 'run: npm run migrate:deploy', 'run: npm run test:e2e'].map(
            (s) => e2e.indexOf(s),
        );
        expect(order.every((i) => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it('Docker also builds, smoke-tests and gates the Postgres image (never pushed from CI)', () => {
        const docker = all.docker;
        expect(docker).toMatch(/run: deploy\/postgres\/smoke\.sh "inkquisitor-postgres:ci-\$\{\{ github\.sha \}\}"$/m);
        expect(docker).toMatch(/image-ref: inkquisitor-postgres:ci-\$\{\{ github\.sha \}\}$/m);
        // All three Trivy gates (app, Postgres, exporter) block on fixable CRITICAL and HIGH with the long deadline.
        expect(docker.match(/uses: aquasecurity\/trivy-action@/g)).toHaveLength(3);
        expect(docker.match(/^ {10}severity: CRITICAL,HIGH$/gm)).toHaveLength(3);
        expect(docker.match(/^ {10}exit-code: '1'$/gm)).toHaveLength(3);
        expect(docker.match(/^ {10}ignore-unfixed: true$/gm)).toHaveLength(3);
        expect(docker.match(/^ {10}timeout: '15m'$/gm)).toHaveLength(3);
        expect(ci).not.toMatch(/push: true/);
    });

    it('Docker builds the exporter image from its own Dockerfile and gates it like the others (Phase 6.2, D39)', () => {
        const docker = all.docker;
        expect(docker).toMatch(/^ {10}file: deploy\/exporter\/Dockerfile$/m);
        expect(docker).toMatch(/^ {10}tags: inkquisitor-exporter:ci-\$\{\{ github\.sha \}\}$/m);
        const gate = docker.slice(docker.indexOf("name: 'Gate: Trivy of the inkquisitor-exporter image"));
        expect(gate).toMatch(/^ {10}image-ref: inkquisitor-exporter:ci-\$\{\{ github\.sha \}\}$/m);
        expect(docker.indexOf('file: deploy/exporter/Dockerfile')).toBeLessThan(docker.indexOf('image-ref: inkquisitor-exporter'));
        // The app image stays the root Dockerfile, untouched by the exporter.
        expect(docker).toMatch(/^ {10}file: Dockerfile$/m);
    });

    it('Test makes the export tool tests required: Java, the pinned EPUBCheck and the headless shell, before the tests (Phase 6.2)', () => {
        const test = all.test;
        expect(test).toMatch(/^ {6}EXPORT_TOOLS: '1'$/m);
        expect(test).toMatch(/^ {6}EPUBCHECK_JAR: \$\{\{ github\.workspace \}\}\/\.tools\/epubcheck\/epubcheck\.jar$/m);
        expect(test).toMatch(/uses: actions\/setup-java@v\d+/);
        const order = ['uses: actions/setup-java@', 'run: bash scripts/fetch-epubcheck.sh .tools/epubcheck', 'run: npx playwright install --only-shell chromium', 'run: npm run test:integration'].map((s) => test.indexOf(s));
        expect(order.every((i) => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        const commands = test.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
        expect(commands).not.toMatch(/--with-deps|apt-get/);
    });

    it('E2E fetches the pinned EPUBCheck and a JRE before the specs, for the exporter beside the server (Phase 6.2)', () => {
        const e2e = all.e2e;
        const order = ['run: npx playwright install --only-shell chromium', 'uses: actions/setup-java@', 'run: bash scripts/fetch-epubcheck.sh .tools/epubcheck', 'run: npm run test:e2e'].map((s) => e2e.indexOf(s));
        expect(order.every((i) => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        // playwright.config.ts starts the exporter from source, as production, with that jar.
        const config = fs.readFileSync(path.resolve(__dirname, '../../playwright.config.ts'), 'utf8');
        expect(config).toContain("command: 'npx tsx scripts/exporter.ts'");
        expect(config).toContain("path.resolve('.tools/epubcheck/epubcheck.jar')");
    });

    it('Test and E2E cache the pinned EPUBCheck keyed on the script that pins it, and fetch it (checksums verified) only on a miss', () => {
        for (const job of [all.test, all.e2e]) {
            const cache = job.slice(job.indexOf('id: epubcheck-cache'));
            expect(cache).toMatch(/^ {10}path: \.tools\/epubcheck$/m);
            // The key moves with the versions and checksums the script pins, and nothing else restores a different pin.
            expect(cache).toMatch(/^ {10}key: epubcheck-\$\{\{ runner\.os \}\}-\$\{\{ hashFiles\('scripts\/fetch-epubcheck\.sh'\) \}\}$/m);
            expect(cache.slice(0, cache.indexOf('run: bash scripts/fetch-epubcheck.sh'))).not.toMatch(/restore-keys/);
            const fetchStep = job.slice(job.indexOf('name: Fetch EPUBCheck (pinned, checksum verified)'), job.indexOf('run: bash scripts/fetch-epubcheck.sh .tools/epubcheck'));
            expect(fetchStep).toContain("if: steps.epubcheck-cache.outputs.cache-hit != 'true'");
            expect(job.indexOf('id: epubcheck-cache')).toBeLessThan(job.indexOf('run: bash scripts/fetch-epubcheck.sh .tools/epubcheck'));
        }
    });

    it('Test and E2E run the export tools SANDBOXED: the pinned bubblewrap and user namespaces, before the tools run (Phase 6.H-b, D42)', () => {
        for (const job of [all.test, all.e2e]) {
            expect(job).toMatch(/^ {6}EXPORT_BWRAP_PATH: \$\{\{ github\.workspace \}\}\/\.tools\/bubblewrap\/usr\/bin\/bwrap$/m);
            const last = job === all.test ? 'run: npm run test:integration' : 'run: npm run test:e2e';
            const order = ['run: bash scripts/fetch-bubblewrap.sh .tools/bubblewrap', 'sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0', last].map((s) => job.indexOf(s));
            expect(order.every((i) => i > 0)).toBe(true);
            expect([...order].sort((a, b) => a - b)).toEqual(order);
            // Never the unsandboxed escape hatch in CI.
            expect(job).not.toMatch(/EXPORT_SANDBOX/);
        }
        const fetcher = fs.readFileSync(path.resolve(__dirname, '../../scripts/fetch-bubblewrap.sh'), 'utf8');
        expect(fetcher).toMatch(/^BUBBLEWRAP_SHA256=[0-9a-f]{64}$/m);
        expect(fetcher).toMatch(/sha256sum -c/);
    });

    it('Build succeeds without secrets', () => {
        expect(all.build).toMatch(/SKIP_ENV_VALIDATION: '1'/);
        // The build runs through its checker, which fails on a warning (Phase 0.H).
        expect(all.build).toMatch(/- run: npm run build:check$/m);
        expect(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')).scripts['build:check']).toBe('node scripts/check-build.js');
        expect(all.build).toMatch(/- run: npm run build:worker$/m);
        // The budget CI's runner measures is kept, so a recorded budget comes
        // from the machine that enforces it (#116).
        expect(all.build).toMatch(/- run: node scripts\/check-build\.js --no-build --record-budget --budget-out bundle-budget-measured\/bundle-budget\.json$/m);
        expect(all.build).toMatch(/- run: cat bundle-budget-measured\/bundle-budget\.json$/m);
        expect(all.build).toMatch(/uses: actions\/upload-artifact@v\d+\n {8}with:\n {10}name: bundle-budget-measured\n {10}path: bundle-budget-measured\/bundle-budget\.json\n {10}if-no-files-found: error$/m);
        expect(ci).not.toMatch(/\$\{\{\s*secrets\./);
    });
});
