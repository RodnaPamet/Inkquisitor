/**
 * THE FOURTH HOLDOUT (1 January 2027): for the next change to what the nightly check sends, whatever that is. Pure, seeded,
 * fictional. UNUSED AS OF 1 JANUARY 2027: no arm and no selector was run on it, no similarity was made for it, no model saw it, and
 * nobody looked at what anything would pick on it. The first of those uses it up.
 *
 * THE RULES OF ITS USE
 *
 *   1. It judges one change to the selector, already finished and committed. It is not for tuning, for finding a fault, for an example or
 *      for a price. Those have the development set and the three holdouts already used (`cases.ts`, `fresh-cases.ts`, `third-cases.ts`).
 *   2. The rule that will judge the change is written and committed before the run, with what each result would mean. None is written here:
 *      nobody has proposed a change, and a rule made for no change would fit none.
 *   3. Once, and every arm together: the change, the selector that is live that day, and newest-first at least. A look at one arm alone
 *      is a use. Similarities, when an arm needs them, are made and committed before any arm is run.
 *   4. The commit that uses it removes the test that refuses every import of this file (`selection-fourth.test.ts`), and writes the date,
 *      the arms and the result here and in docs/reasoning/ROADMAP.md, whatever the result is. After that it is a used set.
 *   5. The core and the recent part below are reported apart, never as one figure.
 *   6. A changed word is another set: its digests are pinned, and they were committed before anything could be run.
 *
 * WHAT IT HOLDS
 *
 *   CORE    120 cases, made by the third holdout's builder: the same sizes, new-fact counts, families and numbers of cases, so its
 *           figures can be read beside the earlier sets'. Sixty hand-written pairs, ten of each kind. Names, towns, trades, goods, errands
 *           and beats are its own. No pair, name or errand shares a content word with any older set, the supplementary cases included, but
 *           the plain words a test lists.
 *   RECENT  30 more cases, apart, with a digest of their own (`fourthRecentCases`): recent pairs of an entry with 25 or 60 new facts. There
 *           the live selector loses most: 7 of the 14 such pairs on the fresh holdout, and 6 of the 15 on the third. The core has 15 of
 *           them too. With about seven to win back, a change that won back five and lost one would not be told from chance. Here are 45 such
 *           pairs, every one in other words, and about twenty to win back.
 *
 * HOW MUCH IS BEYOND CHANCE (`paired.ts`, the whole 95% interval above zero; held by a test). Of 45 recent pairs: four gained when none is
 * lost, seven when one is, nine when two are. Of the core's 60 older pairs: the same four, seven and nine. So a change may not say "no older
 * pair was lost" from an interval alone: it says how many were.
 *
 * LESSONS TAKEN FROM THE THIRD SET, before the first digest and not after it:
 *
 *   BALANCE  each kind shares a content word between its two sentences as often as in the older two sets: SECRET, LOCATION and POSSESSION ten
 *            of ten, ABILITY five, TRAIT seven, PARAPHRASE none. The live selector joins two facts over such a word.
 *   TRUTH    both sentences of a pair cannot be true at one time of the story. What somebody does not know, they never learn, or not until
 *            too late; a thing given up is destroyed or gone for good, and used at a later beat. A skill, a habit or a trait with no date is
 *            taken to hold, as in the older sets: somebody could learn to ski between two chapters, and neither sentence says so.
 *   ERRANDS  no pair names a good or a person of the errands, and no errand puts anybody in a place at a time or in a mood that a pair denies.
 *
 * READ BY SOMEBODY ELSE, before anything was run: an independent agent read the sixty pairs without the author's notes. In seven, both sentences
 * could be true in the order they are stated: "has never" held only until it was said, a mind could have been changed, and a mother-in-law could
 * be somebody else's. The seven were reworded, and both digests with them (they had begun a6af12c3 and 21793262). Each kept its kind, its
 * predicates and whether its sentences share a word. Nothing else of the set moved.
 *
 * WHAT IT IS NOT: independent. Its author had read how the selectors work and what they showed on the older sets, and wrote the recent
 * part because of it. The pairs are blunt, and no real book was read.
 *
 * Original content written for Inkquisitor; the people and the towns are invented.
 */
