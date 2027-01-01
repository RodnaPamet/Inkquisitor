/**
 * THE DEEP CHECK'S SELECTION BENCHMARK — CASES (reasoning roadmap I0). Pure, seeded, fictional.
 *
 * The question the benchmark asks is narrow and model-free: when one subject holds more live facts than one deep
 * call carries, does the call that checks the subject still show an older fact BESIDE the new fact it matters to?
 * Whether the model then flags the pair is a later gate (the Evals workflow, real spend); here a pair is RECOVERED
 * when both ids are in one planned call.
 *
 * Families (each case is one fictional book with one TARGET subject and a few small neighbours):
 *
 *   POSITIVE   one old fact about a proposition, more than `CONTINUITY_FACTS_PER_CALL_MAX` filler facts after it,
 *              and a NEW trigger fact about the same proposition (arrived in the pass). Newest-first cannot show
 *              them together BY CONSTRUCTION — so the count recovered on POSITIVE cases is never the result alone:
 *              it is read beside `prevalence.ts` (how often a subject is that large) and beside the PARAPHRASE
 *              sub-family, whose pairs a lexical selector should miss (three of the four pairs share no content
 *              word; the fourth shares "eye", so TYPED finds it).
 *   IN_WINDOW  the relevant older fact is inside the newest window: every arm must keep the pair (a regression check).
 *   CLEAN      no relevant older fact: measures what a selector displaces from the newest window for nothing.
 *
 * Splits are by BOOK, and by vocabulary for OBJECTS AND PLACES ONLY: the two splits draw those from disjoint halves of
 * the pools, so every SECRET, LOCATION and POSSESSION pair of the holdout is new to a relation tuned on development.
 * The other pools (secrets' own words, skills, traits, paraphrases, filler) are SHARED. TRAIT, ABILITY and PARAPHRASE
 * have FOUR distinct pairs each, and of their ten holdout cases ten, eight and six repeat a development pair under
 * another name: read each of those three as four texts, not as ten independent cases. This set stays as it is, because its
 * digest pins the recorded runs; `fresh-cases.ts` is the holdout that splits every pool, and `supplementary-cases.ts`
 * the scenarios neither set holds (renames, explained pairs, negations, long passes).
 *
 * BOUNDARY cases exercise the shipped pipeline's limits one at a time (99 / 100 / 101 facts, the 4,000-fact read,
 * the rule sweep's 400-fact group, the budget halving), each with the omission cause it must record.
 *
 * The generator is deterministic; `selectionCasesDigest` pins the whole set, so the holdout cannot drift unnoticed.
 *
 * Original content written for Inkquisitor; every name is invented.
 */
import { createHash } from 'node:crypto';
import type { FactPredicate } from '@/lib/sources/vocabulary';

export type SelectionSplit = 'dev' | 'holdout' | 'boundary' | 'fresh' | 'third' | 'fourth' | 'supplementary';
export type SelectionFamily = 'POSITIVE' | 'IN_WINDOW' | 'CLEAN' | 'EXPLAINED';
export type PositiveKind = 'SECRET' | 'LOCATION' | 'POSSESSION' | 'ABILITY' | 'TRAIT' | 'PARAPHRASE';
/** What a supplementary case is about (`supplementary-cases.ts`). */
export type SupplementaryKind = 'RENAMED' | 'NEGATED' | 'AUTHOR_RESOLUTION' | 'FLASHBACK' | 'EARLIER_SOURCE';

export interface SelectionFact {
    readonly id: string;
    readonly subjectId: string;
    readonly subjectKind: string;
    readonly predicate: FactPredicate;
    readonly statement: string;
    readonly objectLiteral: string | null;
    /** When the source states it (the 4,000-fact read orders by this). */
    readonly statedAt: number;
    /** When it reached the check (the planner orders by this; `decidedAt` for a source fact in production). */
    readonly arrivedAt: number;
    readonly draft: boolean;
    readonly storyTimeFrom: string | null;
    readonly storyTimeTo: string | null;
    /** When its row was written, where that is not when it arrived (a source fact confirmed later). Absent: as it arrived. */
    readonly createdAt?: number;
    /** Its place in the story order, as the call words it. Absent: none. */
    readonly at?: { readonly element: string; readonly position: number; readonly order: string };
}

