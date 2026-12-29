/**
 * A bible field's value, checked against the field's type and sanitised,
 * before it is stored (Phase 1.1).
 *
 *   text       one line of plain text           sanitizePlainText, ≤ TEXT_MAX
 *   richtext   the editor's HTML                sanitizeRichTextHtml, ≤ RICHTEXT_MAX
 *   list       an array of plain-text items     each sanitizePlainText, ≤ LIST_ITEMS_MAX items of ≤ LIST_ITEM_MAX
 *   choice     one option's `value`             must be one the template offers
 *   scale      a whole number 1..5              nothing else
 *   number     a figure in the template's       kept exactly or refused, never rounded (`number-field.ts`, 12.3)
 *              bounds, its unit the template's
 *   condition  a tree of atoms over entries     its shape and bounds here (`condition.ts`, 12.3); that each atom names an
 *                                               entry of this project is asked by the write path, which can look
 *
 * Rich text whose markup nests past the sanitiser's bound (`HTML_NESTING_MAX`,
 * audit A-113) is refused TOO_LONG before it is parsed: the parse is quadratic
 * in depth. (A plain value that deep is kept as its characters, `sanitize.ts`.)
 *
 * An empty value — `null`, a blank string, a list of blank items, rich text
 * with no text left once sanitised — CLEARS the field (0 is a figure and never does): the caller deletes its
 * row rather than storing an empty one, so "filled" always means "has a row".
 *
 * Sanitising happens HERE, at the boundary every write path crosses
 * (`normaliseFieldValue` is called by the element usecases for a manual save
 * and a restore alike), so no stored value skips it. A value the sanitiser
 * empties (`<script>…</script>` alone) clears the field rather than storing
 * nothing in particular.
 *
 * Stored as JSON (`encodeFieldValue`), so the type survives the round trip
 * through the encrypted string column.
 */
import { sanitizePlainText, sanitizeRichTextHtml, sanitizerNestingWithin } from '@/lib/security/sanitize';
import { canonicalCondition, parseCondition, type Condition, type ConditionRefusal } from './condition';
import { numberRefusal, type NumberRefusal } from './number-field';
import type { FieldDef } from './template-schema';
import { plainLine, stripControlChars } from './text';
import { isConditionValue } from './value-shape';

export const TEXT_MAX = 2_000;
export const RICHTEXT_MAX = 100_000;
export const LIST_ITEMS_MAX = 50;
export const LIST_ITEM_MAX = 500;
export const SCALE_MIN = 1;
export const SCALE_MAX = 5;

/**
 * Raw input may be up to this many times a stored bound: the room markup
 * (and entities) the sanitiser removes may take. Past it a value is refused
 * BEFORE it is sanitised, so the cost of refusing a huge value is a length
 * check, not a parse.
 */
export const RAW_INPUT_FACTOR = 4;

/** The largest raw string any field type accepts (rich text's). */
export function rawStringMax(): number {
    return Math.max(TEXT_MAX, RICHTEXT_MAX) * RAW_INPUT_FACTOR;
}

/** The largest raw list item. */
export function rawListItemMax(): number {
    return LIST_ITEM_MAX * RAW_INPUT_FACTOR;
}

export type FieldValue = string | number | string[] | Condition;

export type FieldValueResult = { ok: true; value: FieldValue | null } | { ok: false; reason: FieldValueRefusal };

export type FieldValueRefusal =
    | 'NOT_A_STRING'
    | 'TOO_LONG'
    | 'NOT_A_LIST'
    | 'TOO_MANY_ITEMS'
    | 'ITEM_NOT_A_STRING'
    | 'ITEM_TOO_LONG'
    | 'NOT_AN_OPTION'
    | 'NOT_A_WHOLE_NUMBER'
    | 'OUT_OF_RANGE'
    | NumberRefusal
    | ConditionRefusal;

const refuse = (reason: FieldValueRefusal): FieldValueResult => ({ ok: false, reason });

/** Is there any text in this HTML once the tags are gone? */
function hasText(html: string): boolean {
    return sanitizePlainText(html).trim().length > 0;
}

