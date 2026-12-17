/**
 * The statement counts the load tests hold equal measure the page, never the workspace key cache (issue #150).
 *
 * `runInWorkspaceContext` resolves the workspace's data keys before its transaction, and the key manager trusts its
 * "no previous key" answer for `NO_PREVIOUS_TTL_MS` only. A counted read that started just after that expiry sent one
 * statement more (`Workspace.previousEncryptedDek`): one Continuity page run counted 37 statements, not 36, and the
 * load test's exact equality failed for a reason that was not the page's.
 *
 * Here the expiry is FORCED inside a counted read (the clock moved past it; and, the stronger case, a cold cache that
 * must re-read both keys), and `countStatements` must give the same count as the steady read, while its `raw` count
 * proves the key reads really happened; past `MAX_KEY_READS` (a cache that stopped caching) the count throws. If the
 * key manager's reads change shape so the helper stops recognising them, or a load test goes back to counting with its
 * own spy, a count can be thrown off again and this test (or `tests/guards/statement-counts-use-the-helper.test.ts`)
 * fails.
 */
import { prisma, workspaceKeys } from '@/lib/db';
import { NO_PREVIOUS_TTL_MS } from '@/lib/security/workspace-key-manager';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createBook } from '@/app-layer/usecases/books';
import { getContinuityPage } from '@/app-layer/usecases/continuity';
import { getBookReadiness } from '@/app-layer/usecases/readiness';
import { countStatements, isWorkspaceKeyRead, MAX_KEY_READS } from '../helpers/statement-count';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

/** Run `fn` with `Date.now` moved `shiftMs` ahead (time still passes; only the clock the key manager reads is ahead). */
async function withClockAhead<T>(shiftMs: number, fn: () => Promise<T>): Promise<T> {
    const realNow = Date.now.bind(Date);
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + shiftMs);
    try {
        return await fn();
    } finally {
        clock.mockRestore();
    }
}

type PageRead = (ctx: WorkspaceRequestContext, bookId: string) => Promise<unknown>;
const PAGES: ReadonlyArray<readonly [string, PageRead]> = [
    ['the Continuity page', getContinuityPage],
    ['the Readiness page', getBookReadiness],
];

describe.each(PAGES)('%s', (_name, read) => {
    it('counts the same statements across the key cache’s expiry and from a cold cache', async () => {
        const ctx = workspaceCtx(await createAccount());
        const { id: bookId } = await createBook(ctx, { title: 'Counted' });
        const page = () => read(ctx, bookId);

        await page();
        const steady = await countStatements(page);
        expect(steady.count).toBeGreaterThan(0);
        expect(steady.keyReads).toBe(0);
        expect(steady.raw).toBe(steady.count);

        // The negative cache expires during the counted read: the key manager re-reads the previous key.
        const expired = await withClockAhead(2 * NO_PREVIOUS_TTL_MS, () => countStatements(page));
        expect(expired.keyReads).toBe(1);
        expect(expired.raw).toBe(steady.count + 1);
        expect(expired.count).toBe(steady.count);

        // A cold cache: both keys are read again, and still the page's count does not move.
        workspaceKeys.clear(ctx.workspaceId);
        const cold = await countStatements(page);
        expect(cold.keyReads).toBe(2);
        expect(cold.raw).toBe(steady.count + 2);
        expect(cold.count).toBe(steady.count);

        // A cache that stopped caching cannot hide inside a count: past MAX_KEY_READS the count refuses.
        await expect(
            countStatements(async () => {
                workspaceKeys.clear(ctx.workspaceId);
                await page();
                workspaceKeys.clear(ctx.workspaceId);
                await page();
            }),
        ).rejects.toThrow(`${2 * MAX_KEY_READS} workspace key reads, at most ${MAX_KEY_READS} expected`);
    });
});

describe('isWorkspaceKeyRead', () => {
    it('recognises only a read of a workspace’s wrapped keys', () => {
        expect(isWorkspaceKeyRead('SELECT "public"."Workspace"."id", "public"."Workspace"."previousEncryptedDek" FROM "public"."Workspace" WHERE ("public"."Workspace"."id" = $1 AND 1=1) LIMIT $2 OFFSET $3')).toBe(true);
        expect(isWorkspaceKeyRead('SELECT "public"."Workspace"."id", "public"."Workspace"."encryptedDek" FROM "public"."Workspace" WHERE ("public"."Workspace"."id" = $1 AND 1=1) LIMIT $2 OFFSET $3')).toBe(true);
        // A page's own read of the workspace, a join that mentions the column elsewhere, and transaction control are counted.
        expect(isWorkspaceKeyRead('SELECT "public"."Workspace"."id", "public"."Workspace"."name" FROM "public"."Workspace" WHERE ("public"."Workspace"."id" = $1)')).toBe(false);
        expect(isWorkspaceKeyRead('SELECT "public"."Book"."id" FROM "public"."Book" WHERE "public"."Book"."workspaceId" IN (SELECT "public"."Workspace"."encryptedDek" FROM "public"."Workspace" WHERE true)')).toBe(false);
        expect(isWorkspaceKeyRead('BEGIN')).toBe(false);
    });
});
