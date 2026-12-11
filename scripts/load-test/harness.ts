/**
 * THE LOAD-TEST HARNESS'S PURE HALF (Phase 7.H-b, 7.H item 3): the arguments, the target rule, the classification
 * of a response, the statistics and the verdict. No network, no clock, no process: `run.ts` does the driving and
 * hands its samples here, and `tests/unit/load-test-harness.test.ts` holds every rule below.
 *
 * ═══ WHAT IT MAY TARGET ═══
 *
 * A LOOPBACK server by default (`localhost`, `127.0.0.0/8`, `::1`). Any other host only with `--allow-remote`, and
 * NEVER the deployed service: the operator's own domain and every name under it (`PRODUCTION_HOSTS`) are refused
 * whatever the flags say, so a typo cannot load-test the authors' service. The harness signs in through the TEST
 * sign-in (`AUTH_TEST_SIGN_IN=1`), which a server registers only when its APP_URL and NEXTAUTH_URL are loopback
 * (D13's rule), so a real deployment would refuse it anyway; the refusal here is the first line, not the only one.
 *
 * ═══ WHAT COUNTS AS A PROBLEM ═══
 *
 * A refusal the product NAMES (a 429 whose `details.reason` is a code: STREAM_CAPACITY, MODEL_RATE_LIMITED,
 * RATE_LIMITED) is counted by its code, not as an error. What then happens depends on the step: a stream refused
 * STREAM_CAPACITY is retried (after `Retry-After`, jittered) up to `--stream-retries` times, and is a failure of the
 * run only if the author is never served; a named 429 at ANY OTHER step ends that author's walk, so the run fails
 * through "authors did not finish" — a refusal the author could not get past is a failure, even a named one.
 * Everything else that is not a 2xx fails the run directly: a 5xx, a timeout (a hang), a network error, an unnamed
 * 429, any other 4xx (the harness or the product regressed), a stream that was accepted and did not end with `done`,
 * and a refusal event inside an accepted stream.
 */

/** The report's format id; a change to its shape moves the number. */
export const REPORT_FORMAT = 'inkquisitor-load-test/1';

/** The operator's domain (src/lib/legal/operator.ts, `OPERATOR.domain`): it and every name under it are refused. */
export const PRODUCTION_HOSTS: readonly string[] = ['prosveta.club'];

/** The owner's decision of 2026-12-11: about ten authors at launch, so the load test runs ten times that. */
export const DEFAULT_AUTHORS = 100;
export const MAX_AUTHORS = 1_000;

/** The steps one virtual author walks, in order. */
export const STEPS = [
    'sign-in',
    'create-book',
    'create-element',
    'read-board',
    'save-fields',
    'interview-stream',
    'answer',
    'close-round',
    'next-round-stream',
    'create-chapter',
    'create-scene',
    'save-scene-text',
    'search',
] as const;
export type Step = (typeof STEPS)[number];

/** The steps that open a stream (an interview round), held to the stream capacity. */
export const STREAM_STEPS: readonly Step[] = ['interview-stream', 'next-round-stream'];

export interface HarnessOptions {
    target: string;
    authors: number;
    /** Authors start spread evenly over this many milliseconds. */
    rampMs: number;
    /** Each request's deadline; a stream's is `streamTimeoutMs`. Past it the request counts as a hang. */
    requestTimeoutMs: number;
    streamTimeoutMs: number;
    /** How many times an author retries a stream the server refused for capacity before giving up. */
    streamRetries: number;
    /** Send each author its own X-Forwarded-For address (the address a trusted proxy would write). */
    forwardedFor: boolean;
    allowRemote: boolean;
    /** Where the JSON report goes; null prints only the summary. */
    out: string | null;
}

export const DEFAULT_OPTIONS: Omit<HarnessOptions, 'target'> = {
    authors: DEFAULT_AUTHORS,
    rampMs: 10_000,
    requestTimeoutMs: 60_000,
    streamTimeoutMs: 300_000,
    streamRetries: 10,
    forwardedFor: true,
    allowRemote: false,
    out: null,
};

export class HarnessArgsError extends Error {}

const INT = /^\d+$/;

function intArg(name: string, v: string | undefined, min: number, max: number): number {
    if (v === undefined || !INT.test(v)) throw new HarnessArgsError(`${name} needs a whole number`);
    const n = Number(v);
    if (n < min || n > max) throw new HarnessArgsError(`${name} must be between ${min} and ${max}`);
    return n;
}

