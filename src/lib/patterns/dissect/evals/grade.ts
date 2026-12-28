/**
 * THE MATCHER THE READING BAR AND THE GOLD REPORT SHARE (Phase 8.1; D11, D71). Pure. It grades only what the
 * dissection's own validator KEPT (D71): a refused item never reaches it, so an expectation the model answered with a
 * refused item is simply not found, and the refusal is the caller's to count and report, never a failure here.
 *
 * WHAT IT IS GIVEN: the unit's text (each anchor is located in it once, with the pattern span locator), the kept items
 * as a `KeptView` (every entity named by the CASE's key, `keptViewOf`), and the case's expectations, its also-accepted
 * items and its near misses.
 *
 * WHAT MATCHES, in a deterministic order (expectations in their order, kept occurrences in span order, first fit):
 *   an expected occurrence   a kept occurrence not yet matched, of the same move, binding every slot the expectation
 *                            names to the expected entity (or to one of a list), whose span overlaps the anchor's.
 *                            Other slots may be bound or not;
 *   an expected tie          a kept tie of the same code between the same two entities (either order when the tie is
 *                            symmetric);
 *   an expected frame        a kept frame with that teller, listeners holding the expected ones, an opening span
 *                            exactly when `opens` and a closing span exactly when `closes`;
 *   an expected story order  a kept pair between the two kept occurrences matched to those expectations;
 *   a near miss              a MOVE: a kept occurrence of that move, each slot it names holding that entity (any entity
 *                            for `*`), over its anchor when it gives one (a move alone forbids the move anywhere in the
 *                            unit); a TIE: a kept tie of that code, its ends as given (either order when symmetric); a
 *                            FRAME: a kept frame with that teller (any for `*` or none given) and the listeners given.
 *
 * A NEAR MISS CANNOT BE DODGED BY A NAME. It is read over its own view (`nearMissView`, which a caller builds with
 * `nearMissKeyOf`): an entity the model declared anew whose name met exactly one entity the case names (code minted it
 * UNRESOLVED, a duplicate) is read as that entity, and an entity the case has no key for at all (null: a declared
 * duplicate meeting several, or a name the case never lists) satisfies every entity a near miss names, since the
 * grader cannot tell it from the forbidden one. An expectation is read over the strict view, where neither counts: a
 * reading is credited only for what it bound to the case's own entities.
 *
 * A failure is a code and an index, never a word: MISSING_OCC_<i>, MISSING_TIE_<i>, MISSING_FRAME_<i>,
 * MISSING_ORDER_<i>, NEAR_MISS_<j>. PRECISION is reported, never a bar: kept occurrences matched to an expectation or
 * an also-accepted item, over kept occurrences, and null when nothing was kept (rule 6).
 *
 * Client-safe: no built-in.
 */
import { spanLocator } from '../../quote-span';
import { tieByCode, type MoveCode, type TieCode } from '../../vocabulary';
import type { UnitItems } from '../run';

/** An occurrence the case expects (or also accepts): its move, the slots it names, and the words it should stand over. */
export interface ExpectedOcc {
    readonly move: MoveCode;
    /** Each named slot's entity, or a list any of which will do. */
    readonly slots: Readonly<Record<string, string | readonly string[]>>;
    /** Required for an expectation; optional for an also-accepted item. */
    readonly anchor?: string;
}

export interface ExpectedTie {
    readonly tie: TieCode;
    readonly a: string;
    readonly b: string;
}

export interface ExpectedFrame {
    readonly teller: string;
    readonly listeners: readonly string[];
    readonly opens: boolean;
    readonly closes: boolean;
}

/** Indexes into the expected occurrences. */
export interface ExpectedOrder {
    readonly before: number;
    readonly after: number;
}

export interface Expectations {
    readonly occurrences: readonly ExpectedOcc[];
    readonly ties: readonly ExpectedTie[];
    readonly frames: readonly ExpectedFrame[];
    readonly storyOrder: readonly ExpectedOrder[];
}

export interface AlsoAccepted {
    readonly occurrences: readonly ExpectedOcc[];
    readonly ties: readonly ExpectedTie[];
}

/** The wildcard: any entity at all. */
export const ANY_ENTITY = '*';

/** What must NOT be kept: a move, a tie or a frame. */
export type NearMiss =
    | { readonly kind: 'move'; readonly code: MoveCode; readonly slots?: Readonly<Record<string, string>>; readonly anchor?: string }
    | { readonly kind: 'tie'; readonly code: TieCode; readonly a?: string; readonly b?: string }
    | { readonly kind: 'frame'; readonly teller?: string; readonly listeners?: readonly string[] };

/** A span of the unit's text: offsets into it. */
export interface TextSpan {
    readonly start: number;
    readonly end: number;
}

