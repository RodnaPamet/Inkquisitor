/**
 * THE GAME INPUT SHAPE (Phase 17.1; D81): what the logic engine (`src/lib/tensor-logic/`, unchanged) is given to reason
 * over when a game is studied, how a game pattern becomes one of its rules, and how its answer is read. A sibling of the
 * story shape (`src/lib/patterns/input-shape.ts`), written over the game vocabulary (`./vocabulary.ts`) alone. It asks
 * no new mechanic of the engine: every item below is one the engine already has.
 *
 * Occurrences are REIFIED, so every input relation has arity at most 2. Every code in a tuple is a STORED code
 * (`game:EARN`, `game:PLACE`), and a dissection states its codes in that form: a bare one is not ours.
 *
 *   Occ[o, move]           the occurrence and its move
 *   Arg_<slot>[o, e]       one relation per slot key the vocabulary names (`GAME_SLOT_KEYS`)
 *   Part[o, p]             the part of the game (an area, a system, a menu) the occurrence was met in
 *   Kind[e, kind]          each thing's role kind
 *   Tie[t, tie]            a tie and its code; TieA[t, e] and TieB[t, e] its ends; TieAt[t, o] where it was seen. A
 *                          SYMMETRIC tie's ends are rows of both TieA and TieB, and a rule that reads one is given
 *                          DISTINCT beside it
 *   Span[s]                a stretch of the run (a visit, a fight, a lesson); SpanOf[s, e] what it is of
 *   FixedBefore[o, o2]     o comes before o2 for EVERY player, ONLY where the dissection names the lock that shows it
 *   ranks:  Pos[o]         the dense rank of an occurrence's place in the captured run
 *           SpanStart[s], SpanEnd[s]   where a span opens and closes, on the same scale
 *
 * TWO ORDERS, NEVER MIXED (`GAME_ORDERS`).
 *   CAPTURED  this player's run: the sessions in the order they were played, then the offset within one. It is the
 *             engine's TELLING order, read from `Pos`. An occurrence known from somewhere else than the run (a manual's
 *             page) has no place in it, so a comparison over it is UNKNOWN (UNRANKED), never guessed.
 *   FIXED     the order the game holds everyone to. A study has NO fixed rank: its only fixed order is the pairs it
 *             cites, each naming the occurrence of a LOCK that shows it (`GAME_LOCK_MOVES`: the way was opened, or was
 *             barred; FIXED_NEEDS_A_LOCK otherwise). The lock must be ABOUT the pair: it says "this way needs that"
 *             (a lock that names no need shows no order, LOCK_NAMES_NO_NEED), `before` is an occurrence that has to do
 *             with what is needed and `after` one that has to do with the way, each by a slot it fills, and neither is
 *             a barring (FIXED_PAIR_NOT_OF_THE_LOCK). So a lock seen somewhere fixes nothing elsewhere. This is a check
 *             of shape: that the evidence truly shows the lock is for whoever reviews the claim. A FIXED constraint is
 *             read as the transitive closure of `FixedBefore` and nothing else. No captured rank ever feeds it: an
 *             order seen once is never fixed, however often the run shows it. Where NO lock is cited there is nothing
 *             to judge a FIXED constraint by, and a pattern that needs one reads NOT_ASSESSED (`gameFinding`), never
 *             "not found" and never FALSE: in a recorded study and in the author's own complete table alike.
 *
 * LEADS_BACK_TO is the engine's CLOSURE over one derived head. "This turns into that" is not stated by a dissection: it
 * is DERIVED from every occurrence that fills both `takes` and `gives` (`TURNS_INTO_RULE`), whatever its move, and
 * LEADS_BACK_TO(from, to) is "to is reached from from by one or more such steps". With one role at both ends it is a
 * loop, and the witness carries the path.
 *
 * COVERAGE. The author lists the parts of the game they know of; each is READ or CUT (`GAME_PART_STATES`). Every
 * relation of a RECORDED study is EXTRACTED and carries that list as its coverage, so an absence is NOT_FOUND only when
 * every listed part was read, UNKNOWN naming the parts that were not (`gameFinding`'s `parts`), and UNKNOWN with no part
 * listed at all (rule 6). A "not" over a recorded study never makes a TRUE: "earned and never spent" is at best "no way
 * to spend it was found". A page words an absence as "No X was found in what you recorded and reviewed", and only for
 * NOT_FOUND (`absenceMayBeWorded`).
 *
 * THE AUTHOR'S OWN GAME may be entered as a complete table (`basis: 'OWN_TABLE'`): every relation is then CLOSED, so an
 * absence is FALSE and a "not" may be TRUE. A table is complete by the author's own statement, so a CUT part in one is
 * refused (OWN_TABLE_PART_CUT).
 *
 * VALIDATION. `gameInput` checks what it is given against the vocabulary and refuses with EVERY problem at once, each a
 * code with the path it was found at; nothing is built from a refused input. A slot is checked against the kinds its
 * move ACCEPTS, never against the reviewed role-kinds table, which is about what a role may be bound to in the
 * author's own bible.
 *
 * A key is an id or a code, never a name: the thing's name, like every word of a studied game, stays in the evidence
 * room (17.1's second part) and never reaches a tuple, a witness or a log.
 *
 * Client-safe: pure functions over plain data.
 */
import {
    compile,
    evaluate,
    answer,
    holds,
    type BodyItem,
    type CompileRefusal,
    type Coverage,
    type EvaluateOptions,
    type Evaluation,
    type EvaluationInput,
    type InnerItem,
    type InputDecl,
    type Program,
    type RankData,
    type RelationData,
    type RelationStatus,
    type Rule,
    type Term,
    type UnknownReason,
    type Witness,
} from '@/lib/tensor-logic';
import { TL_HEAD_ARITY_MAX } from '@/lib/tensor-logic/constants';
import {
    GAME_LOCK_MOVES,
    GAME_MOVES,
    GAME_PART_STATES,
    GAME_SLOT_BARS,
    GAME_SLOT_GIVES,
    GAME_SLOT_NEEDS,
    GAME_SLOT_OPENS,
    GAME_SLOT_TAKES,
    gameMoveOf,
    gameRoleKindOf,
    gameTieOf,
    type GameMoveSlot,
    type GameOrder,
    type GamePartState,
    type GameRoleKind,
} from './vocabulary';

