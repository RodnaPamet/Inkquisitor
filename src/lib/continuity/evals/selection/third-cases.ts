/**
 * THE THIRD HOLDOUT (owner decision, 31 December 2026: one more test of the semantic arm, on a set nobody has used). Pure,
 * seeded, fictional. FROZEN BEFORE ANY ARM SAW IT: no arm was run on it, no similarity was made for it, and nobody looked at what any
 * arm would pick on it. From the first of those on, a change to it is another set.
 *
 * It asks of the semantic arm what the fresh holdout (`fresh-cases.ts`) asked, in other words: the same builder, sizes,
 * new-fact counts, families and numbers of cases, and nothing else of it.
 *
 *   TEXTS      sixty hand-written pairs, ten of each kind, each as an editor might find it in a manuscript's notes. No name
 *              and no statement of either older set, or of the supplementary cases, occurs here, and no content word of the
 *              first or the fresh set but the few a test lists (`tests/unit/continuity/selection-third.test.ts`).
 *   WORLD      trades, towns and goods of its own, and the twelve errands in other words. Any two errands can both be true.
 *   SHAPES     balanced, not left to one shuffle: of every kind's ten POSITIVE pairs five meet one or six new facts and five
 *              meet 25 or 60 (which five is drawn), and half of the IN_WINDOW and CLEAN cases each. On the fresh holdout the two
 *              arms' calls were the same call wherever 25 or 60 facts were new, so only the other half can tell them apart,
 *              and the paid sample needs five of each kind there.
 *
 * What it still is not: independent. The author had read how the selectors work and what they showed on the fresh holdout.
 * The errands were worded short, so that 84 calls fit the budget whatever the arms send.
 *
 * HOW IT CAME TO BE, in the order of the commits. Nothing was run between them, so nothing learned from an arm is in them.
 *
 *   1. The first draft of the set (its digest began 2c1b0785), its paid sample, the rule and the pre-check.
 *   2. The tooling: how the similarities are made, the free comparison and the paid run.
 *   3. THE WORDING, FIRST CHANGE (digest 359da6fa…): thirteen pairs. The live selector finds an older fact by a content word the two
 *      sentences share; in the first draft 29 of the 60 pairs shared one, against 42 on the fresh holdout, which tilted the set towards
 *      the semantic arm. Now every kind has the fresh holdout's own count (SECRET, LOCATION and POSSESSION ten, ABILITY five, TRAIT
 *      seven, PARAPHRASE none; held by a test). In each kind that was short, the first pairs of its list that shared no word were taken.
 *   4. THE WORDING, SECOND CHANGE (the digest the test holds), and corrections of the rule (`third-rule.ts`). An independent reader
 *      had found pairs that could both be true: a motorbike and a trumpet were also among the errands' goods, so an errand could
 *      explain a contradiction away, and others were loosely worded. Fourteen pairs were reworded, and the five goods a pair
 *      also names were taken out of the errands and five others put in. A test holds that no pair names a good or a person of the errands.
 *
 * Original content written for Inkquisitor; the people and the towns are invented.
 */
import { mulberry32, type PositiveKind, type SelectionCase } from './cases';
import { buildHoldout, errandReader, freshCasesDigest, FRESH_ENTRY_SIZES, shuffled, type HoldoutWorld, type PairText } from './fresh-cases';

/** The plot beats an ordered pair may name, in story order. */
export const THIRD_BEATS: readonly string[] = ['The Audition', 'The Blackout', 'The Avalanche', 'The Inquest', 'The Premiere', 'The Armistice'];

