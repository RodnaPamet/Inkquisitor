/**
 * A GAME'S SCRIPT AS INK SOURCE, AGAINST A REAL DATABASE (12.9, D75), through the request and the exporter's job:
 *
 *   - the file is the author's own words: the live scenes linked to a beat an encounter plays, in script order, the
 *     encounter's choices, and named blanks for what nobody wrote; it is compiled and played by the real compiler, in its
 *     thread, before it is kept; the export says how many blanks it holds; a rebuild gives the same bytes after the game
 *     and the scenes moved on;
 *   - refused at the request with nothing written: a book, and a game with no encounter; the exporter asks again;
 *   - a check that fails, or that could not run, fails the export by name and keeps no file: it is never a pass;
 *   - it is built from a version that lists the scenes it holds, so the purge of one makes it not rebuildable, and leaves
 *     the game's specs alone (D36);
 *   - no word of a summary, a design field, a scene's title or note, or a scene no encounter plays is in it.
 */
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement, deleteElement, getElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { addRelation } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';
import { executeExportBuild, type ExportBuildDeps } from '@/app-layer/usecases/export-build';
import { getExport, getExportsPage, issueExportDownload, rebuildExport, requestExport, serveExportDownload } from '@/app-layer/usecases/exports';
import { createChapter, createScene, deleteScene, moveScene } from '@/app-layer/usecases/manuscript';
import { saveSceneNote, saveSceneText, updateSceneMeta } from '@/app-layer/usecases/manuscript-scenes';
import { purgeDeletedScenes } from '@/app-layer/usecases/scene-purge';
import { readZip } from '@/lib/archive/zip';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { checkInkInWorker, inkWorkerScript } from '@/lib/game/ink/check';
import type { InkCheckAnswer } from '@/lib/game/ink/check-thread';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import { withTempStorageRoot } from '../helpers/exports';
import { backdateSceneDeletion } from '../helpers/scene-purge';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(240_000);

const restoreRoot = withTempStorageRoot('ink-game-ink-');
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
/** The real compiler, in its real thread, started from source as `npm run exporter` starts it. */
const THREAD = inkWorkerScript(path.resolve('scripts/exporter.ts'));
const DEPS: ExportBuildDeps = { storage, scan: async () => ({ status: 'CLEAN' as const, engine: 'test', durationMs: 0 }), inkCheck: (source, signal) => checkInkInWorker(THREAD, source, { signal }) };
const INK = { kind: 'INK_SOURCE' };

