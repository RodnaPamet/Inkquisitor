/**
 * The manuscript's structure (Phase 5.1, D33): read the outline; create,
 * rename, move and delete parts, chapters and scenes.
 *
 * Every call asks its permission first (`bible.view` reads, `bible.edit`
 * writes; audited on refusal) and runs inside `runInWorkspaceContext`. Every
 * structural write takes the manuscript's STRUCTURE lock first
 * (`ManuscriptRepository.lockStructure`; a scene's own lock after it), so
 * counts and ranks are read and written in turn, and makes the manuscript on
 * its first write (a read never writes).
 *
 * A PART IS STRUCTURALLY REQUIRED, but never asked for: a chapter created with
 * no part named goes into the last part, and into a new untitled part when the
 * manuscript has none. A manuscript of one untitled part shows no part level
 * (`singleDefaultPart`).
 *
 * DELETION IS SOFT at every level (5.H-a for scenes, issue #71; the D36
 * addendum, decision D, for chapters and parts): the row and everything under
 * it are hidden at once and wait in the manuscript's Recently deleted for
 * `SCENE_RESTORE_DAYS` (30), restorable whole; then the daily manuscript purge
 * (job `scene-purge`) deletes them for good with their histories. A row hidden
 * by a deletion ABOVE it records which (`deletedWith`: CHAPTER or PART), so a
 * restore brings back exactly what that deletion took — a scene deleted on its
 * own before its chapter was deleted stays deleted, on its own clock, when the
 * chapter comes back. Deleting a PART that still holds scenes is refused 409
 * NOT_EMPTY naming how many unless the request confirms that very count
 * (`confirmScenes`): a part is a large thing to hide by one click. A chapter
 * needs no such confirmation any more: the undo toast, then Recently deleted,
 * bring it back.
 *
 * Creates, deletes and imports are audited (ids and counts only); audit last.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import {
    ManuscriptChapterRepository,
    ManuscriptPartRepository,
    ManuscriptRepository,
    ManuscriptSceneRepository,
} from '@/app-layer/repositories/manuscript.repository';
import {
    CreateChapterInput,
    CreatePartInput,
    CreateSceneInput,
    ManuscriptIdParam,
    MoveChapterInput,
    MovePartInput,
    MoveSceneInput,
    RenameInput,
} from '@/app-layer/schemas/manuscript';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError } from '@/lib/errors/types';
import { sanitiseManuscriptTitle } from '@/lib/manuscript/storage';
import { sceneRestorableUntil, sceneRestoreCutoff } from '@/lib/manuscript/scene-retention';
import { CHAPTERS_PER_MANUSCRIPT_MAX, DELETED_SCENES_LISTED_MAX, PARTS_PER_MANUSCRIPT_MAX, SCENES_PER_MANUSCRIPT_MAX } from '@/lib/manuscript/vocabulary';
import { requireBook } from './bible-common';
import {
    byRank,
    ensureManuscript,
    outlineView,
    placeAmong,
    rankAmong,
    readOutlineRows,
    recordManuscriptRebalance,
    requireChapter,
    requirePart,
    tooLong,
    type OutlineView,
} from './manuscript-common';
import { assertBookWritable, assertNotSampleBook, requireWritableBook } from './book-writability';

const CHILDREN_READ_MAX = SCENES_PER_MANUSCRIPT_MAX + 1;

function title(raw: string | null | undefined): string | null {
    try {
        return sanitiseManuscriptTitle(raw);
    } catch (err) {
        tooLong(err);
    }
}

function full(what: 'TOO_MANY_PARTS' | 'TOO_MANY_CHAPTERS' | 'TOO_MANY_SCENES'): never {
    throw new ConflictError('The manuscript holds as many as it can.', { reason: what });
}

async function outline(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<OutlineView> {
    return outlineView(await readOutlineRows(db, ctx, bookId));
}

/** The book's manuscript outline (`bible.view`): parts → chapters → scenes, no text, words summed. */
export async function getManuscriptOutline(ctx: WorkspaceRequestContext, bookId: string): Promise<OutlineView> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        return outline(db, ctx, bookId);
    });
}

