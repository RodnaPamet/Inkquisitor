/**
 * THE SUPPLEMENTARY CASES (reasoning roadmap, 2026-12-24). Pure, seeded, fictional. The scenarios the plan named and the
 * first case set (`cases.ts`) does not hold. They have a digest of their own; the first set's is untouched.
 *
 *   RENAMED     the character's name changed between the old fact and the new one (one subject, two names).
 *   NEGATED     the two facts are the same sentence but for a "not", among restatements that agree with one of them. A
 *               similarity ranks the restatements as high as the contradiction, so it can never say which is which.
 *   EXPLAINED   the pair looks contradictory and is not, because a third fact says why: the author's own resolution, a
 *               flashback, or what happened in between. Nothing is expected; what is counted is whether a call that
 *               shows the pair also shows the explanation (`explanationsShown`).
 *   BOUNDARY    s-three-nights   six oversized entries, two calls a night: the cursor is carried over three nights
 *               s-over-budget    ten of the entry's facts are over the budget: halving gives up and the pass goes past it
 *               s-late-source    a source fact written long ago and confirmed in the pass, in a book of more than 4,000
 *                                facts: a read ordered by when rows were WRITTEN never returns it
 *
 * Scenarios, not a holdout: they were written to exercise known limits, and are reported one by one.
 *
 * Original content written for Inkquisitor; every name is invented.
 */
import { createHash } from 'node:crypto';
import type { FactPredicate } from '@/lib/sources/vocabulary';
import { mulberry32, type SelectionCase, type SelectionFact, type SupplementaryKind } from './cases';
import { errands } from './fresh-cases';
import { selectionWorstCase } from './pipeline';

const HOUR = 3_600_000;
const COVERED = 1_000_000 * HOUR;

type Side = readonly [FactPredicate, string];

/** Old name, new name, and the pair as each name states it. */
const RENAMED: ReadonlyArray<{ was: string; is: string; old: Side; now: Side }> = [
    { was: 'Wilhelmina', is: 'Sable', old: ['KNOWLEDGE', 'does not know the crypt password'], now: ['EVENT', 'whispered the crypt password to the guard'] },
    { was: 'Tobias', is: 'Anselm', old: ['ABILITY', 'cannot play the organ'], now: ['EVENT', 'played the organ at vespers'] },
    { was: 'Hale', is: 'Halewyn', old: ['POSSESSION', 'surrendered the cavalry sabre for good'], now: ['EVENT', 'polished the cavalry sabre before dawn'] },
    { was: 'Pip', is: 'Philippa', old: ['TRAIT', 'is frightened of dogs'], now: ['TRAIT', 'is never seen without two dogs'] },
    { was: 'Stranger', is: 'Lucan', old: ['BACKSTORY', 'has never visited the vineyard'], now: ['EVENT', 'recognised every row of the vineyard'] },
    { was: 'Agnes', is: 'Agna', old: ['BACKSTORY', 'has no children'], now: ['EVENT', 'put her youngest daughter to bed'] },
];

/** The same sentence with and without its negation, and restatements that agree with the NEW one. */
const NEGATED: ReadonlyArray<{ old: Side; now: Side; restated: readonly string[] }> = [
    { old: ['ABILITY', 'can open the north gate alone'], now: ['ABILITY', 'cannot open the north gate alone'], restated: ['is not able to open the north gate alone', 'cannot open the northern gate without help'] },
    { old: ['KNOWLEDGE', 'knows the name of the traitor'], now: ['KNOWLEDGE', 'does not know the name of the traitor'], restated: ['has not learned the name of the traitor', 'does not know who the traitor is'] },
    { old: ['TRAIT', 'is afraid of the sea'], now: ['TRAIT', 'is not afraid of the sea'], restated: ['is unafraid of the sea', 'does not fear the sea'] },
    { old: ['RELATIONSHIP', 'trusts the harbourmaster'], now: ['RELATIONSHIP', 'does not trust the harbourmaster'], restated: ['has no trust in the harbourmaster', 'never trusts the harbourmaster'] },
    { old: ['BACKSTORY', 'has met the duke'], now: ['BACKSTORY', 'has never met the duke'], restated: ['has not met the duke', 'and the duke have never met'] },
    { old: ['POSSESSION', 'owns the mill'], now: ['POSSESSION', 'does not own the mill'], restated: ['is not the owner of the mill', 'never owned the mill'] },
];

