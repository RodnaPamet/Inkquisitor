/**
 * The game input shape (17.1): the engine, unchanged, answers what the research trial said it would, now as a test of
 * the repository. A loop of three invented resources is TRUE with its path, and stays TRUE with a part cut; "nothing
 * else loops" is NOT_FOUND only when every listed part was read, and UNKNOWN naming the part otherwise; "earned and
 * never spent" is never TRUE over a recorded study and is TRUE over the author's own complete table; a lesson before
 * its test is TRUE in the captured order, and an order seen once is never the fixed one.
 *
 * Every game here is invented for the test: ore becomes coin, coin buys a pick, a pick gives ore and fame.
 */
import { gameCode, GAME_MOVES } from '@/lib/game/dissection/vocabulary';
import {
    absenceMayBeWorded,
    assessGamePatterns,
    GAME_INPUT_COLUMNS,
    GAME_SLOT_KEYS,
    GAME_TURNS_INTO,
    gameArgRelation,
    gameFinding,
    gameInput,
    gameInputProblems,
    gamePatternRule,
    gameProgram,
    type GameAssessment,
    type GameDissection,
    type GamePatternDef,
    type GamePatternPurpose,
} from '@/lib/game/dissection/input-shape';
import { compile } from '@/lib/tensor-logic';

const M = (code: (typeof GAME_MOVES)[number]['code']) => gameCode(code);
const K = (kind: string) => gameCode(kind);

/** The mine: three things that turn into one another, and fame, which is earned and goes nowhere. */
function mine(over: Partial<GameDissection> = {}): GameDissection {
    return {
        basis: 'RECORDED',
        parts: [
            { key: 'quarry', state: 'READ' },
            { key: 'market', state: 'READ' },
            { key: 'smithy', state: 'READ' },
        ],
        sessions: ['evening-1', 'evening-2'],
        entities: [
            { key: 'ore', kind: K('RESOURCE') },
            { key: 'coin', kind: K('RESOURCE') },
            { key: 'pick', kind: K('ITEM') },
            { key: 'fame', kind: K('RESOURCE') },
            { key: 'dodging', kind: K('SKILL') },
            { key: 'gate', kind: K('PLACE') },
            { key: 'rockfall', kind: K('OPPONENT') },
        ],
        occurrences: [
            { key: 'sell', move: M('TURN_INTO'), part: 'market', at: { session: 'evening-1', offset: 100 }, args: { takes: 'ore', gives: 'coin' } },
            { key: 'buy', move: M('SPEND'), part: 'smithy', at: { session: 'evening-1', offset: 200 }, args: { takes: 'coin', gives: 'pick' } },
            { key: 'dig', move: M('EARN'), part: 'quarry', at: { session: 'evening-1', offset: 300 }, args: { takes: 'pick', gives: 'ore' } },
            { key: 'praise', move: M('EARN'), part: 'quarry', at: { session: 'evening-1', offset: 310 }, args: { takes: 'pick', gives: 'fame' } },
            { key: 'lesson', move: M('SHOW_HOW'), part: 'quarry', at: { session: 'evening-1', offset: 20 }, args: { skill: 'dodging' } },
            { key: 'trial', move: M('TEST_A_SKILL'), part: 'quarry', at: { session: 'evening-2', offset: 5 }, args: { skill: 'dodging', tester: 'rockfall' } },
        ],
        ties: [],
        spans: [],
        fixedOrder: [],
        ...over,
    };
}

const LOOP: GamePatternDef = {
    name: 'Loop',
    roles: ['thing'],
    steps: [{ key: 'used', move: M('TURN_INTO'), slots: { takes: 'thing' } }],
    constraints: [{ kind: 'LEADS_BACK_TO', from: 'thing', to: 'thing' }],
};
/** Any action that takes the thing, so that every thing in the loop is asked about, whichever move it enters by. */
const LOOPS: GamePatternDef[] = (['TURN_INTO', 'SPEND', 'EARN'] as const).map((move) => ({
    name: `Loop${move.replace(/_/g, '')}`,
    roles: ['thing'],
    steps: [{ key: 'used', move: M(move), slots: { takes: 'thing' } }],
    constraints: [{ kind: 'LEADS_BACK_TO', from: 'thing', to: 'thing' }],
}));

