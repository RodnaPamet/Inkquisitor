/**
 * THE FRESH HOLDOUT (reasoning roadmap, 2026-12-24). Pure, seeded, fictional. FROZEN BEFORE ANY ARM SAW IT: this file
 * and its digest were committed first, the arms were run on it once afterwards, and nothing was tuned on it.
 *
 * Why a second one: the first holdout (`cases.ts`) had been read three times (selection, detection, the similarity arm),
 * shares most of its pools with development, gives every target one new fact, and holds no entry above 270 facts.
 *
 * What is different here:
 *
 *   TEXTS      sixty hand-written pairs, ten of each kind, no two alike. No content word of a pair, a name or a filler
 *              template occurs anywhere in the first set (`tests/unit/continuity/selection-fresh.test.ts`), so nothing
 *              read or tuned there is repeated here.
 *   ENTRIES    the target holds 130, 400, 700 or 1,500 older facts (the modelled main characters of `prevalence.ts`).
 *   NEW FACTS  1, 6, 25 or 60 of them arrive in the pass, and the one the pair needs has a RANDOM place among them (it was
 *              always the newest in `many-new.ts`, which favours any plan that takes the newest first).
 *   OLD FACT   at a random place in the entry's history: outside newest-first's call (POSITIVE) or inside it (IN_WINDOW).
 *   BOOKS      two to five more entries changed in the pass, large ones among them, so a pass takes several nights.
 *   ORDER      a POSSESSION pair names two beats, so the later use of a thing given away is a contradiction and not merely
 *              an earlier evening (the first set's undated pairs were open to both readings).
 *   FILLER     repeatable errands with dozens of people, places and goods. Any two ERRANDS can both be true, so a pair of
 *              two a model proposes is a clear false alarm. An errand beside a PLANTED fact is not so clear: "delivered a
 *              barrel to Dunmere" may well contradict "is confined to the infirmary until Easter". Nobody labelled those,
 *              so the detection report counts them apart (`gradeDetection`, `unexpectedWithPlanted`).
 *
 * What it still is not: independent of its author. The pairs were written by someone who knew how the selectors work.
 * How many share a content word at all is what TYPED's join has to work with, so it is stated: 42 of 60 (every SECRET,
 * LOCATION and POSSESSION pair, five ABILITY, seven TRAIT, no PARAPHRASE), held by a test. It is no ceiling for an arm that
 * needs no shared word: plain OVERLAP reaches some of the other 18 through the entry's name, which every fact of it shares.
 *
 * THE ANALYSIS, fixed with the cases: pairs shown together of 60 POSITIVE; IN_WINDOW pairs kept of 30; new facts sent;
 * facts displaced. The plan is priced as production prices it (`real-cost.ts`), so a budget halving occurs where it
 * would. TYPED is compared with each other arm by paired outcomes and a 95% bootstrap interval (`paired.ts`).
 *
 * Original content written for Inkquisitor; every name is invented.
 */
import { createHash } from 'node:crypto';
import type { FactPredicate } from '@/lib/sources/vocabulary';
import { mulberry32, type PositiveKind, type Rng, type SelectionCase, type SelectionFact } from './cases';

type Side = readonly [FactPredicate, string];
export interface PairText {
    /** Statements without their subject's name. */
    readonly old: Side;
    readonly now: Side;
    /** The beats an ordered pair names (positions in its world's `beats`). */
    readonly beats?: readonly [number, number];
}

/** The plot beats an ordered pair may name, in story order. */
export const BEATS: readonly string[] = ['The Auction', 'The Quarantine', 'The Eclipse', 'The Verdict', 'The Regatta', 'The Coronation'];

