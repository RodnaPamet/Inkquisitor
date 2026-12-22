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

/**
 * A shell command whose failure is made not to count (audit A-100): `|| true`, `|| :` (the no-op, however it ends),
 * `|| exit 0`, `|| echo …`, or errexit turned off. `|| exit` alone keeps the failing status and is no swallow; a
 * longer word (`|| truer`, `|| echoed`) is no match.
 */
const SWALLOWED_EXIT = /\|\|\s*(?:true(?![\w-])|:(?![\w:-])|exit\s+0(?![\w-])|echo(?![\w-]))|\bset\s+\+(?:[a-z]*e[a-z]*\b|o\s+errexit\b)/;

/** Top-level job blocks: `  <id>:` at two spaces under `jobs:`. */
function jobs(): Record<string, string> {
    const body = ci.slice(ci.indexOf('\njobs:\n') + '\njobs:\n'.length);
    const out: Record<string, string> = {};
    const parts = body.split(/^ {2}(?=[a-z][\w-]*:\s*$)/m).filter((p) => p.trim());
    for (const part of parts) {
        const id = /^([a-z][\w-]*):/.exec(part)?.[1];
        if (id) out[id] = part;
    }
    return out;
}

describe('.github/workflows/ci.yml', () => {
    const all = jobs();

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
        whatever it found; an `if:` skips the step; `|| true` swallows the command's exit. None is allowed anywhere in
        the file: the four `if:` lines it holds (three steps, the EPUBCheck fetch in two jobs) are listed by their step,
        each a step that gates nothing.
    */
    it('sees every spelling of a swallowed exit, and not a command that keeps its status', () => {
        for (const swallowed of ['npm test || true', 'npm test || :', 'npm test ||:', 'npm test || : # tolerated', 'npm test || :;', 'npm test || exit 0', 'npm test || echo "ignored"', 'set +e', 'set +ex', 'set +o errexit']) {
            expect([swallowed, SWALLOWED_EXIT.test(swallowed)]).toEqual([swallowed, true]);
        }
        for (const kept of ['npm test || exit', 'npm test || exit 1', 'a || truer', "${{ a && 'always' || 'never' }}", 'npm test && true', 'set -e', 'set +x', 'url: http://x']) {
            expect([kept, SWALLOWED_EXIT.test(kept)]).toEqual([kept, false]);
        }
    });

    it('no gate can be made advisory: no continue-on-error, no swallowed exit, and no `if:` beyond the four that gate nothing', () => {
        expect(ci.match(/continue-on-error/g)).toBeNull();
        expect(SWALLOWED_EXIT.exec(ci)?.[0] ?? null).toBeNull();
        const lines = ci.split('\n');
        const conditions = lines.flatMap((line, i) => {
            const m = /^(\s*)(?:- )?if:\s*(.+)$/.exec(line);
            if (!m) return [];
            // the step it belongs to: the nearest `- ` above it, by its name, uses or run
            let j = i;
            while (j >= 0 && !/^\s*- /.test(lines[j])) j--;
            const head = j >= 0 ? lines.slice(j, i + 1).find((l) => /^\s*(?:- )?(?:name|uses|run):/.test(l))?.trim().replace(/^- /, '') : undefined;
            return [`${head ?? '(not a step)'} :: ${m[2].trim()}`];
        });
        expect(conditions.sort()).toEqual(
            [
                "name: Fetch EPUBCheck (pinned, checksum verified) :: steps.epubcheck-cache.outputs.cache-hit != 'true'",
                "name: Fetch EPUBCheck (pinned, checksum verified) :: steps.epubcheck-cache.outputs.cache-hit != 'true'",
                'name: Keep the SARIF :: always()',
                'name: Keep the report on failure :: failure()',
            ].sort(),
        );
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
