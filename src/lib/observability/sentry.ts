/**
 * Sentry error reporting — server side. A no-op unless SENTRY_DSN is set.
 *
 * SAFETY (roadmap rule 4 — author text never reaches an error sink):
 *   - the SDK's data collection is PINNED off in `init`, not inherited: a
 *     default the SDK may widen in a later major must not decide it;
 *   - `scrubEvent` (beforeSend) drops request bodies, cookies,
 *     authorization headers and the headers that carry author text, the user's IP address, and EVERY query string
 *     and fragment, of the request's URL and of each breadcrumb's (`redactUrl`;
 *     issue #29 item 1: a query carries what the person typed), and a
 *     breadcrumb's own `url.fragment` / `url.query` members (issue #43 item 9);
 *   - an error's message is reported only when it is our own (an AppError):
 *     `captureError` hands Sentry `toReportableError(error)`, and
 *     `scrubEvent` replaces every exception value whose type is a Prisma
 *     error, or whose original exception is not an AppError, with the
 *     withheld message — so an error Sentry's own instrumentation caught
 *     (not through `captureError`) is held to the same rule (`./safe-error`);
 *   - 4xx errors are not reported (`captureError`).
 *
 * THE SDK IS LOADED ONLY WHEN IT IS USED (Phase 0.H, issue #9). Importing
 * `@sentry/nextjs` is not free: at module load it takes an
 * `AsyncLocalStorage.snapshot()` for its id generator, an async resource that
 * lives as long as the process. Every module that can report an error (the
 * route wrapper, the job runner) imports this one, so a static import put that
 * resource into every test suite and every process with no DSN, where it can
 * never send anything (`jest --detectOpenHandles` named it). `initSentry`
 * imports the SDK when SENTRY_DSN is set and never otherwise; until it has,
 * every function here is the no-op it would be without a client.
 *
 * Adapted from inflect-compliance's `src/lib/observability/sentry.ts`.
 */

import type { ErrorEvent, EventHint } from '@sentry/nextjs';
import { env } from '@/env';
import { getRequestContext } from './context';
import { WITHHELD_MESSAGE, isPrismaErrorName, mayReportMessage, toReportableError } from './safe-error';

type SentrySdk = typeof import('@sentry/nextjs');

let initialized = false;
/** The SDK, once `initSentry` has loaded it (only with a DSN). */
let sdk: SentrySdk | null = null;

const IGNORED_ERROR_PATTERNS = ['NEXT_REDIRECT', 'NEXT_NOT_FOUND', 'DYNAMIC_SERVER_USAGE'];

/** What a URL's query string (and fragment) is replaced by in an error report. */
export const FILTERED_QUERY = '[Filtered]';

/**
 * A URL as an error report may carry it: the scheme, host and path, and NO
 * query string or fragment (issue #29 item 1). A query is where a request
 * carries what the person typed — the relation picker's server search sends
 * fragments of element names as `q` — so no parameter is kept: an allowlist
 * would be one more list to keep honest, and no report needs one. A query
 * that was there is shown as `?[Filtered]`, so a reader knows one was cut.
 */