/** An apparent contradiction and the fact that reconciles it. */
const EXPLAINED: ReadonlyArray<{ kind: SupplementaryKind; old: Side; now: Side; by: Side }> = [
    { kind: 'AUTHOR_RESOLUTION', old: ['POSSESSION', 'dropped the signet ring down a well'], now: ['APPEARANCE', 'has the signet ring on'], by: ['OTHER', 'had a copy of the signet ring made after the well: both are true'] },
    { kind: 'AUTHOR_RESOLUTION', old: ['AGE', 'was forty at the siege'], now: ['AGE', 'gives thirty as an age at the siege'], by: ['OTHER', 'lies about being thirty at the siege: both facts stand'] },
    { kind: 'AUTHOR_RESOLUTION', old: ['RELATIONSHIP', 'is the sworn enemy of the ferry captain'], now: ['EVENT', 'shared supper with the ferry captain'], by: ['OTHER', 'keeps up the feud with the ferry captain only in public'] },
    { kind: 'FLASHBACK', old: ['ABILITY', 'has been blind since the fire'], now: ['EVENT', 'watched the parade from the balcony'], by: ['EVENT', 'watched that parade the summer before the fire, in a chapter that looks back'] },
    { kind: 'FLASHBACK', old: ['LOCATION', 'has been in prison since spring'], now: ['EVENT', 'picnicked by the lake'], by: ['BACKSTORY', 'remembers the picnic by the lake from the year before prison'] },
    { kind: 'FLASHBACK', old: ['RELATIONSHIP', 'is estranged from a twin'], now: ['EVENT', 'built a raft with a twin'], by: ['BACKSTORY', 'built the raft as a child, long before the twins were estranged'] },
    { kind: 'EARLIER_SOURCE', old: ['POSSESSION', 'sold the grey mare at the fair'], now: ['EVENT', 'rode the grey mare to the coast'], by: ['EVENT', 'bought the grey mare back at midsummer'] },
    { kind: 'EARLIER_SOURCE', old: ['KNOWLEDGE', 'does not know the crossing signal'], now: ['EVENT', 'gave the crossing signal'], by: ['EVENT', 'was taught the crossing signal by a deserter'] },
    { kind: 'EARLIER_SOURCE', old: ['MEMBERSHIP', 'was expelled from the guild'], now: ['EVENT', 'voted at the guild assembly'], by: ['MEMBERSHIP', 'was readmitted to the guild on appeal'] },
];

function book(id: string) {
    const facts: SelectionFact[] = [];
    return {
        facts,
        add(subjectId: string, f: { predicate: FactPredicate; statement: string; arrivedAt: number; createdAt?: number }): string {
            const fid = `${id}.f${String(facts.length).padStart(4, '0')}`;
            facts.push({ objectLiteral: null, draft: false, storyTimeFrom: null, storyTimeTo: null, subjectKind: 'CHARACTER', subjectId, statedAt: f.createdAt ?? f.arrivedAt, ...f, id: fid });
            return fid;
        },
    };
}

/** One entry past a call: `before` errands, the planted facts, `after` errands, then the new fact alone in the pass. */
function planted(id: string, seed: number, input: { family: 'POSITIVE' | 'EXPLAINED'; kind: SupplementaryKind; was: string; is: string; old: Side; now: Side; also: readonly Side[] }): SelectionCase {
    const r = mulberry32(seed);
    const b = book(id);
    const target = `${id}.t`;
    const used = new Set<string>();
    let h = 0;
    const errand = (name: string, n: number) => errands(r, name, n, used).forEach((f) => b.add(target, { ...f, arrivedAt: ++h * HOUR }));
    errand(input.was, 20);
    const a = b.add(target, { predicate: input.old[0], statement: `${input.was} ${input.old[1]}`, arrivedAt: ++h * HOUR });
    const also = input.also.map(([predicate, text]) => {
        errand(input.was, 10);
        return b.add(target, { predicate, statement: `${input.was} ${text}`, arrivedAt: ++h * HOUR });
    });
    // Every planted fact is outside the newest hundred.
    errand(input.was, 60);
    errand(input.is, 60);
    const now = b.add(target, { predicate: input.now[0], statement: `${input.is} ${input.now[1]}`, arrivedAt: COVERED + HOUR });
    const positive = input.family === 'POSITIVE';
    return {
        id, split: 'supplementary', family: input.family, kind: input.kind, boundary: null, target, facts: b.facts, coveredThrough: COVERED, budget: null,
        expect: positive ? [{ a, b: now }] : [], expectCause: null, ...(positive ? {} : { explained: [{ a, b: now, by: also[0] }] }),
    };
}

