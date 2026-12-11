/**
 * When the interview page tries a refused stream again (7.H-b; owner decision 2026-12-11). Pure, so the rule is
 * tested without a server or a clock.
 *
 * ONLY `STREAM_CAPACITY` is retried: every stream slot of the process, or the workspace's own four, is held, and a
 * slot frees as soon as a round ends. Nothing else a stream route refuses goes away by waiting a few seconds (a
 * budget, a ceiling, a pack, the model's minute — that one the author is told about, and decides), so nothing else is
 * tried again: a retry of a refusal is a second request the author did not make.
 *
 * The wait honours the server's `Retry-After` and never comes back sooner, backs off (doubling) and is capped, and the
 * jitter goes on AFTER the cap, so the authors refused together do not all come back in the same second even once
 * their waits have all reached it. The number of tries
 * is bounded; after the last, the page shows the refusal in words, as it did before.
 */

/** How many times a refused stream is tried again before the page gives up and says so. */
export const STREAM_CAPACITY_RETRIES_MAX = 5;

/** The cap on one wait before its jitter, whatever the server or the back-off says. */
export const STREAM_RETRY_DELAY_MAX_MS = 30_000;

/** The jitter: up to this share of the wait, added after the cap. */
export const STREAM_RETRY_JITTER = 0.2;

/** The longest one wait can be: the cap and its whole jitter. */
export const STREAM_RETRY_DELAY_CEILING_MS = Math.round(STREAM_RETRY_DELAY_MAX_MS * (1 + STREAM_RETRY_JITTER));

/** The wait when the server named none (a refusal from a server older than 7.H-b). */
export const STREAM_RETRY_DEFAULT_MS = 5_000;

/** The only refusal tried again. */
export const RETRIED_REFUSAL = 'STREAM_CAPACITY';

/** `Retry-After` as milliseconds: whole seconds only (the server sends no date); anything else is "not said". */
export function retryAfterMsOf(header: string | null): number | null {
    if (header === null || !/^\d{1,5}$/.test(header.trim())) return null;
    return Number(header.trim()) * 1000;
}

/** Whether a refused start or round is tried again: a 429 naming `STREAM_CAPACITY`, while tries remain. */
export function shouldRetryStream(status: number, reason: string | null, retriesSoFar: number): boolean {
    return status === 429 && reason === RETRIED_REFUSAL && retriesSoFar < STREAM_CAPACITY_RETRIES_MAX;
}

/**
 * How long to wait before retry number `attempt` (1-based): the server's wait (or the default), doubled for each
 * retry before it, capped at `STREAM_RETRY_DELAY_MAX_MS`, then up to `STREAM_RETRY_JITTER` more at random (so at
 * most `STREAM_RETRY_DELAY_CEILING_MS`). Never less than the server asked, unless that is itself past the cap.
 */
export function capacityRetryDelayMs(attempt: number, retryAfterMs: number | null, random: () => number = Math.random): number {
    const base = Math.max(1_000, retryAfterMs ?? STREAM_RETRY_DEFAULT_MS);
    const capped = Math.min(STREAM_RETRY_DELAY_MAX_MS, base * 2 ** Math.max(0, attempt - 1));
    return Math.round(capped * (1 + STREAM_RETRY_JITTER * Math.min(1, Math.max(0, random()))));
}
