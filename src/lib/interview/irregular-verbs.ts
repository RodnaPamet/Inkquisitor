/**
 * IRREGULAR VERB FORMS, FOLDED FOR GROUNDING ONLY (D103, D104, 2026-12-29). The grounding test (`groundSentence` in
 * `./text.ts`) asks that 70 % of a sentence's content tokens occur in its sources, and a token is a word cut by the
 * light suffix stripper `stem()`. That stripper reads plurals, -ed, -ing and -ly, so "takes" meets "take" and
 * "walked" "walks", but an irregular verb's past and participle never meet their verb: a faithful present-tense
 * paraphrase ("Kiri shakes her head") of a passage in the past ("Kiri shook her head") missed "shake" against "shook",
 * and so did takes / took / taken, drinks / drank / drunk, tells / told. This module is an ORIGINAL table of the common
 * English irregular verbs, and `foldIrregular` maps the STEMMED token of each past or participle form listed (what
 * `stem()` makes of it: "taken" stays "taken", "misled" becomes "misl") to the stemmed token of its verb ("take",
 * "mislead"), and every other token to itself. Both sides of a comparison are folded, the sentence's tokens and the
 * sources', so a past grounds a present, a present a past, and a participle either.
 *
 * THREE READERS, AND NEVER A STORED KEY. `groundSentence` folds the two token sets it compares, and `polarityKept`
 * (`@/lib/text/negation`) folds the token keys of every clause it compares, so the word grounding now finds on both
 * sides is also the word whose negation is checked: without that, "She tells him." grounded in "She never told him."
 * and passed, because polarity saw no word in common. Where a validator asks grounding and no polarity check (an
 * interview recommendation on stored values and answers, a bible fact's thread title), `polarityFlippedByFold` (the
 * same folded clauses, and `groundSentence` asked with the fold and without it, `groundedOnlyThroughFold`) refuses a
 * negation flipped on a word met through the fold, and, in a sentence the fold alone grounds, every flip `polarityKept`
 * reads and every word held only by source sentences negated the other way (D105; the polarity module's header names
 * what it still does not see). The pattern reading's anchor
 * (`anchored`, `@/lib/patterns/dissect/validate`) compares folded stems too, so a gloss whose word in common with its
 * quote is an irregular verb in another tense is anchored (D106). No other module calls `foldIrregular`
 * (`tests/guards/irregular-verb-fold-reach.test.ts`). `contentTokens`, `stem`, `words`, `normaliseText`,
 * `polarisedTokens` and `negated` are not changed: they also build keys that are stored and compared across releases (a
 * question's dedupe key, a fact's claim key under its one-live-claim index, a thread proposal's key, the draft mismatch
 * keys, the continuity rules' propositions and witness pairs), and the research egress index reads `words` and
 * `normaliseText`. The fold maps one token to one token, so it never changes how many tokens a sentence has: the
 * denominator of every coverage figure is what it was. The capitalised-name check reads unstemmed words and is not
 * folded either. Nothing here is author text; the table is ours, and it is pure and client-safe.
 *
 * THE RULE. A form is folded unless THE FORM ITSELF is commonly a different word in prose (a noun, adjective or name
 * unrelated to the verb's act). A verb whose base is also a noun (lead the metal, tear from the eye, bear the animal,
 * spring the season) is folded anyway: its present tense already meets the noun ("leads" is "lead"), so folding its
 * past adds no new kind of collision. The collisions the rule accepts, each a rarer sense that shares a folded token,
 * are thoughts and thought (a noun), given (given that, a given name), drunk (a drunk), broke (penniless), spat (a
 * quarrel), bent (an adjective), hung, felt (the fabric), stole (a garment), founded, founding and founds (to found,
 * which stem() makes "found", folded to find), saw (the tool; saws and sawed), fell (a hill, "one fell swoop"; felled
 * and felling), lit (literature), fed (the Fed), ranged and ranging (stem() makes them "rang", folded to ring), spelt
 * (the grain), sated, droves, spokes, smelted, dugs, Lent and the Met.
 *
 * SEARCH KEEPS A STRICTER TABLE, ON PURPOSE. Word search has its own reviewed table (`src/lib/search/irregular.ts`,
 * D21), whose rule is that a form is ALMOST ALWAYS its lemma in a novel's prose; this table folds unless the form is
 * COMMONLY another word, so it folds more. The two answer different questions. Grounding compares a paraphrase with the
 * words it restates, both speaking of the same act, and a missed tense refused true readings (a faithful present-tense
 * gloss of a past-tense passage); a wrong merge counts one word as found, and the rest of the sentence must still
 * reach the 70 %. Search ranks a whole book against a query, and a wrong merge there shows the author passages about
 * another word, silently. So saw (the tool), fell (a hill, to fell a tree) and lit (literature), which search leaves
 * out, are accepted collisions here. Neither module reaches the other (`tests/guards/search-stemmer-separate.test.ts`).
 *
 * WHAT ELSE IS FOLDED. A verb's -s form needs no entry, as `stem()` already reads "takes" as "take", except where
 * `stem()` leaves it apart from the verb itself ("freezes" is "freez", "goes" "goe", "undergoes" "undergoe", "undoes"
 * "undoe"): those are folded to the verb too (`thirdPersonOf`). A form spelt as its verb needs no entry: cut, put, set,
 * hit, let, hurt, shut, cast, cost, burst, spread, split, quit, thrust, rid, bet, the past of beat, and the
 * participles of come and run. The archaic forms the pinned catalogue works use are folded like any other: spake
 * (speak), wrought (work), begat, begot and begotten (beget), durst (dare). Present participles are not the table's:
 * for a verb ending in a silent e, "taking" is "tak", which the light stemmer's dropped e leaves apart from "take", for
 * every such verb, regular or not, and closing that is a change to the stemmer's reading, not to this table. Where
 * `stem()` makes a present participle into a folded form ("hiding" is "hid", "sliding" "slid", "freezing" "freez"), it
 * folds with its verb. ONE GAP IS CLOSED HERE ON PURPOSE, for the verbs whose OWN stem the stripper cuts short: bleed,
 * breed and speed (read as an -ed past: "ble", "bre", "spe"), and spring and string (read as an -ing form: "spr",
 * "str"), whose -ing form stops one cut later ("bleeding" is "bleed", "springing" "spring"); their rows list that -ing
 * form, so "bleeding" meets "bleeds", and speed's regular past "speeded", which stem() also makes "speed", meets it
 * too. The other gap of that kind is left, and named: a five-letter participle stem() does not cut at all ("going",
 * "lying", "dying" stay whole), which is the stemmer's reading of a short word, not this table's.
 *
 * WHAT IS LEFT OUT, each because the form itself is commonly another word, so folding it would let that word ground the
 * verb (`NOT_FOLDED` lists the forms, and a test holds every one to this header):
 *   - left (leave): the direction and the hand.
 *   - ground (grind): the earth; grounded and grounds share its token.
 *   - wound (wind): an injury.
 *   - bound (bind): bounds, "bound for", a leap; bounded and bounding share its token.
 *   - rose (rise): the flower, and the name Rose, which a source's normalisation lowercases.
 *   - drew (draw): the name Drew, which a source's normalisation lowercases.
 *   - lay (lie): it is both lay's own base (to lay the table, to lay eggs) and lie's past, so it is a verb of its own
 *     and is never folded to lie.
 *   - rent (rend): money paid for a room; rented and rents share its token.
 *   - rung (ring): a ladder's rung.
 *   - shot (shoot): a shot, of a gun, a drink, a camera; shots shares its token.
 *   - bore (bear): a dull person, and to drill.
 *   - born (bear): its sense is birth, and it is an adjective too ("a born leader").
 *   - dove (dive): the bird.
 *   - bit (bite): a bit, a small piece; biting shares its token.
 *   - clove (cleave): the spice.
 *   - cleft (cleave): a split, a cleft chin.
 *   - abode (abide): a dwelling.
 *   - slew (slay): "a slew of", many.
 *   - read, shed: spelt as their verb, so no entry, and shed is also a hut.
 *   - did, was, were, been, had, could, would, should: each is a stop word itself (`STOP_WORDS`), so grounding never
 *     reads it and folding it would change nothing.
 *   - done (do): its verb do is a stop word, so a done folded to do would meet nothing grounding counts; it is left as
 *     itself, a word of its own ("the deed is done").
 *   - might, may: the form is itself another word (might is strength, May the month), and folding might to may would
 *     let a source's "might" ground a sentence's "may".
 *
 * A change to this table moves `GROUNDING_RULES_VERSION` (`./grounding-version.ts`) and re-grades every evaluation
 * record that grounding judges: run `npm run records:regrade` and say in the pull request which verdicts moved (D104).
 */
