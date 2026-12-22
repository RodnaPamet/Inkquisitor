/**
 * The D9 egress index holds ALL of the book's stored author text (A-30): a brief quoting a relation's own fields
 * (Phase 3.3), a scene's card (Phase 5.3, a deleted scene's too), a deleted part's or chapter's title (still stored
 * until its purge), a thread's title, note or drop reason, a map's sticky note, or the book's override of a series
 * fact is refused BRIEF_QUOTES_BIBLE, as one quoting an element's field always was. A brief in the author's own words
 * still passes, so the refusals are not the index refusing everything.
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { createThread } from '@/app-layer/usecases/continuity';
import { createChapter, createPart, createScene, deleteChapter, deletePart, deleteScene } from '@/app-layer/usecases/manuscript';
import { saveSceneCard } from '@/app-layer/usecases/scene-card';
import { saveStoryMap } from '@/app-layer/usecases/story-maps';
import { createResearchBrief } from '@/app-layer/usecases/research-briefs';
import { AppError } from '@/lib/errors/types';
import { seedSourceLibrary } from '../helpers/sources';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(async () => {
    await prisma.$disconnect();
});

const RELATION_FIELD = 'Mira secretly pays the strikers through the Ashworth mill ledger.';
const LIVE_CARD = 'Tobias must reach the signal tower before the convoy sails.';
const DELETED_CARD = 'Odile burns the harbour charts to protect her brother.';
const DELETED_PART = 'The winter the copper foundries froze';
const DELETED_CHAPTER = 'Lanterns over the drowned orchard';
const THREAD_TITLE = 'Who carved the walnut chess pieces';
const THREAD_NOTE = 'The carver signed every bishop with a crescent moon.';
const DROP_REASON = 'Cut with the abandoned glassblower subplot entirely.';
const STICKY = 'Remember the falconer hides the treaty inside the drum.';
const OVERRIDE_MARK = 'Kzr';

async function refusalOf(ctx: ReturnType<typeof workspaceCtx>, bookId: string, question: string): Promise<string | null> {
    try {
        await createResearchBrief(ctx, bookId, { question, purpose: 'Research for the book.', depth: 'QUICK' });
        return null;
    } catch (e) {
        if (!(e instanceof AppError)) throw e;
        return String((e.details as { reason?: unknown } | undefined)?.reason ?? e.code);
    }
}

it('refuses a brief quoting any of the book’s stored author text, and passes one in the author’s own words', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'The Mill Strike' })).id;
    const mira = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mira Ashworth' });
    const guild = await createElement(ctx, bookId, { kind: 'FACTION', name: 'The Weavers' });
    const rel = await addRelation(ctx, bookId, { fromElementId: mira.id, toElementId: guild.id, type: 'member_of' });
    await saveRelationFields(ctx, bookId, rel.id, { baseVersion: 1, fields: [{ key: 'terms', value: RELATION_FIELD }] });

    const chapter = await createChapter(ctx, bookId, { title: 'Chapter one' });
    const live = await createScene(ctx, bookId, { chapterId: chapter.id, title: 'The tower' });
    await saveSceneCard(ctx, bookId, live.id, { baseVersion: 0, goal: LIVE_CARD, conflict: null, outcome: null, change: null });
    const gone = await createScene(ctx, bookId, { chapterId: chapter.id, title: 'The charts' });
    await saveSceneCard(ctx, bookId, gone.id, { baseVersion: 0, goal: null, conflict: DELETED_CARD, outcome: null, change: null });
    await deleteScene(ctx, bookId, gone.id);
    const part = await createPart(ctx, bookId, { title: DELETED_PART });
    await deletePart(ctx, bookId, part.id);
    const emptyChapter = await createChapter(ctx, bookId, { title: DELETED_CHAPTER });
    await deleteChapter(ctx, bookId, emptyChapter.id);

    await createThread(ctx, bookId, { kind: 'CLUE', title: THREAD_TITLE, note: THREAD_NOTE });
    await createThread(ctx, bookId, { kind: 'PROMISE', title: 'A second lamp', state: 'DROPPED', dropReason: DROP_REASON });
    await saveStoryMap(ctx, bookId, 'relationship', {
        expectedVersion: 0,
        nodes: [],
        edges: [],
        freeform: [{ id: 'shape:egress-note', typeName: 'shape', type: 'note', x: 0, y: 0, props: { text: STICKY } }],
    });
    await seedSourceLibrary(ctx, bookId, OVERRIDE_MARK);

    // In the author's own words: nothing of the stored text, so nothing is refused (the index is not refusing everything).
    expect(await refusalOf(ctx, bookId, 'How were mill wages paid in the 1840s?')).toBeNull();

    const quoted: Record<string, string> = {
        relationField: `Is it plausible that ${RELATION_FIELD}`,
        liveCard: `Could ${LIVE_CARD}`,
        deletedSceneCard: `Would ${DELETED_CARD}`,
        deletedPart: `${DELETED_PART}: what happened?`,
        deletedChapter: `${DELETED_CHAPTER}: was that a custom?`,
        threadTitle: `${THREAD_TITLE}?`,
        threadNote: `Did ${THREAD_NOTE}`,
        dropReason: `${DROP_REASON}`,
        stickyNote: `${STICKY}`,
        override: `In this book Mara ${OVERRIDE_MARK} stays: is that plausible?`,
    };
    const refusals: Record<string, string | null> = {};
    for (const [where, question] of Object.entries(quoted)) refusals[where] = await refusalOf(ctx, bookId, question);
    expect(refusals).toEqual(Object.fromEntries(Object.keys(quoted).map((k) => [k, 'BRIEF_QUOTES_BIBLE'])));
});
