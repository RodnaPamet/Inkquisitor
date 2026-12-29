/**
 * THE PATTERN INPUT SHAPE (Phase 8.0; `docs/patterns/ROADMAP.md`, THE INPUT SHAPE): what the engine
 * (`src/lib/tensor-logic/`) is given to reason over, and how a pattern becomes one of its rules.
 *
 * Occurrences are REIFIED, so every input relation has arity at most 2: an occurrence is a key of its own, and each of
 * its filled slots is one row of that slot's relation. An optional slot left empty is an absent row.
 *
 * A WORK (a dissection's facts; every relation EXTRACTED, carrying the dissection's COVERAGE of the WORK's units):
 *   Occ[o, move]            the occurrence and its move code
 *   Arg_<slot>[o, e]        one relation per slot key the vocabulary names (`SLOT_KEYS`)
 *   Unit[o, u]              the unit (a canto, a book, a chapter) the occurrence is told in
 *   Kind[e, k]              each entity's role kind
 *   Tie[t, tie]             a tie and its code; TieA[t, e] and TieB[t, e] its ends; TieAt[t, o] the occurrence it is
 *                           stated at, where the dissection names one. A SYMMETRIC tie (KIN, RIVALRY) reads the same
 *                           from both ends, so each of its ends is a row of BOTH TieA and TieB: from either end the
 *                           other is B. A rule that reads one through `patternRule` is given DISTINCT(a, b) beside it,
 *                           so the two ends are never matched to one entity; a hand-written rule must say the same.
 *   Frame[f, teller]        an embedded telling, an exchange inside the work, and its TELLER: the one who opens it,
 *                           whose telling (or asking) it is. Others may speak inside it: the frame of Virgil's request
 *                           in Inf. 26 holds Ulysses's answer, itself a frame of its own (Ulysses its teller), so
 *                           Frame says who opened the span, never who speaks at each place in it.
 *                           FrameListener[f, e] who it is addressed to
 *   StoryBefore[o, o2]      o happens before o2 in the story, ONLY where the dissection cites a story order
 *   ranks:
 *     Pos[o]                the dense rank of the occurrence's place in the telling order
 *     FrameStart[f], FrameEnd[f]  the dense ranks of where a frame opens and closes, in the same order
 *
 * COVERAGE IS OF THE WHOLE WORK. A dissection names the work's every unit, in telling order (`workUnits`), beside the
 * units it read and how (`units`). A unit of the work the dissection does not list was not read: it enters the
 * coverage as CUT (the read stopped short of it), so an absence over the work reads UNKNOWN (UNCOVERED_UNIT, naming
 * it), never NOT_FOUND (hazard 12). NOT_FOUND therefore means "not found in a dissection that read every unit in
 * `workUnits`", and it is as good as that list: a list of only the units that were read would make any dissection
 * complete. So the list must come from the WORK, never from the dissection.
 *
 * WHICH WORK is stated, never inferred from the keys (`work`, a `DissectedWork`). A dissection of one of the built-in
 * catalogue's works names it (`{ catalogue: 'ODYSSEY' }`, one cantica, or `'COMMEDIA'` for the whole poem), and the
 * shape knows that work's units (`catalogueWorkUnits`): its `workUnits` must be exactly them, in their order and
 * nothing beside them, whatever keys it was written with (WORK_UNITS_MISMATCH otherwise). Those units are the keys
 * `passagePlaces` places a cited passage in (`od.<n>` for the Odyssey's 24 books; `inf.<n>`, `purg.<n>`, `par.<n>` for
 * the cantos, the whole poem's 100 in the cantiche's order), so a catalogue dissection keyed any other way (by its
 * files' names, in another case, naming only what it read) is refused rather than made complete. An author's own work
 * (`{ own: true }`, from 8.1 and 8.5) may be keyed any way, those prefixes included: the shape cannot know its units,
 * so the caller passes the work's stored unit list and vouches for it. A `work` that is neither is UNKNOWN_WORK.
 *
 * The TELLING ORDER is the work's units in the order `workUnits` gives, then the offset within a unit. Every place
 * the dissection names (each occurrence's, each frame's opening and closing) is ranked densely in one order, so two
 * places that are equal share a rank, and a frame and the occurrences it holds compare on one scale. Frames NEST:
 * two frames are disjoint, or one lies within the other (FRAMES_CROSS otherwise).
 *
 * A CITED PASSAGE'S PLACE (`passagePlaces`), for a dissection that cites passages as the vocabulary does
 * (`./vocabulary.ts`, D53): a Commedia passage is told in its canto (`inf.<n>`, `purg.<n>`, `par.<n>`) and its offset
 * is a LINE; an Odyssey passage is told in its book (`od.<n>`) and its offset is a Butler PARAGRAPH (¶0 the argument).
 * A passage opens at its first line or paragraph and closes at its last. An Odyssey passage that carries a line range
 * is refused (ODYSSEY_CITED_BY_LINE), never read: no line number of any edition reaches a place. The offset is the
 * citation's own unit and nothing finer, so places in ONE PARAGRAPH are one place and share a rank: neither comes
 * before the other in the telling order, and a frame that opens or closes in a paragraph holds what that paragraph
 * tells (INSIDE reads both ends of a frame inclusively). No order inside a paragraph is invented, from a line number
 * or from the order a list happens to give: a dissection that must order two places of one paragraph names a finer
 * offset of its own. So a frame that closes in the paragraph where another opens CROSSES it at this grain
 * (FRAMES_CROSS), since the citation cannot say which comes first.
 *
 * A work has NO story rank. Its only story order is the pairs it cites, so a STORY order constraint over a work is
 * read as the transitive closure of `StoryBefore`, and a TELLING one as a comparison of `Pos`. Neither ever reads the
 * other: a work program declares the TELLING order and no STORY order, and the engine refuses a STORY comparison
 * there (UNKNOWN_RELATION, ORDER:STORY).
 *
 * A BOOK (the author's own stated structure; every relation CLOSED, D52 TRUTH VALUES; read by 8.3's check):
 *   Elem[e, kind]           each element and its bible kind
 *   Rel[r, type]            each relation and its type; RelA[r, e] and RelB[r, e] its ends, as stored
 *   Bind[role, e]           a pattern role and the element bound to it
 *   Realize[step, b]        a pattern step and the beat that realizes it
 *   ranks:
 *     BeatRank[b]           placed beats only: their D25 ranks (`orderRank`) sorted with `compareRanks` into 0..N−1;
 *                           an unplaced beat has no rank, so a comparison over it is UNKNOWN (UNRANKED)
 *     SceneRank[b]          the dense rank of a beat's first linked scene in manuscript order (part, chapter, scene
 *                           ranks, each compared with `compareRanks`); a beat with no scene has none
 * A book program's STORY order is BeatRank and its TELLING order SceneRank.
 *
 * VALIDATION. `workInput` and `bookInput` check what they are given against the vocabulary (`./vocabulary.ts`: move
 * codes, slot keys, the role kinds each slot accepts, tie codes and their ends) and the bible's kinds and ranks, and
 * refuse with EVERY problem at once, each a named code with the path it was found at (`ShapeProblem`); nothing is
 * built from a refused input. A slot (an occurrence's, and a frame's teller and listeners, which are
 * TELL_ONE_OWN_STORY's) is checked by `slotTakesKind` (`./slot-kinds.ts`, the one switch point): by owner decision 2 of
 * 2026-12-28, the kinds its move ACCEPTS, and nothing else. The reviewed role-kinds table is about which book element
 * may be bound to a role (8.3), not about what a dissection may state. A tie's ends are checked against the tie's own
 * `endA` and `endB`.
 *
 * A PATTERN IS A RULE (`patternRule`): its head names its roles (at most TL_HEAD_ARITY_MAX), and its body is its
 * steps (an `Occ` atom and one `Arg_<slot>` atom per slot it binds), its ties, its frames and its constraints. Matching a
 * pattern is evaluating its rule; composing patterns (8.3) is conjunction with unified role variables, never unfolding.
 * Negation (NOT, NOT_BETWEEN) is refused unless the rule is a FINDINGS query (8.7): a catalogue pattern uses positive
 * atoms only (8.2).
 *
 * This module builds the engine's input as plain data. The caller reads what it hands here one past its cap and says
 * so (`truncated`, on a work and on a book alike: every relation and rank built from a cut read is truncated, so a
 * consistency rule over it reads UNKNOWN, never FALSE); the engine applies its own caps on top.
 *
 * Client-safe: pure functions over plain data; it imports the vocabulary, the slot-kind switch (and through it the
 * reviewed tables, `./relations.ts`), the bible's kinds and ranks, and the engine's types and constants, nothing
 * server-only.
 */