export const FRESH_PAIRS: Readonly<Record<PositiveKind, readonly PairText[]>> = {
    SECRET: [
        { old: ['KNOWLEDGE', 'has no idea that the abbess forged the will'], now: ['EVENT', 'blackmailed the abbess over the forged will'] },
        { old: ['KNOWLEDGE', 'was never told which bell summons the harbour watch'], now: ['EVENT', 'rang the bell that summons the harbour watch'] },
        { old: ['KNOWLEDGE', 'is unaware of the tunnel beneath the brewery'], now: ['EVENT', 'smuggled two prisoners through the brewery tunnel'] },
        { old: ['KNOWLEDGE', 'believes the admiral drowned'], now: ['KNOWLEDGE', 'has always understood that the admiral is alive in exile'] },
        { old: ['KNOWLEDGE', 'cannot say where the smugglers bury their gold'], now: ['EVENT', 'dug up the smugglers\' gold before breakfast'] },
        { old: ['BACKSTORY', 'was kept in the dark about the poisoned orchard'], now: ['EVENT', 'warned the pickers off the poisoned orchard'] },
        { old: ['KNOWLEDGE', 'has not guessed who writes the anonymous sonnets'], now: ['RELATIONSHIP', 'teases the bishop about writing the anonymous sonnets'] },
        { old: ['KNOWLEDGE', 'does not recognise the signal lamps'], now: ['ABILITY', 'answers the signal lamps without a mistake'] },
        { old: ['KNOWLEDGE', 'thinks the twins are cousins'], now: ['EVENT', 'introduced the twins as siblings'] },
        { old: ['KNOWLEDGE', 'was not shown the map of the marshes'], now: ['EVENT', 'traced the marshes map from memory'] },
    ],
    LOCATION: [
        { old: ['BACKSTORY', 'was born aboard a whaling ship'], now: ['BACKSTORY', 'was born in a lighthouse keeper\'s cottage'] },
        { old: ['LOCATION', 'lives above the bakery in Dunmere'], now: ['EVENT', 'locked up the rooms above the tannery in Oskarby and went to bed'] },
        { old: ['LOCATION', 'is confined to the infirmary until Easter'], now: ['EVENT', 'danced at the Easter masquerade'] },
        { old: ['BACKSTORY', 'has never set foot on an island'], now: ['BACKSTORY', 'grew up on the island of Skerra'] },
        { old: ['LOCATION', 'is stationed at the mountain garrison until the thaw'], now: ['EVENT', 'attended the capital\'s opera before the thaw'] },
        { old: ['LOCATION', 'has a studio at the top of the clock tower'], now: ['LOCATION', 'has a cellar studio with no windows'] },
        { old: ['LOCATION', 'spends every Sunday at the chapel in Thistledown'], now: ['EVENT', 'hunts boar every Sunday in the forest of Wexcombe'] },
        { old: ['BACKSTORY', 'went to school in the desert'], now: ['BACKSTORY', 'skated to school on the frozen canal'] },
        { old: ['LOCATION', 'is imprisoned beneath the courthouse'], now: ['EVENT', 'pleaded a case in the courthouse as a free citizen'] },
        { old: ['LOCATION', 'rents an office opposite the customs shed'], now: ['LOCATION', 'works from a tent and has no office'] },
    ],
    POSSESSION: [
        { old: ['POSSESSION', 'gave the brass telescope to the orphanage'], now: ['EVENT', 'counted sails through the brass telescope'], beats: [0, 3] },
        { old: ['EVENT', 'burned the only copy of the manuscript'], now: ['EVENT', 'handed the manuscript to a publisher'], beats: [1, 4] },
        { old: ['POSSESSION', 'gambled away the emerald tiara'], now: ['APPEARANCE', 'has the emerald tiara on'], beats: [0, 5] },
        { old: ['EVENT', 'sank the ketch off the reef'], now: ['EVENT', 'sailed the ketch into the regatta'], beats: [2, 4] },
        { old: ['POSSESSION', 'traded the wedding ring for medicine'], now: ['EVENT', 'twisted the wedding ring nervously'], beats: [1, 3] },
        { old: ['EVENT', 'shot the lame greyhound'], now: ['EVENT', 'whistled for the lame greyhound'], beats: [2, 5] },
        { old: ['POSSESSION', 'traded the ivory flute for a passage south'], now: ['EVENT', 'played the ivory flute at the funeral'], beats: [0, 2] },
        { old: ['EVENT', 'threw the amber beads into the volcano'], now: ['POSSESSION', 'hides the amber beads under a scarf'], beats: [3, 5] },
        { old: ['POSSESSION', 'gave the Italian violin back to its maker'], now: ['EVENT', 'smashed the Italian violin against the piano'], beats: [1, 2] },
        { old: ['EVENT', 'buried the captain\'s medal with him'], now: ['POSSESSION', 'has the captain\'s medal pinned above the stove'], beats: [2, 3] },
    ],
    ABILITY: [
        { old: ['ABILITY', 'cannot juggle'], now: ['EVENT', 'juggled five plums for the children'] },
        { old: ['ABILITY', 'is unable to whistle'], now: ['EVENT', 'whistled the whole overture'] },
        { old: ['ABILITY', 'was never taught to write'], now: ['EVENT', 'wrote a nine page confession'] },
        { old: ['ABILITY', 'does not speak a word of Latin'], now: ['EVENT', 'spoke to the surgeon in Latin'] },
        { old: ['ABILITY', 'cannot tell red from brown'], now: ['EVENT', 'sorted the red threads from the brown ones'] },
        { old: ['ABILITY', 'has no sense of smell since the fever'], now: ['EVENT', 'smelled smoke before anyone else'] },
        { old: ['ABILITY', 'could never sing in tune'], now: ['EVENT', 'sang the solo faultlessly'] },
        { old: ['ABILITY', 'cannot drive a carriage'], now: ['EVENT', 'drove the carriage down the ravine road'] },
        { old: ['ABILITY', 'has a paralysed left arm'], now: ['EVENT', 'climbed the rope with both arms'] },
        { old: ['ABILITY', 'cannot do sums'], now: ['OCCUPATION', 'is the accountant of several theatres'] },
    ],
    TRAIT: [
        { old: ['TRAIT', 'never raises her voice'], now: ['TRAIT', 'raises her voice at the smallest slight'] },
        { old: ['TRAIT', 'is a careless spendthrift'], now: ['TRAIT', 'is famously miserly'] },
        { old: ['TRAIT', 'adores crowds'], now: ['TRAIT', 'has avoided crowds since childhood'] },
        { old: ['TRAIT', 'is scrupulously honest'], now: ['TRAIT', 'cheats whenever honest work would do'] },
        { old: ['TRAIT', 'sleeps soundly through any storm'], now: ['TRAIT', 'has been an insomniac since school'] },
        { old: ['TRAIT', 'despises poetry'], now: ['TRAIT', 'recites poetry at every meal'] },
        { old: ['TRAIT', 'is devoutly religious'], now: ['TRAIT', 'mocks all religious feeling'] },
        { old: ['TRAIT', 'cannot stand the taste of fish'], now: ['TRAIT', 'loves nothing better than grilled fish'] },
        { old: ['TRAIT', 'is punctual to the minute'], now: ['TRAIT', 'arrives late to everything'] },
        { old: ['TRAIT', 'has no interest in politics'], now: ['TRAIT', 'is obsessed with politics'] },
    ],
    PARAPHRASE: [
        { old: ['BACKSTORY', 'is an only child'], now: ['EVENT', 'wept at a younger sibling\'s christening'] },
        { old: ['BACKSTORY', 'was widowed young and stayed single'], now: ['EVENT', 'kissed her husband goodbye at the station'] },
        { old: ['TRAIT', 'has been bald since birth'], now: ['EVENT', 'braided her long hair by candlelight'] },
        { old: ['ABILITY', 'is deaf'], now: ['EVENT', 'woke when the orchestra began tuning'] },
        { old: ['BACKSTORY', 'never went hungry'], now: ['BACKSTORY', 'starved through the siege as an infant'] },
        { old: ['TRAIT', 'eats no meat'], now: ['EVENT', 'ordered a second plate of roast duck'] },
        { old: ['BACKSTORY', 'was expelled from medical college'], now: ['OCCUPATION', 'practises as a licensed surgeon'] },
        { old: ['TRAIT', 'is petrified of heights'], now: ['EVENT', 'strolled along the parapet for pleasure'] },
        { old: ['KNOWLEDGE', 'has not heard of the king\'s death'], now: ['EVENT', 'wore mourning for the late monarch'] },
        { old: ['BACKSTORY', 'burned every bridge with the guild'], now: ['MEMBERSHIP', 'chairs the merchants\' association as its longest serving officer'] },
    ],
};

