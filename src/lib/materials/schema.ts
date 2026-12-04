/**
 * A material call's answer (Phase 6.3, D40): the draft as items — a sentence each (a keyword for KEYWORDS) —
 * each citing the tags of the data it rests on (`A1` an answer, `F1` a bible fact, `B1` a book field). The
 * output schema is code within 2.1's structured-output limits; the parse is per item, so one malformed item
 * costs that item only.
 */
import { z } from 'zod';

/** A data tag: what the call is shown (`prompt.ts`), never an id. */
export const MATERIAL_TAG = /^[ABF][1-9][0-9]{0,2}$/;

export const MaterialOutputItemSchema = z
    .object({
        text: z.string().max(2_000),
        cites: z.array(z.string().max(8)).max(12),
        newParagraph: z.boolean(),
    })
    .strict();
export type MaterialOutputItem = z.infer<typeof MaterialOutputItemSchema>;

export const MaterialOutputSchema = z.object({ items: z.array(MaterialOutputItemSchema).max(60) }).strict();

/** The items of a raw answer, each parsed on its own; `malformed` counts what was dropped. */
export function parseMaterialOutput(raw: unknown): { items: MaterialOutputItem[]; malformed: number } {
    const list = raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
    const items: MaterialOutputItem[] = [];
    let malformed = 0;
    for (const item of list.slice(0, 60)) {
        const parsed = MaterialOutputItemSchema.safeParse(item);
        if (!parsed.success) malformed++;
        else items.push(parsed.data);
    }
    return { items, malformed: malformed + Math.max(0, list.length - 60) };
}