import { isShippedKind, isOrderedKind } from '@/lib/bible/kinds';
import { compareRanks, isRank } from '@/lib/bible/story-order';
import type { BodyItem, Coverage, EvaluationInput, InnerItem, InputDecl, Program, RankData, RelationData, Rule, Term, UnitState } from '@/lib/tensor-logic';
import { TL_HEAD_ARITY_MAX } from '@/lib/tensor-logic/constants';
import { kindsSlotTakes, slotTakesKind } from './slot-kinds';
import { BUTLER_PARAGRAPHS, CANTO_LINES, CANTOS_OF, isMoveCode, isRoleKind, isTieCode, moveByCode, MOVES, ODYSSEY_BOOKS, tieByCode, type Cantica, type MoveSlot, type OrderScale, type RoleKind } from './vocabulary';

// ─── Names ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A work's input relations (arity ≤ 2). The slot relations are `argRelation(slot)`. */
export const WORK_RELATIONS = {
    OCC: 'Occ',
    UNIT: 'Unit',
    KIND: 'Kind',
    TIE: 'Tie',
    TIE_A: 'TieA',
    TIE_B: 'TieB',
    TIE_AT: 'TieAt',
    FRAME: 'Frame',
    FRAME_LISTENER: 'FrameListener',
    STORY_BEFORE: 'StoryBefore',
} as const;

/** A work's rank relations: the telling order of occurrences, and where each frame opens and closes in it. */
export const WORK_RANKS = { POS: 'Pos', FRAME_START: 'FrameStart', FRAME_END: 'FrameEnd' } as const;

/** A book's input relations and ranks. */
export const BOOK_RELATIONS = { ELEM: 'Elem', REL: 'Rel', REL_A: 'RelA', REL_B: 'RelB', BIND: 'Bind', REALIZE: 'Realize' } as const;
export const BOOK_RANKS = { BEAT_RANK: 'BeatRank', SCENE_RANK: 'SceneRank' } as const;

const ARG_PREFIX = 'Arg_';

/** The relation holding one slot's fillers. */
export function argRelation(slot: string): string {
    return `${ARG_PREFIX}${slot}`;
}

function cmp(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** Every slot key the vocabulary names, sorted; each is one `Arg_<slot>` relation of a work. */
export const SLOT_KEYS: readonly string[] = [...new Set(MOVES.flatMap((m) => m.slots.map((s) => s.key)))].sort(cmp);

/** A frame's teller and listeners are TELL_ONE_OWN_STORY's teller and listener: each is checked as that slot is (`slotTakesKind`). */
const TELLER_SLOT: MoveSlot = slotOf('TELL_ONE_OWN_STORY', 'teller');
const LISTENER_SLOT: MoveSlot = slotOf('TELL_ONE_OWN_STORY', 'listener');

function slotOf(move: 'TELL_ONE_OWN_STORY', key: string): MoveSlot {
    const slot = moveByCode(move).slots.find((s) => s.key === key);
    if (slot === undefined) throw new Error(`the vocabulary's ${move} has no ${key} slot`);
    return slot;
}

// Domains (an input's columns name them; a variable's domain is inferred from the columns it fills).
const D = { OCC: 'occ', MOVE: 'move', UNIT: 'unit', ENTITY: 'entity', KIND: 'kind', TIE: 'tie', TIE_CODE: 'tieCode', FRAME: 'frame' } as const;
const BD = { ELEMENT: 'element', KIND: 'bibleKind', RELATION: 'relation', RELATION_TYPE: 'relationType', ROLE: 'role', STEP: 'step' } as const;

/** Every input a work program may declare, by name: its columns' domains. All are EXTRACTED. */
export const WORK_INPUT_COLUMNS: Readonly<Record<string, readonly [string] | readonly [string, string]>> = Object.freeze({
    [WORK_RELATIONS.OCC]: [D.OCC, D.MOVE],
    [WORK_RELATIONS.UNIT]: [D.OCC, D.UNIT],
    [WORK_RELATIONS.KIND]: [D.ENTITY, D.KIND],
    [WORK_RELATIONS.TIE]: [D.TIE, D.TIE_CODE],
    [WORK_RELATIONS.TIE_A]: [D.TIE, D.ENTITY],
    [WORK_RELATIONS.TIE_B]: [D.TIE, D.ENTITY],
    [WORK_RELATIONS.TIE_AT]: [D.TIE, D.OCC],
    [WORK_RELATIONS.FRAME]: [D.FRAME, D.ENTITY],
    [WORK_RELATIONS.FRAME_LISTENER]: [D.FRAME, D.ENTITY],
    [WORK_RELATIONS.STORY_BEFORE]: [D.OCC, D.OCC],
    ...Object.fromEntries(SLOT_KEYS.map((slot) => [argRelation(slot), [D.OCC, D.ENTITY] as const])),
});

/** Every input a book program may declare, by name: its columns' domains. All are CLOSED. */
export const BOOK_INPUT_COLUMNS: Readonly<Record<string, readonly [string, string]>> = Object.freeze({
    [BOOK_RELATIONS.ELEM]: [BD.ELEMENT, BD.KIND],
    [BOOK_RELATIONS.REL]: [BD.RELATION, BD.RELATION_TYPE],
    [BOOK_RELATIONS.REL_A]: [BD.RELATION, BD.ELEMENT],
    [BOOK_RELATIONS.REL_B]: [BD.RELATION, BD.ELEMENT],
    [BOOK_RELATIONS.BIND]: [BD.ROLE, BD.ELEMENT],
    [BOOK_RELATIONS.REALIZE]: [BD.STEP, BD.ELEMENT],
});

// ─── Problems ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type ShapeProblemCode =
    | 'BAD_KEY'
    | 'DUPLICATE_KEY'
    | 'BAD_UNIT_STATE'
    | 'UNIT_NOT_IN_WORK'
    | 'WORK_UNITS_MISMATCH'
    | 'UNKNOWN_UNIT'
    | 'BAD_OFFSET'
    | 'UNKNOWN_WORK'
    | 'BAD_PASSAGE'
    | 'ODYSSEY_CITED_BY_LINE'
    | 'POSITION_IN_UNREAD_UNIT'
    | 'UNKNOWN_KIND'
    | 'UNKNOWN_MOVE'
    | 'UNKNOWN_SLOT'
    | 'SLOT_REQUIRED'
    | 'UNKNOWN_ENTITY'
    | 'KIND_NOT_ACCEPTED'
    | 'UNKNOWN_TIE'
    | 'TIE_END_KIND'
    | 'TIE_SELF'
    | 'UNKNOWN_OCCURRENCE'
    | 'FRAME_TELLER_KIND'
    | 'FRAME_LISTENER_KIND'
    | 'DUPLICATE_LISTENER'
    | 'FRAME_SPAN_INVERTED'
    | 'FRAMES_CROSS'
    | 'STORY_ORDER_SELF'
    | 'STORY_ORDER_REPEATED'
    | 'STORY_ORDER_CYCLE'
    | 'BAD_RANK'
    | 'RANK_ON_UNORDERED_KIND'
    | 'RANK_DUPLICATE'
    | 'BAD_RELATION_TYPE'
    | 'BAD_PLACE'
    | 'PLACE_DUPLICATE'
    | 'UNKNOWN_ELEMENT'
    | 'NOT_A_BEAT'
    | 'UNKNOWN_SCENE'
    | 'LINK_REPEATED';

export interface ShapeProblem {
    readonly code: ShapeProblemCode;
    /** Where it was found, as `list[index].member`; keys and codes only. */
    readonly path: string;
}

/**
 * A stable key: an id, a slug or a code. Never author text: a key is a witness's name and reaches logs as one. Every key
 * a work's dissection names (its units, entities, occurrences, ties and frames) must match it.
 */
export const WORK_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function isKey(value: unknown): value is string {
    return typeof value === 'string' && WORK_KEY_PATTERN.test(value);
}

function sortProblems(problems: ShapeProblem[]): ShapeProblem[] {
    return problems.sort((a, b) => cmp(a.path, b.path) || cmp(a.code, b.code));
}

/** Walks a keyed list: refuses a bad or repeated key, and gives back the index of each good one. */
function keyed<T extends { readonly key: string }>(list: readonly T[], name: string, problems: ShapeProblem[]): Map<string, number> {
    const index = new Map<string, number>();
    list.forEach((item, i) => {
        if (!isKey(item.key)) problems.push({ code: 'BAD_KEY', path: `${name}[${i}].key` });
        else if (index.has(item.key)) problems.push({ code: 'DUPLICATE_KEY', path: `${name}[${i}].key` });
        else index.set(item.key, i);
    });
    return index;
}

// ─── A work ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A place in the telling order: a unit the dissection lists, and an offset within it (a line, a paragraph, a character). */
export interface TellingPlace {
    readonly unit: string;
    readonly offset: number;
}

/**
 * A passage as a dissection cites it (`Passage` in `./vocabulary.ts`), read loosely so that a malformed one, or one
 * written before D53 was applied, is refused by name rather than trusted for its type.
 */
export interface CitedPassage {
    readonly work: string;
    readonly cantica?: string;
    readonly canto?: number;
    readonly book?: number;
    readonly lines?: readonly number[];
    readonly paragraphs?: readonly number[];
}

/** The unit a Commedia passage is told in is `<prefix>.<canto>`, by its cantica; an Odyssey passage's is `od.<book>`. */
const CANTICA_UNIT: Readonly<Record<Cantica, string>> = { INFERNO: 'inf', PURGATORIO: 'purg', PARADISO: 'par' };
const ODYSSEY_UNIT = 'od';

function unitsOf(prefix: string, count: number): readonly string[] {
    return Object.freeze(Array.from({ length: count }, (_, i) => `${prefix}.${i + 1}`));
}

/**
 * The built-in catalogue's works a dissection may be of (8.2, D53): the Odyssey, one cantica of the Divine Comedy, or
 * the whole poem.
 */
export const CATALOGUE_WORKS = ['ODYSSEY', 'INFERNO', 'PURGATORIO', 'PARADISO', 'COMMEDIA'] as const;
export type CatalogueWork = (typeof CATALOGUE_WORKS)[number];

function isCatalogueWork(value: unknown): value is CatalogueWork {
    return typeof value === 'string' && (CATALOGUE_WORKS as readonly string[]).includes(value);
}

/**
 * Which work a dissection is of: one of the catalogue's, named, or an author's own. It is stated, never read off the
 * unit keys, so a catalogue work is held to its real units however it was keyed, and an author's work may be keyed
 * any way at all.
 */
export type DissectedWork = { readonly catalogue: CatalogueWork } | { readonly own: true };

const CANTICA_UNITS: Readonly<Record<Cantica, readonly string[]>> = {
    INFERNO: unitsOf(CANTICA_UNIT.INFERNO, CANTOS_OF.INFERNO),
    PURGATORIO: unitsOf(CANTICA_UNIT.PURGATORIO, CANTOS_OF.PURGATORIO),
    PARADISO: unitsOf(CANTICA_UNIT.PARADISO, CANTOS_OF.PARADISO),
};

/** Each catalogue work's units, in telling order: the keys `passagePlaces` places a cited passage of it in. */
const CATALOGUE_WORK_UNITS: Readonly<Record<CatalogueWork, readonly string[]>> = {
    ODYSSEY: unitsOf(ODYSSEY_UNIT, ODYSSEY_BOOKS),
    INFERNO: CANTICA_UNITS.INFERNO,
    PURGATORIO: CANTICA_UNITS.PURGATORIO,
    PARADISO: CANTICA_UNITS.PARADISO,
    COMMEDIA: Object.freeze([...CANTICA_UNITS.INFERNO, ...CANTICA_UNITS.PURGATORIO, ...CANTICA_UNITS.PARADISO]),
};

/**
 * A catalogue work's whole unit population, in telling order: what its dissection's `workUnits` must be. The
 * Odyssey's 24 books (`od.1` … `od.24`), a cantica's cantos (`inf.1` … `inf.34`, `purg.1` … `purg.33`, `par.1` …
 * `par.33`), or the Divine Comedy's 100, cantica by cantica.
 */
export function catalogueWorkUnits(work: CatalogueWork): readonly string[] {
    return CATALOGUE_WORK_UNITS[work];
}

/** The work a dissection states, read loosely (it arrives as data), or null when it states none the shape knows. */
function dissectedWork(value: unknown): DissectedWork | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length !== 1) return null;
    if (keys[0] === 'catalogue' && isCatalogueWork(record.catalogue)) return { catalogue: record.catalogue };
    if (keys[0] === 'own' && record.own === true) return { own: true };
    return null;
}

