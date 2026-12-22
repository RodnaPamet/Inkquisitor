/**
 * THE ONE SEAM TO GITHUB (owner decisions, 2026-12-17): the switch for the nightly Injection red-team workflow.
 *
 * `.github/workflows/injection-redteam.yml` runs on its schedule only while the repository variable
 * `INJECTION_REDTEAM_ENABLED` is exactly `true`. This module reads that variable, sets it (`true` / `false`), and
 * lists the workflow's newest runs, through GitHub's REST API with a fine-grained token
 * (`GITHUB_OPERATIONS_TOKEN`: this repository only, Variables read and write, Actions read).
 *
 *   - THE REPOSITORY AND THE HOST ARE CODE CONSTANTS (`OPERATIONS_REPOSITORY`, `GITHUB_API_ORIGIN`): never env,
 *     never request-derived, so nobody who can write a setting or a request can point the token elsewhere.
 *   - EVERY CALL IS BOUNDED: a deadline (`GITHUB_TIMEOUT_MS`), no redirect followed, a response read to at most
 *     `GITHUB_RESPONSE_MAX_BYTES` and cancelled past it, and every answer validated before it is used.
 *   - THE TOKEN IS NEVER IN AN ERROR, A LOG OR A RESULT: a failure is `GithubOperationsError` carrying a code and an
 *     HTTP status only (`TOKEN_NOT_CONFIGURED`, `GITHUB_UNAUTHORIZED`, `GITHUB_FORBIDDEN`, `GITHUB_UNAVAILABLE`).
 *   - A RUN'S LINK is returned only when it is a page of THIS repository on https://github.com (`safeRunUrl`).
 *
 * Pure but for the `fetch` it is handed (the tests hand it a fake; nothing in a test reaches GitHub).
 */
import { z } from 'zod';
import type { OperationsFailure, WorkflowRunView } from './view';

export const OPERATIONS_REPOSITORY = { owner: 'RodnaPamet', repo: 'Inkquisitor' } as const;
export const GITHUB_API_ORIGIN = 'https://api.github.com';
export const GITHUB_WEB_ORIGIN = 'https://github.com';
export const INJECTION_REDTEAM_VARIABLE = 'INJECTION_REDTEAM_ENABLED';
export const INJECTION_REDTEAM_WORKFLOW = 'injection-redteam.yml';
export const GITHUB_TIMEOUT_MS = 10_000;
export const GITHUB_RESPONSE_MAX_BYTES = 512 * 1024;
export const RUNS_SHOWN = 5;
/** A generic client name: no person, address or deployment in it. */
export const GITHUB_USER_AGENT = 'Inkquisitor-Operations';

export class GithubOperationsError extends Error {
    constructor(
        readonly code: OperationsFailure,
        readonly httpStatus: number | null = null,
    ) {
        super(`GitHub operations failed: ${code}${httpStatus === null ? '' : ` (HTTP ${httpStatus})`}`);
        this.name = 'GithubOperationsError';
    }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface VariableState {
    /** True only while the variable's value is exactly `true`. */
    enabled: boolean;
    /** Whether the variable exists (a set PATCHes it; an absent one is POSTed). */
    exists: boolean;
}

export interface GithubOperations {
    readVariable(): Promise<VariableState>;
    /** Sets the variable to `true` / `false`; `exists` says whether to PATCH or to POST. */
    writeVariable(enabled: boolean, exists: boolean): Promise<void>;
    listRuns(): Promise<WorkflowRunView[]>;
}

const repoPath = `/repos/${OPERATIONS_REPOSITORY.owner}/${OPERATIONS_REPOSITORY.repo}`;
const URLS = {
    variable: `${GITHUB_API_ORIGIN}${repoPath}/actions/variables/${INJECTION_REDTEAM_VARIABLE}`,
    variables: `${GITHUB_API_ORIGIN}${repoPath}/actions/variables`,
    /** The repository's variables, one at most: answered only to a token that can read them (`readVariable`). */
    variablesProbe: `${GITHUB_API_ORIGIN}${repoPath}/actions/variables?per_page=1`,
    runs: `${GITHUB_API_ORIGIN}${repoPath}/actions/workflows/${INJECTION_REDTEAM_WORKFLOW}/runs?per_page=${RUNS_SHOWN}`,
} as const;

/** A run's page, only when it is this repository's on github.com; anything else is null. */
export function safeRunUrl(raw: unknown): string | null {
    if (typeof raw !== 'string' || raw.length > 500) return null;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    if (url.origin !== GITHUB_WEB_ORIGIN || url.username || url.password || url.port) return null;
    const prefix = `/${OPERATIONS_REPOSITORY.owner}/${OPERATIONS_REPOSITORY.repo}/`;
    if (!url.pathname.startsWith(prefix)) return null;
    return url.href;
}

const word = z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .nullable()
    .catch(null);

const RunSchema = z.object({
    event: z.string().regex(/^[a-z_]{1,40}$/).catch('other'),
    status: word,
    conclusion: word,
    created_at: z.string().refine((s) => s.length <= 40 && !Number.isNaN(Date.parse(s))),
    html_url: z.unknown(),
});
const RunsSchema = z.object({ workflow_runs: z.array(z.unknown()).max(100) });
const VariableSchema = z.object({ name: z.string(), value: z.string().max(1000) });

function failureOf(res: Response): GithubOperationsError {
    if (res.status === 401) return new GithubOperationsError('GITHUB_UNAUTHORIZED', 401);
    // A rate limit answers 403 (or 429) with no requests left, or the secondary limit with `retry-after`: that is
    // GitHub being unavailable to us for a while, not a refusal of the token.
    const rateLimited = res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('retry-after') !== null;
    if ((res.status === 403 || res.status === 429) && rateLimited) return new GithubOperationsError('GITHUB_UNAVAILABLE', res.status);
    if (res.status === 403) return new GithubOperationsError('GITHUB_FORBIDDEN', 403);
    // A fine-grained token without access to the repository is answered 404, like a repository that is not there.
    if (res.status === 404) return new GithubOperationsError('GITHUB_FORBIDDEN', 404);
    return new GithubOperationsError('GITHUB_UNAVAILABLE', res.status);
}

/**
 * The body as text, read to at most `GITHUB_RESPONSE_MAX_BYTES`. Anything that goes wrong while reading it — the
 * deadline firing after the headers arrived, a dropped socket, a body past the bound — is `GITHUB_UNAVAILABLE` with
 * the status and NO cause (a raw stream error would reach the route as a 500, and its message is not ours to quote).
 */
async function boundedText(res: Response): Promise<string> {
    const unavailable = () => new GithubOperationsError('GITHUB_UNAVAILABLE', res.status);
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > GITHUB_RESPONSE_MAX_BYTES) {
        await res.body?.cancel().catch(() => undefined);
        throw unavailable();
    }
    if (!res.body) return '';
    let reader: ReadableStreamDefaultReader<Uint8Array>;
    try {
        reader = res.body.getReader();
    } catch {
        throw unavailable();
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > GITHUB_RESPONSE_MAX_BYTES) {
                await reader.cancel().catch(() => undefined);
                throw unavailable();
            }
            chunks.push(value);
        }
        return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))).toString('utf8');
    } catch {
        await reader.cancel().catch(() => undefined);
        throw unavailable();
    } finally {
        try {
            reader.releaseLock();
        } catch {
            // Already released by the cancel: nothing to do.
        }
    }
}

