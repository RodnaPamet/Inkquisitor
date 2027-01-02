/**
 * Deleting a book (Phase 1.H, item 7): soft, the OWNER's alone, restorable
 * for 30 days, then purged by the daily job.
 *
 *   - `books.delete` is OWNER-only: an EDITOR's delete is a 403 with an
 *     AUTHZ_DENIED row, and the book stays;
 *   - a deleted book leaves every list, and EVERY route under it answers 404
 *     (called, not read: each handler under `books/[bookId]/**`, with the
 *     book's real element, relation and version);
 *   - the OWNER lists it and restores it whole within 30 days; past the
 *     window it is a 404;
 *   - the purge deletes only books deleted more than 30 days ago, with their
 *     elements, fields, relations, version history and vectors, writes a
 *     BOOK_PURGED audit row in the book's workspace as the system, skips a
 *     book restored since it was found, and runs as the `book-purge` job.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { executorRegistry } from '@/app-layer/jobs/executor-registry';
import { purgeDeletedBooks } from '@/app-layer/usecases/book-purge';
import { createElement, getBookBoard, getElement } from '@/app-layer/usecases/bible-elements';
import { createBook, deleteBook, getBook, listBooks, listDeletedBooks, restoreBook } from '@/app-layer/usecases/books';
import { ForbiddenError, NotFoundError } from '@/lib/errors/types';
import { createChapter, createScene, getManuscriptOutline } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { runStressTest, scriptedTester } from '../helpers/interrogation';
import { exportsOf, isToolRoute, readRoute, routeHandlerFiles, urlAndParamsFor } from '../helpers/api-routes';
import { seedInterview } from '../helpers/interview';
import { seedBible } from '../helpers/bible';
import { inLocalLane } from '../helpers/edition';
import { CHOSEN_CHECKPOINTS } from '@/lib/tools/root-path';
import { seedEngineRows } from '../helpers/engine-rows';
import { seedPreview } from '../helpers/game-assets';
import sharp from 'sharp';
import { writeErrand } from '@/lib/game/asset/intake/errands';
import { setLibraryOn } from '@/lib/game/asset/library/setting';
import { appDataRoot } from '@/lib/tools/app-data';
import { seedStoryMap } from '../helpers/canvas';
import { seedResearchRun } from '../helpers/research';
import { REPO_ROOT } from '../helpers/repo-files';
import { seedVectors } from '../helpers/vectors';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';
import { seedDraftMismatch } from '../helpers/manuscript';
import { seedMaterials } from '../helpers/materials';
import { seedMilestone } from '../helpers/milestones';
import { seedPlan } from '../helpers/recombination-plans';
import { seedExports, withTempStorageRoot } from '../helpers/exports';
import { issueExportDownload } from '@/app-layer/usecases/exports';

// Exports (Phase 6.2) store their files: in a directory of this suite's own.
const restoreStorageRoot = withTempStorageRoot('ink-book-purge-');
afterAll(async () => {
    restoreStorageRoot();
    await prisma.$disconnect();
});

const DAY = 24 * 60 * 60 * 1000;
let owner: Awaited<ReturnType<typeof createAccount>>;
let ctx: ReturnType<typeof workspaceCtx>;
let editorCtx: ReturnType<typeof workspaceCtx>;

beforeAll(async () => {
    owner = await createAccount();
    ctx = workspaceCtx(owner);
    const editor = await createBareUser();
    await addMember(owner.workspaceId, editor.id, 'EDITOR');
    editorCtx = { ...workspaceCtx(owner, 'EDITOR'), userId: editor.id };
});

/** Move a book's deletion into the past, as the superuser (the product never back-dates). */
const deletedDaysAgo = (bookId: string, days: number) => prisma.book.update({ where: { id: bookId }, data: { deletedAt: new Date(Date.now() - days * DAY) } });
const contentsOf = async (bookId: string) => ({
    elements: await prisma.bibleElement.count({ where: { bookId } }),
    fields: await prisma.bibleField.count({ where: { element: { bookId } } }),
    relations: await prisma.bibleRelation.count({ where: { bookId } }),
    versions: await prisma.bibleEntryVersion.count({ where: { bookId } }),
    vectors: await prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "VectorEmbedding" WHERE "bookId" = ${bookId}`.then((r) => r[0].n),
});

describe('who may delete', () => {
    it('an EDITOR may not: 403, an AUTHZ_DENIED row, and the book stays', async () => {
        const { bookId } = await seedBible(ctx, 'editor-try');
        const denied = () => prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'AUTHZ_DENIED', actorUserId: editorCtx.userId } });
        const before = await denied();
        await expect(deleteBook(editorCtx, bookId)).rejects.toBeInstanceOf(ForbiddenError);
        await expect(restoreBook(editorCtx, bookId)).rejects.toBeInstanceOf(ForbiddenError);
        await expect(listDeletedBooks(editorCtx)).rejects.toBeInstanceOf(ForbiddenError);
        expect(await denied()).toBe(before + 3);
        await expect(getBook(ctx, bookId)).resolves.toMatchObject({ id: bookId });
    });
});

describe('a deleted book', () => {
    it('leaves the lists, keeps every row, and is audited with its contents', async () => {
        const seeded = await seedBible(ctx, 'soft');
        const before = await contentsOf(seeded.bookId);
        const deleted = await deleteBook(ctx, seeded.bookId);
        expect(new Date(deleted.restorableUntil).getTime() - new Date(deleted.deletedAt).getTime()).toBe(30 * DAY);
        expect((await listBooks(ctx)).books.map((b) => b.id)).not.toContain(seeded.bookId);
        await expect(getBook(ctx, seeded.bookId)).rejects.toBeInstanceOf(NotFoundError);
        await expect(getElement(ctx, seeded.bookId, seeded.characterId)).rejects.toBeInstanceOf(NotFoundError);
        await expect(getBookBoard(ctx, seeded.bookId)).rejects.toBeInstanceOf(NotFoundError);
        await expect(deleteBook(ctx, seeded.bookId)).rejects.toBeInstanceOf(NotFoundError);
        expect(await contentsOf(seeded.bookId)).toEqual(before);
        const row = await prisma.auditLog.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, action: 'BOOK_DELETED', entityId: seeded.bookId } });
        expect(row.detailsJson).toMatchObject({ elements: 2, relations: 1, versions: 2, restorableUntil: deleted.restorableUntil });
    });

    it('answers 404 on every route under it, for its OWNER', async () => {
        const seeded = await seedBible(ctx, 'routes');
        const interview = await seedInterview(ctx, seeded.bookId, seeded.characterId, 'routes');
        const research = await seedResearchRun(ctx, seeded.bookId, seeded.characterId);
        const finding = await prisma.researchFinding.findFirstOrThrow({ where: { runId: research.runId } });
        const proposal = await prisma.researchProposal.findFirstOrThrow({ where: { runId: research.runId } });
        // A saved relationship map (Phase 3.1), so its snapshot routes have a version 1 to answer for.
        await seedStoryMap(ctx, seeded, 'routes');
        // A finished stress test (Phase 4.3), so its route has a test to answer for.
        const stress = await runStressTest(ctx, seeded.bookId, { tester: scriptedTester({ weakPoints: [{ kind: 'OTHER', title: 'A thin place', questions: ['What does this one want most?'], cites: ['E1'] }] }) });
        expect(stress.outcome).toBe('OK');
        // A manuscript (Phase 5.1): a part, a chapter and a scene with its first version, for its routes to answer for.
        const chapter = await createChapter(ctx, seeded.bookId, { title: 'Chapter one' });
        const scene = await createScene(ctx, seeded.bookId, { chapterId: chapter.id, title: 'The ferry' });
        await saveSceneText(ctx, seeded.bookId, scene.id, { html: '<p>The ferry crossed.</p>', baseRevision: 0, checkpoint: true });
        const partId = (await getManuscriptOutline(ctx, seeded.bookId)).parts[0].id;
        // A draft mismatch (Phase 5.3), so "update the bible" has one to open.
        const { mismatchId } = await seedDraftMismatch(ctx, seeded.bookId, chapter.id);
        // A built export (Phase 6.2) and a download URL signed for the OWNER, so the export routes have a file to serve.
        const { exportId } = await seedExports(ctx, seeded.bookId, 'routes');
        const signed = new URL((await issueExportDownload(ctx, seeded.bookId, exportId, 'http://localhost')).url).search;
        // Materials (Phase 6.3): a query letter's version 1 and an agent's variant, so their routes have rows to read.
        const { variantId } = await seedMaterials(ctx, seeded.bookId, 'routes');
        // The tools' routes (Phase 13.2, and a level's layout, 14.3) are a game's alone, so a game of its own answers for them.
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        const engine = await seedEngineRows(ctx, game.id, 'routes');
        const level = await createElement(ctx, game.id, { kind: 'LEVEL', name: 'The cellar' });
        const preview = await inLocalLane(() => seedPreview(ctx, game.id, engine.versionId));
        // Bringing files in (14.6): something that was asked, for its route to answer for; and the free library turned on, with
        // a made-up server behind the one request its picture route makes. No test asks the real one.
        const errandId = await writeErrand(appDataRoot()!, game.id, { askedById: owner.userId, ask: { do: 'FOLDER', path: '/files/models', handle: null } });
        await setLibraryOn(appDataRoot()!, owner.workspaceId, true);
        const smallPng = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'grey' } }).png().toBuffer();
        const realFetch = globalThis.fetch;
        const library = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => (String(input).startsWith('https://cdn.polyhaven.com/') ? new Response(new Uint8Array(smallPng), { status: 200 }) : realFetch(input, init)));
        const engineValue = (p: string) => ({ bookId: game.id, elementId: level.id, runId: engine.runId, callId: engine.callId, projectLinkId: engine.projectLinkId, assetId: engine.assetId, versionId: engine.versionId, file: preview, errandId, id: 'oak_planks' })[p] ?? value(p);
        // What is one step from an entry (12.6) is asked of a game's maps alone, and in every edition.
        const isGameMapRoute = (f: string) => f.includes('/maps/[kind]/neighbours/');
        // A milestone (12.9) is a game's too, in every edition: one that stands answers for its routes.
        const milestone = await seedMilestone(ctx, game.id, 'routes');
        // A story plan (8.3b) in the book, so its routes have a plan to read.
        const plan = await seedPlan(ctx, seeded.bookId, 'routes');
        const isMilestoneRoute = (f: string) => f.includes('/books/[bookId]/milestones/');
        const routes = routeHandlerFiles().filter((f) => f.startsWith('src/app/api/w/[workspaceSlug]/books/[bookId]/'));
        expect(routes.length).toBeGreaterThanOrEqual(10);
        const value = (p: string) =>
            ({
                workspaceSlug: owner.workspaceSlug,
                bookId: seeded.bookId,
                elementId: seeded.characterId,
                relationId: seeded.relationId,
                versionNumber: '1',
                sessionId: interview.sessionId,
                questionId: interview.questionId,
                roundNumber: '1',
                briefId: research.briefId,
                runId: research.runId,
                findingId: finding.id,
                proposalId: proposal.id,
                kind: 'relationship',
                version: '1',
                stressTestId: stress.id,
                partId,
                chapterId: chapter.id,
                sceneId: scene.id,
                exportId,
                variantId,
                planId: plan.planId,
            })[p] ?? `probe-${p}`;
        const call = async (file: string, method: string) => {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const handler = (require(path.join(REPO_ROOT, file)) as Record<string, (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>>)[method];
            // A draft mismatch's routes name a mismatch, not a research proposal (both are `proposalId`).
            // A material's `kind` is a material slug, not a map kind.
            const { url, params } = urlAndParamsFor(file, (p) =>
                isToolRoute(file) ? engineValue(p) : isMilestoneRoute(file) ? (p === 'milestoneId' ? milestone.milestoneId : engineValue(p)) : isGameMapRoute(file) ? (p === 'kind' ? 'level-flow' : engineValue(p)) : p === 'proposalId' && file.includes('/draft-mismatches/') ? mismatchId : p === 'kind' && file.includes('/materials/') ? 'query-letter' : value(p),
            );
            // A VALID request for each: a 404 must be about the deletion, not a malformed body.
            const tail = file.replace('src/app/api/w/[workspaceSlug]/books/[bookId]/', '');
            const valid: Record<string, unknown> = {
                'POST elements/route.ts': { kind: 'THEME', name: 'After deletion' },
                'PATCH elements/[elementId]/route.ts': { name: 'Renamed', baseVersion: 1 },
                'PUT elements/[elementId]/fields/route.ts': { fields: [{ key: 'role', value: 'Ghost' }], baseVersion: 1 },
                'POST elements/[elementId]/order/route.ts': { baseVersion: 1, after: null, before: null },
                'POST elements/[elementId]/versions/[versionNumber]/restore/route.ts': { baseVersion: 1 },
                'POST import/concept-note/route.ts': { text: 'A note.' },
                'POST relations/route.ts': { fromElementId: seeded.characterId, toElementId: seeded.factionId, type: 'related_to' },
                'PUT relations/[relationId]/fields/route.ts': { fields: [{ key: 'nature', value: 'After deletion.' }], baseVersion: 0 },
                'PATCH route.ts': { title: 'Renamed book', baseVersion: 1 },
                'POST interviews/route.ts': { scope: 'ELEMENT', elementId: seeded.characterId },
                'POST interviews/stream/route.ts': { scope: 'ELEMENT', elementId: seeded.characterId },
                'POST interviews/[sessionId]/questions/[questionId]/answer/route.ts': { text: 'After deletion.' },
                'POST interviews/[sessionId]/proposals/bulk-accept/route.ts': { items: [{ proposalId: 'after-deletion', baseVersion: 1 }] },
                'POST research/briefs/route.ts': { question: 'How were hawks hooded?', purpose: 'After deletion.', scopeElementIds: [seeded.characterId], depth: 'QUICK' },
                'POST research/proposals/[proposalId]/accept/route.ts': { baseVersion: 1 },
                'PUT maps/[kind]/route.ts': { expectedVersion: 1, nodes: [], edges: [], freeform: [] },
                'POST maps/[kind]/snapshots/[version]/restore/route.ts': { expectedVersion: 1 },
                'POST search/route.ts': { q: 'keeper' },
                'POST stress-tests/route.ts': { confirmWorstCaseMicroUsd: 10_000_000 },
                'POST manuscript/parts/route.ts': { title: 'After deletion' },
                'PATCH manuscript/parts/[partId]/route.ts': { title: 'Renamed' },
                'PATCH manuscript/chapters/[chapterId]/route.ts': { title: 'Renamed' },
                'POST manuscript/chapters/[chapterId]/move/route.ts': { partId },
                'POST manuscript/scenes/route.ts': { chapterId: chapter.id },
                'PATCH manuscript/scenes/[sceneId]/route.ts': { baseRevision: 1, storyTime: 'After deletion' },
                'POST manuscript/scenes/[sceneId]/move/route.ts': { chapterId: chapter.id },
                'PUT manuscript/scenes/[sceneId]/text/route.ts': { html: '<p>After deletion.</p>', baseRevision: 1 },
                'POST manuscript/scenes/[sceneId]/checkpoint/route.ts': { revision: 1 },
                'PUT manuscript/scenes/[sceneId]/note/route.ts': { note: 'After deletion.', baseNoteVersion: 0 },
                'POST manuscript/scenes/[sceneId]/versions/[versionNumber]/restore/route.ts': { baseRevision: 1 },
                'POST draft-mismatches/[proposalId]/decision/route.ts': { decision: 'FIX_DRAFT' },
                'POST draft-mismatches/[proposalId]/update-bible/route.ts': { baseVersion: 2, value: 'After deletion.' },
                'POST thread-scene-links/[linkId]/decision/route.ts': { decision: 'CONFIRM' },
                'PUT manuscript/scenes/[sceneId]/card/route.ts': { baseVersion: 0, goal: 'After deletion.', conflict: null, outcome: null, change: null },
                'POST exports/route.ts': { kind: 'MANUSCRIPT_DOCX' },
                'PUT materials/[kind]/answers/route.ts': { answers: [{ key: 'hook', text: 'After deletion.' }] },
                'POST materials/[kind]/draft/route.ts': { confirmWorstCaseMicroUsd: 10_000_000 },
                'POST materials/[kind]/versions/route.ts': { baseVersion: 1, items: [{ text: 'After deletion.' }] },
                'POST materials/query-letters/route.ts': { agentName: 'Ada Lark', personalLine: 'After deletion.' },
                'PATCH materials/query-letters/[variantId]/route.ts': { expectedVersion: 1, agentName: 'Ada Lark', personalLine: 'After deletion.' },
                // Phase 7.3 (D46): comments, editor questions, share links and presence.
                'POST comments/route.ts': { subject: { type: 'ELEMENT', id: seeded.characterId }, body: 'After deletion.' },
                'POST comments/threads/[threadId]/route.ts': { body: 'After deletion.' },
                'PATCH comments/threads/[threadId]/route.ts': { resolved: true },
                'PATCH comments/messages/[commentId]/route.ts': { body: 'After deletion.' },
                'POST interviews/[sessionId]/editor-questions/route.ts': { elementId: seeded.characterId, fieldKey: 'wound', text: 'After deletion?' },
                'POST share-links/route.ts': { subject: 'BIBLE' },
                'POST presence/route.ts': { subject: 'map:RELATIONSHIP' },
                'POST assets/route.ts': { elementId: seeded.characterId },
                'POST assets/errands/route.ts': { do: 'FOLDER', path: '/files/after-deletion', handle: null },
                'POST assets/errands/[errandId]/confirm/route.ts': { files: [{ index: 0, assetId: engine.assetId, role: 'master' }], licence: 'own-work', author: null, sourceUrl: null, obtainedAt: '2026-12-30' },
                'PATCH assets/[assetId]/route.ts': { baseVersion: 1 },
                'POST assets/[assetId]/files/route.ts': { files: [{ role: 'master', path: '/files/after-deletion.glb' }], origin: 'EDITED', parentVersion: 1 },
                'POST assets/[assetId]/versions/[versionId]/decision/route.ts': { decision: 'REJECTED', sha256: '0'.repeat(64) },
                'POST assets/versions/[versionId]/preview/route.ts': { sha256: '0'.repeat(64) },
                'POST assets/[assetId]/versions/[versionId]/prepare/route.ts': { projectLinkId: 'anywhere', sha256: '0'.repeat(64), steps: [{ id: 'mesh.clean', version: 1, mergeMetres: 0, normals: 'KEEP' }], fbx: false },
                'POST engine/projects/route.ts': { tool: 'BLENDER', rootPath: '/projects/after-deletion' },
                'PUT elements/[elementId]/layout/route.ts': { baseNumber: 0, seed: 1, pieces: [], markers: [], rules: [] },
                'POST elements/[elementId]/layout/start/route.ts': { baseNumber: 0, size: { width: 20, length: 20, height: 4 } },
                'POST elements/[elementId]/layout/pins/route.ts': { baseNumber: 0, id: 'afterdeletion', decision: 'REJECT' },
                'POST elements/[elementId]/layout/builds/route.ts': { projectLinkId: engine.projectLinkId, documentId: 'afterdeletion', buildPartly: false, handEdits: [] },
                'POST structure/economy/route.ts': { times: 2 },
                'POST milestones/route.ts': { stage: 'CONCEPT', title: 'After deletion' },
                // Phase 8.3: story plans.
                'POST patterns/plans/route.ts': { title: 'After deletion' },
                'PATCH patterns/plans/[planId]/route.ts': { expectedVersion: 1, title: 'Renamed' },
                'POST patterns/plans/[planId]/patterns/route.ts': { expectedVersion: 1, patternKey: 'FixtureLeading' },
                'POST patterns/plans/[planId]/repin/route.ts': { expectedVersion: 1, position: 1 },
                'PUT patterns/plans/[planId]/roles/route.ts': { expectedVersion: 1, roleKey: 'p1:guide', elementId: null },
                'PUT patterns/plans/[planId]/steps/route.ts': { expectedVersion: 1, stepKey: 'p1:offer', beatId: null },
                // Phase 8.4: a plan's proposals.
                'POST patterns/plans/[planId]/proposals/[proposalId]/accept/route.ts': { name: 'After deletion' },
                'PUT engine/projects/[projectLinkId]/folder/route.ts': { filesAllowed: true, bibleAllowed: true },
                'PUT engine/projects/[projectLinkId]/checkpoints/route.ts': { folder: null },
                'POST engine/runs/[runId]/rollback/route.ts': { do: 'LOOK' },
                'POST engine/runs/route.ts': { projectLinkId: engine.projectLinkId },
                'POST engine/runs/[runId]/calls/[callId]/decision/route.ts': { decision: 'APPROVED', commandSha256: '0'.repeat(64), stateSha256: '0'.repeat(64) },
            };
            const upload = tail === 'research/briefs/[briefId]/sources/route.ts';
            const body = ['GET', 'DELETE'].includes(method)
                ? undefined
                : tail === 'import/bundle/route.ts'
                  ? 'PK\u0005\u0006'
                  : upload
                    ? 'Notes after deletion.'
                    : JSON.stringify(valid[`${method} ${tail}`] ?? {});
            const contentType = tail === 'import/bundle/route.ts' ? 'application/zip' : upload ? 'text/plain' : 'application/json';
            const ask = async () => handler(
                new NextRequest(`http://localhost${url}${tail === 'exports/[exportId]/file/route.ts' ? signed : ''}`, {
                    method,
                    headers: { 'content-type': contentType, 'x-forwarded-for': '198.51.100.81', ...(upload ? { 'x-source-filename': 'notes.txt' } : {}) },
                    body,
                }),
                { params: Promise.resolve(params) },
            );
            // The tools' routes are the desktop application's: anywhere else they are a 404 before any deletion.
            return isToolRoute(file) ? inLocalLane(ask) : ask();
        };
        const cases = routes.flatMap((file) => exportsOf(readRoute(file), file).handlers.map((h) => ({ file, method: h.method })));
        session.userId = owner.userId;
        // Live, its GETs answer (so a 404 below is about the deletion, not a probe that never resolved).
        for (const c of cases.filter((x) => x.method === 'GET')) expect([c.file, (await call(c.file, c.method)).status]).toEqual([c.file, 200]);
        await deleteBook(ctx, seeded.bookId);
        await deleteBook(ctx, game.id);
        for (const c of cases) expect([`${c.method} ${c.file}`, (await call(c.file, c.method)).status]).toEqual([`${c.method} ${c.file}`, 404]);
        // The picture was asked for once, while the game was live; a deleted game asks nobody.
        expect(library.mock.calls.filter(([input]) => String(input).includes('polyhaven'))).toHaveLength(1);
        library.mockRestore();
        await setLibraryOn(appDataRoot()!, owner.workspaceId, false);
        session.userId = null;
        // A harness bound, not a verdict: it loads every route module under a book and seeds a manuscript, a draft
        // reading and a research run, which since 5.3 passes Jest's default 5 s on an ordinary machine.
    }, 60_000);

    it('is listed for its OWNER and restored whole within 30 days; past the window it is gone', async () => {
        const seeded = await seedBible(ctx, 'restore');
        const before = await contentsOf(seeded.bookId);
        await deleteBook(ctx, seeded.bookId);
        const listed = (await listDeletedBooks(ctx)).books.find((b) => b.id === seeded.bookId);
        expect(listed?.title).toBe('Book restore');
        await deletedDaysAgo(seeded.bookId, 29);
        await expect(restoreBook(ctx, seeded.bookId)).resolves.toMatchObject({ id: seeded.bookId, title: 'Book restore' });
        expect(await contentsOf(seeded.bookId)).toEqual(before);
        expect((await getElement(ctx, seeded.bookId, seeded.characterId)).relations).toHaveLength(1);
        expect(await prisma.auditLog.count({ where: { action: 'BOOK_RESTORED', entityId: seeded.bookId } })).toBe(1);
        // A live book is not restorable (nothing to restore).
        await expect(restoreBook(ctx, seeded.bookId)).rejects.toBeInstanceOf(NotFoundError);

        await deleteBook(ctx, seeded.bookId);
        await deletedDaysAgo(seeded.bookId, 31);
        expect((await listDeletedBooks(ctx)).books.map((b) => b.id)).not.toContain(seeded.bookId);
        await expect(restoreBook(ctx, seeded.bookId)).rejects.toBeInstanceOf(NotFoundError);
    });
});

