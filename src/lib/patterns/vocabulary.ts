/**
 * THE PATTERN VOCABULARY (Phase 8.0; D52, D61, D64, D67): the closed set of words a story pattern is written in.
 *
 *   ROLE_KINDS        the bible's kinds a role may be bound to (`src/lib/bible/kinds.ts`)
 *   MOVES             about forty narrative moves: a typed event with 1 to 4 named role slots
 *   TIES              the standing bonds between two entities
 *   CONSTRAINT_KINDS  what a pattern's body may say beside its moves and ties; every constraint that reads an order
 *                     (BEFORE, AFTER, NOT_BETWEEN) names it, TELLING or STORY (D64)
 *   PATTERN_DOMAINS   NARRATIVE now; EXPOSITORY joins in 8.7 (D60), through `MOVES_BY_DOMAIN`
 *
 * FROZEN ONCE 8.1's REAL-MODEL RECORDS ARE MADE (D67). The vocabulary sits in the static template of the dissection
 * and abstraction prompts, so adding, removing or rewording a code, a label, a definition or a slot moves those
 * prompts' content hashes and re-runs every pattern record. After 8.1 a change here is a reviewed decision with its
 * Evals run, never a tidy-up.
 *
 * WORDING (hazards 3 and 5, D61). Every label and definition is written by us, in plain words. None is taken from
 * Propp's translated function names, the motif or tale-type indexes, any site's trope names, or any named method's
 * stage or beat labels; no scholarly term of art stands in a label or a definition. Where a label coincides with a
 * single common word a framework also uses (depart, cross a threshold, call the dead up from the threshold, go down
 * among the dead, guide, hand the guide's charge on, test, tempt, hold back by a song, return, recognise, punish, break
 * a ban, tell one's own story inside the story, wake in a strange place, be overcome by a tale, and helper: send a
 * helper uses it, and so does the English translation of Propp, as one of the parts a tale's people play, beside the
 * dispatcher its `sender` slot comes near; the motif index's section on helpers is headed by it too), it was written
 * from the passages its provenance names, and counsel reads the side-by-side table in
 * `docs/launch-reviews/trademark-review.md`. That table holds every label holding one of the framework words its rows
 * name, in any of the word's forms (`tests/unit/launch/repo-gates.test.ts` lists them); a word no row names is not
 * found by that rule. Three labels also come near the wording of motifs in Thompson's
 * Motif-Index of Folk-Literature, as the index is commonly cited (not checked against the index itself): punish to fit
 * the fault (a punishment fitted to the crime), go down among the dead (a descent to the world of the dead) and
 * recognise by a sign (recognition by bodily marks or by tokens). Two more come near a function label in the English
 * translation of Propp: fail to recognise (an unrecognised arrival) and break a ban (the violation of an interdiction;
 * the motif index's chapter on tabus is near it too). Each was written from its passages and is an ordinary English
 * phrase, not a motif's title or a function's; counsel's table is to list every one of them beside the framework labels
 * (hazard 5). A move is stated positively where the works allow ("call the dead up from the threshold", never "not go
 * down", hazard 12). The definitions are our own sentences, never quotations.
 *
 * PROVENANCE: the passages each move (and tie) was written from, in the two works of the built-in catalogue, cited as
 * D53 cites them and checked against the texts named in `docs/patterns/research/two-works.md`, section 2:
 *   - the Divine Comedy by cantica, canto and line (Longfellow's translation keeps the Italian's lines);
 *   - the Odyssey by book and Butler's inclusive paragraph range in the 1922 edition, the paragraphs counted within
 *     the book with the book's argument line as ¶0. An Odyssey passage is that and nothing more: it carries no line
 *     number of any edition (D53), and each range was checked against Butler's own paragraphs.
 *   No text of either work is kept in this file.
 *
 * Client-safe: plain data, types and two small pure helpers; it imports types only.
 */
import type { BibleKind } from '@/lib/bible/kinds';

// ─── Role kinds ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The bible's kinds a pattern's role may be bound to. A role is never bound to a kind outside this list. */
export const ROLE_KINDS = ['CHARACTER', 'FACTION', 'SETTING', 'OBJECT', 'WORLD_RULE', 'TIMELINE_EVENT'] as const satisfies readonly BibleKind[];
export type RoleKind = (typeof ROLE_KINDS)[number];

export function isRoleKind(value: unknown): value is RoleKind {
    return typeof value === 'string' && (ROLE_KINDS as readonly string[]).includes(value);
}