/** The command line, as `npm run load:http -- …` hands it. Throws `HarnessArgsError` naming the argument. */
export function parseHarnessArgs(raw: readonly string[]): HarnessOptions {
    const argv = raw[0] === '--' ? raw.slice(1) : raw;
    let target: string | null = null;
    const o = { ...DEFAULT_OPTIONS };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const next = () => argv[++i];
        switch (a) {
            case '--target': {
                const v = next();
                if (!v || v.startsWith('--')) throw new HarnessArgsError('--target needs a URL');
                target = v;
                break;
            }
            case '--authors':
                o.authors = intArg(a, next(), 1, MAX_AUTHORS);
                break;
            case '--ramp-seconds':
                o.rampMs = intArg(a, next(), 0, 3_600) * 1_000;
                break;
            case '--request-timeout-seconds':
                o.requestTimeoutMs = intArg(a, next(), 1, 600) * 1_000;
                break;
            case '--stream-timeout-seconds':
                o.streamTimeoutMs = intArg(a, next(), 1, 3_600) * 1_000;
                break;
            case '--stream-retries':
                o.streamRetries = intArg(a, next(), 0, 100);
                break;
            case '--no-forwarded-for':
                o.forwardedFor = false;
                break;
            case '--allow-remote':
                o.allowRemote = true;
                break;
            case '--out': {
                const v = next();
                if (!v || v.startsWith('--')) throw new HarnessArgsError('--out needs a path');
                o.out = v;
                break;
            }
            default:
                throw new HarnessArgsError(`unknown argument ${JSON.stringify(a)}`);
        }
    }
    if (!target) throw new HarnessArgsError('--target <url> is required (a loopback server, e.g. http://127.0.0.1:3100)');
    return { ...o, target };
}

/** A loopback host: `localhost`, `127.0.0.0/8`, `::1` (the same rule as the stubbed model's, src/lib/ai/model-stub.ts). */
export function isLoopbackHost(hostname: string): boolean {
    const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
}

export type TargetRefusal = 'NOT_A_URL' | 'NOT_HTTP' | 'HAS_CREDENTIALS' | 'PRODUCTION_HOST' | 'NOT_LOOPBACK';

/** Why the harness will not drive this target, or null when it may. The production host is refused whatever the flags. */
export function targetRefusal(raw: string, allowRemote: boolean): TargetRefusal | null {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return 'NOT_A_URL';
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'NOT_HTTP';
    if (url.username || url.password) return 'HAS_CREDENTIALS';
    const host = url.hostname.replace(/\.$/, '').toLowerCase();
    if (PRODUCTION_HOSTS.some((p) => host === p || host.endsWith(`.${p}`))) return 'PRODUCTION_HOST';
    if (!isLoopbackHost(host) && !allowRemote) return 'NOT_LOOPBACK';
    return null;
}

/**
 * The address author `i` is given in X-Forwarded-For: one per author from 198.18.0.0/15 (RFC 2544's benchmarking
 * range, never routed), so each virtual author is its own client to every rate-limit tier, as it would be behind the
 * one trusted proxy production runs (TRUSTED_PROXY_HOPS=1).
 */
export function authorAddress(i: number): string {
    if (!Number.isInteger(i) || i < 0 || i >= 2 * 65_536) throw new RangeError('author index out of range');
    return `198.${18 + (i >> 16)}.${(i >> 8) & 255}.${i & 255}`;
}

// ─── One request's outcome ─────────────────────────────────────────

export type Outcome =
    | { kind: 'ok' }
    /** A 429 the product named: counted, never a failure. */
    | { kind: 'refusal'; code: string }
    | { kind: 'error'; code: string };

/** The `details.reason` of the product's JSON error body, or null. */
export function reasonOf(body: unknown): string | null {
    const reason = (body as { error?: { details?: { reason?: unknown } } } | null)?.error?.details?.reason;
    return typeof reason === 'string' && /^[A-Z][A-Z0-9_]*$/.test(reason) ? reason : null;
}

/** A response's outcome from its status and parsed JSON body (null when it had none). */
export function classifyResponse(status: number, body: unknown): Outcome {
    if (status >= 200 && status < 300) return { kind: 'ok' };
    const reason = reasonOf(body);
    if (status === 429) return reason ? { kind: 'refusal', code: reason } : { kind: 'error', code: 'HTTP_429_UNNAMED' };
    return { kind: 'error', code: reason ? `HTTP_${status}_${reason}` : `HTTP_${status}` };
}

// ─── Streams ───────────────────────────────────────────────────────

/** The `data:` payloads of the complete SSE frames in `buffer`, and what is left of it. Comments are skipped. */
export function takeSseFrames(buffer: string): { events: unknown[]; rest: string } {
    const events: unknown[] = [];
    const frames = buffer.split('\n\n');
    const rest = frames.pop() ?? '';
    for (const frame of frames) {
        const data = frame
            .split('\n')
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trim());
        if (data.length === 0) continue;
        try {
            events.push(JSON.parse(data.join('\n')));
        } catch {
            events.push({ type: 'unreadable' });
        }
    }
    return { events, rest };
}