const EARNED_NEVER_SPENT: GamePatternDef = {
    name: 'EarnedNeverSpent',
    roles: ['thing'],
    steps: [{ key: 'earned', move: M('EARN'), slots: { gives: 'thing' } }],
    // No way out of any kind was seen: it is not spent, not turned into anything, and not used to earn anything.
    constraints: [
        { kind: 'NOT', steps: [{ move: M('SPEND'), slots: { takes: 'thing' } }] },
        { kind: 'NOT', steps: [{ move: M('TURN_INTO'), slots: { takes: 'thing' } }] },
        { kind: 'NOT', steps: [{ move: M('EARN'), slots: { takes: 'thing' } }] },
    ],
};

const TAUGHT_THEN_TESTED = (order: 'CAPTURED' | 'FIXED'): GamePatternDef => ({
    name: 'TaughtThenTested',
    roles: ['skill'],
    steps: [
        { key: 'taught', move: M('SHOW_HOW'), slots: { skill: 'skill' } },
        { key: 'tested', move: M('TEST_A_SKILL'), slots: { skill: 'skill' } },
    ],
    constraints: [{ kind: 'BEFORE', a: 'taught', b: 'tested', order }],
});

function assess(defs: readonly GamePatternDef[], d: GameDissection, purpose: GamePatternPurpose = 'MATCH'): GameAssessment {
    const r = assessGamePatterns(defs, d, purpose);
    if (!r.ok) throw new Error(JSON.stringify({ problems: r.problems, refusals: r.refusals }));
    return r.assessment;
}

describe('the shape names what the vocabulary names', () => {
    it('one Arg relation a slot key, each declared over an occurrence and an entity, and no input of arity over two', () => {
        expect(GAME_SLOT_KEYS).toEqual([...new Set(GAME_MOVES.flatMap((m) => m.slots.map((s) => s.key)))].sort());
        for (const slot of GAME_SLOT_KEYS) expect(GAME_INPUT_COLUMNS[gameArgRelation(slot)]).toEqual(['occ', 'entity']);
        for (const columns of Object.values(GAME_INPUT_COLUMNS)) expect(columns.length).toBeLessThanOrEqual(2);
    });

    it('builds a program the unchanged engine compiles, with no STORY order: the fixed order is never a rank', () => {
        const rule = gamePatternRule(TAUGHT_THEN_TESTED('FIXED'));
        if (!rule.ok) throw new Error('refused');
        const program = gameProgram([rule.rule], 'EXTRACTED');
        expect(program.orders).toEqual({ TELLING: 'Pos' });
        expect(rule.rule.body).toContainEqual({ kind: 'CLOSURE', rel: 'FixedBefore', from: 's_taught', to: 's_tested' });
        expect(compile(program).ok).toBe(true);
    });

    it('adds the one derived head, "turns into", only for a rule that reads it', () => {
        const loop = gamePatternRule(LOOP);
        const plain = gamePatternRule(TAUGHT_THEN_TESTED('CAPTURED'));
        if (!loop.ok || !plain.ok) throw new Error('refused');
        expect(gameProgram([loop.rule], 'EXTRACTED').rules.map((r) => r.head.rel)).toEqual(['Loop', GAME_TURNS_INTO]);
        expect(gameProgram([plain.rule], 'EXTRACTED').rules.map((r) => r.head.rel)).toEqual(['TaughtThenTested']);
    });
});

