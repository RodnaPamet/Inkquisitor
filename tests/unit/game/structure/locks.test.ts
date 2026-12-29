/**
 * The locks (12.7): what a way needs and where that lies, over seeded games judged a second way (a slow loop of this
 * file's own, never the checks' code), and the cases the rules turn on, each with its ring.
 */
import { conditionList, isAtom, type Condition } from '@/lib/bible/condition';
import type { StructureGame } from '@/lib/game/structure/game';
import { structureGraph } from '@/lib/game/structure/graph';
import { gateChildren, lockRings } from '@/lib/game/structure/locks';
import { checkStructure } from '@/lib/game/structure/checks';
import { STRUCTURE_LOCK_STEPS_MAX, STRUCTURE_LINKS_MAX, STRUCTURE_PLACES_MAX, STRUCTURE_THINGS_MAX } from '@/lib/game/structure/vocabulary';
import { rng, type Rng } from '../../../helpers/random-graph';
import { check, checkGame, done, ENDING, gameOf, has, reached, said, START, type EntrySpec, type LinkSpec } from '../../../helpers/structure-games';

const base: EntrySpec[] = [['hall', 'LEVEL', START], ['yard', 'LEVEL', ENDING]];
const way: LinkSpec = ['hall', 'leads_to', 'yard'];

/** Each ring as "what waits, how, for what", from the way or the quest round to it again. */
const ringsOf = (game: StructureGame) => {
    const links = new Map(game.links.map((l) => [l.id, `${l.fromId}>${l.toId}`] as const));
    return checkStructure(game).findings.flatMap((f) => (f.ring ? [f.ring.map((p) => `${p.entry ?? links.get(p.way!)} ${p.waits}`)] : []));
};

it('finds a key inside its own vault, with the ring, and not when a second key lies outside', () => {
    const vault: EntrySpec[] = [...base, ['vault', 'LEVEL'], ['key', 'ITEM']];
    const links: LinkSpec[] = [way, ['hall', 'leads_to', 'vault', has('key')], ['vault', 'leads_to', 'yard'], ['key', 'found_in', 'vault'], ['key', 'opens', 'vault']];
    expect(ringsOf(gameOf(vault, links))).toEqual([['hall>vault NEEDS', 'key FOUND_IN', 'vault REACHED_BY']]);
    expect(ringsOf(gameOf(vault, [...links, ['key', 'found_in', 'hall']]))).toEqual([]);
});

it('names every step of a longer ring, by the link each thing waits through', () => {
    const entries: EntrySpec[] = [...base, ['market', 'LEVEL'], ['duel', 'ENCOUNTER'], ['thief', 'ENEMY'], ['silver', 'RESOURCE'], ['coin', 'RESOURCE'], ['pass', 'ITEM'], ['charm', 'ABILITY'], ['oath', 'QUEST', { needs: has('charm') }], ['feast', 'QUEST']];
    const links: LinkSpec[] = [
        way,
        ['hall', 'leads_to', 'market', done('feast')],
        ['market', 'leads_to', 'yard'],
        ['feast', 'requires', 'oath'],
        ['charm', 'granted_by', 'pass'],
        ['coin', 'pays_for', 'pass'],
        ['silver', 'converts_to', 'coin'],
        ['silver', 'earned_from', 'thief'],
        ['thief', 'appears_in', 'duel'],
        ['market', 'holds', 'duel'],
    ];
    const rings = ringsOf(gameOf(entries, links));
    expect(rings).toEqual([
        ['hall>market NEEDS', 'feast REQUIRES', 'oath NEEDS', 'charm GRANTED_BY', 'pass PAID_WITH', 'coin MADE_FROM', 'silver EARNED_FROM', 'thief MET_IN', 'duel MET_IN', 'market REACHED_BY'],
    ]);
});

