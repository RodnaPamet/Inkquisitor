/**
 * Phase 5.H-b, against a real PostgreSQL and Redis:
 *
 *   - the prose-check usefulness REVIEW (roadmap 5.H item 3): the OWNER reads the 500 sampled findings with the
 *     rubric's labels, overrules one, clears it, exports the overrules; an unknown key is 400, an EDITOR is refused, the
 *     page is a 404 with `PROSE_REVIEW` off; overrules are the workspace's own (row-level security), and the audit row
 *     names the key and the label, never text;
 *   - the prose checks' minute in a SHARED store (issue #73 item 7): two workers (two Redis connections) charging one
 *     workspace concurrently run exactly the limit between them, and the Upstash store runs the same script;
 *   - an account's own deletion request (issue #77 item 2): honoured by whichever workspace purge removes its last
 *     membership, and cancelled when the workspace it was asked with is restored;
 *   - the book purge's round-robin cursor (issue #69 item 1): workspaces whose books fail to purge every day no longer
 *     take every run.
 */
import Redis from 'ioredis';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { closeRedisClient } from '@/lib/redis';
import { exportProseUsefulnessOverrules, getProseUsefulnessReview, setProseUsefulnessOverrule } from '@/app-layer/usecases/prose-usefulness-review';
import { purgeDeletedWorkspaces, requestWorkspaceDeletion, restoreWorkspace } from '@/app-layer/usecases/workspace-deletion';
import { purgeDeletedBooks } from '@/app-layer/usecases/book-purge';
import { createBook, deleteBook } from '@/app-layer/usecases/books';
import { ProseCheckBudget, RedisRunStore, UpstashRunStore, type UpstashEvalLike } from '@/lib/security/prose-check-rate-limit';
import { addMember, createAccount, workspaceCtx } from '../helpers/workspaces';
import { testRedisUrl } from '../helpers/test-redis';

const clients: Redis[] = [];
afterAll(async () => {
    for (const c of clients) await closeRedisClient(c);
    await prisma.$disconnect();
});

describe('the prose-check usefulness review (roadmap 5.H item 3)', () => {
    const previous = process.env.PROSE_REVIEW;
    afterEach(() => {
        if (previous === undefined) delete process.env.PROSE_REVIEW;
        else process.env.PROSE_REVIEW = previous;
    });

    it('the OWNER reads the sample with the rubric’s labels, overrules one, clears it and exports the overrules', async () => {
        const owner = workspaceCtx(await createAccount());
        const view = await getProseUsefulnessReview(owner);
        expect(view.items).toHaveLength(500);
        expect(view.overrules).toBe(0);
        const item = view.items.find((i) => i.rubric.label === 'NOT_USEFUL')!;
        const before = view.byRule.find((r) => r.ruleId === item.ruleId)!;
        expect(before.withOverrules).toEqual(before.rubric);

        await setProseUsefulnessOverrule(owner, { key: item.key, label: 'USEFUL' });
        const after = await getProseUsefulnessReview(owner);
        expect(after.items.find((i) => i.key === item.key)?.overrule).toBe('USEFUL');
        const rule = after.byRule.find((r) => r.ruleId === item.ruleId)!;
        expect(rule.withOverrules.useful).toBe(rule.rubric.useful + 1);
        expect((await exportProseUsefulnessOverrules(owner)).overrules).toEqual([{ key: item.key, label: 'USEFUL' }]);

        // Another workspace's owner sees none of it.
        const other = workspaceCtx(await createAccount());
        expect((await getProseUsefulnessReview(other)).overrules).toBe(0);

        // The audit row names the key and the label, never text.
        const audit = await runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, action: 'PROSE_USEFULNESS_OVERRULED' }, select: { entityId: true, detailsJson: true } }));
        expect(audit.entityId).toBe(item.key);
        expect(JSON.stringify(audit.detailsJson)).not.toContain(item.matched.length > 3 ? item.matched : '\u0000');

        await setProseUsefulnessOverrule(owner, { key: item.key, label: null });
        expect((await exportProseUsefulnessOverrules(owner)).overrules).toEqual([]);
    });

    it('refuses a key not in the sample, an EDITOR, and answers 404 with PROSE_REVIEW off', async () => {
        const account = await createAccount();
        const owner = workspaceCtx(account);
        await expect(setProseUsefulnessOverrule(owner, { key: 'hound#1:filter-words:0:3', label: 'USEFUL' })).rejects.toMatchObject({ details: { reason: 'UNKNOWN_FINDING' } });
        await expect(getProseUsefulnessReview(workspaceCtx(account, 'EDITOR'))).rejects.toMatchObject({ status: 403 });
        process.env.PROSE_REVIEW = 'off';
        await expect(getProseUsefulnessReview(owner)).rejects.toMatchObject({ status: 404 });
    });

    it('the database refuses a key that is not a corpus finding’s, or another label', async () => {
        const owner = workspaceCtx(await createAccount());
        await expect(runInWorkspaceContext(owner, (db) => db.proseUsefulnessReview.create({ data: { workspaceId: owner.workspaceId, sampleKey: 'free text here', label: 'USEFUL' } }))).rejects.toThrow();
        await expect(runInWorkspaceContext(owner, (db) => db.proseUsefulnessReview.create({ data: { workspaceId: owner.workspaceId, sampleKey: 'hound#1:filter-words:1:4', label: 'MAYBE' } }))).rejects.toThrow();
    });
});