/** The members each work's passage holds. Any other is refused; a line range on an Odyssey passage by a code of its own. */
const PASSAGE_MEMBERS: Readonly<Record<'COMMEDIA' | 'ODYSSEY', readonly string[]>> = {
    COMMEDIA: ['work', 'cantica', 'canto', 'lines'],
    ODYSSEY: ['work', 'book', 'paragraphs'],
};

export type PassagePlacesResult =
    | { readonly ok: true; readonly opens: TellingPlace; readonly closes: TellingPlace }
    | { readonly ok: false; readonly problems: readonly ShapeProblem[] };

/**
 * Where a cited passage stands in its work's telling order: the unit it is told in, and the offset it opens at (its
 * first line, or for the Odyssey its first Butler paragraph) and closes at (its last). The Odyssey's offset is the
 * paragraph and nothing else (D53): a passage that carries a line range is ODYSSEY_CITED_BY_LINE. Every problem is
 * named, each path under `path`; whether the unit is one of the work's is `workInput`'s to say (UNKNOWN_UNIT). In a
 * canto or a book the work has, a line past the canto's last (`CANTO_LINES`) or a paragraph past the book's last
 * (`BUTLER_PARAGRAPHS`) is BAD_PASSAGE: it is no place in the work.
 */
export function passagePlaces(p: CitedPassage, path: string): PassagePlacesResult {
    if (typeof p !== 'object' || p === null) return { ok: false, problems: [{ code: 'BAD_PASSAGE', path }] };
    const problems: ShapeProblem[] = [];
    const whole = (n: unknown, min: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= min;
    const range = (r: unknown, min: number): r is readonly [number, number] => Array.isArray(r) && r.length === 2 && whole(r[0], min) && whole(r[1], min) && r[0] <= r[1];
    const members = (work: 'COMMEDIA' | 'ODYSSEY') => {
        for (const key of Object.keys(p).sort(cmp)) {
            if (work === 'ODYSSEY' && key === 'lines') problems.push({ code: 'ODYSSEY_CITED_BY_LINE', path: `${path}.lines` });
            else if (!PASSAGE_MEMBERS[work].includes(key)) problems.push({ code: 'BAD_PASSAGE', path: `${path}.${key}` });
        }
    };
    const placed = (unit: string, [first, last]: readonly [number, number]): PassagePlacesResult => ({ ok: true, opens: { unit, offset: first }, closes: { unit, offset: last } });
    const refused = (): PassagePlacesResult => ({ ok: false, problems: sortProblems(problems) });

    if (p.work === 'COMMEDIA') {
        members('COMMEDIA');
        const prefix = typeof p.cantica === 'string' && Object.prototype.hasOwnProperty.call(CANTICA_UNIT, p.cantica) ? CANTICA_UNIT[p.cantica as Cantica] : null;
        const canto = whole(p.canto, 1) ? p.canto : null;
        const lines = range(p.lines, 1) ? p.lines : null;
        if (prefix === null) problems.push({ code: 'BAD_PASSAGE', path: `${path}.cantica` });
        if (canto === null) problems.push({ code: 'BAD_PASSAGE', path: `${path}.canto` });
        if (lines === null) problems.push({ code: 'BAD_PASSAGE', path: `${path}.lines` });
        if (prefix !== null && canto !== null && lines !== null) {
            const cantos = CANTO_LINES[p.cantica as Cantica];
            if (canto <= cantos.length && lines[1] > cantos[canto - 1]) problems.push({ code: 'BAD_PASSAGE', path: `${path}.lines` });
        }
        if (problems.length > 0 || prefix === null || canto === null || lines === null) return refused();
        return placed(`${prefix}.${canto}`, lines);
    }
    if (p.work === 'ODYSSEY') {
        members('ODYSSEY');
        const book = whole(p.book, 1) ? p.book : null;
        // ¶0 is the book's argument, a paragraph like any other.
        const paragraphs = range(p.paragraphs, 0) ? p.paragraphs : null;
        if (book === null) problems.push({ code: 'BAD_PASSAGE', path: `${path}.book` });
        if (paragraphs === null) problems.push({ code: 'BAD_PASSAGE', path: `${path}.paragraphs` });
        if (book !== null && paragraphs !== null && book <= BUTLER_PARAGRAPHS.length && paragraphs[1] > BUTLER_PARAGRAPHS[book - 1]) problems.push({ code: 'BAD_PASSAGE', path: `${path}.paragraphs` });
        if (problems.length > 0 || book === null || paragraphs === null) return refused();
        return placed(`${ODYSSEY_UNIT}.${book}`, paragraphs);
    }
    return { ok: false, problems: [{ code: 'UNKNOWN_WORK', path: `${path}.work` }] };
}

/**
 * A dissection's facts, as they arrive (strings, validated here). `workUnits` is the WORK's whole unit population, in
 * telling order (every canto, every book, every chapter, read or not); `units` are the units the dissection read, each
 * with how: READ in full, or REFUSED, DECLINED or CUT. The coverage of every relation built from it is the whole work's:
 * each listed unit with its state, and every unit of the work it does not list as CUT. A position may lie in a READ or
 * a CUT unit (a cut read keeps what it read), never in one refused, declined or not listed.
 */
export interface WorkDissection {
    /** Which work this is a dissection of: a catalogue work, named, or an author's own (`DissectedWork`). */
    readonly work: DissectedWork;
    /**
     * Every unit of the work, in telling order: the population the coverage is judged against. It comes from the work,
     * never from the dissection: a catalogue work's must be exactly its real units (`catalogueWorkUnits`,
     * WORK_UNITS_MISMATCH otherwise), an author's own is the work's stored unit list, which the caller vouches for.
     */
    readonly workUnits: readonly string[];
    /** The units the dissection read, and how; each a unit of the work. */
    readonly units: readonly { readonly key: string; readonly state: string }[];
    readonly entities: readonly { readonly key: string; readonly kind: string }[];
    readonly occurrences: readonly {
        readonly key: string;
        readonly move: string;
        readonly at: TellingPlace;
        /** Slot key → entity key; a slot left out is unfilled. */
        readonly args: Readonly<Record<string, string>>;
    }[];
    readonly ties: readonly { readonly key: string; readonly tie: string; readonly a: string; readonly b: string; readonly at?: string }[];
    readonly frames: readonly {
        readonly key: string;
        readonly teller: string;
        readonly listeners: readonly string[];
        readonly opens: TellingPlace;
        readonly closes: TellingPlace;
    }[];
    /** Only where the dissection cites a story order: `before` happens before `after` in the story. */
    readonly storyOrder: readonly { readonly before: string; readonly after: string }[];
    /** The caller's read of the dissection was cut: every relation built from it is truncated. */
    readonly truncated?: boolean;
}

export type WorkInputResult =
    | { readonly ok: true; readonly input: EvaluationInput; readonly places: number }
    | { readonly ok: false; readonly problems: readonly ShapeProblem[] };

const UNIT_STATES: readonly UnitState[] = ['READ', 'REFUSED', 'DECLINED', 'CUT'];

function isUnitState(value: unknown): value is UnitState {
    return typeof value === 'string' && (UNIT_STATES as readonly string[]).includes(value);
}

/** Every problem with a dissection, sorted by path; empty when `workInput` would build it. */
export function workProblems(d: WorkDissection): ShapeProblem[] {
    return buildWork(d).problems;
}

/** The engine's input for a work, or every problem with its dissection. */
export function workInput(d: WorkDissection): WorkInputResult {
    const built = buildWork(d);
    if (built.problems.length > 0) return { ok: false, problems: built.problems };
    return { ok: true, input: built.input!, places: built.places };
}

function buildWork(d: WorkDissection): { problems: ShapeProblem[]; input: EvaluationInput | null; places: number } {
    const problems: ShapeProblem[] = [];

    // The work's units, in telling order: a place's unit is ranked by its index here.
    const workIndex = new Map<string, number>();
    d.workUnits.forEach((key, i) => {
        if (!isKey(key)) problems.push({ code: 'BAD_KEY', path: `workUnits[${i}]` });
        else if (workIndex.has(key)) problems.push({ code: 'DUPLICATE_KEY', path: `workUnits[${i}]` });
        else workIndex.set(key, i);
    });
    // Which work it is, stated; a catalogue work's units come from the work, never from what was read (the header's
    // COVERAGE and WHICH WORK). The good keys are compared: a bad or repeated one is refused by its own code.
    const work = dissectedWork(d.work);
    if (work === null) problems.push({ code: 'UNKNOWN_WORK', path: 'work' });
    else if ('catalogue' in work) {
        const real = catalogueWorkUnits(work.catalogue);
        const named = [...workIndex.keys()];
        if (named.length !== real.length || named.some((u, i) => u !== real[i])) problems.push({ code: 'WORK_UNITS_MISMATCH', path: 'workUnits' });
    }
    const unitIndex = keyed(d.units, 'units', problems);
    d.units.forEach((u, i) => {
        if (!isUnitState(u.state)) problems.push({ code: 'BAD_UNIT_STATE', path: `units[${i}].state` });
        if (isKey(u.key) && !workIndex.has(u.key)) problems.push({ code: 'UNIT_NOT_IN_WORK', path: `units[${i}].key` });
    });
    const entityIndex = keyed(d.entities, 'entities', problems);
    const kindOf = new Map<string, RoleKind>();
    d.entities.forEach((e, i) => {
        if (!isRoleKind(e.kind)) problems.push({ code: 'UNKNOWN_KIND', path: `entities[${i}].kind` });
        else if (entityIndex.get(e.key) === i) kindOf.set(e.key, e.kind);
    });
    const occIndex = keyed(d.occurrences, 'occurrences', problems);
    keyed(d.ties, 'ties', problems);
    keyed(d.frames, 'frames', problems);

    /** A place's position in the telling order (the unit's index in the work, then the offset), or null when it names no unit it may. */
    const placeOf = (place: TellingPlace, path: string): readonly [number, number] | null => {
        const u = typeof place.unit === 'string' ? workIndex.get(place.unit) : undefined;
        if (u === undefined) {
            problems.push({ code: 'UNKNOWN_UNIT', path: `${path}.unit` });
            return null;
        }
        const listed = unitIndex.get(place.unit);
        const state = listed === undefined ? undefined : d.units[listed].state;
        // A unit the dissection did not list was not read, as one it refused or declined was not.
        if (state === undefined || state === 'REFUSED' || state === 'DECLINED') problems.push({ code: 'POSITION_IN_UNREAD_UNIT', path: `${path}.unit` });
        if (!Number.isSafeInteger(place.offset) || place.offset < 0) {
            problems.push({ code: 'BAD_OFFSET', path: `${path}.offset` });
            return null;
        }
        return [u, place.offset];
    };

    /** An entity of a kind `takes` admits, or a named problem. */
    const entityAs = (key: string, takes: (kind: RoleKind) => boolean, path: string, kindCode: ShapeProblemCode): boolean => {
        if (typeof key !== 'string' || !entityIndex.has(key)) {
            problems.push({ code: 'UNKNOWN_ENTITY', path });
            return false;
        }
        const kind = kindOf.get(key);
        if (kind === undefined) return false; // its own UNKNOWN_KIND is reported
        if (!takes(kind)) {
            problems.push({ code: kindCode, path });
            return false;
        }
        return true;
    };
    /** A slot's test: the switch point's (`slotTakesKind`), never the slot's list read here. */
    const slotTest = (slot: MoveSlot) => (kind: RoleKind) => slotTakesKind(slot, kind);
    /** A tie end's test: the tie's own list of kinds for that end. */
    const tieEndTest = (kinds: readonly RoleKind[]) => (kind: RoleKind) => kinds.includes(kind);

    const occPlaces: (readonly [number, number] | null)[] = d.occurrences.map((o, i) => {
        const path = `occurrences[${i}]`;
        const place = placeOf(o.at, `${path}.at`);
        if (!isMoveCode(o.move)) {
            problems.push({ code: 'UNKNOWN_MOVE', path: `${path}.move` });
            return place;
        }
        const slots = moveByCode(o.move).slots;
        const args = o.args ?? {};
        for (const key of Object.keys(args).sort(cmp)) {
            const slot = slots.find((s) => s.key === key);
            if (slot === undefined) problems.push({ code: 'UNKNOWN_SLOT', path: `${path}.args.${key}` });
            else entityAs(args[key], slotTest(slot), `${path}.args.${key}`, 'KIND_NOT_ACCEPTED');
        }
        for (const slot of slots) {
            if (slot.required && !Object.prototype.hasOwnProperty.call(args, slot.key)) problems.push({ code: 'SLOT_REQUIRED', path: `${path}.args.${slot.key}` });
        }
        return place;
    });

    d.ties.forEach((t, i) => {
        const path = `ties[${i}]`;
        if (!isTieCode(t.tie)) problems.push({ code: 'UNKNOWN_TIE', path: `${path}.tie` });
        else {
            const def = tieByCode(t.tie);
            entityAs(t.a, tieEndTest(def.endA), `${path}.a`, 'TIE_END_KIND');
            entityAs(t.b, tieEndTest(def.endB), `${path}.b`, 'TIE_END_KIND');
        }
        if (t.a === t.b) problems.push({ code: 'TIE_SELF', path: `${path}.b` });
        if (t.at !== undefined && !occIndex.has(t.at)) problems.push({ code: 'UNKNOWN_OCCURRENCE', path: `${path}.at` });
    });

    const frameSpans: ({ start: readonly [number, number]; end: readonly [number, number]; i: number } | null)[] = d.frames.map((f, i) => {
        const path = `frames[${i}]`;
        entityAs(f.teller, slotTest(TELLER_SLOT), `${path}.teller`, 'FRAME_TELLER_KIND');
        const seen = new Set<string>();
        (f.listeners ?? []).forEach((l, j) => {
            if (seen.has(l)) problems.push({ code: 'DUPLICATE_LISTENER', path: `${path}.listeners[${j}]` });
            seen.add(l);
            entityAs(l, slotTest(LISTENER_SLOT), `${path}.listeners[${j}]`, 'FRAME_LISTENER_KIND');
        });
        const start = placeOf(f.opens, `${path}.opens`);
        const end = placeOf(f.closes, `${path}.closes`);
        if (start === null || end === null) return null;
        if (comparePlace(start, end) > 0) {
            problems.push({ code: 'FRAME_SPAN_INVERTED', path: `${path}.closes` });
            return null;
        }
        return { start, end, i };
    });
    // Frames nest: sorted by start (then the longer first), each must end within the frame open around it.
    const spans = frameSpans.filter((s): s is NonNullable<typeof s> => s !== null).sort((a, b) => comparePlace(a.start, b.start) || comparePlace(b.end, a.end) || a.i - b.i);
    const open: (typeof spans)[number][] = [];
    for (const s of spans) {
        while (open.length > 0 && comparePlace(open[open.length - 1].end, s.start) < 0) open.pop();
        const around = open[open.length - 1];
        if (around !== undefined && comparePlace(s.end, around.end) > 0) problems.push({ code: 'FRAMES_CROSS', path: `frames[${s.i}]` });
        else open.push(s);
    }

    const storyPairs = new Set<string>();
    const storyEdges: [number, number][] = [];
    d.storyOrder.forEach((p, i) => {
        const path = `storyOrder[${i}]`;
        const a = occIndex.get(p.before);
        const b = occIndex.get(p.after);
        if (a === undefined) problems.push({ code: 'UNKNOWN_OCCURRENCE', path: `${path}.before` });
        if (b === undefined) problems.push({ code: 'UNKNOWN_OCCURRENCE', path: `${path}.after` });
        if (a === undefined || b === undefined) return;
        if (a === b) {
            problems.push({ code: 'STORY_ORDER_SELF', path: `${path}.after` });
            return;
        }
        const pair = `${a} ${b}`;
        if (storyPairs.has(pair)) problems.push({ code: 'STORY_ORDER_REPEATED', path });
        else {
            storyPairs.add(pair);
            storyEdges.push([a, b]);
        }
    });
    if (storyEdges.length > 0 && hasCycle(d.occurrences.length, storyEdges)) problems.push({ code: 'STORY_ORDER_CYCLE', path: 'storyOrder' });

    if (problems.length > 0) return { problems: sortProblems(problems), input: null, places: 0 };

    // ---- The dense telling ranks of every place named.
    const places: (readonly [number, number])[] = [...occPlaces.map((p) => p!), ...frameSpans.flatMap((s) => [s!.start, s!.end])];
    const distinct = [...places].sort(comparePlace).filter((p, i, all) => i === 0 || comparePlace(all[i - 1], p) !== 0);
    const rankOf = (p: readonly [number, number]): number => {
        let lo = 0;
        let hi = distinct.length - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const c = comparePlace(distinct[mid], p);
            if (c === 0) return mid;
            if (c < 0) lo = mid + 1;
            else hi = mid - 1;
        }
        throw new Error('a place outside its own ranking');
    };

    // The whole work's coverage: a listed unit as the dissection read it, an unlisted one as CUT (not read).
    const coverage: Coverage = { units: d.workUnits.map((key) => ({ key, state: unitIndex.has(key) ? (d.units[unitIndex.get(key)!].state as UnitState) : 'CUT' })) };
    const truncated = d.truncated === true;
    const relation = (tuples: (readonly string[])[]): RelationData => ({ tuples, coverage, ...(truncated ? { truncated: true } : {}) });
    const rank = (entries: { key: string; rank: number }[]): RankData => ({ entries, coverage, ...(truncated ? { truncated: true } : {}) });

    const tuples: Record<string, (readonly string[])[]> = Object.fromEntries(Object.keys(WORK_INPUT_COLUMNS).map((name) => [name, []]));
    const pos: { key: string; rank: number }[] = [];
    d.occurrences.forEach((o, i) => {
        tuples[WORK_RELATIONS.OCC].push([o.key, o.move]);
        tuples[WORK_RELATIONS.UNIT].push([o.key, o.at.unit]);
        const args = o.args ?? {};
        for (const slot of Object.keys(args).sort(cmp)) tuples[argRelation(slot)].push([o.key, args[slot]]);
        pos.push({ key: o.key, rank: rankOf(occPlaces[i]!) });
    });
    for (const e of d.entities) tuples[WORK_RELATIONS.KIND].push([e.key, e.kind]);
    for (const t of d.ties) {
        tuples[WORK_RELATIONS.TIE].push([t.key, t.tie]);
        const symmetric = isTieCode(t.tie) && tieByCode(t.tie).symmetric;
        const aSide = symmetric ? [t.a, t.b] : [t.a];
        const bSide = symmetric ? [t.a, t.b] : [t.b];
        for (const e of aSide) tuples[WORK_RELATIONS.TIE_A].push([t.key, e]);
        for (const e of bSide) tuples[WORK_RELATIONS.TIE_B].push([t.key, e]);
        if (t.at !== undefined) tuples[WORK_RELATIONS.TIE_AT].push([t.key, t.at]);
    }
    const frameStart: { key: string; rank: number }[] = [];
    const frameEnd: { key: string; rank: number }[] = [];
    d.frames.forEach((f, i) => {
        tuples[WORK_RELATIONS.FRAME].push([f.key, f.teller]);
        for (const l of f.listeners ?? []) tuples[WORK_RELATIONS.FRAME_LISTENER].push([f.key, l]);
        frameStart.push({ key: f.key, rank: rankOf(frameSpans[i]!.start) });
        frameEnd.push({ key: f.key, rank: rankOf(frameSpans[i]!.end) });
    });
    for (const p of d.storyOrder) tuples[WORK_RELATIONS.STORY_BEFORE].push([p.before, p.after]);

    const input: EvaluationInput = {
        relations: Object.fromEntries(Object.entries(tuples).map(([name, rows]) => [name, relation(rows)])),
        ranks: { [WORK_RANKS.POS]: rank(pos), [WORK_RANKS.FRAME_START]: rank(frameStart), [WORK_RANKS.FRAME_END]: rank(frameEnd) },
    };
    return { problems: [], input, places: distinct.length };
}

