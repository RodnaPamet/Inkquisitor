/**
 * A book's readiness against a real database (Phase 6.1, D38): the read model `getBookReadiness` builds, through the
 * product's own usecases — every item computed from the rows as they stand, NOTHING cached past a change (roadmap 6.H
 * item 4: each change below is followed by a read that must show it), rule 6 over an empty book, the publishing path
 * (chosen, cleared, audited with the value only, refused to a reader), a promise dropped on purpose (its reason
 * required, encrypted, cleared on reopening, a reason-less dropped thread from before 6.1 not handled), the prose
 * checks' "reviewed" by the text the check read (a details-only save keeps a check standing), and isolation.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { createBook, deleteBook } from '@/app-layer/usecases/books';
import { patchBook } from '../helpers/books';
import { createElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { createThread, deleteThread, dismissStaleFlag, getContinuityPage, updateThread } from '@/app-layer/usecases/continuity';
import { createChapter, createScene, deleteChapter, deleteScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText, updateSceneMeta } from '@/app-layer/usecases/manuscript-scenes';
import { saveSceneCard } from '@/app-layer/usecases/scene-card';
import { executeProseCheck } from '@/app-layer/usecases/prose-check-run';
import { dismissProseFinding, getSceneProseChecks, saveProseCheckSettings } from '@/app-layer/usecases/prose-checks';
import { getBookReadiness, setPublishingPath } from '@/app-layer/usecases/readiness';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import type { BookReadinessView, ReadinessItemId, ReadinessItemResult } from '@/lib/readiness/vocabulary';
import { answerAbout, citeAnswers } from '../helpers/continuity';
import { seedMaterials } from '../helpers/materials';
import { seedFactLayer } from '../helpers/facts';
import { seedDraftMismatch } from '../helpers/manuscript';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { decideFactProposal } from '@/app-layer/usecases/fact-proposals';
import { decideDraftMismatch } from '@/app-layer/usecases/draft-mismatches';
import { saveMaterialAnswers } from '@/app-layer/usecases/materials';
import { addMember, createAccount, createBareUser, uniqueEmail, workspaceCtx } from '../helpers/workspaces';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { memberContext } from '@/app-layer/member-context';

afterAll(() => prisma.$disconnect());

jest.setTimeout(120_000);

function itemOf(v: BookReadinessView, id: ReadinessItemId, path?: 'TRADITIONAL' | 'SELF_PUBLISHING'): ReadinessItemResult {
    const pool = id.startsWith('submission.') ? v.submission.filter((c) => !path || c.path === path).flatMap((c) => c.items) : v.stages.flatMap((s) => s.items);
    const found = pool.find((i) => i.id === id);
    if (!found) throw new Error(`no item ${id}`);
    return found;
}

async function newBook(ctx: ReturnType<typeof workspaceCtx>, extra: Record<string, unknown> = {}) {
    return createBook(ctx, { title: `Readiness ${randomBytes(3).toString('hex')}`, ...extra });
}

const PREMISE_FIELDS = [
    { key: 'central_character', value: 'A lighthouse keeper' },
    { key: 'starting_situation', value: '<p>The light fails on the longest night.</p>' },
    { key: 'central_conflict', value: '<p>The harbour master wants the light dark.</p>' },
    { key: 'stakes', value: 'The ferry and everyone on it' },
    { key: 'story_question', value: 'Will the light burn again?' },
];

describe('an empty book (rule 6)', () => {
    it('no item over nothing is done: each says not assessed, and why; both final checklists show', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        const v = await getBookReadiness(ctx, book.id);
        expect(v.path).toBeNull();
        expect(v.submission.map((c) => c.path)).toEqual(['TRADITIONAL', 'SELF_PUBLISHING']);
        expect(itemOf(v, 'concept.premise')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_PREMISE' });
        expect(itemOf(v, 'outline.core_fields')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_OUTLINE_ELEMENTS' });
        expect(itemOf(v, 'outline.beats_placed')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_BEATS' });
        expect(itemOf(v, 'outline.contradictions')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_FACTS' });
        expect(itemOf(v, 'draft.scenes_pov_outcome')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_SCENES' });
        expect(itemOf(v, 'revision.threads')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_THREADS' });
        expect(itemOf(v, 'revision.prose_checks')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_SCENES' });
        expect(itemOf(v, 'revision.stale_entries')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NOTHING_FROM_ANSWERS' });
        expect(itemOf(v, 'concept.logline').status).toBe('MISSING');
        const all = [...v.stages.flatMap((s) => s.items), ...v.submission.flatMap((c) => c.items)];
        expect(all.some((i) => i.status === 'DONE')).toBe(false);
    });
});

describe('never cached past a change (6.H item 4)', () => {
    it('each change is in the very next read', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        expect(itemOf(await getBookReadiness(ctx, book.id), 'concept.logline').status).toBe('MISSING');
        await patchBook(ctx, book.id, { logline: 'A keeper must relight the lamp before the ferry comes in.', genre: 'Literary fiction', audience: 'Adult' });
        let v = await getBookReadiness(ctx, book.id);
        expect(itemOf(v, 'concept.logline').status).toBe('DONE');
        expect(itemOf(v, 'concept.genre_audience').status).toBe('DONE');
        expect(v.details).toEqual({ logline: 'A keeper must relight the lamp before the ferry comes in.', genre: 'Literary fiction', audience: 'Adult', penName: null, version: 2 });

        // The premise: created (its core fields empty), then filled field by field.
        const premise = await createElement(ctx, book.id, { kind: 'PREMISE', name: 'The seed' });
        v = await getBookReadiness(ctx, book.id);
        expect(itemOf(v, 'concept.premise')).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 0, total: 5 } });
        expect(itemOf(v, 'concept.premise').missing.entries).toEqual([{ kind: 'ELEMENT', id: premise.id, elementKind: 'PREMISE', name: 'The seed', missingFields: 5, link: { to: 'element', elementId: premise.id } }]);
        await updateElementFields(ctx, book.id, premise.id, { fields: PREMISE_FIELDS.slice(0, 4), baseVersion: premise.versionNumber });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'concept.premise').measure).toEqual({ kind: 'ratio', done: 4, total: 5 });
        await updateElementFields(ctx, book.id, premise.id, { fields: PREMISE_FIELDS.slice(4), baseVersion: premise.versionNumber + 1 });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'concept.premise').status).toBe('DONE');
        // And clearing one again shows at once.
        await updateElementFields(ctx, book.id, premise.id, { fields: [{ key: 'stakes', value: null }], baseVersion: premise.versionNumber + 2 });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'concept.premise').status).toBe('MISSING');

        // A scene: no POV, no outcome; then each given.
        const character = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Wren' });
        const chapter = await createChapter(ctx, book.id, { title: 'One' });
        const scene = await createScene(ctx, book.id, { chapterId: chapter.id, title: 'The dark lamp' });
        v = await getBookReadiness(ctx, book.id);
        expect(itemOf(v, 'draft.scenes_pov_outcome').missing.entries).toEqual([
            { kind: 'SCENE', id: scene.id, position: 1, title: 'The dark lamp', lacks: ['POV', 'OUTCOME'], notes: 0, link: { to: 'sceneCard', sceneId: scene.id } },
        ]);
        expect(itemOf(v, 'submission.no_empty_scenes', 'TRADITIONAL').status).toBe('MISSING');
        const saved = await saveSceneText(ctx, book.id, scene.id, { html: '<p>The lamp was dark when Wren climbed the stair.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        await updateSceneMeta(ctx, book.id, scene.id, { baseRevision: saved.revision, povElementId: character.id });
        v = await getBookReadiness(ctx, book.id);
        expect(itemOf(v, 'draft.scenes_pov_outcome').missing.entries[0]).toMatchObject({ lacks: ['OUTCOME'] });
        expect(itemOf(v, 'submission.no_empty_scenes', 'TRADITIONAL').status).toBe('DONE');
        await saveSceneCard(ctx, book.id, scene.id, { baseVersion: 0, goal: null, conflict: null, outcome: 'No, and the ferry is already out.', change: null });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'draft.scenes_pov_outcome').status).toBe('DONE');
        // The word count is assessed against the range its genre names (literary fiction for adults) — and is short.
        expect(itemOf(await getBookReadiness(ctx, book.id), 'draft.word_count')).toMatchObject({ status: 'MISSING', measure: { kind: 'words', position: 'BELOW', range: { key: 'adult-literary', reviewed: false } } });
        await patchBook(ctx, book.id, { genre: 'Gardening' });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'draft.word_count')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'GENRE_UNMAPPED' });
    });
});

describe('never cached past a change: the outline, continuity, the draft and the path (6.H-a, item 4)', () => {
    it('each of them is in the very next read', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx, { genre: 'Literary fiction', audience: 'Adult' });

        // A beat: created unplaced, then placed in the story order.
        const beat = await createElement(ctx, book.id, { kind: 'PLOT_BEAT', name: 'The light fails' });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'outline.beats_placed')).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 0, total: 1 } });
        await moveElementInOrder(ctx, book.id, beat.id, { baseVersion: beat.versionNumber, after: null, before: null });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'outline.beats_placed')).toMatchObject({ status: 'DONE', measure: { kind: 'ratio', done: 1, total: 1 } });

        // A contradiction: raised by the fact layer, then decided.
        await seedFactLayer(ctx, book.id, 'cache');
        expect(itemOf(await getBookReadiness(ctx, book.id), 'outline.contradictions')).toMatchObject({ status: 'MISSING', measure: { kind: 'open', open: 1 } });
        const contradiction = (await getContinuityPage(ctx, book.id)).contradictions.items[0];
        await decideFactProposal(ctx, book.id, contradiction.id, { decision: 'INVALIDATE' });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'outline.contradictions')).toMatchObject({ status: 'DONE', measure: { kind: 'open', open: 0 } });

        // A promise: open, then paid off.
        const promise = await createThread(ctx, book.id, { kind: 'PROMISE', title: 'The second lamp' });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.threads').status).toBe('MISSING');
        await updateThread(ctx, book.id, promise.id, { baseVersion: 1, state: 'PAID_OFF' });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.threads').status).toBe('DONE');

        // A draft mismatch: raised by the night's reading, then decided.
        const chapter = await createChapter(ctx, book.id, { title: 'One' });
        const { mismatchId, sceneId } = await seedDraftMismatch(ctx, book.id, chapter.id);
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.draft_mismatches')).toMatchObject({ status: 'MISSING', measure: { kind: 'open', open: 1 } });
        await decideDraftMismatch(ctx, book.id, mismatchId, { decision: 'BOTH_TRUE', explanation: 'Her eyes change colour in lamplight.' });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.draft_mismatches')).toMatchObject({ status: 'DONE', measure: { kind: 'open', open: 0 } });

        // The word count moves with the words.
        const before = itemOf(await getBookReadiness(ctx, book.id), 'draft.word_count').measure;
        const scene = await prisma.manuscriptScene.findUniqueOrThrow({ where: { id: sceneId }, select: { revision: true } });
        await saveSceneText(ctx, book.id, sceneId, { html: `<p>${'Word '.repeat(500)}</p>`, baseRevision: scene.revision }, { enqueueProseCheck: async () => undefined });
        const after = itemOf(await getBookReadiness(ctx, book.id), 'draft.word_count').measure;
        expect(before).toMatchObject({ kind: 'words' });
        expect(after).toMatchObject({ kind: 'words', words: 500 });
        expect(after).not.toEqual(before);

        // The path: chosen, then cleared.
        await setPublishingPath(ctx, book.id, { path: 'TRADITIONAL' });
        expect((await getBookReadiness(ctx, book.id)).submission.map((c) => c.path)).toEqual(['TRADITIONAL']);
        await setPublishingPath(ctx, book.id, { path: null });
        expect((await getBookReadiness(ctx, book.id)).submission.map((c) => c.path)).toEqual(['TRADITIONAL', 'SELF_PUBLISHING']);
    });
});

describe('submission materials on the checklist (6.H-a, #91)', () => {
    it('no material is not assessed; a drafted one is current; a changed answer makes it outdated at the next read', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        let v = await getBookReadiness(ctx, book.id);
        expect(itemOf(v, 'submission.query_letter', 'TRADITIONAL')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_MATERIALS', link: { to: 'material', material: 'QUERY_LETTER' } });
        expect(itemOf(v, 'submission.author_bio', 'SELF_PUBLISHING')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_MATERIALS' });

        await seedMaterials(ctx, book.id, 'kestrel');
        v = await getBookReadiness(ctx, book.id);
        expect(itemOf(v, 'submission.query_letter', 'TRADITIONAL')).toMatchObject({ status: 'DONE', measure: { kind: 'material', state: 'CURRENT', versionNumber: 1 } });
        expect(itemOf(v, 'submission.synopsis', 'TRADITIONAL')).toMatchObject({ status: 'MISSING', missing: { entries: [{ kind: 'MATERIAL', material: 'SYNOPSIS', state: 'NONE' }] } });
        // The bio is the workspace's, on both paths.
        expect(itemOf(v, 'submission.author_bio', 'TRADITIONAL').status).toBe('DONE');
        expect(itemOf(v, 'submission.author_bio', 'SELF_PUBLISHING').status).toBe('DONE');

        // Re-answering what the letter cites leaves the drafted version behind the answers.
        await saveMaterialAnswers(ctx, book.id, 'QUERY_LETTER', { answers: [{ key: 'hook', text: 'Wren must choose between the lighthouse and the ferry.' }] });
        v = await getBookReadiness(ctx, book.id);
        expect(itemOf(v, 'submission.query_letter', 'TRADITIONAL')).toMatchObject({ status: 'MISSING', measure: { kind: 'material', state: 'OUTDATED', versionNumber: 1 } });
        // Another book of the workspace sees the bio, never this book's letter.
        const other = await newBook(ctx);
        const w = await getBookReadiness(ctx, other.id);
        expect(itemOf(w, 'submission.author_bio', 'TRADITIONAL').status).toBe('DONE');
        expect(itemOf(w, 'submission.query_letter', 'TRADITIONAL')).toMatchObject({ status: 'MISSING', measure: { kind: 'material', state: 'NONE' } });
    });
});

describe('the author bio is a member’s to see (A-75)', () => {
    it('a collaborator is told nothing of it: its item is not assessed by name, and it moves no other item', async () => {
        const owner = workspaceCtx(await createAccount());
        const withLetter = await newBook(owner);
        await seedMaterials(owner, withLetter.id, 'plover');
        const bare = await newBook(owner);
        const email = uniqueEmail('readiness-collaborator');
        const account = await createAccount({ email });
        const { link } = await createInvite(owner, { email, kind: 'EDITOR', bookIds: [withLetter.id, bare.id] }, { send: async () => ({ delivered: true }) });
        await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
        const m = await prisma.workspaceMembership.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, userId: account.userId }, select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } } });
        const collaborator = memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);

        // The member sees the bio's version on every book; on the bare book it makes the others missing.
        expect(itemOf(await getBookReadiness(owner, bare.id), 'submission.author_bio', 'TRADITIONAL')).toMatchObject({ status: 'DONE', measure: { kind: 'material', versionNumber: 1 } });
        expect(itemOf(await getBookReadiness(owner, bare.id), 'submission.query_letter', 'TRADITIONAL').status).toBe('MISSING');

        for (const book of [withLetter, bare]) {
            const v = await getBookReadiness(collaborator, book.id);
            for (const path of ['TRADITIONAL', 'SELF_PUBLISHING'] as const) {
                const bio = itemOf(v, 'submission.author_bio', path);
                expect(bio).toMatchObject({ status: 'NOT_ASSESSED', reason: 'BIO_NOT_SHARED' });
                expect(bio.measure ?? null).toBeNull();
            }
        }
        // The book with no material of its own: nothing drafted, as far as a collaborator can be told.
        expect(itemOf(await getBookReadiness(collaborator, bare.id), 'submission.query_letter', 'TRADITIONAL')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_MATERIALS' });
        expect(itemOf(await getBookReadiness(collaborator, withLetter.id), 'submission.query_letter', 'TRADITIONAL')).toMatchObject({ status: 'DONE' });
    });
});

describe('the publishing path', () => {
    it('chooses the final checklist, clears back to both, is audited with the value only, and a reader may not set it', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const book = await newBook(ctx);
        expect(await setPublishingPath(ctx, book.id, { path: 'SELF_PUBLISHING' })).toEqual({ path: 'SELF_PUBLISHING' });
        let v = await getBookReadiness(ctx, book.id);
        expect(v.path).toBe('SELF_PUBLISHING');
        expect(v.submission.map((c) => c.path)).toEqual(['SELF_PUBLISHING']);
        await setPublishingPath(ctx, book.id, { path: 'SELF_PUBLISHING' });
        await setPublishingPath(ctx, book.id, { path: null });
        v = await getBookReadiness(ctx, book.id);
        expect(v.submission.map((c) => c.path)).toEqual(['TRADITIONAL', 'SELF_PUBLISHING']);
        const audit = await runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findMany({ where: { workspaceId: owner.workspaceId, action: 'BOOK_PUBLISHING_PATH_SET' }, orderBy: { createdAt: 'asc' }, select: { detailsJson: true } }));
        // The unchanged save wrote nothing.
        expect(audit.map((a) => a.detailsJson)).toEqual([{ bookId: book.id, path: 'SELF_PUBLISHING' }, { bookId: book.id, path: null }]);

        const reader = await createBareUser();
        await addMember(owner.workspaceId, reader.id, 'READER');
        const readerCtx = workspaceCtx({ ...owner, userId: reader.id }, 'READER');
        await expect(setPublishingPath(readerCtx, book.id, { path: 'TRADITIONAL' })).rejects.toMatchObject({ status: 403 });
        expect((await getBookReadiness(readerCtx, book.id)).path).toBeNull();
        await expect(setPublishingPath(ctx, book.id, { path: 'VANITY' })).rejects.toMatchObject({ status: 400 });
        await expect(setPublishingPath(ctx, 'no-such-book', { path: 'TRADITIONAL' })).rejects.toMatchObject({ status: 404 });
    });
});

describe('a promise dropped on purpose (D38)', () => {
    it('needs a reason, is handled once dropped with one, keeps it encrypted, and loses it when reopened', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        const promise = await createThread(ctx, book.id, { kind: 'PROMISE', title: 'The second lamp' });
        await createThread(ctx, book.id, { kind: 'OPEN_QUESTION', title: 'Who lit it?' });
        const item = itemOf(await getBookReadiness(ctx, book.id), 'revision.threads');
        expect(item).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 0, total: 1 } });
        expect(item.missing.entries).toEqual([{ kind: 'THREAD', id: promise.id, threadKind: 'PROMISE', title: 'The second lamp', state: 'OPEN', link: { to: 'continuity', section: 'threads' } }]);

        await expect(updateThread(ctx, book.id, promise.id, { baseVersion: 1, state: 'DROPPED' })).rejects.toMatchObject({ status: 400, details: { reason: 'DROP_REASON_REQUIRED' } });
        await expect(updateThread(ctx, book.id, promise.id, { baseVersion: 1, state: 'DROPPED', dropReason: '  <b></b> ' })).rejects.toMatchObject({ status: 400, details: { reason: 'DROP_REASON_REQUIRED' } });
        await expect(updateThread(ctx, book.id, promise.id, { baseVersion: 1, state: 'PAID_OFF', dropReason: 'why' })).rejects.toMatchObject({ status: 400, details: { reason: 'DROP_REASON_NOT_DROPPED' } });
        await expect(createThread(ctx, book.id, { kind: 'CLUE', title: 'A wet boot', state: 'DROPPED' })).rejects.toMatchObject({ details: { reason: 'DROP_REASON_REQUIRED' } });

        const dropped = await updateThread(ctx, book.id, promise.id, { baseVersion: 1, state: 'DROPPED', dropReason: 'Cut with the <i>second</i> subplot.' });
        expect(dropped).toMatchObject({ state: 'DROPPED', dropReason: 'Cut with the second subplot.' });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.threads')).toMatchObject({ status: 'DONE', measure: { kind: 'ratio', done: 1, total: 1 } });
        const page = await getContinuityPage(ctx, book.id);
        expect(page.threads.items.find((t) => t.id === promise.id)?.dropReason).toBe('Cut with the second subplot.');
        const stored = await prisma.$queryRaw<Array<{ dropReason: string }>>`SELECT "dropReason" FROM "StoryThread" WHERE "id" = ${promise.id}`;
        expect(stored[0].dropReason.startsWith('v2:')).toBe(true);
        expect(stored[0].dropReason).not.toContain('subplot');
        // Editing its title keeps the reason; taking the reason away while it stays dropped is refused.
        await updateThread(ctx, book.id, promise.id, { baseVersion: 2, title: 'The second lamp, cut' });
        expect((await getContinuityPage(ctx, book.id)).threads.items.find((t) => t.id === promise.id)?.dropReason).toBe('Cut with the second subplot.');
        await expect(updateThread(ctx, book.id, promise.id, { baseVersion: 3, dropReason: null })).rejects.toMatchObject({ details: { reason: 'DROP_REASON_REQUIRED' } });

        // Reopened, it carries no reason, and is open again.
        const reopened = await updateThread(ctx, book.id, promise.id, { baseVersion: 3, state: 'OPEN' });
        expect(reopened.dropReason).toBeNull();
        const after = await prisma.$queryRaw<Array<{ dropReason: string | null }>>`SELECT "dropReason" FROM "StoryThread" WHERE "id" = ${promise.id}`;
        expect(after[0].dropReason).toBeNull();
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.threads').status).toBe('MISSING');
        await deleteThread(ctx, book.id, promise.id, 4);
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.threads')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_THREADS' });
    });

    it('the database holds it for every writer: no move into DROPPED without a reason, no reason on another state', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        const t = await createThread(ctx, book.id, { kind: 'CLUE', title: 'A wet boot' });
        await expect(prisma.$executeRaw`UPDATE "StoryThread" SET "state" = 'DROPPED' WHERE "id" = ${t.id}`).rejects.toThrow(/STORY_THREAD_DROP_NEEDS_REASON/);
        await expect(prisma.$executeRaw`UPDATE "StoryThread" SET "dropReason" = 'x' WHERE "id" = ${t.id}`).rejects.toThrow(/StoryThread_drop_reason_only_dropped/);
    });

    it('a thread dropped before 6.1, with no reason, is not handled until the author gives one — and may still be edited', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        const t = await createThread(ctx, book.id, { kind: 'CLUE', title: 'A wet boot' });
        // As a pre-6.1 row: written with the triggers off (the superuser, a replica session).
        await prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
            await tx.$executeRaw`UPDATE "StoryThread" SET "state" = 'DROPPED' WHERE "id" = ${t.id}`;
        });
        let item = itemOf(await getBookReadiness(ctx, book.id), 'revision.threads');
        expect(item).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 0, total: 1 } });
        expect(item.missing.entries[0]).toMatchObject({ kind: 'THREAD', state: 'DROPPED' });
        await updateThread(ctx, book.id, t.id, { baseVersion: 1, title: 'A wet boot by the door' });
        await updateThread(ctx, book.id, t.id, { baseVersion: 2, dropReason: 'The boot scene was cut.' });
        item = itemOf(await getBookReadiness(ctx, book.id), 'revision.threads');
        expect(item.status).toBe('DONE');
    });
});

describe('prose checks reviewed (D38 decision 3)', () => {
    it('a scene is reviewed when its check stands at its text and no note is left; a details-only save keeps the check standing', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        const chapter = await createChapter(ctx, book.id, { title: 'One' });
        const scene = await createScene(ctx, book.id, { chapterId: chapter.id, title: 'Checked' });
        const saved = await saveSceneText(ctx, book.id, scene.id, { html: '<p>He was very tired. The the ferry waited.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        let item = itemOf(await getBookReadiness(ctx, book.id), 'revision.prose_checks');
        expect(item.missing.entries).toEqual([expect.objectContaining({ id: scene.id, lacks: ['NOT_CHECKED'] })]);

        expect((await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: scene.id })).outcome).toBe('CHECKED');
        const view = await getSceneProseChecks(ctx, book.id, scene.id);
        expect(view.findings.length).toBeGreaterThan(0);
        item = itemOf(await getBookReadiness(ctx, book.id), 'revision.prose_checks');
        expect(item.missing.entries).toEqual([expect.objectContaining({ id: scene.id, lacks: ['NOTES'], notes: view.findings.length })]);

        // A details-only save moves the revision, not the text: the check still stands (compared by the text's key).
        await updateSceneMeta(ctx, book.id, scene.id, { baseRevision: saved.revision, storyTime: 'Dusk' });
        item = itemOf(await getBookReadiness(ctx, book.id), 'revision.prose_checks');
        expect(item.missing.entries).toEqual([expect.objectContaining({ id: scene.id, lacks: ['NOTES'] })]);

        // A rule turned off for the book hides its notes, as the margin does: they are not counted; on again, they are.
        const rules = [...new Set(view.findings.map((f) => f.ruleId))];
        await saveProseCheckSettings(ctx, book.id, { alexEnabled: false, rulesOff: rules, rulesOn: [] });
        expect((await getSceneProseChecks(ctx, book.id, scene.id)).findings).toEqual([]);
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.prose_checks').status).toBe('DONE');
        await saveProseCheckSettings(ctx, book.id, { alexEnabled: false, rulesOff: [], rulesOn: [] });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.prose_checks').missing.entries).toEqual([expect.objectContaining({ id: scene.id, lacks: ['NOTES'], notes: view.findings.length })]);

        for (const f of view.findings) await dismissProseFinding(ctx, book.id, { findingId: f.id });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.prose_checks')).toMatchObject({ status: 'DONE', measure: { kind: 'ratio', done: 1, total: 1 } });

        // A text change outdates the check: not reviewed until it is checked again.
        await saveSceneText(ctx, book.id, scene.id, { html: '<p>She was tired.</p>', baseRevision: saved.revision + 1 }, { enqueueProseCheck: async () => undefined });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.prose_checks').missing.entries).toEqual([expect.objectContaining({ lacks: ['NOT_CHECKED'] })]);
    });
});

describe('entries that may be stale', () => {
    it('a standing flag is missing, its dismissal is done at once', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        const port = await createElement(ctx, book.id, { kind: 'SETTING', name: 'Port' });
        const ana = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Ana' });
        const answer = await answerAbout(ctx, book.id, port.id);
        await citeAnswers(ctx, book.id, ana.id, [answer]);
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.stale_entries')).toMatchObject({ status: 'DONE', measure: { kind: 'open', open: 0 } });
        await updateElementFields(ctx, book.id, port.id, { fields: [{ key: 'place_type', value: 'A fishing port' }], baseVersion: port.versionNumber });
        const item = itemOf(await getBookReadiness(ctx, book.id), 'revision.stale_entries');
        expect(item).toMatchObject({ status: 'MISSING', measure: { kind: 'open', open: 1 } });
        expect(item.missing.entries[0]).toMatchObject({ kind: 'STALE', elementId: ana.id, elementName: 'Ana', upstreamName: 'Port' });
        const flagId = item.missing.entries[0].kind === 'STALE' ? item.missing.entries[0].id : '';
        await dismissStaleFlag(ctx, book.id, flagId);
        expect(itemOf(await getBookReadiness(ctx, book.id), 'revision.stale_entries').status).toBe('DONE');
    });
});

describe('deleted things count for nothing (rule 6)', () => {
    it('a deleted scene and a deleted chapter’s scenes leave the population; a deleted book is not found', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx);
        const one = await createChapter(ctx, book.id, { title: 'One' });
        const two = await createChapter(ctx, book.id, { title: 'Two' });
        const a = await createScene(ctx, book.id, { chapterId: one.id, title: 'Kept' });
        const b = await createScene(ctx, book.id, { chapterId: one.id, title: 'Deleted' });
        await createScene(ctx, book.id, { chapterId: two.id, title: 'In a deleted chapter' });
        await saveSceneText(ctx, book.id, a.id, { html: '<p>The lamp was dark.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        expect(itemOf(await getBookReadiness(ctx, book.id), 'draft.scenes_pov_outcome').measure).toEqual({ kind: 'ratio', done: 0, total: 3 });
        await deleteScene(ctx, book.id, b.id);
        await deleteChapter(ctx, book.id, two.id);
        let v = await getBookReadiness(ctx, book.id);
        expect(itemOf(v, 'draft.scenes_pov_outcome').measure).toEqual({ kind: 'ratio', done: 0, total: 1 });
        expect(itemOf(v, 'submission.no_empty_scenes', 'TRADITIONAL')).toMatchObject({ status: 'DONE', measure: { kind: 'ratio', done: 1, total: 1 } });
        // The last live scene deleted: nothing to judge, never done.
        await deleteScene(ctx, book.id, a.id);
        v = await getBookReadiness(ctx, book.id);
        for (const id of ['draft.scenes_pov_outcome', 'revision.prose_checks'] as const) expect(itemOf(v, id)).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_SCENES' });
        expect(itemOf(v, 'submission.no_empty_scenes', 'TRADITIONAL')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_SCENES' });
        expect(itemOf(v, 'revision.draft_mismatches')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_WORDS' });

        await deleteBook(ctx, book.id);
        await expect(getBookReadiness(ctx, book.id)).rejects.toMatchObject({ status: 404 });
        await expect(setPublishingPath(ctx, book.id, { path: 'TRADITIONAL' })).rejects.toMatchObject({ status: 404 });
    });
});

describe('isolation', () => {
    it('another workspace cannot read a book’s readiness or set its path', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await newBook(ctx, { logline: 'Mine.' });
        const other = workspaceCtx(await createAccount());
        await expect(getBookReadiness(other, book.id)).rejects.toMatchObject({ status: 404 });
        await expect(setPublishingPath(other, book.id, { path: 'TRADITIONAL' })).rejects.toMatchObject({ status: 404 });
        expect((await getBookReadiness(ctx, book.id)).path).toBeNull();
    });
});