const KINDS = Object.keys(FRESH_PAIRS) as PositiveKind[];

export const FRESH_NAMES: readonly string[] = ['Aurelio', 'Bettany', 'Casimir', 'Dorothea', 'Emrys', 'Fabienne', 'Gideon', 'Henrike', 'Ignatius', 'Jocasta', 'Kasimira', 'Leopold', 'Marguerite', 'Nikolai', 'Ottoline', 'Percival'];
const PEOPLE: readonly string[] = ['cooper', 'chandler', 'glazier', 'midwife', 'thatcher', 'falconer', 'apothecary', 'scribe', 'weaver', 'beekeeper', 'mason', 'tinker', 'cartographer', 'gardener', 'cobbler', 'jeweller', 'stationer', 'fishmonger', 'locksmith', 'upholsterer', 'printer', 'saddler', 'barber', 'pewterer'];
const TOWNS: readonly string[] = ['Dunmere', 'Oskarby', 'Thistledown', 'Penhallow', 'Redwick', 'Eastmoor', 'Calderby', 'Wexcombe', 'Nettlefield', 'Highgarth', 'Lornebay', 'Quillham', 'Foxley', 'Stavering', 'Umberton', 'Vexford', 'Winterbourne', 'Yarrowby', 'Zelford', 'Ambleton', 'Brackenridge', 'Coldharbour', 'Droverton', 'Elmstead'];
/** Goods the errands are about. Some are the pairs' own things (a flute, a violin), as a real entry's distractors are. */
const GOODS: readonly string[] = ['kettle', 'saddle', 'loom', 'anvil', 'barrel', 'whetstone', 'candlestick', 'telescope', 'violin', 'flute', 'carriage', 'bell', 'lamp', 'map', 'ring', 'scarf', 'rope', 'stove', 'thimble', 'teapot', 'birdcage', 'wheelbarrow', 'umbrella', 'chessboard', 'inkwell', 'hammock', 'accordion', 'quilt', 'ladder', 'basket'];

