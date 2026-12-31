/**
 * THE FIRST ELEVEN GAME KINDS AGAINST A REAL DATABASE (12.4, D74), through the ordinary routes:
 *
 *   - each kind is made, filled, linked in every way it declares, versioned, restored, taken out in a bundle and put
 *     back into another game, whose own bundle is the first one byte for byte;
 *   - what this release reads a game kind for and what it does not: the board, search, a share link and (12.5a) the
 *     interview and its question's context do, with the game's own packs; no reconcile, research fit or fact extraction
 *     does, since each of those prompts was judged over a book alone;
 *   - 12.5a: which voices question a game, a whole game's pins, a round about a game's own entry waiting for the game's
 *     reconcile, and a game pack that does not mount refusing the sessions that need it and no other;
 *   - the stress test, the gap hunt and a brief that names a level are refused for a game (409 `NOT_FOR_GAMES_YET`),
 *     with nothing asked of a model, reserved, charged or written; a book beside it is refused nothing by that name.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import { NextRequest } from 'next/server';
import { BUNDLE_ZIP_LIMITS } from '@/app-layer/schemas/bible-transfer';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement, getBookBoard, getElement, listElements } from '@/app-layer/usecases/bible-elements';
import { exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { addRelation, getRelation } from '@/app-layer/usecases/bible-relations';
import { searchBook } from '@/app-layer/usecases/book-search';
import { createBook } from '@/app-layer/usecases/books';
import { getGapHuntPage, runGapHunt } from '@/app-layer/usecases/gap-hunts';
import { closeRoundAndReconcile, GAME_RECONCILE_NOT_EVALUATED, loadRoundInput, reconcileRound } from '@/app-layer/usecases/enrichment-reconcile';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { RELATED_MAX } from '@/app-layer/usecases/interview-state';
import { getBookInterviewDefaults, setBookInterviewDefaults, setWorkspaceInterviewDefaults } from '@/app-layer/usecases/interview-defaults';
import { startInterview } from '@/app-layer/usecases/interviews';
import { getPacks } from '@/lib/interview/packs';
import { seedReconciledRound, stubReconciler } from '../helpers/enrichment';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { updateSceneMeta } from '@/app-layer/usecases/manuscript-scenes';
import { createResearchBrief, dispatchResearchRun } from '@/app-layer/usecases/research-briefs';
import { readBookText, scopeOf } from '@/app-layer/usecases/research-common';
import { loadResearchPage } from '@/app-layer/usecases/research-pages';
import { createShareLink, openShareLink } from '@/app-layer/usecases/share-links';
import { executeStressTest, getStressTestPage, startStressTest } from '@/app-layer/usecases/stress-tests';
import { readZip } from '@/lib/archive/zip';
import type { FieldValue } from '@/lib/bible/field-values';
import { BOOK_KINDS, isGameKind, SHIPPED_GAME_KINDS, type BibleKind } from '@/lib/bible/kinds';
import type { FieldDef } from '@/lib/bible/template-schema';
import { getTemplate } from '@/lib/bible/templates';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { seedGame } from '../helpers/game-bible';
import { stubQuestionEmbedder } from '../helpers/interview';
import { pdfText } from '../helpers/pdf-text';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(180_000);

const before = { game: process.env.GAME, scan: process.env.AV_SCAN_MODE };
let ctx: WorkspaceRequestContext;
beforeAll(async () => {
    process.env.GAME = 'on';
    process.env.AV_SCAN_MODE = 'disabled';
    const account = await createAccount();
    ctx = workspaceCtx(account);
    session.userId = account.userId;
});
afterAll(async () => {
    for (const [key, value] of [['GAME', before.game], ['AV_SCAN_MODE', before.scan]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    await prisma.$disconnect();
});

type Handler = (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const ROUTES = {
    elements: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/elements/route'),
    fields: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/fields/route'),
    version: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/versions/[versionNumber]/route'),
    restore: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/versions/[versionNumber]/restore/route'),
    relations: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/relations/route'),
    relationFields: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/relations/[relationId]/fields/route'),
    exportBundle: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/export/bundle/route'),
    importBundle: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/import/bundle/route'),
    stress: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/stress-tests/route'),
    gaps: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/gap-hunts/route'),
    briefs: () => import('@/app/api/w/[workspaceSlug]/books/[bookId]/research/briefs/route'),
} as const;

async function call(route: keyof typeof ROUTES, method: 'GET' | 'POST' | 'PUT', params: Record<string, string>, body?: unknown, query = ''): Promise<Response> {
    const handler = ((await ROUTES[route]()) as unknown as Record<string, Handler>)[method];
    const bytes = body instanceof Uint8Array;
    return handler(
        new NextRequest(`http://localhost/api/w/${ctx.workspaceSlug}/x${query}`, {
            method,
            ...(body === undefined ? {} : { body: bytes ? Buffer.from(body as Uint8Array) : JSON.stringify(body) }),
            headers: { 'content-type': bytes ? 'application/zip' : 'application/json', 'x-forwarded-for': '198.51.100.77' },
        }),
        { params: Promise.resolve({ workspaceSlug: ctx.workspaceSlug!, ...params }) },
    );
}
/** The answer's body, the status checked first (its text says why when it is not the one expected). */
async function ok<T>(res: Response, status: number): Promise<T> {
    const text = await res.text();
    expect({ status: res.status, text: res.status === status ? '' : text }).toEqual({ status, text: '' });
    return JSON.parse(text) as T;
}

