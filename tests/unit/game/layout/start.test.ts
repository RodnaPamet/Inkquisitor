/**
 * WHERE A LAYOUT BEGINS (14.3): from the game's own entries and links and nothing else, with ids that no name moves, and what
 * makes one out of date.
 */
import { layoutProblems } from '@/lib/game/layout/check';
import { layoutDiff } from '@/lib/game/layout/diff';
import { OFFERED_ROOM } from '@/lib/game/layout/limits';
import { roomPartOf, type LayoutPart } from '@/lib/game/layout/schema';
import { solveLayout } from '@/lib/game/layout/solve';
import { broughtUpToDate, inputSha256, isOfTheStart, isRoomSize, levelFacts, roomSizeOf, sizeOf, startOf, type LevelFacts } from '@/lib/game/layout/start';
import type { GameSnapshot } from '@/lib/game/snapshot';
import { buildGameSpec } from '@/lib/game/spec/build';
import { changed, entry, link } from '../../../helpers/game-spec';
import { piece, placed, rule } from '../../../helpers/random-layouts';

const id = (name: string): string => `ck${name.padEnd(23, '0')}`;
const VAULT = id('vault');

/** One level with a locked door, a key, two rats and a captain, and a meeting that serves a quest with three people in it. */
const game: GameSnapshot = {
    v: 1,
    bookId: id('book'),
    title: 'The Drowned Bell',
    unknown: 0,
    entries: [
        entry({ id: VAULT, kind: 'LEVEL', name: 'The Drowned Vault', fields: { width_metres: 18, length_metres: 42, height_metres: 9.5 } }),
        entry({ id: id('gallery'), kind: 'LEVEL', name: 'The Bell Gallery' }),
        entry({ id: id('key'), kind: 'ITEM', name: 'Bell Key' }),
        entry({ id: id('coin'), kind: 'ITEM', name: 'Coin' }),
        entry({ id: id('rat'), kind: 'ENEMY', name: 'Rat' }),
        entry({ id: id('captain'), kind: 'ENEMY', name: 'The Captain' }),
        entry({ id: id('meeting'), kind: 'ENCOUNTER', name: 'The meeting' }),
        entry({ id: id('elsewhere'), kind: 'ENCOUNTER', name: 'Not here' }),
        entry({ id: id('quest'), kind: 'QUEST', name: 'Ring the bell' }),
        entry({ id: id('other'), kind: 'QUEST', name: 'Another quest' }),
        entry({ id: id('oren'), kind: 'CHARACTER', name: 'Oren' }),
        entry({ id: id('mara'), kind: 'CHARACTER', name: 'Mara' }),
        entry({ id: id('stranger'), kind: 'CHARACTER', name: 'A stranger' }),
        entry({ id: id('guild'), kind: 'FACTION', name: 'The ringers' }),
    ],
    links: [
        link({ id: id('door'), type: 'leads_to', fromId: VAULT, toId: id('gallery'), fields: { needs: { is: 'HAS', id: id('key'), atLeast: 1 } } }),
        link({ id: id('back'), type: 'leads_to', fromId: id('gallery'), toId: VAULT }),
        link({ id: id('lkey'), type: 'found_in', fromId: id('key'), toId: VAULT, fields: { amount: 1 } }),
        link({ id: id('lcoin'), type: 'found_in', fromId: id('coin'), toId: id('meeting'), fields: { amount: 12 } }),
        link({ id: id('lrat'), type: 'appears_in', fromId: id('rat'), toId: VAULT, fields: { amount: 2 } }),
        // In the meeting, and so in this level.
        link({ id: id('lcapt'), type: 'appears_in', fromId: id('captain'), toId: id('meeting') }),
        link({ id: id('lis'), type: 'is_in_the_world', fromId: id('captain'), toId: id('mara') }),
        link({ id: id('lholds'), type: 'holds', fromId: VAULT, toId: id('meeting') }),
        link({ id: id('lserve'), type: 'serves', fromId: id('meeting'), toId: id('quest') }),
        link({ id: id('lserv2'), type: 'serves', fromId: id('elsewhere'), toId: id('other') }),
        link({ id: id('linv1'), type: 'involves', fromId: id('quest'), toId: id('oren') }),
        link({ id: id('linv2'), type: 'involves', fromId: id('quest'), toId: id('mara') }),
        link({ id: id('linv3'), type: 'involves', fromId: id('quest'), toId: id('guild') }),
        link({ id: id('linv4'), type: 'involves', fromId: id('other'), toId: id('stranger') }),
    ],
};
const factsOf = (g: GameSnapshot): LevelFacts => levelFacts(buildGameSpec(g, { language: 'en', detail: 'DATA_ONLY' }), VAULT)!;
const without = (linkId: string): GameSnapshot => ({ ...game, links: game.links.filter((l) => l.id !== linkId) });
const facts = factsOf(game);
const size = sizeOf(facts)!;
const start = startOf(facts, size);
const kinds = (l: Pick<LayoutPart, 'markers'>): string[] => l.markers.map((m) => `${m.type} ${m.elementId ?? '-'} ${m.relationId ?? '-'}`).sort();