export interface SelectionCase {
    readonly id: string;
    readonly split: SelectionSplit;
    readonly family: SelectionFamily;
    readonly kind: PositiveKind | SupplementaryKind | null;
    /** What a boundary case exercises (null for dev / holdout cases). */
    readonly boundary: string | null;
    readonly target: string;
    readonly facts: readonly SelectionFact[];
    /** Facts that arrived after this are new to the pass. */
    readonly coveredThrough: number;
    /** The per-call budget, in the benchmark's cost units (`selectionWorstCase`); null: no budget pressure. */
    readonly budget: number | null;
    /** Pairs a reader must see side by side. */
    readonly expect: ReadonlyArray<{ readonly a: string; readonly b: string }>;
    /** The cause a boundary case must record for each expected pair the shipped pipeline loses, or null. */
    readonly expectCause: string | null;
    /** Pairs that look contradictory and are not, each with the fact that says why (never in `expect`). */
    readonly explained?: ReadonlyArray<{ readonly a: string; readonly b: string; readonly by: string }>;
}

/** mulberry32: a small seeded generator (the same numbers on every platform). */
export function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export type Rng = () => number;
const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (r: Rng, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));

const NAMES = ['Mira', 'Tovan', 'Elsk', 'Brannoc', 'Iselde', 'Quill', 'Harrowmere', 'Odile', 'Fenwick', 'Saray', 'Corvin', 'Lethe', 'Anwen', 'Darro', 'Ysolde', 'Pell'];
/** Split in half by index parity: even entries are development words, odd entries holdout words. */
const OBJECTS = ['vault', 'ledger', 'compass', 'lantern', 'reliquary', 'cipher', 'signet', 'astrolabe', 'casket', 'charter', 'mirror', 'tinderbox', 'spyglass', 'hourglass', 'gauntlet', 'locket'];
const PLACES = ['Varn', 'Orl', 'Kestrel Ford', 'the Saltmarch', 'Grey Abbey', 'Hollin', 'the Undercroft', 'Marrowgate', 'Lowmere', 'the Drift', 'Ashen Quay', 'Tamberly', 'Corran', 'the Weald', 'Brightwater', 'Sile'];
const SECRETS = ['code', 'password', 'sigil', 'riddle', 'cipher key', 'true name'];
const SKILLS: ReadonlyArray<{ base: string; did: string }> = [
    { base: 'swim', did: 'swam across the river' },
    { base: 'read', did: 'read the letter aloud' },
    { base: 'ride', did: 'rode through the night' },
    { base: 'fight', did: 'fought off three guards' },
];
const PARAPHRASES: ReadonlyArray<{ old: string; trigger: string }> = [
    { old: 'first learned the combination to the strongroom', trigger: 'dialled the right numbers without hesitating' },
    { old: 'has never met her father', trigger: 'embraced the man who raised her' },
    { old: 'lost the sight of one eye in the fire', trigger: 'aimed the bow with both eyes open' },
    { old: 'swore an oath never to return north', trigger: 'crossed the northern border at dawn' },
];
const TRAITS: ReadonlyArray<{ old: string; now: string }> = [
    { old: 'fearless in a fight', now: 'terrified of any fight' },
    { old: 'unable to keep a secret', now: 'the keeper of every secret in the valley' },
    { old: 'deeply afraid of horses', now: 'happiest on a horse' },
    { old: 'a lifelong teetotaller who never touches wine', now: 'fond of a jug of wine every evening' },
];
const FILLER: ReadonlyArray<{ predicate: FactPredicate; text: (r: Rng, w: Words) => string }> = [
    { predicate: 'TRAIT', text: (r) => `is ${pick(r, ['patient', 'quick-tempered', 'wry', 'superstitious', 'generous', 'secretive'])} with strangers` },
    { predicate: 'WANT', text: (r) => `wants ${pick(r, ['a quiet harvest', 'her brother home', 'a seat on the council', 'to see the sea'])}` },
    { predicate: 'EVENT', text: (r, w) => `walked to the market in ${pick(r, w.places)} on ${pick(r, ['a wet morning', 'the fair day', 'the last day of spring'])}` },
    { predicate: 'RELATIONSHIP', text: (r) => `trusts ${pick(r, NAMES)} more than ${pick(r, NAMES)}` },
    { predicate: 'BACKSTORY', text: (r, w) => `spent a winter mending nets in ${pick(r, w.places)}` },
    { predicate: 'APPEARANCE', text: (r) => `wears a ${pick(r, ['grey', 'green', 'patched', 'borrowed'])} cloak` },
    { predicate: 'EVENT', text: (r, w) => `argued with the ${pick(r, ['miller', 'reeve', 'ferryman', 'priest'])} about the ${pick(r, w.objects)} tax` },
    { predicate: 'POSSESSION', text: (r) => `keeps ${pick(r, ['a whittled bird', 'three copper coins', 'a dried rose', 'a bent nail'])} in a pocket` },
];

