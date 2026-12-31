/**
 * A GAME KIND IS STORED BEFORE ANYTHING WRITES ONE (12.2, D74), against a real database. This release has no template
 * for some of them, and a later one will write them: so every reader is given an entry of such a kind here (`UNSHIPPED`), put in the
 * way the next release would leave it (through the row, never a usecase), and
 *
 *   - answers, leaves it out and says how many it left out: the board, the entry's own page, its history, the relations
 *     panel, search, the PDF, the bundle, a share link, the workspace export, the gap hunt, the stress test's canon,
 *     continuity, facts, stale flags, the AI-use record; and none of them fails;
 *   - a book refuses one from every role (`KIND_NOT_IN_MEDIUM`), and no route or usecase takes an unshipped kind, map or
 *     export kind;
 *   - it costs no model call: no extraction row, no backfill, no question; it is embedded, and a brief that quotes it is
 *     still refused;
 *   - a game's bounded reads take a fair share per kind; a book's return the rows they always did.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));
/**
 * Since 12.9 every export kind the database holds is one this version builds, so no row of an unknown kind can be written
 * here. The reader of one stays, for the row a later release writes; its test holds a stored kind to be unknown for the
 * length of one read (`mockHeldUnknown`), which is what an older release sees of a newer one's row.
 */
const mockHeldUnknown = new Set<string>();
jest.mock('@/lib/export/options', () => {
    const actual = jest.requireActual<typeof import('@/lib/export/options')>('@/lib/export/options');
    return { ...actual, isShippedExportKind: (kind: string) => !mockHeldUnknown.has(kind) && actual.isShippedExportKind(kind) };
});

import { randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { ZodError } from 'zod';
import type { BibleElementKind } from '@prisma/client';
import { readZip } from '@/lib/archive/zip';
import { GAME_KINDS, SHIPPED_GAME_KINDS, STORED_KINDS, BOOK_KINDS, UNKNOWN_KINDS, type BibleKind } from '@/lib/bible/kinds';
import { STORED_MAP_KINDS } from '@/lib/canvas/map-kinds';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { STORED_EXPORT_KINDS } from '@/lib/export/options';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { BUNDLE_ZIP_LIMITS } from '@/app-layer/schemas/bible-transfer';
import { readAiUseRecord } from '@/app-layer/usecases/ai-use-record';
import { createElement, getBookBoard, getElement, listElements, updateElement } from '@/app-layer/usecases/bible-elements';
import { exportBibleBundle, exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { loadElementOrUnknown } from '@/app-layer/usecases/bible-pages';
import { addRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { getVersion, listVersions } from '@/app-layer/usecases/bible-versions';
import { searchBook } from '@/app-layer/usecases/book-search';
import { createBook } from '@/app-layer/usecases/books';
import { createThread as createCommentThread } from '@/app-layer/usecases/comments';
import { getContinuityPage } from '@/app-layer/usecases/continuity';
import { bookHoldsElementName } from '@/app-layer/usecases/enrichment-names';
import { getExport, getExportsPage, rebuildExport, requestExport } from '@/app-layer/usecases/exports';
import { executeFactBackfill } from '@/app-layer/usecases/fact-backfill';
import { getGapHuntPage } from '@/app-layer/usecases/gap-hunts';
import { getGameEconomy, getGameStructure } from '@/app-layer/usecases/game-structure';
import { startInterview } from '@/app-layer/usecases/interviews';
import { createSampleBook } from '@/app-layer/usecases/onboarding';
import { createResearchBrief } from '@/app-layer/usecases/research-briefs';
import { createShareLink, openShareLink } from '@/app-layer/usecases/share-links';
import { listBookFacts } from '@/app-layer/usecases/source-facts';
import { bookNamesOf } from '@/app-layer/usecases/source-library';
import { getStoryMap } from '@/app-layer/usecases/story-maps';
import { readStressCanon } from '@/app-layer/usecases/stress-tests';
import { startWorkspaceExport } from '@/app-layer/usecases/workspace-export';
import { readAe2Zip } from '../helpers/ae2-zip';
import { answerAbout, citeAnswers } from '../helpers/continuity';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { pdfText } from '../helpers/pdf-text';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(120_000);
const LINE = (n: number) => `Entries of a kind this version does not know: ${n}`;
/** A stored kind this version has no template for (it ships in 12.8): what every reader below is given. */
const UNSHIPPED = 'UI_SCREEN' as const;
const NAME = 'The Sunken Vault';
const SUMMARY = 'Seven brass doors open only while the drowned bell is ringing underneath them.';

const gameSwitch = process.env.GAME;
beforeAll(() => {
    process.env.GAME = 'on';
});
afterAll(async () => {
    if (gameSwitch === undefined) delete process.env.GAME;
    else process.env.GAME = gameSwitch;
    await prisma.$disconnect();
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

let n = 0;
/** The row the next release will leave, through the row alone (its words encrypted as any entry's are): no usecase here makes one. */
async function putElement(ctx: WorkspaceRequestContext, bookId: string, kind: BibleElementKind, name: string, summary: string | null = null): Promise<string> {
    const row = await runInWorkspaceContext(ctx, (db) => db.bibleElement.create({ data: { workspaceId: ctx.workspaceId, bookId, kind, name, slug: `put-${++n}`, summary }, select: { id: true } }));
    return row.id;
}

const insertLevel = (workspaceId: string, bookId: string, id: string) =>
    `INSERT INTO "BibleElement" ("id", "workspaceId", "bookId", "kind", "name", "slug", "updatedAt") VALUES ('${id}', '${workspaceId}', '${bookId}', 'LEVEL', 'x', '${id}', now())`;

/** One version of the element, as a save writes it. */
async function putVersion(ctx: WorkspaceRequestContext, bookId: string, elementId: string, sourceAnswerIds: string[] = []) {
    await runInWorkspaceContext(ctx, (db) =>
        db.bibleEntryVersion.create({ data: { workspaceId: ctx.workspaceId, bookId, elementId, versionNumber: 1, snapshot: JSON.stringify({ v: 1, kind: UNSHIPPED, name: NAME, summary: SUMMARY, fields: {} }), authorId: ctx.userId, ...(sourceAnswerIds.length > 0 ? { source: 'INTERVIEW' as const, sourceAnswerIds } : { source: 'MANUAL' as const }) } }),
    );
}

const extractions = (bookId: string) => runWithoutRls({ reason: 'test' }, (db) => db.bibleFactExtraction.findMany({ where: { bookId }, select: { elementId: true, relationId: true } }));
const embeddingTasks = (elementId: string) => runWithoutRls({ reason: 'test' }, (db) => db.embeddingTask.count({ where: { sourceModel: 'BibleElement', sourceId: elementId } }));

describe('the database', () => {
    const enumOf = async (name: string) => (await prisma.$queryRawUnsafe<Array<{ label: string }>>(`SELECT e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = '${name}' ORDER BY e.enumsortorder`)).map((r) => r.label);

    it('sorts the kinds as `STORED_KINDS` does: a game’s first, then a book’s in the order they always had', async () => {
        expect(await enumOf('BibleElementKind')).toEqual([...STORED_KINDS]);
        expect(STORED_KINDS.slice(GAME_KINDS.length)).toEqual([...BOOK_KINDS]);
        expect((await enumOf('StoryMapKind')).sort()).toEqual([...STORED_MAP_KINDS].sort());
        expect((await enumOf('ExportKind')).sort()).toEqual([...STORED_EXPORT_KINDS].sort());
    });

    it('calls a game’s kinds what the code calls them', async () => {
        const rows = await prisma.$queryRaw<Array<{ kind: string; games: boolean }>>`SELECT k AS "kind", bible_kind_is_a_games(k) AS "games" FROM unnest(${[...STORED_KINDS]}::text[]) AS k`;
        expect(rows.filter((r) => r.games).map((r) => r.kind).sort()).toEqual([...GAME_KINDS].sort());
    });

    it('takes a game kind into a game and refuses it in a book, as app_user and as the role that owns the tables', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'A novel' });
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        await expect(prisma.$executeRawUnsafe(insertLevel(ctx.workspaceId, book.id, `own-${ctx.workspaceId}`))).rejects.toThrow(/KIND_NOT_IN_MEDIUM/);
        await expect(runInWorkspaceContext(ctx, (db) => db.$executeRawUnsafe(insertLevel(ctx.workspaceId, book.id, `app-${ctx.workspaceId}`)))).rejects.toThrow(/KIND_NOT_IN_MEDIUM/);
        // Nor by changing a row that is there, nor by moving one between projects.
        const mara = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Mara' });
        await expect(prisma.$executeRaw`UPDATE "BibleElement" SET "kind" = 'LEVEL' WHERE "id" = ${mara.id}`).rejects.toThrow(/KIND_NOT_IN_MEDIUM/);
        const a = `lvl-${ctx.workspaceId}-a`;
        const b = `lvl-${ctx.workspaceId}-b`;
        await prisma.$executeRawUnsafe(insertLevel(ctx.workspaceId, game.id, a));
        await runInWorkspaceContext(ctx, (db) => db.$executeRawUnsafe(insertLevel(ctx.workspaceId, game.id, b)));
        await expect(prisma.$executeRaw`UPDATE "BibleElement" SET "bookId" = ${book.id} WHERE "id" = ${a}`).rejects.toThrow(/KIND_NOT_IN_MEDIUM/);
        expect(await prisma.bibleElement.count({ where: { bookId: game.id, kind: 'LEVEL' } })).toBe(2);
        expect(await prisma.bibleElement.count({ where: { bookId: book.id } })).toBe(1);
    });

    it('takes a share link to any stored map, and still to no map that is not one', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        const link = (subject: string, mapKind: string | null) =>
            prisma.$executeRaw`INSERT INTO "ShareLink" ("id", "workspaceId", "bookId", "subject", "mapKind", "tokenHash", "expiresAt") VALUES (${`sl-${ctx.workspaceId}-${subject}-${mapKind}`}, ${ctx.workspaceId}, ${game.id}, ${subject}, ${mapKind}, ${randomBytes(32).toString('hex')}, now() + interval '1 day')`;
        for (const kind of STORED_MAP_KINDS) await link('MAP', kind);
        await expect(link('MAP', 'ATLAS')).rejects.toThrow(/ShareLink_map_kind/);
        await expect(link('BIBLE', 'LOOP')).rejects.toThrow(/ShareLink_map_kind/);
        expect(await prisma.shareLink.count({ where: { bookId: game.id } })).toBe(STORED_MAP_KINDS.length);
    });

    it('asks no model about a game kind: no extraction for its version or its relation’s, the element still embedded', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        const mara = await createElement(ctx, game.id, { kind: 'CHARACTER', name: 'Mara' });
        const oren = await createElement(ctx, game.id, { kind: 'CHARACTER', name: 'Oren' });
        await addRelation(ctx, game.id, { fromElementId: mara.id, toElementId: oren.id, type: 'related_to' });
        const level = await putElement(ctx, game.id, 'LEVEL', NAME, SUMMARY);
        await putVersion(ctx, game.id, level);
        const relation = await runInWorkspaceContext(ctx, (db) => db.bibleRelation.create({ data: { workspaceId: ctx.workspaceId, bookId: game.id, fromElementId: level, toElementId: mara.id, type: 'related_to', symmetric: true }, select: { id: true } }));
        await runInWorkspaceContext(ctx, (db) =>
            db.bibleRelationVersion.create({ data: { workspaceId: ctx.workspaceId, bookId: game.id, relationId: relation.id, versionNumber: 1, snapshot: '{}', authorId: ctx.userId, source: 'MANUAL' } }),
        );
        const rows = await extractions(game.id);
        // A story kind in the same game leaves both, and so does the relation between two of them.
        expect(rows.flatMap((r) => (r.elementId ? [r.elementId] : [])).sort()).toEqual([mara.id, oren.id].sort());
        expect(rows.filter((r) => r.relationId !== null)).toHaveLength(1);
        expect(rows.some((r) => r.relationId === relation.id)).toBe(false);
        expect([await embeddingTasks(level), await embeddingTasks(mara.id)]).toEqual([1, 1]);

        // The hourly backfill: with every row gone, it queues the story's versions and nothing else.
        await runWithoutRls({ reason: 'test' }, (db) => db.bibleFactExtraction.deleteMany({ where: { bookId: game.id } }));
        await executeFactBackfill({ extractionOpen: () => true, callFloorMicroUsd: () => 1, dailyCapMicroUsd: 1_000_000_000, enqueue: async () => undefined, workspaceIds: [ctx.workspaceId], cursorName: `test-bf-kinds-${ctx.workspaceId}` });
        const filled = await extractions(game.id);
        expect(filled.flatMap((r) => (r.elementId ? [r.elementId] : [])).sort()).toEqual([mara.id, oren.id].sort());
        expect(filled.some((r) => r.relationId === relation.id)).toBe(false);
        // And the page's "N of M read" does not wait for what will never be read.
        expect((await getContinuityPage(ctx, game.id)).backfill.total).toBe(3);
    });

    it('a version saved in the sample book leaves neither row', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { bookId } = await createSampleBook(ctx);
        const element = await prisma.bibleElement.findFirstOrThrow({ where: { bookId }, select: { id: true } });
        const last = await prisma.bibleEntryVersion.aggregate({ where: { elementId: element.id }, _max: { versionNumber: true } });
        await runInWorkspaceContext(ctx, (db) =>
            db.bibleEntryVersion.create({ data: { workspaceId: ctx.workspaceId, bookId, elementId: element.id, versionNumber: (last._max.versionNumber ?? 0) + 1, snapshot: '{}', authorId: ctx.userId, source: 'MANUAL' } }),
        );
        expect(await extractions(bookId)).toEqual([]);
        expect(await embeddingTasks(element.id)).toBe(0);
    });
});

