/**
 * THE EMBEDDING BACKFILL (7.4; D41, issue #89): when the deployment's embedding model changes (the stub, or an
 * earlier model, to nomic-embed-text-v1.5 under its own revision), every vector source is embedded again under the
 * NEW revision, in the background, resumably and under a budget, BEFORE anything of the old revision is deleted.
 * Deleting the old revision is a separate, explicit, audited act (`retireEmbeddingRevision`), refused until every
 * workspace's backfill has VERIFIED its coverage.
 *
 * Two revisions are never compared (2.0): while the backfill runs, a search under the new revision sees only what
 * has been embedded under it, so retrieval and deduplication are thinner, never wrong. New rows are embedded under the
 * new revision by their ordinary paths from the moment the provider changes.
 *
 *   DISCOVER   live workspaces in id order from a round-robin cursor (`EMBEDDING_BACKFILL_CURSOR`), under the closed
 *              `embedding-backfill-discovery` bypass, ids only; a workspace whose own cursor says DONE for this
 *              revision is passed over.
 *   WORKSPACE  in its own context, isolated (`servedWorkspace`). Its cursor (a `JobCursor` per workspace, its name a
 *              hash of the id) holds the revision it walks, the source model it is on, whether this pass has found a
 *              row missing, and the last id read. Each tick reads at most `EMBEDDING_BACKFILL_SCAN_ROWS` ids and
 *              embeds at most `EMBEDDING_BACKFILL_TEXTS_PER_WORKSPACE` of the rows that hold no vector of the current
 *              revision (`presentSources`): questions and source chunks here, through the provider, exactly as their
 *              own paths do; elements, facts and answers by giving them an `EmbeddingTask`, which the minutely
 *              dispatcher embeds with its own text.
 *   VERIFY     a pass that found anything missing starts again from the first model: a workspace is DONE only after a
 *              WHOLE pass that found nothing missing, so a task still waiting, or an embedding that failed, is found
 *              again rather than assumed done. Zero is never complete (rule 6): an empty workspace is DONE because a
 *              pass read every population and found it empty, not because nothing was counted.
 *
 * Bounded everywhere: workspaces, ids read and texts embedded per tick (`EMBEDDING_BACKFILL_*`). Nothing is sent
 * outside the deployment: the provider is TEI inside it (D8), the same one every ordinary path uses.
 */
import { createHash, randomUUID } from 'node:crypto';
import { BACKFILL_SOURCE_MODELS, EmbeddingBackfillRepository, TASK_EMBEDDED_MODELS, type BackfillSourceModel } from '@/app-layer/repositories/embedding-backfill.repository';
import { embeddingBackfillCursorName, fromCursor, JobCursorRepository } from '@/app-layer/repositories/job-cursor.repository';
import { getVectorRepository, type VectorRecord } from '@/app-layer/repositories/vector.repository';
import { servedWorkspace } from '@/app-layer/jobs/workspace-isolation';
import { logEvent } from '@/app-layer/events/audit';
import { getEmbeddingProvider, MAX_EMBED_BATCH, vectorContentHash, type EmbeddingProvider } from '@/lib/ai/embeddings';
import { runInWorkspaceContext, runWithoutRls, jobScope, type WorkspaceScope } from '@/lib/db/rls-middleware';
import { logger } from '@/lib/observability/logger';
import { clipEmbedText, readEmbeddingItems } from './fact-layer-dispatch';
import { questionRecord } from './question-embeddings';

/** Workspaces a tick looks at. */
export const EMBEDDING_BACKFILL_WORKSPACES_PER_TICK = 50;
/** Source ids a tick reads in one workspace (id-only reads and one `presentSources` a page). */
export const EMBEDDING_BACKFILL_SCAN_ROWS = 2_000;
/** Rows a tick embeds (or gives a task) in one workspace. */
export const EMBEDDING_BACKFILL_TEXTS_PER_WORKSPACE = 256;
/** Rows a tick embeds (or gives a task) across every workspace: the bound on TEI's load from the backfill. */
export const EMBEDDING_BACKFILL_TEXTS_PER_TICK = 1_024;
/** A page of ids (and the most `presentSources` is asked at once). */
const PAGE = 250;

