/**
 * WHO MAY SEND A FILE TO BE READ, AND HOW MANY AT ONCE (the A-40 review and its second round). A source upload, a
 * research attachment and a manuscript import are read in the web process, and an upload holds its bytes (up to
 * `SOURCE_UPLOAD_MAX_BYTES`) until the end of its read: while it is virus-scanned, while it waits for a reader and while
 * it is read. Nothing bounded those before the reader's own slot, so the web container's memory budget could not count
 * them (src/lib/launch/web-memory-budget.ts).
 *
 * So every such upload is ADMITTED before its route reads its body (`withSourceUpload`, the only way a route reads one:
 * tests/unit/sources/upload-admission.test.ts holds every route to it), and holds its admission until its usecase is
 * done:
 *
 *   per workspace   at most `UPLOADS_PER_WORKSPACE_MAX` (one) at once, as the stream slots share a workspace: one
 *                   account sending slow uploads holds at most one place, never every author's (the review's probe: a
 *                   Markdown import refused behind five DOCX reads one account held)
 *   per process     at most `UPLOADS_IN_FLIGHT_MAX` at once, and at most `UPLOAD_MEMORY_MAX_BYTES` charged in all: each
 *                   upload is charged `UPLOAD_COPIES` times its declared size (the bound, when it declares none), which
 *                   is what the memory budget counts
 *   small uploads   beside those, a RESERVE no larger upload can take (the third round): an upload declaring at most
 *                   `SMALL_UPLOAD_MAX_BYTES` (a Markdown or text manuscript, a research note) is admitted against
 *                   `SMALL_UPLOADS_RESERVED` places and `SMALL_UPLOAD_RESERVE_BYTES` of their own first, and against the
 *                   main bounds only when the reserve is full. Before it, two accounts each re-sending a slow 20 MiB
 *                   upload held the whole 80 MiB, and every other upload in the process was refused behind them, a
 *                   ten-byte Markdown import included; four accounts sending slow uploads of a few MiB did the same with
 *                   the four places
 *
 * Past every bound open to it, the upload is refused at once, unread by the route: a 429 `SOURCE_READER_BUSY` with
 * `Retry-After`, as the reader's own queue refuses. The readers' pools are behind this (`parse-worker.ts`): one PDF, DOCX
 * or EPUB read at a time with `PARSE_WAITING_MAX` waiting, and plain text and Markdown reads in a small pool of their
 * own, so a text read finds a place while the worker's queue is full, and a small one finds an admission while larger
 * uploads hold the memory. Per process, like the stream slots: the web tier is one process a container.
 *
 * WHAT COMES BEFORE THIS (owner decision 10). Every route that calls this is outside the proxy's matcher (src/proxy.ts),
 * so Next does NOT gather the body before the route runs: under `next start` it copies the body of every non-GET request
 * its proxy runs for, holding all of it until it has arrived (next.config.mjs), and before decision 10 it did so for
 * these routes too, so an upload was in memory before it was admitted and a refused one held it until its request
 * ended. Now an upload is admitted before its first byte is read, and a refused one is never read: Node discards the
 * rest of its body as it arrives. tests/unit/platform/proxy-body-clone.test.ts and tests/e2e/large-upload.spec.ts hold
 * it.
 *
 * HOW LONG AN UPLOAD MAY HOLD ITS ADMISSION WHILE ITS BODY ARRIVES (the final review and its repair). Being admitted
 * before the first byte, an upload would otherwise hold its places and its charge for as long as its sender took: two
 * accounts sending a declared 20 MiB a byte every few seconds held the whole 80 MiB until Node's five-minute request
 * timeout, renewed by sending again. So the body must keep a PACE (`uploadReadPace`, `readBoundedBytes`'s `pace`):
 *
 *   a floor        after a grace of `UPLOAD_READ_GRACE_MS`, the bytes read must keep up with a rate counted from
 *                  admission (bytes sent early are credit for a later stall): at least `UPLOAD_MIN_BYTES_PER_SECOND`
 *   a ceiling      and the whole body must be in within `UPLOAD_READ_MAX_MS` of admission, well under Node's request
 *                  timeout: the rate is raised for a large upload to the one that has its declared size in by then (a
 *                  20 MiB upload needs about 186 KiB a second, 1.5 megabits), so an upload's charge is held for long
 *                  only by sending it. Before the ceiling (the repair) a declared 20 MiB sent at the floor took longer
 *                  than Node's timeout to arrive, so two accounts sending 64 KiB a second each held the 80 MiB for five
 *                  minutes a request, never refused
 *   a cool-down    a workspace whose upload was refused for falling behind is refused its next upload at once, unread
 *                  (a 429 `UPLOAD_TOO_SLOW` with `Retry-After`), for `UPLOAD_SLOW_COOLDOWN_MS`, and for the rest of
 *                  `UPLOAD_SLOW_MEMORY_MS` its uploads have only `UPLOAD_READ_GRACE_AFTER_SLOW_MS` of grace, so sending
 *                  again does not buy the grace back: a sender that sends nothing holds an admission for about a second
 *                  in every eleven. Before the cool-down a re-send every second (inside the mutation tier) held it
 *                  nearly all the time
 *
 * A body that falls behind, or has not ended by the ceiling, is refused 400 `UPLOAD_TOO_SLOW`, the rest of it left unread
 * and its admission given back at once.
 */