import { stem } from '@/lib/interview/text';

/**
 * Each row: a verb, then each of its forms that is folded to it (a form spelt as its verb, or left out above, is not
 * written). Alphabetical by verb; a form appears once in the whole table.
 */
export const IRREGULAR_VERB_ROWS: readonly string[] = [
    'arise arose arisen',
    'awake awoke awoken',
    'bear borne',
    'beat beaten',
    'become became',
    'befall befell befallen',
    'beget begat begot begotten',
    'begin began begun',
    'behold beheld',
    'bend bent',
    'beseech besought',
    'bid bade bidden',
    'bite bitten',
    'bleed bled bleeding',
    'blow blew blown',
    'break broke broken',
    'breed bred breeding',
    'bring brought',
    'build built',
    'burn burnt',
    'buy bought',
    'catch caught',
    'choose chose chosen',
    'cling clung',
    'come came',
    'creep crept',
    'dare durst',
    'deal dealt',
    'dig dug',
    'draw drawn',
    'dream dreamt',
    'drink drank drunk',
    'drive drove driven',
    'dwell dwelt',
    'eat ate eaten',
    'fall fell fallen',
    'feed fed',
    'feel felt',
    'fight fought',
    'find found',
    'flee fled',
    'fling flung',
    'fly flew flown',
    'forbid forbade forbidden',
    'foresee foresaw foreseen',
    'foretell foretold',
    'forget forgot forgotten',
    'forgive forgave forgiven',
    'forsake forsook forsaken',
    'freeze froze frozen',
    'get got gotten',
    'give gave given',
    'go went gone',
    'grow grew grown',
    'hang hung',
    'hear heard',
    'hew hewn',
    'hide hid hidden',
    'hold held',
    'keep kept',
    'kneel knelt',
    'know knew known',
    'lay laid',
    'lead led',
    'lean leant',
    'leap leapt',
    'learn learnt',
    'lend lent',
    'lie lain',
    'light lit',
    'lose lost',
    'make made',
    'mean meant',
    'meet met',
    'mislead misled',
    'mistake mistook mistaken',
    'misunderstand misunderstood',
    'mow mown',
    'overcome overcame',
    'oversee oversaw overseen',
    'overtake overtook overtaken',
    'overthrow overthrew overthrown',
    'partake partook partaken',
    'pay paid',
    'prove proven',
    'ride rode ridden',
    'ring rang',
    'rise risen',
    'run ran',
    'say said',
    'see saw seen',
    'seek sought',
    'sell sold',
    'send sent',
    'sew sewn',
    'shake shook shaken',
    'shear shorn',
    'shine shone',
    'show shown',
    'shrink shrank shrunk',
    'sing sang sung',
    'sink sank sunk',
    'sit sat',
    'slay slain',
    'sleep slept',
    'slide slid',
    'sling slung',
    'slink slunk',
    'smell smelt',
    'smite smote smitten',
    'sow sown',
    'speak spake spoke spoken',
    'speed sped speeding',
    'spell spelt',
    'spend spent',
    'spill spilt',
    'spin spun',
    'spit spat',
    'spoil spoilt',
    'spring sprang sprung springing',
    'stand stood',
    'steal stole stolen',
    'stick stuck',
    'sting stung',
    'stink stank stunk',
    'stride strode stridden',
    'strike struck stricken',
    'string strung stringing',
    'strive strove striven',
    'swear swore sworn',
    'sweep swept',
    'swell swollen',
    'swim swam swum',
    'swing swung',
    'take took taken',
    'teach taught',
    'tear tore torn',
    'tell told',
    'think thought',
    'throw threw thrown',
    'tread trod trodden',
    'undergo underwent undergone',
    'understand understood',
    'undertake undertook undertaken',
    'undo undid undone',
    'uphold upheld',
    'wake woke woken',
    'wear wore worn',
    'weave wove woven',
    'weep wept',
    'win won',
    'withdraw withdrew withdrawn',
    'withhold withheld',
    'withstand withstood',
    'work wrought',
    'wring wrung',
    'write wrote written',
];

