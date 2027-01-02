/**
 * A PROJECT IS A BOOK OR A GAME (12.1, D74), against a real database:
 *
 *   - a medium is chosen when the project is made and never changes: not by the PATCH, not by raw SQL as the role that
 *     owns the tables (P0001 `BOOK_MEDIUM_FIXED`), and no third medium exists (`Book_medium_known`);
 *   - every book is unchanged by there being games: a bundle with no `medium` in its manifest still imports, and a
 *     whole-book session pins the same packs by name and content hash;
 *   - the bundle never crosses: a game's bundle into a book, or a book's into a game, is refused and writes nothing;
 *   - with the switch off no game can be made, and one made before still opens, exports and deletes;
 *   - what a game does not have is answered 404, for each such route, and works for a book beside it;
 *   - a game takes one place of the plan's book limit, and no nightly reading or prose check runs over its script.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import * as fs from 'node:fs';
import * as path from 'node:path';
import { NextRequest } from 'next/server';
import { ZodError } from 'zod';
import { prisma } from '@/lib/db';
import { readZip, writeZip } from '@/lib/archive/zip';
import { BUNDLE_ZIP_LIMITS } from '@/app-layer/schemas/bible-transfer';
import { createElement, listElements } from '@/app-layer/usecases/bible-elements';
import { exportBibleBundle, exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { importBibleBundle } from '@/app-layer/usecases/bible-import';
import { createBook, deleteBook, getBook, listDeletedBooks, restoreBook, updateBook } from '@/app-layer/usecases/books';
import { DraftReadRunRepository } from '@/app-layer/repositories/draft-facts.repository';
import { executeDraftReadDispatch } from '@/app-layer/usecases/draft-read-dispatch';
import { executeDraftRead } from '@/app-layer/usecases/draft-read';
import { rebuildExport, requestExport } from '@/app-layer/usecases/exports';
import { startInterview } from '@/app-layer/usecases/interviews';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { restoreSceneVersion, saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { executeProseCheck } from '@/app-layer/usecases/prose-check-run';
import { scheduleProseCheck } from '@/app-layer/usecases/prose-check-schedule';
import { AppError } from '@/lib/errors/types';
import { BOOK_KINDS, SHIPPED_GAME_KINDS } from '@/lib/bible/kinds';
import { nextTestNight } from '../helpers/continuity';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { bundleManifest } from '@/lib/bible/bundle-format';
import { REPO_ROOT } from '../helpers/repo-files';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(120_000);

const scanMode = process.env.AV_SCAN_MODE;
const gameSwitch = process.env.GAME;
beforeAll(() => {
    process.env.AV_SCAN_MODE = 'disabled';
});
afterEach(() => {
    if (gameSwitch === undefined) delete process.env.GAME;
    else process.env.GAME = gameSwitch;
});
afterAll(async () => {
    if (scanMode === undefined) delete process.env.AV_SCAN_MODE;
    else process.env.AV_SCAN_MODE = scanMode;
    await prisma.$disconnect();
});

type Ctx = ReturnType<typeof workspaceCtx>;
let ctx: Ctx;
let account: Awaited<ReturnType<typeof createAccount>>;

beforeAll(async () => {
    account = await createAccount();
    ctx = workspaceCtx(account);
    session.userId = account.userId;
});

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        if (err instanceof ZodError) return { status: 400, details: { issues: err.issues.map((i) => i.path.join('.') || i.code) } };
        throw err;
    }
    throw new Error('expected a refusal');
}

const mediumIn = async (id: string) => (await prisma.$queryRaw<Array<{ medium: string }>>`SELECT "medium" FROM "Book" WHERE "id" = ${id}`)[0].medium;

describe('the medium is chosen once', () => {
    it('a project is a book unless it says it is a game; the trail says which', async () => {
        const book = await createBook(ctx, { title: 'A novel' });
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        expect([book.medium, game.medium]).toEqual(['BOOK', 'GAME']);
        expect([await mediumIn(book.id), await mediumIn(game.id)]).toEqual(['BOOK', 'GAME']);
        expect((await getBook(ctx, game.id)).medium).toBe('GAME');
        const rows = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'BOOK_CREATED', entityId: { in: [book.id, game.id] } }, orderBy: { createdAt: 'asc' } });
        expect(rows.map((r) => (r.detailsJson as { medium: string }).medium)).toEqual(['BOOK', 'GAME']);
        expect((await refusal(createBook(ctx, { title: 'A film', medium: 'FILM' }))).status).toBe(400);
    });

    it('the PATCH names no medium, and a game takes no pen name and no target length', async () => {
        const game = await createBook(ctx, { title: 'Fixed', medium: 'GAME' });
        expect((await refusal(updateBook(ctx, game.id, { baseVersion: game.version, medium: 'BOOK' }))).status).toBe(400);
        expect(await refusal(updateBook(ctx, game.id, { baseVersion: game.version, penName: 'A. Name', targetLength: 90_000 }))).toEqual({
            status: 400,
            details: { reason: 'GAME_DETAIL_NOT_AVAILABLE', fields: ['penName', 'targetLength'] },
        });
        expect((await refusal(createBook(ctx, { title: 'With a length', medium: 'GAME', targetLength: 1_000 }))).details.reason).toBe('GAME_DETAIL_NOT_AVAILABLE');
        // The rest of a project's details are a game's too.
        const saved = await updateBook(ctx, game.id, { baseVersion: game.version, title: 'Renamed', genre: 'Adventure', penName: null });
        expect(saved).toMatchObject({ title: 'Renamed', genre: 'Adventure', medium: 'GAME', penName: null });
        // A book's PATCH is as it was.
        const book = await createBook(ctx, { title: 'A novel' });
        expect(await updateBook(ctx, book.id, { baseVersion: book.version, penName: 'A. Name', targetLength: 90_000 })).toMatchObject({ penName: 'A. Name', targetLength: 90_000, medium: 'BOOK' });
    });

    it('raw SQL as the role that owns the tables cannot change it, nor store a third medium', async () => {
        const game = await createBook(ctx, { title: 'Fixed in the database', medium: 'GAME' });
        const book = await createBook(ctx, { title: 'Fixed too' });
        await expect(prisma.$executeRaw`UPDATE "Book" SET "medium" = 'BOOK' WHERE "id" = ${game.id}`).rejects.toThrow(/BOOK_MEDIUM_FIXED/);
        await expect(prisma.$executeRaw`UPDATE "Book" SET "medium" = 'GAME' WHERE "id" = ${book.id}`).rejects.toThrow(/BOOK_MEDIUM_FIXED/);
        expect([await mediumIn(game.id), await mediumIn(book.id)]).toEqual(['GAME', 'BOOK']);
        // Writing the value it holds is no change.
        await prisma.$executeRaw`UPDATE "Book" SET "medium" = 'GAME' WHERE "id" = ${game.id}`;
        await expect(
            prisma.$executeRaw`INSERT INTO "Book" ("id", "workspaceId", "title", "medium", "updatedAt") VALUES ('film-1', ${ctx.workspaceId}, 'x', 'FILM', now())`,
        ).rejects.toThrow(/Book_medium_known/);
    });

    it('a deleted game is listed as a game and comes back as one', async () => {
        const game = await createBook(ctx, { title: 'Deleted game', medium: 'GAME' });
        await deleteBook(ctx, game.id);
        expect((await listDeletedBooks(ctx)).books.find((b) => b.id === game.id)?.medium).toBe('GAME');
        expect((await restoreBook(ctx, game.id)).medium).toBe('GAME');
    });
});

describe('the bundle never crosses', () => {
    const filesOf = (bytes: Uint8Array) => readZip(bytes, BUNDLE_ZIP_LIMITS);
    const zipOf = (files: ReadonlyMap<string, Uint8Array>) => writeZip(files);
    const manifestOf = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(filesOf(bytes).get('manifest.json')!)) as Record<string, unknown>;

    it('a book\'s manifest says nothing new, and a bundle whose manifest has no medium imports into a book', async () => {
        const from = await createBook(ctx, { title: 'The Salt Roads' });
        await createElement(ctx, from.id, { kind: 'THEME', name: 'Debt', fields: [{ key: 'subject', value: 'Debts compound' }] });
        const { bytes } = await exportBibleBundle(ctx, from.id);
        expect(Object.keys(manifestOf(bytes))).toEqual(Object.keys(bundleManifest('BOOK')));
        expect(manifestOf(bytes)).not.toHaveProperty('medium');
        const into = await createBook(ctx, { title: 'An empty book' });
        const report = await importBibleBundle(ctx, into.id, bytes, { bookDetails: 'keep' });
        expect(report.elements).toEqual({ created: 1, updated: 0, unchanged: 0 });
    });

    it('a game\'s bundle goes into a game, byte for byte, and into a book is refused with nothing written', async () => {
        const game = await createBook(ctx, { title: 'The Drowned Tower', medium: 'GAME', genre: 'Adventure' });
        await createElement(ctx, game.id, { kind: 'CHARACTER', name: 'The keeper' });
        const { bytes } = await exportBibleBundle(ctx, game.id);
        expect(manifestOf(bytes).medium).toBe('GAME');

        const copy = await createBook(ctx, { title: 'Copy', medium: 'GAME' });
        await importBibleBundle(ctx, copy.id, bytes, { bookDetails: 'apply' });
        expect(Buffer.from((await exportBibleBundle(ctx, copy.id)).bytes).equals(Buffer.from(bytes))).toBe(true);

        const book = await createBook(ctx, { title: 'A novel' });
        const versionsBefore = await prisma.bibleEntryVersion.count({ where: { workspaceId: ctx.workspaceId } });
        const refused = await refusal(importBibleBundle(ctx, book.id, bytes, { bookDetails: 'apply' }));
        expect(refused).toMatchObject({ status: 400, details: { reason: 'BUNDLE_REFUSED', problems: [{ path: 'manifest.json', reason: 'BUNDLE_MEDIUM_MISMATCH' }] } });
        expect((refused.details.problems as unknown[]).length).toBe(1);
        expect((await listElements(ctx, book.id)).elements).toEqual([]);
        expect(await getBook(ctx, book.id)).toMatchObject({ title: 'A novel', version: book.version });
        expect(await prisma.bibleEntryVersion.count({ where: { workspaceId: ctx.workspaceId } })).toBe(versionsBefore);
    });

    it('a book\'s bundle goes only into a game that holds no entry (12.9), and a medium the format does not know is refused', async () => {
        const book = await createBook(ctx, { title: 'A novel' });
        await createElement(ctx, book.id, { kind: 'THEME', name: 'Debt' });
        const { bytes } = await exportBibleBundle(ctx, book.id);
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        await createElement(ctx, game.id, { kind: 'CHARACTER', name: 'The keeper' });
        expect((await refusal(importBibleBundle(ctx, game.id, bytes, { bookDetails: 'keep' }))).details).toMatchObject({ problems: [{ reason: 'GAME_NOT_EMPTY' }] });
        expect((await listElements(ctx, game.id)).elements.map((e) => e.name)).toEqual(['The keeper']);
        const files = new Map(filesOf(bytes));
        files.set('manifest.json', new TextEncoder().encode(JSON.stringify({ ...manifestOf(bytes), medium: 'FILM' })));
        expect((await refusal(importBibleBundle(ctx, book.id, zipOf(files), { bookDetails: 'keep' }))).status).toBe(400);
    });
});

describe('the switch', () => {
    it('off, no game can be made, and one made before still opens, exports and deletes', async () => {
        const game = await createBook(ctx, { title: 'Made while it was on', medium: 'GAME' });
        await createElement(ctx, game.id, { kind: 'CHARACTER', name: 'The keeper' });
        process.env.GAME = 'off';
        const before = await prisma.book.count({ where: { workspaceId: ctx.workspaceId } });
        expect(await refusal(createBook(ctx, { title: 'Refused', medium: 'GAME' }))).toMatchObject({ status: 403, details: { reason: 'GAME_NOT_AVAILABLE' } });
        expect(await prisma.book.count({ where: { workspaceId: ctx.workspaceId } })).toBe(before);
        // A book is made as ever.
        expect((await createBook(ctx, { title: 'A novel' })).medium).toBe('BOOK');

        expect((await getBook(ctx, game.id)).title).toBe('Made while it was on');
        await createElement(ctx, game.id, { kind: 'SETTING', name: 'The tower' });
        expect((await exportBibleBundle(ctx, game.id)).bytes.length).toBeGreaterThan(100);
        expect((await exportBiblePdf(ctx, game.id)).bytes.length).toBeGreaterThan(100);
        await deleteBook(ctx, game.id);
        expect((await restoreBook(ctx, game.id)).id).toBe(game.id);
    });
});

describe('what a game does not have', () => {
    type Handler = (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
    const API = path.join(REPO_ROOT, 'src/app/api/w/[workspaceSlug]/books/[bookId]');
    const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

    /** Every route file of the features a game does not have, found where they live, so a new one is asked too. */
    const hiddenRoutes = (): string[] => {
        const out: string[] = [];
        const walk = (dir: string) => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                const abs = path.join(dir, e.name);
                if (e.isDirectory()) walk(abs);
                else if (e.name === 'route.ts') out.push(path.relative(API, abs).split(path.sep).join('/'));
            }
        };
        walk(API);
        return out.filter((f) => /^(?:readiness|materials|patterns)\/|^manuscript\/import\/|\/prose-checks\/|^exports\/cover\//.test(f)).sort();
    };

    /** A body each route's own schema takes where it asks its shape first, so the answer is about the project, never the request. */
    const BODIES: Readonly<Record<string, unknown>> = {
        'PUT readiness/path/route.ts': { path: 'TRADITIONAL' },
        'PUT materials/[kind]/answers/route.ts': { answers: [{ key: 'core', text: 'x' }] },
        'POST materials/[kind]/draft/route.ts': {},
        'POST materials/[kind]/versions/route.ts': { baseVersion: 1, items: [] },
        'POST materials/query-letters/route.ts': { agentName: 'A. Agent', personalLine: 'x' },
        'PATCH materials/query-letters/[variantId]/route.ts': { expectedVersion: 1, agentName: 'A. Agent', personalLine: 'x' },
        'POST patterns/plans/route.ts': { title: 'A plan' },
        'PATCH patterns/plans/[planId]/route.ts': { expectedVersion: 1, title: 'A plan' },
        'POST patterns/plans/[planId]/patterns/route.ts': { expectedVersion: 1, patternKey: 'Descent' },
        'POST patterns/plans/[planId]/repin/route.ts': { expectedVersion: 1, position: 1 },
        'PUT patterns/plans/[planId]/roles/route.ts': { expectedVersion: 1, roleKey: 'p1:hero', elementId: null },
        'PUT patterns/plans/[planId]/steps/route.ts': { expectedVersion: 1, stepKey: 'p1:begin', beatId: null },
        'POST patterns/plans/[planId]/proposals/[proposalId]/accept/route.ts': { name: 'A beat' },
    };

    it('the features are found', () => {
        const files = hiddenRoutes();
        for (const f of ['readiness/route.ts', 'readiness/path/route.ts', 'materials/route.ts', 'manuscript/import/route.ts', 'manuscript/import/preview/route.ts', 'manuscript/prose-checks/settings/route.ts', 'manuscript/scenes/[sceneId]/prose-checks/route.ts', 'exports/cover/route.ts', 'patterns/plans/route.ts', 'patterns/plans/[planId]/route.ts', 'patterns/plans/[planId]/proposals/route.ts', 'patterns/plans/[planId]/proposals/[proposalId]/accept/route.ts']) expect(files).toContain(f);
    });

    it('each answers a game as it answers a project that is not there, and answers a book', async () => {
        const make = async (medium: 'BOOK' | 'GAME') => {
            const p = await createBook(ctx, { title: `Routes of a ${medium}`, medium });
            await createElement(ctx, p.id, { kind: 'STYLE', name: 'Sheet' });
            const { id: chapterId } = await createChapter(ctx, p.id, {});
            const { id: sceneId } = await createScene(ctx, p.id, { chapterId });
            return { bookId: p.id, chapterId, sceneId, elementId: (await listElements(ctx, p.id)).elements[0].id };
        };
        const book = await make('BOOK');
        const game = await make('GAME');
        const NOT_THERE = '404 Book not found.';
        const wrong: string[] = [];
        let asked = 0;
        for (const f of hiddenRoutes()) {
            const mod = (await import(path.join(API, f))) as Record<string, Handler | undefined>;
            for (const m of METHODS) {
                const handler = mod[m];
                if (!handler) continue;
                asked++;
                const ask = async (ids: Record<string, string>): Promise<string> => {
                    const params: Record<string, string> = { workspaceSlug: account.workspaceSlug, ...ids, kind: 'logline', variantId: 'none', versionNumber: '1', planId: 'none', proposalId: 'none' };
                    const url = `http://localhost/api/w/${account.workspaceSlug}/books/${params.bookId}/${path.posix.dirname(f).replace(/\[(\w+)\]/g, (_, k: string) => params[k])}`;
                    const body = m === 'GET' || m === 'DELETE' ? undefined : JSON.stringify(BODIES[`${m} ${f}`] ?? {});
                    const res = await handler(new NextRequest(url, { method: m, body, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.41' } }), { params: Promise.resolve(params) });
                    return res.ok ? String(res.status) : `${res.status} ${((await res.json()) as { error: { message: string } }).error.message}`;
                };
                const answers = { game: await ask(game), missing: await ask({ ...game, bookId: 'not-a-project' }), book: await ask(book) };
                if (answers.game !== NOT_THERE || answers.missing !== NOT_THERE || answers.book === NOT_THERE) wrong.push(`${m} ${f}: ${JSON.stringify(answers)}`);
            }
        }
        expect(wrong).toEqual([]);
        // A 404 that had written first would still read as one: the same requests left the book's rows and none of the game's.
        const written = async (bookId: string) => ({
            answers: await prisma.materialAnswer.count({ where: { bookId } }),
            path: (await prisma.book.findUniqueOrThrow({ where: { id: bookId }, select: { publishingPath: true } })).publishingPath,
            other: (await prisma.queryLetterVariant.count({ where: { bookId } })) + (await prisma.materialVersion.count({ where: { bookId } })) + (await prisma.exportCover.count({ where: { bookId } })) + (await prisma.proseCheckSettings.count({ where: { bookId } })),
        });
        expect(await written(game.bookId)).toEqual({ answers: 0, path: null, other: 0 });
        expect(await written(book.bookId)).toMatchObject({ answers: 1, path: 'TRADITIONAL' });
        expect(asked).toBeGreaterThanOrEqual(23);
    });

    it('a game exports its bible and its script, never an EPUB or a print interior, and nothing is written for one refused', async () => {
        const game = await createBook(ctx, { title: 'Exported', medium: 'GAME' });
        await createElement(ctx, game.id, { kind: 'CHARACTER', name: 'The keeper' });
        const { id: chapterId } = await createChapter(ctx, game.id, {});
        const { id: sceneId } = await createScene(ctx, game.id, { chapterId });
        await saveSceneText(ctx, game.id, sceneId, { html: '<p>The lamp goes out.</p>', baseRevision: 0 });
        const enqueue = async () => undefined;
        for (const request of [{ kind: 'EPUB' }, { kind: 'PRINT_PDF', trim: '5x8' }]) {
            const refused = await refusal(requestExport(ctx, game.id, request, { enqueue } as never));
            expect([request.kind, refused.status, refused.details.reason ?? refused.details]).toEqual([request.kind, 409, 'EXPORT_KIND_NOT_FOR_GAME']);
        }
        expect(await prisma.export.count({ where: { bookId: game.id } })).toBe(0);
        // A row of that kind, however it came to be, is not built again either.
        const row = await prisma.export.create({ data: { workspaceId: ctx.workspaceId, bookId: game.id, kind: 'EPUB', options: {}, status: 'FAILED', failureReason: 'INTERNAL', requestedById: ctx.userId }, select: { id: true } });
        expect(await refusal(rebuildExport(ctx, game.id, row.id, { enqueue } as never))).toMatchObject({ status: 409, details: { reason: 'EXPORT_KIND_NOT_FOR_GAME' } });
        expect(await prisma.export.count({ where: { bookId: game.id } })).toBe(1);
        for (const kind of ['BIBLE_MARKDOWN', 'BIBLE_PDF', 'MANUSCRIPT_DOCX', 'MANUSCRIPT_MARKDOWN']) expect((await requestExport(ctx, game.id, { kind }, { enqueue } as never)).status).toBe('QUEUED');
    });

    it('no nightly reading and no prose check runs over a game\'s script', async () => {
        const mine = workspaceCtx(await createAccount());
        const queued: string[] = [];
        const night = () => executeDraftReadDispatch({ enqueue: async (_n, p) => void queued.push((p as { runId: string }).runId), workspaceIds: [mine.workspaceId], nightKey: nextTestNight() });
        const game = await createBook(mine, { title: 'A game', medium: 'GAME' });
        await createElement(mine, game.id, { kind: 'CHARACTER', name: 'Mara' });
        const { id: chapterId } = await createChapter(mine, game.id, {});
        const { id: sceneId } = await createScene(mine, game.id, { chapterId });
        // The save and the restore themselves queue no check, though one of a book's scene does (below).
        let enqueued = 0;
        const enqueue = async () => void enqueued++;
        const deps = { enqueueProseCheck: enqueue };
        const saved = await saveSceneText(mine, game.id, sceneId, { html: '<p>Mara lit the lamp.</p>', baseRevision: 0 }, deps);
        const again = await saveSceneText(mine, game.id, sceneId, { html: '<p>Mara lit the lamp twice.</p>', baseRevision: saved.revision, checkpoint: true }, deps);
        const restored = await restoreSceneVersion(mine, game.id, sceneId, 1, { baseRevision: again.revision }, deps);
        expect([saved.proseCheck, again.proseCheck, restored.proseCheck, enqueued]).toEqual(['OFF', 'OFF', 'OFF', 0]);
        // It holds no half of the night's share for a reading that will not come.
        expect(await DraftReadRunRepository.workTonight(prisma as never, mine.workspaceId, nextTestNight())).toBe(false);
        await night();
        expect(queued).toEqual([]);
        // A run that names a game all the same is ended unread, by name.
        const run = await prisma.draftReadRun.create({ data: { workspaceId: mine.workspaceId, bookId: game.id, nightKey: nextTestNight() }, select: { id: true } });
        expect((await executeDraftRead({ workspaceId: mine.workspaceId, runId: run.id })).outcome).toBe('NOT_A_BOOK');
        expect(await prisma.draftReadRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: 'SKIPPED', outcome: 'NOT_A_BOOK' });

        expect(await scheduleProseCheck(mine.workspaceId, sceneId, { enqueue, medium: 'GAME' })).toBe('OFF');
        expect(await scheduleProseCheck(mine.workspaceId, sceneId, { enqueue, medium: 'BOOK' })).toBe('SCHEDULED');
        expect(enqueued).toBe(1);
        expect(await executeProseCheck({ workspaceId: mine.workspaceId, sceneId }, { charge: async () => undefined } as never)).toEqual({ outcome: 'NOT_A_BOOK', findings: 0 });
        expect(await prisma.sceneProseCheck.count({ where: { sceneId } })).toBe(0);

        // The same scene in a book is read.
        const book = await createBook(mine, { title: 'A novel' });
        await createElement(mine, book.id, { kind: 'CHARACTER', name: 'Mara' });
        const part = await createChapter(mine, book.id, {});
        const scene = await createScene(mine, book.id, { chapterId: part.id });
        expect((await saveSceneText(mine, book.id, scene.id, { html: '<p>Mara lit the lamp.</p>', baseRevision: 0 }, deps)).proseCheck).toBe('SCHEDULED');
        expect(enqueued).toBe(2);
        expect(await DraftReadRunRepository.workTonight(prisma as never, mine.workspaceId, nextTestNight())).toBe(true);
        await night();
        expect(queued).toHaveLength(1);
        expect((await executeProseCheck({ workspaceId: mine.workspaceId, sceneId: scene.id }, { charge: async () => undefined } as never)).outcome).toBe('CHECKED');
    });
});

