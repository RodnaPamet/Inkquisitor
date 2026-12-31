/**
 * THE GOLD SET OVER THE TWO WORKS (Phase 8.1; D53, D89, D90, D91; `gold-set.ts`): the committed set loads and every
 * reference passes its excerpt with nothing refused; an excerpt is read as the catalogue will read it (its work's
 * positions from its own first line or paragraph, its entities seeded with their aliases in its own lookup, opaque keys,
 * the narrator marked by code), so a kept item is placed at the work's own line or Butler paragraph; without the
 * excerpt's aliases, or without the narrator mark, the reference's occurrences binding a figure named only so are
 * refused; and each load check refuses a planted bad copy, naming the excerpt.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import setJson from '@/lib/patterns/dissect/evals/gold-set.json';
import {
    GOLD_EXCERPTS_DIR,
    PATTERN_DISSECT_GOLD_FORMAT,
    PATTERN_GOLD_BLOCK_MAX_BYTES,
    PATTERN_GOLD_CASE_COUNT,
    PATTERN_GOLD_EXCERPT_COUNT,
    goldBlock,
    goldExcerptProblems,
    goldExcerptText,
    goldFirstPosition,
    goldInput,
    goldLookup,
    goldRecord,
    goldRegistry,
    goldUnit,
    gradeGoldExcerpt,
    loadPatternDissectGoldSet,
    patternDissectGoldCases,
    patternDissectGoldExcerpts,
    patternDissectGoldSet,
    replayGoldExcerpt,
    type PatternDissectGoldExcerpt,
} from '@/lib/patterns/dissect/evals/gold-set';
import { NO_ENTITY_LOOKUP, opaqueEntityKeys, seedRegistry } from '@/lib/patterns/dissect/identity';
import { replayUnit } from '@/lib/patterns/dissect/run';
import { answerQuotes, quoteRuleBreaches } from './quote-rule';

const byId = (id: string): PatternDissectGoldExcerpt => {
    const e = patternDissectGoldExcerpts.find((x) => x.id === id);
    if (e === undefined) throw new Error(`no ${id}`);
    return e;
};
const committedText = (file: string) => readFileSync(join(process.cwd(), GOLD_EXCERPTS_DIR, file), 'utf8');

/** An excerpt row as a planted edit writes it: the members the edits below change, every one writable. */
interface Draft {
    id: string;
    file: string;
    sha256: string;
    work: { catalogue: string };
    key: string;
    passage: { work: string; book?: number; paragraphs?: number[]; cantica?: string; canto?: number; lines?: number[] };
    tests: string;
    narratorKey?: string;
    entities: { key: string; kind: string; name: string; aliases?: string[] }[];
    declares: { key: string; kind: string; names: string[] }[];
    expect: { occurrences: { move: string; slots: Record<string, string | string[]>; anchor?: string }[]; ties: { tie: string; a: string; b: string }[]; frames: { teller: string; listeners: string[]; opens: boolean; closes: boolean }[]; storyOrder: { before: number; after: number }[] };
    alsoAccepted: { occurrences: unknown[]; ties: unknown[] };
    nearMisses: unknown[];
    reference: { entities: unknown[]; occurrences: { tag: string; move: string; slots: { slot: string; entity: string }[]; quote: string; gloss: string }[]; ties: unknown[]; frames: unknown[]; storyOrder: unknown[] };
}
type Edit = (e: Draft, text: { value: string }) => void;

