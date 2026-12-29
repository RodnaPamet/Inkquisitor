/**
 * Recorded games for the spec's tests (12.4), made by hand: the worked example of
 * docs/game/research/game-spec-and-bridge-contract.md §9, completed, and a game that fills every field of every kind and
 * holds every link type once.
 */
import type { FieldValue } from '@/lib/bible/field-values';
import { SHIPPED_GAME_KINDS, type ShippedKind } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import type { GameSnapshot, GameSnapshotEntry, GameSnapshotLink } from '@/lib/game/snapshot';
import type { SpecFieldDef } from '@/lib/game/spec/schema';

export function entry(over: Partial<GameSnapshotEntry> & Pick<GameSnapshotEntry, 'id' | 'kind'>): GameSnapshotEntry {
    return { slug: over.id, name: over.id, customLabel: null, status: 'DRAFT', orderRank: null, version: 1, summary: null, fields: {}, ...over };
}

export function link(over: Partial<GameSnapshotLink> & Pick<GameSnapshotLink, 'id' | 'type' | 'fromId' | 'toId'>): GameSnapshotLink {
    return { version: 1, note: null, fields: {}, ...over };
}

export const HOOK = 'ckitem0000000000000000001';
export const SWIM = 'ckabil0000000000000000001';
export const HALL = 'cklevl0000000000000000001';
export const ARCHIVE = 'cklevl0000000000000000002';
export const OLD_ARCHIVE = 'cksett0000000000000000001';
export const DOOR = 'ckrel00000000000000000001';

/** §9: a grapple hook that lies in the entry hall and opens the drowned archive; the ability to swim would do as well. */
export const EXAMPLE_GAME: GameSnapshot = {
    v: 1,
    bookId: 'ckbook0000000000000000001',
    title: 'The Drowned City',
    entries: [
        entry({
            id: HOOK,
            kind: 'ITEM',
            slug: 'grapple-hook',
            name: 'Grapple Hook',
            status: 'SETTLED',
            version: 4,
            fields: { item_role: 'tool', rarity: 'rare', stack_limit: 1, weight_kg: 2.5, shown_name: 'Grapple Hook', use: 'Pulls the player up to any ring they can see.' },
        }),
        entry({ id: SWIM, kind: 'ABILITY', slug: 'long-breath', name: 'Long Breath', version: 2, fields: { shown_name: 'Long Breath', cooldown_seconds: 30, use_mode: 'active' } }),
        entry({ id: HALL, kind: 'LEVEL', slug: 'entry-hall', name: 'Entry Hall', status: 'SETTLED', version: 3, fields: { goal: 'Find a way down.', play_minutes: 4.5, place_type: 'indoor', flow_role: 'start', tags: ['First hour'] } }),
        entry({ id: ARCHIVE, kind: 'LEVEL', slug: 'drowned-archive', name: 'Drowned Archive', status: 'IN_PROGRESS', version: 2, fields: { play_minutes: 12 } }),
        entry({ id: OLD_ARCHIVE, kind: 'SETTING', slug: 'the-old-archive', name: 'The Old Archive', version: 5 }),
    ],
    links: [
        link({ id: DOOR, type: 'leads_to', fromId: HALL, toId: ARCHIVE, version: 3, fields: { needs: { any: [{ is: 'HAS', id: HOOK, atLeast: 1 }, { is: 'HAS', id: SWIM, atLeast: 1 }] }, why_it_matters: 'The first door the player opens by thinking.' } }),
        link({ id: 'ckrel00000000000000000002', type: 'found_in', fromId: HOOK, toId: HALL, version: 1, fields: { amount: 1 } }),
        link({ id: 'ckrel00000000000000000003', type: 'opens', fromId: HOOK, toId: ARCHIVE, version: 0 }),
        link({ id: 'ckrel00000000000000000004', type: 'set_in', fromId: ARCHIVE, toId: OLD_ARCHIVE, version: 1 }),
    ],
    unknown: 0,
};

/** Another game with one thing changed. */
export function changed(game: GameSnapshot, id: string, change: (e: GameSnapshotEntry) => Partial<GameSnapshotEntry>): GameSnapshot {
    return { ...game, entries: game.entries.map((e) => (e.id === id ? { ...e, ...change(e) } : e)) };
}

const idOf = (prefix: string, n: number): string => `ck${prefix}${String(n).padStart(20, '0')}`;

/** A value for a field, holding `mark` where it holds words. */
export function sampleValue(def: SpecFieldDef, mark: string): FieldValue {
    switch (def.type) {
        case 'text':
            return `${mark} ${def.key} | with <b>marks</b> & "quotes"`;
        case 'richtext':
            return `<p>${mark} ${def.key}</p><p>Second &amp; last.</p>`;
        case 'list':
            return def.key === 'tags' ? [`${mark} Fire`, 'Огонь'] : [`${mark} one`, 'two'];
        case 'choice':
            return def.options[0]!.value;
        case 'scale':
            return 3;
        case 'number':
            return def.max > 1 ? 1 : def.min;
        case 'condition':
            return { all: [{ is: 'HAS', id: idOf('full', SHIPPED_GAME_KINDS.indexOf('ITEM')), atLeast: 2 }, { any: [{ is: 'REACHED', id: idOf('full', SHIPPED_GAME_KINDS.indexOf('LEVEL')), atLeast: 1 }] }] };
    }
}

const filledFields = (defs: readonly SpecFieldDef[], mark: string) => Object.fromEntries(defs.map((d) => [d.key, sampleValue(d, mark)] as const));

/**
 * One entry of every game kind with every field filled, one with none, an entry of every story kind, every link type a game
 * kind declares once with every field filled, and the first of them again with none.
 */
export function everyKindGame(mark = 'zebra'): GameSnapshot {
    const full = SHIPPED_GAME_KINDS.map((kind, i) => entry({ id: idOf('full', i), kind, slug: `full-${i}`, name: `Full ${i}`, summary: `${mark} summary`, fields: filledFields(getTemplate(kind).fields, mark) }));
    const bare = SHIPPED_GAME_KINDS.map((kind, i) => entry({ id: idOf('bare', i), kind, slug: `bare-${i}`, name: `Bare ${i}` }));
    const targets = [...new Set(SHIPPED_GAME_KINDS.flatMap((k) => getTemplate(k).relationTypes.flatMap((r) => r.targetKinds)))];
    const story = targets.filter((k) => !(SHIPPED_GAME_KINDS as readonly string[]).includes(k)).map((kind, i) => entry({ id: idOf('stor', i), kind: kind as ShippedKind, slug: `story-${i}`, name: `Story ${i}`, summary: `${mark} story` }));
    const all = [...full, ...bare, ...story];
    const links = SHIPPED_GAME_KINDS.flatMap((kind, i) =>
        getTemplate(kind).relationTypes.map((type) => ({ fromId: idOf('full', i), type: type.key, fields: filledFields(type.fields, mark), toId: all.find((e) => e.kind === type.targetKinds[0] && e.id !== idOf('full', i))!.id })),
    ).map((l, i) => link({ id: idOf('link', i), ...l }));
    return { v: 1, bookId: 'ckbook0000000000000000009', title: `${mark} title`, entries: all, links: [...links, { ...links[0]!, id: idOf('lonk', 0), fields: {} }], unknown: 0 };
}
