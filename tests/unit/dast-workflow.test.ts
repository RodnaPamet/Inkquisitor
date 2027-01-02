/**
 * The nightly DAST workflow keeps its shape (Phase 7.H-b, 7.H item 2; owner decision 2026-12-11: DAST runs IN CI
 * with the app booted, production is never touched). It runs nightly and on dispatch, scans only a server on the
 * runner's loopback, turns the test sign-in and the stubbed model on only beside loopback URLs, pins every third-party
 * action by commit and the ZAP image by digest, holds no secret, and keeps both gates (unlisted alerts and any High)
 * blocking. ci.yml is untouched by it, so no check name moves.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'yaml';
import { OPERATOR } from '@/lib/legal/operator';

const REPO = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const text = read('.github/workflows/dast.yml');

interface Step {
    name?: string;
    uses?: string;
    run?: string;
    if?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
    'continue-on-error'?: unknown;
}
interface Job {
    name: string;
    permissions?: unknown;
    env?: Record<string, string>;
    steps: Step[];
    'continue-on-error'?: unknown;
}
interface Workflow {
    name: string;
    on: Record<string, unknown>;
    permissions: Record<string, string>;
    env: Record<string, string>;
    jobs: Record<string, Job>;
}

const wf = parse(text) as Workflow;
const job = Object.values(wf.jobs)[0];
const steps = job.steps;
const stepNamed = (re: RegExp) => steps.find((s) => re.test(s.name ?? ''))!;
const scan = steps.find((s) => s.uses?.startsWith('zaproxy/action-baseline@'))!;

describe('.github/workflows/dast.yml', () => {
    it('runs nightly and on dispatch, and on nothing else: no push or pull request, so it is no check', () => {
        expect(wf.name).toBe('DAST');
        expect(Object.keys(wf.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
        const crons = (wf.on.schedule as Array<{ cron: string }>).map((s) => s.cron);
        expect(crons).toHaveLength(1);
        // minute hour * * *: once every day
        expect(crons[0]).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
        expect(Object.keys(wf.jobs)).toHaveLength(1);
    });

    it('changes no check of ci.yml: its job names are not taken', () => {
        const ci = parse(read('.github/workflows/ci.yml')) as Workflow;
        const ciNames = Object.values(ci.jobs).map((j) => j.name);
        expect(ciNames).not.toContain(job.name);
        expect(read('.github/workflows/ci.yml')).not.toMatch(/dast/i);
    });

    it('reads the repository and nothing more, and holds no secret', () => {
        expect(wf.permissions).toEqual({ contents: 'read' });
        expect(job.permissions).toBeUndefined();
        expect(text).not.toMatch(/\bsecrets\./);
        expect(text).not.toMatch(/\bvars\./);
        expect(steps.find((s) => s.uses?.startsWith('actions/checkout@'))!.with).toMatchObject({ 'persist-credentials': false });
        // the server's secrets are random per run, never a literal
        const start = stepNamed(/Start the app/).run!;
        expect(start).toMatch(/AUTH_SECRET="\$\(openssl rand -hex 32\)"/);
        expect(start).toMatch(/DATA_ENCRYPTION_KEY="\$\(openssl rand -hex 32\)"/);
    });

    it('scans a server on loopback only, and never the production host', () => {
        expect(wf.env.DAST_BASE_URL).toBe('http://127.0.0.1:3100');
        const start = stepNamed(/Start the app/).run!;
        // Bound by NAME, and checked to listen on 127.0.0.1 alone. Never a loopback literal: Next writes a loopback host
        // in the proxy's URLs as `localhost`, so under `-H 127.0.0.1` every proxy rewrite was proxied back to the server
        // as a new request without the entry route's header, and the sign-in step found no workspace (#121, #139).
        // tests/e2e/dast-launch.spec.ts runs the sign-in step against this launch.
        expect(start).toMatch(/NODE_OPTIONS=--dns-result-order=ipv4first \\\n\s+nohup npx next start -H localhost -p 3100 /);
        expect(start).not.toMatch(/next start[^\n]*-H (127\.|\[?::1)/);
        expect(start).toMatch(/\[ "\$bound" = 127\.0\.0\.1:3100 \]/);
        for (const url of text.match(/https?:\/\/[^\s'"$)]+/g) ?? []) expect(url).toMatch(/^http:\/\/(127\.0\.0\.1|localhost)[:/]/);
        expect(text.toLowerCase()).not.toContain(OPERATOR.domain);
        expect(text).not.toMatch(/staging|production\.env|VM_SSH|gcloud/i);
        // the seed script refuses any other target
        const seed = read('.zap/sign-in-and-seed.sh');
        expect(seed).toMatch(/http:\/\/127\.0\.0\.1:\* \| http:\/\/localhost:\*\) ;;/);
        expect(seed).toMatch(/refusing .*loopback server only/);
    });

    it('turns the test sign-in and the stubbed model on only beside loopback APP_URL and NEXTAUTH_URL (D13)', () => {
        const withTestSignIn = steps.filter((s) => /AUTH_TEST_SIGN_IN|AI_MODEL_STUB/.test(JSON.stringify(s)));
        expect(withTestSignIn.map((s) => s.name)).toEqual(['Start the app on loopback (test sign-in, stubbed model)']);
        const start = withTestSignIn[0].run!;
        expect(start).toMatch(/AUTH_TEST_SIGN_IN=1/);
        expect(start).toMatch(/APP_URL="\$DAST_BASE_URL" NEXTAUTH_URL="\$DAST_BASE_URL"/);
        expect(job.env).not.toHaveProperty('AUTH_TEST_SIGN_IN');
        expect(wf.env).not.toHaveProperty('AUTH_TEST_SIGN_IN');
    });

    it('builds Postgres from the repository\'s Dockerfile, never pulls it, and runs the production build', () => {
        const pg = steps.find((s) => s.uses?.startsWith('docker/build-push-action@'))!;
        expect(pg.with).toMatchObject({ file: 'deploy/postgres/Dockerfile', push: false, load: true });
        expect(text).toMatch(/deploy\/postgres\/start\.sh/);
        expect(steps.map((s) => s.run ?? '')).toEqual(expect.arrayContaining(['npm run migrate:deploy', 'npm run build']));
    });

    it('runs every third-party action by full commit SHA with its release in a comment, and ZAP by image digest', () => {
        const uses = text.split('\n').filter((l) => /^\s*(-\s+)?uses:/.test(l));
        expect(uses.length).toBeGreaterThanOrEqual(6);
        for (const l of uses) expect(l.replace(/^\s*-?\s*/, '')).toMatch(/^uses: [a-z0-9-]+\/[a-z0-9-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
        expect(wf.env.ZAP_IMAGE).toMatch(/^ghcr\.io\/zaproxy\/zaproxy@sha256:[0-9a-f]{64}$/);
        expect(scan.with!.docker_name).toBe('${{ env.ZAP_IMAGE }}');
        // Every image the workflow runs by hand is pinned by digest too (Redis: production's own pin).
        const runs = text.split('\n').filter((l) => /docker run\b/.test(l));
        expect(runs.length).toBeGreaterThan(0);
        for (const l of runs) expect(l).toMatch(/\s[a-z0-9./-]+:[a-z0-9.-]+@sha256:[0-9a-f]{64}\s/);
        const prodRedis = /image: (redis:[^\s@]+@sha256:[0-9a-f]{64})/.exec(read('deploy/docker-compose.prod.yml'))![1];
        expect(text).toContain(`mirror.gcr.io/library/${prodRedis} `);
    });

    it('is authenticated: signs in through the seed script, and proves the session read before and after the scan', () => {
        const seedStep = steps.findIndex((s) => /sign-in-and-seed\.sh/.test(s.run ?? ''));
        expect(seedStep).toBeGreaterThan(-1);
        expect(seedStep).toBeLessThan(steps.indexOf(scan));
        expect(scan.with!.cmd_options).toMatch(/--hook=\/zap\/wrk\/\.zap\/hooks\.py/);
        const seeded = stepNamed(/every seeded URL answered 200/);
        const session = stepNamed(/session still reads after the scan/);
        for (const s of [seeded, session]) {
            expect(s.if).toBe('always()');
            expect(steps.indexOf(s)).toBeGreaterThan(steps.indexOf(scan));
        }
        expect(session.run).toMatch(/test "\$status" = 200/);
        // the seed script masks the cookie before it reaches the environment, and never echoes it otherwise
        const seed = read('.zap/sign-in-and-seed.sh');
        expect(seed.indexOf('::add-mask::$cookie')).toBeGreaterThan(-1);
        expect(seed.indexOf('::add-mask::$cookie')).toBeLessThan(seed.indexOf('ZAP_AUTH_HEADER_VALUE=$cookie'));
        expect(seed).not.toMatch(/echo "\$cookie"|cat "\$JAR"/);
        // ZAP matches the site against the request's host alone: with the port in it, the scan ran signed out
        expect(seed).toMatch(/site="\$\{site%%:\*\}"/);
    });

    it('keeps both gates blocking: unlisted alerts fail the scan, and any High fails whether allowlisted or not', () => {
        expect(scan.with!.fail_action).toBe(true);
        expect(scan.with!.rules_file_name).toBe('.zap/rules.tsv');
        expect(scan.with!.allow_issue_writing).toBe(false);
        expect(steps.some((s) => "continue-on-error" in s)).toBe(false);
        expect(job["continue-on-error"]).toBeUndefined();
        expect(text).not.toMatch(/\s-I\b/); // zap-baseline's "do not fail on warnings"
        const gate = stepNamed(/no High alert/);
        expect(gate.if).toBe('always()');
        expect(gate.run).toBe('node .zap/assert-no-high-risk.mjs report_json.json');
        const assert = read('.zap/assert-no-high-risk.mjs');
        expect(assert).toMatch(/const HIGH_RISK_CODE = 3;/);
        expect(assert).toMatch(/site\.ignoredAlerts/);
    });

    it('keeps the reports as an artifact', () => {
        const keep = steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
        expect(keep.if).toBe('always()');
        expect(String(keep.with!.path)).toMatch(/report_json\.json/);
        expect(String(keep.with!.path)).toMatch(/report_html\.html/);
    });
});

