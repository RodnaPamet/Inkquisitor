/**
 * A stored field value as the plain text word search and a share link read (12.3): a figure with its unit, a condition
 * as its sentence with its entries' names as they stand, and every other type as `fieldValuePlainText` reads it.
 *
 * Apart from `plain-text.ts` because the prose checks read a scene through that file, so an edit there moves
 * `PROSE_RULES_VERSION` and puts every book's stored checks out of date; no scene holds either type.
 */
import type { EntryNames } from '@/lib/bible/condition';
import type { FieldValue } from '@/lib/bible/field-values';
import type { FieldDef } from '@/lib/bible/template-schema';
import { NO_ENTRY_NAMES, typedValueText } from '@/lib/bible/value-text';
import { fieldValuePlainText, HtmlTextReader } from './plain-text';

export function storedValuePlainText(def: FieldDef, value: FieldValue, html: HtmlTextReader = new HtmlTextReader(), names: EntryNames = NO_ENTRY_NAMES): string {
    return typedValueText(def, value, names) ?? fieldValuePlainText(def, value, html);
}