async function boundedJson(res: Response): Promise<unknown> {
    const text = await boundedText(res);
    try {
        return JSON.parse(text) as unknown;
    } catch {
        throw new GithubOperationsError('GITHUB_UNAVAILABLE', res.status);
    }
}

async function discard(res: Response): Promise<void> {
    try {
        await res.body?.cancel();
    } catch {
        // A body that failed while being discarded changes nothing: its status has been read.
    }
}

/**
 * The client, over a token and a fetch. A missing token is refused before anything is sent
 * (`TOKEN_NOT_CONFIGURED`).
 */
export function createGithubOperations(token: string | undefined, fetchImpl: FetchLike = (input, init) => fetch(input, init)): GithubOperations {
    async function send(url: string, method: 'GET' | 'POST' | 'PATCH', body?: unknown): Promise<Response> {
        if (!token) throw new GithubOperationsError('TOKEN_NOT_CONFIGURED');
        const headers: Record<string, string> = {
            authorization: `Bearer ${token}`,
            accept: 'application/vnd.github+json',
            'x-github-api-version': '2022-11-28',
            'user-agent': GITHUB_USER_AGENT,
        };
        if (body !== undefined) headers['content-type'] = 'application/json';
        try {
            return await fetchImpl(url, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                redirect: 'error',
                cache: 'no-store',
                signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
            });
        } catch {
            // A network failure, a timeout or a redirect: the cause is never quoted (it could carry the request).
            throw new GithubOperationsError('GITHUB_UNAVAILABLE');
        }
    }

    return {
        async readVariable() {
            const res = await send(URLS.variable, 'GET');
            if (res.status === 404) {
                await discard(res);
                // A 404 is ALSO how GitHub answers a token that cannot reach the repository (`failureOf`), so it is
                // read as "absent, off" only once the repository's variables answer this token. Anything else is
                // that failure: never an Off that is not true, or a switch-off that "succeeds" writing nothing.
                const probe = await send(URLS.variablesProbe, 'GET');
                await discard(probe);
                if (!probe.ok) throw failureOf(probe);
                return { enabled: false, exists: false };
            }
            if (!res.ok) {
                await discard(res);
                throw failureOf(res);
            }
            const parsed = VariableSchema.safeParse(await boundedJson(res));
            if (!parsed.success) throw new GithubOperationsError('GITHUB_UNAVAILABLE', res.status);
            // Exactly as the workflow compares it (`[ "$ENABLED" != "true" ]`): `true ` or `TRUE` is off.
            return { enabled: parsed.data.value === 'true', exists: true };
        },

        async writeVariable(enabled, exists) {
            const value = enabled ? 'true' : 'false';
            if (!exists) {
                const created = await send(URLS.variables, 'POST', { name: INJECTION_REDTEAM_VARIABLE, value });
                await discard(created);
                if (created.ok) return;
                // Created meanwhile by someone else: set it instead.
                if (created.status !== 409) throw failureOf(created);
            }
            const res = await send(URLS.variable, 'PATCH', { name: INJECTION_REDTEAM_VARIABLE, value });
            await discard(res);
            if (!res.ok) throw failureOf(res);
        },

        async listRuns() {
            const res = await send(URLS.runs, 'GET');
            if (!res.ok) {
                await discard(res);
                throw failureOf(res);
            }
            const parsed = RunsSchema.safeParse(await boundedJson(res));
            if (!parsed.success) throw new GithubOperationsError('GITHUB_UNAVAILABLE', res.status);
            const runs: WorkflowRunView[] = [];
            for (const raw of parsed.data.workflow_runs) {
                const run = RunSchema.safeParse(raw);
                if (!run.success) continue;
                runs.push({
                    event: run.data.event,
                    status: run.data.status,
                    conclusion: run.data.conclusion,
                    createdAt: new Date(run.data.created_at).toISOString(),
                    htmlUrl: safeRunUrl(run.data.html_url),
                });
                if (runs.length === RUNS_SHOWN) break;
            }
            return runs;
        },
    };
}