interface Words {
    readonly objects: readonly string[];
    readonly places: readonly string[];
}

const DEV_WORDS: Words = { objects: OBJECTS.filter((_, i) => i % 2 === 0), places: PLACES.filter((_, i) => i % 2 === 0) };
const HOLDOUT_WORDS: Words = { objects: OBJECTS.filter((_, i) => i % 2 === 1), places: PLACES.filter((_, i) => i % 2 === 1) };

/** The window the shipped planner shows an oversized subject (`CONTINUITY_FACTS_PER_CALL_MAX`). */
const WINDOW = 100;
const HOUR = 3_600_000;
const COVERED = 1_000 * HOUR;

interface Builder {
    readonly facts: SelectionFact[];
    add(f: Omit<SelectionFact, 'id' | 'subjectKind' | 'draft' | 'storyTimeFrom' | 'storyTimeTo' | 'objectLiteral'> & Partial<Pick<SelectionFact, 'draft' | 'storyTimeFrom' | 'storyTimeTo' | 'objectLiteral'>>): string;
}

function builder(caseId: string): Builder {
    const facts: SelectionFact[] = [];
    return {
        facts,
        add(f) {
            const id = `${caseId}.f${String(facts.length).padStart(4, '0')}`;
            facts.push({ objectLiteral: null, draft: false, storyTimeFrom: null, storyTimeTo: null, subjectKind: 'CHARACTER', ...f, id });
            return id;
        },
    };
}

/** The old / trigger statements of a positive pair. */
function positivePair(r: Rng, kind: PositiveKind, w: Words, name: string): { old: [FactPredicate, string, string | null]; trigger: [FactPredicate, string, string | null] } {
    switch (kind) {
        case 'SECRET': {
            const obj = pick(r, w.objects);
            const secret = pick(r, SECRETS);
            return { old: ['KNOWLEDGE', `${name} does not know the ${obj} ${secret}`, null], trigger: ['EVENT', `${name} used the ${obj} ${secret} to open the door`, null] };
        }
        case 'LOCATION': {
            const [a, b] = [pick(r, w.places), pick(r, w.places)];
            return { old: ['LOCATION', `${name}'s family home is in ${a}`, a], trigger: ['EVENT', `${name} slept in the family home at ${b === a ? `${b} Hill` : b}`, null] };
        }
        case 'POSSESSION': {
            const obj = pick(r, w.objects);
            return { old: ['POSSESSION', `${name} sold the silver ${obj} to a stranger`, `silver ${obj}`], trigger: ['EVENT', `${name} polished the silver ${obj} by the fire`, null] };
        }
        case 'ABILITY': {
            const s = pick(r, SKILLS);
            return { old: ['ABILITY', `${name} cannot ${s.base}`, null], trigger: ['EVENT', `${name} ${s.did}`, null] };
        }
        case 'TRAIT': {
            // Same predicate, not a rule's (a TRAIT can hold several values): the deep check's to judge.
            const t = pick(r, TRAITS);
            return { old: ['TRAIT', `${name} is ${t.old}`, null], trigger: ['TRAIT', `${name} is ${t.now}`, null] };
        }
        case 'PARAPHRASE': {
            const p = pick(r, PARAPHRASES);
            return { old: ['BACKSTORY', `${name} ${p.old}`, null], trigger: ['EVENT', `${name} ${p.trigger}`, null] };
        }
    }
}

