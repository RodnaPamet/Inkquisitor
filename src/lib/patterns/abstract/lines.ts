/**
 * A WORK'S ACCEPTED OCCURRENCES AS TAGGED CODE LINES (Phase 8.1, ABSTRACT; D53, D64): what the abstraction shows the
 * model, and nothing else. A line holds a tag, a place, a move code and the tags of the entities in its slots: never a
 * name, a quote, a gloss or a key. The model cites tags; code maps them back (`byTag`, `entityTag`).
 *
 *   O1 [Inf. 3.12] DEPART traveller=E1                 an occurrence: its tag, its place, its move, its filled slots
 *   GUIDANCE a=E2 b=E1 at=O4                          a tie, stated at an occurrence (or with no ` at=`)
 *   FRAME teller=E3 listeners=E1,E2 from=[…] to=[…]    an embedded telling: who tells it, to whom, where it opens and closes
 *   O7 BEFORE O3 IN STORY                             a story order the dissection cites (D64)
 *
 * THE TELLING ORDER is the engine's: occurrences sorted by their unit's index in `workUnits`, then their offset, which
 * is exactly the order of the work's `Pos` ranks (`input-shape.ts`); two at one place are ordered by key, so the tags
 * are a function of the dissection as a set. Entity tags follow first appearance: occurrences in telling order, each
 * one's slots in its move's own slot order; an entity seen only in a tie or a frame follows, by key.
 *
 * A PLACE is the catalogue's citation (`passageLocator`, D53): a canto and a line of the Divine Comedy ("Inf. 3.12"),
 * a book and a Butler paragraph of the Odyssey ("Butler XI ¶8", never a line); an author's own work reads
 * `u<unit number> @<offset>`.
 *
 * The run is refused rather than cut (`AbstractLinesRefusal`): a kept pattern is verified over the whole work, so a
 * work the abstraction could only read part of is refused before anything is sent.
 *
 * Server-side (it reads names through `plainLine`, which sanitises).
 */
import { plainLine } from '@/lib/bible/text';
import { workProblems, type DissectedWork, type WorkDissection } from '@/lib/patterns/input-shape';
import { isMoveCode, moveByCode, passageLocator, type Cantica, type MoveCode } from '@/lib/patterns/vocabulary';
import {
    ABSTRACT_FIGURE_NAME_MAX_CHARS,
    ABSTRACT_FIGURE_NAMES_MAX,
    ABSTRACT_LINE_BYTES_MAX,
    ABSTRACT_OFFSET_MAX,
    ABSTRACT_WORK_ENTITIES_MAX,
    ABSTRACT_WORK_FRAMES_MAX,
    ABSTRACT_WORK_OCCURRENCES_MAX,
    ABSTRACT_WORK_STORY_PAIRS_MAX,
    ABSTRACT_WORK_TIES_MAX,
    ABSTRACT_WORK_UNITS_MAX,
} from './limits';

/** What the abstraction reads: a work's ACCEPTED occurrences (the caller's) and the names its wording must not use. */
export interface AbstractInput {
    readonly dissection: WorkDissection;
    /** Every name and reviewed alias of the work's figures, places and objects: checked against labels, never shown. */
    readonly figureNames: readonly string[];
}

/** One occurrence as a line, with what code needs to map a citation back. */
export interface OccurrenceLine {
    readonly tag: string;
    readonly key: string;
    readonly move: MoveCode;
    /** The unit's key and its index in `workUnits`. */
    readonly unit: string;
    readonly unitIndex: number;
    readonly offset: number;
    readonly text: string;
    /** The entities its slots name, in its move's slot order. */
    readonly entityKeys: readonly string[];
}

export type ContextKind = 'FRAME' | 'TIE_AT' | 'TIE' | 'STORY';

/** One tie, frame or story pair as a line. */
export interface ContextLine {
    readonly kind: ContextKind;
    readonly text: string;
    /** The occurrences it names: a tie's `at`, a story pair's two ends. */
    readonly occKeys: readonly string[];
    readonly entityKeys: readonly string[];
    /** A frame's opening and closing place, as (unit index, offset); null for every other kind. */
    readonly span: readonly [readonly [number, number], readonly [number, number]] | null;
}

