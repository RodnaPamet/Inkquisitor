/**
 * "THE NEXT SUGGESTED TOPIC" of a session reminder (Phase 7.2, D44), computed by code from counts alone.
 *
 * For every (kind, field) of a kind the book holds an element of, `empty` is how many of the kind's elements store
 * nothing for the field. The topic is the field with the highest score, 4.3's gap weight without its fact and
 * relation signals (a reminder reads aggregates only, and decrypts nothing):
 *
 *   score = (10 + 10·dependents + 5·required) · empty / elements
 *
 * ties broken by the kinds' fixed order, then the field's order. The answer is the kind's and the field's LABELS —
 * the templates' words, never the author's (`REMINDER_TOPIC_NAMES`) — or null when nothing is open (a book with no
 * elements, or none with an empty field): a reminder then names no topic (rule 6: nothing is not a suggestion).
 *
 * Pure. No imports of the database or the model layer.
 */
import { interviewableKindsFor, type BibleKind, type ProjectMedium } from '@/lib/bible/kinds';
import type { FieldDef } from '@/lib/bible/template-schema';
import { dependentsOf } from '@/lib/gap-hunt/candidates';

export interface NextTopicInput {
    /** The project's medium (12.1): the kinds asked about, in their order. A kind with no craft pack is never suggested, since no session could be started on it (12.4); since 12.5a every shipped game kind has one. */
    readonly medium: ProjectMedium;
    /** Elements per kind. */
    readonly counts: ReadonlyMap<BibleKind, number>;
    /** Elements of a kind that store a value for a field key. */
    readonly filled: ReadonlyArray<{ kind: BibleKind; key: string; n: number }>;
    readonly template: (kind: BibleKind) => { readonly label: string; readonly fields: readonly FieldDef[] };
}

export interface NextTopic {
    kind: BibleKind;
    kindLabel: string;
    fieldKey: string;
    fieldLabel: string;
}

export function nextTopic(input: NextTopicInput): NextTopic | null {
    const filled = new Map(input.filled.map((f) => [`${f.kind}\u0000${f.key}`, f.n]));
    let best: (NextTopic & { score: number }) | null = null;
    for (const kind of interviewableKindsFor(input.medium)) {
        const elements = input.counts.get(kind) ?? 0;
        if (elements <= 0) continue;
        const template = input.template(kind);
        for (const field of [...template.fields].sort((a, b) => a.order - b.order)) {
            const empty = Math.max(0, elements - (filled.get(`${kind}\u0000${field.key}`) ?? 0));
            if (empty === 0) continue;
            const weight = 10 + 10 * dependentsOf(template.fields, field.key) + (field.required ? 5 : 0);
            const score = (weight * empty) / elements;
            if (!best || score > best.score) best = { kind, kindLabel: template.label, fieldKey: field.key, fieldLabel: field.label, score };
        }
    }
    if (!best) return null;
    return { kind: best.kind, kindLabel: best.kindLabel, fieldKey: best.fieldKey, fieldLabel: best.fieldLabel };
}