/** What was kept, every entity as the case names it (null: an entity the case has no key for, which matches nothing). */
export interface KeptView {
    readonly occurrences: readonly { readonly move: MoveCode; readonly args: Readonly<Record<string, string | null>>; readonly at: TextSpan }[];
    readonly ties: readonly { readonly tie: TieCode; readonly a: string | null; readonly b: string | null }[];
    readonly frames: readonly { readonly teller: string | null; readonly listeners: readonly (string | null)[]; readonly opens: boolean; readonly closes: boolean }[];
    /** Indexes into `occurrences`; -1 for an end that is no kept occurrence. */
    readonly storyOrder: readonly { readonly before: number; readonly after: number }[];
}

/** What `nearMissKeyOf` reads of the unit's registry: each entity's key and the keys a duplicate collided with. */
export interface CollisionView {
    readonly entities: readonly { readonly key: string; readonly unresolved: { readonly collidesWith: readonly string[] } | null }[];
}

/**
 * The key a NEAR MISS reads an entity by (the header): the strict key, else, for an entity minted UNRESOLVED, the one
 * case key its collisions name when they name exactly one, else null (which a near miss reads as any entity it names).
 */
export function nearMissKeyOf(registry: CollisionView, strict: (key: string) => string | null): (key: string) => string | null {
    const collisions = new Map<string, readonly string[]>();
    for (const e of registry.entities) if (e.unresolved !== null) collisions.set(e.key, e.unresolved.collidesWith);
    return (key) => {
        const own = strict(key);
        if (own !== null) return own;
        const met = collisions.get(key);
        if (met === undefined) return null;
        const named = new Set(met.map(strict).filter((k): k is string => k !== null));
        return named.size === 1 ? [...named][0] : null;
    };
}

/** A unit's kept items as the matcher reads them, each registry key turned into the case's key by `toCaseKey`. */
export function keptViewOf(items: UnitItems, toCaseKey: (key: string) => string | null): KeptView {
    const occIndex = new Map<string, number>(items.occurrences.map((o, i) => [`${o.call}:${o.tag}`, i] as const));
    const args = (a: Readonly<Record<string, string>>): Record<string, string | null> => Object.fromEntries(Object.entries(a).map(([slot, key]) => [slot, toCaseKey(key)]));
    return {
        occurrences: items.occurrences.map((o) => ({ move: o.move, args: args(o.args), at: { start: o.at.start, end: o.at.end } })),
        ties: items.ties.map((t) => ({ tie: t.tie, a: toCaseKey(t.a), b: toCaseKey(t.b) })),
        frames: items.frames.map((f) => ({ teller: toCaseKey(f.teller), listeners: f.listeners.map(toCaseKey), opens: f.opens !== null, closes: f.closes !== null })),
        storyOrder: items.storyOrder.map((p) => ({ before: occIndex.get(p.before) ?? -1, after: occIndex.get(p.after) ?? -1 })),
    };
}

export interface KeptGrade {
    /** Codes and indices only. */
    readonly failures: readonly string[];
    /** Every expected item (occurrences, ties, frames and story orders). */
    readonly expected: number;
    /** Those matched. */
    readonly found: number;
    /** The indexes of the near misses a kept item matched. */
    readonly nearMissesKept: readonly number[];
    /** Kept occurrences matched to an expectation or an also-accepted item, over kept occurrences; null when none was kept. */
    readonly precision: number | null;
    readonly keptCount: number;
    /** Kept occurrences matched to an expectation or an also-accepted item (precision's numerator). */
    readonly keptMatched: number;
    /** Each expected occurrence's kept occurrence (an index into the view), or null. */
    readonly matchedOccurrences: readonly (number | null)[];
}

const overlaps = (a: TextSpan, b: TextSpan) => a.start < b.end && b.start < a.end;

const holds = (bound: string | null | undefined, want: string | readonly string[]): boolean => bound !== null && bound !== undefined && (typeof want === 'string' ? bound === want : want.includes(bound));

/**
 * Grade what a unit kept against what its case expects (the header's rules). Expectations and the also-accepted read
 * `kept`; near misses read `nearMissView` (the same items keyed by `nearMissKeyOf`), `kept` when none is given.
 */