function comparePlace(a: readonly [number, number], b: readonly [number, number]): number {
    return a[0] - b[0] || a[1] - b[1];
}

/** Whether a directed graph over 0..n−1 has a cycle (iterative depth-first search, linear in its edges). */
function hasCycle(n: number, edges: readonly (readonly [number, number])[]): boolean {
    const out: number[][] = Array.from({ length: n }, () => []);
    for (const [a, b] of edges) out[a].push(b);
    const state = new Uint8Array(n); // 0 unseen, 1 on the path, 2 done
    for (let root = 0; root < n; root++) {
        if (state[root] !== 0 || out[root].length === 0) continue;
        const stack: [number, number][] = [[root, 0]];
        state[root] = 1;
        while (stack.length > 0) {
            const top = stack[stack.length - 1];
            const next = out[top[0]][top[1]++];
            if (next === undefined) {
                state[top[0]] = 2;
                stack.pop();
            } else if (state[next] === 1) return true;
            else if (state[next] === 0) {
                state[next] = 1;
                stack.push([next, 0]);
            }
        }
    }
    return false;
}

/**
 * The program over a work for these rules: the inputs they name, the telling order and the frames. `Occ` and `Kind`
 * are declared whatever the rules name, and the three ranks always are, so the occurrence, entity and frame domains are
 * the whole dissection's: a pattern whose moves the work never shows reads NOT_FOUND over a work that names entities,
 * and EMPTY_POPULATION only over a dissection with nothing in it (rule 6).
 */
