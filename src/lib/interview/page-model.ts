/**
 * What an interview page hands its client component about the book's
 * templates (Phase 2.4): the kinds' labels and, for the kinds a scope holds,
 * each field's label. Product text from the template registry, read on the
 * server (`src/lib/bible/ui-model.ts`), never the registry in the browser.
 */
import type { BibleKind } from '@/lib/bible/kinds';
import { STORED_KINDS } from '@/lib/bible/kinds';
import { templateOrNull } from '@/lib/bible/templates';
import { fieldDefsFor } from '@/lib/bible/ui-model';

/** The label of a kind this version has no template for (12.2): nothing else is known of it. */
export const UNKNOWN_KIND_LABEL = 'Unknown kind';

/** Every stored kind's label, so a page never meets a kind it cannot name. */
export function kindLabels(): Record<BibleKind, string> {
    return Object.fromEntries(STORED_KINDS.map((k) => [k, templateOrNull(k)?.label ?? UNKNOWN_KIND_LABEL])) as Record<BibleKind, string>;
}

export function fieldLabelsFor(kinds: Iterable<BibleKind>): Partial<Record<BibleKind, Record<string, string>>> {
    const out: Partial<Record<BibleKind, Record<string, string>>> = {};
    for (const kind of new Set(kinds)) if (templateOrNull(kind)) out[kind] = Object.fromEntries(fieldDefsFor(kind).map((f) => [f.key, f.label]));
    return out;
}