/** The round-robin cursor over workspaces. */
export const EMBEDDING_BACKFILL_CURSOR = 'embedding-backfill:workspaces';
/** A workspace's own cursor: a hash of its id, so the name always meets JobCursor's pattern. */
export const workspaceCursorName = embeddingBackfillCursorName;
/** A revision's short tag in a cursor (a cursor holds 64 characters of [A-Za-z0-9_-]). */
export function revisionTag(revision: string): string {
    return createHash('sha256').update(revision).digest('hex').slice(0, 8);
}

/** Where a workspace's backfill stands for one revision. */
export type WorkspaceBackfillState = { done: true } | { done: false; model: number; dirty: boolean; afterId: string | null };

/** `<tag8>D` is DONE; `<tag8><model 0-4><dirty 0|1><last id>` is under way. Another revision's cursor is a fresh start. */
export function parseWorkspaceCursor(cursor: string, revision: string): WorkspaceBackfillState {
    const tag = revisionTag(revision);
    if (!cursor.startsWith(tag)) return { done: false, model: 0, dirty: false, afterId: null };
    const rest = cursor.slice(tag.length);
    if (rest === 'D') return { done: true };
    const m = /^([0-4])([01])([A-Za-z0-9_-]*)$/.exec(rest);
    if (!m) return { done: false, model: 0, dirty: false, afterId: null };
    return { done: false, model: Number(m[1]), dirty: m[2] === '1', afterId: m[3] === '' ? null : m[3] };
}

export function formatWorkspaceCursor(state: WorkspaceBackfillState, revision: string): string {
    const tag = revisionTag(revision);
    if (state.done) return `${tag}D`;
    const id = state.afterId ?? '';
    if (!/^[A-Za-z0-9_-]{0,54}$/.test(id)) throw new Error('EMBEDDING_BACKFILL_CURSOR_ID: an id the cursor cannot hold');
    return `${tag}${state.model}${state.dirty ? 1 : 0}${id}`;
}

export interface EmbeddingBackfillDeps {
    provider?: () => EmbeddingProvider | null;
    workspaceIds?: readonly string[];
    cursorName?: string;
    workspacesPerTick?: number;
    scanRows?: number;
    textsPerWorkspace?: number;
    textsPerTick?: number;
}

export interface EmbeddingBackfillResult {
    providerUnavailable: boolean;
    revision: string | null;
    workspaces: number;
    alreadyDone: number;
    completed: number;
    embedded: number;
    tasksQueued: number;
    embedFailed: number;
    workspacesSkipped: number;
}

function defaultProvider(): EmbeddingProvider | null {
    const choice = getEmbeddingProvider();
    return choice.ok ? choice.provider : null;
}

/** Embed the missing rows of a directly embedded model; null on a provider failure (the pass stays dirty, retried). */
async function embedDirect(scope: WorkspaceScope, provider: EmbeddingProvider, model: BackfillSourceModel, ids: readonly string[]): Promise<number | null> {
    let done = 0;
    for (let i = 0; i < ids.length; i += MAX_EMBED_BATCH) {
        const batch = ids.slice(i, i + MAX_EMBED_BATCH);
        const rows =
            model === 'Question'
                ? (await runInWorkspaceContext(scope, (db) => EmbeddingBackfillRepository.questions(db, scope.workspaceId, batch))).map((q) => ({ id: q.id, bookId: q.bookId as string | null, text: q.text }))
                : (await runInWorkspaceContext(scope, (db) => EmbeddingBackfillRepository.chunks(db, scope.workspaceId, batch))).map((c) => ({ id: c.id, bookId: c.source.library.bookId, text: c.text }));
        const live = rows.filter((r) => r.text.trim() !== '');
        if (live.length === 0) continue;
        // As each model's own path embeds it: a question against questions (query), a chunk as a passage.
        const result = await provider.embed(live.map((r) => r.text), { inputType: model === 'Question' ? 'query' : 'passage' });
        if (!result.ok) {
            logger.warn('embeddings.backfill_embed_failed', { component: 'embeddings', workspaceId: scope.workspaceId, model, reason: result.reason, count: live.length });
            return null;
        }
        const records: VectorRecord[] = live.map((r, j) =>
            model === 'Question'
                ? questionRecord(scope.workspaceId, r.id, r.bookId as string, r.text, result.vectors[j], provider.revision)
                : { sourceModel: model, sourceId: r.id, chunkIndex: 0, embeddingRevision: provider.revision, bookId: r.bookId, contentHash: vectorContentHash(scope.workspaceId, r.text), embedding: result.vectors[j] },
        );
        try {
            await runInWorkspaceContext(scope, (db) => getVectorRepository().upsert(db, scope.workspaceId, records));
        } catch (err) {
            // A row deleted between the read and the write (the store refuses its vector): the next pass finds it gone.
            logger.warn('embeddings.backfill_write_failed', { component: 'embeddings', workspaceId: scope.workspaceId, model, error: err instanceof Error ? err.name : 'unknown' });
            return null;
        }
        done += records.length;
    }
    return done;
}

