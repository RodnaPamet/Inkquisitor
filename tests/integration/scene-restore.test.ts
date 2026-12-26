/**
 * Restorable scenes (Phase 5.H-a, issue #71), against a real database:
 *
 *   - a deleted scene goes to its manuscript's Recently deleted for 30 days and comes back WHOLE: its text, note,
 *     card, element and beat links, every version, and its research proposals (owner: proposals follow the scene);
 *   - back at its place, or at the end of its chapter when a live scene took that place;
 *   - while deleted it is hidden from every list and read: the outline, the editor, the beat's scenes and the plot
 *     board's cards, word search, the research run's review, the draft reading's due scenes, the interview list;
 *   - after 30 days (the database's clock) the daily purge deletes it for good, its versions, notes, card versions
 *     and proposals with it; the database refuses any earlier hard delete, whoever asks, and a deleted chapter's
 *     cascade still passes; a scene past its window cannot be restored.
 */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createChapter, createPart, createScene, deleteChapter, deletePart, deleteScene, getManuscriptOutline, listRecentlyDeleted, restoreChapter, restorePart, restoreScene } from '@/app-layer/usecases/manuscript';
import { checkpointScene, getScene, listBeatScenes, listSceneVersions, saveSceneText, updateSceneMeta } from '@/app-layer/usecases/manuscript-scenes';
import { getSceneCard, saveSceneCard } from '@/app-layer/usecases/scene-card';
import { getStoryMap, saveStoryMap } from '@/app-layer/usecases/story-maps';
import { searchBook } from '@/app-layer/usecases/book-search';
import { createResearchBrief, dispatchResearchRun } from '@/app-layer/usecases/research-briefs';
import { executeResearchRun } from '@/app-layer/usecases/research-run';
import { getResearchRunReview } from '@/app-layer/usecases/research-pages';
import { acceptResearchProposal } from '@/app-layer/usecases/research-review';
import { purgeDeletedScenes } from '@/app-layer/usecases/scene-purge';
import { SceneDraftReadRepository } from '@/app-layer/repositories/draft-facts.repository';
import { defaultResearcher } from '@/lib/research/model-seam';
import { NotFoundError } from '@/lib/errors/types';
import { fakeAnthropic, setFakeApiKey, type FakeTurn } from '../helpers/fake-anthropic';
import { gatherEvents, MOUNTED_GATE, type FakePage } from '../helpers/research';
import { backdateChapterDeletion, backdatePartDeletion, backdateSceneDeletion } from '../helpers/scene-purge';
import { createAccount, workspaceCtx } from '../helpers/workspaces';
import { ORDER_RANK_MAX } from '@/lib/bible/story-order';

let undoKey: () => void;
beforeAll(() => {
    undoKey = setFakeApiKey();
});
afterAll(async () => {
    undoKey();
    await prisma.$disconnect();
});

const PAGE: FakePage = { url: 'https://maritime.example.org/fog', title: 'Signals in fog', text: 'In fog, ships fired guns or rang bells at fixed intervals, because flags and lanterns could not be seen.' };
const NOTE = 'In fog, ships fired guns or rang bells at fixed intervals.';

function researchTurns(): FakeTurn[] {
    const finding = { claim: NOTE, summary: PAGE.text, confidence: 'HIGH', citations: [{ ref: 'web.1', quote: PAGE.text }] };
    const fit = { proposals: [{ op: 'SCENE_NOTE', elementId: null, fieldKey: null, value: NOTE, newKind: null, newName: null, newSummary: null, rationale: 'The scene is set in fog.', cites: ['f1'], sceneRef: 's2' }], noFit: [] };
    return [
        { kind: 'events', events: gatherEvents({ query: 'how ships signalled in fog', pages: [PAGE] }) },
        { kind: 'respond', answer: () => ({ kind: 'text', text: JSON.stringify({ findings: [finding] }) }) },
        { kind: 'respond', answer: () => ({ kind: 'text', text: JSON.stringify(fit) }) },
    ];
}