export function workProgram(rules: readonly Rule[]): Program {
    return {
        version: 1,
        inputs: namedInputs(rules, WORK_INPUT_COLUMNS, 'EXTRACTED', [WORK_RELATIONS.OCC, WORK_RELATIONS.KIND]),
        ranks: [
            { name: WORK_RANKS.POS, domain: D.OCC, kind: 'EXTRACTED' },
            { name: WORK_RANKS.FRAME_START, domain: D.FRAME, kind: 'EXTRACTED' },
            { name: WORK_RANKS.FRAME_END, domain: D.FRAME, kind: 'EXTRACTED' },
        ],
        orders: { TELLING: WORK_RANKS.POS },
        frames: { start: WORK_RANKS.FRAME_START, end: WORK_RANKS.FRAME_END, order: 'TELLING' },
        rules: [...rules],
    };
}

/**
 * The relations a set of rules reads that are inputs of a shape (a name a rule also heads is not one), declared, with
 * the shape's population relations (`always`) beside them.
 */
function namedInputs(rules: readonly Rule[], columns: Readonly<Record<string, readonly string[]>>, kind: 'CLOSED' | 'EXTRACTED', always: readonly string[]): InputDecl[] {
    const heads = new Set(rules.map((r) => r.head.rel));
    const named = new Set<string>(always.filter((name) => !heads.has(name)));
    const visit = (item: BodyItem | InnerItem) => {
        if (item.kind === 'ATOM' || item.kind === 'CLOSURE') named.add(item.rel);
        else if (item.kind === 'NOT' || item.kind === 'NOT_BETWEEN') item.items.forEach(visit);
    };
    for (const rule of rules) rule.body.forEach(visit);
    return [...named]
        .filter((name) => !heads.has(name) && Object.prototype.hasOwnProperty.call(columns, name))
        .sort(cmp)
        .map((name) => ({ name, columns: [...columns[name]], kind }));
}