// ─── Parts ──────────────────────────────────────────────────────────

export async function createPart(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<{ id: string; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const parsed = CreatePartInput.parse(input);
    const name = title(parsed.title);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        const manuscript = await ensureManuscript(db, ctx, bookId);
        const parts = await ManuscriptPartRepository.list(db, ctx.workspaceId, bookId, PARTS_PER_MANUSCRIPT_MAX + 1);
        if (parts.length >= PARTS_PER_MANUSCRIPT_MAX) full('TOO_MANY_PARTS');
        const place = await placeAmong(db, ctx, 'part', parts, null, parsed, { bookId, parentId: bookId });
        const part = await ManuscriptPartRepository.create(db, ctx.workspaceId, { bookId, manuscriptId: manuscript.id, title: name, rank: place.rank });
        await logEvent(ctx, { action: 'MANUSCRIPT_PART_CREATED', entityType: 'ManuscriptPart', entityId: part.id, details: { bookId } }, { db });
        await recordManuscriptRebalance(db, ctx, bookId, 'part', manuscript.id, place.rebalanced);
        return { id: part.id, outline: await outline(db, ctx, bookId) };
    });
}

export async function renamePart(ctx: WorkspaceRequestContext, bookId: string, partId: string, input: unknown): Promise<OutlineView> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(partId);
    const name = title(RenameInput.parse(input).title);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        await requirePart(db, ctx, bookId, id);
        await ManuscriptPartRepository.rename(db, ctx.workspaceId, id, name);
        return outline(db, ctx, bookId);
    });
}

export async function movePart(ctx: WorkspaceRequestContext, bookId: string, partId: string, input: unknown): Promise<OutlineView> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(partId);
    const parsed = MovePartInput.parse(input);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        await requirePart(db, ctx, bookId, id);
        const parts = await ManuscriptPartRepository.list(db, ctx.workspaceId, bookId, PARTS_PER_MANUSCRIPT_MAX + 1);
        const place = await placeAmong(db, ctx, 'part', parts, id, parsed, { bookId, parentId: bookId });
        await ManuscriptPartRepository.setRank(db, ctx.workspaceId, id, place.rank);
        await recordManuscriptRebalance(db, ctx, bookId, 'part', parts.find((p) => p.id === id)?.manuscriptId ?? bookId, place.rebalanced);
        return outline(db, ctx, bookId);
    });
}

/** A part's scene count, refusing its deletion unless the request names that very count (a part is a large thing to hide). */
function assertConfirmed(sceneCount: number, confirmScenes: number | undefined, chapters: number): void {
    if (sceneCount > 0 && confirmScenes !== sceneCount) {
        throw new ConflictError('It still holds scenes.', { reason: 'NOT_EMPTY', scenes: sceneCount, chapters });
    }
}

/**
 * Delete a part (`bible.edit`): SOFT (the D36 addendum, decision D). The part, its live chapters (`deletedWith` PART)
 * and their live scenes (`deletedWith` PART) leave every list at once, in one transaction under the structure lock, and
 * wait in Recently deleted for 30 days, restorable whole. A part holding scenes needs `confirmScenes` (409 NOT_EMPTY).
 */