// ─── Domains ────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The domains a vocabulary is written for. NARRATIVE only in Phase 8.0. EXPOSITORY joins in 8.7 (D60) with codes of
 * its own: adding it here makes `MOVES_BY_DOMAIN` demand its list, so each prompt's static template holds only its own
 * domain's codes and a domain's codes move only its own prompts' hashes.
 */
export const PATTERN_DOMAINS = ['NARRATIVE'] as const;
export type PatternDomain = (typeof PATTERN_DOMAINS)[number];

// ─── Provenance ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type Cantica = 'INFERNO' | 'PURGATORIO' | 'PARADISO';

/**
 * The lines of each canto, in order, cantica by cantica (Longfellow keeps the Italian's): Inferno 4,720, Purgatorio
 * 4,755, Paradiso 4,758, 14,233 in all, counted from the text named in `docs/patterns/research/two-works.md`, section 2.
 * A Commedia passage past its canto's last line is no place in the work.
 */
export const CANTO_LINES: Readonly<Record<Cantica, readonly number[]>> = {
    INFERNO: [136, 142, 136, 151, 142, 115, 130, 130, 133, 136, 115, 139, 151, 142, 124, 136, 136, 136, 133, 130, 139, 151, 148, 151, 151, 142, 136, 142, 139, 148, 145, 139, 157, 139],
    PURGATORIO: [136, 133, 145, 139, 136, 151, 136, 139, 145, 139, 142, 136, 154, 151, 145, 145, 139, 145, 145, 151, 136, 154, 133, 154, 139, 148, 142, 148, 154, 145, 145, 160, 145],
    PARADISO: [142, 148, 130, 142, 139, 142, 148, 148, 142, 148, 139, 145, 142, 139, 148, 154, 142, 136, 148, 148, 142, 154, 139, 154, 139, 142, 148, 139, 145, 148, 142, 151, 145],
};

/**
 * Butler's paragraphs in each book of the Odyssey (1922 edition), in order, the argument line ¶0 not counted: 1,027 in
 * all, counted from the text named in `docs/patterns/research/two-works.md`, section 2. An Odyssey passage past its
 * book's last paragraph is no place in the work.
 */
export const BUTLER_PARAGRAPHS: readonly number[] = [32, 35, 38, 81, 37, 26, 29, 50, 44, 49, 54, 39, 38, 35, 48, 45, 63, 41, 39, 36, 42, 52, 29, 45];

/** The cantos of each cantica, in order: the Divine Comedy's units (a passage outside them is no place in the work). */
export const CANTOS_OF: Readonly<Record<Cantica, number>> = { INFERNO: CANTO_LINES.INFERNO.length, PURGATORIO: CANTO_LINES.PURGATORIO.length, PARADISO: CANTO_LINES.PARADISO.length };

/** The Odyssey's books: its units. */
export const ODYSSEY_BOOKS = BUTLER_PARAGRAPHS.length;

/** A passage of the Divine Comedy: cantica, canto and an inclusive line range. */
export interface CommediaPassage {
    readonly work: 'COMMEDIA';
    readonly cantica: Cantica;
    readonly canto: number;
    readonly lines: readonly [number, number];
}

/**
 * A passage of the Odyssey: the book and Butler's inclusive paragraph range within it (¶0 the argument), as D53 cites
 * it. It has no line range: the poem is never cited by line here.
 */
export interface OdysseyPassage {
    readonly work: 'ODYSSEY';
    readonly book: number;
    readonly paragraphs: readonly [number, number];
}

export type Passage = CommediaPassage | OdysseyPassage;

/** At least one passage: a code with no provenance is refused. */
export type Provenance = readonly [Passage, ...Passage[]];

const inf = (canto: number, from: number, to: number): CommediaPassage => ({ work: 'COMMEDIA', cantica: 'INFERNO', canto, lines: [from, to] });
const purg = (canto: number, from: number, to: number): CommediaPassage => ({ work: 'COMMEDIA', cantica: 'PURGATORIO', canto, lines: [from, to] });
const par = (canto: number, from: number, to: number): CommediaPassage => ({ work: 'COMMEDIA', cantica: 'PARADISO', canto, lines: [from, to] });
const od = (book: number, firstParagraph: number, lastParagraph: number = firstParagraph): OdysseyPassage => ({
    work: 'ODYSSEY',
    book,
    paragraphs: [firstParagraph, lastParagraph],
});

const ROMAN: ReadonlyArray<readonly [number, string]> = [
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
];
function roman(n: number): string {
    let out = '';
    let rest = n;
    for (const [value, numeral] of ROMAN)
        while (rest >= value) {
            out += numeral;
            rest -= value;
        }
    return out;
}

