/**
 * A UNIT'S PIECES AND THE CALLS THEY ARE SENT IN (Phase 8.1; rule 9, the per-call budget ENFORCED before anything is
 * sent). Pure: the caller hands it the worst-case function (`dissectPieceWorstCase` in `./cost.ts`), so nothing that
 * replays or grades a dissection loads the pricing.
 *
 *   1. The unit is read up to `textMax` characters, cut at its last line break at or before the bound; past it the rest
 *      is unread and the cut is NAMED (`textCut`, `readChars`), never silent. A unit of nothing but whitespace is
 *      EMPTY_TEXT: nothing to read and nothing sent. That is asked of the whole unit, never of its read part: a unit
 *      whose first `textMax` characters are whitespace and whose text lies past them plans no piece and is CUT.
 *   2. It is cut into PIECES of at most `maxChars`, each an exact slice of the unit with its offset, so every quote a
 *      call keeps is placed in the unit's own text. A cut goes at the last PRIMARY break within the bound (a tercet's
 *      first line in verse, a paragraph's in prose), else the last SECONDARY one (any line in verse, and in an author's
 *      work, where a paragraph is a line), else a sentence's end, else a space, and never inside a surrogate pair.
 *      Whitespace at a piece's start is skipped and at its end trimmed; every other character is in exactly one piece.
 *   3. A piece whose worst case, with the entity block at its whole cap, is past the budget is HALVED (down to
 *      `minChars`); a piece too short to halve has its entity block's cap halved instead, down to no block at all; a
 *      piece that fits neither way refuses the WHOLE unit (CALL_OVER_BUDGET), with the least that piece's call would
 *      cost (the smallest of its worst cases), and nothing is sent for any of it. This order (pieces, then the entity
 *      block, then refusal) is the roadmap's.
 *
 * At the default model and bounds every 8,000-character piece fits at the block's whole cap, so halving happens only
 * for a dearer configured model or text of wide characters.
 *
 * DEVIATION (recorded in the implementation note): the roadmap says "a book cut by 4.0's `chunkBlocks`". That lays its
 * text out anew and gives offsets into the new layout, while every offset stored here must be into the unit's own file
 * (8.2's mount gate reads the committed text). So the pieces keep 4.0's bound and its preference for paragraph breaks,
 * over the unit's own text.
 */
import type { PositionKind, PositionScheme } from './unit-text';

/** Where a text may be cut, as offsets of a line's first character: the preferred breaks, and the ones taken when none of those is in reach. */
export interface PieceBreaks {
    readonly primary: readonly number[];
    readonly secondary: readonly number[];
}

/** One piece of a unit: an exact slice, and its offset into the unit. */
export interface UnitPiece {
    readonly text: string;
    readonly offset: number;
}

const isWhitespace = (code: number) => code === 0x20 || (code >= 0x09 && code <= 0x0d) || code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff;
const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const SENTENCE_END: ReadonlySet<number> = new Set([0x2e, 0x21, 0x3f]);
/** Closing marks that may stand between a sentence's end and the space after it (`."`, `?’`, `!)`). */
const CLOSERS: ReadonlySet<number> = new Set([0x22, 0x27, 0x29, 0x5d, 0x2019, 0x201d, 0xbb]);

/**
 * A text's breaks. LINE (verse): a line after a blank line is primary (a tercet starts there), every line is secondary.
 * PARAGRAPH (prose): a line after a blank line is primary (a paragraph starts there), and nothing is secondary, since a
 * prose line break inside a paragraph is only the file's wrapping. CHARACTER (an author's work): as prose, and every
 * line is secondary too, since an author's paragraph is often one line.
 */
export function pieceBreaksOf(text: string, kind: PositionKind): PieceBreaks {
    const primary: number[] = [];
    const secondary: number[] = [];
    let start = 0;
    let previousBlank = true;
    let first = true;
    for (;;) {
        const nl = text.indexOf('\n', start);
        const end = nl < 0 ? text.length : nl;
        const blank = text.slice(start, end).trim() === '';
        if (!first && !blank) {
            if (previousBlank) primary.push(start);
            if (kind !== 'PARAGRAPH') secondary.push(start);
        }
        previousBlank = blank;
        first = false;
        if (nl < 0) break;
        start = nl + 1;
    }
    return { primary, secondary };
}

