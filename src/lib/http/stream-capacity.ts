/**
 * How many streams may be open at once (Phase 2.H item 4; issue #36, item 3).
 *
 * Adapted from inflect-compliance's
 * `src/app-layer/ai/assistant/stream-capacity.ts` (see docs/carve-manifest.md):
 * keyed by workspace rather than tenant, the shutdown cut not carried.
 *
 * ═══ WHY A STREAM NEEDS ITS OWN BOUND ═══
 *
 * The mutation rate limit bounds REQUESTS per client address. A stream is a
 * different cost: it HOLDS a connection, and for an interview round a model
 * call, for its whole life, in the same Node process as every other route.
 * The round's GENERATING claim allows one generation per SESSION; nothing
 * else stopped one workspace opening a stream on every session it has (or
 * a research progress stream per run) and filling the process.
 *
 * Two bounds, because they fail differently: the per-workspace one stops one
 * author monopolising the process; the global one stops the sum of
 * well-behaved workspaces doing the same.
 *
 * ═══ IN-PROCESS, AND SAYING SO ═══
 *
 * The counters live in module scope, so they bound ONE Node process — which
 * is the resource being protected (this process's connections). On a second
 * web process each admits its own allowance; it is not a workspace-wide
 * quota across processes and must not be described as one. The upgrade path
 * is a shared counter (Redis), not a larger number here.
 *
 * A slot is taken BEFORE the stream's work starts and released exactly once
 * however it ends: the run settling, the client going away, the reader
 * cancelling, or a refusal before the stream opened. Cancellation therefore
 * frees the slot (2.H item 4), and `streamCapacitySnapshot` lets a test see it.
 */

/** Per workspace. An author has one interview page and a research page open at most, normally. */
export const MAX_STREAMS_PER_WORKSPACE = 4;

/**
 * Across all workspaces in this process. 128 by owner decision (2026-12-11, 7.H-b): it was 32. The load test
 * (`npm run load:http`, docs/operations/load-test.md) at 100 authors with the stubbed model answering at a real
 * model's 15 s left 21 of the 100 authors unserved at 32 (892 clean 429s, at most 32 streams open, nothing broken),
 * and passed at 128 (100 streams open at once, no refusal, the web process peaking near 950 MB resident on a
 * 4-vCPU Linux runner). A real round holds its slot about 30 s, so 100 authors streaming at once need about 100
 * slots. The load test must be run again on the Mac Mini before launch (the launch checklist's `load-test` RECORD).
 */
export const MAX_STREAMS_GLOBAL = 128;

/**
 * How many of those slots full workspace exports may hold at once in this process: 8, by owner decision (2026-12-19,
 * issue #125). An export costs about the memory of an interview round (about 2.5 MB at 150,000 words; 128 at once
 * peaked at 962 MB under the Mac Mini's 1,280 MB), but unlike a round, which waits on the model, it reads the database
 * page after page with no pause, so many at once hold the process's connection pool: beside 128 exports a plain read
 * waited 7.5 s at p95, beside 32 about 1.8 s, beside 8 about 0.3 s (docs/operations/load-test.md, "Exports"). An
 * export is still one of the `MAX_STREAMS_GLOBAL`, and of its workspace's `MAX_STREAMS_PER_WORKSPACE`.
 */
export const MAX_EXPORT_STREAMS_GLOBAL = 8;

/** What a slot is for: a stream an author watches (an interview round, a research run), or a workspace export. */
export type StreamKind = 'stream' | 'export';

/**
 * What a `STREAM_CAPACITY` 429 tells the client to wait, in seconds (`Retry-After`; owner decision 2026-12-11). A
 * slot frees when a round ends, and a full process at 128 slots of ~30 s rounds frees about four a second, so a few
 * seconds is long enough to find one and short enough that the author is not kept waiting past it. The interview
 * page retries after it, a bounded number of times (`src/components/interview/stream-retry.ts`).
 */
export const STREAM_RETRY_AFTER_SECONDS = 5;

const perWorkspace = new Map<string, number>();
let total = 0;
let exportsHeld = 0;

export type CapacityRefusal = 'WORKSPACE_AT_CAPACITY' | 'PROCESS_AT_CAPACITY' | 'EXPORTS_AT_CAPACITY';

export interface CapacityLease {
    /** Idempotent: the release paths overlap (an abort and the run's end), and a double decrement would leak capacity upward. */
    release(): void;
}

/**
 * Take a slot, or refuse naming the bound that is binding (one noisy
 * workspace, or a full process, need different operator actions). Refuses the
 * N+1 rather than degrading the N already open.
 */
export function acquireStreamSlot(workspaceId: string, kind: StreamKind = 'stream'): CapacityLease | CapacityRefusal {
    if (total >= MAX_STREAMS_GLOBAL) return 'PROCESS_AT_CAPACITY';
    if (kind === 'export' && exportsHeld >= MAX_EXPORT_STREAMS_GLOBAL) return 'EXPORTS_AT_CAPACITY';
    const held = perWorkspace.get(workspaceId) ?? 0;
    if (held >= MAX_STREAMS_PER_WORKSPACE) return 'WORKSPACE_AT_CAPACITY';
    perWorkspace.set(workspaceId, held + 1);
    total += 1;
    if (kind === 'export') exportsHeld += 1;
    let released = false;
    return {
        release: () => {
            if (released) return;
            released = true;
            total -= 1;
            if (kind === 'export') exportsHeld -= 1;
            const now = (perWorkspace.get(workspaceId) ?? 1) - 1;
            if (now <= 0) perWorkspace.delete(workspaceId);
            else perWorkspace.set(workspaceId, now);
        },
    };
}

/** For tests and diagnostics. Never used to make a decision. */
export function streamCapacitySnapshot(): { total: number; exports: number; workspaces: Record<string, number> } {
    return { total, exports: exportsHeld, workspaces: Object.fromEntries(perWorkspace) };
}

/** Test-only reset, so one suite's leaked slot cannot fail the next. */
export function __resetStreamCapacity(): void {
    perWorkspace.clear();
    total = 0;
    exportsHeld = 0;
}