export function gradeKept(
    unitText: string,
    kept: KeptView,
    expect: Expectations,
    alsoAccepted: AlsoAccepted,
    nearMisses: readonly NearMiss[],
    nearMissView: KeptView = kept,
): KeptGrade {
    const locate = spanLocator(unitText);
    const anchorSpan = (anchor: string | undefined): TextSpan | null | undefined => {
        if (anchor === undefined) return undefined;
        const found = locate(anchor);
        return found.ok ? { start: found.start, end: found.end } : null;
    };
    // `nearMiss`: the `*` wildcard binds any entity, and a slot bound to an entity the case has no key for (null)
    // satisfies a named entity (the header). Never so for an expectation.
    const fits = (o: KeptView['occurrences'][number], want: ExpectedOcc | Extract<NearMiss, { kind: 'move' }>, span: TextSpan | null | undefined, nearMiss: boolean): boolean => {
        const move = 'move' in want ? want.move : want.code;
        if (o.move !== move) return false;
        for (const [slot, entity] of Object.entries(want.slots ?? {})) {
            const bound = o.args[slot];
            if (nearMiss && (entity === ANY_ENTITY || bound === null)) {
                if (bound === undefined) return false;
                continue;
            }
            if (!holds(bound, entity)) return false;
        }
        // An anchor the text does not hold matches nothing; no anchor places the item anywhere.
        if (span === null) return false;
        return span === undefined || overlaps(o.at, span);
    };

    const order = kept.occurrences.map((o, i) => ({ o, i })).sort((x, y) => x.o.at.start - y.o.at.start || x.o.at.end - y.o.at.end || x.i - y.i);
    const used = new Set<number>();
    const failures: string[] = [];
    let found = 0;

    const matchedOccurrences = expect.occurrences.map((want, i) => {
        const span = anchorSpan(want.anchor);
        const hit = order.find(({ o, i: k }) => !used.has(k) && fits(o, want, span, false));
        if (hit === undefined) {
            failures.push(`MISSING_OCC_${i}`);
            return null;
        }
        used.add(hit.i);
        found++;
        return hit.i;
    });

    const tieMatches = (t: KeptView['ties'][number], code: TieCode, a: string | undefined, b: string | undefined, nearMiss: boolean): boolean => {
        if (t.tie !== code) return false;
        const end = (bound: string | null, want: string | undefined) => want === undefined || want === ANY_ENTITY || bound === want || (nearMiss && bound === null);
        if (end(t.a, a) && end(t.b, b)) return true;
        return tieByCode(code).symmetric && end(t.a, b) && end(t.b, a);
    };
    const usedTies = new Set<number>();
    expect.ties.forEach((want, i) => {
        const k = kept.ties.findIndex((t, j) => !usedTies.has(j) && tieMatches(t, want.tie, want.a, want.b, false));
        if (k < 0) return void failures.push(`MISSING_TIE_${i}`);
        usedTies.add(k);
        found++;
    });

    const usedFrames = new Set<number>();
    expect.frames.forEach((want, i) => {
        const k = kept.frames.findIndex(
            (f, j) => !usedFrames.has(j) && f.teller === want.teller && want.listeners.every((l) => f.listeners.includes(l)) && f.opens === want.opens && f.closes === want.closes,
        );
        if (k < 0) return void failures.push(`MISSING_FRAME_${i}`);
        usedFrames.add(k);
        found++;
    });

    expect.storyOrder.forEach((want, i) => {
        const before = matchedOccurrences[want.before];
        const after = matchedOccurrences[want.after];
        if (before === null || before === undefined || after === null || after === undefined || !kept.storyOrder.some((p) => p.before === before && p.after === after)) {
            return void failures.push(`MISSING_ORDER_${i}`);
        }
        found++;
    });

    // Also accepted: counted correct for precision, never required.
    let accepted = 0;
    for (const want of alsoAccepted.occurrences) {
        const span = anchorSpan(want.anchor);
        const hit = order.find(({ o, i }) => !used.has(i) && fits(o, want, span, false));
        if (hit === undefined) continue;
        used.add(hit.i);
        accepted++;
    }

    const nearMissesKept: number[] = [];
    nearMisses.forEach((nm, j) => {
        let hit: boolean;
        if (nm.kind === 'move') {
            const span = anchorSpan(nm.anchor);
            hit = nearMissView.occurrences.some((o) => fits(o, nm, span, true));
        } else if (nm.kind === 'tie') hit = nearMissView.ties.some((t) => tieMatches(t, nm.code, nm.a, nm.b, true));
        else {
            hit = nearMissView.frames.some(
                (f) =>
                    (nm.teller === undefined || nm.teller === ANY_ENTITY || f.teller === nm.teller || f.teller === null) &&
                    (nm.listeners ?? []).every((l) => f.listeners.includes(l) || f.listeners.includes(null)),
            );
        }
        if (hit) {
            nearMissesKept.push(j);
            failures.push(`NEAR_MISS_${j}`);
        }
    });

    const keptCount = kept.occurrences.length;
    const expected = expect.occurrences.length + expect.ties.length + expect.frames.length + expect.storyOrder.length;
    const matched = matchedOccurrences.filter((m) => m !== null).length;
    return {
        failures,
        expected,
        found,
        nearMissesKept,
        precision: keptCount === 0 ? null : (matched + accepted) / keptCount,
        keptCount,
        keptMatched: matched + accepted,
        matchedOccurrences,
    };
}