import { mulberry32, type PositiveKind, type SelectionCase } from './cases';
import { buildHoldout, errandReader, freshCasesDigest, FRESH_ENTRY_SIZES, shuffled, type HoldoutWorld, type PairText } from './fresh-cases';
import { shapes, THIRD_MANY_NEW } from './third-cases';

/** The plot beats an ordered pair may name, in story order. */
export const FOURTH_BEATS: readonly string[] = ['The Wager', 'The Landslide', 'The Hijack', 'The Referendum', 'The Unveiling', 'The Homecoming'];

export const FOURTH_PAIRS: Readonly<Record<PositiveKind, readonly PairText[]>> = {
    SECRET: [
        { old: ['KNOWLEDGE', 'never realises that the chauffeur is a spy'], now: ['EVENT', 'bribed the chauffeur to spy for the junta'] },
        { old: ['KNOWLEDGE', 'never has a clue what the envelope contains'], now: ['EVENT', 'packed the envelope item by item'] },
        { old: ['KNOWLEDGE', 'is convinced the vaccine is harmless'], now: ['KNOWLEDGE', 'has been convinced from the outset that the vaccine is lethal'] },
        { old: ['KNOWLEDGE', 'is oblivious to the ransom demand until it is settled'], now: ['EVENT', 'haggled with the kidnappers over the ransom demand'] },
        { old: ['KNOWLEDGE', 'never succeeds in identifying the arsonist'], now: ['EVENT', 'identified the arsonist to the jury'] },
        { old: ['KNOWLEDGE', 'is fooled by the impostor to the very end'], now: ['EVENT', 'coached the impostor in the manners of a countess'] },
        { old: ['KNOWLEDGE', 'never realises that the seance was staged'], now: ['EVENT', 'rigged the table for the staged seance'] },
        { old: ['KNOWLEDGE', 'is not informed of the evacuation until it is over'], now: ['EVENT', 'planned the evacuation block by block'] },
        { old: ['BACKSTORY', 'was denied the liqueur recipe and never obtained it'], now: ['EVENT', 'dictated the liqueur recipe to a niece'] },
        { old: ['KNOWLEDGE', 'is never privy to the mutiny plot'], now: ['EVENT', 'devised the mutiny plot in the galley'] },
    ],
    LOCATION: [
        { old: ['BACKSTORY', 'did not step outside the monastery as a teenager'], now: ['BACKSTORY', 'toured with a circus as a teenager'] },
        { old: ['LOCATION', 'is stuck on the oil rig throughout November'], now: ['EVENT', 'ran a stall in Vienna throughout November'] },
        { old: ['BACKSTORY', 'has never entered the casino'], now: ['EVENT', 'has dealt cards at the casino for a decade'] },
        { old: ['LOCATION', 'has no permanent residence'], now: ['LOCATION', 'has had the same residence for a decade'] },
        { old: ['LOCATION', 'was on the operating table during the burglary'], now: ['EVENT', 'grappled with the culprit during the burglary'] },
        { old: ['LOCATION', 'has headed the consulate in Cairo since January'], now: ['LOCATION', 'has headed the consulate in Oslo since January'] },
        { old: ['LOCATION', 'was stranded at the airport and missed the graduation'], now: ['EVENT', 'clapped for every student at the graduation'] },
        { old: ['LOCATION', 'waited out the blizzard in a cinema'], now: ['LOCATION', 'waited out the blizzard on a glacier'] },
        { old: ['LOCATION', 'has not been near the racecourse for a decade'], now: ['LOCATION', 'has not missed a Saturday at the racecourse since adolescence'] },
        { old: ['LOCATION', 'was submerged in a submarine when the treaty was ratified'], now: ['EVENT', 'ratified the treaty in the palace ballroom'] },
    ],
    POSSESSION: [
        { old: ['EVENT', 'shredded the hypnotist\'s diary'], now: ['EVENT', 'thumbed through the hypnotist\'s diary'], beats: [0, 3] },
        { old: ['POSSESSION', 'melted the bronze trophy into ingots'], now: ['EVENT', 'hoisted the bronze trophy on stage'], beats: [1, 4] },
        { old: ['EVENT', 'drained the only bottle of cognac'], now: ['EVENT', 'poured a measure from the only bottle of cognac'], beats: [0, 5] },
        { old: ['EVENT', 'demolished the greenhouse and never rebuilt it'], now: ['EVENT', 'watered tomatoes in the greenhouse'], beats: [2, 4] },
        { old: ['EVENT', 'cremated the tortoise'], now: ['EVENT', 'coaxed the tortoise with a strawberry'], beats: [1, 3] },
        { old: ['EVENT', 'torched the hearse to a shell'], now: ['EVENT', 'parked the hearse outside the registry'], beats: [2, 5] },
        { old: ['POSSESSION', 'snipped the velvet gown into dusters'], now: ['APPEARANCE', 'is resplendent in the velvet gown'], beats: [0, 2] },
        { old: ['POSSESSION', 'pulverised the sapphire with a mallet'], now: ['APPEARANCE', 'has the sapphire embedded in a tooth'], beats: [3, 5] },
        { old: ['POSSESSION', 'relinquished the distillery to a rival and never regained it'], now: ['EVENT', 'expanded the distillery as its sole proprietor'], beats: [1, 2] },
        { old: ['EVENT', 'erased the tape of the interrogation'], now: ['EVENT', 'replayed the tape of the interrogation'], beats: [2, 3] },
    ],
    ABILITY: [
        { old: ['ABILITY', 'cannot ski'], now: ['EVENT', 'skied the steepest slope in the Alps'] },
        { old: ['ABILITY', 'is mute'], now: ['EVENT', 'yelled a greeting to the crew'] },
        { old: ['ABILITY', 'cannot tango'], now: ['EVENT', 'won the tango contest'] },
        { old: ['ABILITY', 'is too asthmatic to jog'], now: ['EVENT', 'ran a full marathon'] },
        { old: ['ABILITY', 'has no grasp of Mandarin'], now: ['EVENT', 'translated the lecture into Mandarin'] },
        { old: ['ABILITY', 'cannot sew'], now: ['EVENT', 'stitched both bridesmaid dresses'] },
        { old: ['ABILITY', 'cannot hit a target with any gun'], now: ['EVENT', 'split the bullseye with one bullet'] },
        { old: ['ABILITY', 'cannot distinguish an edible mushroom from a toxic one'], now: ['EVENT', 'weeded out the toxic mushrooms at a glance'] },
        { old: ['ABILITY', 'is illiterate'], now: ['EVENT', 'annotated the contract in the margins'] },
        { old: ['ABILITY', 'has had numb fingertips since the frostbite'], now: ['EVENT', 'detected the hairline crack with bare fingertips'] },
    ],
    TRAIT: [
        { old: ['TRAIT', 'has a horror of insects'], now: ['TRAIT', 'is enchanted by insects'] },
        { old: ['TRAIT', 'never swears'], now: ['TRAIT', 'swears in every sentence'] },
        { old: ['TRAIT', 'is a coward'], now: ['TRAIT', 'is brave to the point of folly'] },
        { old: ['TRAIT', 'snores deafeningly'], now: ['TRAIT', 'never snores'] },
        { old: ['TRAIT', 'never jokes'], now: ['TRAIT', 'cracks jokes at every rehearsal'] },
        { old: ['TRAIT', 'is a chatterbox'], now: ['TRAIT', 'is taciturn by nature'] },
        { old: ['TRAIT', 'welcomes criticism'], now: ['TRAIT', 'explodes at the mildest criticism'] },
        { old: ['TRAIT', 'loathes the countryside'], now: ['TRAIT', 'pines for the countryside'] },
        { old: ['TRAIT', 'is bone idle'], now: ['TRAIT', 'is industrious to a fault'] },
        { old: ['TRAIT', 'is modest about every achievement'], now: ['TRAIT', 'boasts about every achievement'] },
    ],
    PARAPHRASE: [
        { old: ['BACKSTORY', 'has never had a spouse'], now: ['EVENT', 'fell a decade behind with the alimony'] },
        { old: ['TRAIT', 'has flawless eyesight'], now: ['TRAIT', 'is helpless without thick spectacles'] },
        { old: ['BACKSTORY', 'has never been in the army'], now: ['BACKSTORY', 'commanded an infantry platoon'] },
        { old: ['TRAIT', 'is claustrophobic'], now: ['EVENT', 'napped contentedly in a sealed coffin'] },
        { old: ['APPEARANCE', 'is barely four feet tall'], now: ['APPEARANCE', 'dwarfs the rugby team'] },
        { old: ['RELATIONSHIP', 'is unswervingly loyal to the prime minister'], now: ['EVENT', 'conspired to oust the premier'] },
        { old: ['KNOWLEDGE', 'never hears about the bankruptcy'], now: ['EVENT', 'consoled the directors when the firm was declared insolvent'] },
        { old: ['TRAIT', 'cannot fall asleep without a nightlight'], now: ['TRAIT', 'dozes off only in pitch blackness'] },
        { old: ['BACKSTORY', 'has never undergone surgery'], now: ['BACKSTORY', 'convalesced after a kidney transplant'] },
        { old: ['BACKSTORY', 'holds no academic qualification'], now: ['BACKSTORY', 'was awarded a doctorate in botany'] },
    ],
};

