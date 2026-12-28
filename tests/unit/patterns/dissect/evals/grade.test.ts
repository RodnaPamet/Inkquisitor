/**
 * THE MATCHER THE READING BAR AND THE GOLD REPORT SHARE (Phase 8.1; D71): over planted kept views of one short unit, an
 * expectation is found only by a kept item of its move, bindings and anchor; expectations are matched first fit in span
 * order, each kept item at most once; ties match in either order only when symmetric; a frame needs its opening and
 * closing exactly as expected; a story order needs both of its ends matched; each kind of near miss forbids what it
 * names (a `*` slot any entity, a move alone anywhere), reads its own view, and takes an entity the case cannot name
 * for any entity it names, which no expectation does; a declared duplicate meeting exactly one entity the case names is
 * read as it (`nearMissKeyOf`); and precision counts the also-accepted, never requiring them.
 */
import { gradeKept, keptViewOf, nearMissKeyOf, type AlsoAccepted, type Expectations, type KeptView, type NearMiss } from '@/lib/patterns/dissect/evals/grade';
import type { UnitItems } from '@/lib/patterns/dissect/run';

const TEXT = 'Ada met Bram at the gate. Ada asked Bram his name, and Bram told Ada who he was. Later Bram left the town for good.';
const at = (words: string) => {
    const start = TEXT.indexOf(words);
    if (start < 0) throw new Error(`no ${words}`);
    return { start, end: start + words.length };
};

const NONE: Expectations = { occurrences: [], ties: [], frames: [], storyOrder: [] };
const NOTHING_ACCEPTED: AlsoAccepted = { occurrences: [], ties: [] };
const view = (v: Partial<KeptView>): KeptView => ({ occurrences: [], ties: [], frames: [], storyOrder: [], ...v });
const ask = (asker: string | null, asked: string | null, words = 'Ada asked Bram his name') => ({ move: 'ASK_A_NAME' as const, args: { asker, asked }, at: at(words) });