export interface AbstractLines {
    readonly work: DissectedWork;
    /** Every occurrence, in telling order: line i is tagged `O<i+1>`. */
    readonly occurrences: readonly OccurrenceLine[];
    /** Frames, then ties stated at an occurrence, then other ties, then story pairs, each kind in line order. */
    readonly context: readonly ContextLine[];
    /** Entity key → tag. */
    readonly entityTag: ReadonlyMap<string, string>;
    /** Occurrence key → tag. */
    readonly occTag: ReadonlyMap<string, string>;
    /** Tag → occurrence line. */
    readonly byTag: ReadonlyMap<string, OccurrenceLine>;
    /** Occurrence key → its unit's index in `workUnits`. */
    readonly unitOf: ReadonlyMap<string, number>;
    /** The figure names as they will be checked: each through `plainLine`, empty ones dropped. */
    readonly figureNames: readonly string[];
}

export type AbstractLinesRefusal = 'DISSECTION_INVALID' | 'EMPTY_WORK' | 'WORK_TOO_LARGE' | 'OFFSET_TOO_LARGE' | 'FIGURE_NAMES_TOO_MANY' | 'FIGURE_NAME_TOO_LONG';

export type AbstractLinesResult =
    | { readonly ok: true; readonly lines: AbstractLines }
    | { readonly ok: false; readonly reason: AbstractLinesRefusal; readonly problems: readonly string[] };

/** At most this many problem codes ride on a refusal. */
const PROBLEMS_SHOWN_MAX = 20;
/** A raw name past this many characters is refused before `plainLine` reads it (the raw-input factor, 4). */
const RAW_FIGURE_NAME_MAX_CHARS = ABSTRACT_FIGURE_NAME_MAX_CHARS * 4;