const CANTICA_ABBREVIATION: Readonly<Record<Cantica, string>> = { INFERNO: 'Inf.', PURGATORIO: 'Purg.', PARADISO: 'Par.' };

/**
 * A passage as a reader cites it: the Divine Comedy by canto and line ("Inf. 3.1–21"), the Odyssey by book and Butler's
 * paragraph ("Butler XI ¶2"), never by line (D53).
 */
export function passageLocator(p: Passage): string {
    const range = (r: readonly [number, number]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);
    if (p.work === 'COMMEDIA') return `${CANTICA_ABBREVIATION[p.cantica]} ${p.canto}.${range(p.lines)}`;
    return `Butler ${roman(p.book)} ¶${range(p.paragraphs)}`;
}

// ─── Moves ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** One named role slot of a move: lower snake key, the role kinds it accepts (never none), and whether it must be bound. */
export interface MoveSlot {
    readonly key: string;
    readonly accepts: readonly [RoleKind, ...RoleKind[]];
    readonly required: boolean;
}

/** One to four slots: a move with none, or with more than four, does not compile. */
export type MoveSlots = readonly [MoveSlot] | readonly [MoveSlot, MoveSlot] | readonly [MoveSlot, MoveSlot, MoveSlot] | readonly [MoveSlot, MoveSlot, MoveSlot, MoveSlot];

export interface MoveDef<Code extends string = string> {
    readonly code: Code;
    readonly domain: PatternDomain;
    /** A short label in plain words, lower case. */
    readonly label: string;
    /** One sentence of our own. */
    readonly definition: string;
    readonly slots: MoveSlots;
    readonly provenance: Provenance;
}

const C = 'CHARACTER';
const F = 'FACTION';
const S = 'SETTING';
const O = 'OBJECT';
const W = 'WORLD_RULE';
const T = 'TIMELINE_EVENT';