it('two things that open a room with no condition are not decided, and nothing past the room is called locked', () => {
    const entries: EntrySpec[] = [...base, ['lab', 'LEVEL'], ['store', 'LEVEL'], ['badge', 'ITEM'], ['fuse', 'ITEM'], ['card', 'ITEM']];
    const report = checkGame(entries, [
        way,
        ['hall', 'leads_to', 'lab'],
        ['lab', 'leads_to', 'store', has('card')],
        ['store', 'leads_to', 'yard'],
        ['badge', 'found_in', 'hall'],
        ['fuse', 'found_in', 'store'],
        ['card', 'found_in', 'lab'],
        ['badge', 'opens', 'lab'],
        ['fuse', 'opens', 'lab'],
        ['card', 'opens', 'store'],
    ]);
    expect(said(report, 'NOT_DECIDED').map((f) => [f.entry, f.detail, f.others])).toEqual([['lab', 'SEVERAL_OPEN_IT', ['badge', 'fuse']]]);
    expect(said(report, 'LOCKED_BEHIND_ITSELF')).toEqual([]);
});

it('an item with no source never makes a way locked behind itself, however it is asked for', () => {
    for (const needs of [has('seal'), { all: [has('seal'), has('key')] }, { any: [has('seal'), has('key')] }] satisfies Condition[]) {
        const report = checkGame(
            [...base, ['vault', 'LEVEL'], ['seal', 'ITEM'], ['key', 'ITEM']],
            [way, ['hall', 'leads_to', 'vault', needs], ['vault', 'leads_to', 'yard'], ['key', 'found_in', 'hall'], ['key', 'opens', 'vault'], ['seal', 'opens', 'vault']],
        );
        expect(said(report, 'LOCKED_BEHIND_ITSELF')).toEqual([]);
        expect(said(report, 'SOURCE_NOT_SAID').map((f) => f.entry)).toEqual(['seal']);
    }
});

it('a way that needs a resource only a mechanic makes is not called locked', () => {
    const report = checkGame([...base, ['bank', 'LEVEL'], ['wood', 'RESOURCE'], ['chop', 'MECHANIC']], [way, ['hall', 'leads_to', 'bank', has('wood', 40)], ['bank', 'leads_to', 'yard'], ['chop', 'produces', 'wood'], ['wood', 'opens', 'bank']]);
    expect(report.findings).toEqual([]);
    expect(check(report, 'LOCKED_BEHIND_ITSELF')).toEqual({ id: 'LOCKED_BEHIND_ITSELF', state: 'RAN', reason: null, over: 1, found: 0 });
});

it('a condition that can never hold is the finding, not a lock; what lies past it is not called locked', () => {
    const past: LinkSpec[] = [['vault', 'leads_to', 'crypt', has('ring')], ['crypt', 'leads_to', 'yard'], ['ring', 'found_in', 'vault'], ['ring', 'opens', 'crypt'], ['vault', 'leads_to', 'yard']];
    const entries: EntrySpec[] = [...base, ['vault', 'LEVEL'], ['crypt', 'LEVEL'], ['ring', 'ITEM'], ['coin', 'RESOURCE', { startAmount: 1, cap: 9 }]];
    for (const needs of [has('gone'), has('coin', 10)]) expect(said(checkGame(entries, [way, ['hall', 'leads_to', 'vault', needs], ...past]), 'LOCKED_BEHIND_ITSELF')).toEqual([]);
});

it('a quest that needs itself is a ring of one', () => {
    expect(ringsOf(gameOf([...base, ['oath', 'QUEST', { needs: done('oath') }]], [way]))).toEqual([['oath NEEDS']]);
});

// ─── A second judge ──────────────────────────────────────────────────────────────────────────────────────────────

