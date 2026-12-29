/**
 * A relation version's snapshot (Phase 3.3, decision D24): the relation —
 * its type, its two ends, its note and every one of its fields — at the moment
 * of a save.
 *
 * Stored as a JSON STRING in `BibleRelationVersion.snapshot` (an encrypted
 * column: the extension seals strings, so it is serialised here and sealed
 * whole), as an element's snapshot is. Fields are in template order (then
 * key), so two saves of the same state serialise identically. A snapshot this
 * code cannot read is an error, never a silent empty relation.
 *
 * TWO FORMATS (12.3). Format 1 holds text alone, as every relation did before a relation field could be a number or a
 * condition, and is still what an all-text relation is written as, byte for byte. Format 2 holds any field value, and is
 * read only where one is not text: a state has one format, so nothing else wrote it.
 * `buildRelationSnapshot` THROWS on a value neither can hold: a value left out would be a save whose history lost it
 * with no error.
 */
import { z } from 'zod';
import type { FieldValue } from './field-values';
import { isStoredFieldValue } from './value-shape';

/** Text alone. */
export const RELATION_SNAPSHOT_FORMAT = 1;
/** Any field value: written only when one is not text. */
export const RELATION_SNAPSHOT_FORMAT_VALUES = 2;

const relationShape = z.object({ type: z.string(), fromElementId: z.string(), toElementId: z.string(), note: z.string().nullable() }).strict();

const textSnapshotSchema = z
    .object({
        format: z.literal(RELATION_SNAPSHOT_FORMAT),
        relation: relationShape,
        fields: z.array(z.object({ key: z.string(), order: z.number().int(), value: z.string() }).strict()),
    })
    .strict();

const valuesSnapshotSchema = z
    .object({
        format: z.literal(RELATION_SNAPSHOT_FORMAT_VALUES),
        relation: relationShape,
        fields: z.array(z.object({ key: z.string(), order: z.number().int(), value: z.custom<FieldValue>(isStoredFieldValue) }).strict()).refine((fields) => fields.some((f) => typeof f.value !== 'string')),
    })
    .strict();

export const relationSnapshotSchema = z.discriminatedUnion('format', [textSnapshotSchema, valuesSnapshotSchema]);

export interface RelationSnapshot {
    format: typeof RELATION_SNAPSHOT_FORMAT | typeof RELATION_SNAPSHOT_FORMAT_VALUES;
    relation: z.infer<typeof relationShape>;
    fields: Array<{ key: string; order: number; value: FieldValue }>;
}

export interface RelationSnapshotInput {
    relation: RelationSnapshot['relation'];
    fields: ReadonlyArray<{ key: string; order: number; value: FieldValue }>;
}

export function buildRelationSnapshot(input: RelationSnapshotInput): RelationSnapshot {
    for (const f of input.fields) {
        // Checked at run time as well as by the type: a value this cannot hold is a fault to stop on, never one to drop.
        if (!isStoredFieldValue(f.value)) throw new Error(`relation snapshot cannot hold the value of field ${f.key}`);
    }
    const fields = [...input.fields].sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map((f) => ({ key: f.key, order: f.order, value: f.value }));
    const format = fields.every((f) => typeof f.value === 'string') ? RELATION_SNAPSHOT_FORMAT : RELATION_SNAPSHOT_FORMAT_VALUES;
    const { type, fromElementId, toElementId, note } = input.relation;
    return { format, relation: { type, fromElementId, toElementId, note }, fields };
}

export function serialiseRelationSnapshot(snapshot: RelationSnapshot): string {
    return JSON.stringify(snapshot);
}

export function parseRelationSnapshot(text: string): RelationSnapshot {
    return relationSnapshotSchema.parse(JSON.parse(text));
}