const MOVE_DEFS = [
    {
        code: 'DEPART',
        domain: 'NARRATIVE',
        label: 'depart',
        definition: 'A figure leaves the place where they are settled and sets out on a journey.',
        slots: [
            { key: 'traveller', accepts: [C, F], required: true },
            { key: 'from', accepts: [S], required: false },
        ],
        provenance: [inf(2, 139, 142), inf(26, 90, 102), od(5, 21)],
    },
    {
        code: 'CROSS_A_THRESHOLD',
        domain: 'NARRATIVE',
        label: 'cross a threshold',
        definition: 'A traveller passes a marked boundary into a domain that keeps rules of its own.',
        slots: [
            { key: 'traveller', accepts: [C, F], required: true },
            { key: 'threshold', accepts: [S, O], required: true },
            { key: 'keeper', accepts: [C], required: false },
        ],
        provenance: [inf(3, 1, 21), purg(9, 127, 132)],
    },
    {
        code: 'GO_DOWN_AMONG_THE_DEAD',
        domain: 'NARRATIVE',
        label: 'go down among the dead',
        definition: 'A living traveller goes in person into the realm where the dead are kept.',
        slots: [
            { key: 'traveller', accepts: [C], required: true },
            { key: 'realm', accepts: [S], required: true },
            { key: 'guide', accepts: [C], required: false },
        ],
        provenance: [inf(4, 13, 24)],
    },
    {
        code: 'CALL_UP_THE_DEAD',
        domain: 'NARRATIVE',
        label: 'call the dead up from the threshold',
        definition: 'A living figure stays at the edge of the realm of the dead and draws the dead up to speak there.',
        slots: [
            { key: 'caller', accepts: [C], required: true },
            { key: 'dead', accepts: [C, F], required: true },
            { key: 'place', accepts: [S], required: false },
        ],
        provenance: [od(11, 2)],
    },
    {
        code: 'ESCORT_THE_DEAD',
        domain: 'NARRATIVE',
        label: 'escort the dead down',
        definition: 'A guide leads the souls of the dead to the place where they now belong.',
        slots: [
            { key: 'escort', accepts: [C], required: true },
            { key: 'dead', accepts: [C, F], required: true },
            { key: 'realm', accepts: [S], required: false },
        ],
        provenance: [od(24, 1), inf(3, 82, 111)],
    },
    {
        code: 'RETURN',
        domain: 'NARRATIVE',
        label: 'return',
        definition: 'A traveller comes back to the home or the world they set out from.',
        slots: [
            { key: 'traveller', accepts: [C, F], required: true },
            { key: 'home', accepts: [S], required: true },
        ],
        provenance: [od(13, 29), inf(34, 133, 139)],
    },
    {
        code: 'INSTRUCT',
        domain: 'NARRATIVE',
        label: 'instruct',
        definition: 'One figure tells another the steps they must take to do a thing that lies ahead.',
        slots: [
            { key: 'instructor', accepts: [C], required: true },
            { key: 'instructed', accepts: [C, F], required: true },
            { key: 'matter', accepts: [S, O, W], required: false },
        ],
        provenance: [od(10, 43, 45), purg(1, 94, 99)],
    },
    {
        code: 'GUIDE',
        domain: 'NARRATIVE',
        label: 'guide',
        definition: 'One figure leads another through a place the other could not pass alone.',
        slots: [
            { key: 'guide', accepts: [C], required: true },
            { key: 'ward', accepts: [C], required: true },
            { key: 'place', accepts: [S], required: false },
        ],
        provenance: [inf(1, 112, 117), od(7, 2, 5)],
    },
    {
        code: 'HAND_ON_THE_CHARGE',
        domain: 'NARRATIVE',
        label: "hand the guide's charge on",
        definition: 'A guide whose part is ending passes their ward to another who will lead from there.',
        slots: [
            { key: 'guide', accepts: [C], required: true },
            { key: 'ward', accepts: [C], required: true },
            { key: 'successor', accepts: [C], required: true },
        ],
        provenance: [par(31, 58, 69)],
    },
    {
        code: 'WELCOME_A_STRANGER',
        domain: 'NARRATIVE',
        label: 'welcome a stranger',
        definition: 'A host takes in an unknown arrival and gives them food and rest before asking who they are.',
        slots: [
            { key: 'host', accepts: [C, F], required: true },
            { key: 'stranger', accepts: [C], required: true },
            { key: 'place', accepts: [S], required: false },
        ],
        provenance: [od(1, 9, 11), od(14, 2)],
    },
    {
        code: 'ABUSE_A_WELCOME',
        domain: 'NARRATIVE',
        label: 'abuse a welcome',
        definition: 'A host or a guest breaks the bond between them by harming the other.',
        slots: [
            { key: 'offender', accepts: [C, F], required: true },
            { key: 'wronged', accepts: [C, F], required: true },
            { key: 'place', accepts: [S], required: false },
        ],
        provenance: [od(9, 17, 19), od(17, 46)],
    },
    {
        code: 'PLEAD_AT_THE_KNEES',
        domain: 'NARRATIVE',
        label: 'plead at the knees',
        definition: 'A figure begs one who holds power for help or mercy while clasping or bowing at their knees or feet.',
        slots: [
            { key: 'suppliant', accepts: [C, F], required: true },
            { key: 'asked', accepts: [C], required: true },
        ],
        provenance: [od(7, 12, 13), od(22, 31, 33), purg(9, 109, 111)],
    },
    {
        code: 'TEST',
        domain: 'NARRATIVE',
        label: 'test',
        definition: 'One figure sets another a trial whose result shows who the other is or what they know.',
        slots: [
            { key: 'tester', accepts: [C, F], required: true },
            { key: 'tested', accepts: [C], required: true },
            { key: 'token', accepts: [O, W], required: false },
        ],
        provenance: [od(23, 17, 18), par(24, 52, 66)],
    },
    {
        code: 'TEMPT',
        domain: 'NARRATIVE',
        label: 'tempt',
        definition: 'One figure offers another something that would draw them away from their course.',
        slots: [
            { key: 'tempter', accepts: [C, F], required: true },
            { key: 'tempted', accepts: [C, F], required: true },
            { key: 'lure', accepts: [O, S, W], required: false },
        ],
        provenance: [od(5, 17), od(12, 15)],
    },
    {
        code: 'HOLD_BACK_BY_SONG',
        domain: 'NARRATIVE',
        label: 'hold back by a song',
        definition: 'A song makes a traveller linger where they are and lose sight of the way ahead.',
        slots: [
            { key: 'singer', accepts: [C, F], required: true },
            { key: 'traveller', accepts: [C, F], required: true },
        ],
        provenance: [purg(2, 112, 123), purg(19, 16, 24)],
    },
    {
        code: 'RESIST',
        domain: 'NARRATIVE',
        label: 'resist',
        definition: 'A figure withstands a lure, a spell or a pressure and keeps to their course.',
        slots: [
            { key: 'resister', accepts: [C, F], required: true },
            { key: 'source', accepts: [C, F, O], required: false },
        ],
        provenance: [od(5, 18), od(10, 25, 26)],
    },
    {
        code: 'YIELD',
        domain: 'NARRATIVE',
        label: 'yield',
        definition: 'A figure gives way to a lure or a pressure and turns from their course.',
        slots: [
            { key: 'yielder', accepts: [C, F], required: true },
            { key: 'source', accepts: [C, F, O], required: false },
        ],
        provenance: [od(9, 5), inf(5, 127, 138)],
    },
    {
        code: 'CONCEAL',
        domain: 'NARRATIVE',
        label: 'conceal',
        definition: 'A figure hides a person or a thing so that others will not find it.',
        slots: [
            { key: 'concealer', accepts: [C, F], required: true },
            { key: 'hidden', accepts: [C, O], required: true },
            { key: 'kept_from', accepts: [C, F], required: false },
        ],
        provenance: [od(13, 30, 31), od(19, 1, 5)],
    },
    {
        code: 'DISGUISE',
        domain: 'NARRATIVE',
        label: 'disguise',
        definition: 'A figure has their look changed so that the people who know them will not know them.',
        slots: [
            { key: 'disguiser', accepts: [C], required: true },
            { key: 'disguised', accepts: [C], required: true },
        ],
        provenance: [od(13, 37)],
    },
    {
        code: 'RECOGNISE_BY_A_SIGN',
        domain: 'NARRATIVE',
        label: 'recognise by a sign',
        definition: 'A figure knows another again through a mark, a token, a voice or a secret the two share.',
        slots: [
            { key: 'recogniser', accepts: [C], required: true },
            { key: 'recognised', accepts: [C], required: true },
            { key: 'sign', accepts: [O], required: false },
        ],
        provenance: [od(19, 29), purg(23, 40, 48), purg(30, 46, 48)],
    },
    {
        code: 'FAIL_TO_RECOGNISE',
        domain: 'NARRATIVE',
        label: 'fail to recognise',
        definition: 'A figure meets someone or something they have known and takes it for a stranger.',
        slots: [
            { key: 'viewer', accepts: [C], required: true },
            { key: 'unknown', accepts: [C, S], required: true },
        ],
        provenance: [od(23, 9), od(13, 19), inf(6, 40, 45)],
    },
    {
        code: 'FORETELL',
        domain: 'NARRATIVE',
        label: 'foretell',
        definition: 'A figure tells another what is going to happen to them.',
        slots: [
            { key: 'seer', accepts: [C], required: true },
            { key: 'hearer', accepts: [C, F], required: true },
            { key: 'foretold', accepts: [T], required: false },
        ],
        provenance: [od(11, 8, 9), par(17, 46, 60), inf(10, 79, 81)],
    },
    {
        code: 'JUDGE_AND_PLACE_THE_DEAD',
        domain: 'NARRATIVE',
        label: 'judge and place the dead',
        definition: 'A judge hears each of the dead and sends them to the place their life has earned.',
        slots: [
            { key: 'judge', accepts: [C], required: true },
            { key: 'judged', accepts: [C, F], required: true },
            { key: 'place', accepts: [S], required: false },
        ],
        provenance: [inf(5, 4, 15), od(11, 48)],
    },
    {
        code: 'PUNISH_TO_FIT_THE_FAULT',
        domain: 'NARRATIVE',
        label: 'punish to fit the fault',
        definition: 'A punishment takes a form that answers the wrong it punishes.',
        slots: [
            { key: 'punished', accepts: [C, F], required: true },
            { key: 'punisher', accepts: [C, F, W], required: false },
            { key: 'fault', accepts: [T], required: false },
        ],
        provenance: [inf(28, 139, 142), inf(20, 37, 39)],
    },
    {
        code: 'REACH_FOR_A_SHADE',
        domain: 'NARRATIVE',
        label: 'reach for a shade and fail to hold it',
        definition: 'A living figure tries to embrace one of the dead and their hands come back empty.',
        slots: [
            { key: 'reacher', accepts: [C], required: true },
            { key: 'shade', accepts: [C], required: true },
        ],
        provenance: [od(11, 15), purg(2, 76, 84)],
    },
    {
        code: 'TELL_ONE_OWN_STORY',
        domain: 'NARRATIVE',
        label: "tell one's own story inside the story",
        definition: 'A figure recounts their own past to listeners who are themselves in the work.',
        slots: [
            { key: 'teller', accepts: [C], required: true },
            { key: 'listener', accepts: [C, F], required: true },
        ],
        provenance: [od(9, 1, 2), inf(26, 90, 142), inf(5, 121, 138)],
    },
    {
        code: 'CLIMB_A_DEGREE',
        domain: 'NARRATIVE',
        label: 'climb a degree',
        definition: 'A climber rises by one marked step of an ordered ascent.',
        slots: [
            { key: 'climber', accepts: [C], required: true },
            { key: 'degree', accepts: [S], required: true },
            { key: 'marker', accepts: [C], required: false },
        ],
        provenance: [purg(9, 94, 108), purg(12, 115, 136)],
    },
    {
        code: 'RESTORE_A_HOUSEHOLD',
        domain: 'NARRATIVE',
        label: 'restore a household',
        definition: 'The rightful head of a house puts it back in order after it was overrun.',
        slots: [
            { key: 'restorer', accepts: [C], required: true },
            { key: 'household', accepts: [S, F], required: true },
            { key: 'usurper', accepts: [C, F], required: false },
        ],
        provenance: [od(22, 49, 52)],
    },
    {
        code: 'SEND_A_HELPER',
        domain: 'NARRATIVE',
        label: 'send a helper',
        definition: 'A figure with power sends another to help someone who is in need.',
        slots: [
            { key: 'sender', accepts: [C, F], required: true },
            { key: 'helper', accepts: [C], required: true },
            { key: 'helped', accepts: [C, F], required: false },
        ],
        provenance: [inf(2, 52, 72), od(5, 4)],
    },
    {
        code: 'INTERCEDE',
        domain: 'NARRATIVE',
        label: 'intercede',
        definition: 'A figure pleads with a higher power on behalf of someone else.',
        slots: [
            { key: 'intercessor', accepts: [C], required: true },
            { key: 'power', accepts: [C, F], required: true },
            { key: 'beneficiary', accepts: [C, F], required: false },
        ],
        provenance: [par(33, 22, 39), od(1, 5)],
    },
    {
        code: 'WARN',
        domain: 'NARRATIVE',
        label: 'warn',
        definition: 'A figure tells another of a danger ahead and how to keep clear of it.',
        slots: [
            { key: 'warner', accepts: [C], required: true },
            { key: 'warned', accepts: [C, F], required: true },
            { key: 'danger', accepts: [C, F, S, O, W], required: false },
        ],
        provenance: [od(12, 5), inf(9, 55, 60)],
    },
    {
        code: 'BREAK_A_BAN',
        domain: 'NARRATIVE',
        label: 'break a ban',
        definition: 'A figure does the one thing they were told they must not do.',
        slots: [
            { key: 'breaker', accepts: [C, F], required: true },
            { key: 'ban', accepts: [W], required: false },
        ],
        provenance: [od(12, 28, 29), inf(26, 106, 126)],
    },
    {
        code: 'ASK_A_NAME',
        domain: 'NARRATIVE',
        label: 'ask a name',
        definition: 'A figure asks another who they are or where they come from.',
        slots: [
            { key: 'asker', accepts: [C], required: true },
            { key: 'asked', accepts: [C, F], required: true },
        ],
        provenance: [od(7, 20), inf(6, 46, 48)],
    },
    {
        code: 'NAME_ONESELF',
        domain: 'NARRATIVE',
        label: 'name oneself',
        definition: 'A figure tells those before them who they truly are.',
        slots: [
            { key: 'namer', accepts: [C], required: true },
            { key: 'hearer', accepts: [C, F], required: true },
        ],
        provenance: [od(9, 2), purg(3, 112, 113)],
    },
    {
        code: 'LIE_ABOUT_ONESELF',
        domain: 'NARRATIVE',
        label: 'lie about oneself',
        definition: 'A figure gives a false name or a false account of who they are.',
        slots: [
            { key: 'liar', accepts: [C], required: true },
            { key: 'deceived', accepts: [C, F], required: true },
        ],
        provenance: [od(9, 24), od(13, 25)],
    },
    {
        code: 'CARRY_ACROSS',
        domain: 'NARRATIVE',
        label: 'carry across',
        definition: 'A bearer takes a traveller over water or down a drop that the traveller could not cross alone.',
        slots: [
            { key: 'bearer', accepts: [C, F, O], required: true },
            { key: 'traveller', accepts: [C, F], required: true },
            { key: 'destination', accepts: [S], required: false },
        ],
        provenance: [od(13, 9), inf(8, 13, 30), inf(17, 79, 99), purg(2, 40, 51)],
    },
    {
        code: 'SHOW_THE_DEAD_IN_TURN',
        domain: 'NARRATIVE',
        label: 'show the dead one by one',
        definition: 'The dead pass before a viewer one at a time, each named with what became of them.',
        slots: [
            { key: 'viewer', accepts: [C], required: true },
            { key: 'dead', accepts: [F, C], required: true },
            { key: 'presenter', accepts: [C], required: false },
        ],
        provenance: [inf(5, 52, 69), od(11, 17, 27)],
    },
    {
        code: 'WAKE_IN_A_STRANGE_PLACE',
        domain: 'NARRATIVE',
        label: 'wake in a strange place',
        definition: 'A figure wakes, or comes to themselves, without knowing where they are.',
        slots: [
            { key: 'waker', accepts: [C], required: true },
            { key: 'place', accepts: [S], required: true },
        ],
        provenance: [inf(4, 1, 9), purg(9, 34, 45), od(13, 19), od(6, 10, 11)],
    },
    {
        code: 'BE_OVERCOME_BY_A_TALE',
        domain: 'NARRATIVE',
        label: 'be overcome by a tale',
        definition: 'A listener is overwhelmed by grief or pity at a story told in their hearing.',
        slots: [
            { key: 'listener', accepts: [C], required: true },
            { key: 'teller', accepts: [C], required: false },
        ],
        provenance: [od(8, 47), inf(5, 139, 142)],
    },
    {
        code: 'BAR_THE_WAY',
        domain: 'NARRATIVE',
        label: 'bar the way',
        definition: 'An adversary stands in the path or shuts the way out and keeps a traveller from going on.',
        slots: [
            { key: 'blocker', accepts: [C, F, O], required: true },
            { key: 'traveller', accepts: [C, F], required: true },
            { key: 'way', accepts: [S], required: false },
        ],
        provenance: [inf(1, 31, 60), od(9, 14)],
    },
] as const satisfies readonly MoveDef[];