// ─── A book ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The author's stated structure of one book, as 8.3's check reads it (strings, validated here). */
export interface BookStructure {
    /** Each element, its bible kind, and for a story-ordered kind its D25 rank (null: not placed). */
    readonly elements: readonly { readonly key: string; readonly kind: string; readonly orderRank?: string | null }[];
    readonly relations: readonly { readonly key: string; readonly type: string; readonly a: string; readonly b: string }[];
    /** Each live scene and its place in the manuscript: its part's, chapter's and own ranks, outermost first. */
    readonly scenes: readonly { readonly key: string; readonly place: readonly string[] }[];
    /** A beat's linked scenes. */
    readonly beatScenes: readonly { readonly beat: string; readonly scene: string }[];
    /** A role and the element bound to it (one binding a role). */
    readonly bindings: readonly { readonly role: string; readonly element: string }[];
    /** A step and the beat that realizes it (one beat a step). */
    readonly realized: readonly { readonly step: string; readonly beat: string }[];
    /**
     * The caller's read of the book was cut somewhere (one past a cap): every relation and rank built from it is
     * truncated, so an absence over it reads UNKNOWN (TRUNCATED), never FALSE.
     */
    readonly truncated?: boolean;
}

export type BookInputResult = { readonly ok: true; readonly input: EvaluationInput } | { readonly ok: false; readonly problems: readonly ShapeProblem[] };

/** The bible's relation-type identifier shape (`IDENTIFIER_PATTERN` in `src/lib/bible/kinds.ts`). */
const RELATION_TYPE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

const PLACE_DEPTH_MAX = 3;

export function bookProblems(b: BookStructure): ShapeProblem[] {
    return buildBook(b).problems;
}

/** The engine's input for a book (every relation CLOSED), or every problem with it. */
export function bookInput(b: BookStructure): BookInputResult {
    const built = buildBook(b);
    if (built.problems.length > 0) return { ok: false, problems: built.problems };
    return { ok: true, input: built.input! };
}

function buildBook(b: BookStructure): { problems: ShapeProblem[]; input: EvaluationInput | null } {
    const problems: ShapeProblem[] = [];
    const elementIndex = keyed(b.elements, 'elements', problems);
    const beats = new Set<string>();
    const beatRanks: { key: string; rank: string; i: number }[] = [];
    b.elements.forEach((e, i) => {
        const path = `elements[${i}]`;
        if (!isShippedKind(e.kind)) {
            problems.push({ code: 'UNKNOWN_KIND', path: `${path}.kind` });
            return;
        }
        if (e.kind === 'PLOT_BEAT' && elementIndex.get(e.key) === i) beats.add(e.key);
        if (e.orderRank === undefined || e.orderRank === null) return;
        if (!isOrderedKind(e.kind)) problems.push({ code: 'RANK_ON_UNORDERED_KIND', path: `${path}.orderRank` });
        else if (!isRank(e.orderRank)) problems.push({ code: 'BAD_RANK', path: `${path}.orderRank` });
        else if (e.kind === 'PLOT_BEAT') beatRanks.push({ key: e.key, rank: e.orderRank, i });
    });
    // D25: a rank is unique within a book and kind; two beats on one rank have no order.
    beatRanks.sort((x, y) => compareRanks(x.rank, y.rank) || x.i - y.i);
    beatRanks.forEach((r, j) => {
        if (j > 0 && compareRanks(beatRanks[j - 1].rank, r.rank) === 0) problems.push({ code: 'RANK_DUPLICATE', path: `elements[${r.i}].orderRank` });
    });

    const element = (key: string, path: string) => {
        if (typeof key !== 'string' || !elementIndex.has(key)) problems.push({ code: 'UNKNOWN_ELEMENT', path });
    };
    keyed(b.relations, 'relations', problems);
    b.relations.forEach((r, i) => {
        if (typeof r.type !== 'string' || !RELATION_TYPE.test(r.type)) problems.push({ code: 'BAD_RELATION_TYPE', path: `relations[${i}].type` });
        element(r.a, `relations[${i}].a`);
        element(r.b, `relations[${i}].b`);
    });

    const sceneIndex = keyed(b.scenes, 'scenes', problems);
    const placed: { key: string; place: readonly string[]; i: number }[] = [];
    b.scenes.forEach((s, i) => {
        const ok = Array.isArray(s.place) && s.place.length >= 1 && s.place.length <= PLACE_DEPTH_MAX && s.place.every(isRank);
        if (!ok) problems.push({ code: 'BAD_PLACE', path: `scenes[${i}].place` });
        else if (sceneIndex.get(s.key) === i) placed.push({ key: s.key, place: s.place, i });
    });
    placed.sort((x, y) => comparePlaceRanks(x.place, y.place) || x.i - y.i);
    placed.forEach((s, j) => {
        if (j > 0 && comparePlaceRanks(placed[j - 1].place, s.place) === 0) problems.push({ code: 'PLACE_DUPLICATE', path: `scenes[${s.i}].place` });
    });
    const sceneOrder = new Map(placed.map((s, j) => [s.key, j]));

    const links = new Set<string>();
    b.beatScenes.forEach((l, i) => {
        if (!beats.has(l.beat)) problems.push({ code: elementIndex.has(l.beat) ? 'NOT_A_BEAT' : 'UNKNOWN_ELEMENT', path: `beatScenes[${i}].beat` });
        if (!sceneIndex.has(l.scene)) problems.push({ code: 'UNKNOWN_SCENE', path: `beatScenes[${i}].scene` });
        const link = `${l.beat} ${l.scene}`;
        if (links.has(link)) problems.push({ code: 'LINK_REPEATED', path: `beatScenes[${i}]` });
        links.add(link);
    });

    const roles = b.bindings.map((x) => ({ key: x.role }));
    keyed(roles, 'bindings', problems);
    b.bindings.forEach((x, i) => element(x.element, `bindings[${i}].element`));
    const steps = b.realized.map((x) => ({ key: x.step }));
    keyed(steps, 'realized', problems);
    b.realized.forEach((x, i) => {
        if (!beats.has(x.beat)) problems.push({ code: elementIndex.has(x.beat) ? 'NOT_A_BEAT' : 'UNKNOWN_ELEMENT', path: `realized[${i}].beat` });
    });

    if (problems.length > 0) return { problems: sortProblems(problems), input: null };

    // BeatRank: placed beats sorted by their D25 ranks into 0..N−1.
    const beatRank = beatRanks.map((r, j) => ({ key: r.key, rank: j }));
    // SceneRank: each beat's first linked scene in manuscript order, densely ranked across beats.
    const firstScene = new Map<string, number>();
    for (const l of b.beatScenes) {
        const at = sceneOrder.get(l.scene)!;
        const prior = firstScene.get(l.beat);
        if (prior === undefined || at < prior) firstScene.set(l.beat, at);
    }
    const firsts = [...new Set(firstScene.values())].sort((x, y) => x - y);
    const denseOf = new Map(firsts.map((at, j) => [at, j]));
    const sceneRank = [...firstScene.entries()].sort((x, y) => cmp(x[0], y[0])).map(([key, at]) => ({ key, rank: denseOf.get(at)! }));

    const truncated = b.truncated === true;
    const relation = (tuples: (readonly string[])[]): RelationData => ({ tuples, ...(truncated ? { truncated: true } : {}) });
    const rank = (entries: { key: string; rank: number }[]): RankData => ({ entries, ...(truncated ? { truncated: true } : {}) });
    const input: EvaluationInput = {
        relations: {
            [BOOK_RELATIONS.ELEM]: relation(b.elements.map((e) => [e.key, e.kind])),
            [BOOK_RELATIONS.REL]: relation(b.relations.map((r) => [r.key, r.type])),
            [BOOK_RELATIONS.REL_A]: relation(b.relations.map((r) => [r.key, r.a])),
            [BOOK_RELATIONS.REL_B]: relation(b.relations.map((r) => [r.key, r.b])),
            [BOOK_RELATIONS.BIND]: relation(b.bindings.map((x) => [x.role, x.element])),
            [BOOK_RELATIONS.REALIZE]: relation(b.realized.map((x) => [x.step, x.beat])),
        },
        ranks: { [BOOK_RANKS.BEAT_RANK]: rank(beatRank), [BOOK_RANKS.SCENE_RANK]: rank(sceneRank) },
    };
    return { problems: [], input };
}