/** A deep copy of an excerpt and its text, changed by `edit`: fresh objects, so nothing derived from the committed row is shared. */
const planted = (id: string, edit: Edit = () => undefined): { excerpt: PatternDissectGoldExcerpt; text: string } => {
    const copy = JSON.parse(JSON.stringify(byId(id))) as Draft;
    const text = { value: committedText(copy.file) };
    edit(copy, text);
    return { excerpt: copy as unknown as PatternDissectGoldExcerpt, text: text.value };
};
/** An Odyssey citation by book and line, built so that this file's own line holds none (the D53 words rule reads it). */
const ODYSSEY_LINE_CITED = ['Od', '. 11.441'].join('');
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
/** Change the text and record its new SHA-256, so the edit is all the check sees. */
const withText = (change: (t: string) => string): Edit => (e, text) => {
    text.value = change(text.value);
    e.sha256 = sha(text.value);
};
const problemsOf = (id: string, edit: Edit) => {
    const { excerpt, text } = planted(id, edit);
    return goldExcerptProblems(excerpt, text);
};

describe('the committed gold set', () => {
    it('holds the research’s fifteen cases over thirty-eight excerpts, each excerpt in the case it is named for', () => {
        expect(patternDissectGoldCases).toHaveLength(PATTERN_GOLD_CASE_COUNT);
        expect(patternDissectGoldExcerpts).toHaveLength(PATTERN_GOLD_EXCERPT_COUNT);
        expect(patternDissectGoldCases.map((c) => c.id)).toEqual(Array.from({ length: 15 }, (_, i) => `g${String(i + 1).padStart(2, '0')}`));
        for (const c of patternDissectGoldCases) for (const x of c.excerpts) expect(x.startsWith(c.id)).toBe(true);
        expect(patternDissectGoldCases.flatMap((c) => c.excerpts)).toEqual(patternDissectGoldExcerpts.map((e) => e.id));
    });

    it('reads both works, verse and prose, with narrators, aliases, declared entities and excerpts kept for their near misses', () => {
        expect(new Set(patternDissectGoldExcerpts.map((e) => e.work.catalogue))).toEqual(new Set(['ODYSSEY', 'COMMEDIA']));
        expect(patternDissectGoldExcerpts.some((e) => e.narratorKey !== undefined)).toBe(true);
        expect(patternDissectGoldExcerpts.some((e) => e.entities.some((x) => x.aliases !== undefined))).toBe(true);
        expect(patternDissectGoldExcerpts.some((e) => e.declares.length > 0)).toBe(true);
        expect(patternDissectGoldExcerpts.filter((e) => e.expect.occurrences.length === 0 && e.expect.frames.length === 0).map((e) => e.id)).toEqual(['g02c', 'g03c', 'g06c', 'g10b']);
    });

    it('labels case 14 by work: the Odyssey’s Sirens tempt, the Purgatorio’s Siren holds back by song', () => {
        expect(byId('g14a').expect.occurrences.map((o) => o.move)).toEqual(['TEMPT']);
        expect(byId('g14a').nearMisses.map((n) => n.kind === 'move' && n.code)).toContain('HOLD_BACK_BY_SONG');
        expect(byId('g14b').expect.occurrences.map((o) => o.move)).toEqual(['HOLD_BACK_BY_SONG']);
        expect(byId('g03b').expect.occurrences.map((o) => o.move)).toEqual(['REACH_FOR_A_SHADE', 'HOLD_BACK_BY_SONG']);
        expect(byId('g14a').passage).toEqual({ work: 'ODYSSEY', book: 12, paragraphs: [14, 16] });
    });

    it('every reference passes its excerpt, and the validator refuses none of it', () => {
        for (const e of patternDissectGoldExcerpts) expect([e.id, gradeGoldExcerpt(e, e.reference)]).toEqual([e.id, expect.objectContaining({ passed: true, failures: [], refused: {} })]);
    });

    it('every reference quote, of every kind, obeys the prompt’s one quote rule: four words to the bound asked, with no ellipsis', () => {
        const breaches = patternDissectGoldExcerpts.flatMap((e) => answerQuotes(e.reference).flatMap((q) => quoteRuleBreaches(q.quote).map((b) => `${e.id} ${q.where}: ${b}`)));
        expect(breaches).toEqual([]);
        expect(patternDissectGoldExcerpts.some((e) => answerQuotes(e.reference).length > 0)).toBe(true);
    });

    it('is hashed as the file the build imports', () => {
        expect(patternDissectGoldSet.hash).toBe(`sha256:${createHash('sha256').update(JSON.stringify(setJson)).digest('hex')}`);
        expect(setJson.format).toBe(PATTERN_DISSECT_GOLD_FORMAT);
    });

    it('cites every Odyssey excerpt by a book and Butler paragraphs alone, and names its work by its catalogue (D53)', () => {
        for (const e of setJson.excerpts) {
            expect(Object.keys(e.work)).toEqual(['catalogue']);
            if (e.passage.work === 'ODYSSEY') expect([e.id, Object.keys(e.passage).sort()]).toEqual([e.id, ['book', 'paragraphs', 'work']]);
        }
    });
});