it('what the level holds is in it, once, and nothing else', () => {
    expect(kinds(start)).toEqual(
        [
            'PLAYER_START - -',
            `EXIT ${id('gallery')} ${id('door')}`,
            `PICKUP ${id('key')} ${id('lkey')}`,
            // In a meeting this level holds, so it lies in this level.
            `PICKUP ${id('coin')} ${id('lcoin')}`,
            `SPAWN ${id('rat')} ${id('lrat')}`,
            `SPAWN ${id('captain')} ${id('lcapt')}`,
            `OBJECTIVE ${id('meeting')} ${id('lholds')}`,
            // The quest's person. Mara stands here already as the Captain; a guild is no person; the stranger's quest is not served here.
            `SPAWN ${id('oren')} -`,
        ].sort(),
    );
    expect(facts.markers.map((m) => m.amount).filter((n) => n !== null).sort()).toEqual([1, 12, 2]);
    expect(facts.markers.find((m) => m.type === 'EXIT')!.needs).toEqual({ is: 'HAS', id: id('key'), atLeast: 1 });
});

it('a person is not put in a level whose meetings serve no quest of theirs, and is when no enemy is them', () => {
    expect(kinds(startOf(factsOf(without(id('lserve'))), size)).join()).not.toContain(id('oren'));
    expect(kinds(startOf(factsOf(without(id('lholds'))), size)).join()).not.toContain(id('oren'));
    expect(kinds(startOf(factsOf(without(id('lis'))), size))).toContain(`SPAWN ${id('mara')} -`);
});

it('the room is the level’s own size, and the whole of it can be worked out', () => {
    expect(start.pieces.map((p) => [roomPartOf(p.id), p.size])).toEqual([
        ['floor', [18, 0.25, 42]], ['north', [18.5, 9.5, 0.25]], ['south', [18.5, 9.5, 0.25]], ['east', [0.25, 9.5, 42]], ['west', [0.25, 9.5, 42]],
    ]);
    expect(roomSizeOf(start)).toEqual({ width: 18, length: 42, height: 9.5 });
    expect([layoutProblems(start), solveLayout({ ...start, seed: 1 }).state]).toEqual([[], 'SOLVED']);
});

it('a level that gives no size, or one no room can be made of, has none: nothing is guessed', () => {
    const sized = (over: Record<string, number | null>) => sizeOf(factsOf(changed(game, VAULT, (e) => ({ fields: Object.fromEntries(Object.entries({ ...e.fields, ...over }).filter(([, v]) => v !== null)) as never }))));
    expect([sized({ height_metres: null }), sized({ width_metres: 0 }), sized({ length_metres: 5_000 }), sized({ height_metres: 0.5 })]).toEqual([null, null, null, null]);
    expect(isRoomSize(OFFERED_ROOM)).toBe(true);
});

it('is the same each time, and a renamed level, item or person moves no id', () => {
    const renamed: GameSnapshot = { ...game, title: 'Another', entries: game.entries.map((e) => ({ ...e, name: `${e.name} the Second`, slug: `x-${e.slug}`, version: e.version + 1 })) };
    expect(startOf(factsOf(renamed), size)).toEqual(start);
    expect([...start.pieces, ...start.markers].every((t) => isOfTheStart(t.id))).toBe(true);
    expect(isOfTheStart('ownabcdefghijklmnopqrstuvwx')).toBe(false);
    // Another level's rows are not this one's, though the same links are asked.
    const other = startOf({ ...facts, levelId: id('gallery') }, size);
    expect([...other.pieces, ...other.markers].filter((t) => [...start.pieces, ...start.markers].some((s) => s.id === t.id))).toEqual([]);
});