async function refusal(work: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await work;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

const ask = (ctx: WorkspaceRequestContext, bookId: string, request: Record<string, unknown> = INK) => requestExport(ctx, bookId, request, { enqueue: async () => undefined });
const build = (ctx: WorkspaceRequestContext, exportId: string, deps: Partial<ExportBuildDeps> = {}) => executeExportBuild({ workspaceId: ctx.workspaceId, exportId }, { ...DEPS, ...deps });

async function served(ctx: WorkspaceRequestContext, bookId: string, exportId: string): Promise<{ fileName: string; contentType: string; bytes: Buffer; files: Map<string, string> }> {
    const url = new URL((await issueExportDownload(ctx, bookId, exportId, 'https://app.example')).url);
    const file = await serveExportDownload(ctx, bookId, exportId, { expires: url.searchParams.get('expires'), sig: url.searchParams.get('sig') }, { storage });
    const entries = readZip(file.bytes, { maxEntries: 200, maxEntryBytes: 4 * 1024 * 1024, maxTotalBytes: 16 * 1024 * 1024, maxRatio: 1000 });
    return { fileName: file.fileName, contentType: file.contentType, bytes: Buffer.from(file.bytes), files: new Map([...entries].map(([name, bytes]) => [name, Buffer.from(bytes).toString('utf8')])) };
}

async function made(ctx: WorkspaceRequestContext, bookId: string) {
    const { id } = await ask(ctx, bookId);
    expect(await build(ctx, id)).toMatchObject({ status: 'READY' });
    return { id, ...(await served(ctx, bookId, id)) };
}

const counts = async (bookId: string) => ({ exports: await prisma.export.count({ where: { bookId } }), versions: await prisma.exportSnapshot.count({ where: { bookId } }) });
const rowOf = (id: string) => prisma.export.findUniqueOrThrow({ where: { id } });

interface Scripted {
    ctx: WorkspaceRequestContext;
    gameId: string;
    questSlug: string;
    doorId: string;
    looseId: string;
    maraId: string;
    beatId: string;
    chapterId: string;
    /** In script order. */
    scenes: string[];
}

async function scene(ctx: WorkspaceRequestContext, gameId: string, chapterId: string, title: string, html: string, beats: string[]): Promise<string> {
    const { id } = await createScene(ctx, gameId, { chapterId, title });
    await saveSceneText(ctx, gameId, id, { html, baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
    if (beats.length > 0) await updateSceneMeta(ctx, gameId, id, { baseRevision: 1, beatElementIds: beats });
    return id;
}

/** A game with a quest, an encounter that serves it and plays a beat two scenes are linked to, and an encounter on its own. */
async function scripted(mark = ''): Promise<Scripted> {
    const ctx = workspaceCtx(await createAccount());
    const gameId = (await createBook(ctx, { title: 'The Drowned Bell', medium: 'GAME' })).id;
    const quest = await createElement(ctx, gameId, { kind: 'QUEST', name: 'The Debt', summary: `What is owed ${mark}.` });
    const mara = await createElement(ctx, gameId, { kind: 'CHARACTER', name: 'Mara', summary: `A diver ${mark}.` });
    const beat = await createElement(ctx, gameId, { kind: 'PLOT_BEAT', name: 'The door stays shut' });
    const door = await createElement(ctx, gameId, {
        kind: 'ENCOUNTER',
        name: 'At the door',
        summary: `Nobody answers ${mark}.`,
        fields: [
            { key: 'setup', value: `<p>The player has the key and no light ${mark}.</p>` },
            { key: 'choices', value: ['Knock twice', 'Walk away -> END'] },
        ],
    });
    const loose = await createElement(ctx, gameId, { kind: 'ENCOUNTER', name: 'A gull on the quay' });
    await addRelation(ctx, gameId, { fromElementId: door.id, toElementId: quest.id, type: 'serves', note: `Why ${mark}.` });
    await addRelation(ctx, gameId, { fromElementId: door.id, toElementId: beat.id, type: 'plays' });
    const chapterId = (await createChapter(ctx, gameId, { title: `One ${mark}` })).id;
    const first = await scene(ctx, gameId, chapterId, `The door ${mark}`, '<p>Mara: Open -> the {door}.</p><p>Nobody came.</p>', [beat.id]);
    const second = await scene(ctx, gameId, chapterId, `After ${mark}`, '<p>See http://example.com/a for the tide table.</p>', [beat.id]);
    await saveSceneNote(ctx, gameId, second, { note: `Cut this? ${mark}`, baseNoteVersion: 0 });
    // Played by no encounter: not in the script.
    await scene(ctx, gameId, chapterId, 'Elsewhere', `<p>Words no encounter plays ${mark || 'at all'}.</p>`, []);
    return { ctx, gameId, questSlug: quest.slug, doorId: door.id, looseId: loose.id, maraId: mara.id, beatId: beat.id, chapterId, scenes: [first, second] };
}

describe('the ink source of a game', () => {
    it('is the author’s words in script order, checked by the real compiler, and says how many blanks it holds', async () => {
        const game = await scripted();
        const ink = await made(game.ctx, game.gameId);
        expect(ink).toMatchObject({ fileName: 'the-drowned-bell-ink.zip', contentType: 'application/zip' });
        expect([...ink.files.keys()]).toEqual(['encounters.ink', 'main.ink', `quests/${game.questSlug}.ink`]);
        expect(ink.files.get('main.ink')).toBe(`// Ink source from Inkquisitor. The words are the author's own; blanks left to be written: 3.\nINCLUDE encounters.ink\nINCLUDE quests/${game.questSlug}.ink\n`);
        expect(ink.files.get(`quests/${game.questSlug}.ink`)).toBe(
            [
                '// The Debt',
                '',
                '// At the door',
                `=== k_${game.doorId} ===`,
                `# ink_id:${game.doorId}`,
                `Mara: Open \\-> the \\{door\\}. # speaker:${game.maraId}`,
                'Nobody came.',
                'See http:/\\/example.com/a for the tide table.',
                '* [Knock twice]',
                '    [to be written: after choice 1]',
                '    -> DONE',
                '* [Walk away \\-> END]',
                '    [to be written: after choice 2]',
                '    -> DONE',
                '-> DONE',
                '',
            ].join('\n'),
        );
        expect(ink.files.get('encounters.ink')).toBe(['// A gull on the quay', `=== k_${game.looseId} ===`, `# ink_id:${game.looseId}`, '[to be written: what happens]', '-> DONE', ''].join('\n'));

        // The export says how many blanks it holds: on its row, and to the page.
        expect((await rowOf(ink.id)).inkBlanks).toBe(3);
        expect(await getExport(game.ctx, game.gameId, ink.id)).toMatchObject({ kind: 'INK_SOURCE', status: 'READY', inkBlanks: 3, rebuildable: true });
        const page = await getExportsPage(game.ctx, game.gameId);
        expect(page.exports.map((e) => [e.kind, e.inkBlanks])).toEqual([['INK_SOURCE', 3]]);
    });

    it('follows the script’s order, leaves a deleted scene out, and is rebuilt byte for byte after the game moved on', async () => {
        const game = await scripted();
        const first = await made(game.ctx, game.gameId);

        // The game moves on: the scenes change places, one is deleted, the encounter is renamed and gains a choice.
        await moveScene(game.ctx, game.gameId, game.scenes[1], { chapterId: game.chapterId, before: game.scenes[0] });
        const cut = await scene(game.ctx, game.gameId, game.chapterId, 'Cut', '<p>A line that was cut.</p>', [game.beatId]);
        await deleteScene(game.ctx, game.gameId, cut);
        await updateElement(game.ctx, game.gameId, game.doorId, { baseVersion: (await getElement(game.ctx, game.gameId, game.doorId)).versionNumber, name: 'At the gallery door' });

        const rebuilt = await rebuildExport(game.ctx, game.gameId, first.id, { enqueue: async () => undefined });
        expect(await build(game.ctx, rebuilt.id)).toMatchObject({ status: 'READY' });
        expect((await served(game.ctx, game.gameId, rebuilt.id)).bytes.equals(first.bytes)).toBe(true);
        expect((await rowOf(rebuilt.id)).snapshotId).toBe((await rowOf(first.id)).snapshotId);

        const fresh = await made(game.ctx, game.gameId);
        const quest = fresh.files.get(`quests/${game.questSlug}.ink`)!;
        expect(quest.split('\n').slice(2, 8)).toEqual(['// At the gallery door', `=== k_${game.doorId} ===`, `# ink_id:${game.doorId}`, 'See http:/\\/example.com/a for the tide table.', `Mara: Open \\-> the \\{door\\}. # speaker:${game.maraId}`, 'Nobody came.']);
        expect(quest).not.toContain('cut');
        expect((await rowOf(fresh.id)).snapshotId).not.toBe((await rowOf(first.id)).snapshotId);
    });

    it('holds no word of a summary, a design field, a link’s note, a scene’s title or note, or a scene no encounter plays', async () => {
        const mark = `zq${randomBytes(5).toString('hex')}`;
        const game = await scripted(mark);
        const ink = await made(game.ctx, game.gameId);
        const all = [...ink.files.values()].join('\n');
        expect(all).toContain('Nobody came.');
        expect(all).not.toContain(mark);
        expect(all).not.toContain('no encounter plays');
    });
});

describe('the owner’s answers of 2026-12-30', () => {
    it('a quest whose file Windows keeps the name of: the file is kept, and the page names the quest until its address moves', async () => {
        const game = await scripted();
        const con = await createElement(game.ctx, game.gameId, { kind: 'QUEST', name: 'The Con', slug: 'con' });
        await addRelation(game.ctx, game.gameId, { fromElementId: game.looseId, toElementId: con.id, type: 'serves' });
        const ink = await made(game.ctx, game.gameId);
        // The file keeps its name: the zip holds quests/con.ink.
        expect([...ink.files.keys()]).toEqual(['main.ink', 'quests/con.ink', `quests/${game.questSlug}.ink`]);
        expect(await rowOf(ink.id)).toMatchObject({ status: 'READY', warnings: ['WINDOWS_RESERVED_NAME'], windowsReservedQuestIds: [con.id], windowsReservedNames: ['con'], uncoveredGlyphs: null });
        expect((await getExport(game.ctx, game.gameId, ink.id)).windowsReservedQuests).toEqual([{ id: con.id, name: 'The Con', file: 'quests/con.ink', addressChanged: false }]);

        // Another address: the stored export still holds the file, and names it; a new export holds none.
        await updateElement(game.ctx, game.gameId, con.id, { baseVersion: (await getElement(game.ctx, game.gameId, con.id)).versionNumber, slug: 'the-con' });
        const page = await getExportsPage(game.ctx, game.gameId);
        expect(page.exports.find((e) => e.id === ink.id)!.windowsReservedQuests).toEqual([{ id: con.id, name: 'The Con', file: 'quests/con.ink', addressChanged: true }]);
        const after = await made(game.ctx, game.gameId);
        expect([...after.files.keys()]).toContain('quests/the-con.ink');
        expect(await rowOf(after.id)).toMatchObject({ warnings: [], windowsReservedQuestIds: [], windowsReservedNames: [] });
        expect((await getExport(game.ctx, game.gameId, after.id)).windowsReservedQuests).toEqual([]);

        // Deleted since: said without a name, the file still the one this export holds.
        await deleteElement(game.ctx, game.gameId, con.id);
        expect((await getExport(game.ctx, game.gameId, ink.id)).windowsReservedQuests).toEqual([{ id: con.id, name: null, file: 'quests/con.ink', addressChanged: false }]);
    });

    it('the database holds the warnings to the list, and the quests to an ink source that names them', async () => {
        const game = await scripted();
        const ink = await made(game.ctx, game.gameId);
        const refused = async (data: Record<string, unknown>) => {
            await expect(prisma.export.update({ where: { id: ink.id }, data })).rejects.toThrow(/Export_warnings_known|Export_windows_reserved_named|Export_windows_reserved_bounded|Export_windows_reserved_names/);
        };
        await refused({ warnings: ['NOT_A_WARNING'] });
        // The warning without its quests, and quests without the warning.
        await refused({ warnings: ['WINDOWS_RESERVED_NAME'] });
        await refused({ windowsReservedQuestIds: [game.questSlug], windowsReservedNames: ['con'] });
        await refused({ warnings: ['WINDOWS_RESERVED_NAME'], windowsReservedQuestIds: Array.from({ length: 23 }, (_, i) => `ckq${String(i).padStart(22, '0')}`), windowsReservedNames: Array.from({ length: 23 }, () => 'con') });
        // One name an id, and only a name Windows keeps (in lower case, as a slug is).
        await refused({ warnings: ['WINDOWS_RESERVED_NAME'], windowsReservedQuestIds: [game.doorId] });
        await refused({ warnings: ['WINDOWS_RESERVED_NAME'], windowsReservedQuestIds: [game.doorId], windowsReservedNames: ['con', 'nul'] });
        await refused({ warnings: ['WINDOWS_RESERVED_NAME'], windowsReservedQuestIds: [game.doorId], windowsReservedNames: [game.questSlug] });
        await refused({ warnings: ['WINDOWS_RESERVED_NAME'], windowsReservedQuestIds: [game.doorId], windowsReservedNames: ['CON'] });
        // Named by the warning, an ink source holds them; another kind of export never does.
        await prisma.export.update({ where: { id: ink.id }, data: { warnings: ['WINDOWS_RESERVED_NAME'], windowsReservedQuestIds: [game.doorId], windowsReservedNames: ['con'] } });
        await expect(prisma.export.update({ where: { id: ink.id }, data: { kind: 'GAME_SPEC_JSON', inkBlanks: null } })).rejects.toThrow(/Export_windows_reserved_named/);
    });

    it('an @-mention of a character, then a colon, is that character’s line, by id: a rename and a name two share do not move it', async () => {
        const game = await scripted();
        const twin = await createElement(game.ctx, game.gameId, { kind: 'CHARACTER', name: 'Mara' });
        const mention = (id: string, text: string) => `<span data-mention="${id}">${text}</span>`;
        await scene(
            game.ctx,
            game.gameId,
            game.chapterId,
            'Mentions',
            [
                `<p>${mention(twin.id, '@Mara')}: The other Mara speaks.</p>`,
                `<p>${mention(game.doorId, '@At the door')}: a door is no speaker.</p>`,
                `<p>${mention(game.maraId, '@Mara')} waves, and says nothing.</p>`,
                `<p>Then ${mention(game.maraId, '@Mara')}: in the middle is narration.</p>`,
                '<p>Mara: two share the name, so nobody.</p>',
            ].join(''),
            [game.beatId],
        );
        const linesOf = async () => (await made(game.ctx, game.gameId)).files.get(`quests/${game.questSlug}.ink`)!.split('\n');
        const shared = await linesOf();
        expect(shared).toContain(`@Mara: The other Mara speaks. # speaker:${twin.id}`);
        expect(shared).toContain('@At the door: a door is no speaker.');
        expect(shared).toContain('@Mara waves, and says nothing.');
        expect(shared).toContain('Then @Mara: in the middle is narration.');
        // Two characters are called Mara: the name alone tags nobody.
        expect(shared).toContain('Mara: two share the name, so nobody.');
        expect(shared).toContain('Mara: Open \\-> the \\{door\\}.');

        // The mentioned one is renamed: its line keeps its words and its speaker, and the name Mara is one character's again.
        await updateElement(game.ctx, game.gameId, twin.id, { baseVersion: (await getElement(game.ctx, game.gameId, twin.id)).versionNumber, name: 'Wren' });
        const renamed = await linesOf();
        expect(renamed).toContain(`@Mara: The other Mara speaks. # speaker:${twin.id}`);
        expect(renamed).toContain(`Mara: two share the name, so nobody. # speaker:${game.maraId}`);
    });
});

describe('the Windows warning names the file the export holds', () => {
    it('a quest moved from one reserved address to another: the page names the file the export holds, never the new one', async () => {
        const game = await scripted();
        const con = await createElement(game.ctx, game.gameId, { kind: 'QUEST', name: 'The Con', slug: 'con' });
        await addRelation(game.ctx, game.gameId, { fromElementId: game.looseId, toElementId: con.id, type: 'serves' });
        const ink = await made(game.ctx, game.gameId);
        expect([...ink.files.keys()]).toContain('quests/con.ink');
        // The author moves the quest to another address Windows also keeps: the stored export still holds quests/con.ink.
        await updateElement(game.ctx, game.gameId, con.id, { baseVersion: (await getElement(game.ctx, game.gameId, con.id)).versionNumber, slug: 'nul' });
        expect((await getExport(game.ctx, game.gameId, ink.id)).windowsReservedQuests).toEqual([{ id: con.id, name: 'The Con', file: 'quests/con.ink', addressChanged: true }]);
        // A new export holds quests/nul.ink, and says that file.
        const after = await made(game.ctx, game.gameId);
        expect([...after.files.keys()]).toContain('quests/nul.ink');
        expect((await getExport(game.ctx, game.gameId, after.id)).windowsReservedQuests).toEqual([{ id: con.id, name: 'The Con', file: 'quests/nul.ink', addressChanged: false }]);
        // And a rebuild of the first, from its recorded version, holds quests/con.ink again, and says so.
        const again = await rebuildExport(game.ctx, game.gameId, ink.id, { enqueue: async () => undefined });
        expect(await build(game.ctx, again.id)).toMatchObject({ status: 'READY' });
        const rebuilt = { id: again.id, ...(await served(game.ctx, game.gameId, again.id)) };
        expect([...rebuilt.files.keys()]).toContain('quests/con.ink');
        expect((await getExport(game.ctx, game.gameId, rebuilt.id)).windowsReservedQuests).toEqual([{ id: con.id, name: 'The Con', file: 'quests/con.ink', addressChanged: true }]);
    });
});

describe('refused', () => {
    it('at the request, with nothing written: a book, and a game with no encounter', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'A novel' });
        expect(await refusal(ask(ctx, book.id))).toMatchObject({ status: 409, details: { reason: 'EXPORT_KIND_NOT_FOR_BOOK' } });
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        await createElement(ctx, game.id, { kind: 'QUEST', name: 'A quest' });
        expect(await refusal(ask(ctx, game.id))).toMatchObject({ status: 409, details: { reason: 'NO_ENCOUNTERS' } });
        expect(await refusal(ask(ctx, game.id, { kind: 'INK_SOURCE', detail: 'DATA_ONLY' }))).toMatchObject({ status: 400 });
        expect([await counts(book.id), await counts(game.id)]).toEqual([{ exports: 0, versions: 0 }, { exports: 0, versions: 0 }]);
    });

    it('by the exporter, when the last encounter went between the request and the build', async () => {
        const game = await scripted();
        const { id } = await ask(game.ctx, game.gameId);
        await deleteElement(game.ctx, game.gameId, game.doorId);
        await deleteElement(game.ctx, game.gameId, game.looseId);
        expect(await build(game.ctx, id)).toMatchObject({ status: 'FAILED', failureReason: 'NO_ENCOUNTERS' });
        expect(await rowOf(id)).toMatchObject({ objectKey: null, snapshotId: null, inkBlanks: null });
        expect(await getExport(game.ctx, game.gameId, id)).toMatchObject({ status: 'FAILED', failureReason: 'NO_ENCOUNTERS', inkBlanks: null });
    });
});