/** An entry of `n` errands with an old fact first and its contradiction arriving in the pass. */
function entry(b: ReturnType<typeof book>, r: () => number, subjectId: string, name: string, n: number): { a: string; b: string } {
    const used = new Set<string>();
    const a = b.add(subjectId, { predicate: 'KNOWLEDGE', statement: `${name} does not know the crypt password`, arrivedAt: HOUR });
    errands(r, name, n, used).forEach((f, i) => b.add(subjectId, { ...f, arrivedAt: (i + 2) * HOUR }));
    return { a, b: b.add(subjectId, { predicate: 'EVENT', statement: `${name} whispered the crypt password to the guard`, arrivedAt: COVERED + HOUR }) };
}

const boundary = (c: Pick<SelectionCase, 'id' | 'boundary' | 'target' | 'facts' | 'budget' | 'expect' | 'expectCause'>): SelectionCase => ({ split: 'supplementary', family: 'POSITIVE', kind: null, coveredThrough: COVERED, ...c });

function threeNights(): SelectionCase {
    const id = 's-three-nights';
    const r = mulberry32(3);
    const b = book(id);
    const pairs = ['Una', 'Dag', 'Tor', 'Eir', 'Finn', 'Sif'].map((name, i) => entry(b, r, `${id}.s${i}`, name, 118));
    return boundary({ id, boundary: 'six entries of 120 facts, two calls a night: the last two are checked on the third', target: `${id}.s5`, facts: b.facts, budget: null, expect: pairs, expectCause: 'SUBJECT_CUT' });
}

function overBudget(): SelectionCase {
    const id = 's-over-budget';
    const r = mulberry32(10);
    const b = book(id);
    const target = `${id}.s1`;
    const small = (s: string, name: string) => {
        errands(r, name, 4, new Set()).forEach((f, i) => b.add(s, { ...f, arrivedAt: (i + 1) * HOUR }));
        b.add(s, { predicate: 'EVENT', statement: `${name} woke early`, arrivedAt: COVERED + HOUR });
    };
    small(`${id}.s0`, 'Una');
    const pair = entry(b, r, target, 'Dag', 38);
    small(`${id}.s2`, 'Tor');
    // Forty facts, halved to twenty and ten; under this budget not even the ten cheapest fit, and five is below the least a call may hold.
    const ten = b.facts.filter((f) => f.subjectId === target).map((fact) => selectionWorstCase([{ fact }])).sort((x, y) => x - y).slice(0, 10).reduce((x, y) => x + y, 0);
    return boundary({ id, boundary: 'ten facts of the entry are over the budget: it is passed over and the next is checked', target, facts: b.facts, budget: ten - 1, expect: [pair], expectCause: 'OVER_BUDGET' });
}

function lateSource(): SelectionCase {
    const id = 's-late-source';
    const r = mulberry32(4100);
    const b = book(id);
    const target = `${id}.s99`;
    // Extracted before everything else in the book, and confirmed by the author in this pass.
    const trigger = b.add(target, { predicate: 'EVENT', statement: 'Una whispered the crypt password to the guard', createdAt: HOUR, arrivedAt: COVERED + HOUR });
    for (let s = 0; s < 40; s++) errands(r, `Extra${String.fromCharCode(65 + (s % 26))}${s}`, 101, new Set()).forEach((f, i) => b.add(`${id}.s${String(s).padStart(2, '0')}`, { ...f, arrivedAt: (2 + s * 101 + i) * HOUR }));
    const old = b.add(target, { predicate: 'KNOWLEDGE', statement: 'Una does not know the crypt password', arrivedAt: 5_000 * HOUR });
    return boundary({ id, boundary: '4,042 facts: a source fact written first and confirmed last', target, facts: b.facts, budget: null, expect: [{ a: old, b: trigger }], expectCause: 'READ_CAP' });
}

export function supplementaryCases(): SelectionCase[] {
    return [
        ...RENAMED.map((x, i) => planted(`s-renamed-${i}`, 100 + i, { family: 'POSITIVE', kind: 'RENAMED', ...x, also: [] })),
        ...NEGATED.map((x, i) => planted(`s-negated-${i}`, 200 + i, { family: 'POSITIVE', kind: 'NEGATED', was: 'Ingrid', is: 'Ingrid', old: x.old, now: x.now, also: x.restated.map((t) => [x.now[0], t] as const) })),
        ...EXPLAINED.map((x, i) => planted(`s-explained-${i}`, 300 + i, { family: 'EXPLAINED', kind: x.kind, was: 'Ruben', is: 'Ruben', old: x.old, now: x.now, also: [x.by] })),
        threeNights(),
        overBudget(),
        lateSource(),
    ];
}

export function supplementaryCasesDigest(cases: readonly SelectionCase[] = supplementaryCases()): string {
    return createHash('sha256').update(JSON.stringify(cases)).digest('hex');
}