/** What can be had in this game, by trying everything over and over: slow, and written apart from the checks. */
function everythingHad(game: StructureGame, several: 'any' | 'all'): Set<string> {
    const had = new Set(game.entries.filter((e) => e.flowRole === 'start' || (e.startAmount ?? 0) > 0 || e.kind === 'MECHANIC').map((e) => e.id));
    const holds = (c: Condition): boolean => {
        if (isAtom(c)) return had.has(c.id);
        const { join, items } = conditionList(c);
        return join === 'all' ? items.every(holds) : items.some(holds);
    };
    const open = (id: string, needs: Condition | null): boolean => {
        if (needs) return holds(needs);
        const openers = [...new Set(game.links.flatMap((l) => (l.type === 'opens' && l.toId === id ? [l.fromId] : l.type === 'opened_by' && l.fromId === id ? [l.toId] : [])))];
        return openers.length === 0 || (several === 'any' ? openers.some((o) => had.has(o)) : openers.every((o) => had.has(o)));
    };
    for (let before = -1; before !== had.size; ) {
        before = had.size;
        for (const l of game.links) {
            if (l.type === 'leads_to' && had.has(l.fromId) && open(l.toId, l.needs)) had.add(l.toId);
            if (['found_in', 'earned_from', 'granted_by', 'appears_in'].includes(l.type) && had.has(l.toId)) had.add(l.fromId);
            if (['holds', 'produces', 'pays_for', 'converts_to'].includes(l.type) && had.has(l.fromId)) had.add(l.toId);
        }
        for (const q of game.entries.filter((e) => e.kind === 'QUEST')) if (open(q.id, q.needs) && game.links.filter((l) => l.type === 'requires' && l.fromId === q.id).every((l) => had.has(l.toId))) had.add(q.id);
    }
    return had;
}

/** A game where every level has a way in from the start and everything has a source: whatever stays shut is shut by a ring. */
function tangledGame(next: Rng, openers: boolean): StructureGame {
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
    const many = (prefix: string, max: number) => Array.from({ length: 1 + Math.floor(next() * max) }, (_, i) => `${prefix}${i}`);
    const [levels, items, quests] = [many('level', 6), many('item', 4), many('quest', 3)];
    const condition = (depth: number): Condition => {
        const r = next();
        if (depth > 0 && r < 0.4) return { [r < 0.2 ? 'all' : 'any']: Array.from({ length: 2 }, () => condition(depth - 1)) } as unknown as Condition;
        return r < 0.7 ? has(pick(items)) : r < 0.85 ? done(pick(quests)) : reached(pick(levels));
    };
    // Every level has a way in, and some have a way back out: a place that leads back makes everything in it wait for everything.
    const links: LinkSpec[] = levels.slice(1).map((l, i) => [levels[Math.floor(next() * (i + 1))]!, 'leads_to', l, ...(next() < 0.7 ? [condition(2)] : [])] as unknown as LinkSpec);
    for (const l of [...links]) if (next() < 0.4) links.push([l[2], 'leads_to', l[0]]);
    for (const i of items) for (let k = 0; k < 1 + Math.floor(next() * 2); k += 1) links.push(next() < 0.7 ? [i, 'found_in', pick(levels)] : [i, 'earned_from', pick(quests)]);
    for (const q of quests) if (next() < 0.4 && quests.length > 1) links.push([q, 'requires', pick(quests.filter((x) => x !== q))]);
    if (openers) for (const i of items) if (next() < 0.5) links.push([i, 'opens', pick([...levels, ...quests])]);
    return gameOf([...levels.map((l, i): EntrySpec => [l, 'LEVEL', i === 0 ? START : {}]), ...items.map((i): EntrySpec => [i, 'ITEM']), ...quests.map((q): EntrySpec => [q, 'QUEST', next() < 0.5 ? { needs: condition(1) } : {}])], links);
}

