/**
 * `npm run load:http -- --target http://127.0.0.1:3100 --authors 100` — the HTTP load test (Phase 7.H-b, 7.H item 3):
 * N virtual authors, each signing in through the test sign-in into a workspace of their own and walking the product
 * an author walks: create a book and a character, read the board, save bible fields, start an interview whose first
 * round STREAMS, answer it, close the round and stream the next, add a chapter and a scene, save its text and search
 * the book. It reports p50 / p95 / p99 per step, the error rate, every refusal by code and what became of every
 * stream, and exits 1 when anything failed (`harness.ts`, "What counts as a problem").
 *
 * The target is a PRODUCTION BUILD (`next start`) on LOOPBACK with the test sign-in and the stubbed model:
 * `AUTH_TEST_SIGN_IN=1 AI_MODEL_STUB=1`, APP_URL and NEXTAUTH_URL loopback, and `AI_MODEL_STUB_LATENCY_MS` set to a
 * real model's latency so the streams are held open as long as real rounds hold them. docs/operations/load-test.md is
 * the runbook. It never reaches the deployed service: `targetRefusal` refuses a non-loopback host unless
 * `--allow-remote`, and the operator's domain always.
 *
 *   --target <url>                 the server (required)
 *   --authors <n>                  virtual authors (default 100: ten times the expected launch concurrency)
 *   --ramp-seconds <n>             authors start spread over this many seconds (default 10)
 *   --request-timeout-seconds <n>  a request's deadline; past it, a hang (default 60)
 *   --stream-timeout-seconds <n>   a stream's deadline (default 300)
 *   --stream-retries <n>           retries of a stream refused for capacity (default 10)
 *   --no-forwarded-for             send no X-Forwarded-For (every author is then one client to the rate limits)
 *   --allow-remote                 allow a non-loopback host (never the production host)
 *   --out <path>                   write the JSON report there
 *
 * Nothing here logs author text: the summary is steps, counts, codes and milliseconds. Exit codes: 0 pass, 1 a
 * problem, 2 the run could not start.
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Agent, fetch as undiciFetch, type Response } from 'undici';
import {
    answerBody,
    authorAddress,
    buildReport,
    classifyResponse,
    emptyStreamTally,
    HarnessArgsError,
    parseHarnessArgs,
    summaryLines,
    takeSseFrames,
    targetRefusal,
    type HarnessOptions,
    type Outcome,
    type RoundQuestion,
    type Sample,
    type Step,
    type StreamTally,
} from './harness';

function out(line: string): void {
    process.stdout.write(line + '\n');
}

function fail(message: string): never {
    process.stderr.write(`load:http: ${message}\n`);
    process.exit(2);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One virtual author's cookie jar: name → value, from every Set-Cookie it is sent. */
class Jar {
    private readonly cookies = new Map<string, string>();
    take(res: Response): void {
        for (const raw of res.headers.getSetCookie()) {
            const [pair] = raw.split(';');
            const eq = pair.indexOf('=');
            if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
        }
    }
    header(): string {
        return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    }
}

class StepFailed extends Error {
    constructor(readonly step: Step) {
        super(step);
    }
}

interface Ctx {
    o: HarnessOptions;
    agent: Agent;
    samples: Sample[];
    streams: StreamTally;
    openStreams: { n: number };
}

class Author {
    private readonly jar = new Jar();
    private slug = '';
    constructor(
        private readonly c: Ctx,
        private readonly i: number,
    ) {}

    private headers(extra: Record<string, string> = {}): Record<string, string> {
        const h: Record<string, string> = { 'user-agent': 'inkquisitor-load-test', ...extra };
        const cookie = this.jar.header();
        if (cookie) h.cookie = cookie;
        if (this.c.o.forwardedFor) h['x-forwarded-for'] = authorAddress(this.i);
        return h;
    }

    private record(step: Step, start: number, outcome: Outcome, firstByteMs?: number): void {
        this.c.samples.push({ step, author: this.i, durationMs: performance.now() - start, outcome, ...(firstByteMs !== undefined ? { firstByteMs } : {}) });
    }

