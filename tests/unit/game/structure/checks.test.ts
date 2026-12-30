/**
 * What the structure checks say of themselves (12.7): each was made, over how many things, or was not, and why. A check
 * over nothing is never "nothing found" (rule 6), and a read that was cut says less, never more.
 */
import { readFileSync } from 'node:fs';
import { checkStructure } from '@/lib/game/structure/checks';
import { gameOfCase, structureCases } from '@/lib/game/structure/evals/eval-set';
import { SHIPPED_GAME_KINDS } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { STRUCTURE_FINDINGS, STRUCTURE_KINDS, STRUCTURE_LINK_TYPES } from '@/lib/game/structure/vocabulary';
import { check, checkGame, done, ENDING, gameOf, has, said, START, type EntrySpec, type LinkSpec } from '../../../helpers/structure-games';

const states = (r: ReturnType<typeof checkStructure>) => Object.fromEntries(r.checks.map((c) => [c.id, c.reason === null ? c.state : `${c.state} ${c.reason}`]));

/** A game with one of every finding a cut read must not make. */
const troubled: EntrySpec[] = [
    ['hall', 'LEVEL', START],
    ['yard', 'LEVEL', ENDING],
    ['cellar', 'LEVEL'],
    ['pit', 'LEVEL'],
    ['maze', 'LEVEL'],
    ['vault', 'LEVEL'],
    ['key', 'ITEM'],
    ['seal', 'ITEM'],
    ['spare', 'ITEM'],
    ['coin', 'RESOURCE', { cap: 5 }],
    ['gem', 'RESOURCE'],
    ['mill', 'MECHANIC'],
    ['oath', 'QUEST'],
    ['vow', 'QUEST'],
];
const troubledLinks: LinkSpec[] = [
    ['hall', 'leads_to', 'yard', has('gone')],
    ['hall', 'leads_to', 'pit'],
    ['hall', 'leads_to', 'maze', has('coin', 9)],
    ['maze', 'leads_to', 'pit'],
    ['hall', 'leads_to', 'vault', has('key')],
    ['vault', 'leads_to', 'yard', has('seal')],
    ['key', 'found_in', 'vault'],
    ['mill', 'consumes', 'coin'],
    ['mill', 'produces', 'gem'],
    ['oath', 'requires', 'vow'],
    ['vow', 'requires', 'oath'],
];

it('one link past what may be read: nothing that rests on a missing link is said, and the cut is named on every check', () => {
    const whole = checkStructure(gameOf(troubled, troubledLinks));
    expect(new Set(whole.findings.map((f) => f.finding))).toEqual(new Set(STRUCTURE_FINDINGS));
    const cut = checkStructure(gameOf(troubled, troubledLinks, { cut: true }));
    expect(new Set(cut.findings.map((f) => f.finding))).toEqual(new Set(['BROKEN_CONDITION', 'ABOVE_CAP', 'QUEST_RING']));
    expect(states(cut)).toEqual({
        UNREACHABLE: 'NOT_ASSESSED CUT',
        DEAD_END: 'NOT_ASSESSED CUT',
        TRAP: 'NOT_ASSESSED CUT',
        LOCKED_BEHIND_ITSELF: 'NOT_ASSESSED CUT',
        QUEST_RING: 'PARTLY CUT',
        BROKEN_CONDITION: 'PARTLY CUT',
        NOT_DECIDED: 'NOT_ASSESSED CUT',
        SOURCE_NOT_SAID: 'NOT_ASSESSED CUT',
        CONDITION_WITHOUT_LINK: 'NOT_ASSESSED CUT',
        ABOVE_CAP: 'PARTLY CUT',
        USED_NOWHERE: 'NOT_ASSESSED CUT',
        SPENT_NEVER_MADE: 'NOT_ASSESSED CUT',
        MADE_NEVER_SPENT: 'NOT_ASSESSED CUT',
    });
});