export type MoveCode = (typeof MOVE_DEFS)[number]['code'];

/** Every narrative move, in a fixed order. */
export const MOVES: readonly MoveDef<MoveCode>[] = MOVE_DEFS;
export const MOVE_CODES: readonly MoveCode[] = MOVES.map((m) => m.code);

/** Each domain's moves. A domain added to `PATTERN_DOMAINS` (8.7) must bring its own list here. */
export const MOVES_BY_DOMAIN: { readonly [D in PatternDomain]: readonly MoveDef<MoveCode>[] } = { NARRATIVE: MOVES };

export function isMoveCode(value: unknown): value is MoveCode {
    return typeof value === 'string' && (MOVE_CODES as readonly string[]).includes(value);
}

export function moveByCode(code: MoveCode): MoveDef<MoveCode> {
    const found = MOVES.find((m) => m.code === code);
    if (found === undefined) throw new Error(`unknown move code ${code}`);
    return found;
}

// ─── Ties ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A standing bond between two entities: end A and end B, each of the role kinds it accepts. A symmetric tie reads the
 * same from both ends; a directed one is stated from A (A guides B, A owes B, A has authority over B).
 */
export interface TieDef<Code extends string = string> {
    readonly code: Code;
    readonly label: string;
    readonly definition: string;
    readonly endA: readonly [RoleKind, ...RoleKind[]];
    readonly endB: readonly [RoleKind, ...RoleKind[]];
    readonly symmetric: boolean;
    readonly provenance: Provenance;
}