// ─── Names ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export const GAME_RELATIONS = {
    OCC: 'Occ',
    PART: 'Part',
    KIND: 'Kind',
    TIE: 'Tie',
    TIE_A: 'TieA',
    TIE_B: 'TieB',
    TIE_AT: 'TieAt',
    SPAN: 'Span',
    SPAN_OF: 'SpanOf',
    FIXED_BEFORE: 'FixedBefore',
} as const;

export const GAME_RANKS = { POS: 'Pos', SPAN_START: 'SpanStart', SPAN_END: 'SpanEnd' } as const;

/** The one derived head the shape adds by itself: `TurnsInto[a, b]`, from an occurrence that takes a and gives b. */
export const GAME_TURNS_INTO = 'TurnsInto';

const ARG_PREFIX = 'Arg_';

/** The relation holding one slot's fillers. */
export function gameArgRelation(slot: string): string {
    return `${ARG_PREFIX}${slot}`;
}

function cmp(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** Every slot key the vocabulary names, sorted; each is one `Arg_<slot>` relation. */
export const GAME_SLOT_KEYS: readonly string[] = [...new Set(GAME_MOVES.flatMap((m) => m.slots.map((s) => s.key)))].sort(cmp);

/** What a span of the run may be of. */
export const GAME_SPAN_OF_KINDS: readonly GameRoleKind[] = ['PLACE', 'OPPONENT', 'HELPER', 'GOAL', 'SKILL', 'RULE', 'SCREEN'];

/** What can be taken and given, and so what a LEADS_BACK_TO runs between. */
const HOLDABLE: readonly GameRoleKind[] = ['RESOURCE', 'ITEM', 'ABILITY'];

const D = { OCC: 'occ', MOVE: 'move', PART: 'part', ENTITY: 'entity', KIND: 'kind', TIE: 'tie', TIE_CODE: 'tieCode', SPAN: 'span' } as const;

/** Every input a game program may declare, by name: its columns' domains. */
export const GAME_INPUT_COLUMNS: Readonly<Record<string, readonly [string] | readonly [string, string]>> = Object.freeze({
    [GAME_RELATIONS.OCC]: [D.OCC, D.MOVE],
    [GAME_RELATIONS.PART]: [D.OCC, D.PART],
    [GAME_RELATIONS.KIND]: [D.ENTITY, D.KIND],
    [GAME_RELATIONS.TIE]: [D.TIE, D.TIE_CODE],
    [GAME_RELATIONS.TIE_A]: [D.TIE, D.ENTITY],
    [GAME_RELATIONS.TIE_B]: [D.TIE, D.ENTITY],
    [GAME_RELATIONS.TIE_AT]: [D.TIE, D.OCC],
    [GAME_RELATIONS.SPAN]: [D.SPAN],
    [GAME_RELATIONS.SPAN_OF]: [D.SPAN, D.ENTITY],
    [GAME_RELATIONS.FIXED_BEFORE]: [D.OCC, D.OCC],
    ...Object.fromEntries(GAME_SLOT_KEYS.map((slot) => [gameArgRelation(slot), [D.OCC, D.ENTITY] as const])),
});

const atom = (rel: string, ...args: Term[]): Extract<InnerItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args });
const v = (name: string): Term => ({ var: name });
const c = (key: string): Term => ({ const: key });

/** "a turns into b": some occurrence takes a and gives b. */
export const TURNS_INTO_RULE: Rule = Object.freeze({
    head: { rel: GAME_TURNS_INTO, args: ['a', 'b'] },
    body: [atom(gameArgRelation(GAME_SLOT_TAKES), v('o'), v('a')), atom(gameArgRelation(GAME_SLOT_GIVES), v('o'), v('b'))],
});

// ─── Problems ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type GameShapeProblemCode =
    | 'BAD_KEY'
    | 'DUPLICATE_KEY'
    | 'BAD_BASIS'
    | 'BAD_PART_STATE'
    | 'OWN_TABLE_PART_CUT'
    | 'PART_REQUIRED'
    | 'UNKNOWN_PART'
    | 'UNKNOWN_SESSION'
    | 'BAD_OFFSET'
    | 'UNKNOWN_KIND'
    | 'UNKNOWN_MOVE'
    | 'UNKNOWN_SLOT'
    | 'SLOT_REQUIRED'
    | 'UNKNOWN_ENTITY'
    | 'KIND_NOT_ACCEPTED'
    | 'SAME_TAKES_AND_GIVES'
    | 'UNKNOWN_TIE'
    | 'TIE_END_KIND'
    | 'TIE_SELF'
    | 'UNKNOWN_OCCURRENCE'
    | 'SPAN_OF_KIND'
    | 'SPAN_INVERTED'
    | 'FIXED_ORDER_SELF'
    | 'FIXED_ORDER_REPEATED'
    | 'FIXED_ORDER_CYCLE'
    | 'FIXED_NEEDS_A_LOCK'
    | 'LOCK_NAMES_NO_NEED'
    | 'FIXED_PAIR_NOT_OF_THE_LOCK';

export interface GameShapeProblem {
    readonly code: GameShapeProblemCode;
    /** Where it was found, as `list[index].member`; keys and codes only. */
    readonly path: string;
}

/** A stable key: an id or a code. Never a name: a key is a witness's name and reaches logs as one. */
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function isKey(value: unknown): value is string {
    return typeof value === 'string' && KEY_PATTERN.test(value);
}

function sortProblems<P extends { readonly code: string; readonly path: string }>(problems: P[]): P[] {
    return problems.sort((a, b) => cmp(a.path, b.path) || cmp(a.code, b.code));
}

function keyed<T extends { readonly key: string }>(list: readonly T[], name: string, problems: GameShapeProblem[]): Map<string, number> {
    const index = new Map<string, number>();
    list.forEach((item, i) => {
        if (!isKey(item.key)) problems.push({ code: 'BAD_KEY', path: `${name}[${i}].key` });
        else if (index.has(item.key)) problems.push({ code: 'DUPLICATE_KEY', path: `${name}[${i}].key` });
        else index.set(item.key, i);
    });
    return index;
}

// ─── A dissection ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A place in the captured run: one of its sessions, and an offset within it (a millisecond, a note's number). */
export interface CapturedPlace {
    readonly session: string;
    readonly offset: number;
}

/** What the facts rest on: a study of what was RECORDED and reviewed, or the author's OWN game entered as a complete table. */
export const GAME_BASES = ['RECORDED', 'OWN_TABLE'] as const;
export type GameBasis = (typeof GAME_BASES)[number];