/** A scene holding everything a scene can: text and versions, a note from an accepted research proposal, a card, links. */
async function fullScene() {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'The Cape' })).id;
    const mara = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Quell' });
    const beat = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The fog' });
    const chapter = await createChapter(ctx, bookId, { title: 'Chapter three' });
    const before = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'Before' })).id;
    const sceneId = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'Fog off the cape' })).id;
    const after = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'After' })).id;
    const first = await saveSceneText(ctx, bookId, sceneId, { html: '<p>Mara stood at the rail and watched the lanterns drift through the fog.</p>', baseRevision: 0 });
    const second = await saveSceneText(ctx, bookId, sceneId, { html: '<p>Mara stood at the rail. The lanterns drifted closer through the fog.</p>', baseRevision: first.revision });
    await checkpointScene(ctx, bookId, sceneId, { revision: second.revision });
    const meta = await updateSceneMeta(ctx, bookId, sceneId, { baseRevision: second.revision, linkedElementIds: [mara.id], beatElementIds: [beat.id] });
    await saveSceneCard(ctx, bookId, sceneId, { baseVersion: 0, goal: 'Warn the other ship.', conflict: 'Nobody can see.', outcome: null, change: null });

    const brief = await createResearchBrief(ctx, bookId, { question: 'How did ships signal to each other in fog?', purpose: 'My captain must warn another ship.', scopeElementIds: [mara.id], scopeChapterIds: [chapter.id], depth: 'QUICK' });
    const fake = fakeAnthropic(researchTurns());
    const { runId } = await dispatchResearchRun(ctx, bookId, brief.id, { gate: MOUNTED_GATE, enqueue: async () => undefined });
    await executeResearchRun({ workspaceId: ctx.workspaceId, runId }, { gate: MOUNTED_GATE, researcher: (c) => defaultResearcher(c, { fetch: fake.fetch }) });
    const proposal = (await getResearchRunReview(ctx, bookId, runId)).sceneNotes[0];
    await acceptResearchProposal(ctx, bookId, proposal.id, {});

    // The plot board draws the beat, so its cards can be read.
    const empty = await getStoryMap(ctx, bookId, 'plot');
    await saveStoryMap(ctx, bookId, 'plot', { expectedVersion: empty.version, nodes: [{ elementId: beat.id, x: 0, y: 0, w: 200, h: 88, lane: null }], edges: [], freeform: [] });
    return { ctx, bookId, chapterId: chapter.id, sceneId, before, after, maraId: mara.id, beatId: beat.id, runId, proposalId: proposal.id, revision: meta.revision };
}

const sceneIdsOf = (outline: Awaited<ReturnType<typeof getManuscriptOutline>>) => outline.parts.flatMap((p) => p.chapters.flatMap((c) => c.scenes.map((s) => s.id)));