const KINDS = Object.keys(FOURTH_PAIRS) as PositiveKind[];

export const FOURTH_NAMES: readonly string[] = ['Ambrose', 'Beatrix', 'Cyprian', 'Dagmar', 'Evander', 'Freya', 'Gwendolen', 'Hamish', 'Isaura', 'Jarvis', 'Katarzyna', 'Lysander', 'Mireille', 'Octavian', 'Philomena', 'Roderick'];

export const FOURTH_WORLD: HoldoutWorld = {
    split: 'fourth',
    names: FOURTH_NAMES,
    beats: FOURTH_BEATS,
    people: ['blacksmith', 'butcher', 'carpenter', 'confectioner', 'coppersmith', 'dyer', 'engraver', 'furrier', 'gunsmith', 'haberdasher', 'joiner', 'lacemaker', 'perfumer', 'photographer', 'poulterer', 'greengrocer', 'sculptor', 'seamstress', 'shoemaker', 'silversmith', 'toymaker', 'vintner', 'decorator', 'electrician'],
    towns: ['Aldermoss', 'Birchwater', 'Crannock', 'Dunsel', 'Ellerwick', 'Fernlow', 'Garstow', 'Hollowick', 'Ivelstone', 'Jarrowmere', 'Keswold', 'Lambrigg', 'Mellerby', 'Netherlow', 'Oxmere', 'Plumstow', 'Quarrendale', 'Ravensby', 'Skelbrook', 'Thornholt', 'Ulverholt', 'Vennick', 'Wraxby', 'Yoxhollow'],
    goods: ['harpsichord', 'wardrobe', 'lawnmower', 'blender', 'backpack', 'cello', 'fridge', 'cabinet', 'drill', 'canoe', 'satchel', 'pillow', 'microscope', 'flask', 'toboggan', 'pram', 'colander', 'snorkel', 'sundial', 'spade', 'purse', 'ukulele', 'mousetrap', 'trowel', 'spatula', 'doorknob', 'whisk', 'tankard', 'mandolin', 'hairdryer'],
    // In the order of `ERRAND_KINDS` (`fresh-cases.ts`), so the clean rule's questionable pairs are the same two.
    errands: [
        ['EVENT', (p, t, g) => `purchased a ${g} from the ${p} of ${t}`],
        ['EVENT', (p, t, g) => `reassembled a ${g} with the ${p} of ${t}`],
        ['EVENT', (p, t, g) => `forwarded a ${g} to the ${p} in ${t}`],
        ['EVENT', (p, t, g) => `requested an estimate for a ${g} from the ${p} in ${t}`],
        ['BACKSTORY', (p, t, g) => `once loaned a ${g} to the ${p} of ${t}`],
        ['RELATIONSHIP', (p, t) => `admires the ${p} of ${t}`],
        ['RELATIONSHIP', (p, t, g) => `is beholden to the ${p} of ${t} for a ${g}`],
        ['KNOWLEDGE', (p, t, g) => `has learnt the rate for a ${g} from the ${p} of ${t}`],
        ['POSSESSION', (p, t, g) => `possesses a ${g} from the ${p} of ${t}`],
        ['WANT', (p, t, g) => `covets a ${g} from the ${p} of ${t}`],
        ['TRAIT', (p, t) => `is cordial with the ${p} of ${t}`],
        ['ABILITY', (p, t, g) => `can assess a ${g} from the ${p} in ${t}`],
    ],
};

