/**
 * WHICH KINDS A PROJECT HOLDS (12.1, D74). `BOOK_KINDS` is pinned here value by value: what a book's model schemas,
 * evaluation sets and graders name is hashed into every real-model record, so one more kind in it turns a book's
 * feature off in production. A kind a game adds goes to `SHIPPED_GAME_KINDS`, never here.
 */
import { BibleElementKind } from '@prisma/client';
import * as kinds from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { relationOptionsFor } from '@/lib/bible/ui-model';

const { BOOK_KINDS, SHIPPED_GAME_KINDS, SHIPPED_KINDS, kindInMedium, kindRank, kindsForMedium, mediumOf } = kinds;

const PINNED = ['PREMISE', 'PLOT', 'PLOT_BEAT', 'CHARACTER', 'SETTING', 'THEME', 'MOOD', 'TEXTURE', 'STYLE', 'POV', 'WORLD_RULE', 'TIMELINE_EVENT', 'FACTION', 'OBJECT', 'RESEARCH', 'CUSTOM'];

it('a book holds exactly these kinds, in this order, for good', () => {
    expect([...BOOK_KINDS]).toEqual(PINNED);
    // The enum holds each (a later subphase adds a game's own values to it, never to this list).
    expect(PINNED.filter((k) => !(k in BibleElementKind))).toEqual([]);
});

it('no list is called the bible\'s kinds: every use says which one it means', () => {
    expect(kinds).not.toHaveProperty('BIBLE_KINDS');
});

it('kindsForMedium hands a book BOOK_KINDS itself, and a game its own kinds first, then the story\'s', () => {
    expect(kindsForMedium('BOOK')).toBe(BOOK_KINDS);
    expect(kindsForMedium('GAME')).toEqual([...SHIPPED_GAME_KINDS, ...BOOK_KINDS]);
    // A kind is a book's or a game's own, never both, and each shipped one has a template.
    expect((SHIPPED_GAME_KINDS as readonly string[]).filter((k) => PINNED.includes(k))).toEqual([]);
    for (const k of SHIPPED_KINDS) expect(getTemplate(k).kind).toBe(k);
});

it('kindInMedium: a story kind is in both, a kind no list holds in neither', () => {
    for (const k of BOOK_KINDS) expect([kindInMedium('BOOK', k), kindInMedium('GAME', k)]).toEqual([true, true]);
    for (const k of SHIPPED_GAME_KINDS) expect([kindInMedium('BOOK', k), kindInMedium('GAME', k)]).toEqual([false, true]);
    expect([kindInMedium('BOOK', 'QUEST'), kindInMedium('BOOK', 'premise')]).toEqual([false, false]);
});

it('the book kinds keep their order among themselves in either medium, so no relation changes its declaring end', () => {
    const ranks = BOOK_KINDS.map(kindRank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
});

it('a stored medium is one of the two, or a broken row: never read as a book', () => {
    expect([mediumOf('BOOK'), mediumOf('GAME')]).toEqual(['BOOK', 'GAME']);
    for (const v of ['', 'book', 'FILM']) expect(() => mediumOf(v)).toThrow(/medium/);
});

it('no relation option offered in a book names a kind a book cannot hold', () => {
    for (const k of BOOK_KINDS) for (const o of relationOptionsFor(k, 'BOOK')) expect(o.otherKinds.filter((other) => !kindInMedium('BOOK', other))).toEqual([]);
});