function cmp(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

const encoder = new TextEncoder();
const utf8Bytes = (text: string): number => encoder.encode(text).length;

const CANTICA_OF: Readonly<Record<string, Cantica>> = { inf: 'INFERNO', purg: 'PURGATORIO', par: 'PARADISO' };
const CATALOGUE_UNIT = /^(od|inf|purg|par)\.([1-9][0-9]*)$/;

/**
 * A place as the window cites it. A catalogue work's unit key names its book or canto (`od.11`, `inf.3`); its offset is
 * the Butler paragraph or the line (D53). An author's own work reads `u<k> @<offset>`, k counted from 1.
 */
export function placeLocator(work: DissectedWork, unitKey: string, unitIndex: number, offset: number): string {
    if ('catalogue' in work) {
        const m = CATALOGUE_UNIT.exec(unitKey);
        if (m === null) throw new Error('a catalogue unit key the input shape did not hold to its work');
        const n = Number(m[2]);
        if (m[1] === 'od') return passageLocator({ work: 'ODYSSEY', book: n, paragraphs: [offset, offset] });
        return passageLocator({ work: 'COMMEDIA', cantica: CANTICA_OF[m[1]], canto: n, lines: [offset, offset] });
    }
    return `u${unitIndex + 1} @${offset}`;
}

/** Listener tags a frame line shows before it says how many more there are. */
export const FRAME_LISTENERS_SHOWN = 4;

/** An occurrence's line: its tag, its place, its move and each filled slot's entity tag, in its move's slot order. */
export function occurrenceLineText(tag: string, locator: string, move: string, slots: readonly (readonly [slot: string, entityTag: string])[]): string {
    return checked(`${tag} [${locator}] ${move}${slots.map(([slot, e]) => ` ${slot}=${e}`).join('')}`);
}

/** A tie's line: its code, its two ends' tags and, when the dissection states one, the occurrence it is stated at. */
export function tieLineText(tie: string, a: string, b: string, at: string | null): string {
    return checked(`${tie} a=${a} b=${b}${at !== null ? ` at=${at}` : ''}`);
}

/** A frame's line: its teller, at most four listeners and how many more, and the places it opens and closes. */
export function frameLineText(teller: string, listeners: readonly string[], from: string, to: string): string {
    const shown = listeners.slice(0, FRAME_LISTENERS_SHOWN);
    const more = listeners.length - shown.length;
    const heard = listeners.length > 0 ? ` listeners=${shown.join(',')}${more > 0 ? `+${more}` : ''}` : '';
    return checked(`FRAME teller=${teller}${heard} from=[${from}] to=[${to}]`);
}

/** A story pair's line: the occurrence that happens first in the story, then the other. */
export function storyLineText(before: string, after: string): string {
    return checked(`${before} BEFORE ${after} IN STORY`);
}

function refuse(reason: AbstractLinesRefusal, problems: readonly string[]): AbstractLinesResult {
    return { ok: false, reason, problems: [...new Set(problems)].slice(0, PROBLEMS_SHOWN_MAX) };
}

/** The sizes past their bounds, by name: what WORK_TOO_LARGE names. */
function oversized(d: WorkDissection): string[] {
    const over: string[] = [];
    if (d.truncated === true) over.push('TRUNCATED');
    if (d.occurrences.length > ABSTRACT_WORK_OCCURRENCES_MAX) over.push('OCCURRENCES');
    if (d.workUnits.length > ABSTRACT_WORK_UNITS_MAX) over.push('UNITS');
    if (d.entities.length > ABSTRACT_WORK_ENTITIES_MAX) over.push('ENTITIES');
    if (d.ties.length > ABSTRACT_WORK_TIES_MAX) over.push('TIES');
    if (d.frames.length > ABSTRACT_WORK_FRAMES_MAX) over.push('FRAMES');
    if (d.storyOrder.length > ABSTRACT_WORK_STORY_PAIRS_MAX) over.push('STORY_PAIRS');
    return over;
}

/** Whether a line fits; a longer one is unreachable within the bounds above, so it is a programming error. */
function checked(text: string): string {
    if (utf8Bytes(text) > ABSTRACT_LINE_BYTES_MAX) throw new Error('an abstraction line past its byte bound');
    return text;
}

/**
 * The work's occurrences as tagged lines, or the refusal. In order: a work past a bound, or one its caller read only in
 * part, is WORK_TOO_LARGE (checked first, so an oversized dissection is never validated); a dissection the input shape
 * refuses is DISSECTION_INVALID (its problem codes); no occurrence is EMPTY_WORK (rule 6: nothing to abstract, never
 * "no pattern"); an offset past `ABSTRACT_OFFSET_MAX` is OFFSET_TOO_LARGE; then the names.
 */
export function buildAbstractLines(input: AbstractInput): AbstractLinesResult {
    const d = input.dissection;
    const over = oversized(d);
    if (over.length > 0) return refuse('WORK_TOO_LARGE', over);
    const problems = workProblems(d);
    if (problems.length > 0) return refuse('DISSECTION_INVALID', problems.map((p) => p.code));
    if (d.occurrences.length === 0) return refuse('EMPTY_WORK', []);
    const places = [...d.occurrences.map((o) => o.at), ...d.frames.flatMap((f) => [f.opens, f.closes])];
    if (places.some((p) => p.offset > ABSTRACT_OFFSET_MAX)) return refuse('OFFSET_TOO_LARGE', []);
    if (input.figureNames.length > ABSTRACT_FIGURE_NAMES_MAX) return refuse('FIGURE_NAMES_TOO_MANY', []);
    const figureNames: string[] = [];
    for (const raw of input.figureNames) {
        if (typeof raw !== 'string' || raw.length > RAW_FIGURE_NAME_MAX_CHARS) return refuse('FIGURE_NAME_TOO_LONG', []);
        const name = plainLine(raw);
        if (name.length > ABSTRACT_FIGURE_NAME_MAX_CHARS) return refuse('FIGURE_NAME_TOO_LONG', []);
        if (name.length > 0) figureNames.push(name);
    }

    const work = d.work;
    const unitIndex = new Map(d.workUnits.map((u, i) => [u, i] as const));
    const indexOfUnit = (unit: string): number => {
        const i = unitIndex.get(unit);
        if (i === undefined) throw new Error('a place outside the work the input shape accepted');
        return i;
    };
    const comparePlace = (a: readonly [number, number], b: readonly [number, number]) => a[0] - b[0] || a[1] - b[1];

    // ---- Occurrences, in telling order: (unit index, offset, key).
    const sorted = d.occurrences
        .map((o) => ({ o, place: [indexOfUnit(o.at.unit), o.at.offset] as const }))
        .sort((x, y) => comparePlace(x.place, y.place) || cmp(x.o.key, y.o.key));
    const occTag = new Map<string, string>();
    const occIndex = new Map<string, number>();
    sorted.forEach(({ o }, i) => {
        occTag.set(o.key, `O${i + 1}`);
        occIndex.set(o.key, i);
    });

    // ---- Entities, by first appearance; an entity seen only in a tie or a frame after them, by key.
    const entityTag = new Map<string, string>();
    const tagEntity = (key: string) => {
        if (!entityTag.has(key)) entityTag.set(key, `E${entityTag.size + 1}`);
    };
    const slotsOf = (move: string) => (isMoveCode(move) ? moveByCode(move).slots : []);
    for (const { o } of sorted) for (const slot of slotsOf(o.move)) if (Object.prototype.hasOwnProperty.call(o.args, slot.key)) tagEntity(o.args[slot.key]);
    const later = new Set<string>();
    for (const t of d.ties) later.add(t.a).add(t.b);
    for (const f of d.frames) {
        later.add(f.teller);
        for (const l of f.listeners) later.add(l);
    }
    [...later].filter((k) => !entityTag.has(k)).sort(cmp).forEach(tagEntity);
    const E = (key: string): string => entityTag.get(key)!;
    const entityNumber = (key: string): number => Number(E(key).slice(1));

    const locate = (unit: string, offset: number) => placeLocator(work, unit, indexOfUnit(unit), offset);

    // ---- Occurrence lines.
    const occurrences: OccurrenceLine[] = sorted.map(({ o }, i) => {
        const move = o.move as MoveCode;
        const filled = slotsOf(o.move).filter((s) => Object.prototype.hasOwnProperty.call(o.args, s.key));
        const text = occurrenceLineText(`O${i + 1}`, locate(o.at.unit, o.at.offset), move, filled.map((s) => [s.key, E(o.args[s.key])] as const));
        return { tag: `O${i + 1}`, key: o.key, move, unit: o.at.unit, unitIndex: indexOfUnit(o.at.unit), offset: o.at.offset, text, entityKeys: filled.map((s) => o.args[s.key]) };
    });

    // ---- Context lines: frames by where they open (the longer first, then key), ties at an occurrence by that
    //      occurrence's tag (then key), other ties by key, story pairs by their ends' tags.
    const frames: ContextLine[] = d.frames
        .map((f) => ({ f, start: [indexOfUnit(f.opens.unit), f.opens.offset] as const, end: [indexOfUnit(f.closes.unit), f.closes.offset] as const }))
        .sort((x, y) => comparePlace(x.start, y.start) || comparePlace(y.end, x.end) || cmp(x.f.key, y.f.key))
        .map(({ f, start, end }) => {
            const listeners = [...f.listeners].sort((a, b) => entityNumber(a) - entityNumber(b));
            const text = frameLineText(E(f.teller), listeners.map(E), locate(f.opens.unit, f.opens.offset), locate(f.closes.unit, f.closes.offset));
            return { kind: 'FRAME' as const, text, occKeys: [], entityKeys: [f.teller, ...listeners], span: [start, end] as const };
        });
    const tieLine = (t: WorkDissection['ties'][number]): ContextLine => ({
        kind: t.at !== undefined ? 'TIE_AT' : 'TIE',
        text: tieLineText(t.tie, E(t.a), E(t.b), t.at !== undefined ? occTag.get(t.at)! : null),
        occKeys: t.at !== undefined ? [t.at] : [],
        entityKeys: [t.a, t.b],
        span: null,
    });
    const tiesAt = d.ties
        .filter((t) => t.at !== undefined)
        .sort((x, y) => occIndex.get(x.at!)! - occIndex.get(y.at!)! || cmp(x.key, y.key))
        .map(tieLine);
    const ties = d.ties
        .filter((t) => t.at === undefined)
        .sort((x, y) => cmp(x.key, y.key))
        .map(tieLine);
    const story: ContextLine[] = [...d.storyOrder]
        .sort((x, y) => occIndex.get(x.before)! - occIndex.get(y.before)! || occIndex.get(x.after)! - occIndex.get(y.after)!)
        .map((p) => ({ kind: 'STORY' as const, text: storyLineText(occTag.get(p.before)!, occTag.get(p.after)!), occKeys: [p.before, p.after], entityKeys: [], span: null }));

    return {
        ok: true,
        lines: {
            work,
            occurrences,
            context: [...frames, ...tiesAt, ...ties, ...story],
            entityTag,
            occTag,
            byTag: new Map(occurrences.map((l) => [l.tag, l] as const)),
            unitOf: new Map(occurrences.map((l) => [l.key, l.unitIndex] as const)),
            figureNames,
        },
    };
}