function comparePlaceRanks(a: readonly string[], b: readonly string[]): number {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
        const c = compareRanks(a[i], b[i]);
        if (c !== 0) return c;
    }
    return a.length - b.length;
}

/**
 * The program over a book for these rules: the inputs they name, and `Elem` always (the element domain is the whole
 * book's); STORY is BeatRank and TELLING SceneRank.
 */
export function bookProgram(rules: readonly Rule[]): Program {
    return {
        version: 1,
        inputs: namedInputs(rules, BOOK_INPUT_COLUMNS, 'CLOSED', [BOOK_RELATIONS.ELEM]),
        ranks: [
            { name: BOOK_RANKS.BEAT_RANK, domain: BD.ELEMENT, kind: 'CLOSED' },
            { name: BOOK_RANKS.SCENE_RANK, domain: BD.ELEMENT, kind: 'CLOSED' },
        ],
        orders: { STORY: BOOK_RANKS.BEAT_RANK, TELLING: BOOK_RANKS.SCENE_RANK },
        rules: [...rules],
    };
}

// ─── A pattern as a rule ────────────────────────────────────────────────────────────────────────────────────────────

/** A step of a pattern: a move, and the pattern role each slot it binds is filled by. */
export interface PatternStep {
    readonly key: string;
    readonly move: string;
    readonly slots: Readonly<Record<string, string>>;
}

/** A tie between two roles, optionally stated at one of the pattern's steps. */
export interface PatternTie {
    readonly tie: string;
    readonly a: string;
    readonly b: string;
    readonly at?: string;
}

/** A frame the pattern names, with the roles that tell it and (optionally) hear it. */
export interface PatternFrame {
    readonly key: string;
    readonly teller?: string;
    readonly listener?: string;
}

/** What a NOT or NOT_BETWEEN asks to be absent: a move and the roles its slots name (no key of its own). */
export interface PatternInnerStep {
    readonly move: string;
    readonly slots: Readonly<Record<string, string>>;
}

export type PatternConstraint =
    /** `a` comes before (after) `b`, two steps, in the order named (D64). */
    | { readonly kind: 'BEFORE' | 'AFTER'; readonly a: string; readonly b: string; readonly order: OrderScale }
    /** Two roles played by different entities (one entity). */
    | { readonly kind: 'DISTINCT' | 'SAME'; readonly a: string; readonly b: string }
    /** A step, or a frame, told inside a frame. */
    | { readonly kind: 'INSIDE'; readonly item: string; readonly frame: string }
    /** No such steps and ties (FINDINGS only). */
    | { readonly kind: 'NOT'; readonly steps?: readonly PatternInnerStep[]; readonly ties?: readonly Omit<PatternTie, 'at'>[] }
    /** No occurrence of `step` strictly between two steps in the telling order (FINDINGS only). */
    | { readonly kind: 'NOT_BETWEEN'; readonly start: string; readonly end: string; readonly order: OrderScale; readonly step: PatternInnerStep };

export interface PatternDef {
    /** The head's name: an upper-camel identifier no input of a work bears. */
    readonly name: string;
    /** The head's columns, in order: every role the pattern names. */
    readonly roles: readonly string[];
    readonly steps: readonly PatternStep[];
    readonly ties?: readonly PatternTie[];
    readonly frames?: readonly PatternFrame[];
    readonly constraints?: readonly PatternConstraint[];
}

/** MATCH: a pattern, positive atoms and comparisons only. FINDINGS: a query that reports findings, which may negate (8.7). */
export type PatternPurpose = 'MATCH' | 'FINDINGS';

export type PatternProblemCode =
    | 'PATTERN_NAME'
    | 'BAD_NAME'
    | 'DUPLICATE_NAME'
    | 'NO_ROLES'
    | 'NO_STEPS'
    | 'HEAD_TOO_WIDE'
    | 'UNKNOWN_MOVE'
    | 'UNKNOWN_SLOT'
    | 'UNKNOWN_TIE'
    | 'UNDECLARED_ROLE'
    | 'ROLE_UNBOUND'
    | 'ROLE_KINDS_DISJOINT'
    | 'UNKNOWN_STEP'
    | 'UNKNOWN_FRAME'
    | 'SAME_STEP'
    | 'SAME_ROLE'
    | 'TIE_SELF'
    | 'NEGATION_ONLY_IN_FINDINGS'
    | 'EMPTY_NOT'
    | 'BETWEEN_NEEDS_TELLING';

export interface PatternProblem {
    readonly code: PatternProblemCode;
    readonly path: string;
}

export type PatternRuleResult = { readonly ok: true; readonly rule: Rule } | { readonly ok: false; readonly problems: readonly PatternProblem[] };

const PATTERN_NAME = /^[A-Z][A-Za-z0-9]{0,47}$/;
const PART_NAME = /^[a-z][a-z0-9_]{0,31}$/;

/** The rule variable a pattern role becomes (its head column and every slot it fills). */
export function roleVar(role: string): string {
    return `r_${role}`;
}
/** The rule variable a pattern step becomes: the occurrence that plays it, named in a witness. */
export function stepVar(step: string): string {
    return `s_${step}`;
}
/** The rule variable a pattern frame becomes. */
export function frameVar(frame: string): string {
    return `f_${frame}`;
}

const atom = (rel: string, ...args: Term[]): Extract<InnerItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args });
const v = (name: string): Term => ({ var: name });
const c = (key: string): Term => ({ const: key });