import { bodyTooLarge, readBoundedBytes, type BodyPace } from '@/lib/http/bounded-body';
import { RateLimitedError, ValidationError } from '@/lib/errors/types';
import { TEXT_READS_MAX } from './parse-worker';
import { SOURCE_UPLOAD_MAX_BYTES } from './vocabulary';

/** Uploads one workspace may have in flight at once. */
export const UPLOADS_PER_WORKSPACE_MAX = 1;
/**
 * Uploads in flight in the process at once against the main bounds, every workspace's together: the worker's pool (one
 * running, two waiting, `parse-worker.ts`) and one more. The small-upload reserve's places are beside these.
 */
export const UPLOADS_IN_FLIGHT_MAX = 4;
/**
 * How many copies of an upload's bytes the web process holds while the upload is read in: the one buffer
 * `readBoundedBytes` copies the body into, and the chunks it arrived in. Each chunk is let go as it is copied, but only
 * the collector frees it, so both are counted until the read is done. (Next's proxy copy, which this once counted, no
 * longer precedes an upload: the upload routes are outside the proxy, owner decision 10.)
 */
export const UPLOAD_COPIES = 2;
/**
 * The memory the uploads charged against the main bounds may hold at once: two uploads at `SOURCE_UPLOAD_MAX_BYTES`, each
 * held `UPLOAD_COPIES` times (80 MiB), or more smaller ones up to `UPLOADS_IN_FLIGHT_MAX`. The reserve's is beside it
 * (`UPLOAD_MEMORY_IN_ALL_BYTES` is the two together, what the memory budget counts).
 */
export const UPLOAD_MEMORY_MAX_BYTES = 2 * UPLOAD_COPIES * SOURCE_UPLOAD_MAX_BYTES;
/**
 * The largest upload the small-upload reserve admits, by its declared size: a 150,000-word Markdown manuscript is about
 * 0.9 MB, and a research note's text is at most 1 MiB (`TEXT_SOURCE_UPLOAD_MAX_BYTES`). An upload that declares no size
 * is charged at the bound and is never small.
 */
export const SMALL_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
/** Small uploads the reserve holds at once: as many as the text readers' own pool runs (`TEXT_READS_MAX`). */
export const SMALL_UPLOADS_RESERVED = TEXT_READS_MAX;
/**
 * The reserve's memory: `SMALL_UPLOADS_RESERVED` uploads at `SMALL_UPLOAD_MAX_BYTES`, each held `UPLOAD_COPIES` times
 * (8 MiB), which no upload above `SMALL_UPLOAD_MAX_BYTES` is ever charged against.
 */
export const SMALL_UPLOAD_RESERVE_BYTES = SMALL_UPLOADS_RESERVED * UPLOAD_COPIES * SMALL_UPLOAD_MAX_BYTES;
/** Everything the uploads in flight may hold at once, the main charge and the reserve together: what the memory budget counts. */
export const UPLOAD_MEMORY_IN_ALL_BYTES = UPLOAD_MEMORY_MAX_BYTES + SMALL_UPLOAD_RESERVE_BYTES;
/** What a `SOURCE_READER_BUSY` 429 tells the client to wait, in seconds (`Retry-After`): about one read's worth. */
export const READER_BUSY_RETRY_AFTER_SECONDS = 10;
/**
 * The slowest an admitted upload's body may arrive once its grace is spent: 64 KiB a second (half a megabit), so a
 * 150,000-word Word manuscript (about 1 MB) is in within half a minute on the slowest connection this admits. A large
 * upload must arrive faster than this, to be in within `UPLOAD_READ_MAX_MS` (`uploadReadPace`).
 */
export const UPLOAD_MIN_BYTES_PER_SECOND = 64 * 1024;
/** How long an admitted upload's body may take before it must keep its pace. */
export const UPLOAD_READ_GRACE_MS = 10_000;
/**
 * The longest an admitted upload's body may take to arrive, from its admission, however it paces itself: two minutes,
 * well under Node's five-minute request timeout, so no upload holds its admission until Node cuts the request.
 */
