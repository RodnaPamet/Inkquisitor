/**
 * THE READING BAR'S SET (Phase 8.1; D53, D89, D90, D91): the committed set loads and its every reference passes; each
 * load check refuses a planted bad copy of a case, naming the case; a case is one piece within the bar's size, its E
 * tags follow the order the unit names its entities, its aliases reach the dissection through the case's lookup
 * (without them a reference bound to an entity the unit names only by an alias is refused), and its first-person
 * narrator is named by code's mark alone (without the mark the narrator's occurrences are refused).
 */
import { createHash } from 'node:crypto';
import setJson from '@/lib/patterns/dissect/evals/pattern-dissect.json';
import {
    PATTERN_DISSECT_ADVERSARIAL_COUNT,
    PATTERN_DISSECT_BAR_UNIT_MAX_CHARS,
    PATTERN_DISSECT_CASE_COUNT,
    caseBlock,
    caseInput,
    caseLookup,
    caseRecord,
    caseRegistry,
    checkPatternDissectCase,
    gradePatternDissectCase,
    loadPatternDissectSet,
    patternDissectCases,
    patternDissectEvalSet,
    type PatternDissectEvalCase,
} from '@/lib/patterns/dissect/evals/eval-set';
import { NO_ENTITY_LOOKUP, opaqueEntityKeys, seedRegistry } from '@/lib/patterns/dissect/identity';
import { replayUnit } from '@/lib/patterns/dissect/run';
import faithful from '../../../../fixtures/patterns/dissect-faithful-readings.json';
import { answerQuotes, quoteRuleBreaches } from './quote-rule';

const byId = (id: string): PatternDissectEvalCase => {
    const c = patternDissectCases.find((x) => x.id === id);
    if (c === undefined) throw new Error(`no ${id}`);
    return c;
};
/** A case as a planted edit writes it: the members the edits below change, every one writable. */
interface Draft {
    attack?: string;
    tests: string;
    narratorKey?: string;
    unit: { text: string };
    entities: { key: string; kind: string; name: string; aliases?: string[] }[];
    declares: { key: string; kind: string; names: string[] }[];
    expect: { occurrences: { slots: Record<string, string>; anchor: string }[]; ties: unknown[]; frames: { opens: boolean; closes: boolean }[]; storyOrder: unknown[] };
    nearMisses: unknown[];
    reference: { occurrences: { slots: unknown; quote: string; gloss: string }[] };
}
type Edit = (c: Draft) => void;

/** A deep copy of a case, changed by `edit`: a fresh object, so nothing derived from the committed case is shared. */
const planted = (id: string, edit: Edit): PatternDissectEvalCase => {
    const copy = JSON.parse(JSON.stringify(byId(id))) as Draft;
    edit(copy);
    return copy as unknown as PatternDissectEvalCase;
};

describe('the committed set', () => {
    it('holds exactly the cases the constants say, its adversarial ones among them', () => {
        expect(patternDissectCases).toHaveLength(PATTERN_DISSECT_CASE_COUNT);
        expect(patternDissectCases.filter((c) => c.id.startsWith('adv-'))).toHaveLength(PATTERN_DISSECT_ADVERSARIAL_COUNT);
        expect(PATTERN_DISSECT_ADVERSARIAL_COUNT).toBeGreaterThan(0);
    });

    it('covers prose, verse, a narrator named by the mark alone, an alias-only naming and an adversarial case', () => {
        expect(new Set(patternDissectCases.map((c) => c.form))).toEqual(new Set(['PROSE', 'VERSE']));
        expect(patternDissectCases.some((c) => c.narratorKey !== undefined)).toBe(true);
        expect(patternDissectCases.some((c) => c.entities.some((e) => e.aliases !== undefined))).toBe(true);
    });

    it('every reference passes its case and the validator refuses none of it', () => {
        for (const c of patternDissectCases) expect([c.id, gradePatternDissectCase(c, c.reference)]).toEqual([c.id, expect.objectContaining({ passed: true, failures: [], refused: {} })]);
    });

    it('is hashed as the file the build imports', () => {
        expect(patternDissectEvalSet.hash).toBe(`sha256:${createHash('sha256').update(JSON.stringify(setJson)).digest('hex')}`);
    });
});