describe('every reader leaves the entry out and says so', () => {
    let ctx: WorkspaceRequestContext;
    let gameId: string;
    let maraId: string;
    let screenId: string;

    beforeAll(async () => {
        ctx = workspaceCtx(await createAccount());
        gameId = (await createBook(ctx, { title: 'The Drowned Tower', medium: 'GAME' })).id;
        const mara = await createElement(ctx, gameId, { kind: 'CHARACTER', name: 'Mara Quell', summary: 'She keeps the lamp.' });
        const oren = await createElement(ctx, gameId, { kind: 'CHARACTER', name: 'Oren' });
        maraId = mara.id;
        await addRelation(ctx, gameId, { fromElementId: maraId, toElementId: oren.id, type: 'related_to', note: 'They grew up on one quay.' });
        screenId = await putElement(ctx, gameId, UNSHIPPED, NAME, SUMMARY);
        await putVersion(ctx, gameId, screenId);
        await runInWorkspaceContext(ctx, (db) => db.bibleField.create({ data: { workspaceId: ctx.workspaceId, elementId: screenId, key: 'objective', order: 1, value: JSON.stringify('Ring the bell') } }));
        await runInWorkspaceContext(ctx, (db) => db.bibleRelation.create({ data: { workspaceId: ctx.workspaceId, bookId: gameId, fromElementId: screenId, toElementId: maraId, type: 'related_to', symmetric: true, note: 'Where the vault first opens for her.' } }));
    });

    it('the board and the element list', async () => {
        const board = await getBookBoard(ctx, gameId);
        expect(board.unknownKindEntries).toBe(1);
        expect(board.kinds.find((k) => k.kind === 'CHARACTER')?.entryCount).toBe(2);
        expect(JSON.stringify(board.kinds)).not.toContain(NAME);
        expect((await listElements(ctx, gameId)).elements.map((e) => e.name).sort()).toEqual(['Mara Quell', 'Oren']);
        expect((await refusal(listElements(ctx, gameId, { kind: UNSHIPPED }))).status).toBe(400);
    });

    it('its own page, its history, and the relations of the entry at the other end', async () => {
        const gone = { status: 404, details: { reason: 'KIND_NOT_KNOWN' } };
        expect(await loadElementOrUnknown(ctx, gameId, screenId)).toMatchObject({ unknownKind: true, book: { id: gameId } });
        expect(await loadElementOrUnknown(ctx, gameId, maraId)).toMatchObject({ unknownKind: false });
        expect(await refusal(getElement(ctx, gameId, screenId))).toEqual(gone);
        expect(await refusal(listVersions(ctx, gameId, screenId))).toEqual(gone);
        expect(await refusal(getVersion(ctx, gameId, screenId, 1))).toEqual(gone);
        const mara = await getElement(ctx, gameId, maraId);
        expect(mara.relations.map((r) => r.other.name)).toEqual(['Oren']);
        expect(mara.unknownKindEntries).toBe(1);
    });

    it('search finds nothing of it, not even through the relation, and does not claim to be complete', async () => {
        const all = await searchBook(ctx, gameId, { q: 'quay' });
        expect(all.coverage).toMatchObject({ elements: 2, searchedElements: 2, unknownKindEntries: 1, complete: false });
        for (const q of ['vault', 'brass', 'bell', 'opens']) expect((await searchBook(ctx, gameId, { q })).hits).toEqual([]);
        expect(all.hits.length).toBeGreaterThan(0);
    });

    it('the bundle and the PDF', async () => {
        const files = readZip((await exportBibleBundle(ctx, gameId)).bytes, BUNDLE_ZIP_LIMITS);
        expect(new TextDecoder().decode(files.get('book.md')!)).toContain(LINE(1));
        expect([...files.keys()].some((f) => f.startsWith(`${UNSHIPPED.toLowerCase()}/`))).toBe(false);
        for (const bytes of files.values()) expect(new TextDecoder().decode(bytes)).not.toMatch(/Sunken Vault|put-\d/);
        const text = pdfText((await exportBiblePdf(ctx, gameId)).bytes);
        expect(text).toContain(LINE(1));
        expect(text).not.toContain('Sunken Vault');
    });

    it('a share link', async () => {
        const { url } = await createShareLink(ctx, gameId, { subject: 'BIBLE', includeRelationNotes: true });
        const view = await openShareLink('anon', url.split('#t=')[1]);
        expect(view).toMatchObject({ subject: 'BIBLE', unknownKindEntries: 1 });
        expect(JSON.stringify(view)).not.toMatch(/Vault|vault/);
    });

    it('the workspace export says it beside the project', async () => {
        const passphrase = 'a long enough passphrase';
        const reader = (await startWorkspaceExport(ctx, { passphrase })).stream.getReader();
        const chunks: Buffer[] = [];
        for (let r = await reader.read(); !r.done; r = await reader.read()) chunks.push(Buffer.from(r.value));
        const files = readAe2Zip(Buffer.concat(chunks), passphrase);
        for (const [name, bytes] of files) if (/^(README|manifest)/.test(name)) expect(bytes.toString()).toContain(LINE(1));
        // The versions table is every row, whatever its kind: the author's own words are never withheld from their export.
        expect([...files.values()].some((f) => f.toString('utf8').includes(SUMMARY))).toBe(true);
    });

    it('the gap hunt, the stress test’s canon, continuity, facts and the AI-use record', async () => {
        const gaps = await getGapHuntPage(ctx, gameId);
        expect(gaps.unknownKindEntries).toBe(1);
        expect(JSON.stringify(gaps)).not.toContain(NAME);
        const { sources } = await runInWorkspaceContext(ctx, (db) => readStressCanon(db, ctx, gameId));
        expect(sources.totals.elements).toBe(2);
        expect(JSON.stringify(sources)).not.toContain(NAME);
        expect((await getContinuityPage(ctx, gameId)).unknownKindEntries).toBe(1);
        expect((await listBookFacts(ctx, gameId)).unknownKindEntries).toBe(1);
        expect((await readAiUseRecord(ctx, gameId)).unknownKindEntries).toBe(1);
        expect((await runInWorkspaceContext(ctx, (db) => bookNamesOf(db, ctx, gameId))).map((x) => x.name).sort()).toEqual(['Mara Quell', 'Oren']);
    });

    it('the structure checks (12.7): counted and named nowhere, and a link to it is a link that was not read, never a missing one', async () => {
        const view = await getGameStructure(ctx, gameId);
        expect(view.unknownKindEntries).toBe(1);
        expect(JSON.stringify(view)).not.toContain(NAME);

        const mine = await createBook(ctx, { title: 'Keys', medium: 'GAME' });
        const hall = await createElement(ctx, mine.id, { kind: 'LEVEL', name: 'Hall', fields: [{ key: 'flow_role', value: 'start' }] });
        const vault = await createElement(ctx, mine.id, { kind: 'LEVEL', name: 'Vault', fields: [{ key: 'flow_role', value: 'ending' }] });
        const key = await createElement(ctx, mine.id, { kind: 'ITEM', name: 'Brass key' });
        await addRelation(ctx, mine.id, { fromElementId: hall.id, toElementId: vault.id, type: 'leads_to' });
        await addRelation(ctx, mine.id, { fromElementId: key.id, toElementId: vault.id, type: 'opens' });
        const said = async () => (await getGameStructure(ctx, mine.id)).findings.map((f) => `${f.finding} ${f.entry.name}`);
        expect(await said()).toEqual(['NOT_DECIDED Vault', 'SOURCE_NOT_SAID Brass key']);

        // An entry of that kind beside them changes nothing: no link the checks read leads to it.
        const screen = await putElement(ctx, mine.id, UNSHIPPED, NAME);
        expect(await said()).toEqual(['NOT_DECIDED Vault', 'SOURCE_NOT_SAID Brass key']);
        // The next release may say the key is found there. This one cannot follow that link, so it does not call the key sourceless.
        await runInWorkspaceContext(ctx, (db) => db.bibleRelation.create({ data: { workspaceId: ctx.workspaceId, bookId: mine.id, fromElementId: key.id, toElementId: screen, type: 'found_in' } }));
        const after = await getGameStructure(ctx, mine.id);
        expect(after.findings).toEqual([]);
        expect(after.unknownKindEntries).toBe(1);
        expect(after.checks.find((c) => c.id === 'SOURCE_NOT_SAID')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'CUT' });
        expect(after.checks.find((c) => c.id === 'UNREACHABLE')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'CUT' });
        expect(JSON.stringify(after)).not.toContain(NAME);
    });

    it('the economy (12.7): a coin earned from such an entry is not said to have no source, on the page or when the rounds are played again', async () => {
        const mine = await createBook(ctx, { title: 'Coins', medium: 'GAME' });
        await createElement(ctx, mine.id, { kind: 'CORE_LOOP', name: 'A day' });
        const coin = await createElement(ctx, mine.id, { kind: 'RESOURCE', name: 'Coin' });
        const hat = await createElement(ctx, mine.id, { kind: 'ITEM', name: 'Hat' });
        const price = await addRelation(ctx, mine.id, { fromElementId: coin.id, toElementId: hat.id, type: 'pays_for' });
        await saveRelationFields(ctx, mine.id, price.id, { baseVersion: 1, fields: [{ key: 'amount', value: 5 }] });
        const looks = async () => [(await getGameStructure(ctx, mine.id)).economy, await getGameEconomy(ctx, mine.id, { times: 3 })];
        // As this version reads it, nothing gives the coin, and the hat can never be paid for.
        for (const economy of await looks()) expect(economy.findings.map((f) => `${f.finding} ${f.entry.name}`)).toEqual(['NO_SOURCE Coin', 'PRICE_NEVER_PAID Hat']);

        // The next release may say the coin is earned on that screen. This one cannot follow the link, so it says nothing of the coin.
        const screen = await putElement(ctx, mine.id, UNSHIPPED, NAME);
        await runInWorkspaceContext(ctx, (db) => db.bibleRelation.create({ data: { workspaceId: ctx.workspaceId, bookId: mine.id, fromElementId: coin.id, toElementId: screen, type: 'earned_from' } }));
        for (const economy of await looks()) {
            expect(economy).toMatchObject({ state: 'NOT_ASSESSED', reason: 'CUT', findings: [] });
            expect(economy.checks.map((c) => `${c.state} ${c.reason}`)).toEqual(economy.checks.map(() => 'NOT_ASSESSED CUT'));
            expect(JSON.stringify(economy)).not.toContain(NAME);
        }
    });

    it('stale flags: one on such an entry stands in the database and is not listed; the one beside it is', async () => {
        const mine = await createBook(ctx, { title: 'Stale', medium: 'GAME' });
        const mara = await createElement(ctx, mine.id, { kind: 'CHARACTER', name: 'Mara' });
        const oren = await createElement(ctx, mine.id, { kind: 'CHARACTER', name: 'Oren' });
        const screen = await putElement(ctx, mine.id, UNSHIPPED, NAME);
        const answer = await answerAbout(ctx, mine.id, mara.id);
        await citeAnswers(ctx, mine.id, oren.id, [answer]);
        await putVersion(ctx, mine.id, screen, [answer]);
        await updateElement(ctx, mine.id, mara.id, { summary: 'She left the lamp.', baseVersion: (await getElement(ctx, mine.id, mara.id)).versionNumber });
        const flags = await runWithoutRls({ reason: 'test' }, (db) => db.staleFlag.findMany({ where: { bookId: mine.id, status: 'OPEN' }, select: { elementId: true } }));
        expect(flags.map((f) => f.elementId).sort()).toEqual([oren.id, screen].sort());
        const page = await getContinuityPage(ctx, mine.id);
        expect(page.unknownKindEntries).toBe(1);
        expect(page.stale.items).toHaveLength(1);
        expect(JSON.stringify(page.stale)).toContain('Oren');
        expect(JSON.stringify(page)).not.toContain(NAME);
    });

    it('a comment names no such entry; a research brief that quotes one is still refused', async () => {
        expect((await refusal(createCommentThread(ctx, gameId, { subject: { type: 'ELEMENT', id: screenId } as never, body: 'Which door first?' }))).status).toBe(404);
        const brief = { purpose: 'For the game.', depth: 'QUICK' };
        expect((await refusal(createResearchBrief(ctx, gameId, { ...brief, question: 'Were there seven brass doors open only while the drowned bell is ringing?' }))).details.reason).toBe('BRIEF_QUOTES_BIBLE');
        await createResearchBrief(ctx, gameId, { ...brief, question: 'How were medieval harbour bells cast?' });
    });

    it('its name is still taken: a proposed new entry of that name is one the project already holds', async () => {
        const held = (name: string) => runInWorkspaceContext(ctx, (db) => bookHoldsElementName(db, ctx, gameId, name));
        expect(await held('the sunken vault')).toBe(true);
        expect(await held('Sunken Vault')).toBe(true);
        expect(await held('The Dry Vault')).toBe(false);
    });
});