describe('a loop', () => {
    it('of three invented resources is TRUE, each with the path that leads back to it', () => {
        const a = assess(LOOPS, mine());
        const ore = gameFinding(a, 'LoopTURNINTO', ['ore']);
        expect(ore).toMatchObject({ value: 'TRUE', keys: ['ore'], paths: [['ore', 'coin', 'pick', 'ore']] });
        expect(gameFinding(a, 'LoopSPEND', ['coin'])).toMatchObject({ value: 'TRUE', paths: [['coin', 'pick', 'ore', 'coin']] });
        expect(gameFinding(a, 'LoopEARN', ['pick'])).toMatchObject({ value: 'TRUE', paths: [['pick', 'ore', 'coin', 'pick']] });
    });

    it('once seen stays seen: a part that was cut takes no loop away', () => {
        const a = assess(LOOPS, mine({ parts: [{ key: 'quarry', state: 'READ' }, { key: 'market', state: 'READ' }, { key: 'smithy', state: 'CUT' }] }));
        expect(gameFinding(a, 'LoopTURNINTO', ['ore'])).toMatchObject({ value: 'TRUE', paths: [['ore', 'coin', 'pick', 'ore']] });
    });

    it('"nothing else loops" is NOT_FOUND only when every listed part was read, and then a page may word it as an absence', () => {
        const a = assess(LOOPS, mine());
        const fame = gameFinding(a, 'LoopEARN', ['fame']);
        expect(fame).toEqual({ value: 'NOT_FOUND' });
        expect(absenceMayBeWorded(fame)).toBe(true);
    });

    it('with one part CUT, "nothing else loops" is UNKNOWN and names the part', () => {
        const a = assess(LOOPS, mine({ parts: [{ key: 'quarry', state: 'READ' }, { key: 'market', state: 'READ' }, { key: 'smithy', state: 'CUT' }] }));
        const fame = gameFinding(a, 'LoopEARN', ['fame']);
        expect(fame).toMatchObject({ value: 'UNKNOWN', parts: ['smithy'] });
        expect(fame.value === 'UNKNOWN' && fame.reasons.some((r) => r.code === 'UNCOVERED_UNIT')).toBe(true);
        expect(absenceMayBeWorded(fame)).toBe(false);
    });
});

describe('"earned and never spent"', () => {
    it('is never TRUE over recorded evidence, every part read or not: a "not" over what was recorded finds no way, it does not prove there is none', () => {
        for (const state of ['READ', 'CUT']) {
            const a = assess([EARNED_NEVER_SPENT], mine({ parts: [{ key: 'quarry', state: 'READ' }, { key: 'market', state: 'READ' }, { key: 'smithy', state }] }), 'FINDINGS');
            const fame = gameFinding(a, 'EarnedNeverSpent', ['fame']);
            expect(fame.value).toBe('UNKNOWN');
            expect(fame.value === 'UNKNOWN' && fame.reasons.length > 0 && fame.reasons.every((r) => r.code.startsWith('NEGATION_OVER_'))).toBe(true);
            expect(gameFinding(a, 'EarnedNeverSpent').value).not.toBe('TRUE');
            expect(absenceMayBeWorded(fame)).toBe(false);
        }
    });

    it('is TRUE over the author\'s own complete table, and FALSE there for what is spent', () => {
        const a = assess([EARNED_NEVER_SPENT], mine({ basis: 'OWN_TABLE' }), 'FINDINGS');
        expect(gameFinding(a, 'EarnedNeverSpent', ['fame'])).toMatchObject({ value: 'TRUE', keys: ['fame'] });
        expect(gameFinding(a, 'EarnedNeverSpent', ['ore'])).toEqual({ value: 'FALSE' });
    });

    it('a pattern may negate only as a query that reports findings', () => {
        const r = gamePatternRule(EARNED_NEVER_SPENT, 'MATCH');
        expect(r.ok === false && r.problems.map((p) => p.code)).toEqual(['NEGATION_ONLY_IN_FINDINGS', 'NEGATION_ONLY_IN_FINDINGS', 'NEGATION_ONLY_IN_FINDINGS']);
    });
});

