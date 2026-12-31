import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { ForbiddenError, RateLimitedError, toApiErrorResponse } from './types';
import { authSecret } from '@/lib/auth/auth-secret';
import { publicBaseUrl } from '@/lib/http/public-base-url';
import { CROSS_ORIGIN_ALLOWED, CROSS_ORIGIN_REFUSED, HOST_REFUSED, isCrossOriginMutation, isForeignHost } from '@/lib/security/same-origin';
import { capabilities } from '@/lib/edition';
import { runWithRequestContext } from '@/lib/observability/context';
import { logger, extractErrorMeta } from '@/lib/observability/logger';
import { getTracer } from '@/lib/observability/tracing';
import { recordRequestMetrics, recordRequestError } from '@/lib/observability/metrics';
import { captureError } from '@/lib/observability/sentry';
import { safeErrorMessage, toReportableError } from '@/lib/observability/safe-error';
import { SpanStatusCode } from '@opentelemetry/api';
import {
    enforceRateLimit,
    isRateLimitBypassed,
    API_MUTATION_LIMIT,
    type RateLimitScope,
} from '@/lib/security/rate-limit-middleware';
import type { RateLimitConfig } from '@/lib/security/rate-limit';

/**
 * Every route handler is wrapped in `withApiErrorHandling`. Lifted from
 * inflect-compliance's `src/lib/errors/api.ts` (see docs/carve-manifest.md):
 * the API-version header is not carried.
 *
 * WHAT IS NEVER LOGGED (roadmap rule 4): the request body. The lines below
 * carry method, route, status, duration and an error's name and message —
 * nothing the handler read from the request. Only an AppError's message is
 * reported (usecases throw messages that describe, never quote); any other
 * error — a Prisma validation error renders the failed call's arguments —
 * reaches the log, the span and Sentry as its name, code and stack frames
 * only (`@/lib/observability/safe-error`).
 */

/**
 * The request's id: the one the proxy stamped (or, on an upload route, which the proxy does not run for, the caller's
 * own: owner decision 10) when it has the safe shape, else a new one. The wrapper SUPPLIES it either way: it is on the
 * response, on every log line and span of the request, and the route's context reads it (`src/app-layer/context.ts`).
 */
const REQUEST_ID_SHAPE = /^[A-Za-z0-9._:-]{1,128}$/;
/**
 * A 429's `Retry-After`, in whole seconds (at least 1), from what the refusal says about when to come back:
 * `details.retryAfterSeconds` (a stream slot, 7.H-b) or `details.retryAfterMs` (the model-call minute). Any other
 * error, or a 429 that names no wait, carries no header: a client never reads one where nothing was decided.
 */
export function retryAfterSecondsOf(error: unknown): number | null {
    if (!(error instanceof RateLimitedError)) return null;
    const details = error.details as { retryAfterSeconds?: unknown; retryAfterMs?: unknown } | null | undefined;
    const seconds =
        typeof details?.retryAfterSeconds === 'number'
            ? details.retryAfterSeconds
            : typeof details?.retryAfterMs === 'number'
              ? details.retryAfterMs / 1000
              : null;
    if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return null;
    return Math.max(1, Math.ceil(seconds));
}

function resolveRequestId(header: string | null): string {
    return header && REQUEST_ID_SHAPE.test(header) ? header : crypto.randomUUID();
}



// ─── Rate-limit options for the shared wrapper ───────────────────────
//
// Mutation methods (POST/PUT/DELETE/PATCH) are rate-limited by default
// using API_MUTATION_LIMIT. Routes that need a stricter or looser
// policy pass an options object; routes that need to opt out entirely
// (webhook receivers, health checks — almost always already not using
// this wrapper anyway) pass `rateLimit: false`.

const MUTATION_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);

export interface ApiWrapperOptions {
    /**
     * Rate-limit policy for this route.
     *   - omitted          → default API_MUTATION_LIMIT on mutation methods, keyed on (client address, signed-in user)
     *   - `false`          → skip rate limiting entirely for this route
     *   - `{ ... }`        → custom config/scope; `getUserId` replaces the session's user as the key's actor
     *                        (`() => null` keys on the address alone)
     */
    rateLimit?: false | {
        config?: RateLimitConfig;
        scope?: string;
        getUserId?: (
            req: NextRequest,
        ) => string | null | undefined | Promise<string | null | undefined>;
    };
    /**
     * `CROSS_ORIGIN_ALLOWED` (`@/lib/security/same-origin`) for a route that must be called from another site (a
     * provider's webhook, a mail client's one-click unsubscribe, NextAuth's own endpoints): it skips the cross-origin
     * check on state-changing requests (audit A-123). A symbol compared by identity, so nothing spelt (a string, a
     * built key, a `JSON.parse` result) turns the check off (fs review, tests-4). Each module that imports it is listed
     * with its reason in tests/guards/cross-origin-exemptions.test.ts.
     */
    crossOrigin?: typeof CROSS_ORIGIN_ALLOWED;
}