describe('the prose checks’ minute in a shared store (issue #73 item 7)', () => {
    function connection(): Redis {
        const c = new Redis(testRedisUrl(), { maxRetriesPerRequest: 1, connectionName: 'inkquisitor-test-prose-budget' });
        clients.push(c);
        return c;
    }

    it('two workers charging one workspace at once run exactly the limit between them; another workspace has its own', async () => {
        const run = `ws-${process.pid}-${Date.now()}`;
        const config = { maxAttempts: 60, windowMs: 60_000 };
        const workerA = new ProseCheckBudget(new RedisRunStore(connection()), config);
        const workerB = new ProseCheckBudget(new RedisRunStore(connection()), config);
        const waits = await Promise.all(Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? workerA : workerB).charge(run)));
        expect(waits.filter((w) => w === 0)).toHaveLength(60);
        expect(waits.filter((w) => w > 0).every((w) => w >= 1_000 && w <= 60_000)).toBe(true);
        expect(await workerA.charge(`${run}-other`)).toBe(0);
    });

    it('the Upstash store runs the same script (driven over a real Redis connection)', async () => {
        const client = connection();
        const upstash: UpstashEvalLike = { eval: (script, keys, args) => client.eval(script, keys.length, ...keys, ...args) };
        const run = `ws-up-${process.pid}-${Date.now()}`;
        const budget = new ProseCheckBudget(new UpstashRunStore(upstash), { maxAttempts: 3, windowMs: 60_000 });
        expect(await Promise.all([budget.charge(run), budget.charge(run), budget.charge(run), budget.charge(run)])).toEqual([0, 0, 0, expect.any(Number)]);
    });
});