export const THIRD_PAIRS: Readonly<Record<PositiveKind, readonly PairText[]>> = {
    SECRET: [
        { old: ['KNOWLEDGE', 'never found out who denounced the strike leaders'], now: ['KNOWLEDGE', 'has known since March that the foreman denounced the strike leaders'] },
        { old: ['KNOWLEDGE', 'does not suspect that the lodger works for the police'], now: ['EVENT', 'fed the lodger false stories meant for the police'] },
        { old: ['BACKSTORY', 'has no notion of the adoption'], now: ['EVENT', 'applied to see the adoption papers'] },
        { old: ['KNOWLEDGE', 'has no inkling that the reactor is failing'], now: ['EVENT', 'evacuated the engineers because the reactor was failing'] },
        { old: ['KNOWLEDGE', 'is certain the portrait in the gallery is genuine'], now: ['EVENT', 'commissioned the fake portrait that hangs in the gallery'] },
        { old: ['KNOWLEDGE', 'has yet to see the autopsy report'], now: ['EVENT', 'quoted the autopsy report at length'] },
        { old: ['KNOWLEDGE', 'supposes that the expedition was cancelled'], now: ['EVENT', 'waved the expedition off from the jetty'] },
        { old: ['KNOWLEDGE', 'did not discover the affair until the divorce'], now: ['EVENT', 'confronted the lovers weeks before the divorce'] },
        { old: ['KNOWLEDGE', 'still wonders who the informer is'], now: ['EVENT', 'urged the informer to leave the country'] },
        { old: ['KNOWLEDGE', 'got the news of the merger from the papers'], now: ['EVENT', 'negotiated the merger with both banks'] },
    ],
    LOCATION: [
        { old: ['LOCATION', 'lives alone on a houseboat'], now: ['LOCATION', 'lives in a flat and lets the houseboat to tourists'] },
        { old: ['LOCATION', 'is snowed in at the polar base until September'], now: ['EVENT', 'passed August at home, far from the polar base'] },
        { old: ['BACKSTORY', 'has never been abroad'], now: ['BACKSTORY', 'studied abroad for a semester, in Peru'] },
        { old: ['LOCATION', 'is on nights at the hospital every Thursday'], now: ['EVENT', 'hosts the quiz at the pub every Thursday night'] },
        { old: ['LOCATION', 'is under house arrest until the trial'], now: ['EVENT', 'addressed a rally in the square a week before the trial'] },
        { old: ['BACKSTORY', 'was brought up in a refugee camp'], now: ['BACKSTORY', 'was brought up on a dairy farm'] },
        { old: ['LOCATION', 'works in a basement with no view of the sky'], now: ['LOCATION', 'works at a desk with a view of the runway'] },
        { old: ['LOCATION', 'was in orbit when the colony voted'], now: ['EVENT', 'cast a ballot in person in the colony hall'] },
        { old: ['LOCATION', 'emigrated to Canada in June and stayed there'], now: ['BACKSTORY', 'has yet to visit Canada'] },
        { old: ['LOCATION', 'shares a caravan with the acrobats'], now: ['LOCATION', 'refuses to live in a caravan and commutes by train'] },
    ],
    POSSESSION: [
        { old: ['EVENT', 'scrapped the vintage motorbike for parts'], now: ['EVENT', 'overtook the convoy on the vintage motorbike'], beats: [0, 3] },
        { old: ['EVENT', 'tore up the winning lottery ticket'], now: ['EVENT', 'cashed the winning lottery ticket'], beats: [1, 4] },
        { old: ['POSSESSION', 'donated the fur coat to a jumble sale'], now: ['APPEARANCE', 'is wrapped in the fur coat'], beats: [0, 5] },
        { old: ['EVENT', 'wrecked the glider in a cornfield'], now: ['EVENT', 'took off in the glider at noon'], beats: [2, 4] },
        { old: ['POSSESSION', 'forgot the dented trumpet on a bus and never recovered it'], now: ['EVENT', 'blew a fanfare on the dented trumpet'], beats: [1, 3] },
        { old: ['EVENT', 'found the parrot dead in its cage'], now: ['EVENT', 'fed the parrot grapes through the bars'], beats: [2, 5] },
        { old: ['POSSESSION', 'sent the pearl bracelet back to a jilted admirer'], now: ['APPEARANCE', 'is still wearing the pearl bracelet'], beats: [0, 2] },
        { old: ['EVENT', 'crushed the antique pocketwatch under a boot'], now: ['EVENT', 'timed the race with the antique pocketwatch'], beats: [3, 5] },
        { old: ['POSSESSION', 'signed the bungalow over to a nephew'], now: ['EVENT', 'mortgaged the bungalow to pay a debt'], beats: [1, 2] },
        { old: ['EVENT', 'finished the last tin of peaches'], now: ['EVENT', 'shared out the last tin of peaches'], beats: [2, 3] },
    ],
    ABILITY: [
        { old: ['ABILITY', 'cannot use a typewriter'], now: ['EVENT', 'hammered out the obituary on a typewriter overnight'] },
        { old: ['ABILITY', 'cannot cook'], now: ['EVENT', 'cooked a banquet for the ambassador'] },
        { old: ['ABILITY', 'faints at the first drop of blood'], now: ['EVENT', 'mopped up the blood without a tremor'] },
        { old: ['ABILITY', 'cannot manage stairs since the explosion'], now: ['EVENT', 'chased the intruder up the stairs to the roof'] },
        { old: ['ABILITY', 'understands no Portuguese'], now: ['EVENT', 'interpreted for the Portuguese delegation'] },
        { old: ['ABILITY', 'has never flown an aircraft'], now: ['EVENT', 'landed the seaplane in a crosswind'] },
        { old: ['ABILITY', 'is hopeless at chess'], now: ['EVENT', 'beat the grandmaster in forty moves'] },
        { old: ['ABILITY', 'cannot lift anything heavier than a cup since the accident'], now: ['EVENT', 'hauled the anchor up alone'] },
        { old: ['ABILITY', 'cannot place a face, however familiar'], now: ['EVENT', 'picked the thief out of an identity parade'] },
        { old: ['ABILITY', 'cannot use a computer'], now: ['EVENT', 'rewrote the software over a weekend'] },
    ],
    TRAIT: [
        { old: ['TRAIT', 'is always the first to apologise'], now: ['TRAIT', 'would rather resign than apologise'] },
        { old: ['TRAIT', 'takes great care over clothes'], now: ['TRAIT', 'throws on whatever clothes are nearest'] },
        { old: ['TRAIT', 'is suspicious of everybody'], now: ['TRAIT', 'is never suspicious of anybody with a smile'] },
        { old: ['TRAIT', 'is compulsively tidy'], now: ['TRAIT', 'lives in squalor and calls tidy people dull'] },
        { old: ['TRAIT', 'cannot sit still'], now: ['TRAIT', 'can sit motionless for hours'] },
        { old: ['TRAIT', 'dreads flying'], now: ['TRAIT', 'is calmest on an aeroplane'] },
        { old: ['TRAIT', 'never lets go of a grudge'], now: ['TRAIT', 'forgives everything by bedtime'] },
        { old: ['TRAIT', 'dislikes cats'], now: ['TRAIT', 'dotes on cats'] },
        { old: ['TRAIT', 'laughs at everything'], now: ['TRAIT', 'has not laughed in years'] },
        { old: ['TRAIT', 'gets through forty cigarettes a day'], now: ['TRAIT', 'has never tried tobacco'] },
    ],
    PARAPHRASE: [
        { old: ['BACKSTORY', 'has no surviving relatives'], now: ['EVENT', 'telephoned an aunt to say goodnight'] },
        { old: ['BACKSTORY', 'has not turned eighteen yet'], now: ['EVENT', 'celebrated thirty years of marriage'] },
        { old: ['TRAIT', 'is badly allergic to nuts'], now: ['EVENT', 'enjoyed a slice of almond cake'] },
        { old: ['BACKSTORY', 'has never been convicted of anything'], now: ['BACKSTORY', 'did six years for the robbery'] },
        { old: ['TRAIT', 'is penniless'], now: ['EVENT', 'paid for the yacht outright'] },
        { old: ['RELATIONSHIP', 'has not exchanged a syllable with the mayor since the election'], now: ['EVENT', 'gossiped for an hour with the leader the town voted in'] },
        { old: ['BACKSTORY', 'survived the shipwreck without a scratch'], now: ['APPEARANCE', 'bears a scar from the sinking of the liner'] },
        { old: ['TRAIT', 'cannot abide the cold'], now: ['EVENT', 'bathed in the icy lake for fun'] },
        { old: ['KNOWLEDGE', 'is still in ignorance of the pregnancy'], now: ['EVENT', 'chose a cradle for the baby'] },
        { old: ['OCCUPATION', 'has been unemployed since the factory shut'], now: ['OCCUPATION', 'is on the payroll of a shipyard'] },
    ],
};