it('over 2,000 seeded games: a ring is said exactly where something stays shut, and everything on it does', () => {
    let shutGames = 0;
    let openGames = 0;
    for (let seed = 1; seed <= 2_000; seed += 1) {
        const game = tangledGame(rng(seed), false);
        const had = everythingHad(game, 'any');
        const shut = game.entries.filter((e) => !had.has(e.id)).map((e) => e.id);
        const { ways, quests, stopped } = lockRings(structureGraph(game), { askWays: true, onlyQuests: false }, STRUCTURE_LOCK_STEPS_MAX);
        const rings = [...ways, ...quests];
        expect(stopped).toBe(false);
        expect([seed, rings.length > 0]).toEqual([seed, shut.length > 0]);
        for (const ring of rings) expect([seed, ring.entries.filter((id) => had.has(id))]).toEqual([seed, []]);
        // And it is that way's, or those quests': standing before the way, or with every level reached, it is still shut.
        const hadFrom = (at: (id: string) => boolean) => everythingHad({ ...game, entries: game.entries.map((e) => (e.kind === 'LEVEL' && at(e.id) ? { ...e, flowRole: 'start' as const } : e)) }, 'any');
        for (const ring of ways) {
            const door = game.links.find((l) => l.id === ring.parts[0]!.way)!;
            const near = hadFrom((id) => id === door.fromId);
            expect([seed, door.id, near.has(ring.parts[1]!.entry!)]).toEqual([seed, door.id, false]);
        }
        for (const ring of quests) expect([seed, ring.entries.filter((id) => hadFrom(() => true).has(id))]).toEqual([seed, []]);
        if (shut.length > 0) shutGames += 1;
        else openGames += 1;
    }
    expect(Math.min(shutGames, openGames)).toBeGreaterThan(200);
});

it('over 2,000 seeded games with openers not decided: everything on a ring is shut whichever way they are read', () => {
    let rings = 0;
    for (let seed = 1; seed <= 2_000; seed += 1) {
        const game = tangledGame(rng(seed), true);
        const either = new Set([...everythingHad(game, 'any'), ...everythingHad(game, 'all')]);
        const found = lockRings(structureGraph(game), { askWays: true, onlyQuests: false }, STRUCTURE_LOCK_STEPS_MAX);
        for (const ring of [...found.ways, ...found.quests]) {
            rings += 1;
            expect([seed, ring.entries.filter((id) => either.has(id))]).toEqual([seed, []]);
        }
    }
    expect(rings).toBeGreaterThan(200);
});

it('a line of locked rooms as long as may be read is judged within the steps allowed, and with no depth of calls', () => {
    const n = STRUCTURE_PLACES_MAX;
    const entries: EntrySpec[] = [];
    const links: LinkSpec[] = [];
    // The key to each room lies in the room past it, and the last room's in itself: every room is locked behind itself.
    for (let i = 0; i < n; i += 1) {
        entries.push([`room${i}`, 'LEVEL', i === 0 ? START : {}], [`key${i}`, 'ITEM']);
        if (i === 0) continue;
        links.push([`room${i - 1}`, 'leads_to', `room${i}`, has(`key${i}`)], [`key${i}`, 'found_in', `room${Math.min(i + 1, n - 1)}`], [`key${i}`, 'opens', `room${i}`]);
    }
    expect(links.length).toBeLessThanOrEqual(STRUCTURE_LINKS_MAX);
    const report = checkGame(entries, links);
    expect(check(report, 'LOCKED_BEHIND_ITSELF').state).toBe('RAN');
    expect(said(report, 'LOCKED_BEHIND_ITSELF')).toHaveLength(n - 1);
});

it('past the steps allowed the check says it stopped, and names no ring', () => {
    const report = checkStructure(gameOf([...base, ['vault', 'LEVEL'], ['key', 'ITEM'], ['oath', 'QUEST']], [way, ['hall', 'leads_to', 'vault', has('key')], ['key', 'found_in', 'vault']]), 1);
    expect(check(report, 'LOCKED_BEHIND_ITSELF')).toMatchObject({ state: 'PARTLY', reason: 'STOPPED', found: 0 });
    expect(check(report, 'QUEST_RING')).toMatchObject({ state: 'PARTLY', reason: 'STOPPED', found: 0 });
});

// ─── Work in step with the game ──────────────────────────────────────────────────────────────────────────────────

