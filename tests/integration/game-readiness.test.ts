/**
 * A GAME'S CHECKLIST, ITS MILESTONES, ITS DESIGN DOCUMENT AND THE COPY OF A NOVEL, AGAINST A REAL DATABASE (12.9, D74):
 *
 *   - a game with nothing in it has every item NOT ASSESSED; settling the last entry of a slice turns its item done on
 *     the very next read, in the same number of statements for 50 entries and for 2,000;
 *   - a milestone records the game as it stands: an empty game is refused, the OWNER alone deletes one, a design note
 *     edited afterwards changes no line of "since", and its spec is built again byte for byte once its version is a year
 *     old and the retention has run, while a version no milestone names goes; a spec asked from one stores nothing the
 *     release before this one cannot read; a game holds at most fifty; and marking one, like reading what changed since,
 *     holds one of the process's export slots, a large game the one bible build;
 *   - the design document is built in three forms from one recorded version, each holding the same entries;
 *   - a novel's bundle goes into a game that holds no entry, bringing every entry, field and relation, and is refused,
 *     writing nothing, by a game that holds one; a game's bundle into a book stays refused; the novel is as it was.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement, deleteElement, getElement, listElements, updateElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { exportBibleBundle } from '@/app-layer/usecases/bible-export';
import { importBibleBundle } from '@/app-layer/usecases/bible-import';
import { addRelation, getRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { createBook, getBook, updateBook } from '@/app-layer/usecases/books';
import { executeExportBuild, type ExportBuildDeps } from '@/app-layer/usecases/export-build';
import { runExportRetention } from '@/app-layer/usecases/export-retention';
import { getExport, getExportsPage, issueExportDownload, rebuildExport, requestExport, serveExportDownload } from '@/app-layer/usecases/exports';
import { deleteGameMilestone, getMilestoneChanges, listGameMilestones, markGameMilestone } from '@/app-layer/usecases/game-milestones';
import { getGameReadiness } from '@/app-layer/usecases/game-readiness';
import { getBookReadiness } from '@/app-layer/usecases/readiness';
import { readZip } from '@/lib/archive/zip';
import { bibleBuildSnapshot, tryTakeBibleBuild } from '@/lib/bible/build-gate';
import { prisma } from '@/lib/db';
import { GAME_SPEC_FORMAT_VERSION } from '@/lib/game/spec/schema';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { DOCUMENT_SECTION_IDS, DOCUMENT_WORDS } from '@/lib/game/document/headings';
import { GAME_ITEM_IDS, MILESTONES_PER_GAME_MAX, type GameItemResult, type GameReadinessView } from '@/lib/game/readiness/vocabulary';
import { EXPORT_RETENTION_DAYS } from '@/lib/export/options';
import { acquireStreamSlot, MAX_STREAMS_PER_WORKSPACE, STREAM_RETRY_AFTER_SECONDS, streamCapacitySnapshot } from '@/lib/http/stream-capacity';
import { LocalStorageProvider } from '@/lib/storage/local-provider';
import { withTempStorageRoot } from '../helpers/exports';
import { seedGame } from '../helpers/game-bible';
import { seedMilestone } from '../helpers/milestones';
import { pdfText } from '../helpers/pdf-text';
import { countStatements } from '../helpers/statement-count';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(240_000);

const restoreRoot = withTempStorageRoot('ink-game-readiness-');
const before = { GAME: process.env.GAME, AV_SCAN_MODE: process.env.AV_SCAN_MODE };
beforeAll(() => {
    process.env.GAME = 'on';
    process.env.AV_SCAN_MODE = 'disabled';
});
afterAll(async () => {
    for (const key of ['GAME', 'AV_SCAN_MODE'] as const) {
        if (before[key] === undefined) delete process.env[key];
        else process.env[key] = before[key];
    }
    restoreRoot();
    await prisma.$disconnect();
});

const storage = new LocalStorageProvider();
const DEPS: ExportBuildDeps = { storage, scan: async () => ({ status: 'CLEAN' as const, engine: 'test', durationMs: 0 }) };
const DAY = 86_400_000;

async function refusal(work: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await work;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

const itemOf = (view: GameReadinessView, id: string): GameItemResult => view.stages.flatMap((s) => s.items).find((i) => i.id === id)!;

async function made(ctx: WorkspaceRequestContext, bookId: string, request: Record<string, unknown>): Promise<{ id: string; fileName: string; bytes: Uint8Array; text: string }> {
    const { id } = await requestExport(ctx, bookId, request, { enqueue: async () => undefined });
    expect(await executeExportBuild({ workspaceId: ctx.workspaceId, exportId: id }, DEPS)).toMatchObject({ status: 'READY' });
    const url = new URL((await issueExportDownload(ctx, bookId, id, 'https://app.example')).url);
    const file = await serveExportDownload(ctx, bookId, id, { expires: url.searchParams.get('expires'), sig: url.searchParams.get('sig') }, { storage });
    return { id, fileName: file.fileName, bytes: file.bytes, text: Buffer.from(file.bytes).toString('utf8') };
}

describe('the checklist', () => {
    it('a game with nothing in it has every item NOT ASSESSED and none done; a book has no such list, and a game no book\'s', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await createBook(ctx, { title: 'Nothing yet', medium: 'GAME' });
        const view = await getGameReadiness(ctx, game.id);
        const items = view.stages.flatMap((s) => s.items);
        expect(items.map((i) => i.id)).toEqual([...GAME_ITEM_IDS]);
        expect(items.filter((i) => i.status !== 'NOT_ASSESSED' || i.reason === null)).toEqual([]);
        expect(view.unknownKindEntries).toBe(0);

        const book = await createBook(ctx, { title: 'A novel' });
        expect((await refusal(getGameReadiness(ctx, book.id))).status).toBe(404);
        expect((await refusal(getBookReadiness(ctx, game.id))).status).toBe(404);
    });

    /**
     * A slice one step from done: a level, settled, set in a setting, holding an encounter an enemy appears in, an item
     * found in it, each shown by an asset; the enemy is still a draft. `filler` more items lie nowhere.
     */
    async function sliceGame(ctx: WorkspaceRequestContext, title: string, filler: number): Promise<{ id: string; enemyId: string; levelId: string }> {
        const id = (await createBook(ctx, { title, medium: 'GAME' })).id;
        const make = async (kind: string, name: string, status: string, fields: Record<string, unknown> = {}) =>
            (await createElement(ctx, id, { kind, name, status, fields: Object.entries(fields).map(([key, value]) => ({ key, value })) })).id;
        const link = async (fromElementId: string, type: string, toElementId: string) => (await addRelation(ctx, id, { fromElementId, toElementId, type })).id;
        const setting = await make('SETTING', 'The quay', 'SETTLED');
        const level = await make('LEVEL', 'The Vault', 'SETTLED', { flow_role: 'start' });
        const encounter = await make('ENCOUNTER', 'The flood', 'SETTLED');
        const item = await make('ITEM', 'Bell Key', 'SETTLED');
        const enemy = await make('ENEMY', 'The Eel', 'DRAFT');
        const art = await make('ASSET', 'Vault art', 'DRAFT');
        await link(level, 'set_in', setting);
        await link(level, 'holds', encounter);
        await link(item, 'found_in', level);
        await link(enemy, 'appears_in', encounter);
        for (const shown of [level, item, enemy]) await link(shown, 'shown_by', art);
        if (filler > 0) {
            await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`
                INSERT INTO "BibleElement" ("id", "workspaceId", "bookId", "kind", "slug", "name", "createdAt", "updatedAt")
                SELECT ${id} || '-f' || i, ${ctx.workspaceId}, ${id}, 'ITEM', 'filler-' || i, 'Loose thing ' || i, now() + i * interval '1 millisecond', now() FROM generate_series(1, ${filler}::int) AS i`);
        }
        return { id, enemyId: enemy, levelId: level };
    }

    it('settling the last entry of a slice turns its item done on the next read, in the same statements at 50 entries and at 2,000', async () => {
        const ctx = workspaceCtx(await createAccount());
        const small = await sliceGame(ctx, 'Fifty', 44);
        const large = await sliceGame(ctx, 'Two thousand', 1_994);
        expect(await prisma.bibleElement.count({ where: { bookId: small.id } })).toBe(50);
        expect(await prisma.bibleElement.count({ where: { bookId: large.id } })).toBe(2_000);

        const read = (id: string) => countStatements(() => getGameReadiness(ctx, id));
        const [a, b] = [await read(small.id), await read(large.id)];
        expect(a.count).toBe(b.count);
        expect(a.statements.filter((s) => /ISOLATION LEVEL REPEATABLE READ/i.test(s))).toHaveLength(1);
        for (const counted of [a, b]) {
            const item = itemOf(counted.result, 'slice.one_level');
            expect(item).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 4, total: 5 }, subject: { name: 'The Vault' } });
            expect(item.missing.entries).toEqual([expect.objectContaining({ kind: 'ENTRY', name: 'The Eel', lacks: ['NOT_SETTLED'] })]);
        }
        // The loose items are counted where they belong: none has the name a player reads, and none is shown.
        expect(itemOf(b.result, 'content.shown_names')).toMatchObject({ status: 'MISSING' });
        expect(itemOf(b.result, 'production.shown_by_asset').missing.total).toBe(1_994);
        expect(itemOf(b.result, 'production.shown_by_asset').missing.entries.length).toBeLessThanOrEqual(10);

        // Nothing is stored between two reads: the change is in the very next one.
        for (const g of [small, large]) {
            await updateElement(ctx, g.id, g.enemyId, { baseVersion: 1, status: 'SETTLED' });
            expect(itemOf(await getGameReadiness(ctx, g.id), 'slice.one_level')).toMatchObject({ status: 'DONE', measure: { kind: 'ratio', done: 5, total: 5 } });
        }
        // And back again.
        await updateElement(ctx, small.id, small.levelId, { baseVersion: 1, status: 'IN_PROGRESS' });
        expect(itemOf(await getGameReadiness(ctx, small.id), 'slice.one_level').status).toBe('MISSING');
    });

    it('reads the demonstration game: what is there is measured, what is missing is named with where to close it', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await seedGame(ctx);
        const view = await getGameReadiness(ctx, game.gameId);
        expect(itemOf(view, 'concept.premise')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_PREMISE' });
        expect(itemOf(view, 'content.start_and_ending')).toMatchObject({ status: 'DONE' });
        // One of the two levels is set in a setting; the other is named, with a link to its page.
        const set = itemOf(view, 'content.levels_set');
        expect(set).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 1, total: 2 } });
        expect(set.missing.entries).toEqual([expect.objectContaining({ id: game.beyondId, name: 'The Bell Gallery', link: { to: 'element', elementId: game.beyondId } })]);
        // Nothing certain was found, and all three certain checks were made over the whole game.
        expect(itemOf(view, 'slice.structure')).toMatchObject({ status: 'DONE' });
        // A reader may read it; a stranger's workspace cannot.
        const reader = await createBareUser();
        await addMember(ctx.workspaceId, reader.id, 'READER');
        expect((await getGameReadiness(workspaceCtx({ userId: reader.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug! }, 'READER'), game.gameId)).stages).toHaveLength(5);
        expect((await refusal(getGameReadiness(workspaceCtx(await createAccount()), game.gameId))).status).toBe(404);
    });
});