export function redactUrl(url: string): string {
    const cut = url.search(/[?#]/);
    if (cut < 0) return url;
    const hadQuery = url[cut] === '?';
    return `${url.slice(0, cut)}${hadQuery ? `?${FILTERED_QUERY}` : ''}`;
}

/** Request headers that carry author text (a source upload's file name, Phase 4.0): never in a report. */
const AUTHOR_TEXT_HEADERS: ReadonlySet<string> = new Set(['x-source-filename']);

/** The breadcrumb data members that hold a URL (fetch and xhr `url`, navigation `from` and `to`, the semantic `url.full` and older `http.url`). */
const BREADCRUMB_URL_KEYS = ['url', 'from', 'to', 'url.full', 'http.url'] as const;

/**
 * The breadcrumb data members that hold a URL's fragment or query ON THEIR OWN (issue #43 item 9): the SDK's fetch
 * and http breadcrumbs carry `url.fragment` and `url.query` beside a `url` it has already stripped (older SDKs:
 * `http.fragment`, `http.query`). Dropped whole: a fragment is where an invitation or share link carries its token.
 */
const BREADCRUMB_URL_PART_KEYS: ReadonlySet<string> = new Set(['url.fragment', 'url.query', 'http.fragment', 'http.query']);

/**
 * The beforeSend hook. Exported so a test can feed it an event carrying every
 * kind of private data and assert none of it leaves.
 */
export function scrubEvent(event: ErrorEvent, hint?: EventHint): ErrorEvent | null {
    const error = hint?.originalException;
    if (error instanceof Error) {
        for (const pattern of IGNORED_ERROR_PATTERNS) {
            if (error.message.includes(pattern) || error.name.includes(pattern)) return null;
        }
    }

    if (event.request) {
        if (event.request.headers) {
            const headers = { ...event.request.headers };
            for (const name of Object.keys(headers)) {
                const lower = name.toLowerCase();
                if (lower === 'authorization' || lower === 'cookie' || lower === 'x-api-key' || AUTHOR_TEXT_HEADERS.has(lower)) delete headers[name];
            }
            event.request.headers = headers;
        }
        // Never a request body: it is where author text travels.
        if (event.request.data !== undefined) event.request.data = '[Filtered]';
        if (event.request.cookies) delete event.request.cookies;
        if (event.request.url) event.request.url = redactUrl(event.request.url);
        if (event.request.query_string) event.request.query_string = '[Filtered]';
    }

    if (event.user) delete event.user.ip_address;

    // An exception's value is its message. Only an AppError's may leave.
    const values = event.exception?.values;
    if (values) {
        // An AppError's own entry keeps its value; every other entry (a
        // non-AppError original, a linked `cause`, a Prisma type) does not.
        const own = mayReportMessage(error) ? error : undefined;
        for (const v of values) {
            const isOwn = own !== undefined && v.type === own.name && v.value === own.message;
            if (!isOwn || isPrismaErrorName(v.type)) v.value = WITHHELD_MESSAGE;
        }
    }

    if (event.breadcrumbs) {
        for (const crumb of event.breadcrumbs) {
            if (crumb.data) {
                for (const key of Object.keys(crumb.data)) if (BREADCRUMB_URL_PART_KEYS.has(key)) delete crumb.data[key];
            }
            for (const key of BREADCRUMB_URL_KEYS) {
                const value = crumb.data?.[key];
                if (typeof value === 'string') crumb.data![key] = redactUrl(value);
            }
            // A navigation or fetch breadcrumb may repeat its URL as its message.
            if (typeof crumb.message === 'string' && /^(?:https?:\/\/|\/)\S*$/.test(crumb.message)) crumb.message = redactUrl(crumb.message);
        }
    }
    return event;
}

/** Initialise Sentry once. A no-op without SENTRY_DSN, which never loads the SDK. */
export async function initSentry(): Promise<void> {
    if (initialized) return;
    initialized = true;
    const dsn = env.SENTRY_DSN;
    if (!dsn) return;

    const Sentry = await import('@sentry/nextjs');
    sdk = Sentry;
    Sentry.init({
        dsn,
        environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV,
        // Performance tracing is OpenTelemetry's job; Sentry is errors only.
        tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE ?? 0,
        // PINNED, not inherited — every category whose SDK default collects is
        // set off. `stackFrameVariables` matters most here: a throw inside code
        // holding an author's answer would put that answer in a frame local.
        dataCollection: {
            userInfo: false,
            cookies: false,
            httpHeaders: { request: false, response: false },
            httpBodies: [],
            urlQueryParams: false,
            graphQL: { document: false, variables: false },
            genAI: { inputs: false, outputs: false },
            databaseQueryData: false,
            stackFrameVariables: false,
        },
        beforeSend: scrubEvent,
        ignoreErrors: ['ResizeObserver loop', 'Non-Error exception captured'],
    });
}

/** @internal test-only: forget the SDK and allow `initSentry` again. */
export function _resetSentryForTests(): void {
    initialized = false;
    sdk = null;
}

/** True when this process has a live Sentry client. */
export function isSentryInitialized(): boolean {
    return sdk !== null && sdk.getClient() !== undefined;
}

/** Flush and close the client, bounded by `timeoutMs`. Never throws. */
export async function shutdownSentry(timeoutMs = 2_000): Promise<void> {
    const Sentry = sdk;
    if (!Sentry?.getClient()) return;
    await Promise.race([
        Sentry.close(timeoutMs).then(() => undefined, () => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs + 100).unref()),
    ]);
}

/**
 * Capture a server error with request correlation. 4xx is skipped: those are
 * the API refusing a request it was right to refuse. Returns the event id.
 */
export function captureError(
    error: unknown,
    extra?: { requestId?: string; route?: string; method?: string; status?: number; errorCode?: string },
): string | undefined {
    if (extra?.status && extra.status < 500) return undefined;
    const Sentry = sdk;
    if (!Sentry?.getClient()) return undefined;
    const ctx = getRequestContext();
    let eventId: string | undefined;
    Sentry.withScope((scope) => {
        scope.setTag('requestId', extra?.requestId || ctx?.requestId || 'unknown');
        const route = extra?.route || ctx?.route;
        if (route) scope.setTag('route', route);
        if (extra?.method) scope.setTag('method', extra.method);
        if (extra?.status) scope.setTag('statusCode', String(extra.status));
        if (extra?.errorCode) scope.setTag('errorCode', extra.errorCode);
        // Ids only: never an email or a name.
        if (ctx?.userId || ctx?.workspaceId) {
            scope.setUser({ id: ctx?.userId });
            if (ctx?.workspaceId) scope.setTag('workspaceId', ctx.workspaceId);
        }
        eventId = Sentry.captureException(toReportableError(error));
    });
    return eventId;
}
