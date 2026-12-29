/**
 * What a `number` field takes (12.3, D74), pure and client-safe, so the box on the page and the write path judge a figure
 * by one rule.
 *
 * A figure is kept exactly as the author gave it or refused by code: never rounded, never clamped. 0 is a figure; an
 * empty field is no figure, and nothing here turns one into the other.
 */

/** The largest bound a template may give: every figure within it keeps three decimals exactly as a JSON number. */
export const NUMBER_BOUND_MAX = 1_000_000_000;
export const NUMBER_DECIMALS_MAX = 3;

export interface NumberRules {
    readonly min: number;
    readonly max: number;
    readonly decimals: number;
}

export type NumberRefusal = 'NOT_A_NUMBER' | 'OUT_OF_RANGE' | 'TOO_MANY_DECIMALS';

/** Why this value is not one the field takes, or null when it is. */
export function numberRefusal(rules: NumberRules, input: unknown): NumberRefusal | null {
    if (typeof input !== 'number' || !Number.isFinite(input)) return 'NOT_A_NUMBER';
    if (input < rules.min || input > rules.max) return 'OUT_OF_RANGE';
    return Number(input.toFixed(rules.decimals)) === input ? null : 'TOO_MANY_DECIMALS';
}

const WRITTEN_NUMBER = /^-?\d{1,15}(?:\.\d{1,15})?$/;

/** Digits a JSON number keeps exactly: text with more would be read as a neighbour of itself. */
const EXACT_DIGITS = 15;

/**
 * Text that is EXACTLY a number ("12", "-0.5"), as a number; anything else (words, a unit, "1e3", "1,5") is null, never a
 * guess. So is text with more digits than a number keeps: "999999999.00000001" would come back rounded to a whole number.
 */
export function writtenNumber(text: string): number | null {
    const t = text.trim();
    if (!WRITTEN_NUMBER.test(t)) return null;
    const digits = (t.includes('.') ? t.replace(/0+$/, '') : t).replace(/[-.]/g, '').replace(/^0+/, '');
    if (digits.length > EXACT_DIGITS) return null;
    const n = Number(t);
    return n === 0 ? 0 : n;
}
