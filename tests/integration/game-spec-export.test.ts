/**
 * A GAME'S SPEC AS AN EXPORT, AGAINST A REAL DATABASE (12.4, D74, D77), through the request and the exporter's job:
 *
 *   - both forms are built from ONE recorded version of the game, checked, named by the spec's SHA-256 and served; a
 *     rebuild gives the same bytes after the game moved on;
 *   - refused at the request with nothing written: a book, a game with no entry of its own, one that needs a deleted
 *     entry (each named), and, until somebody has said they read what the file holds, the first of a game;
 *   - the exporter asks again: what broke, or went, between the request and the build ends FAILED by name, with no file
 *     and no recorded version;
 *   - no word of a summary, a scene, a comment, an answer, a link's note or a person is in a spec, whatever it was asked.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement, deleteElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { BibleVersionRepository } from '@/app-layer/repositories/bible.repository';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';
import { createThread } from '@/app-layer/usecases/comments';
import { executeExportBuild, type ExportBuildDeps } from '@/app-layer/usecases/export-build';
import { getExport, getExportsPage, issueExportDownload, rebuildExport, requestExport, serveExportDownload } from '@/app-layer/usecases/exports';
import { readGameSnapshot } from '@/app-layer/usecases/game-snapshot';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { startInterview } from '@/app-layer/usecases/interviews';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { buildGameSpec, serialiseGameSpec, specSha256 } from '@/lib/game/spec/build';
import { gameSpecMarkdown } from '@/lib/game/spec/markdown';
import { gameSpecSchema, type GameSpec } from '@/lib/game/spec/schema';
import { parseGamePayload, serialiseGamePayload } from '@/lib/export/snapshot';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import { withTempStorageRoot } from '../helpers/exports';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { seedGame, type SeededGame } from '../helpers/game-bible';
import { stubQuestionEmbedder } from '../helpers/interview';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(180_000);

const restoreRoot = withTempStorageRoot('ink-game-spec-');
const before = process.env.GAME;
beforeAll(() => {
    process.env.GAME = 'on';
});
afterAll(async () => {
    if (before === undefined) delete process.env.GAME;
    else process.env.GAME = before;
    restoreRoot();
    await prisma.$disconnect();
});

const storage = new LocalStorageProvider();
const DEPS: ExportBuildDeps = { storage, scan: async () => ({ status: 'CLEAN' as const, engine: 'test', durationMs: 0 }) };
const SEEN = { noticeSeen: true };

async function refusal(work: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await work;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

const ask = (ctx: WorkspaceRequestContext, bookId: string, request: Record<string, unknown>) => requestExport(ctx, bookId, request, { enqueue: async () => undefined });
const build = (ctx: WorkspaceRequestContext, exportId: string) => executeExportBuild({ workspaceId: ctx.workspaceId, exportId }, DEPS);

async function served(ctx: WorkspaceRequestContext, bookId: string, exportId: string): Promise<{ fileName: string; contentType: string; text: string }> {
    const url = new URL((await issueExportDownload(ctx, bookId, exportId, 'https://app.example')).url);
    const file = await serveExportDownload(ctx, bookId, exportId, { expires: url.searchParams.get('expires'), sig: url.searchParams.get('sig') }, { storage });
    return { fileName: file.fileName, contentType: file.contentType, text: Buffer.from(file.bytes).toString('utf8') };
}

async function made(ctx: WorkspaceRequestContext, bookId: string, request: Record<string, unknown>) {
    const { id } = await ask(ctx, bookId, request);
    expect(await build(ctx, id)).toMatchObject({ status: 'READY' });
    return { id, ...(await served(ctx, bookId, id)) };
}

const versionOf = async (elementId: string) => (await prisma.bibleEntryVersion.aggregate({ where: { elementId }, _max: { versionNumber: true } }))._max.versionNumber!;
const counts = async (bookId: string) => ({ exports: await prisma.export.count({ where: { bookId } }), versions: await prisma.exportSnapshot.count({ where: { bookId } }) });

async function author(): Promise<{ ctx: WorkspaceRequestContext; game: SeededGame }> {
    const ctx = workspaceCtx(await createAccount());
    return { ctx, game: await seedGame(ctx) };
}

describe('both forms of one spec', () => {
    it('are built from one recorded version, valid, named by the spec\'s hash, and rebuilt byte for byte', async () => {
        const { ctx, game } = await author();
        const json = await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN });
        const spec = gameSpecSchema.parse(JSON.parse(json.text)) as GameSpec;
        expect(json.text).toBe(serialiseGameSpec(spec));
        const sha = createHash('sha256').update(json.text).digest('hex');
        expect(json).toMatchObject({ fileName: `the-drowned-bell-game-spec-${sha.slice(0, 12)}.json`, contentType: expect.stringMatching(/^application\/json/) });

        // Every entry is there by its id, with the version it was read at; the locked door is whole.
        const ids = spec.rows.map((r) => r.id);
        expect(ids).toEqual(expect.arrayContaining([game.levelId, game.beyondId, game.itemId, game.abilityId]));
        const level = spec.rows.find((r) => r.id === game.levelId)!;
        expect(level).toMatchObject({ name: 'The Drowned Vault', source: { id: game.levelId, version: await versionOf(game.levelId) } });
        const door = spec.links.find((l) => l.id === game.doorId)!;
        expect(JSON.stringify(door)).toContain(game.itemId);
        expect(JSON.stringify(door)).toContain(game.abilityId);

        const md = await made(ctx, game.gameId, { kind: 'GAME_SPEC_MARKDOWN' });
        expect(md.text).toBe(gameSpecMarkdown(spec));
        expect(md).toMatchObject({ fileName: `the-drowned-bell-game-spec-${sha.slice(0, 12)}.md`, contentType: expect.stringMatching(/^text\/markdown/) });
        expect((await counts(game.gameId)).versions).toBe(1);

        // The game moves on; the old version is built again exactly, and a new export says something else.
        await updateElementFields(ctx, game.gameId, game.itemId, { baseVersion: await versionOf(game.itemId), fields: [{ key: 'weight_kg', value: 0.5 }] });
        const again = await rebuildExport(ctx, game.gameId, json.id, { enqueue: async () => undefined });
        expect(await build(ctx, again.id)).toMatchObject({ status: 'READY' });
        expect((await served(ctx, game.gameId, again.id)).text).toBe(json.text);
        const newer = await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON' });
        expect(newer.text).not.toBe(json.text);
        expect((await counts(game.gameId)).versions).toBe(2);
    });

    it('name the version their words came from, though the author saves while the game is read', async () => {
        const { ctx, game } = await author();
        const version = await versionOf(game.itemId);
        const { id } = await ask(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN });
        // The author's save commits between the read of the fields and the read of the version numbers.
        const latestNumbers = BibleVersionRepository.latestNumbers.bind(BibleVersionRepository);
        const saves: string[] = [];
        const spy = jest.spyOn(BibleVersionRepository, 'latestNumbers').mockImplementation(async (...args) => {
            if (saves.length === 0) {
                saves.push(game.itemId);
                await updateElementFields(ctx, game.gameId, game.itemId, { baseVersion: version, fields: [{ key: 'weight_kg', value: 7.25 }] });
            }
            return latestNumbers(...args);
        });
        try {
            expect(await build(ctx, id)).toMatchObject({ status: 'READY' });
        } finally {
            spy.mockRestore();
        }
        expect([saves, await versionOf(game.itemId)]).toEqual([[game.itemId], version + 1]);
        const row = (JSON.parse((await served(ctx, game.gameId, id)).text) as GameSpec).rows.find((r) => r.id === game.itemId)!;
        expect(row.fields.weight_kg).not.toEqual({ n: 7.25, unit: 'kilogram' });
        expect(row.source.version).toBe(version);
    });

    it('carry the language and the design notes they were asked for', async () => {
        const { ctx, game } = await author();
        const plain = JSON.parse((await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN })).text) as GameSpec;
        const full = JSON.parse((await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', language: 'bg', detail: 'WITH_DESIGN_TEXT' })).text) as GameSpec;
        expect([plain.language, full.language]).toEqual(['en', 'bg']);
        expect(JSON.stringify(plain)).not.toContain('Turns the lock of the gallery door.');
        expect(JSON.stringify(full)).toContain('Turns the lock of the gallery door.');
        expect(await refusal(ask(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', language: 'not a language', ...SEEN }))).toMatchObject({ status: 400 });
    });
});

describe('refused at the request, with nothing written', () => {
    it('for a book, by name; and a rebuild of a row a book should never have held', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'A novel' });
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Mara' });
        for (const kind of ['GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN']) expect(await refusal(ask(ctx, book.id, { kind, ...SEEN }))).toMatchObject({ status: 409, details: { reason: 'EXPORT_KIND_NOT_FOR_BOOK' } });
        expect(await counts(book.id)).toEqual({ exports: 0, versions: 0 });
        expect((await getExportsPage(ctx, book.id)).game).toBeNull();
    });

    it('for a game with no entry of its own, whatever its story holds', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        await createElement(ctx, game.id, { kind: 'CHARACTER', name: 'Mara' });
        expect(await refusal(ask(ctx, game.id, { kind: 'GAME_SPEC_JSON', ...SEEN }))).toMatchObject({ status: 409, details: { reason: 'EMPTY_GAME' } });
        expect(await counts(game.id)).toEqual({ exports: 0, versions: 0 });
    });

    it('until somebody has said they read what the file holds: once for the game, for everyone and both forms', async () => {
        const { ctx, game } = await author();
        expect(await refusal(ask(ctx, game.gameId, { kind: 'GAME_SPEC_JSON' }))).toMatchObject({ status: 409, details: { reason: 'SPEC_NOTICE_NOT_SEEN' } });
        expect(await counts(game.gameId)).toEqual({ exports: 0, versions: 0 });
        expect((await getExportsPage(ctx, game.gameId)).game).toEqual({ specNoticeSeen: false, milestones: [] });

        await ask(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN });
        expect((await getExportsPage(ctx, game.gameId)).game).toEqual({ specNoticeSeen: true, milestones: [] });
        const editor = await createBareUser();
        await addMember(ctx.workspaceId, editor.id, 'EDITOR');
        await ask(workspaceCtx({ userId: editor.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug! }, 'EDITOR'), game.gameId, { kind: 'GAME_SPEC_MARKDOWN' });

        // Another game is asked of its own.
        const other = await seedGame(ctx, 'The second game');
        expect(await refusal(ask(ctx, other.gameId, { kind: 'GAME_SPEC_JSON' }))).toMatchObject({ details: { reason: 'SPEC_NOTICE_NOT_SEEN' } });
    });

    it('for a condition that needs a deleted entry, on a link and on an entry, each named', async () => {
        const { ctx, game } = await author();
        const gone = await createElement(ctx, game.gameId, { kind: 'ITEM', name: 'The lost lamp' });
        const holder = await createElement(ctx, game.gameId, { kind: 'QUEST', name: 'The Salt Debt', fields: [{ key: 'needs', value: { all: [{ is: 'HAS', id: gone.id, atLeast: 1 }] } }] });
        await deleteElement(ctx, game.gameId, gone.id);
        await deleteElement(ctx, game.gameId, game.itemId);

        const refused = await refusal(ask(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN }));
        expect(refused).toMatchObject({ status: 409, details: { reason: 'SPEC_NOT_READY', total: 2, truncated: false } });
        expect(refused.details.problems).toEqual(
            expect.arrayContaining([
                { code: 'BROKEN_CONDITION', entryId: game.levelId, entry: 'The Drowned Vault', linkId: game.doorId, to: 'The Bell Gallery', field: 'needs', label: expect.any(String) },
                { code: 'BROKEN_CONDITION', entryId: holder.id, entry: 'The Salt Debt', linkId: null, to: null, field: 'needs', label: expect.any(String) },
            ]),
        );
        expect(await counts(game.gameId)).toEqual({ exports: 0, versions: 0 });
    });

    it('for a reader and a stranger', async () => {
        const { ctx, game } = await author();
        const reader = await createBareUser();
        await addMember(ctx.workspaceId, reader.id, 'READER');
        expect(await refusal(ask(workspaceCtx({ userId: reader.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug! }, 'READER'), game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN }))).toMatchObject({ status: 403 });
        expect(await refusal(ask(workspaceCtx(await createAccount()), game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN }))).toMatchObject({ status: 404 });
        expect(await counts(game.gameId)).toEqual({ exports: 0, versions: 0 });
    });
});

it('is every plan\'s but the free one\'s, which is told which plan has it before anything about the game', async () => {
    const { ctx, game } = await author();
    const keys = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;
    for (const k of keys) process.env[k] = TEST_BILLING_ENV[k];
    try {
        for (const kind of ['GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN']) {
            expect(await refusal(ask(ctx, game.gameId, { kind }))).toMatchObject({ status: 403, details: { reason: 'PLAN_FEATURE_REQUIRED', feature: 'EXPORTS_ALL', unlockedBy: 'AUTHOR' } });
        }
    } finally {
        for (const k of keys) delete process.env[k];
    }
    expect(await counts(game.gameId)).toEqual({ exports: 0, versions: 0 });
});

describe('asked again by the exporter', () => {
    const failedWith = async (ctx: WorkspaceRequestContext, gameId: string, exportId: string, reason: string) => {
        expect(await build(ctx, exportId)).toMatchObject({ status: 'FAILED', failureReason: reason });
        expect(await getExport(ctx, gameId, exportId)).toMatchObject({ status: 'FAILED', failureReason: reason, sizeBytes: null, downloadable: false, rebuildable: false });
        expect((await prisma.export.findUniqueOrThrow({ where: { id: exportId } })).objectKey).toBeNull();
        expect((await counts(gameId)).versions).toBe(0);
    };

    it('a condition broken after the request ends SPEC_NOT_READY, with no file', async () => {
        const { ctx, game } = await author();
        const { id } = await ask(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN });
        await deleteElement(ctx, game.gameId, game.itemId);
        await failedWith(ctx, game.gameId, id, 'SPEC_NOT_READY');
    });

    it('a game emptied after the request ends EMPTY_GAME, with no file', async () => {
        const { ctx, game } = await author();
        const { id } = await ask(ctx, game.gameId, { kind: 'GAME_SPEC_MARKDOWN', ...SEEN });
        for (const element of [game.levelId, game.beyondId, game.itemId, game.abilityId]) await deleteElement(ctx, game.gameId, element);
        await failedWith(ctx, game.gameId, id, 'EMPTY_GAME');
    });

    it('a spec our own check refuses ends SPEC_INVALID, with no file', async () => {
        const { ctx, game } = await author();
        const first = await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', ...SEEN });
        // A recorded version no reader of ours writes: one entry in it twice, so the file would hold two rows of one id.
        await runInWorkspaceContext(ctx, async (db) => {
            const row = await db.exportSnapshot.findFirstOrThrow({ where: { bookId: game.gameId } });
            const payload = parseGamePayload(row.payload);
            await db.exportSnapshot.update({ where: { id: row.id }, data: { payload: serialiseGamePayload({ ...payload, entries: [...payload.entries, payload.entries.find((e) => e.kind === 'LEVEL')!] }) } });
        });
        const again = await rebuildExport(ctx, game.gameId, first.id, { enqueue: async () => undefined });
        expect(await build(ctx, again.id)).toMatchObject({ status: 'FAILED', failureReason: 'SPEC_INVALID' });
        expect((await prisma.export.findUniqueOrThrow({ where: { id: again.id } })).objectKey).toBeNull();
    });
});

it('holds no word of a summary, a scene, a comment, an answer, a link\'s note or a person', async () => {
    const mark = `zq${randomBytes(5).toString('hex')}`;
    const ctx = workspaceCtx(await createAccount({ name: `Ada ${mark}` }));
    const { gameId, maraId, levelId, itemId } = await seedGame(ctx, 'Marked');
    const pole = await createElement(ctx, gameId, { kind: 'ITEM', name: 'The ferry pole', summary: `It waits ${mark}.` });
    await createElement(ctx, gameId, { kind: 'CHARACTER', name: 'Ilse', summary: `She waits ${mark}.` });
    await addRelation(ctx, gameId, { fromElementId: pole.id, toElementId: levelId, type: 'related_to', note: `They met ${mark}.` });
    const chapter = await createChapter(ctx, gameId, { title: `One ${mark}` });
    const scene = await createScene(ctx, gameId, { chapterId: chapter.id, title: `Scene ${mark}` });
    await saveSceneText(ctx, gameId, scene.id, { html: `<p>The lamp was dark ${mark}.</p>`, baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
    await createThread(ctx, gameId, { subject: { type: 'ELEMENT', id: itemId }, body: `Too heavy? ${mark}` });
    const view = await startInterview(ctx, gameId, { scope: 'ELEMENT', elementId: maraId, depth: 2, detail: 3 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
    let answered = 0;
    for (const q of view.round!.questions) {
        const body = q.options && q.options.length > 0 ? { choiceIndex: 0, text: `A note ${mark}.` } : { text: `Because of ${mark}.` };
        await answerQuestion(ctx, gameId, view.session.id, q.id, body).then(() => answered++, () => undefined);
    }
    expect(answered).toBeGreaterThan(0);

    for (const detail of ['DATA_ONLY', 'WITH_DESIGN_TEXT']) {
        for (const kind of ['GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN']) {
            const { text } = await made(ctx, gameId, { kind, detail, ...SEEN });
            expect(text).toContain('The ferry pole');
            expect(text).not.toContain(mark);
        }
    }
});

it('reads the whole game in id order with each version, story entries beside the game\'s, and the same twice', async () => {
    const { ctx, game } = await author();
    const read = () => runInWorkspaceContext(ctx, (db) => readGameSnapshot(db, ctx, { id: game.gameId, title: 'The Drowned Bell' }));
    const snapshot = await read();
    expect(await read()).toEqual(snapshot);
    const ids = snapshot.entries.map((e) => e.id);
    expect(ids).toEqual([...ids].sort());
    expect(ids).toEqual(expect.arrayContaining([game.maraId, game.settingId, game.levelId]));
    expect(snapshot.entries.every((e) => e.version >= 1)).toBe(true);
    expect(snapshot.links.find((l) => l.id === game.doorId)).toMatchObject({ fromId: game.levelId, toId: game.beyondId, version: 2 });
    expect(snapshot.unknown).toBe(0);
    expect(specSha256(serialiseGameSpec(buildGameSpec(snapshot, { language: 'en', detail: 'DATA_ONLY' })))).toMatch(/^[0-9a-f]{64}$/);
});
