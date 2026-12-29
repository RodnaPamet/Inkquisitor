/**
 * A bible version's snapshot: the element and every one of its fields at the
 * moment of a save (Phase 1.1).
 *
 * Stored as a JSON STRING in `BibleEntryVersion.snapshot`, a column of the
 * encrypted-fields manifest: the encryption extension seals strings, so the
 * snapshot is serialised here first and sealed whole, rather than kept as a
 * JSON column whose leaves no extension would reach. Reading one back parses
 * it against the schema below; a snapshot this code cannot read is an error,
 * never a silent empty element.
 *
 * Fields are in template order (then key), so two saves of the same state
 * serialise identically.
 *
 * `orderRank` (Phase 3.2, decision D22) is an ordered kind's place in its
 * story order, written only when the element has one: a snapshot of an
 * element that was never placed serialises exactly as it did before 3.2. A
 * reorder is a save of the element, so its version records where it went.
 *
 * TWO FORMATS (12.3). Format 2 is written only when a field holds a condition; every other snapshot is format 1, byte for
 * byte as before, and a format 2 snapshot that holds no condition is one nothing wrote, so it is refused. A value neither can hold is an error when the snapshot is built.
 */
import { z } from 'zod';
import { BIBLE_ELEMENT_STATUSES, SHIPPED_KINDS } from './kinds';
import { isCondition, type Condition } from './condition';
import type { FieldValue } from './field-values';
import { isStoredFieldValue } from './value-shape';

export const SNAPSHOT_FORMAT = 1;
/** A field holds a condition (12.3). */
export const SNAPSHOT_FORMAT_CONDITIONS = 2;

const plainValue = z.union([z.string(), z.number(), z.array(z.string())]);
const anyValue = z.union([plainValue, z.custom<Condition>(isCondition)]);

const elementShape = z
    .object({
        kind: z.enum(SHIPPED_KINDS),
        name: z.string(),
        slug: z.string(),
        status: z.enum(BIBLE_ELEMENT_STATUSES),
        summary: z.string().nullable(),
        customLabel: z.string().nullable(),
        orderRank: z.string().optional(),
    })
    .strict();

export const snapshotSchema = z.discriminatedUnion('format', [
    z
        .object({
            format: z.literal(SNAPSHOT_FORMAT),
            element: elementShape,
            fields: z.array(z.object({ key: z.string(), order: z.number().int(), value: plainValue }).strict()),
        })
        .strict(),
    z
        .object({
            format: z.literal(SNAPSHOT_FORMAT_CONDITIONS),
            element: elementShape,
            fields: z.array(z.object({ key: z.string(), order: z.number().int(), value: anyValue }).strict()).refine((fields) => fields.some((f) => isCondition(f.value))),
        })
        .strict(),
]);

export interface BibleSnapshot {
    format: typeof SNAPSHOT_FORMAT | typeof SNAPSHOT_FORMAT_CONDITIONS;
    element: z.infer<typeof elementShape>;
    fields: Array<{ key: string; order: number; value: FieldValue }>;
}

export interface SnapshotInput {
    element: Omit<BibleSnapshot['element'], 'orderRank'> & { orderRank?: string | null };
    fields: ReadonlyArray<{ key: string; order: number; value: FieldValue }>;
}

export function buildSnapshot(input: SnapshotInput): BibleSnapshot {
    for (const f of input.fields) if (!isStoredFieldValue(f.value)) throw new Error(`bible snapshot cannot hold the value of field ${f.key}`);
    const fields = [...input.fields]
        .sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
        .map((f) => ({ key: f.key, order: f.order, value: f.value }));
    const { kind, name, slug, status, summary, customLabel, orderRank } = input.element;
    return {
        format: fields.some((f) => isCondition(f.value)) ? SNAPSHOT_FORMAT_CONDITIONS : SNAPSHOT_FORMAT,
        element: { kind, name, slug, status, summary, customLabel, ...(orderRank ? { orderRank } : {}) },
        fields,
    };
}

export function serialiseSnapshot(snapshot: BibleSnapshot): string {
    return JSON.stringify(snapshot);
}

export class SnapshotUnreadableError extends Error {
    constructor() {
        super('bible version snapshot does not match the snapshot format');
        this.name = 'SnapshotUnreadableError';
    }
}

export function parseSnapshot(stored: string): BibleSnapshot {
    let raw: unknown;
    try {
        raw = JSON.parse(stored);
    } catch {
        throw new SnapshotUnreadableError();
    }
    const parsed = snapshotSchema.safeParse(raw);
    if (!parsed.success) throw new SnapshotUnreadableError();
    return parsed.data;
}
