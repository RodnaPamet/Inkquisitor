/**
 * A share link decrypts a bounded number of stored field bytes, measured before any field is read (audit A-115).
 * The link is public, and a book's fields may each hold 100,000 characters: the shared bible read up to 500
 * elements' fields, and the relations' for a link with notes, with no byte bound. Past the budget the rest is cut,
 * and the view says it was (`truncated`, `relationsTruncated`, `relationNotesTruncated`).
 *
 * The real budget is megabytes; this file shrinks it (and only it) so a small book crosses it.
 */
jest.mock('@/lib/collaboration/vocabulary', () => ({ ...jest.requireActual('@/lib/collaboration/vocabulary') }));

import { prisma } from '@/lib/db';
import { BibleFieldRepository, BibleRelationFieldRepository } from '@/app-layer/repositories/bible.repository';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { addRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';
import { createShareLink, openShareLink } from '@/app-layer/usecases/share-links';
import { saveStoryMap } from '@/app-layer/usecases/story-maps';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

type Vocabulary = typeof import('@/lib/collaboration/vocabulary');
const vocabulary = jest.requireMock<Vocabulary>('@/lib/collaboration/vocabulary');
const realBudget = vocabulary.SHARE_FIELD_BYTES_MAX;
const realRelationsMax = vocabulary.SHARE_RELATIONS_MAX;

afterAll(() => prisma.$disconnect());
afterEach(() => {
    Object.assign(vocabulary, { SHARE_FIELD_BYTES_MAX: realBudget, SHARE_RELATIONS_MAX: realRelationsMax });
    jest.restoreAllMocks();
});

const tokenOf = (link: string) => link.split('#t=')[1];
/** A stored value's size, as the database answers it (the ciphertext's, never decrypted). */
const storedBytes = async (sql: TemplateStringsArray, ...values: unknown[]) => Number((await prisma.$queryRaw<Array<{ bytes: number }>>(sql, ...values))[0].bytes);
const prose = (n: number) => `<p>${'Words of the long account. '.repeat(Math.ceil(n / 27)).slice(0, n)}</p>`;

it('cuts the shared bible’s elements at the field budget, reading no field of an element past it', async () => {
    const owner = workspaceCtx(await createAccount());
    const bookId = (await createBook(owner, { title: 'Budgeted' })).id;
    const made = [];
    for (const name of ['Ada', 'Bea', 'Cal']) made.push(await createElement(owner, bookId, { kind: 'CHARACTER', name, fields: [{ key: 'speaking_voice', value: prose(3_000) }] }));
    const { url } = await createShareLink(owner, bookId, { subject: 'BIBLE' });

    const whole = await openShareLink('anon', tokenOf(url));
    if (whole.subject !== 'BIBLE') throw new Error('expected the bible');
    expect([whole.elements.map((e) => e.name), whole.truncated]).toEqual([['Ada', 'Bea', 'Cal'], false]);

    // Room for one element's fields and not two.
    const one = await storedBytes`SELECT octet_length("value")::float8 AS "bytes" FROM "BibleField" WHERE "elementId" = ${made[0].id}`;
    Object.assign(vocabulary, { SHARE_FIELD_BYTES_MAX: one + 10 });
    const read = jest.spyOn(BibleFieldRepository, 'listForElements');
    const cut = await openShareLink('anon', tokenOf(url));
    if (cut.subject !== 'BIBLE') throw new Error('expected the bible');
    expect([cut.elements.map((e) => e.name), cut.truncated]).toEqual([['Ada'], true]);
    expect(cut.elements[0].fields).toEqual([expect.objectContaining({ text: expect.stringContaining('Words of the long account.') })]);
    expect(read.mock.calls.map((c) => c[2])).toEqual([[made[0].id]]);
});

it('cuts the relations a link with notes shows at the budget, on the bible and on a map, and says so', async () => {
    const owner = workspaceCtx(await createAccount());
    const bookId = (await createBook(owner, { title: 'Related' })).id;
    const ids: string[] = [];
    for (const name of ['Ada', 'Bea', 'Cal']) ids.push((await createElement(owner, bookId, { kind: 'CHARACTER', name })).id);
    const relations = [];
    for (const [from, to] of [
        [ids[0], ids[1]],
        [ids[1], ids[2]],
    ]) {
        const r = await addRelation(owner, bookId, { fromElementId: from, toElementId: to, type: 'related_to', note: 'A note.' });
        await saveRelationFields(owner, bookId, r.id, { baseVersion: 1, fields: [{ key: 'nature', value: 'n'.repeat(1_900) }] });
        relations.push(r);
    }
    await saveStoryMap(owner, bookId, 'relationship', {
        expectedVersion: 0,
        nodes: ids.map((elementId, i) => ({ elementId, x: i * 300, y: 0, w: 220, h: 88, lane: null })),
        edges: relations.map((r) => ({ relationId: r.id, sourceElementId: r.fromElementId, targetElementId: r.toElementId })),
        freeform: [],
    });
    const bible = await createShareLink(owner, bookId, { subject: 'BIBLE', includeRelationNotes: true });
    const map = await createShareLink(owner, bookId, { subject: 'MAP', mapKind: 'RELATIONSHIP', includeRelationNotes: true });

    const wholeBible = await openShareLink('anon', tokenOf(bible.url));
    if (wholeBible.subject !== 'BIBLE') throw new Error('expected the bible');
    expect(wholeBible.relationsTruncated).toBe(false);
    expect(wholeBible.elements.flatMap((e) => e.relations)).toHaveLength(4);
    const wholeMap = await openShareLink('anon', tokenOf(map.url));
    if (wholeMap.subject !== 'MAP') throw new Error('expected a map');
    expect([wholeMap.relationNotes?.length, wholeMap.relationNotesTruncated]).toEqual([2, false]);

    // Room for one relation's fields and not two.
    const one = await storedBytes`SELECT octet_length("value")::float8 AS "bytes" FROM "BibleRelationField" WHERE "relationId" = ${relations[0].id}`;
    Object.assign(vocabulary, { SHARE_FIELD_BYTES_MAX: one + 10 });
    const read = jest.spyOn(BibleRelationFieldRepository, 'listForRelations');
    const cutBible = await openShareLink('anon', tokenOf(bible.url));
    if (cutBible.subject !== 'BIBLE') throw new Error('expected the bible');
    expect(cutBible.relationsTruncated).toBe(true);
    // One relation, read from both of its ends, and never without its note.
    expect(cutBible.elements.flatMap((e) => e.relations.map((r) => r.note))).toEqual(['A note.', 'A note.']);
    const cutMap = await openShareLink('anon', tokenOf(map.url));
    if (cutMap.subject !== 'MAP') throw new Error('expected a map');
    expect([cutMap.relationNotes?.length, cutMap.relationNotesTruncated]).toEqual([1, true]);
    for (const call of read.mock.calls) expect(call[2]).toHaveLength(1);
});

it('says a map’s relation notes were cut when the map draws more relations than a link lists (the final review’s exports-3)', async () => {
    // A map may draw 1,500 relations and a link lists SHARE_RELATIONS_MAX of them: the read past it used to leave the
    // newest relations' notes out and call the list whole. Shrunk to two here, under three edges with notes and no fields.
    const owner = workspaceCtx(await createAccount());
    const bookId = (await createBook(owner, { title: 'Many edges' })).id;
    const ids: string[] = [];
    for (const name of ['Ada', 'Bea', 'Cal', 'Dov']) ids.push((await createElement(owner, bookId, { kind: 'CHARACTER', name })).id);
    const relations = [];
    for (let i = 0; i < 3; i++) relations.push(await addRelation(owner, bookId, { fromElementId: ids[i], toElementId: ids[i + 1], type: 'related_to', note: `Note ${i}.` }));
    await saveStoryMap(owner, bookId, 'relationship', {
        expectedVersion: 0,
        nodes: ids.map((elementId, i) => ({ elementId, x: i * 300, y: 0, w: 220, h: 88, lane: null })),
        edges: relations.map((r) => ({ relationId: r.id, sourceElementId: r.fromElementId, targetElementId: r.toElementId })),
        freeform: [],
    });
    const map = await createShareLink(owner, bookId, { subject: 'MAP', mapKind: 'RELATIONSHIP', includeRelationNotes: true });

    const whole = await openShareLink('anon', tokenOf(map.url));
    if (whole.subject !== 'MAP') throw new Error('expected a map');
    expect([whole.relationNotes?.map((n) => n.note), whole.relationNotesTruncated]).toEqual([['Note 0.', 'Note 1.', 'Note 2.'], false]);

    Object.assign(vocabulary, { SHARE_RELATIONS_MAX: 2 });
    const cut = await openShareLink('anon', tokenOf(map.url));
    if (cut.subject !== 'MAP') throw new Error('expected a map');
    expect([cut.relationNotes?.map((n) => n.note), cut.relationNotesTruncated]).toEqual([['Note 0.', 'Note 1.'], true]);
    // Exactly as many as a link lists: whole, and said to be.
    Object.assign(vocabulary, { SHARE_RELATIONS_MAX: 3 });
    const exact = await openShareLink('anon', tokenOf(map.url));
    if (exact.subject !== 'MAP') throw new Error('expected a map');
    expect([exact.relationNotes?.length, exact.relationNotesTruncated]).toEqual([3, false]);
});