describe('the database holds the window, whoever deletes', () => {
    it('refuses deleting a live or still-restorable book for good, even as the owner role; admits a due one and a workspace’s cascade', async () => {
        const live = await seedBible(ctx, 'db-live');
        await expect(prisma.book.delete({ where: { id: live.bookId } })).rejects.toThrow(/BOOK_DELETE_NOT_DUE/);
        const recent = await seedBible(ctx, 'db-recent');
        await deleteBook(ctx, recent.bookId);
        await deletedDaysAgo(recent.bookId, 29);
        await expect(prisma.$executeRaw`DELETE FROM "Book" WHERE "id" = ${recent.bookId}`).rejects.toThrow(/BOOK_DELETE_NOT_DUE/);
        expect(await contentsOf(recent.bookId)).toMatchObject({ elements: 2, versions: 2 });
        await deletedDaysAgo(recent.bookId, 31);
        await prisma.book.delete({ where: { id: recent.bookId } });
        expect(await contentsOf(recent.bookId)).toMatchObject({ elements: 0, versions: 0 });

        const other = await createAccount();
        const book = await seedBible(workspaceCtx(other), 'db-cascade');
        await prisma.workspace.delete({ where: { id: other.workspaceId } });
        expect(await prisma.book.findUnique({ where: { id: book.bookId } })).toBeNull();
    });
});