/** `ways` levels that each lead to one room with no condition, and `openers` items that each open that room. */
function manyWaysManyOpeners(ways: number, openers: number): { entries: EntrySpec[]; links: LinkSpec[] } {
    const entries: EntrySpec[] = [['room', 'LEVEL', ENDING]];
    const links: LinkSpec[] = [];
    for (let i = 0; i < ways; i += 1) {
        entries.push([`level${i}`, 'LEVEL', i === 0 ? START : {}]);
        links.push([`level${i}`, 'leads_to', 'room']);
    }
    for (let i = 0; i < openers; i += 1) {
        entries.push([`key${i}`, 'ITEM']);
        links.push([`key${i}`, 'opens', 'room']);
    }
    return { entries, links };
}

it('many ways into a room that many things open: one lock for the room, and gates in step with the links, not with ways times openers', () => {
    const perLink = [[100, 400], [400, 1_600], [1_000, 4_000]].map(([ways, openers]) => {
        const { entries, links } = manyWaysManyOpeners(ways!, openers!);
        const graph = structureGraph(gameOf(entries, links));
        expect(new Set(graph.ways.map((w) => w.lock)).size).toBe(1);
        return gateChildren(graph) / links.length;
    });
    // Each way: the level it starts in and the room's one lock. The room: each way in. The lock: each opener, once.
    expect(perLink).toEqual([1.4, 1.4, 1.4]);
});

it('as many levels, entries and links as may be read, all about one room, are judged in full within the steps allowed', () => {
    const { entries, links } = manyWaysManyOpeners(STRUCTURE_PLACES_MAX - 1, STRUCTURE_LINKS_MAX - STRUCTURE_PLACES_MAX);
    expect([entries.length <= STRUCTURE_PLACES_MAX + STRUCTURE_THINGS_MAX, links.length < STRUCTURE_LINKS_MAX]).toEqual([true, true]);
    // Nothing says where a key comes from, so every way rests on what has no source: asked once for the room's one lock.
    const report = checkStructure(gameOf(entries, links), 5 * links.length);
    expect(report.checks.filter((c) => c.state === 'PARTLY')).toEqual([]);
    expect(said(report, 'NOT_DECIDED').map((f) => [f.entry, f.detail, f.others.length])).toEqual([['room', 'SEVERAL_OPEN_IT', STRUCTURE_LINKS_MAX - STRUCTURE_PLACES_MAX]]);
    expect(check(report, 'LOCKED_BEHIND_ITSELF')).toMatchObject({ state: 'RAN', found: 0 });
});

it('naming what each way rests on that has no source stops at the steps allowed: what it named is right, and the check says it is not whole', () => {
    // Each resource is made from the one before, the first is won from an enemy met nowhere, and each way asks for another one.
    const n = 12;
    const entries: EntrySpec[] = [...base, ['ghost', 'ENEMY']];
    const links: LinkSpec[] = [way, ['ore0', 'earned_from', 'ghost']];
    for (let i = 0; i < n; i += 1) {
        entries.push([`ore${i}`, 'RESOURCE'], [`mine${i}`, 'LEVEL', ENDING]);
        if (i > 0) links.push([`ore${i - 1}`, 'converts_to', `ore${i}`]);
        links.push(['hall', 'leads_to', `mine${i}`, has(`ore${i}`)], [`ore${i}`, 'opens', `mine${i}`]);
    }
    const whole = checkGame(entries, links);
    expect(check(whole, 'NOT_DECIDED')).toMatchObject({ state: 'RAN', reason: null, found: n });
    const short = checkStructure(gameOf(entries, links), 3 * n);
    const named = said(short, 'NOT_DECIDED');
    expect(check(short, 'NOT_DECIDED')).toMatchObject({ state: 'PARTLY', reason: 'STOPPED', found: named.length });
    expect([named.length > 0, named.length < n]).toEqual([true, true]);
    for (const f of named) expect([f.detail, f.others]).toEqual(['NEEDS_NO_SOURCE', ['ghost']]);
});