/**
 * The elements of `ids` with no vector of `revision`, or with one embedded from text they no longer hold (audit A-68):
 * an element is the one vector source whose text changes in place, so presence alone would verify a vector of an
 * older text (a model switch rolled back, an edit whose task was dropped). Its stored hash is compared with the hash
 * of the text the dispatcher would embed now (`readEmbeddingItems`, `clipEmbedText`). An element whose text is now
 * empty is not stale: nothing would embed it.
 */
async function missingOrStaleElements(db: Parameters<typeof readEmbeddingItems>[0], workspaceId: string, revision: string, ids: readonly string[]): Promise<string[]> {
    const stored = new Map((await getVectorRepository().presentSourceHashes(db, workspaceId, revision, 'BibleElement', ids)).map((h) => [h.sourceId, h.contentHash]));
    const items = await readEmbeddingItems(db, workspaceId, { elements: ids.filter((id) => stored.has(id)), facts: [], answers: [] });
    return ids.filter((id) => {
        const hash = stored.get(id);
        if (hash === undefined) return true;
        const text = items.get(`BibleElement:${id}`)?.text ?? '';
        return text.trim() !== '' && hash !== vectorContentHash(workspaceId, clipEmbedText(text));
    });
}

/** One workspace's share of a tick. Returns what it did and the state it leaves. */
async function serveWorkspace(
    workspaceId: string,
    provider: EmbeddingProvider,
    start: WorkspaceBackfillState & { done: false },
    bounds: { scanRows: number; texts: number },
): Promise<{ state: WorkspaceBackfillState; embedded: number; tasksQueued: number; failed: boolean }> {
    const scope = jobScope(workspaceId);
    let { model, dirty, afterId } = start;
    let scanned = 0;
    let budget = bounds.texts;
    let embedded = 0;
    let tasksQueued = 0;
    while (scanned < bounds.scanRows && budget > 0) {
        const name = BACKFILL_SOURCE_MODELS[model];
        const read = await runInWorkspaceContext(scope, async (db) => {
            const ids = await EmbeddingBackfillRepository.pageIds(db, workspaceId, name, afterId, Math.min(PAGE, bounds.scanRows - scanned));
            if (ids.length === 0) return { ids, missing: [] };
            if (name === 'BibleElement') return { ids, missing: await missingOrStaleElements(db, workspaceId, provider.revision, ids) };
            const present = new Set(await getVectorRepository().presentSources(db, workspaceId, provider.revision, name, ids));
            return { ids, missing: ids.filter((id) => !present.has(id)) };
        });
        scanned += read.ids.length;
        if (read.ids.length === 0) {
            // This model's population is read to its end: the next model, or the end of the pass.
            model += 1;
            afterId = null;
            if (model >= BACKFILL_SOURCE_MODELS.length) {
                if (!dirty) return { state: { done: true }, embedded, tasksQueued, failed: false };
                model = 0;
                dirty = false;
                // A pass that found work starts again: it is verified only by a pass that finds none.
                return { state: { done: false, model, dirty, afterId }, embedded, tasksQueued, failed: false };
            }
            continue;
        }
        // Only as many missing rows as the budget takes; the cursor stops at the last row handled.
        const take = read.missing.slice(0, budget);
        const stopAt = take.length < read.missing.length ? take[take.length - 1] : read.ids[read.ids.length - 1];
        if (take.length > 0) {
            // A pass is dirty only when it found a row with something to embed: a row whose text is empty never has a
            // vector (the ordinary paths skip it too), and counting it would keep every pass dirty for ever.
            if (TASK_EMBEDDED_MODELS.has(name)) {
                const queued = await runInWorkspaceContext(scope, async (db) => {
                    const items = await readEmbeddingItems(db, workspaceId, { elements: name === 'BibleElement' ? take : [], facts: name === 'StoryFact' ? take : [], answers: name === 'Answer' ? take : [] });
                    const withText = take.filter((id) => (items.get(`${name}:${id}`)?.text.trim() ?? '') !== '');
                    await EmbeddingBackfillRepository.queueTasks(db, workspaceId, name, withText);
                    return withText.length;
                });
                if (queued > 0) dirty = true;
                tasksQueued += queued;
            } else {
                const n = await embedDirect(scope, provider, name, take);
                if (n === null) return { state: { done: false, model, dirty: true, afterId }, embedded, tasksQueued, failed: true };
                if (n > 0) dirty = true;
                embedded += n;
            }
            budget -= take.length;
        }
        afterId = stopAt;
    }
    return { state: { done: false, model, dirty, afterId }, embedded, tasksQueued, failed: false };
}