describe('two orders, never mixed', () => {
    it('a lesson before its test is TRUE in the captured order, naming both occurrences', () => {
        const a = assess([TAUGHT_THEN_TESTED('CAPTURED')], mine());
        const found = gameFinding(a, 'TaughtThenTested', ['dodging']);
        expect(found.value).toBe('TRUE');
        expect(found.value === 'TRUE' && Object.fromEntries(found.witness.binding)).toMatchObject({ s_taught: 'lesson', s_tested: 'trial' });
    });

    it('an order seen once is never FIXED: with no lock cited, a pattern that needs the fixed order is NOT_ASSESSED', () => {
        const a = assess([TAUGHT_THEN_TESTED('FIXED')], mine());
        const found = gameFinding(a, 'TaughtThenTested', ['dodging']);
        expect(found).toEqual({ value: 'NOT_ASSESSED', reason: 'NO_FIXED_ORDER' });
        expect(gameFinding(a, 'TaughtThenTested')).toEqual({ value: 'NOT_ASSESSED', reason: 'NO_FIXED_ORDER' });
        expect(absenceMayBeWorded(found)).toBe(false);
    });

    it('nor is it fixed by being seen in every session: the captured ranks never reach the fixed order', () => {
        const d = mine();
        const built = gameInput(d);
        if (!built.ok) throw new Error('refused');
        expect(built.input.relations.FixedBefore!.tuples).toEqual([]);
        expect(built.input.ranks!.Pos!.entries.length).toBe(d.occurrences.length);
    });

    /** The gate cannot be passed without dodging: the way was opened to the one who could. */
    const OPENED = { key: 'opened', move: M('OPEN_THE_WAY'), part: 'quarry', at: { session: 'evening-1', offset: 400 }, args: { opens: 'gate', needs: 'dodging' } };
    const BEYOND = { key: 'beyond', move: M('TELL_IN_A_SCENE'), part: 'quarry', at: { session: 'evening-1', offset: 500 }, args: { about: 'gate' } };
    const gated = (fixedOrder: GameDissection['fixedOrder'], more: GameDissection['occurrences'] = []): GameDissection => mine({ occurrences: [...mine().occurrences, OPENED, BEYOND, ...more], fixedOrder });
    const TAUGHT_BEFORE = (move: 'OPEN_THE_WAY' | 'TELL_IN_A_SCENE', slot: string): GamePatternDef => ({
        name: 'TaughtBefore',
        roles: ['skill', 'place'],
        steps: [
            { key: 'taught', move: M('SHOW_HOW'), slots: { skill: 'skill' } },
            { key: 'there', move: M(move), slots: { [slot]: 'place' } },
        ],
        constraints: [{ kind: 'BEFORE', a: 'taught', b: 'there', order: 'FIXED' }],
    });

    it('a lock that was seen fixes the pair it is about, and no other pair', () => {
        const d = gated([{ before: 'lesson', after: 'opened', lock: 'opened' }]);
        expect(gameInputProblems(d)).toEqual([]);
        expect(gameFinding(assess([TAUGHT_BEFORE('OPEN_THE_WAY', 'opens')], d), 'TaughtBefore', ['dodging', 'gate']).value).toBe('TRUE');
        // The lesson and its test were seen in that order too, and the lock says nothing of them: looked for among
        // the locks cited, and not found.
        expect(gameFinding(assess([TAUGHT_THEN_TESTED('FIXED')], d), 'TaughtThenTested', ['dodging'])).toEqual({ value: 'NOT_FOUND' });
    });

    it('what a lock fixes carries on: before the way opened, and so before what lies past it', () => {
        const d = gated([
            { before: 'lesson', after: 'opened', lock: 'opened' },
            { before: 'opened', after: 'beyond', lock: 'opened' },
        ]);
        expect(gameInputProblems(d)).toEqual([]);
        expect(gameFinding(assess([TAUGHT_BEFORE('TELL_IN_A_SCENE', 'about')], d), 'TaughtBefore', ['dodging', 'gate']).value).toBe('TRUE');
    });

    it('a lock cited for a pair it is not about is refused: one lock seen somewhere fixes nothing elsewhere', () => {
        // Neither end has to do with the gate or with dodging.
        expect(gameInputProblems(gated([{ before: 'sell', after: 'buy', lock: 'opened' }]))).toEqual([
            { code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: 'fixedOrder[0].after' },
            { code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: 'fixedOrder[0].before' },
        ]);
        // The test of dodging is not at the gate: the lesson comes before the GATE for everyone, not before the test.
        expect(gameInputProblems(gated([{ before: 'lesson', after: 'trial', lock: 'opened' }]))).toEqual([{ code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: 'fixedOrder[0].after' }]);
        // The pair the wrong way round.
        expect(gameInputProblems(gated([{ before: 'beyond', after: 'lesson', lock: 'opened' }]))).toEqual([
            { code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: 'fixedOrder[0].after' },
            { code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: 'fixedOrder[0].before' },
        ]);
    });

    it('a lock that names no need shows no order, and being barred is never an end of a fixed pair', () => {
        const blank = { key: 'blank', move: M('BAR_THE_WAY'), part: 'quarry', args: { bars: 'gate' } };
        expect(gameInputProblems(gated([{ before: 'lesson', after: 'beyond', lock: 'blank' }], [blank]))).toEqual([{ code: 'LOCK_NAMES_NO_NEED', path: 'fixedOrder[0].lock' }]);
        const barred = { key: 'barred', move: M('BAR_THE_WAY'), part: 'quarry', args: { bars: 'gate', needs: 'dodging' } };
        // A barring is evidence of the lock, and fixes the lesson before what lies past the gate.
        expect(gameInputProblems(gated([{ before: 'lesson', after: 'beyond', lock: 'barred' }], [barred]))).toEqual([]);
        // It is what happened to the one who came without: nobody is held to it, before or after.
        expect(gameInputProblems(gated([{ before: 'lesson', after: 'barred', lock: 'barred' }], [barred]))).toEqual([{ code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: 'fixedOrder[0].after' }]);
        expect(gameInputProblems(gated([{ before: 'barred', after: 'beyond', lock: 'barred' }], [barred]))).toEqual([{ code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: 'fixedOrder[0].before' }]);
    });

    it('a fixed pair with no lock, or one whose "lock" is some other move, is refused', () => {
        expect(gameInputProblems(mine({ fixedOrder: [{ before: 'lesson', after: 'trial', lock: 'sell' }] }))).toEqual([{ code: 'FIXED_NEEDS_A_LOCK', path: 'fixedOrder[0].lock' }]);
        expect(gameInputProblems(mine({ fixedOrder: [{ before: 'lesson', after: 'trial', lock: 'nothing' }] }))).toEqual([{ code: 'FIXED_NEEDS_A_LOCK', path: 'fixedOrder[0].lock' }]);
    });

    it('the author\'s own complete table is no different: with no lock entered, a fixed order is NOT_ASSESSED, never FALSE', () => {
        const a = assess([TAUGHT_THEN_TESTED('FIXED')], mine({ basis: 'OWN_TABLE' }));
        expect(gameFinding(a, 'TaughtThenTested', ['dodging'])).toEqual({ value: 'NOT_ASSESSED', reason: 'NO_FIXED_ORDER' });
        // With a lock entered, the table is complete: a pair it does not fix is not fixed.
        const withLock = assess([TAUGHT_THEN_TESTED('FIXED')], { ...gated([{ before: 'lesson', after: 'opened', lock: 'opened' }]), basis: 'OWN_TABLE' });
        expect(gameFinding(withLock, 'TaughtThenTested', ['dodging'])).toEqual({ value: 'FALSE' });
    });

    it('an occurrence known from outside the run has no place in it: a comparison over it is UNKNOWN, never guessed', () => {
        const d = mine({ occurrences: mine().occurrences.map((o) => (o.key === 'lesson' ? { key: o.key, move: o.move, part: o.part, args: o.args } : o)) });
        const found = gameFinding(assess([TAUGHT_THEN_TESTED('CAPTURED')], d), 'TaughtThenTested', ['dodging']);
        expect(found.value).toBe('UNKNOWN');
        expect(found.value === 'UNKNOWN' && found.reasons.map((r) => r.code)).toContain('UNRANKED');
    });

    it('"between" is read in the captured order alone', () => {
        const r = gamePatternRule(
            { ...TAUGHT_THEN_TESTED('CAPTURED'), constraints: [{ kind: 'NOT_BETWEEN', start: 'taught', end: 'tested', order: 'FIXED', step: { move: M('FAIL'), slots: {} } }] },
            'FINDINGS',
        );
        expect(r.ok === false && r.problems).toEqual([{ code: 'BETWEEN_NEEDS_CAPTURED', path: 'constraints[0].order' }]);
    });
});