export async function deletePart(ctx: WorkspaceRequestContext, bookId: string, partId: string, confirmScenes?: number): Promise<{ id: string; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(partId);
    return runInWorkspaceContext(ctx, async (db) => {
        // A read-only book (past the plan's limit, #97) may lose parts to make room: deleting one is allowed
        // (owner decision 2026-12-05, the review's question 4); restoring one into it is not.
        // The sample book is read-only throughout (D44): not even a part of it is deleted.
        await assertNotSampleBook(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        await requirePart(db, ctx, bookId, id);
        const chapters = await ManuscriptChapterRepository.listForPart(db, ctx.workspaceId, id, CHAPTERS_PER_MANUSCRIPT_MAX + 1);
        const scenes = await ManuscriptSceneRepository.listForChapters(db, ctx.workspaceId, bookId, chapters.map((c) => c.id), CHILDREN_READ_MAX);
        assertConfirmed(scenes.length, confirmScenes, chapters.length);
        // Scenes, then chapters, then the part: every row below is hidden before the one above it.
        const sceneCount = await ManuscriptSceneRepository.softDeleteWith(db, ctx.workspaceId, bookId, chapters.map((c) => c.id), 'PART');
        const chapterCount = await ManuscriptChapterRepository.softDeleteWithPart(db, ctx.workspaceId, bookId, id);
        if ((await ManuscriptPartRepository.softDelete(db, ctx.workspaceId, bookId, id)) === 0) throw new NotFoundError('Part not found.');
        await logEvent(ctx, { action: 'MANUSCRIPT_PART_DELETED', entityType: 'ManuscriptPart', entityId: id, details: { bookId, chapterCount, sceneCount } }, { db });
        return { id, outline: await outline(db, ctx, bookId) };
    });
}

// ─── Chapters ───────────────────────────────────────────────────────

export async function createChapter(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<{ id: string; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const parsed = CreateChapterInput.parse(input);
    const name = title(parsed.title);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        const manuscript = await ensureManuscript(db, ctx, bookId);
        if ((await ManuscriptChapterRepository.count(db, ctx.workspaceId, bookId)) >= CHAPTERS_PER_MANUSCRIPT_MAX) full('TOO_MANY_CHAPTERS');
        let partId = parsed.partId ?? null;
        if (partId) {
            await requirePart(db, ctx, bookId, partId);
        } else {
            const parts = byRank(await ManuscriptPartRepository.list(db, ctx.workspaceId, bookId, PARTS_PER_MANUSCRIPT_MAX + 1));
            partId = parts.length > 0 ? parts[parts.length - 1].id : (await ManuscriptPartRepository.create(db, ctx.workspaceId, { bookId, manuscriptId: manuscript.id, title: null, rank: rankAmong([], {}) })).id;
        }
        const siblings = await ManuscriptChapterRepository.listForPart(db, ctx.workspaceId, partId, CHAPTERS_PER_MANUSCRIPT_MAX + 1);
        const place = await placeAmong(db, ctx, 'chapter', siblings, null, parsed, { bookId, parentId: partId });
        const chapter = await ManuscriptChapterRepository.create(db, ctx.workspaceId, { bookId, partId, title: name, rank: place.rank });
        await logEvent(ctx, { action: 'MANUSCRIPT_CHAPTER_CREATED', entityType: 'ManuscriptChapter', entityId: chapter.id, details: { bookId, partId } }, { db });
        await recordManuscriptRebalance(db, ctx, bookId, 'chapter', partId, place.rebalanced);
        return { id: chapter.id, outline: await outline(db, ctx, bookId) };
    });
}

export async function renameChapter(ctx: WorkspaceRequestContext, bookId: string, chapterId: string, input: unknown): Promise<OutlineView> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(chapterId);
    const name = title(RenameInput.parse(input).title);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        await requireChapter(db, ctx, bookId, id);
        await ManuscriptChapterRepository.rename(db, ctx.workspaceId, id, name);
        return outline(db, ctx, bookId);
    });
}

export async function moveChapter(ctx: WorkspaceRequestContext, bookId: string, chapterId: string, input: unknown): Promise<OutlineView> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(chapterId);
    const parsed = MoveChapterInput.parse(input);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        await requireChapter(db, ctx, bookId, id);
        await requirePart(db, ctx, bookId, parsed.partId);
        const siblings = await ManuscriptChapterRepository.listForPart(db, ctx.workspaceId, parsed.partId, CHAPTERS_PER_MANUSCRIPT_MAX + 1);
        const place = await placeAmong(db, ctx, 'chapter', siblings, id, parsed, { bookId, parentId: parsed.partId });
        await ManuscriptChapterRepository.move(db, ctx.workspaceId, id, { partId: parsed.partId, rank: place.rank });
        await recordManuscriptRebalance(db, ctx, bookId, 'chapter', parsed.partId, place.rebalanced);
        return outline(db, ctx, bookId);
    });
}