describe('milestones', () => {
    it('an empty game is refused; a marked one is listed, the OWNER alone deletes it, and a book has none', async () => {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const empty = await createBook(ctx, { title: 'Nothing yet', medium: 'GAME' });
        // A story entry alone is not a game's own.
        await createElement(ctx, empty.id, { kind: 'CHARACTER', name: 'Mara' });
        expect(await refusal(markGameMilestone(ctx, empty.id, { stage: 'CONCEPT', title: 'First' }))).toMatchObject({ status: 409, details: { reason: 'EMPTY_GAME' } });
        for (const bad of [{ stage: 'CONCEPT', title: '   ' }, { stage: 'CONCEPT', title: 'x'.repeat(121) }, { stage: 'ALPHA', title: 'x' }, { stage: 'CONCEPT' }]) {
            expect((await refusal(markGameMilestone(ctx, empty.id, bad))).status).toBe(400);
        }
        expect(await prisma.gameMilestone.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);
        expect(await prisma.exportSnapshot.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);

        const game = await seedGame(ctx);
        const editorUser = await createBareUser();
        await addMember(ctx.workspaceId, editorUser.id, 'EDITOR');
        const editor = workspaceCtx({ userId: editorUser.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug! }, 'EDITOR');
        const readerUser = await createBareUser();
        await addMember(ctx.workspaceId, readerUser.id, 'READER');
        const reader = workspaceCtx({ userId: readerUser.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug! }, 'READER');

        expect((await refusal(markGameMilestone(reader, game.gameId, { stage: 'CONCEPT', title: 'No' }))).status).toBe(403);
        const first = await markGameMilestone(editor, game.gameId, { stage: 'CONCEPT', title: '  The <b>first</b>  drawing ' });
        expect(first).toMatchObject({ stage: 'CONCEPT', title: 'The first drawing', specName: expect.stringMatching(/^[0-9a-f]{12}$/) });
        // The same game marked twice is two milestones of one recorded version.
        const second = await markGameMilestone(ctx, game.gameId, { stage: 'VERTICAL_SLICE', title: 'Again' });
        expect(second.specName).toBe(first.specName);
        // 12.9, the freeze: a milestone says which version of the spec its name is the name of, and that never changes.
        const marked = await prisma.gameMilestone.findUniqueOrThrow({ where: { id: first.id } });
        expect(marked.specFormatVersion).toBe(GAME_SPEC_FORMAT_VERSION);
        await expect(prisma.$executeRaw`UPDATE "GameMilestone" SET "specFormatVersion" = 0 WHERE "id" = ${first.id}`).rejects.toThrow(/GAME_MILESTONE_APPEND_ONLY/);
        // One marked before the freeze named a version 0 file, which this version does not write: no name is shown for it.
        const oldId = `ckold${first.id.slice(5)}`;
        await prisma.$executeRaw`INSERT INTO "GameMilestone" ("id", "workspaceId", "bookId", "stage", "title", "snapshotId", "specSha256", "specFormatVersion", "createdById", "createdAt")
            SELECT ${oldId}, "workspaceId", "bookId", "stage", "title", "snapshotId", ${'ab'.repeat(32)}, 0, "createdById", "createdAt" - interval '1 minute' FROM "GameMilestone" WHERE "id" = ${first.id}`;
        const listed = (await listGameMilestones(reader, game.gameId)).milestones;
        expect(listed.map((m) => [m.id, m.specName])).toEqual([[second.id, first.specName], [first.id, first.specName], [oldId, null]]);
        await prisma.gameMilestone.delete({ where: { id: oldId } });
        expect(await prisma.exportSnapshot.count({ where: { bookId: game.gameId, kind: 'GAME' } })).toBe(1);
        expect((await listGameMilestones(reader, game.gameId)).milestones.map((m) => m.id)).toEqual([second.id, first.id]);
        expect((await listGameMilestones(reader, game.gameId)).max).toBe(MILESTONES_PER_GAME_MAX);
        // At rest the title is an envelope, and a milestone cannot be changed.
        const raw = await prisma.$queryRaw<Array<{ title: string }>>`SELECT "title" FROM "GameMilestone" WHERE "id" = ${first.id}`;
        expect(raw[0]!.title).toMatch(/^v2:/);
        await expect(prisma.$executeRaw`UPDATE "GameMilestone" SET "stage" = 'SYSTEMS' WHERE "id" = ${first.id}`).rejects.toThrow(/GAME_MILESTONE_APPEND_ONLY/);

        expect((await refusal(deleteGameMilestone(editor, game.gameId, first.id))).status).toBe(403);
        expect((await refusal(deleteGameMilestone(ctx, empty.id, first.id))).status).toBe(404);
        await deleteGameMilestone(ctx, game.gameId, first.id);
        expect((await refusal(deleteGameMilestone(ctx, game.gameId, first.id))).status).toBe(404);
        expect((await listGameMilestones(ctx, game.gameId)).milestones.map((m) => m.id)).toEqual([second.id]);

        const book = await createBook(ctx, { title: 'A novel' });
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Mara' });
        expect((await refusal(markGameMilestone(ctx, book.id, { stage: 'CONCEPT', title: 'x' }))).status).toBe(404);
        expect((await refusal(listGameMilestones(ctx, book.id))).status).toBe(404);

        // The trail holds ids and codes, never the title.
        const trail = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: { in: ['GAME_MILESTONE_MARKED', 'GAME_MILESTONE_DELETED'] } }, select: { action: true, detailsJson: true } });
        expect(trail.map((t) => t.action).sort()).toEqual(['GAME_MILESTONE_DELETED', 'GAME_MILESTONE_MARKED', 'GAME_MILESTONE_MARKED']);
        expect(JSON.stringify(trail)).not.toMatch(/drawing|Again/);
    });

    it('a design note edited afterwards changes no line of "since"; a figure, a new entry and a deleted link each do', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await seedGame(ctx);
        const m = await markGameMilestone(ctx, game.gameId, { stage: 'SYSTEMS', title: 'Before the changes' });
        const totals = async () => {
            const v = await getMilestoneChanges(ctx, game.gameId, m.id);
            return [v.added.total, v.changed.total, v.removed.total];
        };
        expect(await totals()).toEqual([0, 0, 0]);

        // A design note, a summary and a link's "why it matters": each writes a new version, and none is a tool's to read.
        const level = await getElement(ctx, game.gameId, game.levelId);
        await updateElementFields(ctx, game.gameId, game.levelId, { baseVersion: level.versionNumber, fields: [{ key: 'pacing', value: 'Slower, with one long silence before the door.' }] });
        await updateElement(ctx, game.gameId, game.maraId, { baseVersion: 1, summary: 'A diver who never learnt to ring.' });
        await saveRelationFields(ctx, game.gameId, game.doorId, { baseVersion: 2, fields: [{ key: 'why_it_matters', value: 'It teaches that a lock may have two answers.' }] });
        expect((await getElement(ctx, game.gameId, game.levelId)).versionNumber).toBeGreaterThan(level.versionNumber);
        expect(await totals()).toEqual([0, 0, 0]);

        await updateElementFields(ctx, game.gameId, game.levelId, { baseVersion: (await getElement(ctx, game.gameId, game.levelId)).versionNumber, fields: [{ key: 'play_minutes', value: 20 }] });
        const eel = await createElement(ctx, game.gameId, { kind: 'ENEMY', name: 'The Eel' });
        const since = await getMilestoneChanges(ctx, game.gameId, m.id);
        expect([since.added.total, since.changed.total, since.removed.total]).toEqual([1, 1, 0]);
        expect(since.changed.shown).toEqual([expect.objectContaining({ id: game.levelId, what: 'entry', name: 'The Drowned Vault' })]);
        expect(since.added.shown).toEqual([expect.objectContaining({ id: eel.id, what: 'entry', name: 'The Eel' })]);
        expect((await refusal(getMilestoneChanges(ctx, game.gameId, 'ckzzzzzzzzzzzzzzzzzzzzzzz'))).status).toBe(404);
    });

    it('a story entry a link of the game points at, renamed, is a change a tool reads; a game broken since still gives the milestone\'s spec, and a broken milestone gives none', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await seedGame(ctx);
        const whole = await markGameMilestone(ctx, game.gameId, { stage: 'CONTENT', title: 'Whole' });

        // The level is set in the chapel, so the spec names the chapel (its name and key, no more). Renaming it changes
        // the file a tool reads, and "since" says so; no row or link of the game itself moved.
        await updateElement(ctx, game.gameId, game.settingId, { baseVersion: 1, name: 'The sunken chapel' });
        const since = await getMilestoneChanges(ctx, game.gameId, whole.id);
        expect([since.added.total, since.changed.total, since.removed.total]).toEqual([0, 1, 0]);
        expect(since.changed.shown).toEqual([{ id: game.settingId, what: 'entry', kind: 'SETTING', name: 'The sunken chapel', to: null }]);
        expect((await markGameMilestone(ctx, game.gameId, { stage: 'CONTENT', title: 'Renamed' })).specName).not.toBe(whole.specName);

        // The key the door needs is deleted: the game as it stands makes no spec, and says what is broken.
        await deleteElement(ctx, game.gameId, game.itemId);
        const now = await refusal(requestExport(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', noticeSeen: true }, { enqueue: async () => undefined }));
        expect([now.status, now.details.reason]).toEqual([409, 'SPEC_NOT_READY']);
        // The milestone recorded it whole, and its spec is still made, named as the milestone is.
        expect((await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', noticeSeen: true, milestoneId: whole.id })).fileName).toContain(whole.specName);

        // A milestone may be marked of the broken game (it records what there is), and no spec comes of it: the exporter
        // asks the recorded game what the request asks the standing one, and names it.
        const broken = await markGameMilestone(ctx, game.gameId, { stage: 'CONTENT', title: 'Broken' });
        const { id } = await requestExport(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', milestoneId: broken.id }, { enqueue: async () => undefined });
        expect(await executeExportBuild({ workspaceId: ctx.workspaceId, exportId: id }, DEPS)).toMatchObject({ status: 'FAILED' });
        expect(await getExport(ctx, game.gameId, id)).toMatchObject({ status: 'FAILED', failureReason: 'SPEC_NOT_READY', fromMilestone: true });
        // What changed since is still read of a broken game.
        expect((await getMilestoneChanges(ctx, game.gameId, whole.id)).removed.shown.map((r) => r.id)).toContain(game.itemId);
    });

    it('its spec is built again byte for byte after a year of retention runs, while a version no milestone names goes', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await seedGame(ctx);
        const kept = await markGameMilestone(ctx, game.gameId, { stage: 'CONTENT', title: 'Kept' });
        const first = await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', noticeSeen: true, milestoneId: kept.id });
        expect(first.fileName).toContain(kept.specName!);
        // READABLE BY THE RELEASE BEFORE THIS ONE: that release reads a stored options row with a strict schema of its
        // own, so the row holds exactly the members a spec's options held before 12.9. That it came from a milestone is a
        // column, which an older release does not select, and a rebuild carries it.
        const stored = await prisma.export.findUniqueOrThrow({ where: { id: first.id }, select: { options: true, fromMilestone: true, snapshotId: true } });
        expect(Object.keys(stored.options as object).sort()).toEqual(['detail', 'language', 'noticeSeen']);
        expect(stored.fromMilestone).toBe(true);
        expect((await getExport(ctx, game.gameId, first.id)).fromMilestone).toBe(true);
        const rebuilt = await rebuildExport(ctx, game.gameId, first.id, { enqueue: async () => undefined });
        expect(rebuilt.fromMilestone).toBe(true);
        expect(await prisma.export.findUniqueOrThrow({ where: { id: rebuilt.id }, select: { options: true, snapshotId: true } })).toEqual({ options: stored.options, snapshotId: stored.snapshotId });
        expect(await executeExportBuild({ workspaceId: ctx.workspaceId, exportId: rebuilt.id }, DEPS)).toMatchObject({ status: 'READY' });

        // The game moves on, and a second moment is marked and then let go.
        await updateElementFields(ctx, game.gameId, game.itemId, { baseVersion: 1, fields: [{ key: 'weight_kg', value: 3 }] });
        const dropped = await markGameMilestone(ctx, game.gameId, { stage: 'CONTENT', title: 'Dropped' });
        expect(dropped.specName).not.toBe(kept.specName);
        const now = await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON' });
        expect(now.text).not.toBe(first.text);
        expect((await getExport(ctx, game.gameId, now.id)).fromMilestone).toBe(false);
        await deleteGameMilestone(ctx, game.gameId, dropped.id);

        // A year and more: every file expired, every version unused for longer than it is kept.
        const snapshots = await prisma.exportSnapshot.findMany({ where: { bookId: game.gameId, kind: 'GAME' }, select: { id: true } });
        expect(snapshots).toHaveLength(2);
        const keptSnapshot = (await prisma.gameMilestone.findUniqueOrThrow({ where: { id: kept.id }, select: { snapshotId: true } })).snapshotId;
        const later = () => new Date(Date.now() + 40 * DAY);
        await runExportRetention({ storage, now: later });
        await runWithoutRls({ reason: 'test' }, (db) => db.exportSnapshot.updateMany({ where: { bookId: game.gameId }, data: { createdAt: new Date(Date.now() - 400 * DAY), lastUsedAt: new Date(Date.now() - 400 * DAY) } }));
        for (let run = 0; run < 3; run++) await runExportRetention({ storage, now: later });
        expect((await prisma.exportSnapshot.findMany({ where: { bookId: game.gameId, kind: 'GAME' }, select: { id: true } })).map((s) => s.id)).toEqual([keptSnapshot]);

        // The first export's file is gone; the milestone's version is not, and gives the same bytes.
        const again = await made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', milestoneId: kept.id });
        expect(again.id).not.toBe(first.id);
        expect(Buffer.from(again.bytes).equals(Buffer.from(first.bytes))).toBe(true);
        expect(again.fileName).toBe(first.fileName);
        // Asking renewed its year: the retention has nothing of it to take either way.
        expect((await prisma.exportSnapshot.findUniqueOrThrow({ where: { id: keptSnapshot }, select: { lastUsedAt: true } })).lastUsedAt.getTime()).toBeGreaterThan(Date.now() - DAY);

        // A milestone of another game, or none, is no milestone of this one; and the page offers the ones there are.
        const other = await seedGame(ctx, 'Another bell');
        expect((await refusal(requestExport(ctx, other.gameId, { kind: 'GAME_SPEC_JSON', noticeSeen: true, milestoneId: kept.id }, { enqueue: async () => undefined }))).status).toBe(404);
        expect((await refusal(requestExport(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', milestoneId: 'not an id' }, { enqueue: async () => undefined }))).status).toBe(400);
        expect((await getExportsPage(ctx, game.gameId)).game?.milestones.map((x) => x.id)).toEqual([kept.id]);
    });

    it('the newest-of-a-kind rule judges the game as it stands and each milestone apart (owner, 2026-12-30)', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await seedGame(ctx);
        const due = async (id: string) => (await prisma.export.findUniqueOrThrow({ where: { id }, select: { expiresAt: true } })).expiresAt!.getTime() <= Date.now() + 1000;
        const spec = (milestoneId?: string) => made(ctx, game.gameId, { kind: 'GAME_SPEC_JSON', noticeSeen: true, ...(milestoneId ? { milestoneId } : {}) });

        const m1 = await markGameMilestone(ctx, game.gameId, { stage: 'CONCEPT', title: 'One' });
        const standing1 = await spec();
        const fromM1 = await spec(m1.id);
        // A spec of a milestone leaves the game's own spec as it was, and the other way round.
        expect(await due(standing1.id)).toBe(false);
        expect(await due(fromM1.id)).toBe(false);

        await updateElementFields(ctx, game.gameId, game.itemId, { baseVersion: 1, fields: [{ key: 'weight_kg', value: 3 }] });
        const m2 = await markGameMilestone(ctx, game.gameId, { stage: 'SYSTEMS', title: 'Two' });
        const fromM2 = await spec(m2.id);
        // Another milestone's spec is no newer copy of this one's.
        expect(await due(fromM1.id)).toBe(false);

        const standing2 = await spec();
        // The game's newer spec makes its older one due, and no milestone's.
        expect(await due(standing1.id)).toBe(true);
        expect([await due(fromM1.id), await due(fromM2.id), await due(standing2.id)]).toEqual([false, false, false]);

        const fromM1Again = await spec(m1.id);
        // A newer spec of the SAME milestone is, and makes the older due; nothing else moves.
        expect(await due(fromM1.id)).toBe(true);
        expect([await due(fromM2.id), await due(standing2.id), await due(fromM1Again.id)]).toEqual([false, false, false]);
        // The 30-day window itself is as ever.
        const kept = await prisma.export.findUniqueOrThrow({ where: { id: fromM2.id }, select: { expiresAt: true, finishedAt: true } });
        expect(kept.expiresAt!.getTime() - kept.finishedAt!.getTime()).toBe(EXPORT_RETENTION_DAYS * DAY);
    });

    it('a game holds at most fifty: the next is refused by name, and marked once its owner has deleted one', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await seedGame(ctx);
        const seeded = [];
        for (let i = 0; i < MILESTONES_PER_GAME_MAX; i++) seeded.push(await seedMilestone(ctx, game.gameId, `Marked ${i}`));
        expect(await refusal(markGameMilestone(ctx, game.gameId, { stage: 'CONCEPT', title: 'One too many' }))).toMatchObject({ status: 409, details: { reason: 'MILESTONES_FULL', max: MILESTONES_PER_GAME_MAX } });
        expect(await prisma.gameMilestone.count({ where: { bookId: game.gameId } })).toBe(MILESTONES_PER_GAME_MAX);
        // Nothing was recorded for the one refused.
        expect(await prisma.exportSnapshot.count({ where: { bookId: game.gameId } })).toBe(MILESTONES_PER_GAME_MAX);
        await deleteGameMilestone(ctx, game.gameId, seeded[0]!.milestoneId);
        expect((await markGameMilestone(ctx, game.gameId, { stage: 'CONCEPT', title: 'Room again' })).title).toBe('Room again');
    });

    /**
     * Audit A-58 and A-115, kept for a game: marking a milestone and reading what changed since each hold the whole game
     * decrypted in the web process, as a bible's download does. So each is under one of the process's export slots, and
     * a large game, or a large recorded version, under its one bible build; either taken is a named 429 and nothing is
     * read or written. (The counters are this file's own module state: nothing else in the process moves them.)
     */
    it('marking and "what changed since" hold an export slot, and a large game or a large recorded version the one bible build', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await seedGame(ctx);
        const small = await markGameMilestone(ctx, game.gameId, { stage: 'CONCEPT', title: 'Small' });
        const rows = async () => [await prisma.gameMilestone.count({ where: { bookId: game.gameId } }), await prisma.exportSnapshot.count({ where: { bookId: game.gameId } })];
        const busy = (bound: string) => ({ status: 429, details: { reason: 'STREAM_CAPACITY', bound, retryAfterSeconds: STREAM_RETRY_AFTER_SECONDS } });
        const free = () => [streamCapacitySnapshot().workspaces[ctx.workspaceId] ?? 0, bibleBuildSnapshot().held];
        expect(free()).toEqual([0, 0]);

        // Every slot of the workspace held: refused before a single statement, and nothing is written.
        const slots = Array.from({ length: MAX_STREAMS_PER_WORKSPACE }, () => acquireStreamSlot(ctx.workspaceId, 'export'));
        try {
            expect(slots.filter((s) => typeof s === 'string')).toEqual([]);
            const marked = await countStatements(() => refusal(markGameMilestone(ctx, game.gameId, { stage: 'CONCEPT', title: 'No room' })));
            expect([marked.result, marked.count]).toEqual([expect.objectContaining(busy('WORKSPACE_AT_CAPACITY')), 0]);
            const read = await countStatements(() => refusal(getMilestoneChanges(ctx, game.gameId, small.id)));
            expect([read.result, read.count]).toEqual([expect.objectContaining(busy('WORKSPACE_AT_CAPACITY')), 0]);
            expect(await rows()).toEqual([1, 1]);
        } finally {
            for (const s of slots) if (typeof s !== 'string') s.release();
        }

        let build = tryTakeBibleBuild();
        expect(build).not.toBeNull();
        const deep: string[] = [];
        try {
            // A small game is read without the bible build: both work while somebody else holds it.
            await markGameMilestone(ctx, game.gameId, { stage: 'CONCEPT', title: 'Small again' });
            expect((await getMilestoneChanges(ctx, game.gameId, small.id)).changed.total).toBe(0);
            // The game grows past what is read without it (its stored bytes, measured before a value is opened).
            for (let i = 0; i < 12; i++) deep.push((await createElement(ctx, game.gameId, { kind: 'LEVEL', name: `Deep ${i}`, fields: [{ key: 'path', value: `<p>${'water '.repeat(16_000)}</p>` }] })).id);
            const before = await rows();
            expect(await refusal(markGameMilestone(ctx, game.gameId, { stage: 'CONTENT', title: 'Large' }))).toMatchObject(busy('BIBLE_BUILDS_AT_CAPACITY'));
            expect(await refusal(getMilestoneChanges(ctx, game.gameId, small.id))).toMatchObject(busy('BIBLE_BUILDS_AT_CAPACITY'));
            expect(await rows()).toEqual(before);
        } finally {
            build!.release();
        }
        // The build free again: the large game is marked under it, and both are given back.
        const large = await markGameMilestone(ctx, game.gameId, { stage: 'CONTENT', title: 'Large' });
        expect((await getMilestoneChanges(ctx, game.gameId, small.id)).added.total).toBe(12);
        expect(free()).toEqual([0, 0]);

        // The game shrinks again; the version the large milestone recorded does not, and it is measured before it is opened.
        for (const id of deep) await deleteElement(ctx, game.gameId, id);
        build = tryTakeBibleBuild();
        try {
            expect(await refusal(getMilestoneChanges(ctx, game.gameId, large.id))).toMatchObject(busy('BIBLE_BUILDS_AT_CAPACITY'));
            expect((await getMilestoneChanges(ctx, game.gameId, small.id)).added.total).toBe(0);
        } finally {
            build!.release();
        }
        expect((await getMilestoneChanges(ctx, game.gameId, large.id)).removed.total).toBe(12);
        // A refusal for any other reason gives both back too.
        expect((await refusal(getMilestoneChanges(ctx, game.gameId, 'ckzzzzzzzzzzzzzzzzzzzzzzz'))).status).toBe(404);
        expect(free()).toEqual([0, 0]);
    });
});

describe('the design document', () => {
    it('is built in three forms from one recorded version, each with every section and the same entries; an empty game has none', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await seedGame(ctx);
        const md = await made(ctx, game.gameId, { kind: 'GDD_MARKDOWN' });
        const docx = await made(ctx, game.gameId, { kind: 'GDD_DOCX' });
        const pdf = await made(ctx, game.gameId, { kind: 'GDD_PDF' });
        expect([md.fileName, docx.fileName, pdf.fileName]).toEqual(['the-drowned-bell-design.md', 'the-drowned-bell-design.docx', 'the-drowned-bell-design.pdf']);
        expect(await prisma.exportSnapshot.count({ where: { bookId: game.gameId, kind: 'GAME' } })).toBe(1);

        const xml = Buffer.from(readZip(docx.bytes, { maxEntries: 64, maxEntryBytes: 8 << 20, maxTotalBytes: 16 << 20, maxRatio: 400 }).get('word/document.xml')!).toString('utf8');
        const forms = { md: md.text, docx: [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => [...p[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((r) => r[1]).join('')).join('\n'), pdf: pdfText(pdf.bytes) };
        const names = (await listElements(ctx, game.gameId)).elements.map((e) => e.name);
        expect(names.length).toBeGreaterThanOrEqual(7);
        for (const [form, raw] of Object.entries(forms)) {
            const text = raw.replace(/\s+/g, ' ');
            expect([form, names.filter((n) => !text.includes(n))]).toEqual([form, []]);
            expect([form, DOCUMENT_SECTION_IDS.filter((id) => !text.includes(DOCUMENT_WORDS.headings[id]))]).toEqual([form, []]);
            expect([form, text.includes(DOCUMENT_WORDS.notWritten), text.includes('12.5 minutes')]).toEqual([form, true, true]);
            // An id is never printed where a name belongs.
            expect([form, text.includes(game.itemId)]).toEqual([form, false]);
        }
        // The same recorded version, asked again, gives the same Markdown and the same Word file.
        expect((await made(ctx, game.gameId, { kind: 'GDD_MARKDOWN' })).text).toBe(md.text);
        expect(Buffer.from((await made(ctx, game.gameId, { kind: 'GDD_DOCX' })).bytes).equals(Buffer.from(docx.bytes))).toBe(true);

        const empty = await createBook(ctx, { title: 'Nothing yet', medium: 'GAME' });
        await createElement(ctx, empty.id, { kind: 'CHARACTER', name: 'Mara' });
        const book = await createBook(ctx, { title: 'A novel' });
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Mara' });
        for (const kind of ['GDD_MARKDOWN', 'GDD_DOCX', 'GDD_PDF']) {
            expect(await refusal(requestExport(ctx, empty.id, { kind }, { enqueue: async () => undefined }))).toMatchObject({ status: 409, details: { reason: 'EMPTY_GAME' } });
            expect(await refusal(requestExport(ctx, book.id, { kind }, { enqueue: async () => undefined }))).toMatchObject({ status: 409, details: { reason: 'EXPORT_KIND_NOT_FOR_BOOK' } });
        }
        expect(await prisma.export.count({ where: { bookId: { in: [empty.id, book.id] } } })).toBe(0);
    });
});

describe('a novel into its game', () => {
    async function novel(ctx: WorkspaceRequestContext) {
        const book = await createBook(ctx, { title: 'The Salt Debt', genre: 'Fantasy', logline: 'A diver owes the sea a bell.' });
        await updateBook(ctx, book.id, { baseVersion: book.version, penName: 'A. Quay', targetLength: 90_000 });
        const mara = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Mara Quell', summary: 'A diver.', fields: [{ key: 'want', value: 'To raise the bell.' }, { key: 'defining_traits', value: ['Stubborn', 'Kind'] }] });
        const quay = await createElement(ctx, book.id, { kind: 'SETTING', name: 'The quay', fields: [{ key: 'place_type', value: 'A harbour wall.' }] });
        const guild = await createElement(ctx, book.id, { kind: 'FACTION', name: 'The ringers' });
        await createElement(ctx, book.id, { kind: 'WORLD_RULE', name: 'The sea keeps what it is owed' });
        await createElement(ctx, book.id, { kind: 'TIMELINE_EVENT', name: 'The flood' });
        await createElement(ctx, book.id, { kind: 'PLOT_BEAT', name: 'She dives' });
        const lives = await addRelation(ctx, book.id, { fromElementId: mara.id, toElementId: quay.id, type: 'related_to', note: 'She was born on it.' });
        await saveRelationFields(ctx, book.id, lives.id, { baseVersion: 1, fields: [{ key: 'nature', value: 'Home, and the place she cannot leave.' }] });
        await addRelation(ctx, book.id, { fromElementId: mara.id, toElementId: guild.id, type: 'member_of' });
        return { bookId: book.id, bytes: (await exportBibleBundle(ctx, book.id)).bytes };
    }
    const held = async (ctx: WorkspaceRequestContext, bookId: string) => {
        const elements = (await listElements(ctx, bookId)).elements;
        const out = [];
        for (const { id } of elements) {
            const e = await getElement(ctx, bookId, id);
            const relations = [];
            // A relation is stored once, so its fields are read from the end that started it.
            for (const r of e.relations) relations.push([r.type, r.direction, r.other.name, r.note, r.direction === 'outgoing' ? (await getRelation(ctx, bookId, r.id)).fields.map((f) => [f.field.key, f.value]) : null]);
            out.push({ kind: e.kind, name: e.name, slug: e.slug, summary: e.summary, fields: e.fields.map((f) => [f.key, f.value]), relations: relations.sort() });
        }
        return out.sort((x, y) => (x.slug < y.slug ? -1 : 1));
    };

    it('into an empty game brings every entry, field and relation, leaves the pen name and the length out and says so; the novel is as it was', async () => {
        const ctx = workspaceCtx(await createAccount());
        const from = await novel(ctx);
        const versionsBefore = await prisma.bibleEntryVersion.count({ where: { bookId: from.bookId } });
        const game = await createBook(ctx, { title: 'The Salt Debt, the game', medium: 'GAME' });

        const report = await importBibleBundle(ctx, game.id, from.bytes, { bookDetails: 'apply' });
        expect(report.elements).toEqual({ created: 6, updated: 0, unchanged: 0 });
        expect(report.novelCopy).toEqual({ leftOut: ['targetLength', 'penName'] });
        expect(await held(ctx, game.id)).toEqual(await held(ctx, from.bookId));
        expect((await held(ctx, game.id)).find((e) => e.name === 'Mara Quell')!.relations).toHaveLength(2);
        // The field a relation carries came with it.
        expect(JSON.stringify((await held(ctx, game.id)).find((e) => e.name === 'Mara Quell')!.relations)).toContain('Home, and the place she cannot leave.');
        // The details a game has came with it; the two it has not did not.
        expect(await getBook(ctx, game.id)).toMatchObject({ title: 'The Salt Debt', genre: 'Fantasy', logline: 'A diver owes the sea a bell.', medium: 'GAME', penName: null, targetLength: null });
        // Each arrived as a new entry of the game, with a version of its own that names the import.
        expect(await prisma.bibleEntryVersion.count({ where: { bookId: game.id, source: 'IMPORT' } })).toBeGreaterThanOrEqual(6);
        // The novel: the same bytes out, and not one version more.
        expect(Buffer.from((await exportBibleBundle(ctx, from.bookId)).bytes).equals(Buffer.from(from.bytes))).toBe(true);
        expect(await prisma.bibleEntryVersion.count({ where: { bookId: from.bookId } })).toBe(versionsBefore);
        expect(await getBook(ctx, from.bookId)).toMatchObject({ penName: 'A. Quay', targetLength: 90_000, medium: 'BOOK' });

        // It is a copy made once: the game now holds entries, so the same bundle again is refused.
        expect((await refusal(importBibleBundle(ctx, game.id, from.bytes, { bookDetails: 'keep' }))).details).toMatchObject({ reason: 'BUNDLE_REFUSED', problems: [{ path: 'manifest.json', reason: 'GAME_NOT_EMPTY' }] });
        // And the game's own bundle is a game's from now on.
        expect((await refusal(importBibleBundle(ctx, from.bookId, (await exportBibleBundle(ctx, game.id)).bytes, { bookDetails: 'keep' }))).details).toMatchObject({ problems: [{ reason: 'BUNDLE_MEDIUM_MISMATCH' }] });
    });

    it('into a game with one entry is refused and writes nothing; the novel is as it was', async () => {
        const ctx = workspaceCtx(await createAccount());
        const from = await novel(ctx);
        const game = await createBook(ctx, { title: 'Begun', medium: 'GAME' });
        await createElement(ctx, game.id, { kind: 'MECHANIC', name: 'Diving' });
        const counts = async () => ({
            elements: await prisma.bibleElement.count({ where: { workspaceId: ctx.workspaceId } }),
            versions: await prisma.bibleEntryVersion.count({ where: { workspaceId: ctx.workspaceId } }),
            relations: await prisma.bibleRelation.count({ where: { workspaceId: ctx.workspaceId } }),
            audit: await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId } }),
        });
        const beforeCounts = await counts();
        const refused = await refusal(importBibleBundle(ctx, game.id, from.bytes, { bookDetails: 'apply' }));
        expect(refused).toMatchObject({ status: 400, details: { reason: 'BUNDLE_REFUSED', problems: [{ path: 'manifest.json', reason: 'GAME_NOT_EMPTY' }] } });
        expect((refused.details.problems as unknown[]).length).toBe(1);
        expect(await counts()).toEqual(beforeCounts);
        expect(await getBook(ctx, game.id)).toMatchObject({ title: 'Begun', version: game.version });
        expect(Buffer.from((await exportBibleBundle(ctx, from.bookId)).bytes).equals(Buffer.from(from.bytes))).toBe(true);
    });
});