/**
 * The signed-in user a request's session cookie names, for the mutation budget's key only (audit A-79): every
 * signed-in person behind one address gets their own budget, as the read tier's key does. The proxy reads the same
 * token the same way; a cookie that does not decode is no user (the anonymous, per-address bucket). Authorization is
 * never decided here: the route's own context builder verifies the session against the database.
 */
async function sessionUserId(req: NextRequest): Promise<string | null> {
    const token = await getToken({ req, secret: authSecret() });
    return typeof token?.userId === 'string' ? token.userId : null;
}

async function resolveRateLimitScope(
    req: NextRequest,
    options: ApiWrapperOptions['rateLimit'],
): Promise<RateLimitScope | null> {
    if (options === false) return null;
    if (!MUTATION_METHODS.has(req.method)) return null;
    if (isRateLimitBypassed()) return null;

    const config = options?.config ?? API_MUTATION_LIMIT;
    const scope = options?.scope ?? 'api-mutation';
    let userId: string | null | undefined;
    try {
        userId = options?.getUserId ? await options.getUserId(req) : await sessionUserId(req);
    } catch {
        userId = null;
    }
    return { scope, config, userId: userId ?? null };
}

/**
 * Next 16 calls a dynamic route's handler with `{ params: Promise<P> }`; a
 * handler types `params` as a Promise and awaits it. The wrapper forwards the
 * context untouched.
 */
type ApiRouteHandler<Context> = (req: NextRequest, ctx: Context) => Promise<NextResponse | Response>;

/**
 * High-Order Wrapper for all app/api routes.
 *
 * Catch all throws (ZodError, AppError, primitive errors) and shapes them
 * into standardized ApiErrorResponse JSON payloads.
 *
 * Also provides:
 * - x-request-id for correlation tracking, supplied when the request carries
 *   none (an upload route, which the proxy does not run for)
 * - Observability request context (AsyncLocalStorage)
 * - Structured request lifecycle logs (start/end/error) via Pino
 * - OpenTelemetry root span (api.request) with HTTP attributes
 * - Request metrics (count, duration, errors)
 * - **The cross-origin check:** a POST/PUT/DELETE/PATCH a browser sent from
 *   another origin is refused 403 `CROSS_ORIGIN_REFUSED`
 *   (`@/lib/security/same-origin`); `{ crossOrigin: CROSS_ORIGIN_ALLOWED }`
 *   opts a route that must be called cross-site out.
 * - **Rate limiting (the mutation tier):** POST/PUT/DELETE/PATCH default
 *   to API_MUTATION_LIMIT per (client address, signed-in user). Pass
 *   `{ rateLimit: { config, scope } }` for a stricter preset (LOGIN_LIMIT,
 *   EMAIL_DISPATCH_LIMIT), or `{ rateLimit: false }` to opt out.
 */