/**
 * Delete a chapter (`bible.edit`): SOFT (the D36 addendum, decision D). The chapter and its live scenes (`deletedWith`
 * CHAPTER) leave every list at once and wait in Recently deleted for 30 days, restorable whole; the undo toast is the
 * first way back. `confirmScenes` is no longer asked (it is accepted and ignored, for an older client).
 */
export async function deleteChapter(ctx: WorkspaceRequestContext, bookId: string, chapterId: string): Promise<{ id: string; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(chapterId);
    return runInWorkspaceContext(ctx, async (db) => {
        // A read-only book (past the plan's limit, #97) may lose parts to make room: deleting one is allowed
        // (owner decision 2026-12-05, the review's question 4); restoring one into it is not.
        // The sample book is read-only throughout (D44): not even a part of it is deleted.
        await assertNotSampleBook(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        await requireChapter(db, ctx, bookId, id);
        const sceneCount = await ManuscriptSceneRepository.softDeleteWith(db, ctx.workspaceId, bookId, [id], 'CHAPTER');
        if ((await ManuscriptChapterRepository.softDelete(db, ctx.workspaceId, bookId, id)) === 0) throw new NotFoundError('Chapter not found.');
        await logEvent(ctx, { action: 'MANUSCRIPT_CHAPTER_DELETED', entityType: 'ManuscriptChapter', entityId: id, details: { bookId, sceneCount } }, { db });
        return { id, outline: await outline(db, ctx, bookId) };
    });
}

// ─── Scenes ─────────────────────────────────────────────────────────

export async function createScene(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<{ id: string; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const parsed = CreateSceneInput.parse(input);
    const name = title(parsed.title);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        await requireChapter(db, ctx, bookId, parsed.chapterId);
        if ((await ManuscriptSceneRepository.count(db, ctx.workspaceId, bookId)) >= SCENES_PER_MANUSCRIPT_MAX) full('TOO_MANY_SCENES');
        const siblings = await ManuscriptSceneRepository.listForChapter(db, ctx.workspaceId, parsed.chapterId, CHILDREN_READ_MAX);
        const place = await placeAmong(db, ctx, 'scene', siblings, null, parsed, { bookId, parentId: parsed.chapterId });
        const scene = await ManuscriptSceneRepository.create(db, ctx.workspaceId, { bookId, chapterId: parsed.chapterId, title: name, rank: place.rank });
        await logEvent(ctx, { action: 'MANUSCRIPT_SCENE_CREATED', entityType: 'ManuscriptScene', entityId: scene.id, details: { bookId, chapterId: parsed.chapterId } }, { db });
        await recordManuscriptRebalance(db, ctx, bookId, 'scene', parsed.chapterId, place.rebalanced);
        return { id: scene.id, outline: await outline(db, ctx, bookId) };
    });
}

export async function moveScene(ctx: WorkspaceRequestContext, bookId: string, sceneId: string, input: unknown): Promise<OutlineView> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(sceneId);
    const parsed = MoveSceneInput.parse(input);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        if (!(await ManuscriptSceneRepository.head(db, ctx.workspaceId, bookId, id))) throw new NotFoundError('Scene not found.');
        await requireChapter(db, ctx, bookId, parsed.chapterId);
        const siblings = await ManuscriptSceneRepository.listForChapter(db, ctx.workspaceId, parsed.chapterId, CHILDREN_READ_MAX);
        const place = await placeAmong(db, ctx, 'scene', siblings, id, parsed, { bookId, parentId: parsed.chapterId });
        await ManuscriptSceneRepository.move(db, ctx.workspaceId, id, { chapterId: parsed.chapterId, rank: place.rank });
        await recordManuscriptRebalance(db, ctx, bookId, 'scene', parsed.chapterId, place.rebalanced);
        return outline(db, ctx, bookId);
    });
}