/** A game's facts, as they arrive (strings, validated here). Every code is a stored one (`game:EARN`). */
export interface GameDissection {
    readonly basis: string;
    /** The parts of the game the author knows of, each READ or CUT. The list is the author's claim. */
    readonly parts: readonly { readonly key: string; readonly state: string }[];
    /** The run's sessions, in the order they were played. */
    readonly sessions: readonly string[];
    readonly entities: readonly { readonly key: string; readonly kind: string }[];
    readonly occurrences: readonly {
        readonly key: string;
        readonly move: string;
        /** The part it was met in. Required in a RECORDED study. */
        readonly part?: string;
        /** Where in the run, when it was seen there. */
        readonly at?: CapturedPlace;
        /** Slot key → entity key; a slot left out is unfilled. */
        readonly args: Readonly<Record<string, string>>;
    }[];
    readonly ties: readonly { readonly key: string; readonly tie: string; readonly a: string; readonly b: string; readonly at?: string }[];
    readonly spans: readonly { readonly key: string; readonly of?: string; readonly opens: CapturedPlace; readonly closes: CapturedPlace }[];
    /** Only where evidence shows a lock: `before` comes before `after` for every player, and `lock` is the occurrence that shows it. */
    readonly fixedOrder: readonly { readonly before: string; readonly after: string; readonly lock: string }[];
    /** The caller's read was cut: every relation built from it is truncated. */
    readonly truncated?: boolean;
}

export type GameInputResult =
    | { readonly ok: true; readonly input: EvaluationInput; readonly status: RelationStatus; readonly fixedPairs: number }
    | { readonly ok: false; readonly problems: readonly GameShapeProblem[] };

function isPartState(value: unknown): value is GamePartState {
    return typeof value === 'string' && (GAME_PART_STATES as readonly string[]).includes(value);
}

/** Every problem with a dissection, sorted by path; empty when `gameInput` would build it. */
export function gameInputProblems(d: GameDissection): GameShapeProblem[] {
    return build(d).problems;
}

/** The engine's input for a game, or every problem with its dissection. */
export function gameInput(d: GameDissection): GameInputResult {
    const built = build(d);
    if (built.problems.length > 0 || built.input === null) return { ok: false, problems: built.problems };
    return { ok: true, input: built.input, status: built.status, fixedPairs: d.fixedOrder.length };
}