describe('a deleted scene comes back whole', () => {
    it('restores its text, note, card, links, history and research proposals, at its place; hidden everywhere meanwhile', async () => {
        const f = await fullScene();
        const scene = await getScene(f.ctx, f.bookId, f.sceneId);
        const card = await getSceneCard(f.ctx, f.bookId, f.sceneId);
        const versions = await listSceneVersions(f.ctx, f.bookId, f.sceneId);
        expect(versions.versions.length).toBeGreaterThanOrEqual(2);
        expect((await getResearchRunReview(f.ctx, f.bookId, f.runId)).sceneNotes.map((p) => p.id)).toEqual([f.proposalId]);
        expect((await searchBook(f.ctx, f.bookId, { q: 'lanterns' })).hits.map((h) => h.sceneId)).toContain(f.sceneId);

        await deleteScene(f.ctx, f.bookId, f.sceneId);

        // HIDDEN from every list and read.
        expect(sceneIdsOf(await getManuscriptOutline(f.ctx, f.bookId))).toEqual([f.before, f.after]);
        await expect(getScene(f.ctx, f.bookId, f.sceneId)).rejects.toBeInstanceOf(NotFoundError);
        await expect(getSceneCard(f.ctx, f.bookId, f.sceneId)).rejects.toBeInstanceOf(NotFoundError);
        expect((await listBeatScenes(f.ctx, f.bookId, f.beatId)).scenes).toEqual([]);
        expect((await getStoryMap(f.ctx, f.bookId, 'plot')).beatScenes.flatMap((b) => b.scenes.map((s) => s.sceneId))).not.toContain(f.sceneId);
        expect((await getStoryMap(f.ctx, f.bookId, 'plot')).beatScenes.find((b) => b.beatElementId === f.beatId)?.total ?? 0).toBe(0);
        const search = await searchBook(f.ctx, f.bookId, { q: 'lanterns' });
        expect(search.hits.map((h) => h.sceneId)).not.toContain(f.sceneId);
        expect(search.coverage.scenes).toBe(2);
        expect((await getResearchRunReview(f.ctx, f.bookId, f.runId)).sceneNotes).toEqual([]);
        const due = await runInWorkspaceContext(f.ctx, (db) => SceneDraftReadRepository.dueScenes(db, f.ctx.workspaceId, f.bookId, 100));
        expect(due.map((d) => d.sceneId)).not.toContain(f.sceneId);
        await expect(saveSceneText(f.ctx, f.bookId, f.sceneId, { html: '<p>x</p>', baseRevision: f.revision })).rejects.toBeInstanceOf(NotFoundError);
        // ... and listed in Recently deleted, by the database's clock.
        const listed = await listRecentlyDeleted(f.ctx, f.bookId);
        expect(listed.items.map((s) => [s.level, s.id])).toEqual([['scene', f.sceneId]]);
        const [{ skew }] = await prisma.$queryRaw<Array<{ skew: number }>>`SELECT abs(extract(epoch FROM ("deletedAt" - (now() AT TIME ZONE 'UTC'))))::float AS "skew" FROM "ManuscriptScene" WHERE "id" = ${f.sceneId}`;
        expect(skew).toBeLessThan(60);
        expect((await getManuscriptOutline(f.ctx, f.bookId)).totals.recentlyDeleted).toBe(1);

        const restored = await restoreScene(f.ctx, f.bookId, f.sceneId);
        expect(restored.placement).toBe('ORIGINAL');
        expect(sceneIdsOf(restored.outline)).toEqual([f.before, f.sceneId, f.after]);
        expect(await getScene(f.ctx, f.bookId, f.sceneId)).toEqual(scene);
        expect(await getSceneCard(f.ctx, f.bookId, f.sceneId)).toEqual(card);
        expect(await listSceneVersions(f.ctx, f.bookId, f.sceneId)).toEqual(versions);
        expect((await getResearchRunReview(f.ctx, f.bookId, f.runId)).sceneNotes.map((p) => p.id)).toEqual([f.proposalId]);
        expect((await listBeatScenes(f.ctx, f.bookId, f.beatId)).scenes.map((s) => s.sceneId)).toEqual([f.sceneId]);
        expect((await searchBook(f.ctx, f.bookId, { q: 'lanterns' })).hits.map((h) => h.sceneId)).toContain(f.sceneId);
        expect((await listRecentlyDeleted(f.ctx, f.bookId)).items).toEqual([]);
        const audit = await prisma.auditLog.findMany({ where: { workspaceId: f.ctx.workspaceId, entityId: f.sceneId }, select: { action: true } });
        expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['MANUSCRIPT_SCENE_DELETED', 'MANUSCRIPT_SCENE_UNDELETED']));
    });

    it('goes to the end of its chapter when a live scene has taken its place', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Places' })).id;
        const chapter = await createChapter(ctx, bookId, { title: 'One' });
        const a = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'A' })).id;
        const x = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'X' })).id;
        await deleteScene(ctx, bookId, x);
        // The new last scene takes the rank X held (placed after A, as X was).
        const y = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'Y' })).id;
        const ranks = await prisma.manuscriptScene.findMany({ where: { id: { in: [x, y] } }, select: { id: true, rank: true } });
        expect(new Set(ranks.map((r) => r.rank)).size).toBe(1);
        const restored = await restoreScene(ctx, bookId, x);
        expect(restored.placement).toBe('END_OF_CHAPTER');
        expect(sceneIdsOf(restored.outline)).toEqual([a, y, x]);
    });
});