export const UPLOAD_READ_MAX_MS = 120_000;
/** How long a workspace whose upload was refused `UPLOAD_TOO_SLOW` must wait before its next upload is admitted. */
export const UPLOAD_SLOW_COOLDOWN_MS = 10_000;
/** The grace instead, for a workspace whose upload was refused `UPLOAD_TOO_SLOW` within `UPLOAD_SLOW_MEMORY_MS`. */
export const UPLOAD_READ_GRACE_AFTER_SLOW_MS = 1_000;
/** How long a workspace's `UPLOAD_TOO_SLOW` refusal shortens its uploads' grace. */
export const UPLOAD_SLOW_MEMORY_MS = 10 * 60_000;
/** Workspaces remembered as slow at most: past it the expired go first, then the oldest. */
const SLOW_REMEMBERED_MAX = 1_024;

/**
 * The pace an admitted upload of `size` bytes (its declared length, or the bound when it declares none) must keep
 * (`readBoundedBytes`'s `pace`): after `graceMs`, at least `UPLOAD_MIN_BYTES_PER_SECOND`, and at least the rate that
 * has `size` in by `UPLOAD_READ_MAX_MS`, which is also the longest it may be read for.
 */
export function uploadReadPace(size: number, graceMs: number = UPLOAD_READ_GRACE_MS): BodyPace {
    const toArriveBy = Math.ceil((size * 1000) / (UPLOAD_READ_MAX_MS - graceMs));
    return { graceMs, minBytesPerSecond: Math.max(UPLOAD_MIN_BYTES_PER_SECOND, toArriveBy), maxMs: UPLOAD_READ_MAX_MS };
}

/** The reader is busy: a 429 with `Retry-After`, never a 400. */
export function sourceReaderBusy(): RateLimitedError {
    return new RateLimitedError('The file reader is busy. Try again in a moment.', { reason: 'SOURCE_READER_BUSY', retryAfterSeconds: READER_BUSY_RETRY_AFTER_SECONDS });
}

/** Places and bytes an upload is charged against: the main bounds, or the small-upload reserve. */
class UploadCharge {
    places = 0;
    bytes = 0;

    constructor(
        private readonly maxPlaces: number,
        private readonly maxBytes: number,
    ) {}

    admits(charge: number): boolean {
        return this.places < this.maxPlaces && this.bytes + charge <= this.maxBytes;
    }

    take(charge: number): void {
        this.places++;
        this.bytes += charge;
    }

    give(charge: number): void {
        this.places--;
        this.bytes -= charge;
    }
}

const main = new UploadCharge(UPLOADS_IN_FLIGHT_MAX, UPLOAD_MEMORY_MAX_BYTES);
const reserve = new UploadCharge(SMALL_UPLOADS_RESERVED, SMALL_UPLOAD_RESERVE_BYTES);
const perWorkspace = new Map<string, number>();
/** The workspace's last upload arrived too slowly, and it must wait `waitMs` more: a 429 with `Retry-After`, nothing read. */
export function uploadSlowCoolingDown(waitMs: number): RateLimitedError {
    return new RateLimitedError('The last file arrived too slowly. Wait a moment before sending again.', {
        reason: 'UPLOAD_TOO_SLOW',
        retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)),
    });
}

/** Workspaces whose upload was refused `UPLOAD_TOO_SLOW` within `UPLOAD_SLOW_MEMORY_MS`, and when (`Date.now()`). */
const slowAt = new Map<string, number>();

/** How long ago `workspaceId`'s last too-slow refusal was, while it is remembered; else null, and it is forgotten. */
function sinceSlow(workspaceId: string, now: number): number | null {
    const at = slowAt.get(workspaceId);
    if (at === undefined) return null;
    const since = Math.max(0, now - at);
    if (since < UPLOAD_SLOW_MEMORY_MS) return since;
    slowAt.delete(workspaceId);
    return null;
}

/** Remember `workspaceId` as slow, swept on the way in (no timer): the expired first, then the oldest past the cap. */
function rememberSlow(workspaceId: string, now: number): void {
    slowAt.delete(workspaceId);
    if (slowAt.size >= SLOW_REMEMBERED_MAX) {
        for (const [id, at] of slowAt) if (now - at >= UPLOAD_SLOW_MEMORY_MS) slowAt.delete(id);
        for (const id of slowAt.keys()) {
            if (slowAt.size < SLOW_REMEMBERED_MAX) break;
            slowAt.delete(id);
        }
    }
    slowAt.set(workspaceId, now);
}