function build(d: GameDissection): { problems: GameShapeProblem[]; input: EvaluationInput | null; status: RelationStatus } {
    const problems: GameShapeProblem[] = [];
    const own = d.basis === 'OWN_TABLE';
    if (!(GAME_BASES as readonly string[]).includes(d.basis)) problems.push({ code: 'BAD_BASIS', path: 'basis' });

    const partIndex = keyed(d.parts, 'parts', problems);
    d.parts.forEach((p, i) => {
        if (!isPartState(p.state)) problems.push({ code: 'BAD_PART_STATE', path: `parts[${i}].state` });
        else if (own && p.state !== 'READ') problems.push({ code: 'OWN_TABLE_PART_CUT', path: `parts[${i}].state` });
    });
    const sessionIndex = new Map<string, number>();
    d.sessions.forEach((key, i) => {
        if (!isKey(key)) problems.push({ code: 'BAD_KEY', path: `sessions[${i}]` });
        else if (sessionIndex.has(key)) problems.push({ code: 'DUPLICATE_KEY', path: `sessions[${i}]` });
        else sessionIndex.set(key, i);
    });
    const entityIndex = keyed(d.entities, 'entities', problems);
    const kindOf = new Map<string, GameRoleKind>();
    d.entities.forEach((e, i) => {
        const kind = gameRoleKindOf(e.kind);
        if (kind === null) problems.push({ code: 'UNKNOWN_KIND', path: `entities[${i}].kind` });
        else if (entityIndex.get(e.key) === i) kindOf.set(e.key, kind);
    });
    const occIndex = keyed(d.occurrences, 'occurrences', problems);
    keyed(d.ties, 'ties', problems);
    keyed(d.spans, 'spans', problems);

    const placeOf = (place: CapturedPlace, path: string): readonly [number, number] | null => {
        const s = typeof place?.session === 'string' ? sessionIndex.get(place.session) : undefined;
        if (s === undefined) {
            problems.push({ code: 'UNKNOWN_SESSION', path: `${path}.session` });
            return null;
        }
        if (!Number.isSafeInteger(place.offset) || place.offset < 0) {
            problems.push({ code: 'BAD_OFFSET', path: `${path}.offset` });
            return null;
        }
        return [s, place.offset];
    };

    const entityAs = (key: string, kinds: readonly GameRoleKind[], path: string, kindCode: GameShapeProblemCode): void => {
        if (typeof key !== 'string' || !entityIndex.has(key)) {
            problems.push({ code: 'UNKNOWN_ENTITY', path });
            return;
        }
        const kind = kindOf.get(key);
        // An entity of an unknown kind has its own UNKNOWN_KIND.
        if (kind !== undefined && !kinds.includes(kind)) problems.push({ code: kindCode, path });
    };

    const occPlaces: (readonly [number, number] | null)[] = d.occurrences.map((o, i) => {
        const path = `occurrences[${i}]`;
        const place = o.at === undefined ? null : placeOf(o.at, `${path}.at`);
        if (o.part === undefined) {
            if (!own) problems.push({ code: 'PART_REQUIRED', path: `${path}.part` });
        } else if (!partIndex.has(o.part)) problems.push({ code: 'UNKNOWN_PART', path: `${path}.part` });
        const move = gameMoveOf(o.move);
        if (move === null) {
            problems.push({ code: 'UNKNOWN_MOVE', path: `${path}.move` });
            return place;
        }
        const args = o.args ?? {};
        for (const key of Object.keys(args).sort(cmp)) {
            const slot = move.slots.find((s) => s.key === key);
            if (slot === undefined) problems.push({ code: 'UNKNOWN_SLOT', path: `${path}.args.${key}` });
            else entityAs(args[key]!, slot.accepts, `${path}.args.${key}`, 'KIND_NOT_ACCEPTED');
        }
        for (const slot of move.slots) {
            if (slot.required && !Object.prototype.hasOwnProperty.call(args, slot.key)) problems.push({ code: 'SLOT_REQUIRED', path: `${path}.args.${slot.key}` });
        }
        // An action that gives back what it takes would be a loop of one step, which says nothing.
        if (args[GAME_SLOT_TAKES] !== undefined && args[GAME_SLOT_TAKES] === args[GAME_SLOT_GIVES]) problems.push({ code: 'SAME_TAKES_AND_GIVES', path: `${path}.args.${GAME_SLOT_GIVES}` });
        return place;
    });

    d.ties.forEach((t, i) => {
        const path = `ties[${i}]`;
        const def = gameTieOf(t.tie);
        if (def === null) problems.push({ code: 'UNKNOWN_TIE', path: `${path}.tie` });
        else {
            entityAs(t.a, def.endA, `${path}.a`, 'TIE_END_KIND');
            entityAs(t.b, def.endB, `${path}.b`, 'TIE_END_KIND');
        }
        if (t.a === t.b) problems.push({ code: 'TIE_SELF', path: `${path}.b` });
        if (t.at !== undefined && !occIndex.has(t.at)) problems.push({ code: 'UNKNOWN_OCCURRENCE', path: `${path}.at` });
    });

    const spanPlaces: ({ start: readonly [number, number]; end: readonly [number, number] } | null)[] = d.spans.map((s, i) => {
        const path = `spans[${i}]`;
        if (s.of !== undefined) entityAs(s.of, GAME_SPAN_OF_KINDS, `${path}.of`, 'SPAN_OF_KIND');
        const start = placeOf(s.opens, `${path}.opens`);
        const end = placeOf(s.closes, `${path}.closes`);
        if (start === null || end === null) return null;
        if (comparePlace(start, end) > 0) {
            problems.push({ code: 'SPAN_INVERTED', path: `${path}.closes` });
            return null;
        }
        return { start, end };
    });

    const lockCodes: readonly string[] = GAME_LOCK_MOVES;
    const pairs = new Set<string>();
    const edges: [number, number][] = [];
    d.fixedOrder.forEach((p, i) => {
        const path = `fixedOrder[${i}]`;
        const a = occIndex.get(p.before);
        const b = occIndex.get(p.after);
        if (a === undefined) problems.push({ code: 'UNKNOWN_OCCURRENCE', path: `${path}.before` });
        if (b === undefined) problems.push({ code: 'UNKNOWN_OCCURRENCE', path: `${path}.after` });
        // The order is fixed only by a lock that was seen: the way was opened, or was barred.
        const lock = typeof p.lock === 'string' ? occIndex.get(p.lock) : undefined;
        const lockMove = lock === undefined ? null : gameMoveOf(d.occurrences[lock]!.move);
        if (lock === undefined || lockMove === null || !lockCodes.includes(lockMove.code)) problems.push({ code: 'FIXED_NEEDS_A_LOCK', path: `${path}.lock` });
        else {
            // The lock says "this way needs that". It fixes an order only between something that has to do with what
            // is needed and something that has to do with the way; cited for any other pair it shows nothing.
            const lockArgs = d.occurrences[lock]!.args ?? {};
            const need = filler(lockArgs, GAME_SLOT_NEEDS);
            const way = filler(lockArgs, GAME_SLOT_OPENS) ?? filler(lockArgs, GAME_SLOT_BARS);
            if (need === undefined) problems.push({ code: 'LOCK_NAMES_NO_NEED', path: `${path}.lock` });
            else {
                if (a !== undefined && !concerns(d.occurrences[a]!, need)) problems.push({ code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: `${path}.before` });
                if (b !== undefined && (way === undefined || !concerns(d.occurrences[b]!, way))) problems.push({ code: 'FIXED_PAIR_NOT_OF_THE_LOCK', path: `${path}.after` });
            }
        }
        if (a === undefined || b === undefined) return;
        if (a === b) {
            problems.push({ code: 'FIXED_ORDER_SELF', path: `${path}.after` });
            return;
        }
        const pair = `${a} ${b}`;
        if (pairs.has(pair)) problems.push({ code: 'FIXED_ORDER_REPEATED', path });
        else {
            pairs.add(pair);
            edges.push([a, b]);
        }
    });
    if (edges.length > 0 && hasCycle(d.occurrences.length, edges)) problems.push({ code: 'FIXED_ORDER_CYCLE', path: 'fixedOrder' });

    const status: RelationStatus = own ? 'CLOSED' : 'EXTRACTED';
    if (problems.length > 0) return { problems: sortProblems(problems), input: null, status };

    // ---- The dense captured ranks of every place named.
    const places = [...occPlaces.filter((p): p is readonly [number, number] => p !== null), ...spanPlaces.flatMap((s) => [s!.start, s!.end])];
    const distinct = [...places].sort(comparePlace).filter((p, i, all) => i === 0 || comparePlace(all[i - 1]!, p) !== 0);
    const rankOf = (p: readonly [number, number]): number => {
        let lo = 0;
        let hi = distinct.length - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const order = comparePlace(distinct[mid]!, p);
            if (order === 0) return mid;
            if (order < 0) lo = mid + 1;
            else hi = mid - 1;
        }
        throw new Error('PLACE_OUTSIDE_ITS_RANKING');
    };

    // A recorded study's coverage is the author's list of parts; a complete table carries none (the engine refuses one there).
    const coverage: Coverage | null = own ? null : { units: d.parts.map((p) => ({ key: p.key, state: p.state as GamePartState })) };
    const extra = { ...(coverage === null ? {} : { coverage }), ...(d.truncated === true ? { truncated: true } : {}) };
    const relation = (tuples: (readonly string[])[]): RelationData => ({ tuples, ...extra });
    const rank = (entries: { key: string; rank: number }[]): RankData => ({ entries, ...extra });

    const tuples: Record<string, (readonly string[])[]> = Object.fromEntries(Object.keys(GAME_INPUT_COLUMNS).map((name) => [name, []]));
    const push = (name: string, row: readonly string[]): void => {
        tuples[name]!.push(row);
    };
    const pos: { key: string; rank: number }[] = [];
    d.occurrences.forEach((o, i) => {
        push(GAME_RELATIONS.OCC, [o.key, o.move]);
        if (o.part !== undefined) push(GAME_RELATIONS.PART, [o.key, o.part]);
        const args = o.args ?? {};
        for (const slot of Object.keys(args).sort(cmp)) push(gameArgRelation(slot), [o.key, args[slot]!]);
        const place = occPlaces[i];
        if (place !== null && place !== undefined) pos.push({ key: o.key, rank: rankOf(place) });
    });
    for (const e of d.entities) push(GAME_RELATIONS.KIND, [e.key, e.kind]);
    for (const t of d.ties) {
        push(GAME_RELATIONS.TIE, [t.key, t.tie]);
        const symmetric = gameTieOf(t.tie)?.symmetric === true;
        for (const e of symmetric ? [t.a, t.b] : [t.a]) push(GAME_RELATIONS.TIE_A, [t.key, e]);
        for (const e of symmetric ? [t.a, t.b] : [t.b]) push(GAME_RELATIONS.TIE_B, [t.key, e]);
        if (t.at !== undefined) push(GAME_RELATIONS.TIE_AT, [t.key, t.at]);
    }
    const spanStart: { key: string; rank: number }[] = [];
    const spanEnd: { key: string; rank: number }[] = [];
    d.spans.forEach((s, i) => {
        push(GAME_RELATIONS.SPAN, [s.key]);
        if (s.of !== undefined) push(GAME_RELATIONS.SPAN_OF, [s.key, s.of]);
        spanStart.push({ key: s.key, rank: rankOf(spanPlaces[i]!.start) });
        spanEnd.push({ key: s.key, rank: rankOf(spanPlaces[i]!.end) });
    });
    for (const p of d.fixedOrder) push(GAME_RELATIONS.FIXED_BEFORE, [p.before, p.after]);

    const input: EvaluationInput = {
        relations: Object.fromEntries(Object.entries(tuples).map(([name, rows]) => [name, relation(rows)])),
        ranks: { [GAME_RANKS.POS]: rank(pos), [GAME_RANKS.SPAN_START]: rank(spanStart), [GAME_RANKS.SPAN_END]: rank(spanEnd) },
    };
    return { problems: [], input, status };
}