function addFiller(b: Builder, r: Rng, w: Words, subjectId: string, name: string, count: number, startHour: number): number {
    let h = startHour;
    for (let i = 0; i < count; i++) {
        const f = pick(r, FILLER);
        h += 1;
        b.add({ subjectId, predicate: f.predicate, statement: `${name} ${f.text(r, w)}`, statedAt: h * HOUR, arrivedAt: h * HOUR });
    }
    return h;
}

/** A few small neighbouring subjects, so the planner packs and the cursor moves as it does in a real book. */
function addNeighbours(b: Builder, r: Rng, w: Words, caseId: string): void {
    const n = int(r, 2, 4);
    for (let i = 0; i < n; i++) {
        const sid = `${caseId}.s${i}`;
        const name = pick(r, NAMES);
        const last = addFiller(b, r, w, sid, name, int(r, 3, 15), 10);
        // Half the neighbours changed in the pass too.
        if (r() < 0.5) b.add({ subjectId: sid, predicate: 'EVENT', statement: `${name} came back from ${pick(r, w.places)}`, statedAt: (last + 1) * HOUR, arrivedAt: COVERED + (i + 1) * HOUR });
    }
}

function buildCase(split: 'dev' | 'holdout', family: SelectionFamily, kind: PositiveKind | null, index: number, seed: number): SelectionCase {
    const r = mulberry32(seed);
    const w = split === 'dev' ? DEV_WORDS : HOLDOUT_WORDS;
    const id = `${split}-${family.toLowerCase()}-${String(index).padStart(3, '0')}`;
    const b = builder(id);
    addNeighbours(b, r, w, id);
    // The target's id sorts after the neighbours' (".t" > ".s"): its place in the pass is fixed and recorded.
    const target = `${id}.t`;
    const name = pick(r, NAMES);
    const k = kind ?? pick(r, ['SECRET', 'LOCATION', 'POSSESSION', 'ABILITY'] as const);
    const pair = positivePair(r, k, w, name);
    const expect: Array<{ a: string; b: string }> = [];
    let h = 20;
    let oldId: string | null = null;
    if (family === 'POSITIVE') {
        oldId = b.add({ subjectId: target, predicate: pair.old[0], statement: pair.old[1], objectLiteral: pair.old[2], statedAt: h * HOUR, arrivedAt: h * HOUR });
        h = addFiller(b, r, w, target, name, int(r, WINDOW, WINDOW + 160), h);
    } else if (family === 'IN_WINDOW') {
        h = addFiller(b, r, w, target, name, int(r, WINDOW + 10, WINDOW + 160), h);
        oldId = b.add({ subjectId: target, predicate: pair.old[0], statement: pair.old[1], objectLiteral: pair.old[2], statedAt: (h + 1) * HOUR, arrivedAt: (h + 1) * HOUR });
        h = addFiller(b, r, w, target, name, int(r, 5, 40), h + 1);
    } else {
        h = addFiller(b, r, w, target, name, int(r, WINDOW + 10, WINDOW + 160), h);
    }
    const triggerId = b.add({ subjectId: target, predicate: pair.trigger[0], statement: pair.trigger[1], objectLiteral: pair.trigger[2], statedAt: (h + 1) * HOUR, arrivedAt: COVERED + 50 * HOUR });
    if (oldId) expect.push({ a: oldId, b: triggerId });
    return { id, split, family, kind: family === 'POSITIVE' ? k : null, boundary: null, target, facts: b.facts, coveredThrough: COVERED, budget: null, expect, expectCause: null };
}