/** The last break in `breaks` (ascending) that is above `start` and at most `limit`, or -1. */
function lastBreak(breaks: readonly number[], start: number, limit: number): number {
    let lo = 0;
    let hi = breaks.length - 1;
    let found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (breaks[mid] <= limit) {
            found = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return found >= 0 && breaks[found] > start ? breaks[found] : -1;
}

/** Where a piece that starts at `start` and may run to `limit` ends: a break, a sentence's end, a space, or the bound. */
function cutAt(text: string, start: number, limit: number, breaks: PieceBreaks): number {
    const primary = lastBreak(breaks.primary, start, limit);
    if (primary > 0) return primary;
    const secondary = lastBreak(breaks.secondary, start, limit);
    if (secondary > 0) return secondary;
    let space = -1;
    for (let i = limit - 1; i > start; i--) {
        if (!isWhitespace(text.charCodeAt(i))) continue;
        if (space < 0) space = i;
        let j = i - 1;
        while (j > start && CLOSERS.has(text.charCodeAt(j))) j--;
        if (SENTENCE_END.has(text.charCodeAt(j))) return i;
    }
    if (space > 0) return space;
    let end = limit;
    if (isHighSurrogate(text.charCodeAt(end - 1)) && end - 1 > start) end -= 1;
    return end;
}

/** `text` cut into pieces of at most `max` characters at `breaks`, each with its offset (plus `base`) into the whole. */
export function piecesOf(text: string, max: number, breaks: PieceBreaks, base = 0): UnitPiece[] {
    const out: UnitPiece[] = [];
    let start = 0;
    while (start < text.length) {
        while (start < text.length && isWhitespace(text.charCodeAt(start))) start++;
        if (start >= text.length) break;
        const end = text.length - start <= max ? text.length : cutAt(text, start, start + max, breaks);
        const piece = text.slice(start, end).trimEnd();
        if (piece !== '') out.push({ text: piece, offset: base + start });
        start = end;
    }
    return out;
}

/** One planned call: its piece, the entity block's cap in bytes, and the call's worst case at that cap. */
export interface PlannedPiece {
    readonly text: string;
    readonly offset: number;
    readonly blockBytes: number;
    readonly worstMicroUsd: number;
}

export type DissectPlan =
    | { readonly ok: true; readonly pieces: readonly PlannedPiece[]; readonly textCut: boolean; readonly readChars: number; readonly blockCut: boolean }
    | { readonly ok: false; readonly reason: 'CALL_OVER_BUDGET'; readonly worstMicroUsd: number; readonly textCut: boolean; readonly readChars: number }
    | { readonly ok: false; readonly reason: 'EMPTY_TEXT' };

/**
 * How much of a unit's text is read: all of it within `textMax`; past it, up to its last line break within the bound,
 * else as a piece is cut. The planner and the replay (`./run.ts`) read a unit to the same point with it.
 */
export function readLengthOf(text: string, textMax: number, kind: PositionKind): number {
    if (text.length <= textMax) return text.length;
    const breaks = pieceBreaksOf(text, kind);
    const all = [...breaks.primary, ...breaks.secondary].sort((a, b) => a - b);
    const at = lastBreak(all, 0, textMax);
    return at > 0 ? at : cutAt(text, 0, textMax, { primary: [], secondary: [] });
}

/** Plan a unit's calls within the per-call budget (rule 9): pieces, then halved pieces, then a smaller entity block, else refused. */
export function planDissectPieces(input: {
    readonly text: string;
    readonly positions: PositionScheme;
    readonly budgetMicroUsd: number;
    readonly maxChars: number;
    readonly minChars: number;
    readonly textMax: number;
    readonly blockBytesMax: number;
    readonly worst: (pieceText: string, blockBytes: number) => number;
}): DissectPlan {
    const kind = input.positions.kind;
    // EMPTY_TEXT is decided on the WHOLE unit (rule 6): a unit whose read prefix is whitespace but which holds text past
    // the bound is not empty, it is cut, and the plan says so (`textCut`, no pieces).
    if (input.text.trim() === '') return { ok: false, reason: 'EMPTY_TEXT' };
    const readChars = readLengthOf(input.text, input.textMax, kind);
    const textCut = readChars < input.text.length;
    const text = input.text.slice(0, readChars);
    const queue: UnitPiece[] = piecesOf(text, input.maxChars, pieceBreaksOf(text, kind));
    const pieces: PlannedPiece[] = [];
    let blockCut = false;
    while (queue.length > 0) {
        const piece = queue.shift()!;
        const whole = input.worst(piece.text, input.blockBytesMax);
        if (whole <= input.budgetMicroUsd) {
            pieces.push({ text: piece.text, offset: piece.offset, blockBytes: input.blockBytesMax, worstMicroUsd: whole });
            continue;
        }
        // Halved, never below `minChars`: a piece of at most `minChars` is one piece when cut at that bound, so halving
        // stops there by itself, and the block's cap is halved instead.
        const halves = piecesOf(piece.text, Math.max(input.minChars, Math.ceil(piece.text.length / 2)), pieceBreaksOf(piece.text, kind), piece.offset);
        if (halves.length > 1) {
            queue.unshift(...halves);
            continue;
        }
        let fitted: PlannedPiece | null = null;
        let smallest = whole;
        for (let cap = Math.floor(input.blockBytesMax / 2); fitted === null; cap = Math.floor(cap / 2)) {
            const worst = input.worst(piece.text, cap);
            smallest = Math.min(smallest, worst);
            if (worst <= input.budgetMicroUsd) fitted = { text: piece.text, offset: piece.offset, blockBytes: cap, worstMicroUsd: worst };
            else if (cap === 0) break;
        }
        if (fitted === null) return { ok: false, reason: 'CALL_OVER_BUDGET', worstMicroUsd: smallest, textCut, readChars };
        blockCut = true;
        pieces.push(fitted);
    }
    return { ok: true, pieces, textCut, readChars, blockCut };
}