/** A slot's filler, when the occurrence itself names one. */
function filler(args: Readonly<Record<string, string>>, slot: string): string | undefined {
    return Object.prototype.hasOwnProperty.call(args, slot) && typeof args[slot] === 'string' ? args[slot] : undefined;
}

/**
 * Whether an occurrence has to do with a thing, for a fixed pair: one of its slots is filled by it. Being BARRED is
 * never an end of a fixed pair: it is what happens to the player who came without, and the game holds nobody to it.
 */
function concerns(o: GameDissection['occurrences'][number], entity: string): boolean {
    if (gameMoveOf(o.move)?.code === 'BAR_THE_WAY') return false;
    const args = o.args ?? {};
    return Object.keys(args).some((slot) => filler(args, slot) === entity);
}

function comparePlace(a: readonly [number, number], b: readonly [number, number]): number {
    return a[0] - b[0] || a[1] - b[1];
}

/** Whether a directed graph over 0..n−1 has a cycle (iterative depth-first search, linear in its edges). */
function hasCycle(n: number, edges: readonly (readonly [number, number])[]): boolean {
    const out: number[][] = Array.from({ length: n }, () => []);
    for (const [a, b] of edges) out[a]!.push(b);
    const state = new Uint8Array(n); // 0 unseen, 1 on the path, 2 done
    for (let root = 0; root < n; root++) {
        if (state[root] !== 0 || out[root]!.length === 0) continue;
        const stack: [number, number][] = [[root, 0]];
        state[root] = 1;
        while (stack.length > 0) {
            const top = stack[stack.length - 1]!;
            const next = out[top[0]]![top[1]++];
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

// ─── The program ────────────────────────────────────────────────────────────────────────────────────────────────────

function readsTurnsInto(rules: readonly Rule[]): boolean {
    const names = (item: BodyItem | InnerItem): boolean => {
        if (item.kind === 'ATOM' || item.kind === 'CLOSURE') return item.rel === GAME_TURNS_INTO;
        if (item.kind === 'NOT' || item.kind === 'NOT_BETWEEN') return item.items.some(names);
        return false;
    };
    return rules.some((r) => r.body.some(names));
}

/**
 * The program over a game for these rules: the inputs they name (all of `status`), the captured order and the spans, and
 * `TURNS_INTO_RULE` when a rule reads it. `Occ` and `Kind` are always declared, so the occurrence and entity domains are
 * the whole dissection's. There is no STORY order: a FIXED constraint is a closure over `FixedBefore`, never a rank.
 */
export function gameProgram(rules: readonly Rule[], status: RelationStatus): Program {
    const all = readsTurnsInto(rules) && !rules.some((r) => r.head.rel === GAME_TURNS_INTO) ? [...rules, TURNS_INTO_RULE] : [...rules];
    const heads = new Set(all.map((r) => r.head.rel));
    const named = new Set<string>([GAME_RELATIONS.OCC, GAME_RELATIONS.KIND, GAME_RELATIONS.SPAN]);
    const visit = (item: BodyItem | InnerItem): void => {
        if (item.kind === 'ATOM' || item.kind === 'CLOSURE') named.add(item.rel);
        else if (item.kind === 'NOT' || item.kind === 'NOT_BETWEEN') item.items.forEach(visit);
    };
    for (const rule of all) rule.body.forEach(visit);
    const inputs: InputDecl[] = [...named]
        .filter((name) => !heads.has(name) && Object.prototype.hasOwnProperty.call(GAME_INPUT_COLUMNS, name))
        .sort(cmp)
        .map((name) => ({ name, columns: [...GAME_INPUT_COLUMNS[name]!], kind: status }));
    return {
        version: 1,
        inputs,
        ranks: [
            { name: GAME_RANKS.POS, domain: D.OCC, kind: status },
            { name: GAME_RANKS.SPAN_START, domain: D.SPAN, kind: status },
            { name: GAME_RANKS.SPAN_END, domain: D.SPAN, kind: status },
        ],
        orders: { TELLING: GAME_RANKS.POS },
        frames: { start: GAME_RANKS.SPAN_START, end: GAME_RANKS.SPAN_END, order: 'TELLING' },
        rules: all,
    };
}

// ─── A pattern as a rule ────────────────────────────────────────────────────────────────────────────────────────────

/** A step of a pattern: a move (stored code), and the pattern role each slot it binds is filled by. */
export interface GamePatternStep {
    readonly key: string;
    readonly move: string;
    readonly slots: Readonly<Record<string, string>>;
}

export interface GamePatternTie {
    readonly tie: string;
    readonly a: string;
    readonly b: string;
    readonly at?: string;
}

/** A span the pattern names, with the role it is of. */
export interface GamePatternSpan {
    readonly key: string;
    readonly of?: string;
}

export interface GamePatternInnerStep {
    readonly move: string;
    readonly slots: Readonly<Record<string, string>>;
}

export type GamePatternConstraint =
    /** `a` comes before (after) `b`, two steps, in the order named. */
    | { readonly kind: 'BEFORE' | 'AFTER'; readonly a: string; readonly b: string; readonly order: GameOrder }
    /** Two roles filled by different things (one thing). */
    | { readonly kind: 'DISTINCT' | 'SAME'; readonly a: string; readonly b: string }
    /** A step within a span. */
    | { readonly kind: 'INSIDE'; readonly item: string; readonly span: string }
    /** No such steps and ties (FINDINGS only). */
    | { readonly kind: 'NOT'; readonly steps?: readonly GamePatternInnerStep[]; readonly ties?: readonly Omit<GamePatternTie, 'at'>[] }
    /** No occurrence of `step` strictly between two steps in the captured order (FINDINGS only). */
    | { readonly kind: 'NOT_BETWEEN'; readonly start: string; readonly end: string; readonly order: GameOrder; readonly step: GamePatternInnerStep }
    /** `to` is reached from `from` by one or more steps of "turns into"; one role at both ends is a loop. */
    | { readonly kind: 'LEADS_BACK_TO'; readonly from: string; readonly to: string };

export interface GamePatternDef {
    /** The head's name: an upper-camel identifier no relation of the shape bears. */
    readonly name: string;
    /** The head's columns, in order: every role the pattern names. */
    readonly roles: readonly string[];
    readonly steps: readonly GamePatternStep[];
    readonly ties?: readonly GamePatternTie[];
    readonly spans?: readonly GamePatternSpan[];
    readonly constraints?: readonly GamePatternConstraint[];
}

/** MATCH: positive atoms and comparisons only. FINDINGS: a query that reports findings, which may negate. */
export type GamePatternPurpose = 'MATCH' | 'FINDINGS';

export type GamePatternProblemCode =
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
    | 'UNKNOWN_SPAN'
    | 'UNKNOWN_ORDER'
    | 'SAME_STEP'
    | 'SAME_ROLE'
    | 'TIE_SELF'
    | 'NEGATION_ONLY_IN_FINDINGS'
    | 'EMPTY_NOT'
    | 'BETWEEN_NEEDS_CAPTURED';

export interface GamePatternProblem {
    readonly code: GamePatternProblemCode;
    readonly path: string;
}

export type GamePatternRuleResult =
    | { readonly ok: true; readonly rule: Rule; /** Whether a FIXED constraint is among its own. */ readonly needsFixed: boolean }
    | { readonly ok: false; readonly problems: readonly GamePatternProblem[] };

const PATTERN_NAME = /^[A-Z][A-Za-z0-9]{0,47}$/;
const PART_NAME = /^[a-z][a-z0-9_]{0,31}$/;

/** The rule variable a pattern role becomes (its head column and every slot it fills). */
export function gameRoleVar(role: string): string {
    return `r_${role}`;
}
/** The rule variable a pattern step becomes: the occurrence that plays it, named in a witness. */
export function gameStepVar(step: string): string {
    return `s_${step}`;
}
/** The rule variable a pattern span becomes. */
export function gameSpanVar(span: string): string {
    return `f_${span}`;
}

/** A game pattern as one engine rule, or every problem with it. */
export function gamePatternRule(def: GamePatternDef, purpose: GamePatternPurpose = 'MATCH'): GamePatternRuleResult {
    const problems: GamePatternProblem[] = [];
    const ties = def.ties ?? [];
    const spans = def.spans ?? [];
    const constraints = def.constraints ?? [];
    let needsFixed = false;

    if (!PATTERN_NAME.test(def.name) || def.name === GAME_TURNS_INTO || Object.prototype.hasOwnProperty.call(GAME_INPUT_COLUMNS, def.name) || (Object.values(GAME_RANKS) as string[]).includes(def.name)) {
        problems.push({ code: 'PATTERN_NAME', path: 'name' });
    }
    if (def.roles.length === 0) problems.push({ code: 'NO_ROLES', path: 'roles' });
    if (def.roles.length > TL_HEAD_ARITY_MAX) problems.push({ code: 'HEAD_TOO_WIDE', path: 'roles' });
    if (def.steps.length === 0) problems.push({ code: 'NO_STEPS', path: 'steps' });

    const roles = new Set<string>();
    def.roles.forEach((r, i) => {
        if (!PART_NAME.test(r)) problems.push({ code: 'BAD_NAME', path: `roles[${i}]` });
        else if (roles.has(r)) problems.push({ code: 'DUPLICATE_NAME', path: `roles[${i}]` });
        roles.add(r);
    });
    // Steps and spans share one namespace.
    const stepKeys = new Set<string>();
    const spanKeys = new Set<string>();
    const part = (key: string, path: string, into: Set<string>): void => {
        if (!PART_NAME.test(key)) problems.push({ code: 'BAD_NAME', path });
        else if (stepKeys.has(key) || spanKeys.has(key)) problems.push({ code: 'DUPLICATE_NAME', path });
        into.add(key);
    };
    def.steps.forEach((s, i) => part(s.key, `steps[${i}].key`, stepKeys));
    spans.forEach((s, i) => part(s.key, `spans[${i}].key`, spanKeys));

    /** The kinds each role may be, narrowed by every positive use; `bound` holds the roles an atom fills. */
    const kinds = new Map<string, Set<GameRoleKind>>();
    const bound = new Set<string>();
    const noteRole = (role: string, accepts: readonly GameRoleKind[], path: string, positive: boolean, binds = true): void => {
        if (!roles.has(role)) {
            problems.push({ code: 'UNDECLARED_ROLE', path });
            return;
        }
        if (!positive) return;
        if (binds) bound.add(role);
        const prior = kinds.get(role);
        kinds.set(role, new Set(prior === undefined ? accepts : accepts.filter((k) => prior.has(k))));
    };
    const slotsOf = (move: string, slots: Readonly<Record<string, string>>, path: string, positive: boolean): [GameMoveSlot, string][] => {
        const def2 = gameMoveOf(move);
        if (def2 === null) {
            problems.push({ code: 'UNKNOWN_MOVE', path: `${path}.move` });
            return [];
        }
        for (const key of Object.keys(slots).sort(cmp)) {
            if (!def2.slots.some((s) => s.key === key)) problems.push({ code: 'UNKNOWN_SLOT', path: `${path}.slots.${key}` });
        }
        const out: [GameMoveSlot, string][] = [];
        // In the move's own slot order, so the body (and the witness's variable order) is fixed by the vocabulary.
        for (const slot of def2.slots) {
            if (!Object.prototype.hasOwnProperty.call(slots, slot.key)) continue;
            noteRole(slots[slot.key]!, slot.accepts, `${path}.slots.${slot.key}`, positive);
            out.push([slot, slots[slot.key]!]);
        }
        return out;
    };
    const tieEnds = (t: Omit<GamePatternTie, 'at'>, path: string, positive: boolean): boolean => {
        const tie = gameTieOf(t.tie);
        if (tie === null) {
            problems.push({ code: 'UNKNOWN_TIE', path: `${path}.tie` });
            return false;
        }
        if (t.a === t.b) problems.push({ code: 'TIE_SELF', path: `${path}.b` });
        noteRole(t.a, tie.endA, `${path}.a`, positive);
        noteRole(t.b, tie.endB, `${path}.b`, positive);
        return tie.symmetric;
    };

    const body: BodyItem[] = [];
    def.steps.forEach((s, i) => {
        const fills = slotsOf(s.move, s.slots, `steps[${i}]`, true);
        body.push(atom(GAME_RELATIONS.OCC, v(gameStepVar(s.key)), c(s.move)));
        for (const [slot, role] of fills) body.push(atom(gameArgRelation(slot.key), v(gameStepVar(s.key)), v(gameRoleVar(role))));
    });
    ties.forEach((t, i) => {
        const path = `ties[${i}]`;
        const symmetric = tieEnds(t, path, true);
        const tv = `t_${i}`;
        body.push(atom(GAME_RELATIONS.TIE, v(tv), c(t.tie)), atom(GAME_RELATIONS.TIE_A, v(tv), v(gameRoleVar(t.a))), atom(GAME_RELATIONS.TIE_B, v(tv), v(gameRoleVar(t.b))));
        if (symmetric) body.push({ kind: 'DISTINCT', a: gameRoleVar(t.a), b: gameRoleVar(t.b) });
        if (t.at !== undefined) {
            if (!stepKeys.has(t.at)) problems.push({ code: 'UNKNOWN_STEP', path: `${path}.at` });
            body.push(atom(GAME_RELATIONS.TIE_AT, v(tv), v(gameStepVar(t.at))));
        }
    });
    spans.forEach((s, i) => {
        body.push(atom(GAME_RELATIONS.SPAN, v(gameSpanVar(s.key))));
        if (s.of !== undefined) {
            noteRole(s.of, GAME_SPAN_OF_KINDS, `spans[${i}].of`, true);
            body.push(atom(GAME_RELATIONS.SPAN_OF, v(gameSpanVar(s.key)), v(gameRoleVar(s.of))));
        }
    });

    let inner = 0;
    const innerStep = (s: GamePatternInnerStep, path: string): { q: string; items: InnerItem[] } => {
        const q = `q_${inner++}`;
        const fills = slotsOf(s.move, s.slots, path, false);
        return { q, items: [atom(GAME_RELATIONS.OCC, v(q), c(s.move)), ...fills.map(([slot, role]) => atom(gameArgRelation(slot.key), v(q), v(gameRoleVar(role))))] };
    };
    const step = (key: string, path: string): string => {
        if (!stepKeys.has(key)) problems.push({ code: 'UNKNOWN_STEP', path });
        return gameStepVar(key);
    };
    const role = (key: string, path: string): string => {
        if (!roles.has(key)) problems.push({ code: 'UNDECLARED_ROLE', path });
        return gameRoleVar(key);
    };
    /** Roles a LEADS_BACK_TO reaches: bound once the role it starts from is. */
    const reached: [from: string, to: string][] = [];
    constraints.forEach((k, i) => {
        const path = `constraints[${i}]`;
        switch (k.kind) {
            case 'BEFORE':
            case 'AFTER': {
                if (k.a === k.b) problems.push({ code: 'SAME_STEP', path: `${path}.b` });
                const a = step(k.a, `${path}.a`);
                const b = step(k.b, `${path}.b`);
                if (k.order === 'CAPTURED') body.push({ kind: k.kind, a, b, order: 'TELLING' });
                else if (k.order === 'FIXED') {
                    // The fixed order is only the pairs a lock shows: their transitive closure, never a captured rank.
                    needsFixed = true;
                    body.push({ kind: 'CLOSURE', rel: GAME_RELATIONS.FIXED_BEFORE, from: k.kind === 'BEFORE' ? a : b, to: k.kind === 'BEFORE' ? b : a });
                } else problems.push({ code: 'UNKNOWN_ORDER', path: `${path}.order` });
                break;
            }
            case 'DISTINCT':
            case 'SAME':
                if (k.a === k.b) problems.push({ code: 'SAME_ROLE', path: `${path}.b` });
                body.push({ kind: k.kind, a: role(k.a, `${path}.a`), b: role(k.b, `${path}.b`) });
                break;
            case 'INSIDE': {
                if (!spanKeys.has(k.span)) problems.push({ code: 'UNKNOWN_SPAN', path: `${path}.span` });
                body.push({ kind: 'INSIDE', item: step(k.item, `${path}.item`), frame: gameSpanVar(k.span) });
                break;
            }
            case 'NOT': {
                if (purpose !== 'FINDINGS') problems.push({ code: 'NEGATION_ONLY_IN_FINDINGS', path });
                const items: InnerItem[] = [];
                (k.steps ?? []).forEach((s, j) => items.push(...innerStep(s, `${path}.steps[${j}]`).items));
                (k.ties ?? []).forEach((t, j) => {
                    const symmetric = tieEnds(t, `${path}.ties[${j}]`, false);
                    const u = `u_${inner++}`;
                    items.push(atom(GAME_RELATIONS.TIE, v(u), c(t.tie)), atom(GAME_RELATIONS.TIE_A, v(u), v(gameRoleVar(t.a))), atom(GAME_RELATIONS.TIE_B, v(u), v(gameRoleVar(t.b))));
                    if (symmetric) items.push({ kind: 'DISTINCT', a: gameRoleVar(t.a), b: gameRoleVar(t.b) });
                });
                if (items.length === 0) problems.push({ code: 'EMPTY_NOT', path });
                else body.push({ kind: 'NOT', items });
                break;
            }
            case 'NOT_BETWEEN': {
                if (purpose !== 'FINDINGS') problems.push({ code: 'NEGATION_ONLY_IN_FINDINGS', path });
                // A study has no fixed rank, so "between" can only be read in the captured order.
                if (k.order !== 'CAPTURED') problems.push({ code: 'BETWEEN_NEEDS_CAPTURED', path: `${path}.order` });
                if (k.start === k.end) problems.push({ code: 'SAME_STEP', path: `${path}.end` });
                const start = step(k.start, `${path}.start`);
                const end = step(k.end, `${path}.end`);
                const { q, items } = innerStep(k.step, `${path}.step`);
                body.push({ kind: 'NOT_BETWEEN', start, end, order: 'TELLING', between: q, items });
                break;
            }
            case 'LEADS_BACK_TO': {
                noteRole(k.from, HOLDABLE, `${path}.from`, true, false);
                noteRole(k.to, HOLDABLE, `${path}.to`, true, false);
                reached.push([k.from, k.to]);
                body.push({ kind: 'CLOSURE', rel: GAME_TURNS_INTO, from: gameRoleVar(k.from), to: gameRoleVar(k.to) });
                break;
            }
        }
    });
    for (let grew = true; grew; ) {
        grew = false;
        for (const [from, to] of reached) {
            if (bound.has(from) && !bound.has(to)) {
                bound.add(to);
                grew = true;
            }
        }
    }

    def.roles.forEach((r, i) => {
        if (!roles.has(r) || !PART_NAME.test(r)) return;
        if (!bound.has(r)) problems.push({ code: 'ROLE_UNBOUND', path: `roles[${i}]` });
        else if (kinds.get(r)!.size === 0) problems.push({ code: 'ROLE_KINDS_DISJOINT', path: `roles[${i}]` });
    });

    if (problems.length > 0) return { ok: false, problems: sortProblems(problems) };
    return { ok: true, rule: { head: { rel: def.name, args: def.roles.map(gameRoleVar) }, body }, needsFixed };
}

// ─── Asking, and reading the answer ─────────────────────────────────────────────────────────────────────────────────

export interface GameAssessment {
    readonly evaluation: Evaluation;
    readonly basis: GameBasis;
    /** The patterns that have a FIXED constraint of their own. */
    readonly needsFixed: readonly string[];
    /** How many fixed pairs the dissection cites, each with its lock. */
    readonly fixedPairs: number;
}

export type GameAssessmentResult =
    | { readonly ok: true; readonly assessment: GameAssessment }
    | { readonly ok: false; readonly problems: readonly (GameShapeProblem | GamePatternProblem)[]; readonly refusals: readonly CompileRefusal[] };

/**
 * A dissection asked these patterns: the input built, the rules made, the program compiled and evaluated. Every problem
 * with the dissection or a pattern (each pattern's path under `patterns[i]`) refuses the whole.
 */
export function assessGamePatterns(defs: readonly GamePatternDef[], d: GameDissection, purpose: GamePatternPurpose = 'MATCH', options: EvaluateOptions = {}): GameAssessmentResult {
    const problems: (GameShapeProblem | GamePatternProblem)[] = [];
    const built = gameInput(d);
    if (!built.ok) problems.push(...built.problems);
    const rules: Rule[] = [];
    const needsFixed: string[] = [];
    const names = new Set<string>();
    defs.forEach((def, i) => {
        const r = gamePatternRule(def, purpose);
        if (!r.ok) problems.push(...r.problems.map((p) => ({ code: p.code, path: `patterns[${i}].${p.path}` })));
        else {
            if (names.has(def.name)) problems.push({ code: 'DUPLICATE_NAME', path: `patterns[${i}].name` });
            names.add(def.name);
            rules.push(r.rule);
            if (r.needsFixed) needsFixed.push(def.name);
        }
    });
    if (!built.ok || problems.length > 0) return { ok: false, problems, refusals: [] };
    const compiled = compile(gameProgram(rules, built.status));
    if (!compiled.ok) return { ok: false, problems: [], refusals: compiled.refusals };
    return { ok: true, assessment: { evaluation: evaluate(compiled.program, built.input, options), basis: built.status === 'CLOSED' ? 'OWN_TABLE' : 'RECORDED', needsFixed, fixedPairs: built.fixedPairs } };
}

export type GameFinding =
    /** A derivation holds. `paths` are the LEADS_BACK_TO walks, each from its start to where it arrives. */
    | { readonly value: 'TRUE'; readonly keys: readonly string[]; readonly witness: Witness; readonly paths: readonly (readonly string[])[] }
    /** Absent from the author's own complete table. */
    | { readonly value: 'FALSE' }
    /** Absent, and every part the author listed was read: "No X was found in what you recorded and reviewed". */
    | { readonly value: 'NOT_FOUND' }
    /** It cannot be said. `parts` are the listed parts that were not read, where that is among the reasons. */
    | { readonly value: 'UNKNOWN'; readonly reasons: readonly UnknownReason[]; readonly parts: readonly string[] }
    /** Nothing to judge by (rule 6): no lock was cited for a pattern that needs the fixed order, or nothing was recorded. */
    | { readonly value: 'NOT_ASSESSED'; readonly reason: 'NO_FIXED_ORDER' | 'NOTHING_RECORDED' };

/**
 * What a pattern answers: for one tuple of its roles (`keys`), or, without one, whether it holds anywhere. A pattern
 * with a FIXED constraint, asked where no lock is cited, is NOT_ASSESSED, whatever the basis: there is nothing to judge
 * a fixed order by, which is not the same as having looked and found none.
 */
export function gameFinding(a: GameAssessment, pattern: string, keys?: readonly string[]): GameFinding {
    if (a.fixedPairs === 0 && a.needsFixed.includes(pattern)) return { value: 'NOT_ASSESSED', reason: 'NO_FIXED_ORDER' };
    const found = keys === undefined ? holds(a.evaluation, pattern) : answer(a.evaluation, pattern, keys);
    switch (found.value) {
        case 'TRUE':
            return { value: 'TRUE', keys: found.keys, witness: found.witness, paths: found.witness.paths.map((p) => p.nodes) };
        case 'FALSE':
        case 'NOT_FOUND':
            return { value: found.value };
        case 'EMPTY_POPULATION':
            return { value: 'NOT_ASSESSED', reason: 'NOTHING_RECORDED' };
        case 'UNKNOWN': {
            const uncovered = found.reasons.some((r) => r.code === 'UNCOVERED_UNIT');
            const parts = uncovered ? [...new Set(a.evaluation.inputs.flatMap((i) => i.uncoveredUnits))].sort(cmp) : [];
            return { value: 'UNKNOWN', reasons: found.reasons, parts };
        }
    }
}

/** Whether a page may word the finding as an absence ("No X was found in what you recorded and reviewed"): only NOT_FOUND. */
export function absenceMayBeWorded(finding: GameFinding): boolean {
    return finding.value === 'NOT_FOUND';
}
