/**
 * A multi-workspace job's ROUND-ROBIN CURSOR (Phase 4.H-b, #60.4): the last
 * workspace its discovery served, so the next tick starts after it and every
 * busy workspace is reached within ⌈busy workspaces ÷ per-tick bound⌉ ticks,
 * however many there are and however old their backlogs. Global (no workspace
 * data: a job name and a workspace id), read and written only through
 * `runWithoutRls` by the job's own discovery reason.
 */
import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';

/** The embedding backfill's cursor for one workspace (7.4): a hash of its id, so the name always meets the pattern. */
export function embeddingBackfillCursorName(workspaceId: string): string {
    return `embedding-backfill:${createHash('sha256').update(workspaceId).digest('hex').slice(0, 40)}`;
}

/**
 * The lifecycle email dispatcher's member cursor for one workspace (issue #106 item 2): the last membership a tick
 * served there, so a workspace with more members than a tick takes is served a page at a time, every member in turn.
 */
export function lifecycleMembersCursorName(workspaceId: string): string {
    return `lifecycle-members:${createHash('sha256').update(workspaceId).digest('hex').slice(0, 40)}`;
}

/**
 * EVERY cursor that belongs to one workspace (7.4 review): the workspace purge deletes these with the workspace, so a
 * per-workspace cursor added later is added here or it outlives its workspace (`workspace-deletion.test.ts` holds it).
 */
export function workspaceJobCursorNames(workspaceId: string): string[] {
    return [embeddingBackfillCursorName(workspaceId), lifecycleMembersCursorName(workspaceId)];
}

export const JobCursorRepository = {
    async read(db: PrismaClient, name: string): Promise<string> {
        const row = await db.jobCursor.findUnique({ where: { name }, select: { cursor: true } });
        return row?.cursor ?? '';
    },
    /** Several cursors at once (7.4: the embedding backfill's per-workspace cursors). Absent ones are absent. */
    async readMany(db: PrismaClient, names: readonly string[]): Promise<Map<string, string>> {
        if (names.length === 0) return new Map();
        const rows = await db.jobCursor.findMany({ where: { name: { in: [...names] } }, take: names.length, select: { name: true, cursor: true } });
        return new Map(rows.map((r) => [r.name, r.cursor]));
    },
    async save(db: PrismaClient, name: string, cursor: string): Promise<void> {
        await db.jobCursor.upsert({ where: { name }, create: { name, cursor }, update: { cursor } });
    },
    /** Delete the named cursors (the workspace purge: `workspaceJobCursorNames`). Returns how many went. */
    async deleteNamed(db: PrismaClient | Prisma.TransactionClient, names: readonly string[]): Promise<number> {
        if (names.length === 0) return 0;
        return (await db.jobCursor.deleteMany({ where: { name: { in: [...names] } } })).count;
    },
};

/**
 * Take up to `take` items of a list ordered by workspace id, starting AFTER `cursor` and wrapping round to the start:
 * `after` reads those past the cursor, `upTo` those at or before it (both in workspace order, bounded). The new
 * cursor is the last workspace taken (the one the next tick starts after).
 */
export async function fromCursor<T extends { workspaceId: string }>(
    cursor: string,
    take: number,
    after: (cursor: string, take: number) => Promise<T[]>,
    upTo: (cursor: string, take: number) => Promise<T[]>,
): Promise<{ items: T[]; next: string }> {
    const first = await after(cursor, take);
    const rest = first.length < take && cursor !== '' ? await upTo(cursor, take - first.length) : [];
    const items = [...first, ...rest];
    return { items, next: items.length > 0 ? items[items.length - 1].workspaceId : cursor };
}

/** The lists interleaved, first of each, then second of each…, cut at `take` (a tick's fair share between workspaces). */
export function roundRobin<T>(lists: readonly (readonly T[])[], take: number): T[] {
    const out: T[] = [];
    for (let i = 0; out.length < take; i++) {
        let any = false;
        for (const l of lists) {
            if (i < l.length) {
                any = true;
                out.push(l[i]);
                if (out.length >= take) break;
            }
        }
        if (!any) break;
    }
    return out;
}

/** A bound on a ring sweep's read: ids past `after`, and on the wrap at or before `upTo` too. */
export interface RingBound {
    after: string;
    upTo?: string;
}

/**
 * A purge's SWEEP of what is due, round a ring of ids from its persisted cursor (A-65): rows in id order from just past
 * `cursor`, a page at a time, wrapping once to the start, so every due row is reached at most once a run and a run
 * goes on while rows are due and `inBudget()` holds. The cursor is saved after each page at the last row the run
 * REACHED, so a run its budget cut short is continued by the next one where it stopped. A row that fails is tried once
 * a run and passed (the next page starts after it), never holding the slots of the rows behind it; `handle` owns each
 * row's failure (a throw from it stops the sweep). `more` says whether anything due was left unreached.
 */
export async function sweepRing<T extends { id: string }>(sweep: {
    cursor: string;
    page: number;
    read: (bound: RingBound, take: number) => Promise<T[]>;
    handle: (row: T) => Promise<void>;
    save: (cursor: string) => Promise<void>;
    inBudget: () => boolean;
}): Promise<{ reached: number; more: boolean }> {
    let reached = 0;
    let wrapped = sweep.cursor === '';
    let from = sweep.cursor;
    const boundOf = (): RingBound => (wrapped && sweep.cursor !== '' ? { after: from, upTo: sweep.cursor } : { after: from });
    const leftUnreached = async (): Promise<boolean> => {
        if ((await sweep.read(boundOf(), 1)).length > 0) return true;
        return !wrapped && (await sweep.read({ after: '', upTo: sweep.cursor }, 1)).length > 0;
    };
    for (;;) {
        if (!sweep.inBudget()) return { reached, more: await leftUnreached() };
        const rows = await sweep.read(boundOf(), sweep.page + 1);
        const taken = rows.slice(0, sweep.page);
        let last: string | null = null;
        for (const row of taken) {
            if (!sweep.inBudget()) break;
            await sweep.handle(row);
            reached++;
            last = row.id;
        }
        if (last !== null) {
            from = last;
            await sweep.save(last);
        }
        // The budget ran out part-way through the page: the rest of it is still due.
        if (taken.length > 0 && last !== taken[taken.length - 1].id) return { reached, more: true };
        if (rows.length > sweep.page) continue;
        if (wrapped) return { reached, more: false };
        wrapped = true;
        from = '';
    }
}