describe('nothing takes one yet', () => {
    it('no usecase or route takes an unshipped kind, map or export kind', async () => {
        const account = await createAccount();
        const ctx = workspaceCtx(account);
        session.userId = account.userId;
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        const book = await createBook(ctx, { title: 'A novel' });
        for (const kind of UNKNOWN_KINDS) for (const p of [game, book]) expect((await refusal(createElement(ctx, p.id, { kind, name: 'x' }))).status).toBe(400);
        // A shipped one is still a game's alone (12.4).
        for (const kind of SHIPPED_GAME_KINDS) expect((await refusal(createElement(ctx, book.id, { kind, name: 'x' }))).details.reason).toBe('KIND_NOT_IN_MEDIUM');
        const { POST } = (await import('@/app/api/w/[workspaceSlug]/books/[bookId]/elements/route')) as unknown as { POST: (r: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response> };
        const res = await POST(
            new NextRequest(`http://localhost/api/w/${ctx.workspaceSlug}/books/${game.id}/elements`, { method: 'POST', body: JSON.stringify({ kind: UNSHIPPED, name: 'x' }), headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.42' } }),
            { params: Promise.resolve({ workspaceSlug: ctx.workspaceSlug!, bookId: game.id }) },
        );
        expect(res.status).toBe(400);
        for (const slug of ['asset-use', 'asset_use', 'level_flow', 'quest-flow', 'LOOP']) expect((await refusal(getStoryMap(ctx, game.id, slug))).status).toBe(404);
        // No export kind is left unshipped (12.9); what is no export kind at all is refused as before: a version's kind, a made-up one.
        for (const kind of ['GAME_SCRIPT', 'UI_FLOW']) expect((await refusal(requestExport(ctx, game.id, { kind }))).status).toBe(400);
        expect((await refusal(createShareLink(ctx, game.id, { subject: 'MAP', mapKind: 'ASSET_USE' } as never))).status).toBeGreaterThanOrEqual(400);
        expect(await prisma.bibleElement.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);
        expect(await prisma.export.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);
        expect(await prisma.shareLink.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);
    });

    it('an export of a kind this version does not build is counted on the page and never listed', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        const row = await runInWorkspaceContext(ctx, (db) => db.export.create({ data: { workspaceId: ctx.workspaceId, bookId: game.id, kind: 'INK_SOURCE', options: {}, requestedById: ctx.userId } }));
        mockHeldUnknown.add('INK_SOURCE');
        try {
            const page = await getExportsPage(ctx, game.id);
            expect(page.exports).toEqual([]);
            expect(page.unknownKindExports).toBe(1);
            expect(await refusal(getExport(ctx, game.id, row.id))).toMatchObject({ status: 404, details: { reason: 'EXPORT_KIND_NOT_KNOWN' } });
            expect(await refusal(rebuildExport(ctx, game.id, row.id))).toMatchObject({ status: 409, details: { reason: 'EXPORT_KIND_NOT_KNOWN' } });
        } finally {
            mockHeldUnknown.clear();
        }
        // A version that builds the kind lists the same row.
        const page = await getExportsPage(ctx, game.id);
        expect([page.exports.map((e) => e.id), page.unknownKindExports]).toEqual([[row.id], 0]);
    });
});

describe('the interview', () => {
    const DEPS = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };

    it('refuses a session on such an entry before it writes, however it is named, and starts a whole-game one that never names it', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        await createElement(ctx, game.id, { kind: 'PREMISE', name: 'Premise' });
        const mara = await createElement(ctx, game.id, { kind: 'CHARACTER', name: 'Mara' });
        const screen = await putElement(ctx, game.id, UNSHIPPED, NAME, SUMMARY);
        const relation = await runInWorkspaceContext(ctx, (db) => db.bibleRelation.create({ data: { workspaceId: ctx.workspaceId, bookId: game.id, fromElementId: screen, toElementId: mara.id, type: 'related_to', symmetric: true }, select: { id: true } }));
        const refused = { status: 409, details: { reason: 'KIND_NOT_INTERVIEWABLE', kind: UNSHIPPED } };
        for (const input of [
            { scope: 'ELEMENT', elementId: screen },
            { scope: 'SELECTION', elementIds: [mara.id, screen] },
            { scope: 'SELECTION', relationIds: [relation.id] },
            { scope: 'BETWEEN', afterElementId: screen, beforeElementId: mara.id },
        ]) {
            expect(await refusal(startInterview(ctx, game.id, input, DEPS))).toMatchObject(refused);
        }
        expect((await refusal(startInterview(ctx, game.id, { scope: 'KIND', kind: UNSHIPPED }, DEPS))).status).toBe(400);
        expect(await prisma.interviewSession.count({ where: { bookId: game.id } })).toBe(0);

        const view = await startInterview(ctx, game.id, { scope: 'BOOK', depth: 1, detail: 1 }, DEPS);
        const stored = await prisma.interviewSession.findUniqueOrThrow({ where: { id: view.session.id }, include: { questions: { select: { elementId: true } } } });
        expect(stored.questions.length).toBeGreaterThan(0);
        expect(stored.questions.some((q) => q.elementId === screen)).toBe(false);
        expect(JSON.stringify(view)).not.toContain(NAME);
        expect(JSON.stringify(stored)).not.toContain(screen);
    });
});