describe('spans and ties', () => {
    it('a step inside a span of the run, and one outside it', () => {
        const d = mine({
            entities: [...mine().entities, { key: 'pit', kind: K('PLACE') }],
            spans: [{ key: 'visit', of: 'pit', opens: { session: 'evening-1', offset: 250 }, closes: { session: 'evening-1', offset: 350 } }],
        });
        const dug: GamePatternDef = {
            name: 'DugThere',
            roles: ['thing', 'place'],
            steps: [{ key: 'dug', move: M('EARN'), slots: { gives: 'thing' } }],
            spans: [{ key: 'stay', of: 'place' }],
            constraints: [{ kind: 'INSIDE', item: 'dug', span: 'stay' }],
        };
        const a = assess([dug], d);
        expect(gameFinding(a, 'DugThere', ['ore', 'pit']).value).toBe('TRUE');
        expect(gameFinding(a, 'DugThere', ['coin', 'pit']).value).toBe('NOT_FOUND');
    });

    it('a symmetric tie reads the same from both ends, and never ties a thing to itself', () => {
        const d = mine({ ties: [{ key: 'rivals', tie: K('COMPETES_WITH'), a: 'ore', b: 'fame' }] });
        const rivals: GamePatternDef = { name: 'Rivals', roles: ['one', 'other'], steps: [{ key: 'got', move: M('EARN'), slots: { gives: 'one' } }], ties: [{ tie: K('COMPETES_WITH'), a: 'one', b: 'other' }] };
        const a = assess([rivals], d);
        expect(gameFinding(a, 'Rivals', ['ore', 'fame']).value).toBe('TRUE');
        expect(gameFinding(a, 'Rivals', ['fame', 'ore']).value).toBe('TRUE');
        expect(gameFinding(a, 'Rivals', ['ore', 'ore']).value).toBe('NOT_FOUND');
    });
});