const TIE_DEFS = [
    {
        code: 'KIN',
        label: 'kin',
        definition: 'A and B belong to one family by birth or by marriage.',
        endA: [C],
        endB: [C],
        symmetric: true,
        provenance: [od(16, 19), par(15, 88, 89)],
    },
    {
        code: 'GUEST_BOND',
        label: 'guest bond',
        definition: 'A has received B as a guest, and each now owes the other the treatment a guest and a host are due.',
        endA: [C, F],
        endB: [C, F],
        symmetric: false,
        provenance: [od(1, 9), od(14, 2)],
    },
    {
        code: 'OATH',
        label: 'oath',
        definition: 'A has sworn to B to do a thing or to hold back from it.',
        endA: [C, F],
        endB: [C, F],
        symmetric: false,
        provenance: [od(5, 14, 15)],
    },
    {
        code: 'DEBT',
        label: 'debt',
        definition: 'A owes B a return for a good received or a harm done.',
        endA: [C, F],
        endB: [C, F],
        symmetric: false,
        provenance: [od(22, 6), purg(11, 88, 90)],
    },
    {
        code: 'RIVALRY',
        label: 'rivalry',
        definition: 'A and B contend for the same place, prize or standing.',
        endA: [C, F],
        endB: [C, F],
        symmetric: true,
        provenance: [od(18, 1, 5)],
    },
    {
        code: 'AUTHORITY',
        label: 'authority',
        definition: 'A has the right to command B, and B answers to A.',
        endA: [C, F],
        endB: [C, F],
        symmetric: false,
        provenance: [inf(3, 94, 96), od(5, 10)],
    },
    {
        code: 'ALLEGIANCE',
        label: 'allegiance',
        definition: 'A holds faith with B, as a follower with a leader or a member with a party.',
        endA: [C, F],
        endB: [C, F],
        symmetric: false,
        provenance: [od(14, 8), inf(10, 46, 48)],
    },
    {
        code: 'LOVE',
        label: 'love',
        definition: 'A loves B, whether or not B returns it.',
        endA: [C],
        endB: [C],
        symmetric: false,
        provenance: [inf(5, 103, 106)],
    },
    {
        code: 'GUIDANCE',
        label: 'guidance',
        definition: 'A guides or teaches B and B follows that lead.',
        endA: [C],
        endB: [C],
        symmetric: false,
        provenance: [inf(2, 139, 140), od(2, 19)],
    },
] as const satisfies readonly TieDef[];