describe('.zap/rules.tsv', () => {
    it('lists a numeric rule, a verdict and a written reason on every line', () => {
        const lines = read('.zap/rules.tsv').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
        for (const l of lines) {
            const [id, verdict, reason, ...rest] = l.split('\t');
            expect(id).toMatch(/^\d+$/);
            expect(['IGNORE', 'WARN', 'FAIL']).toContain(verdict);
            expect((reason ?? '').length).toBeGreaterThan(40);
            expect(rest).toEqual([]);
        }
    });
});

describe('the gate over the report (.zap/assert-no-high-risk.mjs)', () => {
    /** Run the gate over a report holding these alerts as `alerts` (live) and `ignoredAlerts`. */
    function gate(live: object[], ignored: object[] = []): { status: number | null; out: string } {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zap-gate-'));
        const file = path.join(dir, 'report_json.json');
        fs.writeFileSync(file, JSON.stringify({ site: [{ '@name': 'http://127.0.0.1:3100', alerts: live, ignoredAlerts: ignored }] }));
        const r = spawnSync(process.execPath, [path.join(REPO, '.zap/assert-no-high-risk.mjs'), file], { encoding: 'utf8' });
        fs.rmSync(dir, { recursive: true, force: true });
        return { status: r.status, out: `${r.stdout}${r.stderr}` };
    }
    const csp = (alertRef: string | undefined, riskcode = '2', alert = `CSP ${alertRef}`) => ({ pluginid: '10055', alertRef, alert, riskcode });

    it('passes the CSP style-src alert it was written for, allowlisted', () => {
        expect(gate([], [csp('10055-6')]).status).toBe(0);
        expect(gate([{ pluginid: '10044', alertRef: '10044', alert: 'Big Redirect', riskcode: '1' }], [csp('10055-6')]).status).toBe(0);
        // A report with no alertRef: the exact name only.
        expect(gate([csp(undefined, '2', 'CSP: style-src unsafe-inline')]).status).toBe(0);
        expect(gate([csp(undefined, '2', 'CSP: script-src unsafe-inline')]).status).toBe(1);
        // A ref that names another alert fails whatever the name says.
        expect(gate([csp('10055-5', '2', 'CSP: style-src unsafe-inline')]).status).toBe(1);
    });

    it.each([['10055-5'], ['10055-1'], ['10055-4'], [undefined]])('fails any other 10055 alert (%s), allowlisted or not', (ref) => {
        const ignored = gate([], [csp(ref)]);
        expect(ignored.status).toBe(1);
        expect(ignored.out).toMatch(/narrowed-ignore gate FAILED/);
        expect(gate([csp(ref)]).status).toBe(1);
    });

    it('fails any High, allowlisted or not, and a report naming no site', () => {
        expect(gate([], [csp('10055-6', '3')]).status).toBe(1);
        expect(gate([{ pluginid: '40012', alertRef: '40012', alert: 'XSS', riskcode: '3' }]).status).toBe(1);
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zap-gate-'));
        fs.writeFileSync(path.join(dir, 'r.json'), JSON.stringify({ site: [] }));
        expect(spawnSync(process.execPath, [path.join(REPO, '.zap/assert-no-high-risk.mjs'), path.join(dir, 'r.json')]).status).toBe(1);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('every IGNORE of a pluginId the gate narrows says so in its reason', () => {
        const narrowed = /const NARROWED_IGNORES = \{ '10055': \{ alertRefs: \['10055-6'\], names: \['CSP: style-src unsafe-inline'\] \} \};/;
        expect(read('.zap/assert-no-high-risk.mjs')).toMatch(narrowed);
        const line = read('.zap/rules.tsv').split('\n').find((l) => l.startsWith('10055\t'))!;
        expect(line).toMatch(/alertRef 10055-6 ONLY/);
    });
});

describe('.zap/seeds.txt', () => {
    const seeds = read('.zap/seeds.txt')
        .split('\n')
        .filter((l) => l.trim() && !l.startsWith('#'));
    const fill = (p: string) => p.replace(/\{(slug|book|element|chapter|scene|game|level)\}/g, '[x]');

    /** The route file that answers `p`, matching a `[param]` segment by any value. */
    function routeFor(p: string, kind: 'page' | 'route'): string | null {
        const segs = fill(p).split('/').filter(Boolean);
        const walk = (dir: string, i: number): string | null => {
            if (i === segs.length) {
                const file = path.join(dir, `${kind}.${kind === 'page' ? 'tsx' : 'ts'}`);
                return fs.existsSync(file) ? file : null;
            }
            let entries: fs.Dirent[] = [];
            try {
                entries = fs.readdirSync(dir, { withFileTypes: true });
            } catch {
                return null;
            }
            // a literal segment before a dynamic one, as Next resolves them; a route group `(x)` adds no segment
            const dirs = entries.filter((d) => d.isDirectory()).map((d) => d.name).sort((a, b) => Number(a.startsWith('[')) - Number(b.startsWith('[')));
            for (const name of dirs) {
                const found = /^\(.*\)$/.test(name)
                    ? walk(path.join(dir, name), i)
                    : name === segs[i] || /^\[[^.\]]+\]$/.test(name)
                      ? walk(path.join(dir, name), i + 1)
                      : null;
                if (found) return found;
            }
            return null;
        };
        return walk(path.join(REPO, 'src/app'), 0);
    }

    it('names only paths, each with known placeholders', () => {
        expect(seeds.length).toBeGreaterThan(30);
        for (const s of seeds) {
            expect(s).toMatch(/^\/[a-z0-9\-/{}]*$/);
            for (const m of s.match(/\{[^}]*\}/g) ?? []) expect(['{slug}', '{book}', '{element}', '{chapter}', '{scene}', '{plan}', '{game}', '{level}', '{milestone}']).toContain(m);
        }
    });

    it('each is a page the product serves, or an API route that exports GET', () => {
        for (const s of seeds) {
            if (s.startsWith('/api/')) {
                const file = routeFor(s, 'route');
                expect([s, file && /export (const|(async )?function) GET\b/.test(fs.readFileSync(file, 'utf8'))]).toEqual([s, true]);
            } else {
                expect([s, routeFor(s, 'page') !== null]).toEqual([s, true]);
            }
        }
    });
});
