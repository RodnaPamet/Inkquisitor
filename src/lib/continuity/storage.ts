/**
 * Continuity's author text as it is STORED (Phase 4.2, D28): sanitised at the
 * usecase layer before it is written (`plainLine` / `plainBlock` over
 * `sanitizePlainText`), bounded, and encrypted by the extension (the columns
 * are in `src/lib/security/encrypted-fields.ts`). Each function is the one its
 * repository's writers call (`encrypted-field-sanitiser-coverage`).
 */
import { plainBlock, plainLine } from '@/lib/bible/text';
import { EXPLANATION_MAX, THREAD_DROP_REASON_MAX, THREAD_NOTE_MAX, THREAD_TITLE_MAX } from './vocabulary';

export class ContinuityTextNotStorableError extends Error {
    constructor(readonly what: string) {
        super(`nothing storable: ${what}`);
        this.name = 'ContinuityTextNotStorableError';
    }
}

function clip(text: string, max: number): string {
    return text.length > max ? text.slice(0, max).trimEnd() : text;
}

/** A letter, a digit, punctuation or a symbol: a character a reader sees. */
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{P}\p{S}]/u;

/**
 * Characters that draw nothing although Unicode may file them as letters or symbols: every default-ignorable code
 * point (the Hangul fillers U+115F, U+1160, U+3164 and U+FFA0 are letters, Lo; U+034F and U+180E are among them too)
 * and U+2800 BRAILLE PATTERN BLANK (a symbol, So). Removed before the visible test, never from the stored title.
 */
const BLANK_CHARACTERS = /[\p{Default_Ignorable_Code_Point}\u2800]/gu;

/**
 * Does a thread title hold a character a reader can see (A-49)? A title of only zero-width or format characters
 * (U+200B, U+2060, a bidi control), blank fillers (U+3164, U+2800: `BLANK_CHARACTERS`), combining marks or separators
 * survives the sanitiser as a non-empty string and would be stored as a title nobody can read. Shared by the author's
 * writes, an accepted proposal and the bible fact call's proposals (`validateBibleThreads`), so no path stores what
 * another refuses.
 */
export function threadTitleVisible(title: string): boolean {
    return VISIBLE_CHARACTER.test(title.replace(BLANK_CHARACTERS, ''));
}

/**
 * A thread's title (one line, required), note (a block, or null) and — Phase 6.1 (D38) — why it was dropped on purpose
 * (one bounded line, or null; a reason that sanitises to nothing is null, which the usecase refuses for a drop), as the
 * author or an accepted proposal gives them.
 */
export function sanitiseThreadForStorage(input: { title: string; note: string | null; dropReason?: string | null }): { title: string; note: string | null; dropReason: string | null } {
    const title = clip(plainLine(input.title.slice(0, THREAD_TITLE_MAX * 4)), THREAD_TITLE_MAX);
    if (!threadTitleVisible(title)) throw new ContinuityTextNotStorableError('title');
    const note = input.note === null ? null : clip(plainBlock(input.note.slice(0, THREAD_NOTE_MAX * 4)), THREAD_NOTE_MAX) || null;
    const dropReason = input.dropReason === undefined || input.dropReason === null ? null : clip(plainLine(input.dropReason.slice(0, THREAD_DROP_REASON_MAX * 4)), THREAD_DROP_REASON_MAX) || null;
    return { title, note, dropReason };
}

/**
 * A proposed thread's title and quote, sanitised again as it is written (`validateBibleThreads` sanitised the title
 * once). The quote is the version's own rendered slice (already sanitised text): re-sanitising it would move the span,
 * so it is kept as that slice and only checked to hold words.
 */
export function sanitiseThreadProposalForStorage<T extends { title: string | null; quote: string }>(p: T): T {
    if (plainLine(p.quote) === '') throw new ContinuityTextNotStorableError('quote');
    const title = p.title === null ? null : clip(plainLine(p.title), THREAD_TITLE_MAX);
    if (title !== null && !threadTitleVisible(title)) throw new ContinuityTextNotStorableError('title');
    return { ...p, title };
}

/** The author's explanation of a contradiction they resolved as "both true": one bounded block, required. */
export function sanitiseExplanationForStorage(text: string): string {
    const out = clip(plainLine(text.slice(0, EXPLANATION_MAX * 4)), EXPLANATION_MAX);
    if (out === '') throw new ContinuityTextNotStorableError('explanation');
    return out;
}