/**
 * Delete a scene (`bible.edit`). SOFT since 5.H-a (issue #71): the scene leaves the outline and every list at once,
 * and keeps its text, note, card, links, versions and research proposals for `SCENE_RESTORE_DAYS`, restorable from the
 * manuscript's Recently deleted list; then the daily `scene-purge` job deletes it for good. 5.1's undo toast is what
 * undoes a mistaken click before this runs.
 */
export async function deleteScene(ctx: WorkspaceRequestContext, bookId: string, sceneId: string): Promise<{ id: string; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(sceneId);
    return runInWorkspaceContext(ctx, async (db) => {
        // A read-only book (past the plan's limit, #97) may lose parts to make room: deleting one is allowed
        // (owner decision 2026-12-05, the review's question 4); restoring one into it is not.
        // The sample book is read-only throughout (D44): not even a part of it is deleted.
        await assertNotSampleBook(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        await ManuscriptRepository.lockScene(db, id);
        const head = await ManuscriptSceneRepository.head(db, ctx.workspaceId, bookId, id);
        // The scene's ROW, as every save takes it (a save waiting on it sees the scene deleted, never half of it).
        if (!head || !(await ManuscriptRepository.lockSceneRow(db, ctx.workspaceId, id))) throw new NotFoundError('Scene not found.');
        if ((await ManuscriptSceneRepository.softDelete(db, ctx.workspaceId, bookId, id)) === 0) throw new NotFoundError('Scene not found.');
        await logEvent(ctx, { action: 'MANUSCRIPT_SCENE_DELETED', entityType: 'ManuscriptScene', entityId: id, details: { bookId, chapterId: head.chapterId, wordCount: head.wordCount } }, { db });
        return { id, outline: await outline(db, ctx, bookId) };
    });
}

// ─── Recently deleted (Phase 5.H-a, issue #71; the D36 addendum, decision D) ─────

export type DeletedLevel = 'part' | 'chapter' | 'scene';

export interface DeletedItemView {
    level: DeletedLevel;
    id: string;
    title: string | null;
    /** The words it brings back: a scene's own, or the scenes a chapter's or part's deletion hid. */
    wordCount: number;
    /** The scenes it brings back (1 for a scene). */
    sceneCount: number;
    /** A chapter's restore also brings back none; a part's, the chapters its deletion hid. */
    chapterCount: number;
    /** Where it goes back: a scene's chapter, a chapter's part (null: untitled, or a part). */
    parentTitle: string | null;
    deletedAt: string;
    restorableUntil: string;
}

/**
 * A manuscript's Recently deleted, newest first (`bible.view`; restoring is `bible.edit`): its parts, chapters deleted
 * on their own under a live part, and scenes deleted on their own in a live chapter, each deleted in the last
 * `SCENE_RESTORE_DAYS` days by the database's clock. A row hidden by a deletion above it is that entry's, never its own
 * (it comes back with it). At most `DELETED_SCENES_LISTED_MAX`, a cut named (`truncated`).
 */
export async function listRecentlyDeleted(ctx: WorkspaceRequestContext, bookId: string): Promise<{ items: DeletedItemView[]; truncated: boolean }> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        const since = sceneRestoreCutoff(await ManuscriptRepository.dbNow(db));
        const take = DELETED_SCENES_LISTED_MAX + 1;
        const [parts, chapters, scenes] = [
            await ManuscriptPartRepository.listDeleted(db, ctx.workspaceId, bookId, since, take),
            await ManuscriptChapterRepository.listDeleted(db, ctx.workspaceId, bookId, since, take),
            await ManuscriptSceneRepository.listDeleted(db, ctx.workspaceId, bookId, since, take),
        ];
        // What each chapter or part brings back: the chapters and scenes its deletion hid.
        const partChapters = new Map<string, string[]>();
        for (const p of parts) partChapters.set(p.id, (await ManuscriptChapterRepository.listHiddenWithPart(db, ctx.workspaceId, bookId, p.id, CHAPTERS_PER_MANUSCRIPT_MAX + 1)).map((c) => c.id));
        const byPart = await ManuscriptSceneRepository.hiddenWith(db, ctx.workspaceId, bookId, [...partChapters.values()].flat(), 'PART');
        const byChapter = await ManuscriptSceneRepository.hiddenWith(db, ctx.workspaceId, bookId, chapters.map((c) => c.id), 'CHAPTER');
        const sum = (ids: readonly string[], of: ReadonlyMap<string, { scenes: number; words: number }>) =>
            ids.reduce((n, id) => ({ scenes: n.scenes + (of.get(id)?.scenes ?? 0), words: n.words + (of.get(id)?.words ?? 0) }), { scenes: 0, words: 0 });
        const view = (level: DeletedLevel, r: { id: string; title: string | null; deletedAt: Date | null }, more: { wordCount: number; sceneCount: number; chapterCount: number; parentTitle: string | null }): DeletedItemView => ({
            level,
            id: r.id,
            title: r.title,
            ...more,
            deletedAt: r.deletedAt!.toISOString(),
            restorableUntil: sceneRestorableUntil(r.deletedAt!).toISOString(),
        });
        const items: DeletedItemView[] = [
            ...parts.map((p) => {
                const ids = partChapters.get(p.id) ?? [];
                const n = sum(ids, byPart);
                return view('part', p, { wordCount: n.words, sceneCount: n.scenes, chapterCount: ids.length, parentTitle: null });
            }),
            ...chapters.map((c) => {
                const n = sum([c.id], byChapter);
                return view('chapter', c, { wordCount: n.words, sceneCount: n.scenes, chapterCount: 0, parentTitle: c.part.title });
            }),
            ...scenes.map((r) => view('scene', r, { wordCount: r.wordCount, sceneCount: 1, chapterCount: 0, parentTitle: r.chapter.title })),
        ].sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : a.deletedAt > b.deletedAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        return { items: items.slice(0, DELETED_SCENES_LISTED_MAX), truncated: items.length > DELETED_SCENES_LISTED_MAX };
    });
}