export type TieCode = (typeof TIE_DEFS)[number]['code'];

export const TIES: readonly TieDef<TieCode>[] = TIE_DEFS;
export const TIE_CODES: readonly TieCode[] = TIES.map((t) => t.code);

export function isTieCode(value: unknown): value is TieCode {
    return typeof value === 'string' && (TIE_CODES as readonly string[]).includes(value);
}

export function tieByCode(code: TieCode): TieDef<TieCode> {
    const found = TIES.find((t) => t.code === code);
    if (found === undefined) throw new Error(`unknown tie code ${code}`);
    return found;
}

// ─── Constraints ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The two orders a BEFORE, an AFTER or a NOT_BETWEEN may mean (D64). Every order constraint names one; neither is a
 * default.
 *   TELLING  the work's order of telling: unit, then position within it, with frames marking embedded tellings.
 *   STORY    the order in which events happen in the story, used only where the text states it.
 */
export const ORDER_SCALES = ['TELLING', 'STORY'] as const;
export type OrderScale = (typeof ORDER_SCALES)[number];

export const ORDER_SCALE_DEFINITIONS: Readonly<Record<OrderScale, string>> = {
    TELLING: 'The order in which the work tells what happens, unit by unit, with an embedded telling marked by its frame.',
    STORY: 'The order in which things happen in the story, taken only from what the text itself states.',
};