describe('a check that fails is never a pass', () => {
    it.each(['INK_COMPILE_FAILED', 'INK_TEXT_CHANGED', 'INK_CHECK_STOPPED'] as const)('%s fails the export by name and keeps no file', async (reason) => {
        const game = await scripted();
        const { id } = await ask(game.ctx, game.gameId);
        const answer: InkCheckAnswer = { ok: false, reason, knot: reason === 'INK_TEXT_CHANGED' ? game.doorId : null, errors: reason === 'INK_COMPILE_FAILED' ? 1 : 0, refused: 0 };
        expect(await build(game.ctx, id, { inkCheck: async () => answer })).toMatchObject({ status: 'FAILED', failureReason: reason });
        expect(await rowOf(id)).toMatchObject({ status: 'FAILED', objectKey: null, inkBlanks: null });
        await expect(issueExportDownload(game.ctx, game.gameId, id, 'https://app.example')).rejects.toBeInstanceOf(AppError);
    });

    it('with no thread to compile in, nothing was proved: the export fails, it is not kept unchecked', async () => {
        const game = await scripted();
        const { id } = await ask(game.ctx, game.gameId);
        // The default check starts the thread that stands beside the running program; beside the test runner there is none.
        expect(await executeExportBuild({ workspaceId: game.ctx.workspaceId, exportId: id }, { storage: DEPS.storage, scan: DEPS.scan })).toMatchObject({ status: 'FAILED', failureReason: 'INK_CHECK_STOPPED' });
        expect((await rowOf(id)).objectKey).toBeNull();
    });

    it('a check cut short because the exporter is stopping is INTERRUPTED: it says nothing of the script', async () => {
        const game = await scripted();
        const { id } = await ask(game.ctx, game.gameId);
        const stopping = new AbortController();
        // The exporter is told to stop while the thread plays: the thread is ended, and all its answer says is that it stopped.
        const cut: ExportBuildDeps['inkCheck'] = (source, signal) => {
            stopping.abort();
            return DEPS.inkCheck!(source, signal);
        };
        expect(await build(game.ctx, id, { inkCheck: cut, signal: stopping.signal })).toMatchObject({ status: 'FAILED', failureReason: 'INTERRUPTED' });
        expect(await rowOf(id)).toMatchObject({ status: 'FAILED', objectKey: null, inkBlanks: null });
    });

    it('a choice that cannot be one line of ink is refused by name, never changed', async () => {
        const game = await scripted();
        // No path of the product stores such a choice (a list's items are single lines); a row from elsewhere might hold one.
        await runInWorkspaceContext(game.ctx, (db) => db.bibleField.updateMany({ where: { elementId: game.doorId, key: 'choices' }, data: { value: JSON.stringify(['Knock twice', 'Walk\naway']) } }));
        const { id } = await ask(game.ctx, game.gameId);
        let asked = 0;
        expect(await build(game.ctx, id, { inkCheck: async (source, signal) => (asked++, DEPS.inkCheck!(source, signal)) })).toMatchObject({ status: 'FAILED', failureReason: 'INK_LINE_UNSAFE' });
        expect([asked, (await rowOf(id)).objectKey]).toEqual([0, null]);
    });
});

