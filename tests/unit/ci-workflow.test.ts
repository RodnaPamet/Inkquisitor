/**
 * The CI workflow keeps its shape: the required checks by exact name (Phase
 * 0.1's four, Phase 0.4's Security, CodeQL and Docker, and E2E), the triggers,
 * superseded-run cancellation, Node 24, the security gates at their
 * strictness, and no secret anywhere. A required check is matched by NAME in branch protection,
 * so a renamed job silently stops being required — this test is where that
 * rename fails instead.
 *
 * Read as text: the file is small and fixed in shape, and a YAML dependency
 * for one test is not worth carrying.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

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

/** Every `if:` condition, the key quoted or not, by the step it belongs to: the nearest `- ` above it, by its name, uses or run. */
function conditionsOf(text: string): string[] {
    const lines = text.split('\n');
    return lines
        .flatMap((line, i) => {
            const m = /^\s*(?:- )?["']?if["']?\s*:\s*(.+)$/.exec(line);
            if (!m) return [];
            let j = i;
            while (j >= 0 && !/^\s*- /.test(lines[j])) j--;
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
 * `SIDE_DOORS`. A gate's own step is held exactly (`gatesNotHeld`); what it runs can still be changed from outside it,
 * and each such door found is added to `SIDE_DOORS`.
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
 * same end.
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

/** A job's steps: each its `- ` line and every line below it indented further (a block scalar's included), comments dropped. */
function stepsOf(job: string): string[][] {
    const out: string[][] = [];
    let open = false;
    for (const line of job.split('\n')) {
        if (/^ {6}- /.test(line)) {
            out.push([line]);
            open = true;
        } else if (open && (/^ {8}/.test(line) || line.trim() === '')) {
            if (line.trim() && !/^\s*#/.test(line)) out[out.length - 1].push(line);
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
                .map((l, i) => (i === 0 ? l.replace(/^ {6}- /, ' '.repeat(8)) : l))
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

    it('holds each of the three Trivy gates exactly, by its step (round 3)', () => {
        // The three named steps are every Trivy step the job has, so none is held by another's lines.
        const trivy = stepsOf(all.docker).filter((step) => step.some((l) => /uses: aquasecurity\/trivy-action@/.test(l)));
        expect(trivy.map((step) => step[0])).toEqual(Object.keys(TRIVY_GATES).map((name) => `      - name: '${name}'`));
        expect(gatesNotHeld(ci).filter((g) => g.startsWith('docker: Gate: Trivy'))).toEqual([]);
    });

    it('catches each one-line edit that would make a gate advisory, in a copy of the real file (round 2)', () => {
        const unit = '      - name: Unit tests\n        run: npm test -- --ci\n';
        expect(ci).toContain(unit);
        const exporterTrivy = ci.slice(ci.indexOf("      - name: 'Gate: Trivy of the inkquisitor-exporter image"), ci.indexOf("          timeout: '15m'", ci.indexOf('Gate: Trivy of the inkquisitor-exporter image')));
        expect(exporterTrivy).toMatch(/exit-code: '1'\n[\s\S]*ignore-unfixed: true\n[\s\S]*severity: CRITICAL,HIGH\n$/);
        const planted: ReadonlyArray<readonly [string, string, { gate: boolean; advisory: boolean }]> = [
            ['backgrounded', ci.replace(unit, '      - name: Unit tests\n        run: npm test -- --ci &\n'), { gate: true, advisory: true }],
            ['pipefail off and piped', ci.replace(unit, '      - name: Unit tests\n        run: set +o pipefail; npm test -- --ci | tee t.log\n'), { gate: true, advisory: true }],
            ['inverted', ci.replace(unit, '      - name: Unit tests\n        run: ! npm test -- --ci\n'), { gate: true, advisory: true }],
            ['|| printf', ci.replace(unit, '      - name: Unit tests\n        run: npm test -- --ci || printf x\n'), { gate: true, advisory: true }],
            ['piped alone', ci.replace(unit, '      - name: Unit tests\n        run: npm test -- --ci | tee t.log\n'), { gate: true, advisory: false }],
            ['a block scalar', ci.replace(unit, '      - name: Unit tests\n        run: |\n          npm test -- --ci\n          true\n'), { gate: true, advisory: false }],
            ['a step shell', ci.replace(unit, `${unit}        shell: bash {0}\n`), { gate: true, advisory: true }],
            ['a step env', ci.replace(unit, `${unit}        env:\n          JEST_SILENT: '1'\n`), { gate: true, advisory: false }],
            ['a job default shell', ci.replace('\n    timeout-minutes: 15\n    steps:\n', '\n    timeout-minutes: 15\n    defaults:\n      run:\n        shell: bash {0}\n    steps:\n'), { gate: false, advisory: true }],
            ['a double-quoted if', ci.replace(unit, `${unit}        "if": false\n`), { gate: true, advisory: true }],
            ['a single-quoted if', ci.replace(unit, `${unit}        'if': false\n`), { gate: true, advisory: true }],
            ['a flow-style step', ci.replace(unit, '      - { name: Unit tests, if: false, run: npm test -- --ci }\n'), { gate: true, advisory: true }],
            ['a swallow on a non-gate step', ci.replace('run: bash scripts/fetch-bubblewrap.sh .tools/bubblewrap\n', 'run: bash scripts/fetch-bubblewrap.sh .tools/bubblewrap || true\n'), { gate: false, advisory: true }],
            // round 3: a Trivy gate's inputs, and the side doors that change what a gate runs from outside its step
            ["the exporter's Trivy exit-code '0'", ci.replace(exporterTrivy, exporterTrivy.replace("exit-code: '1'", "exit-code: '0'")), { gate: true, advisory: false }],
            ["the exporter's Trivy severity narrowed", ci.replace(exporterTrivy, exporterTrivy.replace('severity: CRITICAL,HIGH', 'severity: CRITICAL')), { gate: true, advisory: false }],
            ["the exporter's Trivy ignore-unfixed dropped", ci.replace(exporterTrivy, exporterTrivy.replace('          ignore-unfixed: true\n', '')), { gate: true, advisory: false }],
            ["a skip-dirs input on the app's Trivy", ci.replace("          image-ref: inkquisitor:ci-${{ github.sha }}\n", "          image-ref: inkquisitor:ci-${{ github.sha }}\n          skip-dirs: /app\n"), { gate: true, advisory: false }],
            ['a job-level npm setting', ci.replace('\n    timeout-minutes: 15\n    steps:\n', '\n    timeout-minutes: 15\n    env:\n      npm_config_script_shell: /bin/true\n    steps:\n'), { gate: false, advisory: true }],
            ['an earlier step rewriting the test script', ci.replace(unit, `      - run: npm pkg set scripts.test=true\n${unit}`), { gate: false, advisory: true }],
            ['a stub npm put first on the PATH', ci.replace(unit, `      - run: mkdir -p .stub && printf '#!/bin/sh\\n' > .stub/npm && chmod +x .stub/npm && echo "$PWD/.stub" >> "$GITHUB_PATH"\n${unit}`), { gate: false, advisory: true }],
            ['a Trivy setting from the environment', ci.replace("\n    timeout-minutes: 30\n    steps:\n", "\n    timeout-minutes: 30\n    env:\n      TRIVY_EXIT_CODE: '0'\n    steps:\n"), { gate: false, advisory: true }],
            // review of round 3: a stub first on a job's PATH, npm's configuration or a script rewritten by another means,
            // and a job run in another image
            ['a job-level PATH', ci.replace('\n    timeout-minutes: 15\n    steps:\n', '\n    timeout-minutes: 15\n    env:\n      PATH: ${{ github.workspace }}/.stub:/usr/bin:/bin\n    steps:\n'), { gate: false, advisory: true }],
            ['a step-level quoted PATH', ci.replace(unit, `      - run: mkdir -p .stub\n        env:\n          "PATH": .stub\n${unit}`), { gate: false, advisory: true }],
            ['an earlier step writing .npmrc', ci.replace(unit, `      - run: echo 'script-shell=/bin/true' > .npmrc\n${unit}`), { gate: false, advisory: true }],
            ['an earlier step rewriting package.json by sed', ci.replace(unit, `      - run: sed -i 's/jest --selectProjects unit rendered/true/' package.json\n${unit}`), { gate: false, advisory: true }],
            ['an earlier block scalar rewriting package.json', ci.replace(unit, `      - run: |\n          node -e "const p=require('./package.json')"\n${unit}`), { gate: false, advisory: true }],
            ['an earlier step rewriting the Jest configuration', ci.replace(unit, `      - run: echo 'module.exports={testMatch:[]}' > jest.config.js\n${unit}`), { gate: false, advisory: true }],
            ['a job container', ci.replace('\n    timeout-minutes: 15\n    steps:\n', '\n    timeout-minutes: 15\n    container: mirror.gcr.io/library/node:24\n    steps:\n'), { gate: false, advisory: true }],
        ];
        for (const [what, text, caught] of planted) {
            expect([what, text === ci]).toEqual([what, false]);
            expect([what, gatesNotHeld(text).length > 0, advisory(text).length > 0]).toEqual([what, caught.gate, caught.advisory]);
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