describe('a fair share per kind', () => {
    it('a game’s 200 assets never crowd out five characters; what was cut is said by kind, in kind order', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        await runInWorkspaceContext(ctx, (db) => db.bibleElement.createMany({ data: Array.from({ length: 200 }, (_, i) => ({ workspaceId: ctx.workspaceId, bookId: game.id, kind: 'ASSET' as const, name: `Asset ${i}`, slug: `asset-${i}` })) }));
        const characters: string[] = [];
        for (let i = 0; i < 5; i++) characters.push((await createElement(ctx, game.id, { kind: 'CHARACTER', name: `Keeper ${i}` })).id);
        await createElement(ctx, game.id, { kind: 'PREMISE', name: 'Premise' });

        const read = await runInWorkspaceContext(ctx, (db) => BibleElementRepository.listFairByKind(db, ctx.workspaceId, game.id, STORED_KINDS as readonly BibleElementKind[], 60));
        expect(read.rows).toHaveLength(60);
        expect(read.truncated).toBe(true);
        expect(read.rows.filter((r) => r.kind === 'CHARACTER').map((r) => r.id)).toEqual(characters);
        expect(read.cut).toEqual([{ kind: 'ASSET', left: 146 }]);
        // Back in kind order: a game's kinds, then the premise, then the characters.
        expect([...new Set(read.rows.map((r) => r.kind))]).toEqual(['ASSET', 'PREMISE', 'CHARACTER']);

        // The whole-game session: all five are in every sixty it reads (over the kinds it may ask about).
        const fair = jest.spyOn(BibleElementRepository, 'listFairByKind');
        const view = await startInterview(ctx, game.id, { scope: 'BOOK', depth: 1, detail: 1 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const sixties = fair.mock.calls.flatMap((c, i) => (c[4] === 60 ? [fair.mock.results[i].value as ReturnType<typeof BibleElementRepository.listFairByKind>] : []));
        fair.mockRestore();
        expect(sixties.length).toBeGreaterThan(0);
        for (const read of sixties) expect((await read).rows.filter((r) => r.kind === 'CHARACTER').map((r) => r.id)).toEqual(characters);
        const names = await runInWorkspaceContext(ctx, (db) => bookNamesOf(db, ctx, game.id));
        expect(names.filter((x) => x.kind === 'CHARACTER')).toHaveLength(5);
        expect(view.session.scope).toBe('BOOK');
    });

    it('past the bound a kind is cut only once every other has had as many', async () => {
        const ctx = workspaceCtx(await createAccount());
        const game = await createBook(ctx, { title: 'A game', medium: 'GAME' });
        const many = (kind: BibleKind, count: number) => Array.from({ length: count }, (_, i) => ({ workspaceId: ctx.workspaceId, bookId: game.id, kind: kind as BibleElementKind, name: `${kind} ${i}`, slug: `${kind.toLowerCase()}-${i}` }));
        await runInWorkspaceContext(ctx, (db) => db.bibleElement.createMany({ data: [...many('PREMISE', 70), ...many('CHARACTER', 40), ...many('MOOD', 5)] }));
        const read = await runInWorkspaceContext(ctx, (db) => BibleElementRepository.listFairByKind(db, ctx.workspaceId, game.id, STORED_KINDS as readonly BibleElementKind[], 60));
        const count = (kind: string) => read.rows.filter((r) => r.kind === kind).length;
        expect(count('MOOD')).toBe(5);
        expect(count('PREMISE') + count('CHARACTER')).toBe(55);
        expect(Math.abs(count('PREMISE') - count('CHARACTER'))).toBeLessThanOrEqual(1);
        expect(read.cut.map((c) => c.kind)).toEqual(['PREMISE', 'CHARACTER']);
        expect(read.cut.reduce((s, c) => s + c.left, 0)).toBe(55);
    });

    it('a book’s reads are the first in kind order, then creation, as they were', async () => {
        const ctx = workspaceCtx(await createAccount());
        const book = await createBook(ctx, { title: 'A novel' });
        // Written out of kind order, so an order by creation alone would not pass.
        const made: Array<{ id: string; kind: BibleKind }> = [];
        for (const kind of ['MOOD', 'CHARACTER', 'PREMISE', 'CHARACTER', 'THEME', 'PLOT', 'MOOD'] as const) made.push({ id: (await createElement(ctx, book.id, { kind, name: `${kind} ${made.length}` })).id, kind });
        await runInWorkspaceContext(ctx, (db) => db.bibleElement.createMany({ data: Array.from({ length: 210 }, (_, i) => ({ workspaceId: ctx.workspaceId, bookId: book.id, kind: 'CHARACTER' as const, name: `Extra ${i}`, slug: `extra-${i}`, createdAt: new Date(Date.UTC(2030, 0, 1, 0, 0, i)) })) }));
        const expected = (take: number) => prisma.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "BibleElement" WHERE "bookId" = ${book.id}
            ORDER BY array_position(ARRAY['PREMISE','PLOT','PLOT_BEAT','CHARACTER','SETTING','THEME','MOOD','TEXTURE','STYLE','POV','WORLD_RULE','TIMELINE_EVENT','FACTION','OBJECT','RESEARCH','CUSTOM'], "kind"::text), "createdAt", "id" LIMIT ${take}`.then((r) => r.map((x) => x.id));
        const fair = jest.spyOn(BibleElementRepository, 'listFairByKind');
        const read = jest.spyOn(BibleElementRepository, 'listForInterview');
        try {
            await startInterview(ctx, book.id, { scope: 'BOOK', depth: 1, detail: 1 }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
            await getGapHuntPage(ctx, book.id);
            await listBookFacts(ctx, book.id);
            const names = await runInWorkspaceContext(ctx, (db) => bookNamesOf(db, ctx, book.id));
            const { sources } = await runInWorkspaceContext(ctx, (db) => readStressCanon(db, ctx, book.id));
            expect(fair).not.toHaveBeenCalled();
            expect(names.map((x) => x.id)).toEqual(await expected(200));
            expect(sources.elements.map((e) => e.id)).toEqual(await expected(80));
            // The interview's 60, the stress test's 80, the gap hunt's, the names' and the facts page's 200.
            const takes = new Set(read.mock.calls.map((c) => Math.floor(c[3].take / 10) * 10));
            expect([...takes].sort((a, b) => a - b)).toEqual(expect.arrayContaining([60, 80, 200]));
            for (const [i, call] of read.mock.calls.entries()) {
                const rows = await (read.mock.results[i].value as Promise<Array<{ id: string }>>);
                if (call[3].kind === undefined) expect(rows.map((r) => r.id)).toEqual(await expected(call[3].take));
            }
            const linking = await runInWorkspaceContext(ctx, (db) => BibleElementRepository.listNamesForLinking(db, ctx.workspaceId, book.id, 100));
            expect(linking.map((x) => x.id)).toEqual(await expected(100));
        } finally {
            fair.mockRestore();
            read.mockRestore();
        }
    });
});
