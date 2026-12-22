/**
 * WHO MAY SEND A FILE TO BE READ, AND HOW MANY AT ONCE (the A-40 review). A source upload, a research attachment and a
 * manuscript import are read in the web process, and an upload holds its bytes (up to `SOURCE_UPLOAD_MAX_BYTES`) from
 * its first byte to the end of its read: while it arrives, while it is virus-scanned, while it waits for a reader and
 * while it is read. Nothing bounded those before the reader's own slot, so the web container's memory budget could not
 * count them (src/lib/launch/web-memory-budget.ts).
 *
 * So every such upload is ADMITTED before its first byte is read (`withSourceUpload`, the only way a route reads one:
 * tests/unit/sources/upload-admission.test.ts holds every route to it), and holds its admission until its usecase is
 * done:
 *
 *   per workspace   at most `UPLOADS_PER_WORKSPACE_MAX` (one) at once, as the stream slots share a workspace: one
 *                   account sending slow uploads holds at most one place, never every author's (the review's probe: a
 *                   Markdown import refused behind five DOCX reads one account held)
 *   per process     at most `UPLOADS_IN_FLIGHT_MAX` at once, which the memory budget counts
 *
 * Past either, the upload is refused at once, unread: a 429 `SOURCE_READER_BUSY` with `Retry-After`, as the reader's own
 * queue refuses. The readers' pools are behind this (`parse-worker.ts`): one PDF, DOCX or EPUB read at a time with
 * `PARSE_WAITING_MAX` waiting, and plain text and Markdown reads in a small pool of their own, so `UPLOADS_IN_FLIGHT_MAX`
 * leaves a place for a text read while the worker's queue is full. Per process, like the stream slots: the web tier is
 * one process a container.
 */
import { RateLimitedError } from '@/lib/errors/types';
import { readBoundedBytes } from '@/lib/http/bounded-body';
import { SOURCE_UPLOAD_MAX_BYTES } from './vocabulary';

/** Uploads one workspace may have in flight at once. */
export const UPLOADS_PER_WORKSPACE_MAX = 1;
/**
 * Uploads in flight in the process at once, every workspace's together: the worker's pool (one running, two waiting,
 * `parse-worker.ts`) and one more, so a plain text or Markdown read is never refused because slow reads fill the queue.
 */
export const UPLOADS_IN_FLIGHT_MAX = 4;
/** What a `SOURCE_READER_BUSY` 429 tells the client to wait, in seconds (`Retry-After`): about one read's worth. */
export const READER_BUSY_RETRY_AFTER_SECONDS = 10;

/** The reader is busy: a 429 with `Retry-After`, never a 400. */
export function sourceReaderBusy(): RateLimitedError {
    return new RateLimitedError('The file reader is busy. Try again in a moment.', { reason: 'SOURCE_READER_BUSY', retryAfterSeconds: READER_BUSY_RETRY_AFTER_SECONDS });
}

let inFlight = 0;
const perWorkspace = new Map<string, number>();

/**
 * Admit an upload for `workspaceId`, read its body (at most `SOURCE_UPLOAD_MAX_BYTES`, a 413 past it), and hand the
 * bytes to `handle`, holding the admission until `handle` settles. Refused at once, the body unread, with a 429
 * `SOURCE_READER_BUSY` when the workspace already has an upload in flight or the process has `UPLOADS_IN_FLIGHT_MAX`.
 */
export async function withSourceUpload<T>(req: Request, workspaceId: string, handle: (bytes: Uint8Array) => Promise<T>): Promise<T> {
    const mine = perWorkspace.get(workspaceId) ?? 0;
    if (mine >= UPLOADS_PER_WORKSPACE_MAX || inFlight >= UPLOADS_IN_FLIGHT_MAX) throw sourceReaderBusy();
    perWorkspace.set(workspaceId, mine + 1);
    inFlight++;
    try {
        return await handle(await readBoundedBytes(req, SOURCE_UPLOAD_MAX_BYTES));
    } finally {
        inFlight--;
        const left = (perWorkspace.get(workspaceId) ?? 1) - 1;
        if (left > 0) perWorkspace.set(workspaceId, left);
        else perWorkspace.delete(workspaceId);
    }
}

/** @internal test-only: the uploads in flight, in all and for one workspace. */
export function _uploadsInFlight(workspaceId?: string): number {
    return workspaceId === undefined ? inFlight : (perWorkspace.get(workspaceId) ?? 0);
}