async function refusal(p: Promise<unknown>): Promise<{ status: number; reason: unknown }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, reason: (err.details as { reason?: unknown } | undefined)?.reason };
        throw err;
    }
    throw new Error('expected a refusal');
}

describe('each kind, by the ordinary routes', () => {
    let gameId: string;
    /** Two entries of each game kind (a kind may link to itself) and one of each story kind a link reaches. */
    const ids = new Map<BibleKind, string[]>();
    const idOf = (kind: BibleKind, n = 0) => ids.get(kind)![n];

    /** A value the field takes, no two fields' alike where the type allows it. */
    const valueFor = (def: FieldDef, n: number): FieldValue => {
        switch (def.type) {
            case 'text':
                return `${def.label}, in words ${n}.`;
            case 'richtext':
                return `<p>${def.label}, at length ${n}.</p>`;
            case 'list':
                return [`first ${n}`, `second ${n}`];
            case 'choice':
                return def.options[n % def.options.length].value;
            case 'scale':
                return 1 + (n % 5);
            case 'number':
                return def.min + (def.decimals === 0 ? n : n + (def.decimals === 1 ? 0.5 : 0.25));
            case 'condition':
                return { any: [{ is: 'HAS', id: idOf('ITEM'), atLeast: 1 }, { all: [{ is: 'REACHED', id: idOf('LEVEL'), atLeast: 1 }, { is: 'HAS', id: idOf('RESOURCE'), atLeast: 20 }] }] };
        }
    };
    const filled = (defs: readonly FieldDef[]) => defs.map((def, i) => ({ key: def.key, value: valueFor(def, i + 1) }));

    beforeAll(async () => {
        gameId = (await createBook(ctx, { title: 'Every kind', medium: 'GAME' })).id;
        const targets = new Set(SHIPPED_GAME_KINDS.flatMap((k) => getTemplate(k).relationTypes.flatMap((r) => r.targetKinds)));
        for (const kind of [...SHIPPED_GAME_KINDS, ...BOOK_KINDS.filter((k) => targets.has(k))]) {
            const made: string[] = [];
            for (let n = 1; n <= (isGameKind(kind) ? 2 : 1); n++) {
                const { element } = await ok<{ element: { id: string; kind: string } }>(await call('elements', 'POST', { bookId: gameId }, { kind, name: `${getTemplate(kind).label} ${n}`, summary: `The ${n}th of its kind.` }), 201);
                expect(element.kind).toBe(kind);
                made.push(element.id);
            }
            ids.set(kind, made);
        }
    });

    it.each(SHIPPED_GAME_KINDS)('%s is filled, versioned and restored', async (kind) => {
        const elementId = idOf(kind);
        const fields = filled(getTemplate(kind).fields);
        const { element: saved } = await ok<{ element: { versionNumber: number } }>(await call('fields', 'PUT', { bookId: gameId, elementId }, { baseVersion: 1, fields }), 200);
        expect(saved.versionNumber).toBe(2);
        const { version } = await ok<{ version: { snapshot: { fields: Array<{ key: string; value: unknown }> } } }>(await call('version', 'GET', { bookId: gameId, elementId, versionNumber: '2' }), 200);
        expect(version.snapshot.fields.map(({ key, value }) => ({ key, value }))).toEqual(fields);
        await ok(await call('fields', 'PUT', { bookId: gameId, elementId }, { baseVersion: 2, fields: fields.map(({ key }) => ({ key, value: null })) }), 200);
        expect((await getElement(ctx, gameId, elementId)).fields.filter((f) => f.value !== null)).toEqual([]);
        await ok(await call('restore', 'POST', { bookId: gameId, elementId, versionNumber: '2' }, { baseVersion: 3 }), 201);
        expect((await getElement(ctx, gameId, elementId)).fields.map((f) => ({ key: f.key, value: f.value }))).toEqual(fields);
    });

    it('and linked in every way it declares, to every kind each link reaches, read from both ends', async () => {
        for (const kind of SHIPPED_GAME_KINDS) {
            for (const type of getTemplate(kind).relationTypes) {
                for (const target of type.targetKinds) {
                    const to = target === kind ? idOf(target, 1) : idOf(target);
                    const { relation } = await ok<{ relation: { id: string } }>(await call('relations', 'POST', { bookId: gameId }, { fromElementId: idOf(kind), toElementId: to, type: type.key }), 201);
                    const fields = filled(type.fields);
                    const { relation: saved } = await ok<{ relation: { fields: Array<{ field: { key: string }; value: unknown }> } }>(await call('relationFields', 'PUT', { bookId: gameId, relationId: relation.id }, { baseVersion: 1, fields }), 200);
                    expect(saved.fields.map((f) => ({ key: f.field.key, value: f.value }))).toEqual(fields);
                    const end = (await getElement(ctx, gameId, to)).relations.find((r) => r.id === relation.id);
                    expect([type.key, end?.label, end?.direction]).toEqual([type.key, type.inverseLabel, 'incoming']);
                }
            }
        }
    });

    it('goes out in a bundle and comes back into another game, whose own bundle is the first byte for byte', async () => {
        const first = await call('exportBundle', 'GET', { bookId: gameId });
        expect(first.status).toBe(200);
        const bytes = new Uint8Array(await first.arrayBuffer());
        const files = readZip(bytes, BUNDLE_ZIP_LIMITS);
        for (const kind of SHIPPED_GAME_KINDS) expect([...files.keys()].filter((f) => f.startsWith(`${kind.toLowerCase()}/`))).toHaveLength(3);
        const text = [...files.values()].map((b) => new TextDecoder().decode(b)).join('\n');
        expect([...ids.values()].flat().filter((id) => text.includes(id))).toEqual([]);

        const target = (await createBook(ctx, { title: 'Another', medium: 'GAME' })).id;
        await ok(await call('importBundle', 'POST', { bookId: target }, bytes, '?bookDetails=apply'), 200);
        const second = await call('exportBundle', 'GET', { bookId: target });
        expect(Buffer.from(await second.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
        // A book takes none of it.
        const book = (await createBook(ctx, { title: 'A novel' })).id;
        const refused = await ok<{ error: { details: { reason: string } } }>(await call('importBundle', 'POST', { bookId: book }, bytes), 400);
        expect(refused.error.details.reason).toBe('BUNDLE_REFUSED');
        expect(await prisma.bibleElement.count({ where: { bookId: book } })).toBe(0);
    });

    it('no fact is drawn from one, and each is embedded', async () => {
        const mine = SHIPPED_GAME_KINDS.flatMap((k) => ids.get(k)!);
        const rows = await runWithoutRls({ reason: 'test' }, (db) => db.bibleFactExtraction.findMany({ where: { bookId: gameId }, select: { elementId: true, relationId: true } }));
        expect(rows.filter((r) => r.relationId !== null || mine.includes(r.elementId!))).toEqual([]);
        expect(rows.length).toBeGreaterThan(0);
        expect(await runWithoutRls({ reason: 'test' }, (db) => db.embeddingTask.count({ where: { sourceModel: 'BibleElement', sourceId: { in: mine } } }))).toBe(mine.length);
    });
});

describe('the demonstration game', () => {
    let seeded: Awaited<ReturnType<typeof seedGame>>;
    beforeAll(async () => {
        seeded = await seedGame(ctx);
    });

    it('is on the board, in search, in the PDF and behind a share link', async () => {
        const board = await getBookBoard(ctx, seeded.gameId);
        expect(board.unknownKindEntries).toBe(0);
        expect(Object.fromEntries(board.kinds.filter((k) => k.entryCount > 0).map((k) => [k.kind, k.entryCount]))).toEqual({ ABILITY: 1, ITEM: 1, LEVEL: 2, CHARACTER: 2, SETTING: 1 });
        const { hits } = await searchBook(ctx, seeded.gameId, { q: 'gallery' });
        expect(JSON.stringify(hits)).toContain('The Bell Gallery');
        expect(pdfText((await exportBiblePdf(ctx, seeded.gameId)).bytes)).toContain('Bell Key');
        const view = await openShareLink('anon', (await createShareLink(ctx, seeded.gameId, { subject: 'BIBLE' })).url.split('#t=')[1]);
        expect(JSON.stringify(view)).toContain('The Drowned Vault');
    });

    it('the locked door is one link with the exact door’s need, and the two things that open the far side are read with it', async () => {
        const door = await getRelation(ctx, seeded.gameId, seeded.doorId);
        expect([door.type, door.from.id, door.to.id, door.symmetric]).toEqual(['leads_to', seeded.levelId, seeded.beyondId, false]);
        expect(door.fields.find((f) => f.field.key === 'needs')?.value).toEqual({ any: [{ is: 'HAS', id: seeded.itemId, atLeast: 1 }, { is: 'HAS', id: seeded.abilityId, atLeast: 1 }] });
        expect(door.conditionEntries?.map((e) => e.name).sort()).toEqual(['Bell Key', 'Deep Breath']);
        // The way back is a link of its own.
        await addRelation(ctx, seeded.gameId, { fromElementId: seeded.beyondId, toElementId: seeded.levelId, type: 'leads_to' });
        expect(await refusal(addRelation(ctx, seeded.gameId, { fromElementId: seeded.levelId, toElementId: seeded.beyondId, type: 'leads_to' }))).toEqual({ status: 409, reason: 'RELATION_EXISTS' });
    });

    it('a game’s own entries and links are asked about (12.5a), with its packs, and shown to the question call as context', async () => {
        const DEPS = () => ({ generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const pinned = async (sessionId: string) => ((await prisma.interviewSession.findUniqueOrThrow({ where: { id: sessionId } })).packPins as Array<{ name: string }>).map((p) => p.name);
        const kind = await startInterview(ctx, seeded.gameId, { scope: 'KIND', kind: 'LEVEL' }, DEPS());
        expect(await pinned(kind.session.id)).toEqual(expect.arrayContaining(['craft-level', 'game-relations']));
        const element = await startInterview(ctx, seeded.gameId, { scope: 'ELEMENT', elementId: seeded.levelId }, DEPS());
        expect(await pinned(element.session.id)).toEqual(['craft-level']);
        await startInterview(ctx, seeded.gameId, { scope: 'SELECTION', elementIds: [seeded.maraId, seeded.itemId] }, DEPS());
        // The locked door is a game's own link: the game's relations pack questions it, never the story's.
        const door = await startInterview(ctx, seeded.gameId, { scope: 'SELECTION', relationIds: [seeded.doorId] }, DEPS());
        expect(await pinned(door.session.id)).toEqual(['game-relations']);
        await addRelation(ctx, seeded.gameId, { fromElementId: seeded.levelId, toElementId: seeded.maraId, type: 'related_to' });
        const deps = DEPS();
        await startInterview(ctx, seeded.gameId, { scope: 'ELEMENT', elementId: seeded.maraId }, deps);
        const asked = JSON.stringify(deps.generator.calls.map((c) => c.data));
        // Her link to Oren is her context, and now her link to the vault too.
        expect(asked).toContain('The last ringer');
        expect(asked).toContain('Drowned Vault');
        // A `related_to` from a level is a story's link: the story's relations pack asks about it.
        const story = await startInterview(ctx, seeded.gameId, { scope: 'SELECTION', relationIds: [(await prisma.bibleRelation.findFirstOrThrow({ where: { bookId: seeded.gameId, type: 'related_to', fromElementId: seeded.levelId } })).id] }, DEPS());
        expect(await pinned(story.session.id)).toEqual(['relations']);
    });

    it('a whole-game session pins the 16 story packs, the 11 game packs and both relations packs; reconcile and research are given the story’s names alone', async () => {
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const view = await startInterview(ctx, seeded.gameId, { scope: 'BOOK', depth: 1, detail: 1 }, deps);
        const stored = await prisma.interviewSession.findUniqueOrThrow({ where: { id: view.session.id }, include: { rounds: true, questions: { select: { element: { select: { kind: true } } } } } });
        expect(stored.questions.length).toBeGreaterThan(0);
        const pins = (stored.packPins as Array<{ name: string }>).map((p) => p.name);
        expect(pins.filter((n) => n.startsWith('craft-')).sort()).toEqual([...BOOK_KINDS, ...SHIPPED_GAME_KINDS].map((k) => `craft-${k.toLowerCase()}`).sort());
        expect(pins.filter((n) => !n.startsWith('craft-')).sort()).toEqual(['game-relations', 'relations']);
        expect(stored.questions.filter((q) => isGameKind(q.element.kind)).length).toBeGreaterThan(0);

        const story = ['Mara Quell', 'Oren', 'The flooded chapel'];
        const round = await runInWorkspaceContext(ctx, (db) => loadRoundInput(db, ctx, stored as never, stored.rounds[0] as never));
        expect(round.bookElements.map((e) => e.name).sort()).toEqual(story);
        const read = await runInWorkspaceContext(ctx, (db) => readBookText(db, ctx, seeded.gameId));
        expect([...read.names].sort()).toEqual(story);
        // The egress index still holds a brief to the game's words (12.2).
        expect(read.elements.has(seeded.levelId)).toBe(true);
    });

    it('a setting many levels are set in shows the question call its links up to the bound, levels counted as any entry (12.5a)', async () => {
        const { id: gameId } = await createBook(ctx, { title: 'Crowded', medium: 'GAME' });
        const { id: harbour } = await createElement(ctx, gameId, { kind: 'SETTING', name: 'The harbour' });
        for (let n = 1; n <= RELATED_MAX; n++) {
            const { id: pier } = await createElement(ctx, gameId, { kind: 'LEVEL', name: `Pier ${n}` });
            await addRelation(ctx, gameId, { fromElementId: pier, toElementId: harbour, type: 'set_in' });
        }
        const { id: ringer } = await createElement(ctx, gameId, { kind: 'CHARACTER', name: 'Ilse', summary: 'She keeps the harbour light.' });
        await addRelation(ctx, gameId, { fromElementId: ringer, toElementId: harbour, type: 'related_to' });
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        await startInterview(ctx, gameId, { scope: 'ELEMENT', elementId: harbour }, deps);
        // 12.4 left a level out of what the call is shown; a level can be asked about now, so it is shown as any linked entry is.
        const related = JSON.parse(deps.generator.calls[0].data.find((b) => b.label === 'related-elements')!.text) as Array<{ kind: string }>;
        expect(related).toHaveLength(RELATED_MAX);
        expect(related.every((r) => r.kind === 'LEVEL')).toBe(true);
    });

    it('a scene whose only link is an item can still be asked about: its own card is the subject', async () => {
        const { id: chapterId } = await createChapter(ctx, seeded.gameId, {});
        const { id: sceneId } = await createScene(ctx, seeded.gameId, { chapterId });
        const scene = await prisma.manuscriptScene.findUniqueOrThrow({ where: { id: sceneId }, select: { revision: true } });
        await updateSceneMeta(ctx, seeded.gameId, sceneId, { baseRevision: scene.revision, linkedElementIds: [seeded.itemId] });
        const view = await startInterview(ctx, seeded.gameId, { scope: 'SCENE', sceneId }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        expect(view.session.scope).toBe('SCENE');
        expect(await prisma.question.count({ where: { sessionId: view.session.id } })).toBeGreaterThan(0);
    });
});

describe('not for games yet', () => {
    let gameId: string;
    let levelId: string;
    let maraId: string;
    let bookId: string;
    const never = () => {
        throw new Error('asked of a game');
    };
    const written = async (id: string) => ({
        calls: await prisma.aiCallLog.count({ where: { workspaceId: ctx.workspaceId } }),
        held: await prisma.aiSpendReservation.count({ where: { workspaceId: ctx.workspaceId } }),
        month: await prisma.usageMonth.findMany({ where: { workspaceId: ctx.workspaceId }, select: { deepSessions: true } }),
        tests: await prisma.stressTest.count({ where: { bookId: id } }),
        hunts: await prisma.gapHunt.count({ where: { bookId: id } }),
        briefs: await prisma.researchBrief.count({ where: { bookId: id } }),
        runs: await prisma.researchRun.count({ where: { bookId: id } }),
        audit: await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId, action: { in: ['STRESS_TEST_REQUESTED', 'GAP_HUNT_RUN', 'RESEARCH_BRIEF_CREATED', 'RESEARCH_RUN_REQUESTED'] } } }),
    });
    const refusedBy = async (res: Response) => ({ status: res.status, reason: ((await res.json()) as { error: { details?: { reason?: string } } }).error.details?.reason });
    const NOT_YET = { status: 409, reason: 'NOT_FOR_GAMES_YET' };
    const brief = (scopeElementIds: string[]) => ({ question: 'How were medieval harbour bells cast?', purpose: 'For the tower.', depth: 'QUICK', scopeElementIds });

    beforeAll(async () => {
        const seeded = await seedGame(ctx, 'Refused');
        ({ gameId, levelId, maraId } = seeded);
        bookId = (await createBook(ctx, { title: 'A novel' })).id;
        await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara' });
    });

    it('a stress test, a gap hunt and a brief that names a level are refused by the routes, with nothing charged or written', async () => {
        const start = await written(gameId);
        expect(await refusedBy(await call('stress', 'POST', { bookId: gameId }, { confirmWorstCaseMicroUsd: 900_000 }))).toEqual(NOT_YET);
        expect(await refusedBy(await call('gaps', 'POST', { bookId: gameId }, { confirmWorstCaseMicroUsd: 900_000 }))).toEqual(NOT_YET);
        expect(await refusedBy(await call('gaps', 'POST', { bookId: gameId }, {}))).toEqual(NOT_YET);
        expect(await refusedBy(await call('briefs', 'POST', { bookId: gameId }, brief([maraId, levelId])))).toEqual(NOT_YET);
        expect(await written(gameId)).toEqual(start);
    });

    it('before the model, its price and the minute are asked, whatever the deployment could do', async () => {
        const gate = () => ({ mounted: true }) as never;
        expect(await refusal(startStressTest(ctx, gameId, { confirmWorstCaseMicroUsd: 900_000 }, { gate, worstCase: never, charge: never, enqueue: never }))).toEqual(NOT_YET);
        expect(await refusal(runGapHunt(ctx, gameId, { confirmWorstCaseMicroUsd: 900_000 }, { gate, worstCase: never, charge: never, ranker: never }))).toEqual(NOT_YET);
    });

    it('their page says so and prices nothing; a book beside the game has both', async () => {
        const stress = await getStressTestPage(ctx, gameId, { worstCase: never });
        expect(stress).toMatchObject({ unavailable: 'NOT_FOR_GAMES_YET', estimate: null, tests: [] });
        const gaps = await getGapHuntPage(ctx, gameId, { worstCase: never });
        expect(gaps).toMatchObject({ notForGamesYet: true, assessed: false, ranking: { available: false }, hunt: { candidates: [], picks: [], sessions: [] } });
        expect((await getStressTestPage(ctx, bookId)).estimate).not.toBeNull();
        expect((await getStressTestPage(ctx, bookId)).unavailable).not.toBe('NOT_FOR_GAMES_YET');
        const own = await getGapHuntPage(ctx, bookId);
        expect([own.notForGamesYet, own.assessed]).toEqual([false, true]);
        expect(own.hunt.candidates.length).toBeGreaterThan(0);
    });

    it('a test another release queued for a game ends unsent', async () => {
        const row = await prisma.stressTest.create({ data: { workspaceId: ctx.workspaceId, bookId: gameId, confirmedWorstMicroUsd: 900_000, requestedById: ctx.userId } });
        const ran = await executeStressTest({ workspaceId: ctx.workspaceId, stressTestId: row.id }, { gate: () => ({ mounted: true }) as never, tester: never, charge: never });
        expect(ran).toEqual({ ran: true, outcome: 'NOT_EVALUATED' });
        expect(await prisma.stressTest.findUniqueOrThrow({ where: { id: row.id }, select: { status: true, costMicroUsd: true } })).toEqual({ status: 'STOPPED', costMicroUsd: BigInt(0) });
        expect((await getStressTestPage(ctx, gameId)).tests.map((t) => t.id)).toEqual([row.id]);
    });

    it('research about a game is about its story: the picker offers no other entry, and the fit step reads none', async () => {
        const page = await loadResearchPage(ctx, gameId);
        expect(page.storyKindsOnly).toBe(true);
        expect(page.elements.map((e) => e.name).sort()).toEqual(['Mara Quell', 'Oren', 'The flooded chapel']);
        const novel = await loadResearchPage(ctx, bookId);
        expect([novel.storyKindsOnly, novel.elements.map((e) => e.name)]).toEqual([false, ['Mara']]);

        // The chapel's one link is to the vault.
        const chapel = page.elements.find((e) => e.name === 'The flooded chapel')!.id;
        const shown = await runInWorkspaceContext(ctx, async (db) => scopeOf(db, ctx, gameId, [chapel, maraId], await readBookText(db, ctx, gameId)));
        expect(shown.map((e) => e.name)).toEqual(['The flooded chapel', 'Mara Quell', 'Oren']);

        const { id } = await createResearchBrief(ctx, gameId, brief([maraId]));
        // The same brief as another release would have written it: refused as it is dispatched, before the minute is charged.
        await prisma.researchBrief.update({ where: { id }, data: { scopeElementIds: [maraId, levelId] } });
        const start = await written(gameId);
        const key = process.env.ANTHROPIC_API_KEY;
        process.env.ANTHROPIC_API_KEY = 'test-key-not-real'; // pragma: allowlist secret
        try {
            expect(await refusal(dispatchResearchRun(ctx, gameId, id, { gate: async () => ({ mounted: true }) as never, enqueue: never }))).toEqual(NOT_YET);
        } finally {
            if (key === undefined) delete process.env.ANTHROPIC_API_KEY;
            else process.env.ANTHROPIC_API_KEY = key;
        }
        expect(await written(gameId)).toEqual(start);
    });

    it('the element list still offers every kind to whoever asks for them all', async () => {
        expect((await listElements(ctx, gameId)).elements.some((e) => e.id === levelId)).toBe(true);
    });
});

describe('the game’s packs and voices (12.5a)', () => {
    let seeded: Awaited<ReturnType<typeof seedGame>>;
    let bookId: string;
    beforeAll(async () => {
        seeded = await seedGame(ctx, 'Voices');
        bookId = (await createBook(ctx, { title: 'A plain book' })).id;
        await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren' });
    });
    afterEach(async () => {
        await setWorkspaceInterviewDefaults(ctx, {});
    });
    const DEPS = () => ({ generator: fakeGenerator(), embedder: stubQuestionEmbedder });

    it('a game is questioned by its four voices and the Socratic one; a book by its own; the other medium’s is a 400, nothing written', async () => {
        const game = await startInterview(ctx, seeded.gameId, { scope: 'ELEMENT', elementId: seeded.maraId, personaKeys: ['game-playtester', 'socratic'] }, DEPS());
        expect(game.session.personaKeys).toEqual(['game-playtester', 'socratic']);
        const count = await prisma.interviewSession.count();
        expect(await refusal(startInterview(ctx, seeded.gameId, { scope: 'ELEMENT', elementId: seeded.maraId, personaKeys: ['gentle-mentor'] }, DEPS()))).toEqual({ status: 400, reason: 'PERSONA_NOT_FOR_MEDIUM' });
        expect(await refusal(startInterview(ctx, bookId, { scope: 'BOOK', personaKeys: ['game-producer'] }, DEPS()))).toEqual({ status: 400, reason: 'PERSONA_NOT_FOR_MEDIUM' });
        expect(await prisma.interviewSession.count()).toBe(count);
        // A project's own defaults are held to its medium; the workspace's keep the book's voices.
        expect((await setBookInterviewDefaults(ctx, seeded.gameId, { personaKeys: ['game-player'] })).personasOffered).toEqual(['socratic', 'game-player', 'game-systems-designer', 'game-producer', 'game-playtester']);
        expect(await refusal(setBookInterviewDefaults(ctx, seeded.gameId, { personaKeys: ['ruthless-editor'] }))).toEqual({ status: 400, reason: 'PERSONA_NOT_FOR_MEDIUM' });
        expect(await refusal(setBookInterviewDefaults(ctx, bookId, { personaKeys: ['game-player'] }))).toEqual({ status: 400, reason: 'PERSONA_NOT_FOR_MEDIUM' });
        expect(await refusal(setWorkspaceInterviewDefaults(ctx, { personaKeys: ['game-player'] }))).toEqual({ status: 400, reason: 'PERSONA_NOT_FOR_MEDIUM' });
        expect((await getBookInterviewDefaults(ctx, bookId)).personasOffered).not.toContain('game-player');
        await setBookInterviewDefaults(ctx, seeded.gameId, {});
    });

    it('a workspace whose default voice is a book’s starts a game session without it, and a book session with it', async () => {
        await setWorkspaceInterviewDefaults(ctx, { personaKeys: ['gentle-mentor', 'socratic'] });
        const game = await startInterview(ctx, seeded.gameId, { scope: 'ELEMENT', elementId: seeded.maraId }, DEPS());
        expect(game.session.personaKeys).toEqual(['socratic']);
        const book = await startInterview(ctx, bookId, { scope: 'BOOK' }, DEPS());
        expect(book.session.personaKeys).toEqual(['gentle-mentor', 'socratic']);
    });

    it('a game pack that does not mount refuses a whole-game session by name; a whole-book session starts, and so does a game’s story', async () => {
        const packs = getPacks();
        const broken = { ...packs, files: { ...packs.files, 'craft-quest': { ...packs.files['craft-quest'], record: { state: 'absent' as const } } } };
        const deps = () => ({ ...DEPS(), packs: broken });
        const count = await prisma.interviewSession.count({ where: { bookId: seeded.gameId } });
        try {
            await startInterview(ctx, seeded.gameId, { scope: 'BOOK' }, deps());
            throw new Error('expected a refusal');
        } catch (err) {
            expect(err).toBeInstanceOf(AppError);
            expect([(err as AppError).status, (err as AppError).details]).toEqual([503, expect.objectContaining({ reason: 'PACKS_NOT_MOUNTABLE', packs: [expect.objectContaining({ name: 'craft-quest' })] })]);
        }
        expect(await prisma.interviewSession.count({ where: { bookId: seeded.gameId } })).toBe(count);
        await startInterview(ctx, bookId, { scope: 'BOOK' }, deps());
        await startInterview(ctx, seeded.gameId, { scope: 'ELEMENT', elementId: seeded.maraId }, deps());
    });

    it('a round about a game’s own entry waits for the game’s reconcile: REFUSED RECONCILE_NOT_EVALUATED, nothing sent; a game’s story is reconciled', async () => {
        const quest = (await createElement(ctx, seeded.gameId, { kind: 'QUEST', name: 'Ring the bell' })).id;
        const calls = { n: 0 };
        const { sessionId } = await seedReconciledRound(ctx, seeded.gameId, quest, { reconciler: stubReconciler(calls) });
        const run = await prisma.reconcileRun.findFirstOrThrow({ where: { sessionId } });
        expect([run.status, run.outcome, (run.metrics as { refusalReason?: string }).refusalReason]).toEqual(['REFUSED', 'RECONCILE_NOT_EVALUATED', GAME_RECONCILE_NOT_EVALUATED]);
        expect(calls.n).toBe(0);
        expect(await prisma.enrichmentProposal.count({ where: { sessionId } })).toBe(0);
        // Asked again, it waits again: the answers are kept for the game's reconcile.
        expect(await prisma.answer.count({ where: { question: { sessionId } } })).toBeGreaterThan(0);
        const again = await reconcileRound(ctx, seeded.gameId, sessionId, '1', { reconciler: stubReconciler(calls) });
        expect([again.status, again.outcome]).toEqual(['REFUSED', 'RECONCILE_NOT_EVALUATED']);
        expect(calls.n).toBe(0);

        // A story's link (`related_to`, asked with the story's pack) with a game's entry at one end waits too: the book's
        // reconcile never saw a level at the end of a link.
        const linkId = (await addRelation(ctx, seeded.gameId, { fromElementId: seeded.orenId, toElementId: seeded.levelId, type: 'related_to' })).id;
        const linkView = await startInterview(ctx, seeded.gameId, { scope: 'SELECTION', relationIds: [linkId], depth: 2, detail: 3 }, DEPS());
        expect(linkView.round!.questions.length).toBeGreaterThan(0);
        for (const q of linkView.round!.questions) {
            const body = q.kind === 'CHOICE' || q.kind === 'EITHER_OR' ? { choice: q.options![0] } : q.kind === 'SCALE' ? { scale: 3 } : { text: 'Oren dived the vault once, and never again.' };
            await answerQuestion(ctx, seeded.gameId, linkView.session.id, q.id, body);
        }
        await closeRoundAndReconcile(ctx, seeded.gameId, linkView.session.id, String(linkView.round!.number), { skipUnanswered: true }, { reconciler: stubReconciler(calls) });
        const linkRun = await prisma.reconcileRun.findFirstOrThrow({ where: { sessionId: linkView.session.id } });
        expect([linkRun.status, linkRun.outcome]).toEqual(['REFUSED', 'RECONCILE_NOT_EVALUATED']);
        expect(calls.n).toBe(0);

        const story = (await createElement(ctx, seeded.gameId, { kind: 'CHARACTER', name: 'The verger' })).id;
        const other = await seedReconciledRound(ctx, seeded.gameId, story, { reconciler: stubReconciler(calls) });
        expect((await prisma.reconcileRun.findFirstOrThrow({ where: { sessionId: other.sessionId } })).outcome).not.toBe('RECONCILE_NOT_EVALUATED');
        expect(calls.n).toBe(1);
    });
});