/** The manuscript holds as many as it may: a restore that would pass a bound is refused, naming it. */
async function assertRoomFor(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, add: { parts: number; chapters: number; scenes: number }): Promise<void> {
    if (add.parts > 0 && (await ManuscriptPartRepository.count(db, ctx.workspaceId, bookId)) + add.parts > PARTS_PER_MANUSCRIPT_MAX) full('TOO_MANY_PARTS');
    if (add.chapters > 0 && (await ManuscriptChapterRepository.count(db, ctx.workspaceId, bookId)) + add.chapters > CHAPTERS_PER_MANUSCRIPT_MAX) full('TOO_MANY_CHAPTERS');
    if (add.scenes > 0 && (await ManuscriptSceneRepository.count(db, ctx.workspaceId, bookId)) + add.scenes > SCENES_PER_MANUSCRIPT_MAX) full('TOO_MANY_SCENES');
}

/**
 * Its place back among its live siblings: the rank it held when it is free, else after the last of them. The rank
 * still says where it stood: a rebalance of its parent re-ranks the rows deleted on their own with the live ones
 * (`placeAmong`, A-52).
 */
async function placeBack<T extends { id: string; rank: string }>(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    level: 'part' | 'chapter' | 'scene',
    siblings: readonly T[],
    row: { id: string; rank: string },
    parent: { bookId: string; parentId: string },
) {
    const rank = row.rank;
    if (!siblings.some((s) => s.rank === rank)) return { rank, rebalanced: 0, placement: 'ORIGINAL' as const };
    const last = byRank(siblings).at(-1);
    const place = await placeAmong(db, ctx, level, siblings, row.id, last ? { after: last.id } : {}, parent);
    return { rank: place.rank, rebalanced: place.rebalanced, placement: 'AT_END' as const };
}