/** Run one tick (the job's body). */
export async function executeEmbeddingBackfill(deps: EmbeddingBackfillDeps = {}): Promise<EmbeddingBackfillResult> {
    const provider = (deps.provider ?? defaultProvider)();
    const result: EmbeddingBackfillResult = { providerUnavailable: false, revision: null, workspaces: 0, alreadyDone: 0, completed: 0, embedded: 0, tasksQueued: 0, embedFailed: 0, workspacesSkipped: 0 };
    if (!provider) {
        result.providerUnavailable = true;
        return result;
    }
    const revision = provider.revision;
    result.revision = revision;
    const cursorName = deps.cursorName ?? EMBEDDING_BACKFILL_CURSOR;
    const found = await runWithoutRls({ reason: 'embedding-backfill-discovery' }, async (db) => {
        const take = deps.workspacesPerTick ?? EMBEDDING_BACKFILL_WORKSPACES_PER_TICK;
        const picked = await fromCursor(
            await JobCursorRepository.read(db, cursorName),
            take,
            (after, n) => EmbeddingBackfillRepository.liveWorkspaces(db, { take: n, after, workspaceIds: deps.workspaceIds }),
            (upTo, n) => EmbeddingBackfillRepository.liveWorkspaces(db, { take: n, upTo, workspaceIds: deps.workspaceIds }),
        );
        const cursors = await JobCursorRepository.readMany(db, picked.items.map((w) => workspaceCursorName(w.workspaceId)));
        return { items: picked.items.map((w) => ({ workspaceId: w.workspaceId, state: parseWorkspaceCursor(cursors.get(workspaceCursorName(w.workspaceId)) ?? '', revision) })), next: picked.next };
    });
    result.workspaces = found.items.length;
    let room = deps.textsPerTick ?? EMBEDDING_BACKFILL_TEXTS_PER_TICK;
    let reached: string | null = null;
    for (const { workspaceId, state } of found.items) {
        if (room <= 0) break;
        reached = workspaceId;
        if (state.done) {
            result.alreadyDone++;
            continue;
        }
        const served = await servedWorkspace('embedding-backfill', { workspaceId }, () =>
            serveWorkspace(workspaceId, provider, state, { scanRows: deps.scanRows ?? EMBEDDING_BACKFILL_SCAN_ROWS, texts: Math.min(room, deps.textsPerWorkspace ?? EMBEDDING_BACKFILL_TEXTS_PER_WORKSPACE) }),
        );
        if (served === null) {
            result.workspacesSkipped++;
            continue;
        }
        const spent = served.embedded + served.tasksQueued;
        room -= spent;
        result.embedded += served.embedded;
        result.tasksQueued += served.tasksQueued;
        if (served.failed) result.embedFailed++;
        if (served.state.done) result.completed++;
        const value = formatWorkspaceCursor(served.state, revision);
        await runWithoutRls({ reason: 'embedding-backfill-discovery' }, (db) => JobCursorRepository.save(db, workspaceCursorName(workspaceId), value));
    }
    if (reached !== null) {
        const next = reached;
        await runWithoutRls({ reason: 'embedding-backfill-discovery' }, (db) => JobCursorRepository.save(db, cursorName, next));
    }
    return result;
}