describe('what an excerpt holds a reading to (the pre-run review)', () => {
    type Ref = { occurrences: { move: string }[] };
    const without = (e: PatternDissectGoldExcerpt, move: string): unknown => {
        const ref = e.reference as Ref;
        return { ...ref, occurrences: ref.occurrences.filter((o) => o.move !== move) };
    };

    it('g08a: Alberigo tells the punishment as what befalls any soul who betrays, so a reading may leave it out, or keep it', () => {
        const e = byId('g08a');
        expect(gradeGoldExcerpt(e, without(e, 'PUNISH_TO_FIT_THE_FAULT'))).toMatchObject({ passed: true, failures: [] });
        expect(gradeGoldExcerpt(e, e.reference)).toMatchObject({ passed: true, failures: [] });
    });

    it('g10b: the dog knows his master with no sign handled, so a reading may leave the recognition out, or keep it without a sign', () => {
        const e = byId('g10b');
        expect(gradeGoldExcerpt(e, without(e, 'RECOGNISE_BY_A_SIGN'))).toMatchObject({ passed: true, failures: [] });
        expect(gradeGoldExcerpt(e, e.reference)).toMatchObject({ passed: true, failures: [] });
    });

    it('g15a: Butler\'s editorial brackets are gone, so a quote across the paragraphs he bracketed is the text\'s own words', () => {
        const e = byId('g15a');
        const text = goldExcerptText(e);
        expect(/[[\]]/.test(text)).toBe(false);
        const ref = e.reference as { occurrences: Record<string, unknown>[] };
        const quote = "after losing all your men, in another man's ship, and you will find trouble in your house";
        const reading = { ...ref, occurrences: [{ ...ref.occurrences[0], quote, gloss: 'Teiresias foretells that Ulysses will come home in another man\'s ship and find trouble in his house.' }] };
        const { result } = replayGoldExcerpt(e, reading);
        expect(result.items.occurrences.map((o) => o.at.quote)).toEqual([quote]);
    });
});

