/**
 * How a figure or a condition reads in plain text (12.3, D74), in ONE place: history, the PDF, the Markdown body, search,
 * a share link, the model's data blocks, facts and the research index all word them through here.
 *
 * A figure is its number and its unit ("12 minutes"). A condition is one sentence with the names of its entries as they
 * stand now ("Grapple Hook, or both Lamp and Rope"); an entry that was deleted has none and reads as deleted. Every other
 * type is the caller's to word, and answers null.
 *
 * Pure and client-safe. A caller hands the names it has; `usecases/condition-names.ts` reads the ones it does not.
 */
import { conditionAtoms, conditionSentence, type Condition, type EntryNames } from './condition';
import type { FieldValue } from './field-values';
import type { FieldDef } from './template-schema';
import { numberText, type NumberUnit } from './units';
import { isConditionValue } from './value-shape';

/** No names: for values that hold no condition (every value of a book). */
export const NO_ENTRY_NAMES: EntryNames = new Map();

/** The words for a `number` or `condition` field's value, or null for a value of any other type. */
export function typedValueText(def: { type: FieldDef['type']; unit?: NumberUnit } | undefined, value: FieldValue, names: EntryNames): string | null {
    // Whatever the template says now, a condition is never shown as its JSON or its ids.
    if (isConditionValue(value)) return conditionSentence(value, names);
    return def?.type === 'number' && def.unit !== undefined && typeof value === 'number' ? numberText(value, def.unit) : null;
}

/** The ids of every entry the conditions among these values name. */
export function conditionEntryIds(values: Iterable<unknown>): string[] {
    const ids = new Set<string>();
    for (const value of values) {
        if (isConditionValue(value as FieldValue)) for (const atom of conditionAtoms(value as Condition)) ids.add(atom.id);
    }
    return [...ids];
}