describe('a restore after its parent was rebalanced (audit A-52)', () => {
    /** A 64-character key just after `base`: the gap between them is spent, as about three hundred inserts leave it. */
    const spent = (base: string, last: string) => `${base}${'0'.repeat(ORDER_RANK_MAX - base.length - 1)}${last}`;
    const setRank = (table: 'scene' | 'chapter' | 'part', id: string, rank: string) =>
        table === 'scene'
            ? prisma.manuscriptScene.update({ where: { id }, data: { rank } })
            : table === 'chapter'
              ? prisma.manuscriptChapter.update({ where: { id }, data: { rank } })
              : prisma.manuscriptPart.update({ where: { id }, data: { rank } });

    it('a scene deleted on its own goes back where it was, though a rebalance gave every live scene a new rank', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Rebalanced' })).id;
        const chapter = await createChapter(ctx, bookId, { title: 'One' });
        const ids: string[] = [];
        for (const t of ['A', 'B', 'X', 'C', 'D']) ids.push((await createScene(ctx, bookId, { chapterId: chapter.id, title: t })).id);
        const [sa, sb, sx, sc, sd] = ids;
        // Ranks late in the alphabet, the gap between A and B spent: an insert there rebalances the chapter.
        await setRank('scene', sa, 'y');
        await setRank('scene', sb, spent('y', '1'));
        await setRank('scene', sx, spent('y', '2'));
        await setRank('scene', sc, spent('y', '3'));
        await setRank('scene', sd, 'z');
        await deleteScene(ctx, bookId, sx);
        const made = await createScene(ctx, bookId, { chapterId: chapter.id, title: 'New', after: sa, before: sb });
        expect(await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId, action: 'MANUSCRIPT_ORDER_REBALANCED' } })).toBe(1);
        expect(sceneIdsOf(made.outline)).toEqual([sa, made.id, sb, sc, sd]);
        // Back between B and C, where it was — and the answer says so truthfully.
        const restored = await restoreScene(ctx, bookId, sx);
        expect(restored.placement).toBe('ORIGINAL');
        expect(sceneIdsOf(restored.outline)).toEqual([sa, made.id, sb, sx, sc, sd]);
    });

    it('a chapter deleted on its own, and a part, go back where they were after their siblings were rebalanced', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Rebalanced parts' })).id;
        const parts: string[] = [];
        for (const t of ['P1', 'P2', 'PX', 'P3']) parts.push((await createPart(ctx, bookId, { title: t })).id);
        const chapters: string[] = [];
        for (const t of ['C1', 'C2', 'CX', 'C3']) chapters.push((await createChapter(ctx, bookId, { title: t, partId: parts[0] })).id);
        const ranks = ['y', spent('y', '1'), spent('y', '2'), 'z'];
        for (let i = 0; i < 4; i++) {
            await setRank('part', parts[i], ranks[i]);
            await setRank('chapter', chapters[i], ranks[i]);
        }
        await deleteChapter(ctx, bookId, chapters[2]);
        await deletePart(ctx, bookId, parts[2]);
        const newChapter = await createChapter(ctx, bookId, { title: 'New chapter', partId: parts[0], after: chapters[0], before: chapters[1] });
        const newPart = await createPart(ctx, bookId, { title: 'New part', after: parts[0], before: parts[1] });
        const partIds = (o: Awaited<ReturnType<typeof getManuscriptOutline>>) => o.parts.map((p) => p.id);
        const chapterIds = (o: Awaited<ReturnType<typeof getManuscriptOutline>>) => o.parts.find((p) => p.id === parts[0])!.chapters.map((c) => c.id);
        expect(chapterIds(newPart.outline)).toEqual([chapters[0], newChapter.id, chapters[1], chapters[3]]);
        const chapterBack = await restoreChapter(ctx, bookId, chapters[2]);
        expect(chapterBack.placement).toBe('ORIGINAL');
        expect(chapterIds(chapterBack.outline)).toEqual([chapters[0], newChapter.id, chapters[1], chapters[2], chapters[3]]);
        const partBack = await restorePart(ctx, bookId, parts[2]);
        expect(partBack.placement).toBe('ORIGINAL');
        expect(partIds(partBack.outline)).toEqual([parts[0], newPart.id, parts[1], parts[2], parts[3]]);
    });
});