it('a cut read that lost the condition of a way does not say that nothing says how its openers combine', () => {
    const entries: EntrySpec[] = [['hall', 'LEVEL', START], ['vault', 'LEVEL', ENDING], ['key', 'ITEM'], ['pick', 'ITEM']];
    const links: LinkSpec[] = [['hall', 'leads_to', 'vault'], ['key', 'opens', 'vault'], ['pick', 'opens', 'vault'], ['key', 'found_in', 'hall'], ['pick', 'found_in', 'hall']];
    expect(said(checkGame(entries, links), 'NOT_DECIDED')).toHaveLength(1);
    expect(said(checkStructure(gameOf(entries, links, { cut: true })), 'NOT_DECIDED')).toEqual([]);
});

it('a cut read never says what the whole one does not, over the whole set', () => {
    for (const c of structureCases) {
        const game = gameOfCase(c);
        const whole = new Set(checkStructure(game).findings.map((f) => JSON.stringify([f.finding, f.entry, f.way])));
        const more = checkStructure({ ...game, cut: true }).findings.filter((f) => !whole.has(JSON.stringify([f.finding, f.entry, f.way])));
        expect([c.id, more.map((f) => f.finding)]).toEqual([c.id, []]);
    }
});

it('no start marked: the walks and the lock loop are not assessed, and an item used nowhere is still found', () => {
    const r = checkGame([['hall', 'LEVEL'], ['yard', 'LEVEL', ENDING], ['spoon', 'ITEM'], ['oath', 'QUEST'], ['vow', 'QUEST']], [['hall', 'leads_to', 'yard'], ['oath', 'requires', 'vow'], ['vow', 'requires', 'oath']]);
    for (const id of ['UNREACHABLE', 'DEAD_END', 'TRAP'] as const) expect(check(r, id)).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NO_START', over: 2, found: 0 });
    // No way has a lock, so there is nothing to ask of the loop before a start is even missed.
    expect(check(r, 'LOCKED_BEHIND_ITSELF')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NOTHING' });
    expect(said(r, 'USED_NOWHERE').map((f) => f.entry)).toEqual(['spoon']);
    expect(said(r, 'QUEST_RING')).toHaveLength(1);
});

it('no ending marked: a place that stops the game is not called a dead end, and a place out of reach is still said', () => {
    const r = checkGame([['hall', 'LEVEL', START], ['pit', 'LEVEL'], ['attic', 'LEVEL']], [['hall', 'leads_to', 'pit']]);
    expect(check(r, 'DEAD_END')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NO_ENDING' });
    expect(check(r, 'TRAP')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NO_ENDING' });
    expect(r.findings.map((f) => [f.finding, f.entry])).toEqual([['UNREACHABLE', 'attic']]);
});

it('no link at all: only what a condition alone answers is asked', () => {
    const r = checkGame([['hall', 'LEVEL', START], ['spoon', 'ITEM'], ['oath', 'QUEST', { needs: has('gone') }]], []);
    expect(r.findings.map((f) => f.finding)).toEqual(['BROKEN_CONDITION']);
    expect(check(r, 'UNREACHABLE')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NO_LINKS' });
    expect(check(r, 'USED_NOWHERE')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NO_LINKS' });
    expect(check(r, 'BROKEN_CONDITION')).toEqual({ id: 'BROKEN_CONDITION', state: 'RAN', reason: null, over: 1, found: 1 });
});

it('no link at all: quests that wait for each other in their conditions alone are still a ring, and a cap is still held', () => {
    const r = checkGame([['oath', 'QUEST', { needs: done('vow') }], ['vow', 'QUEST', { needs: done('oath') }], ['coin', 'RESOURCE', { cap: 3 }], ['toll', 'QUEST', { needs: has('coin', 5) }]], []);
    expect(r.findings.map((f) => f.finding).sort()).toEqual(['ABOVE_CAP', 'QUEST_RING']);
    expect(said(r, 'QUEST_RING')[0]!.ring!.map((p) => p.entry).sort()).toEqual(['oath', 'vow']);
    expect(check(r, 'QUEST_RING')).toEqual({ id: 'QUEST_RING', state: 'RAN', reason: null, over: 3, found: 1 });
    expect(check(r, 'ABOVE_CAP')).toMatchObject({ state: 'RAN', reason: null, found: 1 });
    expect(check(r, 'NOT_DECIDED')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NO_LINKS' });
});

it('an empty game: nothing is assessed, and nothing is said to be fine', () => {
    const r = checkGame([], []);
    expect(r.findings).toEqual([]);
    expect(r.checks.map((c) => c.state)).toEqual(STRUCTURE_FINDINGS.map(() => 'NOT_ASSESSED'));
});

it('a check that ran counts what it was made over', () => {
    const r = checkGame([['hall', 'LEVEL', START], ['yard', 'LEVEL', ENDING], ['oath', 'QUEST', { needs: has('coin', 3) }], ['coin', 'RESOURCE', { startAmount: 5, cap: 5 }]], [['hall', 'leads_to', 'yard', done('oath')], ['oath', 'opens', 'yard'], ['coin', 'opens', 'oath']]);
    expect(r.findings).toEqual([]);
    expect(Object.fromEntries(r.checks.map((c) => [c.id, c.over]))).toMatchObject({ UNREACHABLE: 2, LOCKED_BEHIND_ITSELF: 1, QUEST_RING: 1, CONDITION_WITHOUT_LINK: 2, ABOVE_CAP: 1, NOT_DECIDED: 2, SPENT_NEVER_MADE: 1 });
});

it('the same game read in another order says the same', () => {
    const forward = checkStructure(gameOf(troubled, troubledLinks));
    const game = gameOf(troubled, troubledLinks);
    const back = checkStructure({ ...game, entries: [...game.entries].reverse(), links: [...game.links].reverse() });
    const short = (r: typeof forward) => r.findings.map((f) => JSON.stringify([f.finding, f.ring ? null : [f.entry, f.way, f.detail, [...f.others].sort()]])).sort();
    expect(short(back)).toEqual(short(forward));
    expect(back.checks).toEqual(forward.checks);
});

it('every link between two entries the checks read is read, or named here with why not', () => {
    const NOT_READ: Record<string, string> = {
        runs_through: 'a round of play running through a mechanic: neither is judged, and the economy’s part reads it',
        serves: 'an encounter serving a quest gives neither a source nor a lock',
    };
    const kinds: ReadonlySet<string> = new Set(STRUCTURE_KINDS);
    const between = SHIPPED_GAME_KINDS.filter((k) => kinds.has(k)).flatMap((k) => getTemplate(k).relationTypes.filter((r) => r.targetKinds.some((t) => kinds.has(t))));
    const read: readonly string[] = STRUCTURE_LINK_TYPES;
    expect([...new Set(between.map((r) => r.key))].filter((key) => !read.includes(key)).sort()).toEqual(Object.keys(NOT_READ).sort());
    // And none of those it reads can end at an entry it does not.
    expect(between.filter((r) => read.includes(r.key)).flatMap((r) => r.targetKinds.filter((t) => !kinds.has(t)))).toEqual([]);
});

it('the game’s wording never calls a game balanced, nor says that it has no problems', () => {
    const wording = readFileSync('messages/game/en.json', 'utf8') + readFileSync('docs/user/how-to/game-structure.md', 'utf8');
    expect(wording).not.toMatch(/balanced|no problems/i);
});

it('what opens a level is read once for the level, however many ways to it carry a condition', () => {
    const graphModule = jest.requireActual<typeof import('@/lib/game/structure/graph')>('@/lib/game/structure/graph');
    const asked = jest.spyOn(graphModule, 'openersFor');
    try {
        const counts = [50, 200].map((ways) => {
            asked.mockClear();
            const entries: EntrySpec[] = [['room', 'LEVEL', ENDING], ['key', 'ITEM']];
            const links: LinkSpec[] = [['key', 'opens', 'room'], ['key', 'found_in', 'level0']];
            for (let i = 0; i < ways; i += 1) {
                entries.push([`level${i}`, 'LEVEL', START]);
                links.push([`level${i}`, 'leads_to', 'room', has('key')]);
            }
            expect(checkGame(entries, links).findings).toEqual([]);
            return asked.mock.calls.length;
        });
        expect(counts).toEqual([1, 1]);
    } finally {
        asked.mockRestore();
    }
});