describe('brought up to date', () => {
    const goal = start.markers.find((m) => m.type === 'OBJECTIVE')!;
    const rat = start.markers.find((m) => m.elementId === id('rat'))!;
    const edited: LayoutPart = {
        seed: 3,
        pieces: [...start.pieces, piece('ownjar00001', [1, 2, 1]), piece('ownlamp0001', [1, 2, 1], { what: { assetId: 'asset0001' } })],
        markers: start.markers.map((m) => (m.id === goal.id ? { ...m, pin: placed(1, 0, 1), radius: 3 } : m)),
        rules: [rule('ownrule0001', 'NEAR', 'ownjar00001', rat.id, 2), rule('ownrule0002', 'NEAR', 'ownjar00001', goal.id, 2)],
    };

    it('what went goes with its rules, what is new comes, and what the author did stays', () => {
        const later = factsOf({ ...changed(without(id('lrat')), VAULT, (e) => ({ fields: { ...e.fields, width_metres: 20 } })), links: [...without(id('lrat')).links, link({ id: id('lkey2'), type: 'found_in', fromId: id('coin'), toId: VAULT })] });
        const next = broughtUpToDate(edited, later, sizeOf(later)!, [{ assetId: 'asset0001', heightMetres: 3 }]);
        const diff = layoutDiff(edited, next);
        expect(diff.removed).toEqual([rat.id]);
        expect(diff.added.map((a) => next.markers.find((m) => m.id === a)!.relationId)).toEqual([id('lkey2')]);
        expect(diff.rules).toEqual({ added: [], removed: ['ownrule0001'], changed: [] });
        expect(roomSizeOf(next)!.width).toBe(20);
        expect(next.markers.find((m) => m.id === goal.id)).toMatchObject({ pin: placed(1, 0, 1), radius: 3 });
        // A model is as high as its entry says now, and as broad for it as it was.
        expect(next.pieces.slice(5).map((p) => p.size)).toEqual([[1, 2, 1], [1.5, 3, 1.5]]);
    });

    it('with nothing new it is what it was', () => {
        expect(broughtUpToDate(edited, facts, size, [{ assetId: 'asset0001', heightMetres: 2 }])).toEqual({ pieces: edited.pieces, markers: edited.markers, rules: edited.rules });
    });
});

describe('out of date', () => {
    const part: LayoutPart = { ...start, pieces: [...start.pieces, piece('ownlamp0001', [1, 2, 1], { what: { assetId: 'asset0001' } })], seed: 1 };
    const assets = [{ assetId: 'asset0001', heightMetres: 2 }, { assetId: 'asset0002', heightMetres: 5 }];
    const now = inputSha256(part, facts, assets);
    const fresh = (g: GameSnapshot) => inputSha256(part, factsOf(g), assets) === now;

    it('is when this level, a link or an asset it names says something else', () => {
        expect(fresh(changed(game, VAULT, (e) => ({ fields: { ...e.fields, height_metres: 10 } })))).toBe(false);
        for (const l of ['door', 'lkey', 'lcoin', 'lrat', 'lholds', 'lserve', 'linv1', 'lis']) expect([l, fresh(without(id(l)))]).toEqual([l, false]);
        expect(fresh({ ...game, links: game.links.map((l) => (l.id === id('lrat') ? { ...l, fields: { amount: 3 } } : l)) })).toBe(false);
        expect(fresh({ ...game, links: game.links.map((l) => (l.id === id('door') ? { ...l, fields: {} } : l)) })).toBe(false);
        expect([inputSha256(part, facts, [{ assetId: 'asset0001', heightMetres: 3 }]) === now, inputSha256(part, facts, []) === now]).toEqual([false, false]);
    });

    it('is not because another entry changed, or a name, or a word', () => {
        expect(fresh({ ...game, title: 'x', entries: game.entries.map((e) => ({ ...e, name: 'x', version: 9 })) })).toBe(true);
        expect(fresh(changed(game, VAULT, (e) => ({ fields: { ...e.fields, goal: 'Another goal.', play_minutes: 3 } })))).toBe(true);
        expect(fresh(changed(game, id('gallery'), () => ({ fields: { width_metres: 5 } })))).toBe(true);
        expect([fresh(without(id('back'))), fresh(without(id('linv4')))]).toEqual([true, true]);
        expect(inputSha256(part, facts, [assets[0]!, { assetId: 'asset0002', heightMetres: 9 }])).toBe(now);
        // The order rows came out of the database in is nobody's edit.
        expect(inputSha256(part, { ...facts, markers: [...facts.markers].reverse() }, [...assets].reverse())).toBe(now);
    });

    it('where code put things and what somebody proposed are not what it was worked out from; a pin and the seed are', () => {
        const { pieces, markers } = solveLayout(part);
        const proposed = pieces.map((p) => ({ ...p, proposedPin: { position: [1, 0, 1], rotation: [0, 0, 0, 1], receiptId: 'receipt01' } }));
        expect(inputSha256({ ...part, pieces: proposed, markers }, facts, assets)).toBe(now);
        expect(inputSha256({ ...part, seed: 2 }, facts, assets)).not.toBe(now);
        expect(inputSha256({ ...part, markers: part.markers.map((m, i) => (i === 0 ? { ...m, pin: placed(0, 0, 0) } : m)) }, facts, assets)).not.toBe(now);
    });
});