describe('the purge of a scene (D36)', () => {
    it('makes the ink exports that held it not rebuildable, and leaves the specs alone', async () => {
        const game = await scripted();
        const ink = await made(game.ctx, game.gameId);
        const spec = await ask(game.ctx, game.gameId, { kind: 'GAME_SPEC_JSON', noticeSeen: true });
        expect(await build(game.ctx, spec.id)).toMatchObject({ status: 'READY' });
        const inkVersion = (await rowOf(ink.id)).snapshotId!;
        const specVersion = (await rowOf(spec.id)).snapshotId!;
        expect(await prisma.exportSnapshot.findUniqueOrThrow({ where: { id: inkVersion } })).toMatchObject({ kind: 'GAME_SCRIPT', sceneIds: expect.arrayContaining(game.scenes), structureIds: [] });
        expect((await prisma.exportSnapshot.findUniqueOrThrow({ where: { id: inkVersion } })).sceneIds).toHaveLength(2);

        await deleteScene(game.ctx, game.gameId, game.scenes[0]);
        // Deleted, and not yet purged: the recorded version stands, and a rebuild still gives the file.
        expect(await getExport(game.ctx, game.gameId, ink.id)).toMatchObject({ rebuildable: true });
        await backdateSceneDeletion(game.scenes[0]);
        expect((await purgeDeletedScenes()).failed).toBe(0);

        expect(await prisma.exportSnapshot.count({ where: { id: inkVersion } })).toBe(0);
        expect(await prisma.exportSnapshot.count({ where: { id: specVersion } })).toBe(1);
        expect(await getExport(game.ctx, game.gameId, ink.id)).toMatchObject({ rebuildable: false });
        expect(await refusal(rebuildExport(game.ctx, game.gameId, ink.id, { enqueue: async () => undefined }))).toMatchObject({ details: { reason: 'NOT_REBUILDABLE' } });
        expect(await getExport(game.ctx, game.gameId, spec.id)).toMatchObject({ status: 'READY', rebuildable: true });
        const again = await rebuildExport(game.ctx, game.gameId, spec.id, { enqueue: async () => undefined });
        expect(await build(game.ctx, again.id)).toMatchObject({ status: 'READY' });
    });
});