describe('an account’s own deletion request (issue #77 item 2)', () => {
    const noJobs = { removeJobs: async () => ({ removed: 0, active: 0, cut: false }), deleteObjects: async () => 0 };
    async function backdate(workspaceId: string, days: number) {
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) WHERE "id" = ${workspaceId}`);
    }

    it.each([
        ['the workspace it was asked with first, the other after', 'mine-first'],
        ['the other workspace first, the one it was asked with after', 'theirs-first'],
    ] as const)('is honoured by the purge that removes the account’s LAST membership: %s', async (_label, order) => {
        const mine = await createAccount();
        const theirs = await createAccount();
        await addMember(theirs.workspaceId, mine.userId, 'EDITOR');
        // Their workspace is deleted first (no account deletion asked with it)…
        const theirCtx = workspaceCtx(theirs);
        const theirName = (await prisma.workspace.findUniqueOrThrow({ where: { id: theirs.workspaceId }, select: { name: true } })).name;
        await requestWorkspaceDeletion(theirCtx, { confirmName: theirName, deleteAccount: false }, noJobs);
        // …then I delete mine and ask for my account to go too (theirs no longer counts: it is deleted).
        const myCtx = workspaceCtx(mine);
        const myName = (await prisma.workspace.findUniqueOrThrow({ where: { id: mine.workspaceId }, select: { name: true } })).name;
        await requestWorkspaceDeletion(myCtx, { confirmName: myName, deleteAccount: true }, noJobs);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: mine.userId }, select: { deletionRequestedAt: true } })).deletionRequestedAt).not.toBeNull();
        // Two runs, one workspace due in each: whichever is purged first, I still belong to the other, so my account stays…
        const [first, second] = order === 'mine-first' ? [mine.workspaceId, theirs.workspaceId] : [theirs.workspaceId, mine.workspaceId];
        await backdate(first, 40);
        await purgeDeletedWorkspaces({ ...noJobs, batch: 50 });
        expect(await prisma.workspace.count({ where: { id: first } })).toBe(0);
        expect(await prisma.workspace.count({ where: { id: second } })).toBe(1);
        expect(await prisma.user.count({ where: { id: mine.userId } })).toBe(1);
        // …and the purge that removes my LAST membership deletes it.
        await backdate(second, 40);
        await purgeDeletedWorkspaces({ ...noJobs, batch: 50 });
        expect(await prisma.workspace.count({ where: { id: second } })).toBe(0);
        expect(await prisma.user.count({ where: { id: mine.userId } })).toBe(0);
        // Their owner asked nothing: their account stays.
        expect(await prisma.user.count({ where: { id: theirs.userId } })).toBe(1);
    });

    it('is cancelled when the workspace it was asked with is restored', async () => {
        const mine = await createAccount();
        const myCtx = workspaceCtx(mine);
        const myName = (await prisma.workspace.findUniqueOrThrow({ where: { id: mine.workspaceId }, select: { name: true } })).name;
        await requestWorkspaceDeletion(myCtx, { confirmName: myName, deleteAccount: true }, noJobs);
        await restoreWorkspace({ userId: mine.userId, requestId: 'test-restore' }, mine.workspaceId);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: mine.userId }, select: { deletionRequestedAt: true } })).deletionRequestedAt).toBeNull();
    });
});

describe('the book purge’s round-robin cursor (issue #69 item 1)', () => {
    it('workspaces whose books fail to purge every day no longer take every run', async () => {
        const cursorName = `book-purge-test-${process.pid}-${Date.now()}`;
        const accounts = await Promise.all([createAccount(), createAccount(), createAccount()]);
        const books: Array<{ id: string; workspaceId: string }> = [];
        for (const a of accounts) {
            const ctx = workspaceCtx(a);
            const id = (await createBook(ctx, { title: 'Gone' })).id;
            await deleteBook(ctx, id);
            books.push({ id, workspaceId: a.workspaceId });
        }
        await runWithoutRls({ reason: 'test' }, (db) => db.book.updateMany({ where: { id: { in: books.map((b) => b.id) } }, data: { deletedAt: new Date(Date.now() - 5_000 * 86_400_000) } }));
        // These three workspaces, in the id order the cursor walks; the first two hold a book that fails every day.
        const ordered = [...books].sort((a, b) => (a.workspaceId < b.workspaceId ? -1 : 1));
        const failing = new Set(ordered.slice(0, 2).map((b) => b.id));
        const ours = new Set(books.map((b) => b.workspaceId));
        const beforePurge = async (b: { id: string; workspaceId: string }) => {
            if (failing.has(b.id)) throw new Error('fails every day');
        };
        // Two runs of a batch of two over these workspaces alone (other suites' due books may lie anywhere): the first
        // takes the two failing ones; the second starts after them.
        const workspaceIds = [...ours];
        await purgeDeletedBooks({ batch: 2, cursorName, beforePurge, workspaceIds });
        await purgeDeletedBooks({ batch: 2, cursorName, beforePurge, workspaceIds });
        expect(await prisma.book.count({ where: { id: ordered[2].id } })).toBe(0);
        expect(await prisma.book.count({ where: { id: { in: [...failing] } } })).toBe(2);
    });
});