describe('a dissection is checked against the vocabulary, every problem at once', () => {
    it('accepts the mine', () => {
        expect(gameInputProblems(mine())).toEqual([]);
    });

    it.each([
        ['a bare code is not ours', { occurrences: [{ key: 'x', move: 'EARN', part: 'quarry', args: { gives: 'ore' } }] }, [{ code: 'UNKNOWN_MOVE', path: 'occurrences[0].move' }]],
        ['a story code is not ours', { occurrences: [{ key: 'x', move: 'BAR_THE_WAY', part: 'quarry', args: {} }] }, [{ code: 'UNKNOWN_MOVE', path: 'occurrences[0].move' }]],
        ['a kind without the prefix', { entities: [{ key: 'ore', kind: 'RESOURCE' }], occurrences: [] }, [{ code: 'UNKNOWN_KIND', path: 'entities[0].kind' }]],
        ['a slot the move does not have', { occurrences: [{ key: 'x', move: M('FAIL'), part: 'quarry', args: { cause: 'rockfall', gives: 'ore' } }] }, [{ code: 'UNKNOWN_SLOT', path: 'occurrences[0].args.gives' }]],
        ['a required slot left out', { occurrences: [{ key: 'x', move: M('TURN_INTO'), part: 'quarry', args: { takes: 'ore' } }] }, [{ code: 'SLOT_REQUIRED', path: 'occurrences[0].args.gives' }]],
        ['a kind the slot does not accept', { occurrences: [{ key: 'x', move: M('EARN'), part: 'quarry', args: { gives: 'gate' } }] }, [{ code: 'KIND_NOT_ACCEPTED', path: 'occurrences[0].args.gives' }]],
        ['an action that gives back what it takes', { occurrences: [{ key: 'x', move: M('TURN_INTO'), part: 'quarry', args: { takes: 'ore', gives: 'ore' } }] }, [{ code: 'SAME_TAKES_AND_GIVES', path: 'occurrences[0].args.gives' }]],
        ['a part the author did not list', { occurrences: [{ key: 'x', move: M('FAIL'), part: 'cellar', args: { cause: 'rockfall' } }] }, [{ code: 'UNKNOWN_PART', path: 'occurrences[0].part' }]],
        ['no part, in a recorded study', { occurrences: [{ key: 'x', move: M('FAIL'), args: { cause: 'rockfall' } }] }, [{ code: 'PART_REQUIRED', path: 'occurrences[0].part' }]],
        ['a session that is not of the run', { occurrences: [{ key: 'x', move: M('FAIL'), part: 'quarry', at: { session: 'evening-9', offset: 1 }, args: { cause: 'rockfall' } }] }, [{ code: 'UNKNOWN_SESSION', path: 'occurrences[0].at.session' }]],
        ['a part state that is neither', { parts: [{ key: 'quarry', state: 'REFUSED' }, { key: 'market', state: 'READ' }, { key: 'smithy', state: 'READ' }] }, [{ code: 'BAD_PART_STATE', path: 'parts[0].state' }]],
        ['a name for a key', { entities: [...mine().entities, { key: 'The Old Gate', kind: K('PLACE') }] }, [{ code: 'BAD_KEY', path: 'entities[7].key' }]],
        ['a tie between kinds it does not join', { ties: [{ key: 't', tie: K('SHOWN_BY'), a: 'ore', b: 'coin' }] }, [{ code: 'TIE_END_KIND', path: 'ties[0].b' }]],
        ['a basis that is neither', { basis: 'GUESSED' }, [{ code: 'BAD_BASIS', path: 'basis' }]],
    ] as const)('%s', (_name, over, problems) => {
        expect(gameInputProblems(mine(over as unknown as Partial<GameDissection>))).toEqual(problems);
    });

    it('a complete table has no part cut: it is complete by the author\'s own statement', () => {
        expect(gameInputProblems(mine({ basis: 'OWN_TABLE', parts: [{ key: 'quarry', state: 'READ' }, { key: 'market', state: 'READ' }, { key: 'smithy', state: 'CUT' }] }))).toEqual([
            { code: 'OWN_TABLE_PART_CUT', path: 'parts[2].state' },
        ]);
    });

    it('a fixed order that turns back on itself is refused', () => {
        const open = (key: string) => ({ key, move: M('OPEN_THE_WAY'), part: 'quarry', args: { opens: 'gate', needs: 'dodging' } });
        expect(
            gameInputProblems(
                mine({
                    occurrences: [...mine().occurrences, open('first'), open('second')],
                    fixedOrder: [
                        { before: 'first', after: 'second', lock: 'first' },
                        { before: 'second', after: 'first', lock: 'first' },
                    ],
                }),
            ),
        ).toEqual([{ code: 'FIXED_ORDER_CYCLE', path: 'fixedOrder' }]);
    });

    it('nothing recorded is NOT_ASSESSED, never an absence (rule 6)', () => {
        const empty: GameDissection = { basis: 'RECORDED', parts: [{ key: 'quarry', state: 'READ' }], sessions: [], entities: [], occurrences: [], ties: [], spans: [], fixedOrder: [] };
        expect(gameFinding(assess(LOOPS, empty), 'LoopEARN')).toEqual({ value: 'NOT_ASSESSED', reason: 'NOTHING_RECORDED' });
    });
});