/** Its parent was deleted too: restore that first (the parent's own Recently deleted entry). */
function parentDeleted(level: 'chapter' | 'scene'): never {
    throw new ConflictError(level === 'scene' ? 'Its chapter is deleted: restore the chapter first.' : 'Its part is deleted: restore the part first.', { reason: 'PARENT_DELETED' });
}

/**
 * Bring back a scene deleted ON ITS OWN in the last 30 days (`bible.edit`), by the DATABASE's clock, with everything
 * it held: its text, note, card, links, versions and research proposals were kept, so nothing is rewritten but its
 * place. It goes back to its place in its chapter when no live scene holds that rank, else to the end of its chapter
 * (`placement` says which). Its chapter deleted too: 409 PARENT_DELETED (restore the chapter, and the scene is back in
 * this list). Past the window, never deleted, hidden by its chapter's or part's deletion, or another book's: 404. The
 * manuscript's scene bound still holds (409 TOO_MANY_SCENES). Audited with ids and counts.
 */
export async function restoreScene(ctx: WorkspaceRequestContext, bookId: string, sceneId: string): Promise<{ id: string; placement: 'ORIGINAL' | 'END_OF_CHAPTER'; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(sceneId);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        await ManuscriptRepository.lockScene(db, id);
        const since = sceneRestoreCutoff(await ManuscriptRepository.dbNow(db));
        const deleted = await ManuscriptSceneRepository.findDeleted(db, ctx.workspaceId, bookId, id, since);
        if (!deleted) throw new NotFoundError('Scene not found.');
        if (deleted.chapter.deletedAt !== null) parentDeleted('scene');
        await assertRoomFor(db, ctx, bookId, { parts: 0, chapters: 0, scenes: 1 });
        const siblings = await ManuscriptSceneRepository.listForChapter(db, ctx.workspaceId, deleted.chapterId, CHILDREN_READ_MAX);
        const place = await placeBack(db, ctx, 'scene', siblings, { id, rank: deleted.rank }, { bookId, parentId: deleted.chapterId });
        if ((await ManuscriptSceneRepository.restore(db, ctx.workspaceId, bookId, id, since, place.rank)) === 0) throw new NotFoundError('Scene not found.');
        const placement = place.placement === 'ORIGINAL' ? 'ORIGINAL' : 'END_OF_CHAPTER';
        await logEvent(ctx, { action: 'MANUSCRIPT_SCENE_UNDELETED', entityType: 'ManuscriptScene', entityId: id, details: { bookId, chapterId: deleted.chapterId, wordCount: deleted.wordCount, placement } }, { db });
        await recordManuscriptRebalance(db, ctx, bookId, 'scene', deleted.chapterId, place.rebalanced);
        return { id, placement, outline: await outline(db, ctx, bookId) };
    });
}

/**
 * Bring back a chapter deleted ON ITS OWN in the last 30 days (`bible.edit`), whole: the chapter and exactly the scenes
 * its deletion hid (`deletedWith` CHAPTER), each with everything it held. A scene deleted on its own before stays in
 * Recently deleted on its own clock. Back at its place in its part when that rank is free, else at the end of the
 * part. Its part deleted too: 409 PARENT_DELETED. The bounds hold (409 TOO_MANY_CHAPTERS / TOO_MANY_SCENES).
 */