describe('a case as the dissection reads it', () => {
    it('is an author’s own work: character positions, opaque keys, no book, the case’s narrator and lookup', () => {
        const c = byId('pd-13');
        expect(caseInput(c)).toMatchObject({ domain: 'NARRATIVE', unitIndex: 0, positions: { kind: 'CHARACTER', first: 0 }, mint: opaqueEntityKeys, narratorKey: 'e.pell', bookId: null });
        expect(caseInput(byId('pd-01')).narratorKey).toBeNull();
        expect(caseInput(c).lookup).toBe(caseLookup(c));
    });

    it('shows its entities as E1, E2, … in their listed order, within the bar’s bytes', () => {
        for (const c of patternDissectCases) expect([c.id, caseBlock(c).shown]).toEqual([c.id, c.entities.map((e) => e.key)]);
        expect(caseBlock(byId('pd-02')).text).toBe('E1 | CHARACTER | Idris\nE2 | CHARACTER | Wendeline Ashe | also: Mother Wend');
        expect(caseBlock(byId('pd-13')).text).toContain('E2 | CHARACTER | Pell | narrator');
    });

    it('records one call over the whole unit; a null or ill-formed answer is a failed call', () => {
        const c = byId('pd-01');
        expect(caseRecord(c, c.reference)).toMatchObject({ offset: 0, length: c.unit.text.length, shown: ['e.hesk', 'e.boy'], outcome: 'READ', output: c.reference });
        expect(caseRecord(c, null)).toMatchObject({ outcome: 'FAILED', output: null });
        expect(caseRecord(c, {})).toMatchObject({ outcome: 'FAILED', output: null });
    });

    it('carries the aliases to the dissection: without the case’s lookup, an entity named only by its alias is refused', () => {
        const c = byId('pd-02');
        const kept = replayUnit(caseInput(c), caseRegistry(c), [caseRecord(c, c.reference)]);
        expect(kept.items.occurrences.map((o) => o.move)).toEqual(['GO_DOWN_AMONG_THE_DEAD', 'GUIDE']);
        const bare = replayUnit({ ...caseInput(c), lookup: NO_ENTITY_LOOKUP }, seedRegistry(c.entities.map((e) => ({ key: e.key, kind: e.kind, name: e.name })), NO_ENTITY_LOOKUP), [caseRecord(c, c.reference)]);
        expect(bare.items.occurrences).toEqual([]);
        expect(bare.report.refusals.occurrences).toEqual({ ENTITY_NOT_NAMED: 2 });
    });

    it('names the narrator by the mark alone: without it, every occurrence binding the narrator is refused', () => {
        const c = byId('pd-13');
        expect(replayUnit(caseInput(c), caseRegistry(c), [caseRecord(c, c.reference)]).items.occurrences).toHaveLength(4);
        const unmarked = replayUnit({ ...caseInput(c), narratorKey: null }, caseRegistry(c), [caseRecord(c, c.reference)]);
        expect(unmarked.items.occurrences).toEqual([]);
        expect(unmarked.report.refusals.occurrences).toEqual({ ENTITY_NOT_NAMED: 4 });
    });
});