describe('the 30-day window and the purge', () => {
    it('refuses any hard delete before the purge is due, whoever asks; a purged chapter’s cascade still passes', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Guard' })).id;
        const chapter = await createChapter(ctx, bookId, { title: 'One' });
        const live = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'Live' })).id;
        const gone = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'Gone' })).id;
        await deleteScene(ctx, bookId, gone);
        // The superuser and app_user alike.
        await expect(prisma.manuscriptScene.delete({ where: { id: live } })).rejects.toThrow(/SCENE_DELETE_NOT_DUE/);
        await expect(prisma.manuscriptScene.delete({ where: { id: gone } })).rejects.toThrow(/SCENE_DELETE_NOT_DUE/);
        await expect(runInWorkspaceContext(ctx, (db) => db.manuscriptScene.deleteMany({ where: { id: gone } }))).rejects.toThrow(/SCENE_DELETE_NOT_DUE/);
        // The chapter is SOFT too (the D36 addendum): its own hard delete is refused until its purge is due...
        await deleteChapter(ctx, bookId, chapter.id);
        await expect(prisma.manuscriptChapter.delete({ where: { id: chapter.id } })).rejects.toThrow(/CHAPTER_DELETE_NOT_DUE/);
        await expect(prisma.manuscriptScene.delete({ where: { id: live } })).rejects.toThrow(/SCENE_DELETE_NOT_DUE/);
        // ... and once it is, its cascade takes every scene under it, whatever each one's own clock says.
        await backdateChapterDeletion(chapter.id);
        await prisma.manuscriptChapter.delete({ where: { id: chapter.id } });
        expect(await prisma.manuscriptScene.count({ where: { id: { in: [live, gone] } } })).toBe(0);
    });

    it('cannot restore a scene past its window, and the purge then deletes it with its history and proposals', async () => {
        const f = await fullScene();
        await deleteScene(f.ctx, f.bookId, f.sceneId);
        // Not yet due: the purge leaves it.
        await purgeDeletedScenes();
        expect(await prisma.manuscriptScene.count({ where: { id: f.sceneId } })).toBe(1);

        await backdateSceneDeletion(f.sceneId, 31);
        await expect(restoreScene(f.ctx, f.bookId, f.sceneId)).rejects.toBeInstanceOf(NotFoundError);
        expect((await listRecentlyDeleted(f.ctx, f.bookId)).items).toEqual([]);

        const result = await purgeDeletedScenes();
        expect(result).toMatchObject({ failed: 0 });
        expect(result.purged).toBeGreaterThanOrEqual(1);
        expect(result.failed).toBe(0);
        const left = await runWithoutRls({ reason: 'test' }, async (db) => ({
            scene: await db.manuscriptScene.count({ where: { id: f.sceneId } }),
            versions: await db.sceneVersion.count({ where: { sceneId: f.sceneId } }),
            notes: await db.sceneNoteVersion.count({ where: { sceneId: f.sceneId } }),
            cardVersions: await db.sceneCardVersion.count({ where: { sceneId: f.sceneId } }),
            card: await db.sceneCard.count({ where: { sceneId: f.sceneId } }),
            links: await db.sceneElementLink.count({ where: { sceneId: f.sceneId } }),
            beats: await db.sceneBeatLink.count({ where: { sceneId: f.sceneId } }),
            proposals: await db.researchProposal.count({ where: { id: f.proposalId } }),
        }));
        expect(left).toEqual({ scene: 0, versions: 0, notes: 0, cardVersions: 0, card: 0, links: 0, beats: 0, proposals: 0 });
        // The other scenes and the book's other history stand; the purge is on the record (ids and counts).
        expect(sceneIdsOf(await getManuscriptOutline(f.ctx, f.bookId))).toEqual([f.before, f.after]);
        const purged = await prisma.auditLog.findFirst({ where: { workspaceId: f.ctx.workspaceId, action: 'MANUSCRIPT_SCENE_PURGED', entityId: f.sceneId }, select: { detailsJson: true } });
        expect(purged?.detailsJson).toMatchObject({ bookId: f.bookId, versionCount: expect.any(Number), noteVersionCount: expect.any(Number), cardVersionCount: expect.any(Number) });
    });

    it('the history trigger refuses deleting a standing scene’s versions even with the purge’s marker', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Marker' })).id;
        const chapter = await createChapter(ctx, bookId, { title: 'One' });
        const sceneId = (await createScene(ctx, bookId, { chapterId: chapter.id, title: 'Live' })).id;
        await saveSceneText(ctx, bookId, sceneId, { html: '<p>Kept.</p>', baseRevision: 0 });
        await expect(
            prisma.$transaction(async (tx) => {
                await tx.$executeRaw`SELECT set_config('inkquisitor.scene_purge', ${sceneId}, true)`;
                await tx.sceneVersion.deleteMany({ where: { sceneId } });
            }),
        ).rejects.toThrow(/SCENE_VERSION_APPEND_ONLY/);
    });
});

