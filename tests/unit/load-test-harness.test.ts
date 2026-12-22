/**
 * The HTTP load test's pure half (Phase 7.H-b, 7.H item 3; scripts/load-test/harness.ts): what it may target, how a
 * response is judged, the percentiles and the verdict. The runner (`run.ts`) drives a real server and is run by the
 * owner (docs/operations/load-test.md); everything it decides is decided here, so these rules fail when they regress.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'yaml';
import { OPERATOR } from '@/lib/legal/operator';
import {
    answerBody,
    authorAddress,
    buildReport,
    classifyResponse,
    DEFAULT_AUTHORS,
    emptyStreamTally,
    HarnessArgsError,
    parseHarnessArgs,
    percentile,
    PRODUCTION_HOSTS,
    REPORT_FORMAT,
    STEPS,
    summaryLines,
    takeSseFrames,
    targetRefusal,
    type Sample,
} from '../../scripts/load-test/harness';

const REPO = path.resolve(__dirname, '../..');

describe('what the load test may target', () => {
    it('drives a loopback server, and refuses any other host unless --allow-remote', () => {
        for (const ok of ['http://127.0.0.1:3100', 'http://localhost:3100/', 'http://[::1]:3100', 'http://127.5.6.7']) expect(targetRefusal(ok, false)).toBeNull();
        expect(targetRefusal('https://load.example.test', false)).toBe('NOT_LOOPBACK');
        expect(targetRefusal('http://10.0.0.5:3000', false)).toBe('NOT_LOOPBACK');
        expect(targetRefusal('https://load.example.test', true)).toBeNull();
    });

    it('never drives the production host or any name under it, whatever the flags say', () => {
        for (const host of ['https://prosveta.club', 'https://www.prosveta.club/', 'https://staging.prosveta.club', 'https://PROSVETA.CLUB.', 'http://prosveta.club:3000']) {
            expect(targetRefusal(host, true)).toBe('PRODUCTION_HOST');
            expect(targetRefusal(host, false)).toBe('PRODUCTION_HOST');
        }
        // a name that merely ends in the same letters is not the domain
        expect(targetRefusal('https://notprosveta.club', true)).toBeNull();
    });

    it('names the production host the deployment does: the operator\'s domain and production APP_URL', () => {
        expect(PRODUCTION_HOSTS).toContain(OPERATOR.domain);
        const env = fs.readFileSync(path.join(REPO, 'deploy/env/production.env.example'), 'utf8');
        const appUrl = /^APP_URL=(\S+)$/m.exec(env)![1];
        expect(targetRefusal(appUrl, true)).toBe('PRODUCTION_HOST');
    });

    it('refuses what is not an http URL, and a URL carrying credentials', () => {
        expect(targetRefusal('localhost:3100', false)).toBe('NOT_HTTP');
        expect(targetRefusal('not a url', false)).toBe('NOT_A_URL');
        expect(targetRefusal('ftp://127.0.0.1', false)).toBe('NOT_HTTP');
        expect(targetRefusal('http://user:pass@127.0.0.1:3100', false)).toBe('HAS_CREDENTIALS');
    });
});

describe('the command line', () => {
    it('needs a target, defaults to one hundred authors, and reads every flag', () => {
        expect(() => parseHarnessArgs([])).toThrow(HarnessArgsError);
        const o = parseHarnessArgs(['--', '--target', 'http://127.0.0.1:3100']);
        expect(o).toMatchObject({ target: 'http://127.0.0.1:3100', authors: DEFAULT_AUTHORS, forwardedFor: true, allowRemote: false, out: null });
        expect(DEFAULT_AUTHORS).toBe(100);
        const all = parseHarnessArgs(['--target', 'http://x', '--authors', '5', '--ramp-seconds', '2', '--request-timeout-seconds', '9', '--stream-timeout-seconds', '30', '--stream-retries', '0', '--no-forwarded-for', '--allow-remote', '--out', 'r.json']);
        expect(all).toMatchObject({ authors: 5, rampMs: 2000, requestTimeoutMs: 9000, streamTimeoutMs: 30_000, streamRetries: 0, forwardedFor: false, allowRemote: true, out: 'r.json' });
    });

    it('refuses an unknown flag and a number out of range, by name', () => {
        expect(() => parseHarnessArgs(['--target', 'http://x', '--authors', '0'])).toThrow(/--authors/);
        expect(() => parseHarnessArgs(['--target', 'http://x', '--authors', '1.5'])).toThrow(/--authors/);
        expect(() => parseHarnessArgs(['--target', 'http://x', '--burst'])).toThrow(/--burst/);
        expect(() => parseHarnessArgs(['--target'])).toThrow(/--target/);
    });

    it('gives each author an address of its own in the never-routed benchmarking range', () => {
        expect(authorAddress(0)).toBe('198.18.0.0');
        expect(authorAddress(257)).toBe('198.18.1.1');
        expect(authorAddress(65_536)).toBe('198.19.0.0');
        const seen = new Set(Array.from({ length: 1000 }, (_, i) => authorAddress(i)));
        expect(seen.size).toBe(1000);
        expect(() => authorAddress(2 * 65_536)).toThrow(RangeError);
    });
});

describe('how a response is judged', () => {
    it('a 2xx is ok; a 429 the product names is a refusal by its code, never an error', () => {
        expect(classifyResponse(201, { book: {} })).toEqual({ kind: 'ok' });
        expect(classifyResponse(429, { error: { code: 'RATE_LIMITED', details: { reason: 'STREAM_CAPACITY', bound: 'PROCESS_AT_CAPACITY' } } })).toEqual({ kind: 'refusal', code: 'STREAM_CAPACITY' });
        expect(classifyResponse(429, { error: { details: { reason: 'MODEL_RATE_LIMITED' } } })).toEqual({ kind: 'refusal', code: 'MODEL_RATE_LIMITED' });
    });

    it('an unnamed 429, a 5xx and any other 4xx are errors', () => {
        expect(classifyResponse(429, null)).toEqual({ kind: 'error', code: 'HTTP_429_UNNAMED' });
        expect(classifyResponse(500, { error: { code: 'INTERNAL' } })).toEqual({ kind: 'error', code: 'HTTP_500' });
        expect(classifyResponse(409, { error: { details: { reason: 'VERSION_CONFLICT' } } })).toEqual({ kind: 'error', code: 'HTTP_409_VERSION_CONFLICT' });
        // a reason that is not a code is not echoed
        expect(classifyResponse(400, { error: { details: { reason: 'some sentence' } } })).toEqual({ kind: 'error', code: 'HTTP_400' });
    });

    it('reads a stream\'s complete frames, skips comments and keeps a half frame for later', () => {
        const { events, rest } = takeSseFrames(': open\n\ndata: {"type":"started","sessionId":"s1"}\n\ndata: {"type":"done"}\n\ndata: {"type":"comm');
        expect(events).toEqual([{ type: 'started', sessionId: 's1' }, { type: 'done' }]);
        expect(rest).toBe('data: {"type":"comm');
        expect(takeSseFrames('data: {not json}\n\n').events).toEqual([{ type: 'unreadable' }]);
    });

    it('answers a question the way its kind takes, its recommendation first', () => {
        expect(answerBody({ id: 'q', kind: 'CHOICE', options: ['a', 'b'], recommendedAnswer: 'b' })).toEqual({ acceptRecommendation: true });
        expect(answerBody({ id: 'q', kind: 'CHOICE', options: ['a', 'b'], recommendedAnswer: null })).toEqual({ choice: 'a' });
        expect(answerBody({ id: 'q', kind: 'SCALE', options: null, recommendedAnswer: null })).toEqual({ scale: 3 });
        expect(answerBody({ id: 'q', kind: 'OPEN', options: null, recommendedAnswer: null })).toHaveProperty('text');
    });
});

describe('the statistics', () => {
    it('nearest-rank percentiles, and no figure over nothing', () => {
        const xs = Array.from({ length: 100 }, (_, i) => i + 1);
        expect(percentile(xs, 50)).toBe(50);
        expect(percentile(xs, 95)).toBe(95);
        expect(percentile(xs, 99)).toBe(99);
        expect(percentile(xs, 100)).toBe(100);
        expect(percentile([7], 99)).toBe(7);
        expect(percentile([], 95)).toBeNull();
        expect(() => percentile(xs, 0)).toThrow(RangeError);
    });
});

const OPTIONS = parseHarnessArgs(['--target', 'http://127.0.0.1:3100', '--authors', '2']);
const ok = (step: Sample['step'], durationMs: number, author = 0): Sample => ({ step, author, durationMs, outcome: { kind: 'ok' } });

describe('the report and its verdict', () => {
    it('a clean run passes: refusals the product named are counted by code and fail nothing', () => {
        const streams = { ...emptyStreamTally(), attempts: 3, accepted: 2, completed: 2, refusedForCapacity: { PROCESS_AT_CAPACITY: 1 }, maxOpen: 2 };
        const samples: Sample[] = [
            ...STEPS.filter((s) => s !== 'interview-stream').flatMap((s) => [ok(s, 10, 0), ok(s, 30, 1)]),
            { step: 'interview-stream', author: 0, durationMs: 5, outcome: { kind: 'refusal', code: 'STREAM_CAPACITY' } },
            { ...ok('interview-stream', 900, 0), firstByteMs: 40 },
            { ...ok('interview-stream', 1100, 1), firstByteMs: 60 },
        ];
        const r = buildReport({ options: OPTIONS, startedAt: '2026-12-11T00:00:00.000Z', durationMs: 12_345, samples, streams, authorsCompleted: 2 });
        expect(r.format).toBe(REPORT_FORMAT);
        expect(r.problems).toEqual([]);
        expect(r.totals).toMatchObject({ errors: 0, errorRate: 0, refusals: { STREAM_CAPACITY: 1 } });
        expect(r.steps['interview-stream']).toMatchObject({ requests: 3, ok: 2, p50Ms: 900, p95Ms: 1100, firstByteP95Ms: 60, refusals: { STREAM_CAPACITY: 1 } });
        expect(r.steps['create-book']).toMatchObject({ p50Ms: 10, p99Ms: 30, maxMs: 30 });
        expect(r.steps['create-book']).not.toHaveProperty('firstByteP95Ms');
        expect(r.options).not.toHaveProperty('target');
        expect(summaryLines(r).at(-1)).toMatch(/^PASS/);
    });

    it('fails on an error, a hang, a broken stream, a refusal inside a stream, an author never served or one who did not finish', () => {
        const streams = { ...emptyStreamTally(), attempts: 2, accepted: 1, completed: 0, broken: 1, neverServed: 1, refusalEvents: { PROVIDER_FAILURE: 1 } };
        const samples: Sample[] = [ok('sign-in', 10), { step: 'search', author: 1, durationMs: 60_000, outcome: { kind: 'error', code: 'TIMEOUT' } }, { step: 'save-fields', author: 0, durationMs: 5, outcome: { kind: 'error', code: 'HTTP_500' } }];
        const r = buildReport({ options: OPTIONS, startedAt: 'x', durationMs: 1, samples, streams, authorsCompleted: 0 });
        expect(r.problems).toEqual(
            expect.arrayContaining([
                'save-fields: 1 × HTTP_500',
                'search: 1 × TIMEOUT',
                'streams: 1 accepted stream(s) did not end with done',
                'streams: 1 refusal event(s) PROVIDER_FAILURE inside an accepted stream',
                'streams: 1 author(s) never got a stream after every retry',
                'authors: 2 of 2 did not finish',
            ]),
        );
        expect(r.totals.errorRate).toBeCloseTo(2 / 3, 3);
        expect(summaryLines(r).join('\n')).toMatch(/FAIL/);
    });

    it('a run that sent nothing, or whose every stream was refused, passed nothing (rule 6)', () => {
        const empty = buildReport({ options: OPTIONS, startedAt: 'x', durationMs: 0, samples: [], streams: emptyStreamTally(), authorsCompleted: 2 });
        expect(empty.problems).toContain('NOTHING_SENT: the run made no request');
        const refused = buildReport({ options: OPTIONS, startedAt: 'x', durationMs: 0, samples: [ok('sign-in', 1)], streams: { ...emptyStreamTally(), attempts: 4 }, authorsCompleted: 2 });
        expect(refused.problems).toContain('streams: no stream was accepted');
    });

    it('the summary carries steps, counts, codes and milliseconds, never a body', () => {
        const r = buildReport({ options: OPTIONS, startedAt: 'x', durationMs: 1000, samples: [ok('sign-in', 12.34)], streams: emptyStreamTally(), authorsCompleted: 2 });
        const text = summaryLines(r).join('\n');
        expect(text).toMatch(/sign-in\s+1\s+1\s+12/);
        expect(text).not.toMatch(/ferry|Mara/);
    });
});

describe('the recorded run\'s stack (scripts/load-test/docker-compose.load-test.yml)', () => {
    const REPO = path.resolve(__dirname, '../..');
    type Svc = { image?: string; mem_limit?: string; ports?: string[]; env_file?: unknown; environment?: Record<string, string>; networks?: unknown; stop_grace_period?: string };
    const load = (rel: string) => parse(fs.readFileSync(path.join(REPO, rel), 'utf8')) as { name?: string; services: Record<string, Svc>; networks?: unknown };
    const stack = load('scripts/load-test/docker-compose.load-test.yml');
    const prod = load('deploy/docker-compose.prod.yml').services;
    const mac = load('deploy/docker-compose.mac.yml').services;

    it('is its own project, with no tunnel connector, proxy, edge network or env file', () => {
        expect(stack.name).toBe('inkquisitor-loadtest');
        expect(Object.keys(stack.services).sort()).toEqual(['migrate', 'pgbouncer', 'postgres', 'redis', 'web']);
        expect(stack.networks).toBeUndefined();
        for (const s of Object.values(stack.services)) {
            expect(s.env_file).toBeUndefined();
            expect(s.networks).toBeUndefined();
        }
        const text = fs.readFileSync(path.join(REPO, 'scripts/load-test/docker-compose.load-test.yml'), 'utf8');
        expect(text).not.toMatch(/TUNNEL_TOKEN|INKQUISITOR_ENV_FILE|cloudflared\.env/);
        expect(text.toLowerCase()).not.toContain(OPERATOR.domain.toLowerCase());
    });

    it('publishes one port, on loopback, and runs the stub and the test sign-in beside loopback URLs only', () => {
        const ports = Object.values(stack.services).flatMap((s) => s.ports ?? []);
        expect(ports).toEqual(['127.0.0.1:3100:3000']);
        const env = stack.services.web.environment!;
        expect(env.APP_URL).toBe('http://127.0.0.1:3100');
        expect(env.NEXTAUTH_URL).toBe('http://127.0.0.1:3100');
        expect(env.AUTH_TEST_SIGN_IN).toBe('1');
        expect(env.AI_MODEL_STUB).toBe('1');
        expect(env.NODE_ENV).toBe('production');
    });

    it('resembles production: its images, PgBouncer, the Mac\'s limit and heap, a scratch database named in DATABASE_URL', () => {
        for (const n of ['postgres', 'pgbouncer', 'redis']) expect(stack.services[n].image).toBe(prod[n].image);
        expect(stack.services.web.image!.split(':$')[0]).toBe(prod.web.image!.split(':$')[0]);
        expect(stack.services.web.image).toMatch(/^ghcr\.io\/rodnapamet\/inkquisitor:\$\{INKQUISITOR_IMAGE_TAG:\?/);
        expect(stack.services.web.mem_limit).toBe(mac.web.mem_limit);
        expect(stack.services.web.stop_grace_period).toBe(prod.web.stop_grace_period);
        expect(stack.services.web.environment!.NODE_OPTIONS).toBe((mac.web.environment as Record<string, string>).NODE_OPTIONS);
        expect(stack.services.web.environment!.DATABASE_URL).toMatch(/@pgbouncer:5432\/inkquisitor_loadtest\?/);
        expect(stack.services.web.environment!.DIRECT_DATABASE_URL).toMatch(/@postgres:5432\/inkquisitor_loadtest\?/);
        expect((stack.services.postgres.environment as Record<string, string>).POSTGRES_DB).toBe('inkquisitor_loadtest');
        expect((stack.services.pgbouncer.environment as Record<string, string>).DB_NAME).toBe('inkquisitor_loadtest');
    });

    it('the runbook says to run it before production takes traffic, never beside the live service', () => {
        const doc = fs.readFileSync(path.join(REPO, 'docs/operations/load-test.md'), 'utf8');
        expect(doc).toContain('scripts/load-test/docker-compose.load-test.yml');
        expect(doc).toMatch(/before production takes traffic, or in a maintenance window/i);
        expect(doc).toMatch(/never beside the live\s+service/i);
    });
});
