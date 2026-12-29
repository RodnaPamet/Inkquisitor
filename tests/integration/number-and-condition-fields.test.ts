/**
 * The two game field types against a real database (12.3, D74): a `number` and a `condition`, on an entry and on a
 * relation, through every place a stored value goes — the save and its version, a restore, the bundle out and in, the PDF,
 * word search, a share link and the fact layer's text — with templates that live in the tests.
 *
 *   - a figure on a relation is in the VERSION its save wrote (the history lost it silently before format 2);
 *   - 0 is a figure and an empty box is none;
 *   - a condition names entries by id: a rename changes how it reads and no stored byte; a deleted entry leaves it broken
 *     on every page, and nothing words it as met;
 *   - what may not be stored is refused by code, another project's entry as an unknown one.
 */
jest.mock('@/lib/bible/templates/setting.json', () => jest.requireActual('../helpers/number-and-condition-templates').levelTemplate());
jest.mock('@/lib/bible/condition-kinds', () => jest.requireActual('../helpers/number-and-condition-templates').storyConditionKinds());

import { createElement, deleteElement, getElement, updateElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { exportBibleBundle, exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { importBibleBundle, type ImportDeps } from '@/app-layer/usecases/bible-import';
import { addRelation, getRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { getVersion, restoreVersion } from '@/app-layer/usecases/bible-versions';
import { searchBook } from '@/app-layer/usecases/book-search';
import { createBook } from '@/app-layer/usecases/books';
import { storedTextOf } from '@/app-layer/usecases/interview-state';
import { readBookText } from '@/app-layer/usecases/research-common';
import { createShareLink, openShareLink } from '@/app-layer/usecases/share-links';
import { renderElementEntry } from '@/lib/facts/entry-text';
import type { EntryNames } from '@/lib/bible/condition';
import { NO_ENTRY_NAMES } from '@/lib/bible/value-text';
import { parseRelationSnapshot } from '@/lib/bible/relation-snapshot';
import { outgoingTextRefusal } from '@/lib/research/query-egress';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { BUNDLE_ZIP_LIMITS } from '@/app-layer/schemas/bible-transfer';
import { AppError } from '@/lib/errors/types';
import { readZip, writeZip } from '@/lib/archive/zip';
import { pdfText } from '../helpers/pdf-text';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const clean: ImportDeps = { scan: async () => ({ status: 'CLEAN', engine: 'test', durationMs: 0 }) };

let ctx: ReturnType<typeof workspaceCtx>;
beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
});

interface World {
    bookId: string;
    hook: string;
    lamp: string;
    rope: string;
    quarry: string;
    gate: string;
}

async function world(title = 'Quarry'): Promise<World> {
    const bookId = (await createBook(ctx, { title })).id;
    const make = async (kind: string, name: string) => (await createElement(ctx, bookId, { kind, name })).id;
    return { bookId, hook: await make('OBJECT', 'Grapple Hook'), lamp: await make('OBJECT', 'Lamp'), rope: await make('OBJECT', 'Rope'), quarry: await make('SETTING', 'Quarry'), gate: await make('SETTING', 'Gatehouse') };
}

const has = (id: string, atLeast = 1) => ({ is: 'HAS', id, atLeast });
const hookOrBoth = (w: World) => ({ any: [has(w.hook), { all: [has(w.lamp), has(w.rope)] }] });
const save = async (w: World, id: string, fields: unknown[]) => updateElementFields(ctx, w.bookId, id, { fields, baseVersion: (await getElement(ctx, w.bookId, id)).versionNumber });
const fieldOf = async (w: World, id: string, key: string) => (await getElement(ctx, w.bookId, id)).fields.find((f) => f.key === key)?.value ?? null;
const refusals = async (run: Promise<unknown>) => {
    const err = await run.then(
        () => null,
        (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    return (err as AppError).details;
};
const stored = (elementId: string) => runInWorkspaceContext(ctx, (db) => db.bibleField.findMany({ where: { elementId, key: 'entry_needs' }, select: { value: true } }));

describe('a number', () => {
    it('on a relation: saved, read back FROM ITS VERSION, and restorable from it', async () => {
        const w = await world();
        const r = await addRelation(ctx, w.bookId, { fromElementId: w.quarry, toElementId: w.gate, type: 'leads_to' });
        const saved = await saveRelationFields(ctx, w.bookId, r.id, { baseVersion: 1, fields: [{ key: 'way', value: 'A rope bridge' }, { key: 'distance', value: 12.5 }] });
        expect(saved.fields.map((f) => f.value)).toEqual(['A rope bridge', 12.5, null]);
        const versions = await runInWorkspaceContext(ctx, (db) => db.bibleRelationVersion.findMany({ where: { relationId: r.id }, orderBy: { versionNumber: 'asc' }, select: { snapshot: true } }));
        // Version 1 holds no figure: format 1, as every relation's history was. Version 2 holds one, and says so.
        expect(JSON.parse(versions[0].snapshot).format).toBe(1);
        const second = parseRelationSnapshot(versions[1].snapshot);
        expect(second).toMatchObject({ format: 2, fields: [{ key: 'way', value: 'A rope bridge' }, { key: 'distance', value: 12.5 }] });
        // Taken away, then put back from what its own version recorded.
        await saveRelationFields(ctx, w.bookId, r.id, { baseVersion: 2, fields: [{ key: 'distance', value: null }] });
        const back = await saveRelationFields(ctx, w.bookId, r.id, { baseVersion: 3, fields: second.fields.map(({ key, value }) => ({ key, value })) });
        expect(back.fields.find((f) => f.field.key === 'distance')?.value).toBe(12.5);
    });

    it('0 is stored as 0 and an empty box as nothing; an entry restores to either', async () => {
        const w = await world();
        await save(w, w.quarry, [{ key: 'play_minutes', value: 0 }]);
        expect(await fieldOf(w, w.quarry, 'play_minutes')).toBe(0);
        await save(w, w.quarry, [{ key: 'play_minutes', value: null }]);
        expect(await fieldOf(w, w.quarry, 'play_minutes')).toBeNull();
        await restoreVersion(ctx, w.bookId, w.quarry, 2, { baseVersion: 3 });
        expect(await fieldOf(w, w.quarry, 'play_minutes')).toBe(0);
        // A plain figure needs no new snapshot format.
        expect((await getVersion(ctx, w.bookId, w.quarry, 4)).snapshot.format).toBe(1);
    });

    it('is refused by code, never rounded, clamped or guessed', async () => {
        const w = await world();
        const refused = async (key: string, value: unknown) => (await refusals(save(w, w.quarry, [{ key, value }])) as { fields: Array<{ reason: string }> }).fields[0].reason;
        expect(await refused('walk_speed', 1.2345)).toBe('TOO_MANY_DECIMALS');
        expect(await refused('play_minutes', 601)).toBe('OUT_OF_RANGE');
        expect(await refused('play_minutes', '12')).toBe('NOT_A_NUMBER');
        expect(await fieldOf(w, w.quarry, 'walk_speed')).toBeNull();
    });
});

describe('a condition', () => {
    it('is saved, read from its version, restored, and equal to itself (a save of the same one writes nothing)', async () => {
        const w = await world();
        const saved = await save(w, w.quarry, [{ key: 'entry_needs', value: hookOrBoth(w) }]);
        expect(saved.versionNumber).toBe(2);
        expect((await save(w, w.quarry, [{ key: 'entry_needs', value: { any: [{ atLeast: 1, id: w.hook, is: 'HAS' }, { all: [has(w.lamp), has(w.rope)] }] } }])).versionNumber).toBe(2);
        const version = await getVersion(ctx, w.bookId, w.quarry, 2);
        expect(version.snapshot).toMatchObject({ format: 2, fields: [{ key: 'entry_needs', value: hookOrBoth(w) }] });
        expect(version.conditionEntries?.map((e) => e.name).sort()).toEqual(['Grapple Hook', 'Lamp', 'Rope']);
        await save(w, w.quarry, [{ key: 'entry_needs', value: null }]);
        await restoreVersion(ctx, w.bookId, w.quarry, 2, { baseVersion: 3 });
        expect(await fieldOf(w, w.quarry, 'entry_needs')).toEqual(hookOrBoth(w));
    });

    it('goes out in a bundle as slugs and comes back as ids, a bundle of its own equal to the first', async () => {
        const w = await world('Out');
        await save(w, w.quarry, [{ key: 'entry_needs', value: hookOrBoth(w) }, { key: 'play_minutes', value: 0 }]);
        const door = await addRelation(ctx, w.bookId, { fromElementId: w.gate, toElementId: w.quarry, type: 'leads_to' });
        await saveRelationFields(ctx, w.bookId, door.id, { baseVersion: 1, fields: [{ key: 'needs', value: has(w.rope, 3) }, { key: 'distance', value: 40 }] });
        const out = await exportBibleBundle(ctx, w.bookId);
        const files = [...readZip(out.bytes, BUNDLE_ZIP_LIMITS).values()].map((b) => Buffer.from(b).toString('utf8')).join('\n');
        for (const id of [w.hook, w.lamp, w.rope, w.quarry]) expect(files).not.toContain(id);
        expect(files).toContain('Grapple Hook, or both Lamp and Rope');
        expect(files).toContain('play_minutes: 0');

        const target = (await createBook(ctx, { title: 'In' })).id;
        await importBibleBundle(ctx, target, out.bytes, { bookDetails: 'apply' }, clean);
        const again = await exportBibleBundle(ctx, target);
        expect(Buffer.from(again.bytes).equals(Buffer.from(out.bytes))).toBe(true);
        // And a second import of the same file finds nothing to change.
        const report = await importBibleBundle(ctx, target, out.bytes, {}, clean);
        expect(report.elements).toMatchObject({ created: 0, updated: 0 });
    });

    it('a slug in a bundle that names nothing is one more line of the refusal, and nothing is written', async () => {
        const w = await world('Out again');
        await save(w, w.quarry, [{ key: 'entry_needs', value: hookOrBoth(w) }]);
        const door = await addRelation(ctx, w.bookId, { fromElementId: w.quarry, toElementId: w.gate, type: 'leads_to' });
        await saveRelationFields(ctx, w.bookId, door.id, { baseVersion: 1, fields: [{ key: 'needs', value: has(w.rope) }] });
        const files = readZip((await exportBibleBundle(ctx, w.bookId)).bytes, BUNDLE_ZIP_LIMITS);
        const spoilt = new Map([...files].map(([path, bytes]) => [path, Buffer.from(bytes).toString('utf8').replace(/to: rope$/gm, 'to: nowhere').replace(/^play_minutes:.*$/gm, '')] as const));
        const target = (await createBook(ctx, { title: 'Refused' })).id;
        const details = (await refusals(importBibleBundle(ctx, target, writeZip(spoilt), {}, clean))) as { reason: string; problems: Array<{ path: string; reason: string; key?: string }> };
        expect(details.reason).toBe('BUNDLE_REFUSED');
        const lines = details.problems.filter((p) => p.reason === 'CONDITION_UNKNOWN_ELEMENT');
        // The entry's condition and the door's, each named.
        expect(lines).toHaveLength(2);
        expect(lines.every((p) => p.path === 'setting/quarry.md')).toBe(true);
        expect(await runInWorkspaceContext(ctx, (db) => db.bibleElement.count({ where: { bookId: target } }))).toBe(0);
    });

    it('a relation’s figure and condition in a bundle are held to their type as an entry’s are: text that is exactly a number is one, any other text is named', async () => {
        const w = await world('Doors');
        const door = await addRelation(ctx, w.bookId, { fromElementId: w.quarry, toElementId: w.gate, type: 'leads_to' });
        await saveRelationFields(ctx, w.bookId, door.id, { baseVersion: 1, fields: [{ key: 'distance', value: 40 }, { key: 'way', value: 'A bridge' }] });
        const files = readZip((await exportBibleBundle(ctx, w.bookId)).bytes, BUNDLE_ZIP_LIMITS);
        const written = (distance: string) => writeZip(new Map([...files].map(([path, bytes]) => [path, Buffer.from(bytes).toString('utf8').replace(/^(\s+)distance: 40$/m, `$1distance: ${distance}`)] as const)));
        const target = (await createBook(ctx, { title: 'In' })).id;
        await importBibleBundle(ctx, target, written('"40"'), {}, clean);
        const rows = await runInWorkspaceContext(ctx, (db) => db.bibleRelationField.findMany({ where: { relation: { bookId: target } }, orderBy: { key: 'asc' }, select: { key: true, value: true } }));
        expect(rows).toEqual([{ key: 'distance', value: '40' }, { key: 'way', value: '"A bridge"' }]);
        const other = (await createBook(ctx, { title: 'Refused' })).id;
        const problems = async (distance: string) => ((await refusals(importBibleBundle(ctx, other, written(distance), {}, clean))) as { problems: unknown[] }).problems;
        expect(await problems('about forty')).toEqual([{ path: 'setting/quarry.md', reason: 'FIELD_TYPE_CHANGED', key: 'relations.0.fields.distance' }]);
        expect(await problems('40\n      needs: The Lamp')).toEqual([{ path: 'setting/quarry.md', reason: 'FIELD_TYPE_CHANGED', key: 'relations.0.fields.needs' }]);
    });

    it('is refused by code: an unknown or another project’s entry, a kind that cannot be had, too many of what is not counted', async () => {
        const w = await world();
        const other = await world('Other');
        const refused = async (value: unknown) => (await refusals(save(w, w.quarry, [{ key: 'entry_needs', value }])) as { fields: Array<{ key: string; reason: string }> }).fields;
        expect(await refused(has(other.hook))).toEqual([{ key: 'entry_needs', reason: 'CONDITION_UNKNOWN_ELEMENT' }]);
        expect(await refused(has(w.gate))).toEqual([{ key: 'entry_needs', reason: 'CONDITION_KIND' }]);
        expect(await refused({ is: 'REACHED', id: w.gate, atLeast: 2 })).toEqual([{ key: 'entry_needs', reason: 'CONDITION_KIND' }]);
        expect(await refused({ all: [] })).toEqual([{ key: 'entry_needs', reason: 'CONDITION_SHAPE' }]);
        expect(await fieldOf(w, w.quarry, 'entry_needs')).toBeNull();
        // The same rules on a relation, and at creation.
        const r = await addRelation(ctx, w.bookId, { fromElementId: w.quarry, toElementId: w.gate, type: 'leads_to' });
        expect(await refusals(saveRelationFields(ctx, w.bookId, r.id, { baseVersion: 1, fields: [{ key: 'needs', value: has(other.hook) }] }))).toMatchObject({ fields: [{ key: 'needs', reason: 'CONDITION_UNKNOWN_ELEMENT' }] });
        expect(await refusals(createElement(ctx, w.bookId, { kind: 'SETTING', name: 'New', fields: [{ key: 'entry_needs', value: has(w.gate) }] }))).toMatchObject({ fields: [{ key: 'entry_needs', reason: 'CONDITION_KIND' }] });
    });

    it('a rename changes how it reads and no stored byte', async () => {
        const w = await world();
        await save(w, w.quarry, [{ key: 'entry_needs', value: hookOrBoth(w) }]);
        const before = await stored(w.quarry);
        const versionBefore = (await getElement(ctx, w.bookId, w.quarry)).versionNumber;
        await updateElement(ctx, w.bookId, w.hook, { name: 'Iron Hook', baseVersion: 1 });
        expect(await stored(w.quarry)).toEqual(before);
        const view = await getElement(ctx, w.bookId, w.quarry);
        expect(view.versionNumber).toBe(versionBefore);
        expect(view.conditionEntries?.find((e) => e.id === w.hook)?.name).toBe('Iron Hook');
        expect((await searchBook(ctx, w.bookId, { q: '"Iron Hook, or both Lamp and Rope"' })).hits.map((h) => h.name)).toContain('Quarry');
    });
});

describe('deleting an entry a condition names', () => {
    it('breaks it everywhere, keeps every byte of it, and no reader words it as met', async () => {
        const w = await world();
        await save(w, w.quarry, [{ key: 'entry_needs', value: hookOrBoth(w) }]);
        const door = await addRelation(ctx, w.bookId, { fromElementId: w.gate, toElementId: w.quarry, type: 'leads_to' });
        await saveRelationFields(ctx, w.bookId, door.id, { baseVersion: 1, fields: [{ key: 'needs', value: has(w.lamp) }] });
        const link = await createShareLink(ctx, w.bookId, { subject: 'BIBLE', includeRelationNotes: true });
        const before = await stored(w.quarry);
        await deleteElement(ctx, w.bookId, w.lamp);
        expect(await stored(w.quarry)).toEqual(before);

        const words = 'Grapple Hook, or both something that was deleted and Rope';
        const view = await getElement(ctx, w.bookId, w.quarry);
        expect(view.conditionEntries?.map((e) => e.id).sort()).toEqual([w.hook, w.rope].sort());
        const relation = await getRelation(ctx, w.bookId, door.id);
        expect(relation.conditionEntries).toEqual([]);
        // The version reads the same way, with what stands now.
        expect((await getVersion(ctx, w.bookId, w.quarry, 2)).conditionEntries?.map((e) => e.id).sort()).toEqual([w.hook, w.rope].sort());

        const pdf = (await pdfText((await exportBiblePdf(ctx, w.bookId)).bytes)).replace(/\s+/g, ' ');
        expect(pdf).toContain(words);
        const files = [...readZip((await exportBibleBundle(ctx, w.bookId)).bytes, BUNDLE_ZIP_LIMITS).values()].map((b) => Buffer.from(b).toString('utf8')).join('\n');
        expect(files).toContain(words);
        expect((await searchBook(ctx, w.bookId, { q: '"something that was deleted"' })).hits.map((h) => h.name)).toContain('Quarry');

        const token = new URL(link.url).hash.slice('#t='.length);
        const shared = JSON.stringify(await openShareLink('test-request', token));
        expect(shared).toContain(words);
        for (const id of [w.hook, w.rope, w.lamp]) expect(shared).not.toContain(id);

        // Kept through a restore and through a save that already held it; a new one may not be added.
        const current = (await getElement(ctx, w.bookId, w.quarry)).versionNumber;
        const kept = await save(w, w.quarry, [{ key: 'entry_needs', value: { any: [has(w.hook), { all: [has(w.lamp), has(w.rope, 2)] }] } }]);
        expect(kept.versionNumber).toBe(current + 1);
        expect(await refusals(save(w, w.gate, [{ key: 'entry_needs', value: has(w.lamp) }]))).toMatchObject({ fields: [{ reason: 'CONDITION_UNKNOWN_ELEMENT' }] });
        await save(w, w.quarry, [{ key: 'entry_needs', value: null }]);
        await restoreVersion(ctx, w.bookId, w.quarry, 2, { baseVersion: current + 2 });
        expect(await fieldOf(w, w.quarry, 'entry_needs')).toEqual(hookOrBoth(w));
    });

    it('an export of it imports back, broken still, and a second import changes nothing', async () => {
        const w = await world();
        await save(w, w.quarry, [{ key: 'entry_needs', value: hookOrBoth(w) }]);
        await deleteElement(ctx, w.bookId, w.lamp);
        const out = await exportBibleBundle(ctx, w.bookId);
        const target = (await createBook(ctx, { title: 'Broken in' })).id;
        await importBibleBundle(ctx, target, out.bytes, { bookDetails: 'apply' }, clean);
        expect(Buffer.from((await exportBibleBundle(ctx, target)).bytes).equals(Buffer.from(out.bytes))).toBe(true);
        // Into the project it came from: the stored condition stands, ids and all.
        const before = await stored(w.quarry);
        expect((await importBibleBundle(ctx, w.bookId, out.bytes, {}, clean)).elements).toMatchObject({ created: 0, updated: 0 });
        expect(await stored(w.quarry)).toEqual(before);
    });
});

describe('what a model is told', () => {
    it('an interview’s stored values and the research index hold the figure with its unit and the sentence, never an id', async () => {
        const w = await world();
        await save(w, w.quarry, [{ key: 'play_minutes', value: 0 }, { key: 'entry_needs', value: hookOrBoth(w) }]);
        const door = await addRelation(ctx, w.bookId, { fromElementId: w.gate, toElementId: w.quarry, type: 'leads_to' });
        await saveRelationFields(ctx, w.bookId, door.id, { baseVersion: 1, fields: [{ key: 'distance', value: 40 }] });
        const stored = await runInWorkspaceContext(ctx, (db) => storedTextOf(db, ctx, w.bookId, [{ id: w.quarry, kind: 'SETTING' }]));
        expect(Object.fromEntries(stored.get(w.quarry)!)).toEqual({ play_minutes: '0 minutes', entry_needs: 'Grapple Hook, or both Lamp and Rope' });
        const read = await runInWorkspaceContext(ctx, (db) => readBookText(db, ctx, w.bookId));
        // A brief that quotes the condition as its page words it quotes the project.
        expect(outgoingTextRefusal('Which quarries need a Grapple Hook, or both Lamp and Rope, to enter?', read.index)).not.toBeNull();
        expect(outgoingTextRefusal('Which quarries were worked by hand in winter?', read.index)).toBeNull();
    });
});

describe('what a page is told', () => {
    it('a relation with a condition says what its links open; an entry with none sends no more than before', async () => {
        const w = await world();
        const door = await addRelation(ctx, w.bookId, { fromElementId: w.gate, toElementId: w.quarry, type: 'leads_to' });
        await addRelation(ctx, w.bookId, { fromElementId: w.quarry, toElementId: w.hook, type: 'opened_by' });
        expect((await getRelation(ctx, w.bookId, door.id)).opening).toEqual([{ type: 'opened_by', fromElementId: w.quarry, toElementId: w.hook }]);
        const plain = await getElement(ctx, w.bookId, w.gate);
        expect(plain).not.toHaveProperty('conditionEntries');
        const opens = await addRelation(ctx, w.bookId, { fromElementId: w.quarry, toElementId: w.lamp, type: 'opened_by' });
        const view = await getRelation(ctx, w.bookId, opens.id);
        expect(view).not.toHaveProperty('opening');
        expect(view).not.toHaveProperty('conditionEntries');
    });

    it('the fact layer reads the figure with its unit and the condition as its sentence', async () => {
        const w = await world();
        await save(w, w.quarry, [{ key: 'play_minutes', value: 12 }, { key: 'entry_needs', value: hookOrBoth(w) }]);
        const { snapshot } = await getVersion(ctx, w.bookId, w.quarry, 2);
        const names = new Map([[w.hook, 'Grapple Hook'], [w.lamp, 'Lamp'], [w.rope, 'Rope']]);
        const textOf = (n: EntryNames) => renderElementEntry(snapshot, n).body.map((b) => b.text).join('\n');
        const text = textOf(names);
        expect(text).toContain('12 minutes');
        expect(text).toContain('Grapple Hook, or both Lamp and Rope');
        expect(textOf(NO_ENTRY_NAMES)).not.toContain(w.hook);
    });
});
