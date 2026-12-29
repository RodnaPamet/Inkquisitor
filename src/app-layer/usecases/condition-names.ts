/**
 * The entries a condition names, read from the book (12.3, D74): their names for a reader's sentence, their kinds for the
 * write path's check. Not a public usecase module: every function runs inside a transaction a usecase opened with
 * `runInWorkspaceContext` after asking its permission.
 *
 * NO CONDITION, NO QUERY. A book's templates hold none, so nothing here sends a statement for a book, and every read of a
 * book costs what it did.
 *
 * An id that is not an entry of THIS project (a deleted one, another project's) is simply absent from the answer: a reader
 * words it as deleted, and the write path refuses it as an unknown id.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { conditionReferenceRefusal, type Condition, type EntryNames } from '@/lib/bible/condition';
import type { FieldValue } from '@/lib/bible/field-values';
import { isConditionValue } from '@/lib/bible/value-shape';
import { NO_ENTRY_NAMES, conditionEntryIds } from '@/lib/bible/value-text';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ValidationError } from '@/lib/errors/types';

export interface ConditionEntry {
    id: string;
    name: string;
    kind: string;
    slug: string;
}

/** Ids asked about in one query. */
const ENTRY_READ_BATCH = 1_000;

/** Every entry of this project that a condition among `values` names. */
export async function conditionEntries(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, values: Iterable<unknown>): Promise<ConditionEntry[]> {
    const ids = conditionEntryIds(values);
    const out: ConditionEntry[] = [];
    for (let i = 0; i < ids.length; i += ENTRY_READ_BATCH) out.push(...(await BibleElementRepository.namesByIds(db, ctx.workspaceId, bookId, ids.slice(i, i + ENTRY_READ_BATCH))));
    return out;
}

/** An entry a condition names, as a page needs it: to word the condition, and to show the builder's pick. */
export interface ConditionEntryView {
    id: string;
    name: string;
    kind: string;
}

/** The entries these values' conditions name, for a view; null when none is a condition. */
export async function conditionEntryViews(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, values: Iterable<unknown>): Promise<ConditionEntryView[] | null> {
    const all = [...values];
    if (conditionEntryIds(all).length === 0) return null;
    return (await conditionEntries(db, ctx, bookId, all)).map(({ id, name, kind }) => ({ id, name, kind }));
}

/** The names a reader words these values' conditions with (`typedValueText`), as they stand now. */
export async function conditionNames(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, values: Iterable<unknown>): Promise<EntryNames> {
    const entries = await conditionEntries(db, ctx, bookId, values);
    return entries.length === 0 ? NO_ENTRY_NAMES : new Map(entries.map((e) => [e.id, e.name] as const));
}

/**
 * Refuse a batch whose conditions name what they may not (`conditionReferenceRefusal`), every field at once, before a row
 * is written. `held` are the values the fields have now, and `kept` those a restore or an import brings back: an atom
 * whose entry was deleted stands only where one of them already holds it.
 */
export async function assertConditionEntries(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: () => Promise<string>,
    next: ReadonlyMap<string, FieldValue | null>,
    held: ReadonlyMap<string, FieldValue>,
    kept: ReadonlyMap<string, FieldValue> = new Map(),
): Promise<void> {
    const conditions = [...next].filter((e): e is [string, Condition] => isConditionValue(e[1]));
    if (conditions.length === 0) return;
    const entries = await conditionEntries(db, ctx, await bookId(), conditions.map(([, c]) => c));
    const kinds = new Map(entries.map((e) => [e.id, e.kind] as const));
    const refusals = conditions.flatMap(([key, c]) => {
        const before = [held.get(key), kept.get(key)].filter(isConditionValue);
        const reason = conditionReferenceRefusal(c, (id) => kinds.get(id), before);
        return reason === null ? [] : [{ key, reason }];
    });
    if (refusals.length > 0) throw new ValidationError('Some field values were refused.', { reason: 'FIELD_VALUES_REFUSED', fields: refusals });
}