describe('a whole-project session', () => {
    it('on a book pins the packs it pinned before there were games, by name and content hash', async () => {
        const recorded = (JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'tests/fixtures/book-medium/baseline.json'), 'utf8')) as { wholeBookPins: Record<string, string> }).wholeBookPins;
        const pinsOf = async (medium: 'BOOK' | 'GAME') => {
            const p = await createBook(ctx, { title: `Whole ${medium}`, medium });
            await createElement(ctx, p.id, { kind: 'PREMISE', name: 'Premise' });
            const view = await startInterview(ctx, p.id, { scope: 'BOOK', depth: 1, detail: 1 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
            const row = await prisma.interviewSession.findUniqueOrThrow({ where: { id: view.session.id }, select: { packPins: true } });
            return Object.fromEntries((row.packPins as Array<{ name: string; contentHash: string }>).map((x) => [x.name, x.contentHash]));
        };
        expect(await pinsOf('BOOK')).toEqual(recorded);
        // 12.5a: a game's whole-project session pins the book's packs and, beside them, a game's eleven craft packs and its
        // relations pack (the book's pins above are unchanged by them).
        const game = Object.keys(await pinsOf('GAME'));
        expect(game.filter((n) => !(n in recorded)).sort()).toEqual([...SHIPPED_GAME_KINDS.map((k) => `craft-${k.toLowerCase()}`), 'game-relations'].sort());
        expect(Object.keys(recorded).filter((n) => !game.includes(n))).toEqual([]);
        expect(Object.keys(recorded).filter((n) => n.startsWith('craft-'))).toHaveLength(BOOK_KINDS.length);
    });
});

describe('the plan', () => {
    it('a game takes one place of the book limit, and a book past it is refused', async () => {
        const stripe = process.env.STRIPE_SECRET_KEY;
        process.env.STRIPE_SECRET_KEY = ['sk', 'test', 'projectmedium'].join('_');
        try {
            const free = workspaceCtx(await createAccount());
            await createBook(free, { title: 'The one place', medium: 'GAME' });
            for (const medium of ['BOOK', 'GAME']) {
                expect(await refusal(createBook(free, { title: 'One more', medium }))).toMatchObject({ status: 403, details: { reason: 'PLAN_LIMIT_EXCEEDED', limit: 'BOOKS', current: 1 } });
            }
        } finally {
            if (stripe === undefined) delete process.env.STRIPE_SECRET_KEY;
            else process.env.STRIPE_SECRET_KEY = stripe;
        }
    });
});
