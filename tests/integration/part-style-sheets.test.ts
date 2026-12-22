/**
 * PART-SCOPED STYLE SHEETS (the owner's decision of 2026-12-03, the D37 addendum A), against a real PostgreSQL:
 *
 *   - SELECTION: a scene in a part a part sheet covers is checked under that sheet; every other scene under the
 *     whole-book sheet (the oldest whole-book one); a sheet no longer scoped to one part covers nothing;
 *   - REFUSAL: a part another sheet covers is refused at save (409 STYLE_PART_TAKEN, nothing written), as is a sheet
 *     not scoped to one part (409 STYLE_SHEET_NOT_PART_SCOPED) and a part that is not one of the book's live parts
 *     (404); the database's unique key refuses a second sheet for a part whoever writes;
 *   - THE CHECK reads the scene's own sheet, and the sheet's hash is keyed per sheet: a change to one part's sheet
 *     makes only that part's scenes OUTDATED, a change to the whole-book sheet only the others;
 *   - A DELETED PART keeps its link (5.H-a: restorable whole), cannot be claimed while deleted, and its sheet applies
 *     again when it is restored.
 */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { createChapter, createPart, createScene, deletePart, restorePart } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import { executeProseCheck } from '@/app-layer/usecases/prose-check-run';
import { getProseCheckSettings, getSceneProseChecks, setStyleSheetParts } from '@/app-layer/usecases/prose-checks';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

let ctx: ReturnType<typeof workspaceCtx>;
let account: Awaited<ReturnType<typeof createAccount>>;

beforeAll(async () => {
    account = await createAccount();
    ctx = workspaceCtx(account);
});

afterAll(async () => {
    await prisma.$disconnect();
});

const versions = new Map<string, number>();

async function sheet(bookId: string, name: string, scope: string, fields: Array<{ key: string; value: unknown }>): Promise<string> {
    const style = await createElement(ctx, bookId, { kind: 'STYLE', name, fields: [{ key: 'style_scope', value: scope }] });
    versions.set(style.id, fields.length > 0 ? (await updateElementFields(ctx, bookId, style.id, { fields, baseVersion: style.versionNumber })).versionNumber : style.versionNumber);
    return style.id;
}

async function editSheet(bookId: string, id: string, fields: Array<{ key: string; value: unknown }>): Promise<void> {
    const saved = await updateElementFields(ctx, bookId, id, { fields, baseVersion: versions.get(id)! });
    versions.set(id, saved.versionNumber);
}