export function withApiErrorHandling<Context = unknown>(
    handler: (req: NextRequest, ctx: Context) => Promise<NextResponse | Response> | NextResponse | Response,
    options: ApiWrapperOptions = {},
): ApiRouteHandler<Context> {
    const impl = async (
        req: NextRequest,
        ctxIn: unknown,
    ): Promise<NextResponse | Response> => {
        const ctx = ctxIn as Context;
        const requestId = resolveRequestId(req.headers.get('x-request-id'));
        const route = req.nextUrl.pathname;
        const method = req.method;
        const startTime = performance.now();

        // Run the entire request inside an observability context so that
        // any downstream code can access requestId/route via getRequestContext().
        // workspaceId and userId are enriched later by Phase 0.3's context builder.
        return runWithRequestContext(
            { requestId, route, startTime },
            async () => {
                // ── OTel root span ──
                const tracer = getTracer();
                return tracer.startActiveSpan('api.request', async (span) => {
                    span.setAttributes({
                        'http.method': method,
                        'http.route': route,
                        'app.requestId': requestId,
                    });

                    // ── Request started ──
                    logger.info('request started', { component: 'api', method });

                    try {
                        // ── The server's own host (14.H, H1): on the author's computer, a page another site serves under its own name ──
                        if (capabilities().ownHostOnly && isForeignHost(req, () => new URL(publicBaseUrl(req)).origin)) {
                            throw new ForbiddenError('Requests must name this server.', { reason: HOST_REFUSED });
                        }
                        // ── Cross-origin check (A-123): before the budget, so a forged request spends nobody's ──
                        if (options.crossOrigin !== CROSS_ORIGIN_ALLOWED && isCrossOriginMutation(req, () => new URL(publicBaseUrl(req)).origin)) {
                            throw new ForbiddenError('Cross-origin requests are not accepted.', { reason: CROSS_ORIGIN_REFUSED });
                        }

                        // ── Rate-limit check (mutation tier) ──
                        const rateScope = await resolveRateLimitScope(req, options.rateLimit);
                        if (rateScope) {
                            const { response: rateBlocked } = enforceRateLimit(
                                req,
                                rateScope,
                            );
                            if (rateBlocked) {
                                const durationMs = Math.round(
                                    performance.now() - startTime,
                                );
                                span.setAttributes({
                                    'http.status_code': 429,
                                    'rate_limit.scope': rateScope.scope,
                                });
                                span.setStatus({ code: SpanStatusCode.OK });
                                recordRequestMetrics({
                                    method,
                                    route,
                                    status: 429,
                                    durationMs,
                                });
                                logger.warn('request rate-limited', {
                                    component: 'api',
                                    method,
                                    scope: rateScope.scope,
                                    durationMs,
                                });
                                rateBlocked.headers.set('x-request-id', requestId);
                                return rateBlocked;
                            }
                        }

                        // Execute the original handler
                        const response = await handler(req, ctx);

                        const status = response.status;
                        const durationMs = Math.round(performance.now() - startTime);

                        // ── Span + metrics ──
                        span.setAttributes({ 'http.status_code': status });
                        span.setStatus({ code: SpanStatusCode.OK });
                        recordRequestMetrics({ method, route, status, durationMs });

                        // ── Request completed ──
                        logger.info('request completed', {
                            component: 'api',
                            method,
                            status,
                            durationMs,
                        });

                        // Apply the request id to the response.
                        if (response instanceof NextResponse) {
                            response.headers.set('x-request-id', requestId);
                        } else if (response instanceof Response) {
                            // clone and append headers if plain standard Response
                            const newHeaders = new Headers(response.headers);
                            newHeaders.set('x-request-id', requestId);
                            return new Response(response.body, {
                                status: response.status,
                                statusText: response.statusText,
                                headers: newHeaders
                            });
                        }

                        return response;

                    } catch (error) {
                        // Unhandled throw! Map it.
                        const { payload, status } = toApiErrorResponse(error, requestId);
                        const durationMs = Math.round(performance.now() - startTime);

                        // ── Span error ──
                        span.setAttributes({ 'http.status_code': status });
                        span.setStatus({
                            code: SpanStatusCode.ERROR,
                            message: safeErrorMessage(error),
                        });
                        span.recordException(toReportableError(error));

                        // ── Metrics ──
                        recordRequestMetrics({ method, route, status, durationMs });
                        recordRequestError({ method, route, errorCode: payload.error.code });

                        // ── Sentry error capture (5xx only — skips 4xx) ──
                        captureError(error, {
                            requestId,
                            route,
                            method,
                            status,
                            errorCode: payload.error.code,
                        });

                        // ── Request failed ──
                        // A 4xx is the API refusing a request it was right to
                        // refuse (bad input, no session, no permission, absent
                        // row), so it is a warning. Only a 5xx is the server
                        // failing, and only that is an error. The request-error
                        // metric above still counts every failure.
                        const logFailure = status >= 500 ? logger.error : logger.warn;
                        logFailure(`request failed ${status} ${method} ${route}`, {
                            component: 'api',
                            method,
                            status,
                            durationMs,
                            errorCode: payload.error.code,
                            error: extractErrorMeta(error),
                        });

                        const retryAfter = retryAfterSecondsOf(error);
                        return NextResponse.json(payload, {
                            status,
                            headers: {
                                'x-request-id': requestId,
                                'Cache-Control': 'no-store, max-age=0',
                                ...(retryAfter === null ? {} : { 'Retry-After': String(retryAfter) }),
                            }
                        });
                    } finally {
                        span.end();
                    }
                });
            },
        );
    };
    return impl as ApiRouteHandler<Context>;
}