const pick = <T,>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (r: Rng, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));

/** What a holdout's filler is written from. `errands`: twelve wordings, one for each of `ERRAND_KINDS`, in that order. */
export interface ErrandWorld {
    readonly people: readonly string[];
    readonly towns: readonly string[];
    readonly goods: readonly string[];
    readonly errands: ReadonlyArray<readonly [FactPredicate, (p: string, t: string, g: string) => string]>;
}

/** What one holdout's books are made of, so another one is the same book in other words (`third-cases.ts`). */
export interface HoldoutWorld extends ErrandWorld {
    readonly split: 'fresh' | 'third' | 'fourth';
    readonly names: readonly string[];
    readonly beats: readonly string[];
}

/** Every errand can be true beside every other ERRAND, not beside every planted fact (the header). */
const ERRANDS: ErrandWorld['errands'] = [
    ['EVENT', (p, t, g) => `bought a ${g} from the ${p} in ${t}`],
    ['EVENT', (p, t, g) => `helped the ${p} of ${t} repair a ${g}`],
    ['EVENT', (p, t, g) => `delivered a ${g} to ${t} for the ${p}`],
    ['EVENT', (p, t, g) => `asked the ${p} in ${t} the price of a ${g}`],
    ['BACKSTORY', (p, t, g) => `once pawned a ${g} with the ${p} of ${t}`],
    ['RELATIONSHIP', (p, t) => `is on friendly terms with the ${p} of ${t}`],
    ['RELATIONSHIP', (p, t, g) => `owes the ${p} of ${t} a favour for a ${g}`],
    ['KNOWLEDGE', (p, t, g) => `remembers what the ${p} of ${t} charges for a ${g}`],
    ['POSSESSION', (p, t, g) => `owns a ${g} made by the ${p} of ${t}`],
    ['WANT', (p, t, g) => `hopes the ${p} of ${t} will make a ${g} eventually`],
    ['TRAIT', (p, t) => `is polite to the ${p} of ${t}`],
    ['ABILITY', (p, t, g) => `can judge a ${g} from the workshop of the ${p} in ${t}`],
];

const FRESH_WORLD: HoldoutWorld = { split: 'fresh', names: FRESH_NAMES, beats: BEATS, people: PEOPLE, towns: TOWNS, goods: GOODS, errands: ERRANDS };

const HOUR = 3_600_000;
const COVERED = 1_000_000 * HOUR;
/** Newest-first's call: what POSITIVE is outside of and IN_WINDOW inside. */
const WINDOW = 100;
export const FRESH_ENTRY_SIZES: readonly number[] = [130, 400, 700, 1_500];
export const FRESH_NEW_COUNTS: readonly number[] = [1, 6, 25, 60];
const SEED = 0x20261224;