/** The forms the header leaves out, each with its reason there; a test holds that none of them is a folded form or folds. */
export const NOT_FOLDED: readonly string[] = [
    'left', 'ground', 'wound', 'bound', 'rose', 'drew', 'lay', 'rent', 'rung', 'shot', 'bore', 'born', 'dove', 'bit',
    'clove', 'cleft', 'abode', 'slew', 'did', 'done', 'was', 'were', 'been', 'had', 'could', 'would', 'should', 'might',
    'may',
];

/** A verb's third person singular, spelt as English spells it ("goes", "flies", "takes"). */
export function thirdPersonOf(verb: string): string {
    if (/(?:s|sh|ch|x|z|o)$/.test(verb)) return `${verb}es`;
    if (/[^aeiou]y$/.test(verb)) return `${verb.slice(0, -1)}ies`;
    return `${verb}s`;
}

/** Stemmed form → stemmed verb, built on first use (`./text` and this module import each other; nothing runs at load). */
let FOLD: ReadonlyMap<string, string> | undefined;

function foldTable(): ReadonlyMap<string, string> {
    if (FOLD) return FOLD;
    const table = new Map<string, string>();
    for (const row of IRREGULAR_VERB_ROWS) {
        const [verb, ...forms] = row.split(' ');
        const to = stem(verb);
        const third = stem(thirdPersonOf(verb));
        for (const from of [...forms.map(stem), third]) if (from !== to) table.set(from, to);
    }
    FOLD = table;
    return table;
}

/**
 * A STEMMED token (`stem()`'s output) of a form listed above, or of a verb's -s form that `stem()` leaves apart from the
 * verb, as its verb's stemmed token; every other token as itself. For `groundSentence`, the polarity check's folded
 * clauses (`polarityKept`, `polarityFlippedByFold`) and the pattern reading's `anchored` alone.
 */
export function foldIrregular(token: string): string {
    return foldTable().get(token) ?? token;
}