/**
 * The value to store for `field`, or why it is refused. Length limits apply to
 * the SANITISED value, the one stored; an input over the limit only because
 * of markup the sanitiser drops is accepted, up to RAW_INPUT_FACTOR times the
 * limit. Past that the RAW value is refused before the sanitiser sees it.
 */
export function normaliseFieldValue(field: FieldDef, input: unknown): FieldValueResult {
    if (input === null || input === undefined) return { ok: true, value: null };
    switch (field.type) {
        case 'text': {
            if (typeof input !== 'string') return refuse('NOT_A_STRING');
            if (input.length > TEXT_MAX * RAW_INPUT_FACTOR) return refuse('TOO_LONG');
            const value = plainLine(input);
            if (value.length > TEXT_MAX) return refuse('TOO_LONG');
            return { ok: true, value: value.length === 0 ? null : value };
        }
        case 'richtext': {
            if (typeof input !== 'string') return refuse('NOT_A_STRING');
            if (input.length > RICHTEXT_MAX * RAW_INPUT_FACTOR) return refuse('TOO_LONG');
            // Markup nested past the parser's bound is refused, never stored as its characters (A-113).
            if (!sanitizerNestingWithin(input)) return refuse('TOO_LONG');
            const value = stripControlChars(sanitizeRichTextHtml(input)).trim();
            if (value.length > RICHTEXT_MAX) return refuse('TOO_LONG');
            return { ok: true, value: hasText(value) ? value : null };
        }
        case 'list': {
            if (!Array.isArray(input)) return refuse('NOT_A_LIST');
            if (input.length > LIST_ITEMS_MAX) return refuse('TOO_MANY_ITEMS');
            // Every item's type and raw length first, so nothing is sanitised for a list refused anyway.
            for (const item of input) {
                if (typeof item !== 'string') return refuse('ITEM_NOT_A_STRING');
                if (item.length > rawListItemMax()) return refuse('ITEM_TOO_LONG');
            }
            const items: string[] = [];
            for (const item of input as string[]) {
                const value = plainLine(item);
                if (value.length > LIST_ITEM_MAX) return refuse('ITEM_TOO_LONG');
                if (value.length > 0) items.push(value);
            }
            return { ok: true, value: items.length === 0 ? null : items };
        }
        case 'choice': {
            if (typeof input !== 'string') return refuse('NOT_A_STRING');
            if (input === '') return { ok: true, value: null };
            return field.options.some((o) => o.value === input) ? { ok: true, value: input } : refuse('NOT_AN_OPTION');
        }
        case 'scale': {
            if (typeof input !== 'number' || !Number.isInteger(input)) return refuse('NOT_A_WHOLE_NUMBER');
            if (input < SCALE_MIN || input > SCALE_MAX) return refuse('OUT_OF_RANGE');
            return { ok: true, value: input };
        }
        case 'number': {
            const refusal = numberRefusal(field, input);
            // `+ 0` turns -0, which JSON writes as 0, into the 0 it is.
            return refusal === null ? { ok: true, value: (input as number) + 0 } : refuse(refusal);
        }
        case 'condition':
            return parseCondition(input);
    }
}

/** The stored form: JSON of the normalised value. */
export function encodeFieldValue(value: FieldValue): string {
    return isConditionValue(value) ? canonicalCondition(value) : JSON.stringify(value);
}

/** The stored form back to a value; a row that does not parse reads as its raw text rather than failing the read. */
export function decodeFieldValue(stored: string): FieldValue {
    try {
        const parsed: unknown = JSON.parse(stored);
        if (typeof parsed === 'string' || typeof parsed === 'number') return parsed;
        if (Array.isArray(parsed) && parsed.every((v) => typeof v === 'string')) return parsed as string[];
        const condition = parseCondition(parsed);
        if (condition.ok) return condition.value;
    } catch {
        // fall through
    }
    return stored;
}

/** Two values the same? (lists compared item by item, conditions by their canonical text) */
export function sameFieldValue(a: FieldValue | null, b: FieldValue | null): boolean {
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
    if (isConditionValue(a) && isConditionValue(b)) return canonicalCondition(a) === canonicalCondition(b);
    return a === b;
}