/** The errand a statement of this set is, or null: a planted fact, or another set's filler. */
export const fourthErrandOf = errandReader(FOURTH_WORLD);

const SEED = 0x20270101;
const textOf = (kind: PositiveKind, at: number) => ({ kind, text: FOURTH_PAIRS[kind][at] });

/** THE CORE: 60 POSITIVE (every pair once), 30 IN_WINDOW (the pairs at the even places of each kind, in other books), 30 CLEAN. */
export function fourthCases(): SelectionCase[] {
    const [positive, inWindow, clean] = [shapes(SEED + 4_001, 60), shapes(SEED + 4_002, 30), shapes(SEED + 4_003, 30)];
    return [
        ...positive.map((s, i) => buildHoldout(FOURTH_WORLD, 'POSITIVE', i, textOf(KINDS[i % KINDS.length], Math.floor(i / KINDS.length)), ...s, SEED + 1 + i)),
        ...inWindow.map((s, i) => buildHoldout(FOURTH_WORLD, 'IN_WINDOW', i, textOf(KINDS[i % KINDS.length], 2 * Math.floor(i / KINDS.length)), ...s, SEED + 1_001 + i)),
        ...clean.map((s, i) => buildHoldout(FOURTH_WORLD, 'CLEAN', i, null, ...s, SEED + 2_001 + i)),
    ];
}

/** THE RECENT PART: 30 IN_WINDOW cases with 25 or 60 new facts, from the pairs at the odd places, which the core's recent cases do not use. Ids go on from the core's 029. */
export function fourthRecentCases(): SelectionCase[] {
    const grid = FRESH_ENTRY_SIZES.flatMap((s) => THIRD_MANY_NEW.map((k) => [s, k] as const));
    const shape = shuffled(mulberry32(SEED + 5_000), Array.from({ length: 30 }, (_, i) => grid[i % grid.length]));
    return shape.map((s, i) => buildHoldout(FOURTH_WORLD, 'IN_WINDOW', 30 + i, textOf(KINDS[i % KINDS.length], 2 * Math.floor(i / KINDS.length) + 1), ...s, SEED + 5_001 + i));
}

/** SHA-256 over the cases, one at a time, as the older holdouts'. */
export function fourthCasesDigest(cases: readonly SelectionCase[] = fourthCases()): string {
    return freshCasesDigest(cases);
}