export function shuffled<T>(r: Rng, xs: readonly T[]): T[] {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** An even mix of sizes and new-fact counts over `n` cases, in a seeded order (so neither follows the pair's kind). */
function shapes(r: Rng, n: number): Array<readonly [number, number]> {
    const grid = FRESH_ENTRY_SIZES.flatMap((s) => FRESH_NEW_COUNTS.map((k) => [s, k] as const));
    return shuffled(r, Array.from({ length: n }, (_, i) => grid[i % grid.length]));
}

type NewFact = Pick<SelectionFact, 'predicate' | 'statement' | 'arrivedAt'> & Partial<Pick<SelectionFact, 'at' | 'storyTimeFrom'>>;

function placed(beats: readonly string[], beat: number | undefined): Partial<Pick<SelectionFact, 'at' | 'storyTimeFrom'>> {
    return beat === undefined ? {} : { storyTimeFrom: beats[beat], at: { element: beats[beat], position: beat + 1, order: 'plot beats' } };
}

/** `count` errands of one subject, no statement twice (the supplementary cases' filler too). */
export function errands(r: Rng, name: string, count: number, used: Set<string>, world: ErrandWorld = FRESH_WORLD): Array<Pick<SelectionFact, 'predicate' | 'statement'>> {
    const out: Array<Pick<SelectionFact, 'predicate' | 'statement'>> = [];
    while (out.length < count) {
        const [predicate, text] = pick(r, world.errands);
        const statement = `${name} ${text(pick(r, world.people), pick(r, world.towns), pick(r, world.goods))}`;
        if (used.has(statement)) continue;
        used.add(statement);
        out.push({ predicate, statement });
    }
    return out;
}

/** One book of a holdout: the target with `size` older facts and `fresh` new ones, and two to five more entries that changed. */
export function buildHoldout(world: HoldoutWorld, family: 'POSITIVE' | 'IN_WINDOW' | 'CLEAN', index: number, pair: { kind: PositiveKind; text: PairText } | null, size: number, fresh: number, seed: number): SelectionCase {
    const r = mulberry32(seed);
    const id = `${world.split}-${family.toLowerCase()}-${String(index).padStart(3, '0')}`;
    const facts: SelectionFact[] = [];
    const add = (subjectId: string, f: NewFact): string => {
        const fid = `${id}.f${String(facts.length).padStart(4, '0')}`;
        facts.push({ objectLiteral: null, draft: false, storyTimeFrom: null, storyTimeTo: null, subjectKind: 'CHARACTER', subjectId, statedAt: f.arrivedAt, ...f, id: fid });
        return fid;
    };
    const names = shuffled(r, world.names);
    const others = int(r, 2, 5);
    // The target's place in the pass (subjects are taken in id order) is drawn, not fixed.
    const at = int(r, 0, others);
    const target = `${id}.s${at}`;
    let expect: Array<{ a: string; b: string }> = [];
    for (let s = 0; s <= others; s++) {
        const subjectId = `${id}.s${s}`;
        const name = names[s];
        const used = new Set<string>();
        const history = subjectId === target ? size : int(r, 20, 160);
        const arriving = subjectId === target ? fresh : int(r, 1, 12);
        // History: one an hour. The pass's facts: one a minute, after the coverage.
        const old = errands(r, name, history, used, world);
        const now = errands(r, name, arriving, used, world);
        // Which history newest-first's call still shows, beside the pass's facts.
        const inside = Math.min(history, Math.max(0, WINDOW - arriving));
        const oldAt = pair && subjectId === target ? (family === 'IN_WINDOW' ? int(r, history - inside, history - 1) : int(r, 0, history - inside - 1)) : -1;
        const nowAt = subjectId === target && family !== 'CLEAN' ? int(r, 0, arriving - 1) : -1;
        let a = '';
        let b = '';
        old.forEach((f, i) => {
            const arrivedAt = (i + 1) * HOUR;
            const fid = add(subjectId, i === oldAt ? { predicate: pair!.text.old[0], statement: `${name} ${pair!.text.old[1]}`, arrivedAt, ...placed(world.beats, pair!.text.beats?.[0]) } : { ...f, arrivedAt });
            if (i === oldAt) a = fid;
        });
        now.forEach((f, i) => {
            const arrivedAt = COVERED + (i + 1) * 60_000;
            const fid = add(subjectId, i === nowAt ? { predicate: pair!.text.now[0], statement: `${name} ${pair!.text.now[1]}`, arrivedAt, ...placed(world.beats, pair!.text.beats?.[1]) } : { ...f, arrivedAt });
            if (i === nowAt) b = fid;
        });
        if (a && b) expect = [{ a, b }];
    }
    return { id, split: world.split, family, kind: family === 'POSITIVE' ? pair!.kind : null, boundary: null, target, facts, coveredThrough: COVERED, budget: null, expect, expectCause: null };
}

/** 60 POSITIVE (every pair once), 30 IN_WINDOW (five pairs of each kind, in another book), 30 CLEAN. */
export function freshCases(): SelectionCase[] {
    const r = mulberry32(SEED);
    const positive = shapes(r, 60);
    const inWindow = shapes(r, 30);
    const clean = shapes(r, 30);
    const out: SelectionCase[] = [];
    for (let i = 0; i < 60; i++) {
        const kind = KINDS[i % KINDS.length];
        out.push(buildHoldout(FRESH_WORLD, 'POSITIVE', i, { kind, text: FRESH_PAIRS[kind][Math.floor(i / KINDS.length)] }, ...positive[i], SEED + 1 + i));
    }
    for (let i = 0; i < 30; i++) {
        const kind = KINDS[i % KINDS.length];
        out.push(buildHoldout(FRESH_WORLD, 'IN_WINDOW', i, { kind, text: FRESH_PAIRS[kind][2 * Math.floor(i / KINDS.length)] }, ...inWindow[i], SEED + 1_001 + i));
    }
    for (let i = 0; i < 30; i++) out.push(buildHoldout(FRESH_WORLD, 'CLEAN', i, null, ...clean[i], SEED + 2_001 + i));
    return out;
}

/**
 * THIRTY MORE CLEAN CASES (2026-12-24), for the paid run over 60: this set holds 30. Same generator, its own seed, ids going
 * on from 030, so no case above moves. Every target has 6, 25 or 60 new facts and never one: with one the arms' calls may
 * hold the same facts, and such a case can show no difference between them.
 */
export function moreCleanCases(): SelectionCase[] {
    const grid = FRESH_ENTRY_SIZES.flatMap((s) => FRESH_NEW_COUNTS.filter((k) => k > 1).map((k) => [s, k] as const));
    const shape = shuffled(mulberry32(SEED + 3_000), Array.from({ length: 30 }, (_, i) => grid[i % grid.length]));
    return shape.map(([size, fresh], i) => buildHoldout(FRESH_WORLD, 'CLEAN', 30 + i, null, size, fresh, SEED + 3_001 + i));
}

/** What an errand names, read back from its statement: which errand (its place in the world's `errands`), who, where and what. */
export interface Errand {
    readonly kind: ErrandKind;
    readonly person: string;
    readonly town: string;
    /** Null: the errand names no goods. */
    readonly goods: string | null;
}

const ERRAND_KINDS = ['BOUGHT', 'REPAIRED', 'DELIVERED', 'ASKED_PRICE', 'PAWNED', 'FRIENDLY', 'OWES', 'KNOWS_PRICE', 'OWNS', 'HOPES_FOR', 'POLITE', 'JUDGES'] as const;
export type ErrandKind = (typeof ERRAND_KINDS)[number];

const oneOf = (xs: readonly string[], name: string): string => `(?<${name}>${xs.join('|')})`;

/** Reads an errand of a world back from its statement; null for anything else: a planted fact, or another world's filler. */
export function errandReader(world: ErrandWorld): (statement: string) => Errand | null {
    const patterns = world.errands.map(([, text], i) => ({ kind: ERRAND_KINDS[i], re: new RegExp(`^\\S+ ${text(oneOf(world.people, 'person'), oneOf(world.towns, 'town'), oneOf(world.goods, 'goods'))}$`) }));
    return (statement) => {
        for (const { kind, re } of patterns) {
            const g = statement.match(re)?.groups;
            if (g) return { kind, person: g.person, town: g.town, goods: g.goods ?? null };
        }
        return null;
    };
}

/** The errand a statement of THIS set is, or null: a planted fact, or another set's filler. */
export const errandOf = errandReader(FRESH_WORLD);

/** SHA-256 over the cases' canonical JSON, one case at a time (the whole set is tens of megabytes). */
export function freshCasesDigest(cases: readonly SelectionCase[] = freshCases()): string {
    const h = createHash('sha256');
    for (const c of cases) h.update(JSON.stringify(c)).update('\n');
    return h.digest('hex');
}