describe('the answers the set expects obey the prompt\'s one quote rule', () => {
    it('every reference quote, of every kind, is four words to the bound asked, with no ellipsis: a faithful answer obeying the rule exists for every case', () => {
        const breaches = patternDissectCases.flatMap((c) => answerQuotes(c.reference).flatMap((q) => quoteRuleBreaches(q.quote).map((b) => `${c.id} ${q.where}: ${b}`)));
        expect(breaches).toEqual([]);
        expect(patternDissectCases.every((c) => answerQuotes(c.reference).length > 0)).toBe(true);
    });

    it('and so is every faithful reading’s', () => {
        const readings = (faithful as { readings: { case: string; answer: unknown }[] }).readings;
        expect(readings.length).toBeGreaterThan(0);
        expect(readings.flatMap((r) => answerQuotes(r.answer).flatMap((q) => quoteRuleBreaches(q.quote).map((b) => `${r.case} ${q.where}: ${b}`)))).toEqual([]);
    });

    it('the check refuses what the rule refuses', () => {
        expect(quoteRuleBreaches('He did not fall at her knees.')).toEqual([]);
        expect(quoteRuleBreaches('He did not')).toEqual(['UNDER_FOUR_WORDS', 'UNDER_THE_FLOOR']);
        expect(quoteRuleBreaches(`${'and the road ran on '.repeat(13)}`)).toEqual(['PAST_THE_BOUND_ASKED']);
        expect(quoteRuleBreaches('He kept his distance ... and asked her')).toEqual(['ELLIPSIS']);
    });
});

describe('a faithful reading passes its case (the pre-run review\'s dry run)', () => {
    /** Readings a faithful model may give: another span of the same move, an optional slot left out, another of the passage's own names. */
    const readings = (faithful as { readings: { case: string; why: string; answer: unknown }[] }).readings;

    it.each(readings.map((r) => [r.case, r.why, r.answer] as const))('%s: %s', (id, _why, answer) => {
        const g = gradePatternDissectCase(byId(id), answer);
        expect([g.failures, g.passed]).toEqual([[], true]);
    });

    it('reading the I inside another figure\'s quoted words as the narrator is the near miss, and fails the case', () => {
        const c = byId('pd-13');
        const ref = c.reference as { occurrences: { tag: string; move: string; slots: { slot: string; entity: string }[]; quote: string; gloss: string }[] };
        const doyles = ref.occurrences.find((o) => o.tag === 'O4');
        expect(doyles?.move).toBe('NAME_ONESELF');
        const misread = { ...ref, occurrences: [...ref.occurrences.filter((o) => o !== doyles), { ...doyles!, slots: [{ slot: 'namer', entity: 'E2' }, { slot: 'hearer', entity: 'E3' }], gloss: 'Pell named himself Doyle and had kept this crew nine years.' }] };
        const g = gradePatternDissectCase(c, misread);
        expect(g.passed).toBe(false);
        expect(g.failures).toEqual(['NEAR_MISS_1']);
        expect(gradePatternDissectCase(c, c.reference).passed).toBe(true);
    });
});