    /** One request, timed and classified; the parsed JSON body, or throws StepFailed when it did not succeed. */
    private async call(step: Step, method: string, path: string, body?: unknown, opts: { form?: Record<string, string>; manual?: boolean } = {}): Promise<{ res: Response; json: unknown }> {
        const start = performance.now();
        let res: Response;
        try {
            const headers = this.headers(opts.form ? { 'content-type': 'application/x-www-form-urlencoded' } : body !== undefined ? { 'content-type': 'application/json' } : {});
            res = await undiciFetch(new URL(path, this.c.o.target), {
                method,
                headers,
                body: opts.form ? new URLSearchParams(opts.form).toString() : body !== undefined ? JSON.stringify(body) : undefined,
                redirect: opts.manual ? 'manual' : 'follow',
                dispatcher: this.c.agent,
                signal: AbortSignal.timeout(this.c.o.requestTimeoutMs),
            });
            this.jar.take(res);
            const text = await res.text();
            let json: unknown = null;
            try {
                json = text ? JSON.parse(text) : null;
            } catch {
                json = null;
            }
            const outcome = opts.manual && res.status >= 300 && res.status < 400 ? ({ kind: 'ok' } as const) : classifyResponse(res.status, json);
            this.record(step, start, outcome);
            if (outcome.kind !== 'ok') throw new StepFailed(step);
            return { res, json };
        } catch (err) {
            if (err instanceof StepFailed) throw err;
            this.record(step, start, { kind: 'error', code: (err as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK' });
            throw new StepFailed(step);
        }
    }

    /**
     * A streamed round: retried while the server refuses it 429 STREAM_CAPACITY (each refusal a sample), then read
     * to `done`. Returns the committed round's questions, or null when the stream ended without a round.
     */
    private async stream(step: Step, path: string, body: unknown): Promise<{ sessionId: string | null; roundNumber: number | null; questions: RoundQuestion[] }> {
        const st = this.c.streams;
        for (let attempt = 0; ; attempt++) {
            st.attempts += 1;
            const start = performance.now();
            let res: Response;
            try {
                res = await undiciFetch(new URL(path, this.c.o.target), {
                    method: 'POST',
                    headers: this.headers({ 'content-type': 'application/json', accept: 'text/event-stream' }),
                    body: JSON.stringify(body),
                    dispatcher: this.c.agent,
                    signal: AbortSignal.timeout(this.c.o.streamTimeoutMs),
                });
            } catch (err) {
                this.record(step, start, { kind: 'error', code: (err as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK' });
                throw new StepFailed(step);
            }
            const contentType = res.headers.get('content-type') ?? '';
            if (!(res.ok && contentType.startsWith('text/event-stream'))) {
                const text = await res.text().catch(() => '');
                let json: unknown = null;
                try {
                    json = text ? JSON.parse(text) : null;
                } catch {
                    json = null;
                }
                const outcome = res.ok ? ({ kind: 'error', code: 'NOT_AN_EVENT_STREAM' } as const) : classifyResponse(res.status, json);
                this.record(step, start, outcome);
                if (outcome.kind === 'refusal' && outcome.code === 'STREAM_CAPACITY') {
                    const bound = (json as { error?: { details?: { bound?: unknown } } } | null)?.error?.details?.bound;
                    const key = typeof bound === 'string' ? bound : 'UNNAMED_BOUND';
                    st.refusedForCapacity[key] = (st.refusedForCapacity[key] ?? 0) + 1;
                    if (attempt < this.c.o.streamRetries) {
                        const retryAfter = Number(res.headers.get('retry-after'));
                        // Retry-After when the server sends one, else a back-off; jittered either way (up to 20 % more),
                        // so the authors refused together do not all come back in the same second (an author clicking again).
                        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** Math.min(attempt, 4);
                        await sleep(wait * (1 + 0.2 * Math.random()));
                        continue;
                    }
                    st.neverServed += 1;
                }
                throw new StepFailed(step);
            }
            st.accepted += 1;
            this.c.openStreams.n += 1;
            st.maxOpen = Math.max(st.maxOpen, this.c.openStreams.n);
            let firstByteMs: number | undefined;
            let sessionId: string | null = null;
            let round: { number: number; questions: RoundQuestion[] } | null = null;
            let committed = false;
            let done = false;
            let refusal: string | null = null;
            try {
                let buffer = '';
                const decoder = new TextDecoder();
                for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
                    if (firstByteMs === undefined) firstByteMs = performance.now() - start;
                    buffer += decoder.decode(chunk, { stream: true });
                    const { events, rest } = takeSseFrames(buffer);
                    buffer = rest;
                    for (const e of events as Array<{ type?: string; sessionId?: string; reason?: string; interview?: { session?: { id?: string }; round?: { number: number; questions: RoundQuestion[] } | null } }>) {
                        if (e.type === 'started' && typeof e.sessionId === 'string') sessionId = e.sessionId;
                        if (e.type === 'committed') {
                            committed = true;
                            sessionId = e.interview?.session?.id ?? sessionId;
                            round = e.interview?.round ?? null;
                        }
                        if (e.type === 'refusal') refusal = typeof e.reason === 'string' ? e.reason : 'UNNAMED';
                        if (e.type === 'done') done = true;
                    }
                }
            } catch (err) {
                this.c.openStreams.n -= 1;
                st.broken += 1;
                this.record(step, start, { kind: 'error', code: (err as Error).name === 'TimeoutError' ? 'STREAM_TIMEOUT' : 'STREAM_BROKEN' }, firstByteMs);
                throw new StepFailed(step);
            }
            this.c.openStreams.n -= 1;
            if (refusal) st.refusalEvents[refusal] = (st.refusalEvents[refusal] ?? 0) + 1;
            if (!done || (!committed && !refusal)) {
                st.broken += 1;
                this.record(step, start, { kind: 'error', code: 'STREAM_ENDED_WITHOUT_DONE' }, firstByteMs);
                throw new StepFailed(step);
            }
            if (refusal) {
                this.record(step, start, { kind: 'error', code: `STREAM_REFUSAL_${refusal}` }, firstByteMs);
                throw new StepFailed(step);
            }
            st.completed += 1;
            this.record(step, start, { kind: 'ok' }, firstByteMs);
            const r = round as { number: number; questions: RoundQuestion[] } | null;
            return { sessionId, roundNumber: r?.number ?? null, questions: r?.questions ?? [] };
        }
    }

    async signIn(): Promise<void> {
        const email = `load-${this.i}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}@example.test`;
        // Three requests, each a `sign-in` sample: the CSRF token, the test sign-in's callback (the account, its
        // workspace and data key on a first sign-in), and `/`, whose redirect names the new workspace.
        const csrf = (await this.call('sign-in', 'GET', '/api/auth/csrf')).json as { csrfToken?: string };
        if (!csrf?.csrfToken) throw new StepFailed('sign-in');
        await this.call('sign-in', 'POST', '/api/auth/callback/test-sign-in', undefined, {
            form: { csrfToken: csrf.csrfToken, email, name: `Load Author ${this.i}`, callbackUrl: new URL('/', this.c.o.target).toString(), json: 'true' },
        });
        const home = await this.call('sign-in', 'GET', '/', undefined, { manual: true });
        const slug = /\/w\/([a-z0-9-]+)/.exec(home.res.headers.get('location') ?? '')?.[1];
        if (!slug) throw new StepFailed('sign-in');
        this.slug = slug;
    }

    async walk(): Promise<void> {
        await this.signIn();
        const api = `/api/w/${this.slug}/books`;
        const book = (await this.call('create-book', 'POST', api, { title: `Load Book ${this.i}` })).json as { book: { id: string } };
        const b = `${api}/${book.book.id}`;
        const el = (await this.call('create-element', 'POST', `${b}/elements`, { kind: 'CHARACTER', name: `Mara Quell ${this.i}`, summary: 'A ferrywoman who never crosses at night.' })).json as {
            element: { id: string; versionNumber?: number };
        };
        await this.call('read-board', 'GET', `/w/${this.slug}/books/${book.book.id}`);
        await this.call('save-fields', 'PUT', `${b}/elements/${el.element.id}/fields`, {
            fields: [{ key: 'role', value: 'The ferry keeper of the drowned country.' }],
            baseVersion: el.element.versionNumber ?? 1,
        });

        const first = await this.stream('interview-stream', `${b}/interviews/stream`, { scope: 'ELEMENT', elementId: el.element.id });
        if (first.sessionId && first.roundNumber !== null) {
            for (const q of first.questions) await this.call('answer', 'POST', `${b}/interviews/${first.sessionId}/questions/${q.id}/answer`, answerBody(q));
            const closed = (await this.call('close-round', 'POST', `${b}/interviews/${first.sessionId}/rounds/${first.roundNumber}/close`, { skipUnanswered: true })).json as {
                interview?: { session?: { status?: string } };
            };
            const status = closed?.interview?.session?.status;
            // A session that still has something to ask (ACTIVE, or PAUSED and resumable) gets its next round.
            if (status === 'ACTIVE' || status === 'PAUSED') {
                const second = await this.stream('next-round-stream', `${b}/interviews/${first.sessionId}/rounds/stream`, {});
                for (const q of second.questions) await this.call('answer', 'POST', `${b}/interviews/${first.sessionId}/questions/${q.id}/answer`, answerBody(q));
            }
        }

        const chapter = (await this.call('create-chapter', 'POST', `${b}/manuscript/chapters`, { title: 'One' })).json as { id: string };
        const scene = (await this.call('create-scene', 'POST', `${b}/manuscript/scenes`, { chapterId: chapter.id })).json as { id: string };
        await this.call('save-scene-text', 'PUT', `${b}/manuscript/scenes/${scene.id}/text`, {
            html: '<p>Mara waited at the landing until the tide turned, and the ferry rocked against the posts.</p>',
            baseRevision: 0,
        });
        await this.call('search', 'POST', `${b}/search`, { q: 'ferry' });
    }
}

async function main(): Promise<void> {
    let o: HarnessOptions;
    try {
        o = parseHarnessArgs(process.argv.slice(2));
    } catch (err) {
        if (err instanceof HarnessArgsError) fail(err.message);
        throw err;
    }
    const refusal = targetRefusal(o.target, o.allowRemote);
    if (refusal) fail(`refusing the target (${refusal}): a loopback server by default, --allow-remote for another host, never the production host`);

    const agent = new Agent({ connections: Math.max(256, o.authors * 3), keepAliveTimeout: 30_000, headersTimeout: o.streamTimeoutMs, bodyTimeout: o.streamTimeoutMs });
    const ctx: Ctx = { o, agent, samples: [], streams: emptyStreamTally(), openStreams: { n: 0 } };

    const health = await undiciFetch(new URL('/api/health', o.target), { dispatcher: agent, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!health?.ok) fail(`the target answered no /api/health (${health ? health.status : 'unreachable'})`);
    await health.body?.cancel();

    const startedAt = new Date().toISOString();
    const t0 = performance.now();
    let completed = 0;
    const runs = Array.from({ length: o.authors }, async (_, i) => {
        await sleep(o.authors > 1 ? (o.rampMs * i) / (o.authors - 1) : 0);
        try {
            await new Author(ctx, i).walk();
            completed += 1;
        } catch (err) {
            if (!(err instanceof StepFailed)) ctx.samples.push({ step: 'sign-in', author: i, durationMs: 0, outcome: { kind: 'error', code: 'HARNESS_EXCEPTION' } });
        }
    });
    await Promise.all(runs);
    await agent.close();

    const report = buildReport({ options: o, startedAt, durationMs: performance.now() - t0, samples: ctx.samples, streams: ctx.streams, authorsCompleted: completed });
    if (o.out) writeFileSync(o.out, JSON.stringify(report, null, 2) + '\n');
    for (const line of summaryLines(report)) out(line);
    process.exit(report.problems.length ? 1 : 0);
}

void main();