// ─── Status and retirement (the operator's acts: scripts/embeddings-admin.ts) ─────────────────────────────────────

export interface EmbeddingCoverage {
    revision: string;
    workspaces: number;
    /** The live workspaces this report read, in id order: a retirement acts on exactly these, never a fresh read. */
    workspaceIds: string[];
    done: number;
    /** Live workspaces whose backfill has not yet verified this revision (ids: an operator's tool, never a page). */
    pending: string[];
    /** Vectors by revision across the live workspaces. */
    vectorsByRevision: Record<string, number>;
    /** Workspaces whose vectors could not be counted (a key that will not unwrap): the counts above leave them out. */
    uncounted: number;
}

/** Where the backfill stands for `revision`, across every live workspace (bounded: `max` workspaces). */
export async function embeddingCoverage(revision: string, options: { max?: number; workspaceIds?: readonly string[] } = {}): Promise<EmbeddingCoverage> {
    const max = options.max ?? 10_000;
    const workspaces = (
        await runWithoutRls({ reason: 'embedding-backfill-discovery' }, (db) => EmbeddingBackfillRepository.liveWorkspaces(db, { take: max + 1, workspaceIds: options.workspaceIds }))
    ).map((w) => ({ id: w.workspaceId }));
    if (workspaces.length > max) throw new Error('EMBEDDING_COVERAGE_TOO_MANY_WORKSPACES: raise max');
    const cursors = await runWithoutRls({ reason: 'embedding-backfill-discovery' }, (db) => JobCursorRepository.readMany(db, workspaces.map((w) => workspaceCursorName(w.id))));
    const pending = workspaces.filter((w) => !parseWorkspaceCursor(cursors.get(workspaceCursorName(w.id)) ?? '', revision).done).map((w) => w.id);
    const vectorsByRevision: Record<string, number> = {};
    let uncounted = 0;
    for (const w of workspaces) {
        // One workspace whose key will not unwrap is counted out and named, never the whole report lost.
        const counts = await servedWorkspace('embedding-coverage', { workspaceId: w.id }, () => runInWorkspaceContext(jobScope(w.id), (db) => getVectorRepository().revisionCounts(db, w.id)));
        if (counts === null) {
            uncounted++;
            continue;
        }
        for (const c of counts) vectorsByRevision[c.embeddingRevision] = (vectorsByRevision[c.embeddingRevision] ?? 0) + c.count;
    }
    return { revision, workspaces: workspaces.length, workspaceIds: workspaces.map((w) => w.id), done: workspaces.length - pending.length, pending, vectorsByRevision, uncounted };
}

/**
 * A workspace's books outside the element population read at most, per retirement (A-69). Past it the rest keep
 * their old vectors as uncovered rows, counted in `remaining`, and go once their books are purged.
 */
export const RETIRE_ELSEWHERE_BOOKS_MAX = 500;

export class EmbeddingRetirementRefused extends Error {
    constructor(readonly reason: 'SAME_REVISION' | 'BACKFILL_NOT_VERIFIED' | 'NO_WORKSPACES', readonly pending = 0) {
        super(reason);
        this.name = 'EmbeddingRetirementRefused';
    }
}

/**
 * Retire `oldRevision`, workspace by workspace, each in that workspace's audit trail (`EMBEDDING_REVISION_RETIRED`:
 * the revisions' short tags and the counts, no text). REFUSED unless every live workspace's backfill has verified
 * `currentRevision` (a whole pass with nothing missing), and then it acts on EXACTLY the workspaces it verified (a
 * workspace created after the check is not touched).
 *
 * Coverage is also proved row by row (7.4 review): the store deletes an old vector only when the same key holds a
 * vector under `currentRevision` (`deleteRevision`). An old vector that is not covered — a row written under the old
 * revision after the workspace was verified, or one the backfill could not read — is KEPT and counted (`remaining`),
 * and that workspace's backfill is started over, so the next passes rebuild it and a later retirement deletes it. The
 * one exception (A-69): an element of a deleted book (or the sample book) is outside the backfill's population, so
 * nothing would ever rebuild it there; its old vector is deleted covered or not, and its book's restore re-queues it.
 */