/** The development and holdout sets: by book, objects and places disjoint (the header says what is not). Half of each split is POSITIVE. */
export function splitCases(split: 'dev' | 'holdout'): SelectionCase[] {
    const n = split === 'dev' ? 60 : 120;
    const base = split === 'dev' ? 10_000 : 90_000;
    const kinds: PositiveKind[] = ['SECRET', 'LOCATION', 'POSSESSION', 'ABILITY', 'TRAIT', 'PARAPHRASE'];
    const out: SelectionCase[] = [];
    for (let i = 0; i < n / 2; i++) out.push(buildCase(split, 'POSITIVE', kinds[i % kinds.length], i, base + i));
    for (let i = 0; i < n / 4; i++) out.push(buildCase(split, 'IN_WINDOW', null, i, base + 1_000 + i));
    for (let i = 0; i < n / 4; i++) out.push(buildCase(split, 'CLEAN', null, i, base + 2_000 + i));
    return out;
}

/** A target whose relevant old fact is its OLDEST, with `total` facts in all. */
function sizedCase(id: string, total: number, boundary: string, expectCause: string | null): SelectionCase {
    const r = mulberry32(total * 7919);
    const b = builder(id);
    const target = `${id}.t`;
    const pair = positivePair(r, 'SECRET', DEV_WORDS, 'Mira');
    const oldId = b.add({ subjectId: target, predicate: pair.old[0], statement: pair.old[1], statedAt: HOUR, arrivedAt: HOUR });
    const h = addFiller(b, r, DEV_WORDS, target, 'Mira', total - 2, 1);
    const trig = b.add({ subjectId: target, predicate: pair.trigger[0], statement: pair.trigger[1], statedAt: (h + 1) * HOUR, arrivedAt: COVERED + HOUR });
    return { id, split: 'boundary', family: 'POSITIVE', kind: 'SECRET', boundary, target, facts: b.facts, coveredThrough: COVERED, budget: null, expect: [{ a: oldId, b: trig }], expectCause };
}

/**
 * The shipped pipeline's limits, one at a time. Each names the cause the benchmark must record for the pair the
 * pipeline loses (null: the pipeline keeps it).
 */
