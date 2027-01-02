/**
 * The D9 egress index holds ALL of the book's stored author text (A-30): a brief quoting a relation's own fields
 * (Phase 3.3), a scene's card (Phase 5.3, a deleted scene's too), a deleted part's or chapter's title (still stored
 * until its purge), a thread's title, note or drop reason, a map's sticky note, frame title or arrow label, or the
 * book's override of a series fact is refused BRIEF_QUOTES_BIBLE, as one quoting an element's field always was. So,
 * by the owner's decision 3 (2026-12-22), is one quoting an interview answer (a pick's note too) or a submission
 * material: a material's answer, an item of its newest version the author wrote, a query letter variant's personal
 * line, the workspace's author bio (its answers and its newest version). A brief in the author's own words still
 * passes, so the refusals are not the index refusing everything. The first test plants every column the shared
 * classification (tests/helpers/research-egress-classification.ts) calls INDEXED, so a label the index does not honour
 * fails here (final review, tests-6). The bio is held against a full member's brief only:
 * a collaborator is never shown it, so a refusal must not tell them that one exists (A-76).
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { createThread } from '@/app-layer/usecases/continuity';
import { createChapter, createPart, createScene, deleteChapter, deletePart, deleteScene } from '@/app-layer/usecases/manuscript';
import { saveSceneCard } from '@/app-layer/usecases/scene-card';
import { saveStoryMap } from '@/app-layer/usecases/story-maps';
import { createResearchBrief } from '@/app-layer/usecases/research-briefs';
import { startInterview } from '@/app-layer/usecases/interviews';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { createQueryVariant, editAuthorBio, editMaterial, getAuthorBio } from '@/app-layer/usecases/materials';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { memberContext } from '@/app-layer/member-context';
import { AppError } from '@/lib/errors/types';
import { AnswerRepository } from '@/app-layer/repositories/interview.repository';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { AgentRunRepository } from '@/app-layer/repositories/tools.repository';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { dispatchResearchRun } from '@/app-layer/usecases/research-briefs';
import { executeResearchRun } from '@/app-layer/usecases/research-run';
import { listResearchBriefs } from '@/app-layer/usecases/research-pages';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { MOUNTED_GATE } from '../helpers/research';
import { BOOK_INDEX_ANSWERS_MAX } from '@/app-layer/usecases/research-common';
import { INDEX_TEXT_MAX_CHARS } from '@/lib/research/query-egress';
import { fakeGenerator, fakeQuestion } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { seedMaterials } from '../helpers/materials';
import { seedMilestone } from '../helpers/milestones';
import { createPlan } from '@/app-layer/usecases/recombination-plans';
import { seedSourceLibrary } from '../helpers/sources';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';
import { indexedColumns } from '../helpers/research-egress-classification';
import { updateElementFields } from '@/app-layer/usecases/bible-elements';
import { saveSceneNote, saveSceneText, updateSceneMeta } from '@/app-layer/usecases/manuscript-scenes';

afterAll(async () => {
    await prisma.$disconnect();
});

const LOGLINE = 'A dye-house apprentice unpicks the guild that poisoned her river.';
const SUMMARY = 'Mira keeps the weavers fed by smuggling indigo past the toll bridge.';
const FIELD_VALUE = 'To buy back the flooded fulling mill her father lost at cards.';
const RELATION_NOTE = 'She owes the weavers a winter of wages from the frozen canal.';
const SCENE_TITLE = 'The night the ferryman refused the cobbler his crossing';
const SCENE_TEXT = 'Rain drummed on the signal tower while Tobias counted the convoy lanterns twice.';
const STORY_TIME = 'The second winter after the copper foundries closed';
const SCENE_NOTE = 'Check whether semaphore towers used shutters or swinging arms by then.';
const CARD_OUTCOME = 'The convoy sails without him and the harbour bell stays silent.';
const CARD_CHANGE = 'Tobias stops trusting the lighthouse keeper with the ledger key.';
const RELATION_FIELD = 'Mira secretly pays the strikers through the Ashworth mill ledger.';
const LIVE_CARD = 'Tobias must reach the signal tower before the convoy sails.';
const DELETED_CARD = 'Odile burns the harbour charts to protect her brother.';
const DELETED_PART = 'The winter the copper foundries froze';
const DELETED_CHAPTER = 'Lanterns over the drowned orchard';
const THREAD_TITLE = 'Who carved the walnut chess pieces';
const THREAD_NOTE = 'The carver signed every bishop with a crescent moon.';
const DROP_REASON = 'Cut with the abandoned glassblower subplot entirely.';
const MILESTONE_TITLE = 'Vertical slice before the lantern festival deadline';
const PLAN_TITLE = 'The ferryman carries the thief across before the flood';
const PLAN_NOTES = 'Keep the bargain at the ford secret until the lamplighter finally speaks';
const STICKY = 'Remember the falconer hides the treaty inside the drum.';
const FRAME = 'Smugglers tunnel beneath the abbey cellars';
const ARROW = 'bribes the harbourmaster with forged pearls';
const OVERRIDE_MARK = 'Kzr';
const ANSWER = 'Mira learned to forge signatures from her grandmother the notary.';
const PICK_NOTE = 'Because the weavers never forgave the burning of the dye house.';
const MATERIAL_MARK = 'Quillon';
const MATERIAL_ITEM = 'A lighthouse keeper’s daughter sings to the drowned bells each winter.';
const VARIANT_LINE = 'Your essay on tidal folklore changed how I plotted the flood chapters.';
const RUN_GOAL = 'Block out the drowned chapel so the bell rope hangs over the crypt stairs.';
const BIO_ITEM = 'She restores clock towers across the northern valleys for a living.';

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
    const bookId = (await createBook(ctx, { title: 'The Mill Strike', logline: LOGLINE })).id;
    const mira = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mira Ashworth', summary: SUMMARY });
    await updateElementFields(ctx, bookId, mira.id, { fields: [{ key: 'want', value: FIELD_VALUE }], baseVersion: mira.versionNumber });
    const guild = await createElement(ctx, bookId, { kind: 'FACTION', name: 'The Weavers' });
    const rel = await addRelation(ctx, bookId, { fromElementId: mira.id, toElementId: guild.id, type: 'member_of', note: RELATION_NOTE });
    await saveRelationFields(ctx, bookId, rel.id, { baseVersion: 1, fields: [{ key: 'terms', value: RELATION_FIELD }] });

    const chapter = await createChapter(ctx, bookId, { title: 'Chapter one' });
    const live = await createScene(ctx, bookId, { chapterId: chapter.id, title: SCENE_TITLE });
    const saved = await saveSceneText(ctx, bookId, live.id, { html: `<p>${SCENE_TEXT}</p>`, baseRevision: 0 });
    await updateSceneMeta(ctx, bookId, live.id, { baseRevision: saved.revision, storyTime: STORY_TIME });
    await saveSceneNote(ctx, bookId, live.id, { note: SCENE_NOTE, baseNoteVersion: 0 });
    await saveSceneCard(ctx, bookId, live.id, { baseVersion: 0, goal: LIVE_CARD, conflict: null, outcome: CARD_OUTCOME, change: CARD_CHANGE });
    const gone = await createScene(ctx, bookId, { chapterId: chapter.id, title: 'The charts' });
    await saveSceneCard(ctx, bookId, gone.id, { baseVersion: 0, goal: null, conflict: DELETED_CARD, outcome: null, change: null });
    await deleteScene(ctx, bookId, gone.id);
    const part = await createPart(ctx, bookId, { title: DELETED_PART });
    await deletePart(ctx, bookId, part.id);
    const emptyChapter = await createChapter(ctx, bookId, { title: DELETED_CHAPTER });
    await deleteChapter(ctx, bookId, emptyChapter.id);

    await createThread(ctx, bookId, { kind: 'CLUE', title: THREAD_TITLE, note: THREAD_NOTE });
    await seedMilestone(ctx, bookId, MILESTONE_TITLE);
    await createPlan(ctx, bookId, { title: PLAN_TITLE, notes: PLAN_NOTES });
    await createThread(ctx, bookId, { kind: 'PROMISE', title: 'A second lamp', state: 'DROPPED', dropReason: DROP_REASON });
    await saveStoryMap(ctx, bookId, 'relationship', {
        expectedVersion: 0,
        nodes: [],
        edges: [],
        freeform: [
            { id: 'shape:egress-note', typeName: 'shape', type: 'note', x: 0, y: 0, props: { text: STICKY } },
            { id: 'shape:egress-frame', typeName: 'shape', type: 'frame', x: 0, y: 200, props: { w: 400, h: 300, name: FRAME } },
            { id: 'shape:egress-arrow', typeName: 'shape', type: 'arrow', x: 0, y: 600, props: { text: ARROW, start: { x: 0, y: 0 }, end: { x: 100, y: 0 } } },
        ],
    });
    await seedSourceLibrary(ctx, bookId, OVERRIDE_MARK);

    // An interview answer, and the note given with a pick.
    const open = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId: mira.id, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
    const openQ = open.round!.questions.find((q) => q.kind === 'OPEN')!;
    await answerQuestion(ctx, bookId, open.session.id, openQ.id, { text: ANSWER });
    const pick = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId: guild.id, depth: 2, detail: 3 }, {
        generator: fakeGenerator({ mutate: (q) => fakeQuestion(q.elementId!, q.targetsFieldKeys[0], ['CHOICE']) }),
        embedder: stubQuestionEmbedder,
    });
    const pickQ = pick.round!.questions.find((q) => q.kind === 'CHOICE')!;
    await answerQuestion(ctx, bookId, pick.session.id, pickQ.id, { choice: pickQ.options![0], text: PICK_NOTE });

    // The submission materials: a material's answers (seeded), an item of its newest version the author wrote, a
    // variant's personal line, the workspace's author bio (its answers, seeded, and an item of its newest version).
    await seedMaterials(ctx, bookId, MATERIAL_MARK);
    await editMaterial(ctx, bookId, 'QUERY_LETTER', { baseVersion: 1, items: [{ text: MATERIAL_ITEM }] });
    await createQueryVariant(ctx, bookId, { agentName: 'Agent Ines', personalLine: VARIANT_LINE });
    await editAuthorBio(ctx, { baseVersion: 1, items: [{ text: BIO_ITEM }] });

    // What the author asked of a run on a game's engine project (13.2). A novel holds none today; the read is one for both.
    const link = await prisma.gameProjectLink.create({ data: { workspaceId: ctx.workspaceId, bookId, tool: 'BLENDER', rootPath: '/projects/chapel', rootKey: 'f'.repeat(64) } });
    await runInWorkspaceContext(ctx, (db) =>
        AgentRunRepository.create(db, ctx.workspaceId, { bookId, projectLinkId: link.id, specDocumentId: null, goal: RUN_GOAL, asked: null, catalogueVersion: 1, maxCalls: 10, maxMinutes: 10, requestedById: ctx.userId }),
    );

    // In the author's own words: nothing of the stored text, so nothing is refused (the index is not refusing everything).
    expect(await refusalOf(ctx, bookId, 'How were mill wages paid in the 1840s?')).toBeNull();

    // One brief at least for every column the classification calls INDEXED (final review, tests-6): a column labelled
    // so that the index does not read is a brief that passes here, and one with no brief planted fails the check below.
    const quoted: ReadonlyArray<readonly [column: string, where: string, question: string]> = [
        ['Book.logline', 'logline', `Is it plausible that ${LOGLINE}`],
        ['BibleElement.summary', 'elementSummary', `Did ${SUMMARY}`],
        ['BibleField.value', 'fieldValue', `${FIELD_VALUE}: how did gambling debts work?`],
        ['BibleRelation.note', 'relationNote', `${RELATION_NOTE}`],
        ['BibleRelationField.value', 'relationField', `Is it plausible that ${RELATION_FIELD}`],
        ['ManuscriptScene.title', 'sceneTitle', `${SCENE_TITLE}: was there a toll?`],
        ['ManuscriptScene.text', 'sceneText', `${SCENE_TEXT}`],
        ['ManuscriptScene.storyTime', 'storyTime', `${STORY_TIME}: when was that?`],
        ['ManuscriptScene.note', 'sceneNote', `${SCENE_NOTE}`],
        ['SceneCard.goal', 'liveCard', `Could ${LIVE_CARD}`],
        ['SceneCard.conflict', 'deletedSceneCard', `Would ${DELETED_CARD}`],
        ['SceneCard.outcome', 'cardOutcome', `${CARD_OUTCOME}`],
        ['SceneCard.change', 'cardChange', `Why might ${CARD_CHANGE}`],
        ['ManuscriptPart.title', 'deletedPart', `${DELETED_PART}: what happened?`],
        ['ManuscriptChapter.title', 'deletedChapter', `${DELETED_CHAPTER}: was that a custom?`],
        ['StoryThread.title', 'threadTitle', `${THREAD_TITLE}?`],
        ['StoryThread.note', 'threadNote', `Did ${THREAD_NOTE}`],
        ['StoryThread.dropReason', 'dropReason', `${DROP_REASON}`],
        ['GameMilestone.title', 'milestoneTitle', `${MILESTONE_TITLE}: is that realistic?`],
        ['RecombinationPlan.planTitle', 'planTitle', `${PLAN_TITLE}: is that realistic?`],
        ['RecombinationPlan.planNotes', 'planNotes', `${PLAN_NOTES}`],
        ['StoryMap.freeformJson', 'stickyNote', `${STICKY}`],
        ['StoryMap.freeformJson', 'frameTitle', `${FRAME}: did they exist?`],
        ['StoryMap.freeformJson', 'arrowLabel', `Could a smuggler who ${ARROW} escape?`],
        ['StoryFactOverride.text', 'override', `In this book Mara ${OVERRIDE_MARK} stays: is that plausible?`],
        ['Answer.text', 'interviewAnswer', `Is it likely ${ANSWER}`],
        ['Answer.text', 'pickNote', `${PICK_NOTE}`],
        ['MaterialAnswer.text', 'materialAnswer', `Wren ${MATERIAL_MARK} must choose between her village and her brother: is that a strong hook?`],
        ['MaterialVersion.content', 'materialVersionItem', `${MATERIAL_ITEM}`],
        ['QueryLetterVariant.personalLine', 'variantLine', `${VARIANT_LINE}`],
        ['AgentRun.goal', 'runGoal', `${RUN_GOAL}`],
        ['AuthorBioAnswer.text', 'bioAnswer', `Maren ${MATERIAL_MARK} worked for twenty years as a river engineer: what did they do?`],
        ['AuthorBioVersion.content', 'bioVersionItem', `${BIO_ITEM}`],
    ];
    expect([...new Set(quoted.map(([column]) => column))].sort()).toEqual(indexedColumns());
    const refusals: Record<string, string | null> = {};
    for (const [column, where, question] of quoted) refusals[`${column} (${where})`] = await refusalOf(ctx, bookId, question);
    expect(refusals).toEqual(Object.fromEntries(quoted.map(([column, where]) => [`${column} (${where})`, 'BRIEF_QUOTES_BIBLE'])));
});

async function checkOf(ctx: ReturnType<typeof workspaceCtx>, bookId: string, question: string): Promise<unknown> {
    try {
        await createResearchBrief(ctx, bookId, { question, purpose: 'Research for the book.', depth: 'QUICK' });
        return null;
    } catch (e) {
        if (!(e instanceof AppError)) throw e;
        return (e.details as { check?: unknown } | undefined)?.check ?? e.code;
    }
}

it('reads the answers only after the bible and the manuscript, and only while the index has room; past their own bound it refuses every brief', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'The Long Book' })).id;
    const pages = jest.spyOn(AnswerRepository, 'pageTextsForIndex');
    const own = 'How were mill wages paid in the 1840s?';
    try {
        // A book whose bible alone passes the index's character bound: its index is incomplete, so the answers are not read.
        const realFind = BookRepository.find;
        const longLogline = async (...args: Parameters<typeof realFind>) => {
            const found = await realFind(...args);
            return found ? { ...found, logline: 'spindle '.repeat(Math.ceil(INDEX_TEXT_MAX_CHARS / 8) + 1) } : found;
        };
        const find = jest.spyOn(BookRepository, 'find').mockImplementation(longLogline as unknown as typeof realFind);
        try {
            expect(await checkOf(ctx, bookId, own)).toBe('INDEX_INCOMPLETE');
        } finally {
            find.mockRestore();
        }
        expect(pages).not.toHaveBeenCalled();
        // A book holding more answer rows than the index reads: incomplete, never vouched for in part.
        let n = 0;
        const answerPages = (rows: (take: number) => number) =>
            (async (_db: unknown, _ws: unknown, _book: unknown, _after: unknown, take: number) =>
                Array.from({ length: rows(take) }, () => ({ id: `a${String((n += 1)).padStart(8, '0')}`, text: null }))) as unknown as typeof AnswerRepository.pageTextsForIndex;
        pages.mockImplementation(answerPages((take) => take));
        expect(await checkOf(ctx, bookId, own)).toBe('INDEX_INCOMPLETE');
        expect(n).toBe(BOOK_INDEX_ANSWERS_MAX + 1);
        // At the bound exactly, the book is indexed whole and a brief in the author's own words passes.
        n = 0;
        pages.mockImplementation(answerPages((take) => Math.min(take, BOOK_INDEX_ANSWERS_MAX - n)));
        expect(await checkOf(ctx, bookId, own)).toBeNull();
        expect(n).toBe(BOOK_INDEX_ANSWERS_MAX);
    } finally {
        pages.mockRestore();
    }
});

it('holds a full member’s brief to the author bio, and never a collaborator’s, who is not shown it (A-76)', async () => {
    const owner = workspaceCtx(await createAccount());
    const bookId = (await createBook(owner, { title: 'The Clock Towers' })).id;
    await seedMaterials(owner, bookId, MATERIAL_MARK);
    await editAuthorBio(owner, { baseVersion: 1, items: [{ text: BIO_ITEM }] });
    await createQueryVariant(owner, bookId, { agentName: 'Agent Ines', personalLine: VARIANT_LINE });

    const email = uniqueEmail('co-author');
    const account = await createAccount({ email });
    const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds: [bookId] }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    const membership = await prisma.workspaceMembership.findFirstOrThrow({
        where: { workspaceId: owner.workspaceId, userId: account.userId },
        select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    const coAuthor = memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, membership);
    expect(coAuthor.permissions.workspace.shared).toBe(false);
    expect(coAuthor.permissions.bible.edit).toBe(true);
    // The co-author is not shown the bio.
    await expect(getAuthorBio(coAuthor)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const quoted = {
        bioVersionItem: `${BIO_ITEM}`,
        bioAnswer: `Maren ${MATERIAL_MARK} worked for twenty years as a river engineer: what did they do?`,
    };
    for (const question of Object.values(quoted)) {
        // The OWNER's brief quoting the bio is refused, as before.
        expect(await refusalOf(owner, bookId, question)).toBe('BRIEF_QUOTES_BIBLE');
        // The co-author's identical brief is not: a refusal would tell them a bio exists and holds the phrase.
        expect(await refusalOf(coAuthor, bookId, question)).toBeNull();
    }
    // The co-author's briefs are still held to the book's own words and materials, which they are shown.
    expect(await refusalOf(coAuthor, bookId, `${VARIANT_LINE}`)).toBe('BRIEF_QUOTES_BIBLE');
});

it('reads only the answer rows that carry words: a pick given with no note adds nothing and counts toward no bound', async () => {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'The Dye House' })).id;
    const guild = await createElement(ctx, bookId, { kind: 'FACTION', name: 'The Dyers' });
    const pick = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId: guild.id, depth: 2, detail: 3 }, {
        generator: fakeGenerator({ mutate: (q) => fakeQuestion(q.elementId!, q.targetsFieldKeys[0], ['CHOICE']) }),
        embedder: stubQuestionEmbedder,
    });
    const [bare, noted] = pick.round!.questions.filter((q) => q.kind === 'CHOICE');
    expect(noted).toBeDefined();
    await answerQuestion(ctx, bookId, pick.session.id, bare.id, { choice: bare.options![0] });
    await answerQuestion(ctx, bookId, pick.session.id, noted.id, { choice: noted.options![0], text: PICK_NOTE });
    const rows = await runInWorkspaceContext(ctx, (db) => AnswerRepository.pageTextsForIndex(db, ctx.workspaceId, bookId, null, 100));
    expect(rows.map((r) => r.text)).toEqual([PICK_NOTE]);
});

it('a run refused at its start because the book is past the index’s bound records the check, so the page does not ask for a rephrasing', async () => {
    const undo = setFakeApiKey();
    try {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'The Longest Book' })).id;
        const brief = await createResearchBrief(ctx, bookId, { question: 'How were mill wages paid in the 1840s?', purpose: 'Research for the book.', depth: 'QUICK' });
        const { runId } = await dispatchResearchRun(ctx, bookId, brief.id, { gate: MOUNTED_GATE, enqueue: async () => undefined });
        // The book grows past the index's bound before the run starts (the run's own reads of the book only ask that it stands).
        const realFind = BookRepository.find;
        const longLogline = async (...args: Parameters<typeof realFind>) => {
            const found = await realFind(...args);
            return found ? { ...found, logline: 'spindle '.repeat(Math.ceil(INDEX_TEXT_MAX_CHARS / 8) + 1) } : found;
        };
        const find = jest.spyOn(BookRepository, 'find').mockImplementation(longLogline as unknown as typeof realFind);
        try {
            expect(await executeResearchRun({ workspaceId: ctx.workspaceId, runId }, { gate: MOUNTED_GATE })).toEqual({ ran: true, outcome: 'BRIEF_QUOTES_BIBLE' });
        } finally {
            find.mockRestore();
        }
        const { briefs } = await listResearchBriefs(ctx, bookId);
        expect(briefs[0].latestRun).toMatchObject({ outcome: 'BRIEF_QUOTES_BIBLE', metrics: { errorCode: 'INDEX_INCOMPLETE' } });
    } finally {
        undo();
    }
});