// ─── Restorable chapters and parts (the D36 addendum, decision D) ────────────

const chapterIdsOf = (outline: Awaited<ReturnType<typeof getManuscriptOutline>>) => outline.parts.flatMap((p) => p.chapters.map((c) => c.id));

describe('a deleted chapter or part comes back whole', () => {
    it('a deleted chapter hides its scenes everywhere, and comes back with them — never with a scene deleted on its own', async () => {
        const f = await fullScene();
        const scene = await getScene(f.ctx, f.bookId, f.sceneId);
        const versions = await listSceneVersions(f.ctx, f.bookId, f.sceneId);
        // A scene deleted ON ITS OWN before the chapter: its own entry and clock.
        await deleteScene(f.ctx, f.bookId, f.after);
        const deleted = await deleteChapter(f.ctx, f.bookId, f.chapterId);

        // HIDDEN from every list and read, as a deleted scene is.
        expect(chapterIdsOf(deleted.outline)).not.toContain(f.chapterId);
        expect(sceneIdsOf(deleted.outline)).toEqual([]);
        await expect(getScene(f.ctx, f.bookId, f.sceneId)).rejects.toBeInstanceOf(NotFoundError);
        await expect(createScene(f.ctx, f.bookId, { chapterId: f.chapterId, title: 'Into a deleted chapter' })).rejects.toBeInstanceOf(NotFoundError);
        expect((await listBeatScenes(f.ctx, f.bookId, f.beatId)).scenes).toEqual([]);
        expect((await getStoryMap(f.ctx, f.bookId, 'plot')).beatScenes.flatMap((b) => b.scenes.map((s) => s.sceneId))).toEqual([]);
        expect((await searchBook(f.ctx, f.bookId, { q: 'lanterns' })).hits.map((h) => h.sceneId)).not.toContain(f.sceneId);
        expect((await getResearchRunReview(f.ctx, f.bookId, f.runId)).sceneNotes).toEqual([]);
        const due = await runInWorkspaceContext(f.ctx, (db) => SceneDraftReadRepository.dueScenes(db, f.ctx.workspaceId, f.bookId, 100));
        expect(due.map((d) => d.sceneId)).toEqual([]);

        // Recently deleted lists the CHAPTER (with the two scenes its deletion hid), not the scene deleted on its own,
        // which is inside it and comes back to the list with it.
        const listed = await listRecentlyDeleted(f.ctx, f.bookId);
        expect(listed.items.map((i) => [i.level, i.id, i.sceneCount])).toEqual([['chapter', f.chapterId, 2]]);
        await expect(restoreScene(f.ctx, f.bookId, f.after)).rejects.toMatchObject({ details: { reason: 'PARENT_DELETED' } });

        const restored = await restoreChapter(f.ctx, f.bookId, f.chapterId);
        expect(restored).toMatchObject({ placement: 'ORIGINAL', sceneCount: 2 });
        expect(sceneIdsOf(restored.outline)).toEqual([f.before, f.sceneId]);
        // Whole — but the scene after it was deleted on its own and is not back, so nothing follows it yet.
        expect(await getScene(f.ctx, f.bookId, f.sceneId)).toEqual({ ...scene, nextSceneId: null });
        expect(await listSceneVersions(f.ctx, f.bookId, f.sceneId)).toEqual(versions);
        expect((await getResearchRunReview(f.ctx, f.bookId, f.runId)).sceneNotes.map((p) => p.id)).toEqual([f.proposalId]);
        expect((await listBeatScenes(f.ctx, f.bookId, f.beatId)).scenes.map((s) => s.sceneId)).toEqual([f.sceneId]);
        // The scene deleted on its own stays deleted, back in the list on its own clock.
        expect((await listRecentlyDeleted(f.ctx, f.bookId)).items.map((i) => [i.level, i.id])).toEqual([['scene', f.after]]);
        await restoreScene(f.ctx, f.bookId, f.after);
        expect(sceneIdsOf(await getManuscriptOutline(f.ctx, f.bookId))).toEqual([f.before, f.sceneId, f.after]);
        const audit = await prisma.auditLog.findMany({ where: { workspaceId: f.ctx.workspaceId, entityId: f.chapterId }, select: { action: true } });
        expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['MANUSCRIPT_CHAPTER_DELETED', 'MANUSCRIPT_CHAPTER_UNDELETED']));
    });

    it('a deleted part comes back with the chapters and scenes its deletion hid; a chapter deleted on its own stays deleted', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Parts' })).id;
        const first = await createPart(ctx, bookId, { title: 'One' });
        const part = await createPart(ctx, bookId, { title: 'Two' });
        const c1 = (await createChapter(ctx, bookId, { title: 'C1', partId: part.id })).id;
        const c2 = (await createChapter(ctx, bookId, { title: 'C2', partId: part.id })).id;
        const a = (await createScene(ctx, bookId, { chapterId: c1, title: 'A' })).id;
        const b = (await createScene(ctx, bookId, { chapterId: c2, title: 'B' })).id;
        await deleteChapter(ctx, bookId, c2);
        await expect(deletePart(ctx, bookId, part.id)).rejects.toMatchObject({ details: { reason: 'NOT_EMPTY', scenes: 1 } });
        const deleted = await deletePart(ctx, bookId, part.id, 1);
        expect(deleted.outline.parts.map((p) => p.id)).toEqual([first.id]);
        expect((await listRecentlyDeleted(ctx, bookId)).items.map((i) => [i.level, i.id, i.chapterCount, i.sceneCount])).toEqual([['part', part.id, 1, 1]]);
        await expect(restoreChapter(ctx, bookId, c2)).rejects.toMatchObject({ details: { reason: 'PARENT_DELETED' } });
        await expect(createChapter(ctx, bookId, { title: 'Into a deleted part', partId: part.id })).rejects.toBeInstanceOf(NotFoundError);

        // A new part takes the deleted one's place meanwhile: the restore goes to the end.
        const third = await createPart(ctx, bookId, { title: 'Three' });
        const restored = await restorePart(ctx, bookId, part.id);
        expect(restored).toMatchObject({ placement: 'AT_END', chapterCount: 1, sceneCount: 1 });
        expect(restored.outline.parts.map((p) => p.id)).toEqual([first.id, third.id, part.id]);
        expect(chapterIdsOf(restored.outline)).toEqual([c1]);
        expect(sceneIdsOf(restored.outline)).toEqual([a]);
        // The chapter deleted on its own is back in the list, and restores with its own scene.
        expect((await listRecentlyDeleted(ctx, bookId)).items.map((i) => [i.level, i.id])).toEqual([['chapter', c2]]);
        await restoreChapter(ctx, bookId, c2);
        expect(sceneIdsOf(await getManuscriptOutline(ctx, bookId))).toEqual([a, b]);
    });

    it('a restore is refused once its window has passed, and the purge then takes the chapter or part with everything under it', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Purge' })).id;
        const part = await createPart(ctx, bookId, { title: 'Doomed part' });
        const pc = (await createChapter(ctx, bookId, { title: 'In the part', partId: part.id })).id;
        const ps = (await createScene(ctx, bookId, { chapterId: pc, title: 'In the part' })).id;
        await saveSceneText(ctx, bookId, ps, { html: '<p>Part prose.</p>', baseRevision: 0 });
        await checkpointScene(ctx, bookId, ps, { revision: 1 });
        const keep = await createPart(ctx, bookId, { title: 'Kept part' });
        const chapter = (await createChapter(ctx, bookId, { title: 'Doomed chapter', partId: keep.id })).id;
        const cs = (await createScene(ctx, bookId, { chapterId: chapter, title: 'In the chapter' })).id;
        await saveSceneText(ctx, bookId, cs, { html: '<p>Chapter prose.</p>', baseRevision: 0 });
        await checkpointScene(ctx, bookId, cs, { revision: 1 });
        const standing = (await createChapter(ctx, bookId, { title: 'Standing', partId: keep.id })).id;
        const standingScene = (await createScene(ctx, bookId, { chapterId: standing, title: 'Standing' })).id;

        await deleteChapter(ctx, bookId, chapter);
        await deletePart(ctx, bookId, part.id, 1);
        // Not due: the purge leaves both, and the database refuses an earlier hard delete whoever asks.
        await purgeDeletedScenes();
        expect(await prisma.manuscriptChapter.count({ where: { id: chapter } })).toBe(1);
        await expect(prisma.manuscriptPart.delete({ where: { id: part.id } })).rejects.toThrow(/PART_DELETE_NOT_DUE/);
        await expect(runInWorkspaceContext(ctx, (db) => db.manuscriptChapter.deleteMany({ where: { id: chapter } }))).rejects.toThrow(/CHAPTER_DELETE_NOT_DUE/);

        await backdateChapterDeletion(chapter);
        await backdatePartDeletion(part.id);
        await expect(restoreChapter(ctx, bookId, chapter)).rejects.toBeInstanceOf(NotFoundError);
        await expect(restorePart(ctx, bookId, part.id)).rejects.toBeInstanceOf(NotFoundError);
        expect((await listRecentlyDeleted(ctx, bookId)).items).toEqual([]);

        const result = await purgeDeletedScenes();
        expect(result.failed).toBe(0);
        expect(result.levels.chapter.purged).toBeGreaterThanOrEqual(1);
        expect(result.levels.part.purged).toBeGreaterThanOrEqual(1);
        const left = await runWithoutRls({ reason: 'test' }, async (db) => ({
            parts: await db.manuscriptPart.count({ where: { id: part.id } }),
            chapters: await db.manuscriptChapter.count({ where: { id: { in: [pc, chapter] } } }),
            scenes: await db.manuscriptScene.count({ where: { id: { in: [ps, cs] } } }),
            versions: await db.sceneVersion.count({ where: { sceneId: { in: [ps, cs] } } }),
        }));
        expect(left).toEqual({ parts: 0, chapters: 0, scenes: 0, versions: 0 });
        // What stands, stands.
        expect(sceneIdsOf(await getManuscriptOutline(ctx, bookId))).toEqual([standingScene]);
        const purged = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: { in: ['MANUSCRIPT_CHAPTER_PURGED', 'MANUSCRIPT_PART_PURGED'] } }, select: { action: true, entityId: true, detailsJson: true } });
        expect(purged).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ action: 'MANUSCRIPT_CHAPTER_PURGED', entityId: chapter, detailsJson: expect.objectContaining({ sceneCount: 1, versionCount: 1 }) }),
                expect.objectContaining({ action: 'MANUSCRIPT_PART_PURGED', entityId: part.id, detailsJson: expect.objectContaining({ chapterCount: 1, sceneCount: 1, versionCount: 1 }) }),
            ]),
        );
    });

    it('a chapter whose place a live chapter took goes back at the end of its part, and restores once', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Bounds' })).id;
        const chapter = (await createChapter(ctx, bookId, { title: 'One' })).id;
        await createScene(ctx, bookId, { chapterId: chapter, title: 'S' });
        await deleteChapter(ctx, bookId, chapter);
        // The chapter's place stays its own: a deleted chapter's rank is free to a live one meanwhile.
        const other = (await createChapter(ctx, bookId, { title: 'Two' })).id;
        expect((await restoreChapter(ctx, bookId, chapter)).placement).toBe('AT_END');
        expect(chapterIdsOf(await getManuscriptOutline(ctx, bookId))).toEqual([other, chapter]);
        await expect(restoreChapter(ctx, bookId, chapter)).rejects.toBeInstanceOf(NotFoundError);
    });
});