export function boundaryCases(): SelectionCase[] {
    const out: SelectionCase[] = [sizedCase('b-99', 99, '99 facts: fits one call', null), sizedCase('b-100', 100, '100 facts: fits exactly', null), sizedCase('b-101', 101, '101 facts: one cut', 'SUBJECT_CUT')];

    // THE 4,000-FACT READ: 3,995 facts on subjects whose ids sort first, then the target (whose id sorts last) with
    // its old fact and its trigger. The read orders subject, then statedAt ASCENDING and takes 4,000: the target's
    // NEWEST facts are what it loses.
    {
        const id = 'b-read-cap';
        const r = mulberry32(4001);
        const b = builder(id);
        for (let s = 0; s < 20; s++) addFiller(b, r, DEV_WORDS, `${id}.a${String(s).padStart(2, '0')}`, pick(r, NAMES), s < 19 ? 200 : 195, 1);
        const target = `${id}.z`;
        const pair = positivePair(r, 'SECRET', DEV_WORDS, 'Mira');
        const oldId = b.add({ subjectId: target, predicate: pair.old[0], statement: pair.old[1], statedAt: HOUR, arrivedAt: HOUR });
        const h = addFiller(b, r, DEV_WORDS, target, 'Mira', 4, 1);
        const trig = b.add({ subjectId: target, predicate: pair.trigger[0], statement: pair.trigger[1], statedAt: (h + 1) * HOUR, arrivedAt: COVERED + HOUR });
        out.push({ id, split: 'boundary', family: 'POSITIVE', kind: 'SECRET', boundary: '4,001 facts: the read cap cuts the target subject (id sorts last)', target, facts: b.facts, coveredThrough: COVERED, budget: null, expect: [{ a: oldId, b: trig }], expectCause: 'READ_CAP' });
    }

    // THE RULE SWEEP'S GROUP: 401+ facts on one subject. Two AGE facts that a VALUE rule pairs; the newer is the
    // 402nd in read order, past the sweep's first 400. The deep-check pair is recorded beside it.
    {
        const id = 'b-rule-group';
        const r = mulberry32(401);
        const b = builder(id);
        const target = `${id}.t`;
        const oldId = b.add({ subjectId: target, predicate: 'AGE', statement: 'Tovan is 40 years old', objectLiteral: '40', statedAt: HOUR, arrivedAt: HOUR });
        const h = addFiller(b, r, DEV_WORDS, target, 'Tovan', 400, 1);
        const newId = b.add({ subjectId: target, predicate: 'AGE', statement: 'Tovan is 19 years old', objectLiteral: '19', statedAt: (h + 1) * HOUR, arrivedAt: COVERED + HOUR });
        out.push({ id, split: 'boundary', family: 'POSITIVE', kind: null, boundary: '402 facts: a rule pair past the sweep’s 400-fact group', target, facts: b.facts, coveredThrough: COVERED, budget: null, expect: [{ a: oldId, b: newId }], expectCause: 'RULE_GROUP_CAP' });
    }

    // THE BUDGET HALVING: a 60-fact subject (it fits the call by count) whose worst case is over the budget. The
    // planner halves it with `slice(0, half)` over the subject's facts as read (statedAt ascending): it keeps the
    // OLDEST half and drops the new trigger.
    {
        const id = 'b-halved';
        const r = mulberry32(60);
        const b = builder(id);
        const target = `${id}.t`;
        const pair = positivePair(r, 'SECRET', DEV_WORDS, 'Mira');
        const oldId = b.add({ subjectId: target, predicate: pair.old[0], statement: pair.old[1], statedAt: HOUR, arrivedAt: HOUR });
        const h = addFiller(b, r, DEV_WORDS, target, 'Mira', 58, 1);
        const trig = b.add({ subjectId: target, predicate: pair.trigger[0], statement: pair.trigger[1], statedAt: (h + 1) * HOUR, arrivedAt: COVERED + HOUR });
        const facts = b.facts;
        // A budget that 60 facts exceed and 30 fit (cost units: `selectionWorstCase`).
        const cost = facts.reduce((n, f) => n + f.statement.length + 40, 0);
        out.push({ id, split: 'boundary', family: 'POSITIVE', kind: 'SECRET', boundary: '60 facts over the per-call budget: the halving keeps the oldest half', target, facts, coveredThrough: COVERED, budget: Math.ceil(cost * 0.6), expect: [{ a: oldId, b: trig }], expectCause: 'HALVED_OLDEST' });
    }
    return out;
}

/** Every case of the benchmark, in a fixed order. */
export function allSelectionCases(): SelectionCase[] {
    return [...splitCases('dev'), ...splitCases('holdout'), ...boundaryCases()];
}

/** SHA-256 over the cases' canonical JSON: pinned by the benchmark's test, so the holdout cannot drift unnoticed. */
export function selectionCasesDigest(cases: readonly SelectionCase[] = allSelectionCases()): string {
    return createHash('sha256').update(JSON.stringify(cases)).digest('hex');
}