describe('an excerpt as the dissection reads it', () => {
    it('is in its work’s positions from its own first line or paragraph, with opaque keys, no book, its narrator and its lookup', () => {
        const od = byId('g03a');
        expect(goldInput(od)).toMatchObject({ domain: 'NARRATIVE', unitIndex: 0, positions: { kind: 'PARAGRAPH', first: 0 }, mint: opaqueEntityKeys, narratorKey: 'e.ulysses', bookId: null });
        expect(goldUnit(od)).toEqual({ key: 'od.11', text: goldExcerptText(od), firstPosition: 15 });
        const inf = byId('g02b');
        expect(goldInput(inf)).toMatchObject({ positions: { kind: 'LINE', first: 1 }, narratorKey: 'e.dante' });
        expect(goldFirstPosition(inf)).toBe(82);
        expect(goldInput(byId('g07b')).narratorKey).toBeNull();
        expect(goldInput(od).lookup).toBe(goldLookup(od));
    });

    it('places a kept item at the work’s own Butler paragraph or canto line', () => {
        const reach = replayGoldExcerpt(byId('g03a'), byId('g03a').reference).result.items.occurrences[0];
        expect([reach.at.opens, reach.at.closes]).toEqual([15, 15]);
        const frame = replayGoldExcerpt(byId('g13d'), byId('g13d').reference).result.items.frames[0];
        expect([frame.opens?.opens, frame.closes?.closes]).toEqual([90, 142]);
        const resumed = replayGoldExcerpt(byId('g13c'), byId('g13c').reference).result.items.frames.map((f) => (f.opens ?? f.closes)?.opens);
        expect(resumed).toEqual([28, 34]);
    });

    it('shows its entities as E1, E2, … in their listed order, the narrator marked and the aliases on their line, within the bytes', () => {
        for (const e of patternDissectGoldExcerpts) {
            expect([e.id, goldBlock(e).shown]).toEqual([e.id, e.entities.map((x) => x.key)]);
            expect(goldBlock(e).bytes).toBeLessThanOrEqual(PATTERN_GOLD_BLOCK_MAX_BYTES);
        }
        expect(goldBlock(byId('g02a')).text).toBe('E1 | CHARACTER | Dante | narrator\nE2 | CHARACTER | Virgil | also: Virgilius; Master');
    });

    it('records one call over the whole excerpt; a null or ill-formed answer is a failed call', () => {
        const e = byId('g01a');
        expect(goldRecord(e, e.reference)).toMatchObject({ offset: 0, length: goldExcerptText(e).length, shown: e.entities.map((x) => x.key), outcome: 'READ' });
        expect(goldRecord(e, null)).toMatchObject({ outcome: 'FAILED', output: null });
        expect(goldRecord(e, { occurrences: 'none' })).toMatchObject({ outcome: 'FAILED', output: null });
        expect(gradeGoldExcerpt(e, null).failures).toEqual(['CALL_FAILED', 'MISSING_OCC_0']);
        expect(gradeGoldExcerpt(e, null, { notSent: true }).failures).toEqual(['NOT_SENT', 'MISSING_OCC_0']);
    });

    it.each([
        ['g02a', 'Virgil, named only as “Master”'],
        ['g03a', 'Anticlea, named only as “mother”'],
        ['g06a', 'Virgil, named only as “Master”'],
        ['g15b', 'Cacciaguida, named only as “beloved tree”'],
    ])('carries the aliases to the dissection: without its lookup, %s’s occurrence binding %s is refused', (id) => {
        const e = byId(id);
        const record = goldRecord(e, e.reference);
        const bare = replayUnit({ ...goldInput(e), lookup: NO_ENTITY_LOOKUP }, seedRegistry(e.entities.map((x) => ({ key: x.key, kind: x.kind, name: x.name })), NO_ENTITY_LOOKUP), [record]);
        expect(bare.report.refusals.occurrences).toEqual({ ENTITY_NOT_NAMED: 1 });
        expect(replayUnit(goldInput(e), goldRegistry(e), [record]).report.refusals.occurrences).toEqual({});
    });

    it('names the narrator by code’s mark alone: without it, every occurrence binding the unnamed narrator is refused', () => {
        for (const [id, refused] of [
            ['g01a', 1],
            ['g02a', 2],
            ['g08b', 2],
            ['g14b', 1],
        ] as const) {
            const e = byId(id);
            const unmarked = replayUnit({ ...goldInput(e), narratorKey: null }, goldRegistry(e), [goldRecord(e, e.reference)]);
            expect([id, unmarked.report.refusals.occurrences]).toEqual([id, { ENTITY_NOT_NAMED: refused }]);
        }
    });

    it('maps a declared entity back to the excerpt’s key by its name, whatever key the run minted', () => {
        const e = byId('g14a');
        const { result } = replayGoldExcerpt(e, e.reference);
        expect(result.items.entitiesDeclared.map((x) => [x.key, x.name])).toEqual([['e1', 'my men']]);
        expect(gradeGoldExcerpt(e, e.reference).keptMatched).toBe(2);
    });
});