export interface ConstraintKindDef<Code extends string = string> {
    readonly code: Code;
    readonly definition: string;
    /** True for every constraint that reads an order (BEFORE, AFTER, NOT_BETWEEN): it names that order, TELLING or STORY (D64). */
    readonly ordered: boolean;
}

const CONSTRAINT_DEFS = [
    { code: 'BEFORE', definition: 'One step comes before another in the order the constraint names.', ordered: true },
    { code: 'AFTER', definition: 'One step comes after another in the order the constraint names.', ordered: true },
    { code: 'DISTINCT', definition: 'Two roles are played by different entities.', ordered: false },
    { code: 'SAME', definition: 'Two roles are played by one and the same entity.', ordered: false },
    { code: 'INSIDE', definition: 'A step, or a whole embedded telling, is told within a frame, a telling embedded in the work.', ordered: false },
    { code: 'NOT', definition: 'A step must be absent, which only a query that reports findings may ask.', ordered: false },
    { code: 'NOT_BETWEEN', definition: 'No occurrence of a move falls between two steps, in the order the constraint names.', ordered: true },
] as const satisfies readonly ConstraintKindDef[];

export type ConstraintKind = (typeof CONSTRAINT_DEFS)[number]['code'];
export type OrderConstraintKind = Extract<(typeof CONSTRAINT_DEFS)[number], { ordered: true }>['code'];

export const CONSTRAINT_KINDS: readonly ConstraintKindDef<ConstraintKind>[] = CONSTRAINT_DEFS;
export const CONSTRAINT_KIND_CODES: readonly ConstraintKind[] = CONSTRAINT_KINDS.map((c) => c.code);

/** How a constraint is tagged: one that reads an order names its scale (D64); no other constraint carries one. */
export type ConstraintTag = { readonly kind: OrderConstraintKind; readonly order: OrderScale } | { readonly kind: Exclude<ConstraintKind, OrderConstraintKind> };

export function isConstraintKind(value: unknown): value is ConstraintKind {
    return typeof value === 'string' && (CONSTRAINT_KIND_CODES as readonly string[]).includes(value);
}