export async function retireEmbeddingRevision(
    oldRevision: string,
    currentRevision: string,
    options: { workspaceIds?: readonly string[] } = {},
): Promise<{ workspaces: number; deleted: number; remaining: number; restarted: number; skipped: number }> {
    if (oldRevision === currentRevision) throw new EmbeddingRetirementRefused('SAME_REVISION');
    const coverage = await embeddingCoverage(currentRevision, { workspaceIds: options.workspaceIds });
    if (coverage.workspaces === 0) throw new EmbeddingRetirementRefused('NO_WORKSPACES');
    if (coverage.pending.length > 0) throw new EmbeddingRetirementRefused('BACKFILL_NOT_VERIFIED', coverage.pending.length);
    let deleted = 0;
    let remaining = 0;
    let restarted = 0;
    let skipped = 0;
    for (const workspaceId of coverage.workspaceIds) {
        const ctx = jobScope(workspaceId);
        const n = await servedWorkspace('embedding-retire', { workspaceId }, () =>
            runInWorkspaceContext(ctx, async (db) => {
                // A-69: a deleted (or the sample) book's elements are outside the backfill's population, so their old
                // vectors are never covered; a restore re-queues them under the current revision, so they go too.
                const elsewhere = await EmbeddingBackfillRepository.booksOutsideElementPopulation(db, workspaceId, RETIRE_ELSEWHERE_BOOKS_MAX);
                const r = await getVectorRepository().deleteRevision(db, workspaceId, oldRevision, {
                    keep: currentRevision,
                    ...(elsewhere.length > 0 ? { rebuiltElsewhere: { sourceModel: 'BibleElement', bookIds: elsewhere } } : {}),
                });
                await logEvent(
                    ctx,
                    { action: 'EMBEDDING_REVISION_RETIRED', entityType: 'Workspace', entityId: workspaceId, details: { retired: revisionTag(oldRevision), kept: revisionTag(currentRevision), deleted: r.deleted, remaining: r.remaining } },
                    { db, actorType: 'SYSTEM' },
                );
                return r;
            }),
        );
        if (n === null) {
            skipped++;
            continue;
        }
        deleted += n.deleted;
        remaining += n.remaining;
        if (n.remaining > 0) {
            // Verified, yet holding an old vector with no new one beside it: the verification is stale. Start it over.
            await runWithoutRls({ reason: 'embedding-backfill-discovery' }, (db) => JobCursorRepository.save(db, workspaceCursorName(workspaceId), ''));
            restarted++;
        }
    }
    return { workspaces: coverage.workspaceIds.length, deleted, remaining, restarted, skipped };
}

/** The most workspaces one restart starts over; past it the restart says so (`truncated`) and is run again. */
export const EMBEDDING_RESTART_MAX_WORKSPACES = 10_000;

/**
 * Start live workspaces' backfill over (a model switch rolled back, or a row restored after its pass), in id order,
 * at most `max`. It never stops silently at its bound: `truncated` says some were left, and `nextAfter` is where a
 * second run (`after`) carries on.
 */
export async function restartEmbeddingBackfill(
    options: { workspaceIds?: readonly string[]; max?: number; after?: string } = {},
): Promise<{ restarted: number; truncated: boolean; nextAfter: string | null }> {
    const max = options.max ?? EMBEDDING_RESTART_MAX_WORKSPACES;
    const workspaces = await runWithoutRls({ reason: 'embedding-backfill-discovery' }, (db) =>
        EmbeddingBackfillRepository.liveWorkspaces(db, { take: max + 1, after: options.after, workspaceIds: options.workspaceIds }),
    );
    const taken = workspaces.slice(0, max);
    for (const { workspaceId } of taken) await runWithoutRls({ reason: 'embedding-backfill-discovery' }, (db) => JobCursorRepository.save(db, workspaceCursorName(workspaceId), ''));
    const truncated = workspaces.length > max;
    return { restarted: taken.length, truncated, nextAfter: truncated ? taken[taken.length - 1].workspaceId : null };
}