const KINDS = Object.keys(THIRD_PAIRS) as PositiveKind[];

export const THIRD_NAMES: readonly string[] = ['Alasdair', 'Briony', 'Cosimo', 'Delphine', 'Ezekiel', 'Florian', 'Griselda', 'Rasmus', 'Sunniva', 'Thaddeus', 'Ursula', 'Valentin', 'Winifred', 'Xanthe', 'Yevgenia', 'Zuleika'];

/** No good and no person is one a pair names (the header, 4): another trumpet would make "forgot the trumpet" and "blew the trumpet" both true. */
export const THIRD_WORLD: HoldoutWorld = {
    split: 'third',
    names: THIRD_NAMES,
    beats: THIRD_BEATS,
    people: ['plumber', 'dentist', 'florist', 'surveyor', 'librarian', 'optician', 'vet', 'welder', 'chemist', 'tailor', 'courier', 'mechanic', 'roofer', 'draper', 'tiler', 'grocer', 'watchmaker', 'plasterer', 'nurse', 'milliner', 'bookbinder', 'potter', 'ironmonger', 'notary'],
    towns: ['Arbrook', 'Belstrand', 'Carrowby', 'Dellford', 'Eskhollow', 'Farrowgate', 'Glimsay', 'Hexleigh', 'Inverlaith', 'Jesmere', 'Kelder', 'Linholt', 'Mossburn', 'Norwold', 'Orrinsea', 'Pikeshaw', 'Quernsby', 'Rookhallow', 'Selvedge', 'Tarnfield', 'Ullerby', 'Varleigh', 'Whinholme', 'Yeldby'],
    goods: ['bicycle', 'radio', 'telephone', 'camera', 'toaster', 'suitcase', 'bassoon', 'freezer', 'sofa', 'bookcase', 'lathe', 'tripod', 'kayak', 'toolbox', 'mattress', 'projector', 'thermos', 'sledge', 'barometer', 'trolley', 'jigsaw', 'corkscrew', 'clarinet', 'metronome', 'parachute', 'stopwatch', 'globe', 'wallet', 'banjo', 'magnet'],
    // In the order of `ERRAND_KINDS`, so the clean rule's questionable pairs are the same two.
    errands: [
        ['EVENT', (p, t, g) => `took home a ${g} from the ${p} of ${t}`],
        ['EVENT', (p, t, g) => `dismantled a ${g} with the ${p} of ${t}`],
        ['EVENT', (p, t, g) => `posted a ${g} to the ${p} in ${t}`],
        ['EVENT', (p, t, g) => `sought a quote for a ${g} from the ${p} in ${t}`],
        ['BACKSTORY', (p, t, g) => `once lent a ${g} to the ${p} of ${t}`],
        ['RELATIONSHIP', (p, t) => `gets along with the ${p} of ${t}`],
        ['RELATIONSHIP', (p, t, g) => `is indebted to the ${p} of ${t} over a ${g}`],
        ['KNOWLEDGE', (p, t, g) => `memorised the cost of a ${g} from the ${p} of ${t}`],
        ['POSSESSION', (p, t, g) => `treasures a ${g} from the ${p} of ${t}`],
        ['WANT', (p, t, g) => `would like a ${g} from the ${p} of ${t} someday`],
        ['TRAIT', (p, t) => `is courteous toward the ${p} of ${t}`],
        ['ABILITY', (p, t, g) => `can appraise a ${g} from the ${p} in ${t}`],
    ],
};