describe('the database’s window is UTC, whatever the session’s time zone', () => {
    const HOUR = 60 * 60 * 1000;
    /** Delete the book for good as the superuser, in a session set to `zone`. */
    const deleteIn = (zone: string, bookId: string) =>
        prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE '${zone}'`);
            await tx.$executeRaw`DELETE FROM "Book" WHERE "id" = ${bookId}`;
        });
    const deletedAgo = (bookId: string, ms: number) => prisma.book.update({ where: { id: bookId }, data: { deletedAt: new Date(Date.now() - ms) } });

    it('a session twelve hours east still may not delete a book three hours short of the window', async () => {
        const book = await seedBible(ctx, 'tz-east');
        await deleteBook(ctx, book.bookId);
        await deletedAgo(book.bookId, 30 * DAY - 3 * HOUR);
        await expect(deleteIn('Etc/GMT-12', book.bookId)).rejects.toThrow(/BOOK_DELETE_NOT_DUE/);
        expect(await prisma.book.findUnique({ where: { id: book.bookId }, select: { id: true } })).not.toBeNull();
    });

    it('a session twelve hours west may delete a book three hours past it', async () => {
        const book = await seedBible(ctx, 'tz-west');
        await deleteBook(ctx, book.bookId);
        await deletedAgo(book.bookId, 30 * DAY + 3 * HOUR);
        await deleteIn('Etc/GMT+12', book.bookId);
        expect(await prisma.book.findUnique({ where: { id: book.bookId } })).toBeNull();
    });
});

describe('the purge', () => {
    it('deletes for good only what was deleted more than 30 days ago, with everything in it, and audits it as the system', async () => {
        const due = await seedBible(ctx, 'due');
        await seedVectors(ctx, due.bookId, 'due');
        const recent = await seedBible(ctx, 'recent');
        const live = await seedBible(ctx, 'live');
        expect((await contentsOf(due.bookId)).vectors).toBeGreaterThan(0);
        await deleteBook(ctx, due.bookId);
        await deleteBook(ctx, recent.bookId);
        await deletedDaysAgo(due.bookId, 31);
        await deletedDaysAgo(recent.bookId, 29);
        const liveBefore = await contentsOf(live.bookId);
        const recentBefore = await contentsOf(recent.bookId);
        const dueBefore = await contentsOf(due.bookId);

        const result = await purgeDeletedBooks();
        expect(result.purged).toBeGreaterThanOrEqual(1);
        expect(result.failed).toBe(0);
        expect(await prisma.book.findUnique({ where: { id: due.bookId } })).toBeNull();
        expect(await contentsOf(due.bookId)).toEqual({ elements: 0, fields: 0, relations: 0, versions: 0, vectors: 0 });
        expect(await contentsOf(recent.bookId)).toEqual(recentBefore);
        expect(await contentsOf(live.bookId)).toEqual(liveBefore);

        const row = await prisma.auditLog.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, action: 'BOOK_PURGED', entityId: due.bookId } });
        expect(row.actorType).toBe('SYSTEM');
        expect(row.actorUserId).toBeNull();
        expect(row.detailsJson).toEqual({ elements: dueBefore.elements, relations: dueBefore.relations, versions: dueBefore.versions, exportObjects: 0 });
        // Idempotent: purged once, never found again.
        expect((await purgeDeletedBooks()).due).toBe(0);
    });

    it('takes a game’s engine work with it: every row, and its folder under the app data, and no other book’s', async () => {
        const appData = await fs.mkdtemp(path.join(os.tmpdir(), 'ink-purge-'));
        const games = [await createBook(ctx, { title: 'Due', medium: 'GAME' }), await createBook(ctx, { title: 'Kept', medium: 'GAME' })];
        const rows = async (bookId: string) => [
            await prisma.gameProjectLink.count({ where: { bookId } }),
            await prisma.gameDocument.count({ where: { bookId } }),
            await prisma.agentRun.count({ where: { bookId } }),
            await prisma.agentStep.count({ where: { bookId } }),
            await prisma.agentToolCall.count({ where: { bookId } }),
            await prisma.toolApproval.count({ where: { bookId } }),
            await prisma.gameAsset.count({ where: { bookId } }),
            await prisma.gameAssetVersion.count({ where: { bookId } }),
            await prisma.projectCheckpoint.count({ where: { bookId } }),
            await prisma.engineReceipt.count({ where: { bookId } }), // the spec's, and the asset version's (14.1)
        ];
        // 13.3: copies in a folder the author chose, beside something of their own.
        const chosen = await fs.mkdtemp(path.join(os.tmpdir(), 'ink-chosen-'));
        await fs.writeFile(path.join(chosen, 'my own.txt'), 'the author’s');
        const links: string[] = [];
        for (const g of games) {
            const { projectLinkId } = await seedEngineRows(ctx, g.id, 'purge', chosen);
            links.push(projectLinkId);
            await fs.mkdir(path.join(chosen, CHOSEN_CHECKPOINTS, projectLinkId), { recursive: true });
            await fs.mkdir(path.join(appData, 'projects', g.id, 'checkpoints'), { recursive: true });
            await fs.writeFile(path.join(appData, 'projects', g.id, 'checkpoints', 'tower.blend'), 'a scene');
        }
        const [due, kept] = games;
        await deleteBook(ctx, due.id);
        await purgeDeletedBooks({ appData });
        expect((await fs.readdir(path.join(appData, 'projects'))).length).toBe(2);
        await deletedDaysAgo(due.id, 31);
        // A folder that cannot be removed keeps the book for tomorrow: a purge never leaves files it says are gone.
        const rm = jest.spyOn(jest.requireActual<typeof fs>('node:fs/promises'), 'rm').mockRejectedValueOnce(new Error('EBUSY'));
        expect((await purgeDeletedBooks({ appData })).failed).toBe(1);
        rm.mockRestore();
        expect(await rows(due.id)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);
        expect((await purgeDeletedBooks({ appData })).failed).toBe(0);
        expect(await rows(due.id)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        expect(await rows(kept.id)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);
        expect((await fs.readdir(chosen)).sort()).toEqual([CHOSEN_CHECKPOINTS, 'my own.txt']);
        expect(await fs.readdir(path.join(chosen, CHOSEN_CHECKPOINTS))).toEqual([links[1]]);
        await fs.rm(chosen, { recursive: true });
        expect(await fs.readdir(path.join(appData, 'projects'))).toEqual([kept.id]);
        await fs.rm(appData, { recursive: true });
    });

    it('skips a book restored after it was found due, and purges a second book of the same run', async () => {
        const a = await seedBible(ctx, 'race-a');
        const b = await seedBible(ctx, 'race-b');
        for (const id of [a.bookId, b.bookId]) {
            await deleteBook(ctx, id);
            await deletedDaysAgo(id, 40);
        }
        // A transaction outside the product holds book A's row: the purge FINDS A due,
        // then waits on A's lock; meanwhile A is restored and the restore commits.
        let purging: ReturnType<typeof purgeDeletedBooks> | undefined;
        await prisma.$transaction(
            async (tx) => {
                await tx.$queryRaw`SELECT 1 FROM "Book" WHERE "id" = ${a.bookId} FOR UPDATE`;
                purging = purgeDeletedBooks();
                purging.catch(() => undefined);
                await waitForRowLockWait('FOR UPDATE');
                await tx.$executeRaw`UPDATE "Book" SET "deletedAt" = NULL WHERE "id" = ${a.bookId}`;
            },
            { timeout: 20_000 },
        );
        const result = await purging!;
        // The purge's own re-check under the lock leaves A: skipped, not failed (the trigger
        // would refuse deleting a live book too, but as a failure, logged as an error).
        expect(result.skipped).toBeGreaterThanOrEqual(1);
        expect(result.failed).toBe(0);
        expect(await prisma.book.findUnique({ where: { id: a.bookId }, select: { deletedAt: true } })).toEqual({ deletedAt: null });
        expect(await contentsOf(a.bookId)).toMatchObject({ elements: 2, versions: 2 });
        expect(await prisma.auditLog.count({ where: { action: 'BOOK_PURGED', entityId: a.bookId } })).toBe(0);
        expect(await prisma.book.findUnique({ where: { id: b.bookId } })).toBeNull();
    });

    it('two purges at once (two schedulers) purge each book once, with one audit row', async () => {
        const books = [await seedBible(ctx, 'twice-a'), await seedBible(ctx, 'twice-b')];
        for (const { bookId } of books) {
            await deleteBook(ctx, bookId);
            await deletedDaysAgo(bookId, 35);
        }
        const [one, two] = await Promise.all([purgeDeletedBooks(), purgeDeletedBooks()]);
        expect(one.failed + two.failed).toBe(0);
        for (const { bookId } of books) {
            expect(await prisma.book.findUnique({ where: { id: bookId } })).toBeNull();
            expect(await prisma.auditLog.count({ where: { action: 'BOOK_PURGED', entityId: bookId } })).toBe(1);
        }
    });

    it('runs as the book-purge job, through the executor registry', async () => {
        const doomed = await seedBible(ctx, 'job');
        await deleteBook(ctx, doomed.bookId);
        await deletedDaysAgo(doomed.bookId, 45);
        const result = await executorRegistry.execute('book-purge', {});
        expect(result).toMatchObject({ jobName: 'book-purge', success: true });
        expect(result.itemsActioned).toBeGreaterThanOrEqual(1);
        expect(await prisma.book.findUnique({ where: { id: doomed.bookId } })).toBeNull();
    });
});

/** Until another backend waits on a row lock in a statement containing `fragment`. */
async function waitForRowLockWait(fragment: string): Promise<void> {
    for (let i = 0; i < 400; i++) {
        const rows = await prisma.$queryRaw<Array<{ n: bigint }>>`
            SELECT count(*) AS n FROM pg_stat_activity
             WHERE wait_event_type = 'Lock' AND datname = current_database() AND query ILIKE ${'%' + fragment + '%'}`;
        if (Number(rows[0].n) > 0) return;
        await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('nothing ever waited on the row');
}