describe('each load check refuses a planted bad copy, naming the excerpt', () => {
    const cases: readonly [string, string, Edit, RegExp][] = [
        ['a text that is not the recorded one', 'g01a', (_e, t) => void (t.value = `${t.value} more`), /g01a's file does not have the SHA-256 the row records/],
        ['a file named for another excerpt', 'g01a', (e) => void (e.file = 'g01b.txt'), /g01a names the file g01b\.txt, not g01a\.txt/],
        ['a text past one piece', 'g13a', withText((t) => `${t}\n\n${'And they sat on through the night. '.repeat(100).trim()}`), /g13a is \d+ characters, past 8000/],
        ['whitespace at the text’s edge', 'g02a', withText((t) => `${t}\n`), /g02a is empty or has whitespace at its start or end/],
        ['a carriage return', 'g02a', withText((t) => t.replaceAll('\n', '\r\n')), /g02a holds a carriage return/],
        ['a remnant of the archive', 'g15c', withText((t) => t.replace('Agamemnon', 'Agamemnon of Project Gutenberg')), /g15c holds a remnant of the archive/],
        ['a line citing the Odyssey by a line of the Greek', 'g15c', withText((t) => t.replace('Agamemnon', `Agamemnon (${ODYSSEY_LINE_CITED})`)), /g15c holds a line the D53 words rule refuses/],
        ['a passage of another unit than its key', 'g03a', (e) => void (e.passage.book = 10), /g03a is cited in od\.10, not its key od\.11/],
        ['a passage of another work than its row', 'g03a', (e) => void (e.work.catalogue = 'COMMEDIA'), /g03a's passage is of another work than its row/],
        ['a key that is no unit of its work', 'g02a', (e) => void (e.key = 'od.3'), /g02a's key od\.3 is no unit of its work/],
        ['a passage wider than the text', 'g02a', (e) => void (e.passage.lines = [1, 24]), /g02a does not span Inf\. 3\.1–24/],
        ['a passage narrower than the text', 'g15a', (e) => void (e.passage.paragraphs = [6, 8]), /g15a does not span Butler XI ¶6–8/],
        ['a repeated key', 'g02a', (e) => void (e.declares[0].key = 'e.dante'), /g02a repeats an entity key/],
        ['a known entity the excerpt does not name', 'g07b', (e) => void (e.entities[0].name = 'Laodamas the younger'), /g07b does not name e\.echeneus by its name or an alias/],
        ['an alias taken away from an entity named only by it', 'g15b', (e) => void delete e.entities[1].aliases, /g15b does not name e\.cacciaguida by its name or an alias/],
        ['a declared name the excerpt does not hold', 'g02a', (e) => void e.declares[0].names.push('the portal'), /g02a does not hold the name "the portal" of n\.gate/],
        ['a declared name of pronouns only', 'g02a', (e) => void e.declares[0].names.push('it'), /g02a gives n\.gate a name that is only pronouns/],
        ['a declared name a known entity has', 'g02a', (e) => void e.declares[0].names.push('Master'), /g02a gives n\.gate a name of a known entity/],
        ['a narrator who is no known entity', 'g02a', (e) => void (e.narratorKey = 'e.nobody'), /g02a names a narrator that is no known entity/],
        ['a narrator mark taken away from a narrator the excerpt never names', 'g01a', (e) => void delete e.narratorKey, /g01a does not name e\.ulysses/],
        ['entities out of the order the excerpt names them', 'g02a', (e) => void e.entities.reverse(), /g02a lists its entities out of the order the excerpt names them/],
        ['a slot that is no slot of the move', 'g09a', (e) => void (e.expect.occurrences[0].slots.realm = 'e.arete'), /g09a expected occurrence 0 names realm, which is no slot of PLEAD_AT_THE_KNEES/],
        ['a required slot left unnamed', 'g09a', (e) => void delete e.expect.occurrences[0].slots.asked, /g09a expected occurrence 0 leaves the required slot asked of PLEAD_AT_THE_KNEES unnamed/],
        ['a key that is no entity of the excerpt', 'g09a', (e) => void (e.expect.occurrences[0].slots.asked = 'e.nobody'), /g09a expected occurrence 0 names e\.nobody/],
        ['a slot bound to a kind it does not take (D89)', 'g02a', (e) => void (e.expect.occurrences[0].slots.traveller = 'n.gate'), /g02a expected occurrence 0 binds traveller to a kind it does not take/],
        ['a tie to oneself', 'g03a', (e) => void e.expect.ties.push({ tie: 'KIN', a: 'e.anticlea', b: 'e.anticlea' }), /g03a expected tie 0 ties an entity to itself/],
        ['a frame that neither opens nor closes', 'g13b', (e) => void ((e.expect.frames[0].opens = false), (e.expect.frames[0].closes = false)), /g13b expected frame 0 neither opens nor closes/],
        ['a story order not between two expected occurrences', 'g12a', (e) => void e.expect.storyOrder.push({ before: 0, after: 5 }), /g12a expected story order 0 does not name two expected occurrences/],
        ['a near miss naming a slot of another move', 'g02b', (e) => void e.nearMisses.push({ kind: 'move', code: 'BAR_THE_WAY', slots: { realm: '*' }, why: 'w' }), /g02b near miss 2 names realm, which is no slot of BAR_THE_WAY/],
        ['an anchor the excerpt does not hold', 'g09a', (e) => void (e.expect.occurrences[0].anchor = 'she laid her hands upon his knees'), /g09a expected occurrence 0's anchor is not found/],
        ['an anchor the excerpt holds twice', 'g07a', (e) => void (e.expect.occurrences[1].anchor = 'upon the ground'), /g07a expected occurrence 1's anchor is found more than once/],
        ['an excerpt with nothing to grade', 'g02c', (e) => void (e.nearMisses = []), /g02c expects nothing and forbids nothing/],
        ['a bare number.number in its strings (D53)', 'g01a', (e) => void (e.tests = `${e.tests}, as in 11.38`), /g01a holds a line citation or a bare number\.number \(D53\)/],
        ['a reference out of the schema’s shape', 'g01a', (e) => void (e.reference = {} as Draft['reference']), /g01a's reference is not in the output schema's shape/],
        [
            'a reference holding an item the validator refuses',
            'g09a',
            (e) => void (e.reference.occurrences[0].gloss = 'Ulysses laid his hands upon the knees of the queen in the hall of Poseidon.'),
            /g09a's reference has items the validator refuses \(NOT_GROUNDED=1\)/,
        ],
        [
            'a reference that does not pass its own excerpt',
            'g09a',
            (e) => {
                e.reference.occurrences[0].slots = [
                    { slot: 'suppliant', entity: 'E2' },
                    { slot: 'asked', entity: 'E1' },
                ];
                e.reference.occurrences[0].gloss = 'Arete laid her hands upon the knees of Ulysses.';
            },
            /g09a's reference does not pass its own excerpt \(MISSING_OCC_0\)/,
        ],
        [
            'a reference gloss refused only under the STRICT reading (D93)',
            'g09a',
            (e, text) => {
                withText((t) => t.replace('he laid his hands upon the knees of the queen', 'he laid his hands upon the knees of the queen as if all is lost'))(e, text);
                e.reference.occurrences[0].quote = 'then he laid his hands upon the knees of the queen as if all is lost';
                e.reference.occurrences[0].gloss = 'Ulysses laid his hands upon the knees of the queen as if all is lost.';
            },
            /g09a's reference gloss of O1 holds a phrase the label refusals refuse under the STRICT reading/,
        ],
        ['a near miss the reference keeps', 'g09a', (e) => void e.nearMisses.push({ kind: 'move', code: 'PLEAD_AT_THE_KNEES', why: 'w' }), /g09a's reference does not pass its own excerpt \(NEAR_MISS_0\)/],
    ];

    it.each(cases)('%s', (_label, id, edit, message) => {
        expect(problemsOf(id, edit).join('\n')).toMatch(message);
    });

    it('the copies differ from the committed rows only by the planted edit (each check sees one fault)', () => {
        for (const id of new Set(cases.map(([, id]) => id))) expect([id, problemsOf(id, () => undefined)]).toEqual([id, []]);
    });
});

describe('the set loader', () => {
    const files = setJson.excerpts.map((e) => e.file);
    const clone = () => JSON.parse(JSON.stringify(setJson)) as { format: string; cases: { id: string; title: string; excerpts: string[] }[]; excerpts: Record<string, unknown>[] };

    it('loads the committed set against the committed files', () => {
        expect(loadPatternDissectGoldSet(setJson, { files }).excerpts).toHaveLength(PATTERN_GOLD_EXCERPT_COUNT);
    });

    it('refuses a stray file in the excerpts directory, a row no case names, and a case naming no excerpt', () => {
        expect(() => loadPatternDissectGoldSet(setJson, { files: [...files, 'g16a.txt'] })).toThrow('the excerpts directory holds files no row names (g16a.txt)');
        const orphan = clone();
        orphan.cases[0].excerpts = ['g01a'];
        expect(() => loadPatternDissectGoldSet(orphan)).toThrow('g01b is in no case');
        const unknown = clone();
        unknown.cases[0].excerpts.push('g01z');
        expect(() => loadPatternDissectGoldSet(unknown)).toThrow('g01 names g01z, which is no excerpt');
    });

    it('refuses an excerpt in two cases, one named for another case, and a repeated id', () => {
        const twice = clone();
        twice.cases[1].excerpts.push('g01a');
        expect(() => loadPatternDissectGoldSet(twice)).toThrow(/g01a is (in two cases|not named for its case g02)/);
        const misnamed = clone();
        misnamed.cases[0].excerpts.push(misnamed.cases[1].excerpts.shift()!);
        expect(() => loadPatternDissectGoldSet(misnamed)).toThrow('g02a is not named for its case g01');
        const repeated = clone();
        repeated.cases[0].id = 'g02';
        expect(() => loadPatternDissectGoldSet(repeated)).toThrow('g02 appears twice');
    });

    it('holds the counts', () => {
        expect(() => loadPatternDissectGoldSet(setJson, { counts: { cases: 15, excerpts: 39 } })).toThrow('the set holds 15 cases and 38 excerpts, not 15 and 39');
    });

    it('refuses by its schema a work named flat, an Odyssey passage with a line member, and an unknown member', () => {
        const flat = clone();
        flat.excerpts[0].work = 'ODYSSEY';
        expect(() => loadPatternDissectGoldSet(flat)).toThrow('the set does not read (excerpts.0.work: invalid_type)');
        const lined = clone();
        (lined.excerpts[0].passage as Record<string, unknown>).lines = [1, 2];
        expect(() => loadPatternDissectGoldSet(lined)).toThrow('the set does not read (excerpts.0.passage: unrecognized_keys)');
        const extra = clone();
        extra.excerpts[0].firstPosition = 1;
        expect(() => loadPatternDissectGoldSet(extra)).toThrow('the set does not read (excerpts.0: unrecognized_keys)');
    });

    it('reads every excerpt through the reader it is given, and names every problem it finds', () => {
        const read = (file: string) => (file === 'g05a.txt' || file === 'g11b.txt' ? `${committedText(file)} ` : committedText(file));
        expect(() => loadPatternDissectGoldSet(setJson, { read })).toThrow(/g05a's file does not have the SHA-256[\s\S]*g11b's file does not have the SHA-256/);
    });
});
