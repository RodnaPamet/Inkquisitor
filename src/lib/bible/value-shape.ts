/**
 * What a stored field value is, by its shape alone (12.3): client-safe and pure, so a page asks it without bringing the
 * write path's sanitiser with it (`field-values.ts`, server only).
 */
import { isCondition, type Condition } from './condition';
import type { FieldValue } from './field-values';

/** A stored value that is a condition: the one shape that is neither text, a figure nor a list. */
export function isConditionValue(value: FieldValue | null | undefined): value is Condition {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether this is a value a field can hold at all: text, a finite figure, a list of text, or a condition within its bounds. */
export function isStoredFieldValue(value: unknown): value is FieldValue {
    if (typeof value === 'string') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) return value.every((v) => typeof v === 'string');
    return isCondition(value);
}