/** A question of a committed round, as the harness needs it to answer. */
export interface RoundQuestion {
    id: string;
    kind: string;
    options: string[] | null;
    recommendedAnswer: string | number | null;
}

/** The body that answers a question: its recommendation when it has one, else the reply its kind takes. */
export function answerBody(q: RoundQuestion): Record<string, unknown> {
    if (q.recommendedAnswer !== null && q.recommendedAnswer !== undefined) return { acceptRecommendation: true };
    if ((q.kind === 'CHOICE' || q.kind === 'EITHER_OR') && q.options && q.options.length > 0) return { choice: q.options[0] };
    if (q.kind === 'SCALE') return { scale: 3 };
    return { text: 'She keeps the ferry running because her mother did, and because nobody else will.' };
}

// ─── Samples, statistics, the report ───────────────────────────────

export interface Sample {
    step: Step;
    author: number;
    durationMs: number;
    outcome: Outcome;
    /** A stream's first byte after the request, when it was accepted. */
    firstByteMs?: number;
}

export interface StreamTally {
    /** Requests that asked for a stream, retries included. */
    attempts: number;
    /** Answered with an open event stream. */
    accepted: number;
    /** Accepted, and ended with `done` after `committed`. */
    completed: number;
    /** Refused 429 STREAM_CAPACITY, by the bound the server named. */
    refusedForCapacity: Record<string, number>;
    /** Authors whose interview was never served after every retry. */
    neverServed: number;
    /** Accepted streams that broke, hung or ended without `done`. */
    broken: number;
    /** Refusal events inside an accepted stream, by code. */
    refusalEvents: Record<string, number>;
    /** The most streams this harness held open at once. */
    maxOpen: number;
}

export function emptyStreamTally(): StreamTally {
    return { attempts: 0, accepted: 0, completed: 0, refusedForCapacity: {}, neverServed: 0, broken: 0, refusalEvents: {}, maxOpen: 0 };
}

