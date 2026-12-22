/**
 * The workspace and manuscript purges drain what is due (A-65), against a real database. Each took a fixed number of
 * rows a day, oldest first, with no cursor: deletions due faster than that cap waited for good past the 30 days the
 * author was promised, and a row that failed every day kept the head of the list and a slot every day. Now a run
 * sweeps every row due, page after page, from its `JobCursor`, until its budget runs out; a row that fails is tried
 * once and passed; and a run cut short by its budget is continued by the next one after the last row it reached.
 *
 * Every run here names its own cursor and the workspaces it may read, so other suites' rows in the same database
 * neither help nor hinder it.
 */
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createChapter, createScene, deleteScene } from '@/app-layer/usecases/manuscript';
import { purgeDeletedScenes } from '@/app-layer/usecases/scene-purge';
import { purgeDeletedWorkspaces, requestWorkspaceDeletion } from '@/app-layer/usecases/workspace-deletion';
import { backdateSceneDeletion } from '../helpers/scene-purge';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

const named: string[] = [];
afterAll(async () => {
    // The cursors this suite named (a level's is `<prefix>:<level>`): global rows no cascade reaches.
    await runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.deleteMany({ where: { OR: named.map((n) => ({ name: { startsWith: n } })) } }));
    await prisma.$disconnect();
});

const removeJobs = async () => ({ removed: 0, active: 0, cut: false });
const noObjects = async () => 0;
const cursorName = (what: string) => {
    const name = `test-${what}-${process.pid.toString(36)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    named.push(name);
    return name;
};

/** `n` workspaces, each deleted by its OWNER and backdated past its window; their ids in id order. */
async function deletedWorkspaces(n: number): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: owner.workspaceId } })).name;
        await requestWorkspaceDeletion(ctx, { confirmName: name }, { removeJobs });
        await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => 31) WHERE "id" = ${owner.workspaceId}`);
        ids.push(owner.workspaceId);
    }
    return ids.sort();
}

const standing = (ids: readonly string[]) => prisma.workspace.count({ where: { id: { in: [...ids] } } });

describe('the workspace purge', () => {
    it('purges EVERY workspace due in one run, however small its page', async () => {
        const ids = await deletedWorkspaces(3);
        const r = await purgeDeletedWorkspaces({ removeJobs, deleteObjects: noObjects, batch: 1, cursorName: cursorName('wp'), workspaceIds: ids });
        expect(r).toMatchObject({ due: 3, purged: 3, failed: 0, more: false });
        expect(await standing(ids)).toBe(0);
    }, 120_000);

    it('a workspace that fails every day is tried once a run and passed: the ones behind it are purged', async () => {
        const ids = await deletedWorkspaces(3);
        const failing = new Set(ids.slice(0, 2));
        const deleteObjects = async (id: string) => {
            if (failing.has(id)) throw new Error('the store would not delete');
            return 0;
        };
        const name = cursorName('wp');
        const first = await purgeDeletedWorkspaces({ removeJobs, deleteObjects, batch: 1, cursorName: name, workspaceIds: ids });
        expect(first).toMatchObject({ due: 3, purged: 1, failed: 2, more: false });
        expect(await standing([ids[2]])).toBe(0);
        // The next run tries the two once more (each once), and they go once the store deletes.
        const second = await purgeDeletedWorkspaces({ removeJobs, deleteObjects: noObjects, batch: 1, cursorName: name, workspaceIds: ids });
        expect(second).toMatchObject({ due: 2, purged: 2, failed: 0, more: false });
        expect(await standing(ids)).toBe(0);
    }, 120_000);

    it('a run its budget cuts short says more is due, and the next run continues after the last workspace it reached', async () => {
        const ids = await deletedWorkspaces(3);
        const name = cursorName('wp');
        let t = 0;
        const clock = () => t;
        // Each workspace takes "10 ms"; the budget lets a run start one.
        const deleteObjects = async () => {
            t += 10;
            return 0;
        };
        const runs = [];
        for (let i = 0; i < 3; i++) runs.push(await purgeDeletedWorkspaces({ removeJobs, deleteObjects, batch: 2, cursorName: name, workspaceIds: ids, clock, budgetMs: 5 }));
        expect(runs.map((r) => [r.purged, r.more])).toEqual([
            [1, true],
            [1, true],
            [1, false],
        ]);
        expect(await standing(ids)).toBe(0);
        // The cursor names the last workspace reached, in id order.
        expect((await runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.findUniqueOrThrow({ where: { name } }))).cursor).toBe(ids[2]);
    }, 120_000);
});

describe('the manuscript purge', () => {
    /** A workspace with `n` scenes deleted on their own and backdated past their window; the scenes' ids in id order. */
    async function deletedScenes(n: number) {
        const owner = await createAccount();
        const ctx = workspaceCtx(owner);
        const book = await createBook(ctx, { title: 'Cuts' });
        const chapter = await createChapter(ctx, book.id, { title: 'One' });
        const ids: string[] = [];
        for (let i = 0; i < n; i++) {
            const id = (await createScene(ctx, book.id, { chapterId: chapter.id, title: `Scene ${i}` })).id;
            await deleteScene(ctx, book.id, id);
            await backdateSceneDeletion(id, 31);
            ids.push(id);
        }
        return { workspaceId: owner.workspaceId, ids: ids.sort() };
    }
    const scenesLeft = (ids: readonly string[]) => prisma.manuscriptScene.count({ where: { id: { in: [...ids] } } });

    it('purges EVERY scene due in one run, however small its page', async () => {
        const f = await deletedScenes(4);
        const r = await purgeDeletedScenes({ batch: 1, cursorPrefix: cursorName('sp'), workspaceIds: [f.workspaceId] });
        expect(r.levels.scene).toMatchObject({ due: 4, purged: 4, failed: 0, more: false });
        expect(await scenesLeft(f.ids)).toBe(0);
    }, 120_000);

    it('a scene that fails every day is tried once a run and passed: the ones behind it are purged', async () => {
        const f = await deletedScenes(3);
        const failing = new Set(f.ids.slice(0, 2));
        const r = await purgeDeletedScenes({
            batch: 1,
            cursorPrefix: cursorName('sp'),
            workspaceIds: [f.workspaceId],
            beforePurge: async (level, row) => {
                if (level === 'scene' && failing.has(row.id)) throw new Error('this one fails');
            },
        });
        expect(r.levels.scene).toMatchObject({ due: 3, purged: 1, failed: 2, more: false });
        expect(await scenesLeft([f.ids[2]])).toBe(0);
        expect(await scenesLeft(f.ids)).toBe(2);
    }, 120_000);

    it('a level its budget cuts short is continued by the next run; the other levels keep their own budgets', async () => {
        const f = await deletedScenes(2);
        const prefix = cursorName('sp');
        let t = 0;
        const options = {
            batch: 5,
            cursorPrefix: prefix,
            workspaceIds: [f.workspaceId],
            clock: () => t,
            levelBudgetMs: 5,
            beforePurge: async () => {
                t += 10;
            },
        };
        const first = await purgeDeletedScenes(options);
        expect(first.levels.scene).toMatchObject({ purged: 1, more: true });
        expect(first.more).toBe(true);
        const second = await purgeDeletedScenes(options);
        expect(second.levels.scene).toMatchObject({ purged: 1, more: false });
        expect(await scenesLeft(f.ids)).toBe(0);
    }, 120_000);
});