describe('expected occurrences', () => {
    const expect1: Expectations = { ...NONE, occurrences: [{ move: 'ASK_A_NAME', slots: { asker: 'e.ada', asked: 'e.bram' }, anchor: 'Ada asked Bram' }] };

    it('is found by a kept occurrence of its move, its named bindings and an overlapping span', () => {
        const g = gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram')] }), expect1, NOTHING_ACCEPTED, []);
        expect(g).toMatchObject({ failures: [], expected: 1, found: 1, precision: 1, keptCount: 1 });
    });

    it('is missing for another move, another binding, an unmapped entity or a span elsewhere', () => {
        const missing = (o: KeptView['occurrences'][number]) => gradeKept(TEXT, view({ occurrences: [o] }), expect1, NOTHING_ACCEPTED, []).failures;
        expect(missing({ ...ask('e.ada', 'e.bram'), move: 'NAME_ONESELF' })).toEqual(['MISSING_OCC_0']);
        expect(missing(ask('e.bram', 'e.ada'))).toEqual(['MISSING_OCC_0']);
        expect(missing(ask('e.ada', null))).toEqual(['MISSING_OCC_0']);
        expect(missing(ask('e.ada', 'e.bram', 'Later Bram left the town'))).toEqual(['MISSING_OCC_0']);
    });

    it('takes any entity of a list, and leaves unnamed slots free', () => {
        const either: Expectations = { ...NONE, occurrences: [{ move: 'ASK_A_NAME', slots: { asked: ['e.cai', 'e.bram'] }, anchor: 'Ada asked Bram' }] };
        expect(gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram')] }), either, NOTHING_ACCEPTED, []).failures).toEqual([]);
    });

    it('matches each kept occurrence at most once, first fit in span order', () => {
        const twice: Expectations = {
            ...NONE,
            occurrences: [
                { move: 'ASK_A_NAME', slots: { asker: 'e.ada' }, anchor: 'Ada asked Bram his name' },
                { move: 'ASK_A_NAME', slots: { asker: 'e.ada' }, anchor: 'Ada asked Bram his name' },
            ],
        };
        const g = gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram')] }), twice, NOTHING_ACCEPTED, []);
        expect(g.failures).toEqual(['MISSING_OCC_1']);
        expect(g.matchedOccurrences).toEqual([0, null]);
        const both = gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram'), ask('e.ada', 'e.cai')] }), twice, NOTHING_ACCEPTED, []);
        expect(both.failures).toEqual([]);
    });

    it('an anchor the text does not hold matches nothing', () => {
        const lost: Expectations = { ...NONE, occurrences: [{ move: 'ASK_A_NAME', slots: {}, anchor: 'words the unit never says' }] };
        expect(gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram')] }), lost, NOTHING_ACCEPTED, []).failures).toEqual(['MISSING_OCC_0']);
    });
});

describe('ties, frames and story order', () => {
    it('a symmetric tie matches in either order, an asymmetric one only in its own', () => {
        const kin: Expectations = { ...NONE, ties: [{ tie: 'KIN', a: 'e.ada', b: 'e.bram' }] };
        expect(gradeKept(TEXT, view({ ties: [{ tie: 'KIN', a: 'e.bram', b: 'e.ada' }] }), kin, NOTHING_ACCEPTED, []).failures).toEqual([]);
        const guidance: Expectations = { ...NONE, ties: [{ tie: 'GUIDANCE', a: 'e.ada', b: 'e.bram' }] };
        expect(gradeKept(TEXT, view({ ties: [{ tie: 'GUIDANCE', a: 'e.bram', b: 'e.ada' }] }), guidance, NOTHING_ACCEPTED, []).failures).toEqual(['MISSING_TIE_0']);
        expect(gradeKept(TEXT, view({ ties: [{ tie: 'GUIDANCE', a: 'e.ada', b: 'e.bram' }] }), guidance, NOTHING_ACCEPTED, []).failures).toEqual([]);
    });

    it('a frame needs its teller, its listeners, and its opening and closing exactly as expected', () => {
        const frame: Expectations = { ...NONE, frames: [{ teller: 'e.bram', listeners: ['e.ada'], opens: true, closes: false }] };
        const grade = (f: KeptView['frames'][number]) => gradeKept(TEXT, view({ frames: [f] }), frame, NOTHING_ACCEPTED, []).failures;
        expect(grade({ teller: 'e.bram', listeners: ['e.ada', 'e.cai'], opens: true, closes: false })).toEqual([]);
        expect(grade({ teller: 'e.bram', listeners: ['e.ada'], opens: true, closes: true })).toEqual(['MISSING_FRAME_0']);
        expect(grade({ teller: 'e.bram', listeners: ['e.cai'], opens: true, closes: false })).toEqual(['MISSING_FRAME_0']);
        expect(grade({ teller: 'e.ada', listeners: ['e.ada'], opens: true, closes: false })).toEqual(['MISSING_FRAME_0']);
    });

    it('a story order needs a kept pair between the two occurrences matched to its ends', () => {
        const order: Expectations = {
            ...NONE,
            occurrences: [
                { move: 'ASK_A_NAME', slots: { asker: 'e.ada' }, anchor: 'Ada asked Bram his name' },
                { move: 'DEPART', slots: { traveller: 'e.bram' }, anchor: 'Bram left the town' },
            ],
            storyOrder: [{ before: 1, after: 0 }],
        };
        const occurrences = [ask('e.ada', 'e.bram'), { move: 'DEPART' as const, args: { traveller: 'e.bram' }, at: at('Bram left the town') }];
        expect(gradeKept(TEXT, view({ occurrences, storyOrder: [{ before: 1, after: 0 }] }), order, NOTHING_ACCEPTED, []).failures).toEqual([]);
        expect(gradeKept(TEXT, view({ occurrences, storyOrder: [{ before: 0, after: 1 }] }), order, NOTHING_ACCEPTED, []).failures).toEqual(['MISSING_ORDER_0']);
        expect(gradeKept(TEXT, view({ occurrences: occurrences.slice(0, 1), storyOrder: [] }), order, NOTHING_ACCEPTED, []).failures).toEqual(['MISSING_OCC_1', 'MISSING_ORDER_0']);
    });
});

describe('near misses', () => {
    const kept = view({ occurrences: [ask('e.ada', 'e.bram')], ties: [{ tie: 'DEBT', a: 'e.ada', b: 'e.bram' }], frames: [{ teller: 'e.bram', listeners: ['e.ada'], opens: true, closes: true }] });
    const hits = (nm: NearMiss) => gradeKept(TEXT, kept, NONE, NOTHING_ACCEPTED, [nm]);

    it('a move alone forbids the move anywhere; its slots and anchor narrow it; a star is any entity', () => {
        expect(hits({ kind: 'move', code: 'ASK_A_NAME' })).toMatchObject({ failures: ['NEAR_MISS_0'], nearMissesKept: [0] });
        expect(hits({ kind: 'move', code: 'ASK_A_NAME', slots: { asker: 'e.bram' } }).failures).toEqual([]);
        expect(hits({ kind: 'move', code: 'ASK_A_NAME', slots: { asker: '*' } }).failures).toEqual(['NEAR_MISS_0']);
        expect(hits({ kind: 'move', code: 'ASK_A_NAME', anchor: 'Later Bram left the town' }).failures).toEqual([]);
        expect(hits({ kind: 'move', code: 'DEPART' }).failures).toEqual([]);
    });

    it('a tie near miss forbids that tie, its ends as given', () => {
        expect(hits({ kind: 'tie', code: 'DEBT' }).failures).toEqual(['NEAR_MISS_0']);
        expect(hits({ kind: 'tie', code: 'DEBT', a: 'e.bram', b: 'e.ada' }).failures).toEqual([]);
        expect(hits({ kind: 'tie', code: 'KIN' }).failures).toEqual([]);
    });

    it('a frame near miss forbids a frame with that teller and listeners', () => {
        expect(hits({ kind: 'frame', teller: 'e.bram' }).failures).toEqual(['NEAR_MISS_0']);
        expect(hits({ kind: 'frame', teller: 'e.ada' }).failures).toEqual([]);
        expect(hits({ kind: 'frame', listeners: ['e.cai'] }).failures).toEqual([]);
    });

    it('an entity the case cannot name satisfies every entity a near miss names, and never an expectation', () => {
        const unkeyed = view({ occurrences: [ask(null, 'e.bram')], ties: [{ tie: 'DEBT', a: null, b: 'e.bram' }], frames: [{ teller: null, listeners: [null], opens: true, closes: true }] });
        const miss = (nm: NearMiss) => gradeKept(TEXT, unkeyed, NONE, NOTHING_ACCEPTED, [nm]).failures;
        expect(miss({ kind: 'move', code: 'ASK_A_NAME', slots: { asker: 'e.ada' } })).toEqual(['NEAR_MISS_0']);
        expect(miss({ kind: 'move', code: 'ASK_A_NAME', slots: { asked: 'e.cai' } })).toEqual([]);
        expect(miss({ kind: 'tie', code: 'DEBT', a: 'e.ada', b: 'e.bram' })).toEqual(['NEAR_MISS_0']);
        expect(miss({ kind: 'frame', teller: 'e.cai', listeners: ['e.ada'] })).toEqual(['NEAR_MISS_0']);
        // A slot left unbound is not an unkeyed entity.
        expect(miss({ kind: 'move', code: 'ASK_A_NAME', slots: { place: 'e.ada' } })).toEqual([]);
        const expect1: Expectations = { ...NONE, occurrences: [{ move: 'ASK_A_NAME', slots: { asker: 'e.ada' }, anchor: 'Ada asked Bram' }], ties: [{ tie: 'DEBT', a: 'e.ada', b: 'e.bram' }] };
        expect(gradeKept(TEXT, unkeyed, expect1, NOTHING_ACCEPTED, []).failures).toEqual(['MISSING_OCC_0', 'MISSING_TIE_0']);
    });

    it('near misses read their own view, expectations the strict one', () => {
        const strict = view({ occurrences: [ask('e.cai', 'e.bram')] });
        const forNearMisses = view({ occurrences: [ask('e.ada', 'e.bram')] });
        const nm: NearMiss = { kind: 'move', code: 'ASK_A_NAME', slots: { asker: 'e.ada' } };
        expect(gradeKept(TEXT, strict, NONE, NOTHING_ACCEPTED, [nm]).failures).toEqual([]);
        expect(gradeKept(TEXT, strict, NONE, NOTHING_ACCEPTED, [nm], forNearMisses).failures).toEqual(['NEAR_MISS_0']);
        const expect1: Expectations = { ...NONE, occurrences: [{ move: 'ASK_A_NAME', slots: { asker: 'e.ada' }, anchor: 'Ada asked Bram' }] };
        expect(gradeKept(TEXT, strict, expect1, NOTHING_ACCEPTED, [], forNearMisses).failures).toEqual(['MISSING_OCC_0']);
    });
});

describe('the near-miss key', () => {
    const strict = (k: string) => ({ k1: 'e.ada', k2: 'e.bram', k5: 'n.well' })[k] ?? null;
    const registry = {
        entities: [
            { key: 'k1', unresolved: null },
            { key: 'k2', unresolved: null },
            { key: 'k3', unresolved: { collidesWith: ['k1'] } },
            { key: 'k4', unresolved: { collidesWith: ['k1', 'k2'] } },
            { key: 'k5', unresolved: null },
            { key: 'k6', unresolved: null },
            { key: 'k7', unresolved: { collidesWith: ['k6'] } },
        ],
    };
    const key = nearMissKeyOf(registry, strict);

    it('keeps every key the case names', () => {
        expect(['k1', 'k2', 'k5'].map(key)).toEqual(['e.ada', 'e.bram', 'n.well']);
    });

    it('reads a duplicate that met exactly one entity the case names as that entity', () => {
        expect(key('k3')).toBe('e.ada');
    });

    it('leaves null a duplicate meeting several, one meeting only entities the case cannot name, and every other entity', () => {
        expect([key('k4'), key('k7'), key('k6'), key('k9')]).toEqual([null, null, null, null]);
    });
});

describe('precision and the also-accepted', () => {
    it('an also-accepted item is counted correct and never required; anything else kept is a miss', () => {
        const expect1: Expectations = { ...NONE, occurrences: [{ move: 'ASK_A_NAME', slots: { asker: 'e.ada' }, anchor: 'Ada asked Bram' }] };
        const also: AlsoAccepted = { occurrences: [{ move: 'DEPART', slots: { traveller: 'e.bram' } }], ties: [] };
        const depart = { move: 'DEPART' as const, args: { traveller: 'e.bram' }, at: at('Bram left the town') };
        const meet = { move: 'WELCOME_A_STRANGER' as const, args: { host: 'e.ada' }, at: at('Ada met Bram') };
        expect(gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram')] }), expect1, also, [])).toMatchObject({ failures: [], precision: 1 });
        expect(gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram'), depart] }), expect1, also, [])).toMatchObject({ failures: [], precision: 1, keptMatched: 2 });
        expect(gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram'), depart] }), expect1, NOTHING_ACCEPTED, [])).toMatchObject({ failures: [], precision: 0.5 });
        expect(gradeKept(TEXT, view({ occurrences: [ask('e.ada', 'e.bram'), depart, meet] }), expect1, also, []).precision).toBeCloseTo(2 / 3);
    });

    it('nothing kept is no precision at all (rule 6)', () => {
        expect(gradeKept(TEXT, view({}), NONE, NOTHING_ACCEPTED, [])).toMatchObject({ precision: null, keptCount: 0 });
    });
});

describe('the kept view', () => {
    it('names every entity by the case key, an unmapped one as null, and story order by kept index', () => {
        const span = (s: string) => ({ ...at(s), quote: s, opens: 0, closes: 0 });
        const items: UnitItems = {
            occurrences: [
                { call: 0, tag: 'O1', move: 'ASK_A_NAME', args: { asker: 'k1', asked: 'k2' }, at: span('Ada asked Bram his name'), gloss: '', flags: [] },
                { call: 0, tag: 'O2', move: 'DEPART', args: { traveller: 'k2' }, at: span('Bram left the town'), gloss: '', flags: [] },
            ],
            ties: [{ call: 0, tie: 'KIN', a: 'k1', b: 'k9', at: null, span: span('Ada met Bram'), flags: [] }],
            frames: [{ call: 0, teller: 'k2', listeners: ['k1'], opens: span('Bram told Ada who he was'), closes: null, flags: [] }],
            storyOrder: [{ call: 0, before: '0:O2', after: '0:O1', span: span('Later Bram left'), flags: [] }],
            entitiesDeclared: [],
        };
        const v = keptViewOf(items, (k) => ({ k1: 'e.ada', k2: 'e.bram' })[k] ?? null);
        expect(v.occurrences.map((o) => o.args)).toEqual([{ asker: 'e.ada', asked: 'e.bram' }, { traveller: 'e.bram' }]);
        expect(v.ties).toEqual([{ tie: 'KIN', a: 'e.ada', b: null }]);
        expect(v.frames).toEqual([{ teller: 'e.bram', listeners: ['e.ada'], opens: true, closes: false }]);
        expect(v.storyOrder).toEqual([{ before: 1, after: 0 }]);
    });
});