/** A book with two parts, a scene in each; a whole-book sheet (past, American) and a part sheet (present, British). */
async function twoParts(title: string) {
    const bookId = (await createBook(ctx, { title })).id;
    const partA = (await createPart(ctx, bookId, { title: 'Part A' })).id;
    const partB = (await createPart(ctx, bookId, { title: 'Part B' })).id;
    const scene = async (partId: string, name: string) => {
        const chapter = (await createChapter(ctx, bookId, { partId, title: `In ${name}` })).id;
        const s = await createScene(ctx, bookId, { chapterId: chapter, title: name });
        await saveSceneText(ctx, bookId, s.id, { html: '<p>The colour faded. She walks home. She walked away.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
        return s.id;
    };
    const sceneA = await scene(partA, 'A');
    const sceneB = await scene(partB, 'B');
    const whole = await sheet(bookId, 'Whole book', 'whole_book', [
        { key: 'check_tense', value: 'past' },
        { key: 'check_spelling', value: 'american' },
    ]);
    const forA = await sheet(bookId, 'The letters', 'one_part', [
        { key: 'check_tense', value: 'present' },
        { key: 'check_spelling', value: 'british' },
    ]);
    return { bookId, partA, partB, sceneA, sceneB, whole, forA };
}

const findingsOf = async (bookId: string, sceneId: string) => (await getSceneProseChecks(ctx, bookId, sceneId)).findings.map((f) => [f.ruleId, f.matched]);

describe('which sheet a scene is checked under', () => {
    it('a scene in a covered part reads the part sheet; a scene elsewhere the whole-book sheet', async () => {
        const b = await twoParts('Two parts');
        const settings = await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partA] });
        expect(settings.partSheets).toEqual([{ elementId: b.forA, name: 'The letters', partIds: [b.partA], deletedParts: 0 }]);
        expect(settings.parts.map((p) => p.id).sort()).toEqual([b.partA, b.partB].sort());
        expect(settings.styleSheet?.elementId).toBe(b.whole);

        for (const s of [b.sceneA, b.sceneB]) expect((await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: s })).outcome).toBe('CHECKED');
        const a = await getSceneProseChecks(ctx, b.bookId, b.sceneA);
        expect(a.styleSheetElementId).toBe(b.forA);
        // Present tense, British spelling: "walked" is the slip, "walks" and "colour" are right.
        expect(a.findings.filter((f) => f.ruleId === 'tense-slip').map((f) => f.matched)).toEqual(['walked']);
        expect(a.findings.filter((f) => f.ruleId === 'spelling-variant')).toEqual([]);
        const other = await getSceneProseChecks(ctx, b.bookId, b.sceneB);
        expect(other.styleSheetElementId).toBe(b.whole);
        expect(other.findings.map((f) => [f.ruleId, f.matched])).toEqual(expect.arrayContaining([['spelling-variant', 'colour']]));
        expect(other.findings.filter((f) => f.ruleId === 'tense-slip').map((f) => f.matched)).toEqual(['walks']);
    });

    it('a change to one part’s sheet re-checks only that part’s scenes; a change to the whole-book sheet only the others', async () => {
        const b = await twoParts('Re-check scope');
        await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partA] });
        for (const s of [b.sceneA, b.sceneB]) await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: s });
        const status = async () => [(await getSceneProseChecks(ctx, b.bookId, b.sceneA)).status, (await getSceneProseChecks(ctx, b.bookId, b.sceneB)).status];
        expect(await status()).toEqual(['CHECKED', 'CHECKED']);

        await editSheet(b.bookId, b.forA, [{ key: 'avoided_words', value: ['home'] }]);
        expect(await status()).toEqual(['OUTDATED', 'CHECKED']);
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: b.sceneA });
        expect(await findingsOf(b.bookId, b.sceneA)).toEqual(expect.arrayContaining([['banned-words', 'home']]));
        expect(await status()).toEqual(['CHECKED', 'CHECKED']);

        await editSheet(b.bookId, b.whole, [{ key: 'avoided_words', value: ['faded'] }]);
        expect(await status()).toEqual(['CHECKED', 'OUTDATED']);

        // Uncovering the part moves its scene to the whole-book sheet: OUTDATED, and the next check reads that sheet.
        await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [] });
        expect((await getSceneProseChecks(ctx, b.bookId, b.sceneA)).status).toBe('OUTDATED');
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: b.sceneA });
        expect((await getSceneProseChecks(ctx, b.bookId, b.sceneA)).styleSheetElementId).toBe(b.whole);
    });

    it('a sheet no longer scoped to one part covers nothing (its links are not read)', async () => {
        const b = await twoParts('Scope moved');
        await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partA] });
        await editSheet(b.bookId, b.forA, [{ key: 'style_scope', value: 'one_viewpoint' }]);
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: b.sceneA });
        expect((await getSceneProseChecks(ctx, b.bookId, b.sceneA)).styleSheetElementId).toBe(b.whole);
        expect((await getProseCheckSettings(ctx, b.bookId)).partSheets).toEqual([]);
    });
});