/** Nearest-rank percentile of `sorted` (ascending). Null for an empty list: no figure over nothing. */
export function percentile(sorted: readonly number[], p: number): number | null {
    if (sorted.length === 0) return null;
    if (!(p > 0 && p <= 100)) throw new RangeError('percentile must be in (0, 100]');
    const rank = Math.ceil((p / 100) * sorted.length);
    return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export interface StepStats {
    requests: number;
    ok: number;
    /** Over the 2xx responses; null when there were none. */
    p50Ms: number | null;
    p95Ms: number | null;
    p99Ms: number | null;
    maxMs: number | null;
    /** For a stream step: time to the first byte of an accepted stream. */
    firstByteP95Ms?: number | null;
    refusals: Record<string, number>;
    errors: Record<string, number>;
}

const bump = (m: Record<string, number>, k: string) => {
    m[k] = (m[k] ?? 0) + 1;
};

const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

export function stepStats(samples: readonly Sample[]): StepStats {
    const okDurations = samples.filter((s) => s.outcome.kind === 'ok').map((s) => s.durationMs).sort((a, b) => a - b);
    const refusals: Record<string, number> = {};
    const errors: Record<string, number> = {};
    for (const s of samples) {
        if (s.outcome.kind === 'refusal') bump(refusals, s.outcome.code);
        if (s.outcome.kind === 'error') bump(errors, s.outcome.code);
    }
    const stats: StepStats = {
        requests: samples.length,
        ok: okDurations.length,
        p50Ms: round1(percentile(okDurations, 50)),
        p95Ms: round1(percentile(okDurations, 95)),
        p99Ms: round1(percentile(okDurations, 99)),
        maxMs: round1(okDurations.length ? okDurations[okDurations.length - 1] : null),
        refusals,
        errors,
    };
    const firstBytes = samples.filter((s) => s.firstByteMs !== undefined).map((s) => s.firstByteMs!).sort((a, b) => a - b);
    if (samples.some((s) => STREAM_STEPS.includes(s.step))) stats.firstByteP95Ms = round1(percentile(firstBytes, 95));
    return stats;
}

export interface LoadReport {
    format: typeof REPORT_FORMAT;
    target: string;
    authors: number;
    startedAt: string;
    durationMs: number;
    options: Omit<HarnessOptions, 'target' | 'out'>;
    steps: Partial<Record<Step, StepStats>>;
    streams: StreamTally;
    totals: { requests: number; ok: number; refusals: Record<string, number>; errors: number; errorRate: number };
    authorsCompleted: number;
    problems: string[];
}

export function buildReport(input: {
    options: HarnessOptions;
    startedAt: string;
    durationMs: number;
    samples: readonly Sample[];
    streams: StreamTally;
    authorsCompleted: number;
}): LoadReport {
    const { options, samples, streams } = input;
    const steps: Partial<Record<Step, StepStats>> = {};
    for (const step of STEPS) {
        const of = samples.filter((s) => s.step === step);
        if (of.length) steps[step] = stepStats(of);
    }
    const refusals: Record<string, number> = {};
    let errors = 0;
    for (const s of samples) {
        if (s.outcome.kind === 'refusal') bump(refusals, s.outcome.code);
        if (s.outcome.kind === 'error') errors += 1;
    }
    const { target: _target, out: _out, ...rest } = options;
    void _target;
    void _out;
    const report: LoadReport = {
        format: REPORT_FORMAT,
        target: options.target,
        authors: options.authors,
        startedAt: input.startedAt,
        durationMs: Math.round(input.durationMs),
        options: rest,
        steps,
        streams,
        totals: {
            requests: samples.length,
            ok: samples.filter((s) => s.outcome.kind === 'ok').length,
            refusals,
            errors,
            errorRate: samples.length ? Math.round((errors / samples.length) * 10_000) / 10_000 : 0,
        },
        authorsCompleted: input.authorsCompleted,
        problems: [],
    };
    report.problems = problemsOf(report);
    return report;
}

/** Why the run failed; empty when it passed. Rule 6: a run that sent nothing passed nothing. */
export function problemsOf(r: Omit<LoadReport, 'problems'>): string[] {
    const problems: string[] = [];
    if (r.totals.requests === 0) problems.push('NOTHING_SENT: the run made no request');
    for (const [step, s] of Object.entries(r.steps)) {
        for (const [code, n] of Object.entries(s!.errors)) problems.push(`${step}: ${n} × ${code}`);
    }
    if (r.streams.broken > 0) problems.push(`streams: ${r.streams.broken} accepted stream(s) did not end with done`);
    for (const [code, n] of Object.entries(r.streams.refusalEvents)) problems.push(`streams: ${n} refusal event(s) ${code} inside an accepted stream`);
    if (r.streams.neverServed > 0) problems.push(`streams: ${r.streams.neverServed} author(s) never got a stream after every retry`);
    if (r.streams.attempts > 0 && r.streams.accepted === 0) problems.push('streams: no stream was accepted');
    if (r.authorsCompleted < r.authors) problems.push(`authors: ${r.authors - r.authorsCompleted} of ${r.authors} did not finish`);
    return problems;
}

/** The human summary, one line each. No author text: steps, counts, codes and milliseconds. */
export function summaryLines(r: LoadReport): string[] {
    const ms = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Math.round(n)}`);
    const lines = [
        `load test against ${r.target}: ${r.authors} authors, ${Math.round(r.durationMs / 1000)} s, ${r.totals.requests} requests, error rate ${(r.totals.errorRate * 100).toFixed(2)} %`,
        '',
        `${'step'.padEnd(18)} ${'requests'.padStart(8)} ${'ok'.padStart(6)} ${'p50 ms'.padStart(8)} ${'p95 ms'.padStart(8)} ${'p99 ms'.padStart(8)} ${'max ms'.padStart(8)}  refusals / errors`,
    ];
    for (const step of STEPS) {
        const s = r.steps[step];
        if (!s) continue;
        const codes = [...Object.entries(s.refusals).map(([k, n]) => `${k} ${n}`), ...Object.entries(s.errors).map(([k, n]) => `ERROR ${k} ${n}`)].join(', ');
        lines.push(
            `${step.padEnd(18)} ${String(s.requests).padStart(8)} ${String(s.ok).padStart(6)} ${ms(s.p50Ms).padStart(8)} ${ms(s.p95Ms).padStart(8)} ${ms(s.p99Ms).padStart(8)} ${ms(s.maxMs).padStart(8)}  ${codes}`,
        );
    }
    const st = r.streams;
    const capacity = Object.entries(st.refusedForCapacity).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
    lines.push(
        '',
        `streams: ${st.attempts} asked, ${st.accepted} accepted, ${st.completed} completed, at most ${st.maxOpen} open at once; refused for capacity: ${capacity}; never served: ${st.neverServed}; broken: ${st.broken}`,
        `authors: ${r.authorsCompleted} of ${r.authors} finished`,
        '',
        r.problems.length ? `FAIL\n${r.problems.map((p) => `  - ${p}`).join('\n')}` : 'PASS: every refusal was named, every accepted stream completed, nothing failed or hung',
    );
    return lines;
}