/** The errand a statement of this set is, or null: a planted fact, or another set's filler. */
export const thirdErrandOf = errandReader(THIRD_WORLD);

/** New facts of a target: few (where the two arms can differ) and many. */
export const THIRD_FEW_NEW: readonly number[] = [1, 6];
export const THIRD_MANY_NEW: readonly number[] = [25, 60];
const SEED = 0x20261231;

/**
 * A size and a new-fact count for each of `n` cases (their kind is `i % KINDS.length`): of every kind's cases every other
 * one has few new facts, which of them drawn, and sizes and counts are an even mix within the few and within the many.
 */
export function shapes(seed: number, n: number): Array<readonly [number, number]> {
    const r = mulberry32(seed);
    const mix = (counts: readonly number[]) => {
        const grid = FRESH_ENTRY_SIZES.flatMap((s) => counts.map((k) => [s, k] as const));
        return shuffled(r, Array.from({ length: n }, (_, i) => grid[i % grid.length]));
    };
    const [few, many] = [mix(THIRD_FEW_NEW), mix(THIRD_MANY_NEW)];
    const out: Array<readonly [number, number]> = [];
    KINDS.forEach((_, k) => {
        const rounds = Math.ceil((n - k) / KINDS.length);
        // With an odd number of rounds the kinds take turns at having one more of the few.
        const flags = shuffled(r, Array.from({ length: rounds }, (_x, j) => (j + k) % 2 === 0));
        flags.forEach((isFew, j) => (out[j * KINDS.length + k] = (isFew ? few : many).pop()!));
    });
    return out;
}