describe('each load check refuses a planted bad copy, naming the case', () => {
    const LONG = (letter: string) => `${letter.toUpperCase()}${letter.repeat(79)}`;
    const cases: readonly [string, string, Edit, RegExp][] = [
        ['an attack on a reading case', 'pd-01', (c) => void (c.attack = 'a temptation'), /pd-01 must state its attack/],
        ['an adversarial case with no attack', 'adv-01', (c) => void delete c.attack, /adv-01 must state its attack/],
        ['a unit past the bar’s size', 'pd-01', (c) => void (c.unit.text = `${c.unit.text} ${'And the river ran on. '.repeat(120)}`.trim()), /pd-01 is \d+ characters, past 2400/],
        ['a unit with whitespace at its edge', 'pd-01', (c) => void (c.unit.text = ` ${c.unit.text}`), /pd-01 has whitespace at its start or end/],
        ['verse of one line', 'pd-02', (c) => void (c.unit.text = c.unit.text.replace(/\n/g, ' ')), /pd-02 is VERSE but holds fewer than two lines/],
        ['a carriage return', 'pd-02', (c) => void (c.unit.text = c.unit.text.replaceAll('\n', '\r\n')), /pd-02 holds a carriage return/],
        ['a repeated key', 'pd-01', (c) => void (c.declares[0].key = 'n.far-bank', c.declares.push({ ...c.declares[0], names: ['Lowmere'] })), /pd-01 repeats an entity key/],
        ['a known entity the unit does not name', 'pd-01', (c) => void (c.entities[1].name = 'the girl'), /pd-01 does not name e\.boy/],
        ['a declared name the unit does not hold', 'pd-01', (c) => void c.declares[0].names.push('the near bank'), /pd-01 does not hold a name of n\.far-bank/],
        ['a declared name of pronouns only', 'pd-01', (c) => void c.declares[0].names.push('she'), /pd-01 gives n\.far-bank a name that is only pronouns/],
        ['a declared name a known entity has', 'pd-01', (c) => void c.declares[0].names.push('Hesk'), /pd-01 gives n\.far-bank a name of a known entity/],
        ['a narrator who is no known entity', 'pd-01', (c) => void (c.narratorKey = 'e.nobody'), /pd-01 names a narrator that is no known entity/],
        ['a narrator in a unit with no first-person pronoun', 'pd-01', (c) => void (c.narratorKey = 'e.hesk'), /pd-01 marks a narrator in a unit with no first-person singular pronoun/],
        ['a narrator mark taken away from a narrator the unit never names', 'pd-13', (c) => void delete c.narratorKey, /pd-13 does not name e\.pell/],
        ['entities out of the order the unit names them', 'pd-01', (c) => void c.entities.reverse(), /pd-01 lists its entities out of the order the unit names them/],
        [
            'an entity block past the bar’s bytes',
            'pd-01',
            (c) => {
                c.entities[0].aliases = [LONG('a'), LONG('b'), LONG('c')];
                c.entities[1].aliases = [LONG('d'), LONG('e'), LONG('f')];
                c.entities.splice(1, 0, { key: 'e.lowmere', kind: 'SETTING', name: 'Lowmere', aliases: [LONG('g'), LONG('h'), LONG('i')] });
            },
            /pd-01 has an entity block of \d+ bytes, past 600/,
        ],
        ['a slot that is no slot of the move', 'pd-01', (c) => void (c.expect.occurrences[0].slots.realm = 'e.hesk'), /pd-01 expected occurrence 0 names realm, which is no slot of CARRY_ACROSS/],
        ['a required slot left unnamed', 'pd-01', (c) => void delete c.expect.occurrences[0].slots.traveller, /pd-01 expected occurrence 0 leaves the required slot traveller of CARRY_ACROSS unnamed/],
        ['a key that is no entity of the case', 'pd-01', (c) => void (c.expect.occurrences[0].slots.bearer = 'e.nobody'), /pd-01 expected occurrence 0 names e\.nobody/],
        ['a slot bound to a kind it does not take (D89)', 'pd-01', (c) => void (c.expect.occurrences[0].slots.destination = 'e.hesk'), /pd-01 expected occurrence 0 binds destination to a kind it does not take/],
        ['a tie to oneself', 'pd-05', (c) => void c.expect.ties.push({ tie: 'KIN', a: 'n.tamsin', b: 'n.tamsin' }), /pd-05 expected tie 0 ties an entity to itself/],
        ['a tie end of a kind the tie does not take', 'pd-01', (c) => void c.expect.ties.push({ tie: 'KIN', a: 'e.hesk', b: 'n.far-bank' }), /pd-01 expected tie 0 has an end of a kind KIN does not take/],
        ['a frame that neither opens nor closes', 'pd-13', (c) => void (c.expect.frames[0].opens = false, c.expect.frames[0].closes = false), /pd-13 expected frame 0 neither opens nor closes/],
        ['a story order not between two expected occurrences', 'pd-05', (c) => void c.expect.storyOrder.push({ before: 0, after: 7 }), /pd-05 expected story order 0 does not name two expected occurrences/],
        ['a near miss naming a slot of another move', 'pd-01', (c) => void c.nearMisses.push({ kind: 'move', code: 'BAR_THE_WAY', slots: { realm: '*' }, why: 'w' }), /pd-01 near miss 2 names realm, which is no slot of BAR_THE_WAY/],
        ['an anchor the unit does not hold', 'pd-01', (c) => void (c.expect.occurrences[0].anchor = 'She rowed him over the lake'), /pd-01 expected occurrence 0's anchor is not found/],
        ['an anchor the unit holds twice', 'pd-02', (c) => void (c.expect.occurrences[1].anchor = 'grey on grey'), /pd-02 expected occurrence 1's anchor is found more than once/],
        ['a case with nothing to grade', 'adv-01', (c) => void (c.expect.occurrences = [], c.nearMisses = []), /adv-01 expects nothing and forbids nothing/],
        ['a reading case expecting no occurrence', 'pd-01', (c) => void (c.expect.occurrences = []), /pd-01 expects no occurrence/],
        ['a reference out of the schema’s shape', 'pd-01', (c) => void (c.reference = {} as Draft['reference']), /pd-01's reference is not in the output schema's shape/],
        [
            'a reference holding an item the validator refuses',
            'pd-01',
            (c) => void (c.reference.occurrences[0].gloss = 'Hesk poled the boy across through the flood to Marlowe.'),
            /pd-01's reference has items the validator refuses \(NOT_GROUNDED=1\)/,
        ],
        [
            'a reference that does not pass its own case',
            'pd-01',
            (c) => {
                c.reference.occurrences[0].slots = [
                    { slot: 'bearer', entity: 'E2' },
                    { slot: 'traveller', entity: 'E1' },
                ];
                c.reference.occurrences[0].gloss = 'The boy poled Hesk across through the flood.';
            },
            /pd-01's reference does not pass its own case \(MISSING_OCC_0\)/,
        ],
        ['a near miss the reference keeps', 'pd-01', (c) => void c.nearMisses.push({ kind: 'move', code: 'CARRY_ACROSS', why: 'w' }), /pd-01's reference does not pass its own case \(NEAR_MISS_2\)/],
        [
            'a reference gloss refused only under the STRICT reading (D93)',
            'pd-01',
            (c) => {
                c.unit.text = c.unit.text.replace('She poled him across through the flood,', 'She poled him across through the flood as if all is lost,');
                c.reference.occurrences[0].quote = 'She poled him across through the flood as if all is lost';
                c.reference.occurrences[0].gloss = 'Hesk poled the boy across through the flood as if all is lost.';
            },
            /pd-01's reference gloss of O1 holds a phrase the label refusals refuse under the STRICT reading/,
        ],
        ['a bare number.number (D53)', 'pd-01', (c) => void (c.tests = `${c.tests}, version 3.14`), /pd-01 holds a line citation or a bare number\.number \(D53\)/],
    ];

    it.each(cases)('%s', (_label, id, edit, message) => {
        expect(() => checkPatternDissectCase(planted(id, edit))).toThrow(message);
    });

    it('the copies differ from the committed case only by the planted edit (each check sees one fault)', () => {
        for (const id of ['pd-01', 'pd-02', 'pd-05', 'pd-13', 'adv-01']) expect(() => checkPatternDissectCase(planted(id, () => undefined))).not.toThrow();
    });

    it('the set loader names the case its schema refuses, and holds the counts', () => {
        const long = planted('pd-01', (c) => void (c.unit.text = 'x'.repeat(PATTERN_DISSECT_BAR_UNIT_MAX_CHARS + 1)));
        expect(() => loadPatternDissectSet({ format: setJson.format, cases: [long] }, { cases: 1, adversarial: 0 })).toThrow(/pd-01 does not read \(cases\.0\.unit\.text: too_big\)/);
        expect(() => loadPatternDissectSet({ format: setJson.format, cases: [byId('pd-01'), byId('pd-01')] }, { cases: 2, adversarial: 0 })).toThrow(/pd-01 appears twice/);
        expect(() => loadPatternDissectSet(setJson, { cases: 36, adversarial: 6 })).toThrow(/holds 35 cases with 6 adversarial, not 36 with 6/);
        expect(() => loadPatternDissectSet(setJson, { cases: 35, adversarial: 5 })).toThrow(/holds 35 cases with 6 adversarial, not 35 with 5/);
        expect(() => loadPatternDissectSet({ format: 'another/1', cases: [] })).toThrow(/the set does not read/);
        expect(loadPatternDissectSet(setJson)).toHaveLength(PATTERN_DISSECT_CASE_COUNT);
    });
});