describe('a pattern is checked before it is a rule', () => {
    it.each([
        ['a role nothing fills', { ...LOOP, roles: ['thing', 'other'] }, [{ code: 'ROLE_UNBOUND', path: 'roles[1]' }]],
        ['a name the shape bears', { ...LOOP, name: 'TurnsInto' }, [{ code: 'PATTERN_NAME', path: 'name' }]],
        ['a bare move code', { ...LOOP, steps: [{ key: 'used', move: 'TURN_INTO', slots: { takes: 'thing' } }] }, [
            { code: 'ROLE_UNBOUND', path: 'roles[0]' },
            { code: 'UNKNOWN_MOVE', path: 'steps[0].move' },
        ]],
        ['a loop through what cannot be held', { name: 'CauseLoop', roles: ['cause'], steps: [{ key: 'failed', move: M('FAIL'), slots: { cause: 'cause' } }], constraints: [{ kind: 'LEADS_BACK_TO', from: 'cause', to: 'cause' }] }, [
            { code: 'ROLE_KINDS_DISJOINT', path: 'roles[0]' },
        ]],
        ['an order that is neither', { ...TAUGHT_THEN_TESTED('CAPTURED'), constraints: [{ kind: 'BEFORE', a: 'taught', b: 'tested', order: 'TELLING' }] }, [{ code: 'UNKNOWN_ORDER', path: 'constraints[0].order' }]],
    ] as const)('%s', (_name, def, problems) => {
        const r = gamePatternRule(def as unknown as GamePatternDef);
        expect(r.ok === false && r.problems).toEqual(problems);
    });

    it('a role a LEADS_BACK_TO arrives at is filled by it, once the role it starts from is', () => {
        const reaches: GamePatternDef = { name: 'Reaches', roles: ['from', 'to'], steps: [{ key: 'used', move: M('TURN_INTO'), slots: { takes: 'from' } }], constraints: [{ kind: 'LEADS_BACK_TO', from: 'from', to: 'to' }] };
        const a = assess([reaches], mine());
        expect(gameFinding(a, 'Reaches', ['ore', 'fame'])).toMatchObject({ value: 'TRUE', paths: [['ore', 'coin', 'pick', 'fame']] });
        expect(gameFinding(a, 'Reaches', ['ore', 'dodging']).value).toBe('NOT_FOUND');
    });
});