/** 60 POSITIVE (every pair once), 30 IN_WINDOW (five pairs of each kind, in another book), 30 CLEAN. */
export function thirdCases(): SelectionCase[] {
    const [positive, inWindow, clean] = [shapes(SEED + 4_001, 60), shapes(SEED + 4_002, 30), shapes(SEED + 4_003, 30)];
    const text = (kind: PositiveKind, at: number) => ({ kind, text: THIRD_PAIRS[kind][at] });
    return [
        ...positive.map((s, i) => buildHoldout(THIRD_WORLD, 'POSITIVE', i, text(KINDS[i % KINDS.length], Math.floor(i / KINDS.length)), ...s, SEED + 1 + i)),
        ...inWindow.map((s, i) => buildHoldout(THIRD_WORLD, 'IN_WINDOW', i, text(KINDS[i % KINDS.length], 2 * Math.floor(i / KINDS.length)), ...s, SEED + 1_001 + i)),
        ...clean.map((s, i) => buildHoldout(THIRD_WORLD, 'CLEAN', i, null, ...s, SEED + 2_001 + i)),
    ];
}

/** SHA-256 over the cases, one at a time, as the fresh holdout's. */
export function thirdCasesDigest(cases: readonly SelectionCase[] = thirdCases()): string {
    return freshCasesDigest(cases);
}

/** The paid sample's shape: a run of 42 cases by two arms, 84 calls at most. */
export const THIRD_PAID_POSITIVES_PER_KIND = 5;
export const THIRD_PAID_IN_WINDOW_PER_KIND = 1;
export const THIRD_PAID_CLEAN = 6;

/**
 * THE PAID SAMPLE, fixed with the set: in id order, of the cases whose target has one or six new facts (where the arms can
 * differ, the header), the first five POSITIVE of each kind, the first IN_WINDOW of each kind and the first six CLEAN. What a
 * case is was known when it was written; nothing here asks what an arm does with it.
 */
export function thirdPaidSample(cases: readonly SelectionCase[] = thirdCases()): SelectionCase[] {
    const fewNew = (c: SelectionCase) => THIRD_FEW_NEW.includes(c.facts.filter((f) => f.subjectId === c.target && f.arrivedAt > c.coveredThrough).length);
    // A case's kind is its place in its family (`thirdCases`); an IN_WINDOW case carries none of its own.
    const of = (family: SelectionCase['family']) => cases.filter((c) => c.family === family).map((c, i) => ({ c, kind: KINDS[i % KINDS.length] })).filter((x) => fewNew(x.c));
    const firstOfEach = (family: SelectionCase['family'], n: number) => KINDS.flatMap((kind) => of(family).filter((x) => x.kind === kind).slice(0, n).map((x) => x.c));
    return [...firstOfEach('POSITIVE', THIRD_PAID_POSITIVES_PER_KIND), ...firstOfEach('IN_WINDOW', THIRD_PAID_IN_WINDOW_PER_KIND), ...of('CLEAN').slice(0, THIRD_PAID_CLEAN).map((x) => x.c)];
}