function isTooSlow(err: unknown): boolean {
    return err instanceof ValidationError && (err.details as { reason?: unknown } | undefined)?.reason === 'UPLOAD_TOO_SLOW';
}

/**
 * The size an upload is charged at: its declared length (a browser always declares one), or the bound when it declares
 * none. A declared length past the bound is the 413 `readBoundedBytes` would answer, before anything is charged.
 */
function declaredSize(req: Request): number | null {
    const declared = req.headers.get('content-length');
    if (declared === null) return null;
    const n = Number(declared);
    if (Number.isFinite(n) && n > SOURCE_UPLOAD_MAX_BYTES) throw bodyTooLarge(SOURCE_UPLOAD_MAX_BYTES);
    return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Admit an upload for `workspaceId`, read its body (at most its declared length, and at most `SOURCE_UPLOAD_MAX_BYTES`:
 * a 413 past either, so it never holds more than it was charged; at the pace `uploadReadPace`, a 400 `UPLOAD_TOO_SLOW`
 * behind it or past `UPLOAD_READ_MAX_MS`, the admission given back at once), and hand the bytes to `handle`, holding the
 * admission until `handle` settles. An upload declaring at most `SMALL_UPLOAD_MAX_BYTES` is charged against the
 * small-upload reserve while it has room, and against the main bounds otherwise; every other upload against the main
 * bounds alone. Refused at once, the body unread, with a 429 `SOURCE_READER_BUSY` when the workspace already has an
 * upload in flight, or when no charge open to it has a place and room for it (`UPLOADS_IN_FLIGHT_MAX` and
 * `UPLOAD_MEMORY_MAX_BYTES`, and for a small upload the reserve's `SMALL_UPLOADS_RESERVED` and
 * `SMALL_UPLOAD_RESERVE_BYTES`); and with a 429 `UPLOAD_TOO_SLOW` within `UPLOAD_SLOW_COOLDOWN_MS` of the workspace's
 * last upload refused for arriving too slowly.
 */
export async function withSourceUpload<T>(req: Request, workspaceId: string, handle: (bytes: Uint8Array) => Promise<T>): Promise<T> {
    const size = declaredSize(req);
    const charge = UPLOAD_COPIES * (size ?? SOURCE_UPLOAD_MAX_BYTES);
    const mine = perWorkspace.get(workspaceId) ?? 0;
    if (mine >= UPLOADS_PER_WORKSPACE_MAX) throw sourceReaderBusy();
    const since = sinceSlow(workspaceId, Date.now());
    if (since !== null && since < UPLOAD_SLOW_COOLDOWN_MS) throw uploadSlowCoolingDown(UPLOAD_SLOW_COOLDOWN_MS - since);
    const pace = uploadReadPace(size ?? SOURCE_UPLOAD_MAX_BYTES, since === null ? UPLOAD_READ_GRACE_MS : UPLOAD_READ_GRACE_AFTER_SLOW_MS);
    const small = size !== null && size <= SMALL_UPLOAD_MAX_BYTES;
    const against = small && reserve.admits(charge) ? reserve : main.admits(charge) ? main : null;
    if (against === null) throw sourceReaderBusy();
    perWorkspace.set(workspaceId, mine + 1);
    against.take(charge);
    try {
        let bytes: Uint8Array;
        try {
            bytes = await readBoundedBytes(req, size ?? SOURCE_UPLOAD_MAX_BYTES, { pace });
        } catch (err) {
            if (isTooSlow(err)) rememberSlow(workspaceId, Date.now());
            throw err;
        }
        return await handle(bytes);
    } finally {
        against.give(charge);
        const left = (perWorkspace.get(workspaceId) ?? 1) - 1;
        if (left > 0) perWorkspace.set(workspaceId, left);
        else perWorkspace.delete(workspaceId);
    }
}

/** @internal test-only: the uploads in flight, in all (the main bounds and the reserve) and for one workspace. */
export function _uploadsInFlight(workspaceId?: string): number {
    return workspaceId === undefined ? main.places + reserve.places : (perWorkspace.get(workspaceId) ?? 0);
}

/** @internal test-only: the bytes the uploads in flight are charged, in all (the main bounds and the reserve). */
export function _uploadBytesCharged(): number {
    return main.bytes + reserve.bytes;
}

/** @internal test-only: forget every workspace remembered as slow. */
export function _forgetSlowUploads(): void {
    slowAt.clear();
}

/** @internal test-only: the places and bytes held against each charge. */
export function _uploadCharges(): { main: { places: number; bytes: number }; reserve: { places: number; bytes: number } } {
    return { main: { places: main.places, bytes: main.bytes }, reserve: { places: reserve.places, bytes: reserve.bytes } };
}