describe('what a save refuses', () => {
    it('a part another sheet covers: 409 STYLE_PART_TAKEN, and nothing written', async () => {
        const b = await twoParts('Taken');
        const second = await sheet(b.bookId, 'The diary', 'one_part', [{ key: 'check_tense', value: 'present' }]);
        await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partA] });
        await expect(setStyleSheetParts(ctx, b.bookId, second, { partIds: [b.partB, b.partA] })).rejects.toMatchObject({ status: 409, details: { reason: 'STYLE_PART_TAKEN', partIds: [b.partA] } });
        const after = await getProseCheckSettings(ctx, b.bookId);
        expect(after.partSheets.map((p) => [p.elementId, p.partIds])).toEqual([
            [b.forA, [b.partA]],
            [second, []],
        ]);
        // The other part is free: that save stands.
        expect((await setStyleSheetParts(ctx, b.bookId, second, { partIds: [b.partB] })).partSheets.find((p) => p.elementId === second)?.partIds).toEqual([b.partB]);
    });

    it('a part held only by a sheet re-scoped since is free to another part sheet: the stale link is released (A-55)', async () => {
        const b = await twoParts('Re-scoped');
        await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partA, b.partB] });
        // The sheet's span moved to the whole book: it covers nothing now, and no page lists it as covering a part.
        await editSheet(b.bookId, b.forA, [{ key: 'style_scope', value: 'whole_book' }]);
        expect((await getProseCheckSettings(ctx, b.bookId)).partSheets).toEqual([]);
        const second = await sheet(b.bookId, 'The diary', 'one_part', [{ key: 'check_tense', value: 'present' }]);
        const saved = await setStyleSheetParts(ctx, b.bookId, second, { partIds: [b.partA] });
        expect(saved.partSheets.map((p) => [p.elementId, p.partIds])).toEqual([[second, [b.partA]]]);
        // Only the part asked for was released: the re-scoped sheet keeps its other link, should it be scoped back.
        const rows = await prisma.styleSheetPart.findMany({ where: { bookId: b.bookId }, select: { styleElementId: true, partId: true } });
        expect(rows.map((r) => [r.styleElementId, r.partId]).sort()).toEqual([[b.forA, b.partB], [second, b.partA]].sort());
        const audit = await prisma.auditLog.findFirst({ where: { workspaceId: ctx.workspaceId, action: 'STYLE_SHEET_PARTS_CHANGED', entityId: second }, select: { detailsJson: true } });
        expect(audit?.detailsJson).toMatchObject({ added: 1, released: 1 });
        // A sheet still scoped to one part keeps its parts: asking for one of them is refused as before.
        await expect(setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partA] })).rejects.toMatchObject({ status: 409, details: { reason: 'STYLE_SHEET_NOT_PART_SCOPED' } });
        const third = await sheet(b.bookId, 'The log', 'one_part', []);
        await expect(setStyleSheetParts(ctx, b.bookId, third, { partIds: [b.partA] })).rejects.toMatchObject({ status: 409, details: { reason: 'STYLE_PART_TAKEN', partIds: [b.partA] } });
    });

    it('the database refuses a second sheet for a part, whoever writes', async () => {
        const b = await twoParts('Unique');
        const second = await sheet(b.bookId, 'The diary', 'one_part', []);
        await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partA] });
        await expect(
            runInWorkspaceContext(ctx, (db) => db.styleSheetPart.create({ data: { workspaceId: ctx.workspaceId, bookId: b.bookId, styleElementId: second, partId: b.partA } })),
        ).rejects.toThrow();
    });

    it('a sheet not scoped to one part (409), a part not of the book or not live (404), an element that is not a STYLE entry (404)', async () => {
        const b = await twoParts('Refusals');
        await expect(setStyleSheetParts(ctx, b.bookId, b.whole, { partIds: [b.partA] })).rejects.toMatchObject({ status: 409, details: { reason: 'STYLE_SHEET_NOT_PART_SCOPED' } });
        const elsewhere = await twoParts('Another book');
        await expect(setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [elsewhere.partA] })).rejects.toMatchObject({ status: 404 });
        await expect(setStyleSheetParts(ctx, b.bookId, elsewhere.forA, { partIds: [] })).rejects.toMatchObject({ status: 404 });
        const character = await createElement(ctx, b.bookId, { kind: 'CHARACTER', name: 'Wren' });
        await expect(setStyleSheetParts(ctx, b.bookId, character.id, { partIds: [] })).rejects.toMatchObject({ status: 404 });
        await expect(setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: 'all' })).rejects.toMatchObject({ status: 400, details: { reason: 'INVALID_PARTS' } });
        expect((await getProseCheckSettings(ctx, b.bookId)).partSheets[0].partIds).toEqual([]);
    });

    it('a reader cannot change the parts a sheet covers', async () => {
        const b = await twoParts('Reader');
        await expect(setStyleSheetParts(workspaceCtx(account, 'READER'), b.bookId, b.forA, { partIds: [b.partA] })).rejects.toMatchObject({ status: 403 });
        expect((await getProseCheckSettings(ctx, b.bookId)).partSheets[0].partIds).toEqual([]);
    });
});

describe('a deleted part', () => {
    it('keeps its link, cannot be claimed while deleted, and its sheet applies again when it is restored', async () => {
        const b = await twoParts('Deleted part');
        const second = await sheet(b.bookId, 'The diary', 'one_part', []);
        await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partA] });
        await deletePart(ctx, b.bookId, b.partA, 1);
        const deleted = await getProseCheckSettings(ctx, b.bookId);
        expect(deleted.parts.map((p) => p.id)).toEqual([b.partB]);
        expect(deleted.partSheets.find((p) => p.elementId === b.forA)).toMatchObject({ partIds: [], deletedParts: 1 });
        // Not a live part: nobody claims it meanwhile, and a save of the sheet's live parts keeps the deleted one's link.
        await expect(setStyleSheetParts(ctx, b.bookId, second, { partIds: [b.partA] })).rejects.toMatchObject({ status: 404 });
        await setStyleSheetParts(ctx, b.bookId, b.forA, { partIds: [b.partB] });
        await restorePart(ctx, b.bookId, b.partA);
        const restored = await getProseCheckSettings(ctx, b.bookId);
        expect(restored.partSheets.find((p) => p.elementId === b.forA)?.partIds.sort()).toEqual([b.partA, b.partB].sort());
        await executeProseCheck({ workspaceId: ctx.workspaceId, sceneId: b.sceneA });
        expect((await getSceneProseChecks(ctx, b.bookId, b.sceneA)).styleSheetElementId).toBe(b.forA);
    });
});