export async function restoreChapter(ctx: WorkspaceRequestContext, bookId: string, chapterId: string): Promise<{ id: string; placement: 'ORIGINAL' | 'AT_END'; sceneCount: number; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(chapterId);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        const since = sceneRestoreCutoff(await ManuscriptRepository.dbNow(db));
        const deleted = await ManuscriptChapterRepository.findDeleted(db, ctx.workspaceId, bookId, id, since);
        if (!deleted) throw new NotFoundError('Chapter not found.');
        if (deleted.part.deletedAt !== null) parentDeleted('chapter');
        const hidden = (await ManuscriptSceneRepository.hiddenWith(db, ctx.workspaceId, bookId, [id], 'CHAPTER')).get(id) ?? { scenes: 0, words: 0 };
        await assertRoomFor(db, ctx, bookId, { parts: 0, chapters: 1, scenes: hidden.scenes });
        const siblings = await ManuscriptChapterRepository.listForPart(db, ctx.workspaceId, deleted.partId, CHAPTERS_PER_MANUSCRIPT_MAX + 1);
        const place = await placeBack(db, ctx, 'chapter', siblings, { id, rank: deleted.rank }, { bookId, parentId: deleted.partId });
        if ((await ManuscriptChapterRepository.restore(db, ctx.workspaceId, bookId, id, since, place.rank)) === 0) throw new NotFoundError('Chapter not found.');
        const sceneCount = await ManuscriptSceneRepository.restoreWith(db, ctx.workspaceId, bookId, [id], 'CHAPTER');
        await logEvent(ctx, { action: 'MANUSCRIPT_CHAPTER_UNDELETED', entityType: 'ManuscriptChapter', entityId: id, details: { bookId, partId: deleted.partId, sceneCount, placement: place.placement } }, { db });
        await recordManuscriptRebalance(db, ctx, bookId, 'chapter', deleted.partId, place.rebalanced);
        return { id, placement: place.placement, sceneCount, outline: await outline(db, ctx, bookId) };
    });
}

/**
 * Bring back a part deleted in the last 30 days (`bible.edit`), whole: the part, exactly the chapters its deletion hid
 * (`deletedWith` PART) and exactly the scenes it hid in them. A chapter or scene deleted on its own before stays in
 * Recently deleted on its own clock. Back at its place when that rank is free, else after the last part. The bounds
 * hold (409 TOO_MANY_*).
 */
export async function restorePart(ctx: WorkspaceRequestContext, bookId: string, partId: string): Promise<{ id: string; placement: 'ORIGINAL' | 'AT_END'; chapterCount: number; sceneCount: number; outline: OutlineView }> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(partId);
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        await ManuscriptRepository.lockStructure(db, bookId);
        await requireBook(db, ctx, bookId);
        const since = sceneRestoreCutoff(await ManuscriptRepository.dbNow(db));
        const deleted = await ManuscriptPartRepository.findDeleted(db, ctx.workspaceId, bookId, id, since);
        if (!deleted) throw new NotFoundError('Part not found.');
        const chapterIds = (await ManuscriptChapterRepository.listHiddenWithPart(db, ctx.workspaceId, bookId, id, CHAPTERS_PER_MANUSCRIPT_MAX + 1)).map((c) => c.id);
        const hidden = [...(await ManuscriptSceneRepository.hiddenWith(db, ctx.workspaceId, bookId, chapterIds, 'PART')).values()].reduce((n, h) => n + h.scenes, 0);
        await assertRoomFor(db, ctx, bookId, { parts: 1, chapters: chapterIds.length, scenes: hidden });
        const siblings = await ManuscriptPartRepository.list(db, ctx.workspaceId, bookId, PARTS_PER_MANUSCRIPT_MAX + 1);
        const place = await placeBack(db, ctx, 'part', siblings, { id, rank: deleted.rank }, { bookId, parentId: bookId });
        if ((await ManuscriptPartRepository.restore(db, ctx.workspaceId, bookId, id, since, place.rank)) === 0) throw new NotFoundError('Part not found.');
        const chapterCount = await ManuscriptChapterRepository.restoreWithPart(db, ctx.workspaceId, bookId, id);
        const sceneCount = await ManuscriptSceneRepository.restoreWith(db, ctx.workspaceId, bookId, chapterIds, 'PART');
        await logEvent(ctx, { action: 'MANUSCRIPT_PART_UNDELETED', entityType: 'ManuscriptPart', entityId: id, details: { bookId, chapterCount, sceneCount, placement: place.placement } }, { db });
        await recordManuscriptRebalance(db, ctx, bookId, 'part', deleted.manuscriptId, place.rebalanced);
        return { id, placement: place.placement, chapterCount, sceneCount, outline: await outline(db, ctx, bookId) };
    });
}