/** A pattern as one engine rule over a work, or every problem with it. */
export function patternRule(def: PatternDef, purpose: PatternPurpose = 'MATCH'): PatternRuleResult {
    const problems: PatternProblem[] = [];
    const ties = def.ties ?? [];
    const frames = def.frames ?? [];
    const constraints = def.constraints ?? [];

    if (!PATTERN_NAME.test(def.name) || Object.prototype.hasOwnProperty.call(WORK_INPUT_COLUMNS, def.name)) problems.push({ code: 'PATTERN_NAME', path: 'name' });
    if (def.roles.length === 0) problems.push({ code: 'NO_ROLES', path: 'roles' });
    if (def.roles.length > TL_HEAD_ARITY_MAX) problems.push({ code: 'HEAD_TOO_WIDE', path: 'roles' });
    if (def.steps.length === 0) problems.push({ code: 'NO_STEPS', path: 'steps' });

    const roles = new Set<string>();
    def.roles.forEach((r, i) => {
        if (!PART_NAME.test(r)) problems.push({ code: 'BAD_NAME', path: `roles[${i}]` });
        else if (roles.has(r)) problems.push({ code: 'DUPLICATE_NAME', path: `roles[${i}]` });
        roles.add(r);
    });
    // Steps and frames share one namespace, so INSIDE's item names one or the other.
    const stepKeys = new Set<string>();
    const frameKeys = new Set<string>();
    const part = (key: string, path: string, into: Set<string>) => {
        if (!PART_NAME.test(key)) problems.push({ code: 'BAD_NAME', path });
        else if (stepKeys.has(key) || frameKeys.has(key)) problems.push({ code: 'DUPLICATE_NAME', path });
        into.add(key);
    };
    def.steps.forEach((s, i) => part(s.key, `steps[${i}].key`, stepKeys));
    frames.forEach((f, i) => part(f.key, `frames[${i}].key`, frameKeys));

    /** The kinds each role may be, narrowed by every positive use: a slot by the kinds it takes (`kindsSlotTakes`), a tie end by its own list. */
    const kinds = new Map<string, Set<RoleKind>>();
    const bound = new Set<string>();
    const noteRole = (role: string, admitted: readonly RoleKind[], path: string, positive: boolean) => {
        if (!roles.has(role)) {
            problems.push({ code: 'UNDECLARED_ROLE', path });
            return;
        }
        if (!positive) return;
        bound.add(role);
        const prior = kinds.get(role);
        kinds.set(role, new Set(prior === undefined ? admitted : admitted.filter((k) => prior.has(k))));
    };
    const slotsOf = (move: string, slots: Readonly<Record<string, string>>, path: string, positive: boolean): [MoveSlot, string][] => {
        if (!isMoveCode(move)) {
            problems.push({ code: 'UNKNOWN_MOVE', path: `${path}.move` });
            return [];
        }
        const out: [MoveSlot, string][] = [];
        const named = Object.keys(slots);
        for (const key of named.sort(cmp)) {
            if (!moveByCode(move).slots.some((s) => s.key === key)) problems.push({ code: 'UNKNOWN_SLOT', path: `${path}.slots.${key}` });
        }
        // In the move's own slot order, so the body (and so the witness's variable order) is fixed by the vocabulary.
        for (const slot of moveByCode(move).slots) {
            if (!Object.prototype.hasOwnProperty.call(slots, slot.key)) continue;
            noteRole(slots[slot.key], kindsSlotTakes(slot), `${path}.slots.${slot.key}`, positive);
            out.push([slot, slots[slot.key]]);
        }
        return out;
    };
    const tieEnds = (t: Omit<PatternTie, 'at'>, path: string, positive: boolean): boolean => {
        if (!isTieCode(t.tie)) {
            problems.push({ code: 'UNKNOWN_TIE', path: `${path}.tie` });
            return false;
        }
        const tie = tieByCode(t.tie);
        if (t.a === t.b) problems.push({ code: 'TIE_SELF', path: `${path}.b` });
        noteRole(t.a, tie.endA, `${path}.a`, positive);
        noteRole(t.b, tie.endB, `${path}.b`, positive);
        return tie.symmetric;
    };

    const body: BodyItem[] = [];
    def.steps.forEach((s, i) => {
        const fills = slotsOf(s.move, s.slots, `steps[${i}]`, true);
        body.push(atom(WORK_RELATIONS.OCC, v(stepVar(s.key)), c(s.move)));
        for (const [slot, role] of fills) body.push(atom(argRelation(slot.key), v(stepVar(s.key)), v(roleVar(role))));
    });
    ties.forEach((t, i) => {
        const path = `ties[${i}]`;
        const symmetric = tieEnds(t, path, true);
        const tv = `t_${i}`;
        body.push(atom(WORK_RELATIONS.TIE, v(tv), c(t.tie)), atom(WORK_RELATIONS.TIE_A, v(tv), v(roleVar(t.a))), atom(WORK_RELATIONS.TIE_B, v(tv), v(roleVar(t.b))));
        if (symmetric) body.push({ kind: 'DISTINCT', a: roleVar(t.a), b: roleVar(t.b) });
        if (t.at !== undefined) {
            if (!stepKeys.has(t.at)) problems.push({ code: 'UNKNOWN_STEP', path: `${path}.at` });
            body.push(atom(WORK_RELATIONS.TIE_AT, v(tv), v(stepVar(t.at))));
        }
    });
    frames.forEach((f, i) => {
        const path = `frames[${i}]`;
        if (f.teller !== undefined) noteRole(f.teller, kindsSlotTakes(TELLER_SLOT), `${path}.teller`, true);
        body.push(atom(WORK_RELATIONS.FRAME, v(frameVar(f.key)), v(f.teller !== undefined ? roleVar(f.teller) : `x_${f.key}_teller`)));
        if (f.listener !== undefined) {
            noteRole(f.listener, kindsSlotTakes(LISTENER_SLOT), `${path}.listener`, true);
            body.push(atom(WORK_RELATIONS.FRAME_LISTENER, v(frameVar(f.key)), v(roleVar(f.listener))));
        }
    });

    let inner = 0;
    /** An absent step's atoms, over a variable of its own (`q_<n>`); its slots name roles the rest of the rule binds. */
    const innerStep = (s: PatternInnerStep, path: string): { q: string; items: InnerItem[] } => {
        const q = `q_${inner++}`;
        const fills = slotsOf(s.move, s.slots, path, false);
        return { q, items: [atom(WORK_RELATIONS.OCC, v(q), c(s.move)), ...fills.map(([slot, role]) => atom(argRelation(slot.key), v(q), v(roleVar(role))))] };
    };
    const step = (key: string, path: string): string => {
        if (!stepKeys.has(key)) problems.push({ code: 'UNKNOWN_STEP', path });
        return stepVar(key);
    };
    const role = (key: string, path: string): string => {
        if (!roles.has(key)) problems.push({ code: 'UNDECLARED_ROLE', path });
        return roleVar(key);
    };
    constraints.forEach((k, i) => {
        const path = `constraints[${i}]`;
        switch (k.kind) {
            case 'BEFORE':
            case 'AFTER': {
                if (k.a === k.b) problems.push({ code: 'SAME_STEP', path: `${path}.b` });
                const a = step(k.a, `${path}.a`);
                const b = step(k.b, `${path}.b`);
                if (k.order === 'TELLING') body.push({ kind: k.kind, a, b, order: 'TELLING' });
                // A work's story order is only the pairs it cites: their transitive closure, never a telling rank.
                else body.push({ kind: 'CLOSURE', rel: WORK_RELATIONS.STORY_BEFORE, from: k.kind === 'BEFORE' ? a : b, to: k.kind === 'BEFORE' ? b : a });
                break;
            }
            case 'DISTINCT':
            case 'SAME':
                if (k.a === k.b) problems.push({ code: 'SAME_ROLE', path: `${path}.b` });
                body.push({ kind: k.kind, a: role(k.a, `${path}.a`), b: role(k.b, `${path}.b`) });
                break;
            case 'INSIDE': {
                if (!frameKeys.has(k.frame)) problems.push({ code: 'UNKNOWN_FRAME', path: `${path}.frame` });
                let item = stepVar(k.item);
                if (frameKeys.has(k.item)) item = frameVar(k.item);
                else if (!stepKeys.has(k.item)) problems.push({ code: 'UNKNOWN_STEP', path: `${path}.item` });
                if (k.item === k.frame) problems.push({ code: 'SAME_STEP', path: `${path}.frame` });
                body.push({ kind: 'INSIDE', item, frame: frameVar(k.frame) });
                break;
            }
            case 'NOT': {
                if (purpose !== 'FINDINGS') problems.push({ code: 'NEGATION_ONLY_IN_FINDINGS', path });
                const items: InnerItem[] = [];
                (k.steps ?? []).forEach((s, j) => items.push(...innerStep(s, `${path}.steps[${j}]`).items));
                (k.ties ?? []).forEach((t, j) => {
                    const symmetric = tieEnds(t, `${path}.ties[${j}]`, false);
                    const u = `u_${inner++}`;
                    items.push(atom(WORK_RELATIONS.TIE, v(u), c(t.tie)), atom(WORK_RELATIONS.TIE_A, v(u), v(roleVar(t.a))), atom(WORK_RELATIONS.TIE_B, v(u), v(roleVar(t.b))));
                    if (symmetric) items.push({ kind: 'DISTINCT', a: roleVar(t.a), b: roleVar(t.b) });
                });
                if (items.length === 0) problems.push({ code: 'EMPTY_NOT', path });
                else body.push({ kind: 'NOT', items });
                break;
            }
            case 'NOT_BETWEEN': {
                if (purpose !== 'FINDINGS') problems.push({ code: 'NEGATION_ONLY_IN_FINDINGS', path });
                // A work has no story rank, so "between" can only be read in the telling order.
                if (k.order !== 'TELLING') problems.push({ code: 'BETWEEN_NEEDS_TELLING', path: `${path}.order` });
                if (k.start === k.end) problems.push({ code: 'SAME_STEP', path: `${path}.end` });
                const start = step(k.start, `${path}.start`);
                const end = step(k.end, `${path}.end`);
                const { q, items } = innerStep(k.step, `${path}.step`);
                body.push({ kind: 'NOT_BETWEEN', start, end, order: 'TELLING', between: q, items });
                break;
            }
        }
    });

    def.roles.forEach((r, i) => {
        if (!roles.has(r) || !PART_NAME.test(r)) return;
        if (!bound.has(r)) problems.push({ code: 'ROLE_UNBOUND', path: `roles[${i}]` });
        else if (kinds.get(r)!.size === 0) problems.push({ code: 'ROLE_KINDS_DISJOINT', path: `roles[${i}]` });
    });

    if (problems.length > 0) return { ok: false, problems: problems.sort((a, b) => cmp(a.path, b.path) || cmp(a.code, b.code)) };
    return { ok: true, rule: { head: { rel: def.name, args: def.roles.map(roleVar) }, body } };
}

/** The program over a work for a set of patterns, or every problem with them (each path prefixed by its pattern). */
export function patternProgram(defs: readonly PatternDef[], purpose: PatternPurpose = 'MATCH'): { readonly ok: true; readonly program: Program } | { readonly ok: false; readonly problems: readonly PatternProblem[] } {
    const rules: Rule[] = [];
    const problems: PatternProblem[] = [];
    defs.forEach((def, i) => {
        const r = patternRule(def, purpose);
        if (r.ok) rules.push(r.rule);
        else problems.push(...r.problems.map((p) => ({ code: p.code, path: `patterns[${i}].${p.path}` })));
    });
    if (problems.length > 0) return { ok: false, problems };
    return { ok: true, program: workProgram(rules) };
}
