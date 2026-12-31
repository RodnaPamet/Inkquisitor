/**
 * Full deletion within 30 days (Phase 5.H-a, D36; roadmap 5.H item 4), against a real database, Redis and storage:
 *
 *   - an OWNER asks, naming the workspace exactly (409 NAME_MISMATCH otherwise; an EDITOR is refused, audited);
 *     the workspace closes AT ONCE (the gate finds it missing for every member) and its queued jobs are removed;
 *   - an OWNER restores it from their account within the window, whole; a stranger cannot (404);
 *   - after 30 days the daily purge deletes it: ZERO rows of it remain in EVERY workspace-scoped table (enumerated
 *     from the Prisma schema, not a hand list), nothing under `workspaces/<id>/` in storage, no job naming it — and
 *     the requesting OWNER's account when they asked and belong to no other workspace. The one table kept is the
 *     audit trail (no foreign key, by design), whose chain still verifies and ends with WORKSPACE_PURGED;
 *   - the database refuses app_user's delete of a workspace row, whatever its state.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { prisma } from '@/lib/db';
import { jobScope, runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { resolveWorkspaceMembership } from '@/app-layer/context';
import { closeQueue, enqueue, getQueue, removeWorkspaceJobs } from '@/app-layer/jobs/queue';
import { createBook, deleteBook } from '@/app-layer/usecases/books';
import { createElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { createChapter, createScene, deleteScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText, updateSceneMeta } from '@/app-layer/usecases/manuscript-scenes';
import { getStoryMap, saveStoryMap } from '@/app-layer/usecases/story-maps';
import { JobCursorRepository, workspaceJobCursorNames } from '@/app-layer/repositories/job-cursor.repository';
import { listRestorableWorkspaces, purgeDeletedWorkspaces, requestWorkspaceDeletion, restoreWorkspace } from '@/app-layer/usecases/workspace-deletion';
import { appendAuditEntry } from '@/lib/audit/audit-writer';
import { readMembershipClaims } from '@/lib/auth/membership-claims';
import { recordNewSession, verifySession } from '@/lib/security/session-tracker';
import { buildWorkspaceObjectKey, getStorageProvider } from '@/lib/storage';
import { ForbiddenError, NotFoundError } from '@/lib/errors/types';
import { parseSchemaModels } from '../helpers/prisma-schema-models';
import { CHOSEN_CHECKPOINTS } from '@/lib/tools/root-path';
import { seedEngineRows } from '../helpers/engine-rows';
import { seedMilestone } from '../helpers/milestones';
import { seedEvidence } from '../helpers/evidence';
import { EVIDENCE_TABLES } from '@/lib/game/evidence/room';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

const queueName = `inkquisitor-wsdel-test-${process.pid}-${Date.now()}`;
const removeJobs = (workspaceId: string) => removeWorkspaceJobs(workspaceId, { queueName });

afterAll(async () => {
    await getQueue(queueName).obliterate({ force: true }).catch(() => undefined);
    await closeQueue();
    await prisma.$disconnect();
});

/** Every workspace-scoped table, from the schema: each model with a `workspaceId` column, and `Workspace` itself. */
const SCOPED = parseSchemaModels().filter((m) => m.scalarFieldNames.includes('workspaceId'));

async function rowsOf(workspaceId: string): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    await runWithoutRls({ reason: 'test' }, async (db) => {
        for (const m of SCOPED) {
            const [{ n }] = await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "${m.tableName}" WHERE "workspaceId" = $1`, workspaceId);
            out[m.tableName] = n;
        }
        out.Workspace = await db.workspace.count({ where: { id: workspaceId } });
    });
    return out;
}

/** A workspace holding a spread of everything: books (one in Recently deleted), a bible with versions, a manuscript with a deleted scene, a map. */
async function populated() {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const book = await createBook(ctx, { title: 'The Salt Roads' });
    const mara = await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Mara' });
    await updateElementFields(ctx, book.id, mara.id, { fields: [{ key: 'want', value: 'To reach the cape.' }], baseVersion: mara.versionNumber });
    const beat = await createElement(ctx, book.id, { kind: 'PLOT_BEAT', name: 'The fog' });
    const chapter = await createChapter(ctx, book.id, { title: 'One' });
    const kept = (await createScene(ctx, book.id, { chapterId: chapter.id, title: 'Kept' })).id;
    const saved = await saveSceneText(ctx, book.id, kept, { html: '<p>Mara at the rail.</p>', baseRevision: 0 }, { enqueueProseCheck: async () => undefined });
    await updateSceneMeta(ctx, book.id, kept, { baseRevision: saved.revision, beatElementIds: [beat.id], linkedElementIds: [mara.id] });
    const doomed = (await createScene(ctx, book.id, { chapterId: chapter.id, title: 'Doomed' })).id;
    await deleteScene(ctx, book.id, doomed);
    const map = await getStoryMap(ctx, book.id, 'plot');
    await saveStoryMap(ctx, book.id, 'plot', { expectedVersion: map.version, nodes: [{ elementId: beat.id, x: 0, y: 0, w: 200, h: 88, lane: null }], edges: [], freeform: [] });
    await seedEngineRows(ctx, book.id, 'salt');
    await seedMilestone(ctx, book.id, 'The salt roads, as first drawn');
    // 17.1: a study of a game, with a row in every table of the evidence room, and a folder of its own on the disk.
    const study = await seedEvidence(ctx, 'salt');
    const other = await createBook(ctx, { title: 'Draft two' });
    await deleteBook(ctx, other.id);
    return { owner, ctx, bookIds: [book.id, other.id], studyFolder: study.folderId };
}

async function backdate(workspaceId: string, days = 31) {
    await runWithoutRls({ reason: 'test' }, (db) => db.$executeRaw`UPDATE "Workspace" SET "deletedAt" = (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}) WHERE "id" = ${workspaceId}`);
}

describe('asking for the deletion', () => {
    it('needs the OWNER and the exact name; closes the workspace at once and removes its queued jobs', async () => {
        const { owner, ctx } = await populated();
        const editor = await createBareUser();
        await addMember(owner.workspaceId, editor.id, 'EDITOR');
        await expect(requestWorkspaceDeletion(workspaceCtx({ ...owner, userId: editor.id }, 'EDITOR'), { confirmName: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: owner.workspaceId } })).name;
        await expect(requestWorkspaceDeletion(ctx, { confirmName: `${name} ` + 'not it' }, { removeJobs })).rejects.toMatchObject({ details: { reason: 'NAME_MISMATCH' } });

        await enqueue('prose-check', { workspaceId: owner.workspaceId, sceneId: 'sc_x' }, { queueName, delay: 600_000 });
        await enqueue('prose-check', { workspaceId: 'someone-else', sceneId: 'sc_y' }, { queueName, delay: 600_000 });
        const view = await requestWorkspaceDeletion(ctx, { confirmName: `  ${name} ` }, { removeJobs });
        expect(new Date(view.restorableUntil).getTime() - new Date(view.deletedAt).getTime()).toBe(30 * 24 * 60 * 60 * 1000);
        // Closed to every member at once: the gate finds no workspace.
        expect(await resolveWorkspaceMembership(owner.userId, owner.workspaceSlug)).toBeNull();
        expect(await resolveWorkspaceMembership(editor.id, owner.workspaceSlug)).toBeNull();
        const left = (await getQueue(queueName).getJobs(['delayed'], 0, 100)).map((j) => (j.data as { workspaceId: string }).workspaceId);
        expect(left).toEqual(['someone-else']);
        // The deletion's time is the database's clock (app_user's stamp).
        const [{ skew }] = await prisma.$queryRaw<Array<{ skew: number }>>`SELECT abs(extract(epoch FROM ("deletedAt" - (now() AT TIME ZONE 'UTC'))))::float AS "skew" FROM "Workspace" WHERE "id" = ${owner.workspaceId}`;
        expect(skew).toBeLessThan(60);
    });

    it('refuses to delete an account that belongs to another workspace too', async () => {
        const a = await createAccount();
        const b = await createAccount();
        await addMember(b.workspaceId, a.userId, 'READER');
        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: a.workspaceId } })).name;
        await expect(requestWorkspaceDeletion(workspaceCtx(a), { confirmName: name, deleteAccount: true }, { removeJobs })).rejects.toMatchObject({ details: { reason: 'ACCOUNT_HAS_OTHER_WORKSPACES' } });
    });

    it('app_user can never delete a workspace row', async () => {
        const a = await createAccount();
        await expect(runInWorkspaceContext(jobScope(a.workspaceId), (db) => db.workspace.deleteMany({ where: { id: a.workspaceId } }))).rejects.toThrow(/WORKSPACE_DELETE_BY_PURGE_ONLY/);
    });
});

describe('during the 30 days (decision B)', () => {
    it('members stay signed in: no session is revoked, and their other workspaces and their account work on', async () => {
        const a = await createAccount();
        const b = await createAccount();
        await addMember(b.workspaceId, a.userId, 'EDITOR');
        const session = await recordNewSession({ userId: a.userId, headers: null });
        const before = await readMembershipClaims(a.userId);
        expect(before?.memberships.map((m) => m.workspaceId).sort()).toEqual([a.workspaceId, b.workspaceId].sort());

        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: a.workspaceId } })).name;
        await requestWorkspaceDeletion(workspaceCtx(a), { confirmName: name }, { removeJobs });

        // The session stands, at the same version (nothing signed anybody out)...
        expect(await verifySession(session.sessionId)).toEqual({ status: 'active', userId: a.userId, sessionVersion: before!.sessionVersion });
        expect(await prisma.userSession.count({ where: { userId: a.userId, revokedAt: { not: null } } })).toBe(0);
        // ... the deleted workspace is simply missing from the claims and the gate, the other one is not...
        const claims = await readMembershipClaims(a.userId);
        expect(claims).toEqual({ email: a.email, memberships: [{ slug: b.workspaceSlug, workspaceId: b.workspaceId, role: 'EDITOR' }], membershipsTruncated: false, sessionVersion: before!.sessionVersion });
        expect(await resolveWorkspaceMembership(a.userId, a.workspaceSlug)).toBeNull();
        expect(await resolveWorkspaceMembership(a.userId, b.workspaceSlug)).toMatchObject({ workspaceId: b.workspaceId, role: 'EDITOR' });
        // ... and the other workspace takes their work as before.
        const book = await createBook(workspaceCtx({ userId: a.userId, workspaceId: b.workspaceId, workspaceSlug: b.workspaceSlug }, 'EDITOR'), { title: 'Elsewhere' });
        expect(book.id).toEqual(expect.any(String));
        // The deleted one is listed for its OWNER to restore, nowhere else.
        expect((await listRestorableWorkspaces({ requestId: randomUUID(), userId: a.userId })).workspaces.map((w) => w.workspaceId)).toEqual([a.workspaceId]);
    });
});

describe('restoring it', () => {
    it('an OWNER restores it whole within the window; a stranger, or past the window, cannot', async () => {
        const { owner, ctx } = await populated();
        const before = await rowsOf(owner.workspaceId);
        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: owner.workspaceId } })).name;
        await requestWorkspaceDeletion(ctx, { confirmName: name, deleteAccount: true }, { removeJobs });
        const ownerCtx = { requestId: randomUUID(), userId: owner.userId };
        expect((await listRestorableWorkspaces(ownerCtx)).workspaces).toEqual([expect.objectContaining({ workspaceId: owner.workspaceId, name, accountDeletionRequested: true })]);
        const stranger = await createAccount();
        await expect(restoreWorkspace({ requestId: randomUUID(), userId: stranger.userId }, owner.workspaceId)).rejects.toBeInstanceOf(NotFoundError);
        expect((await restoreWorkspace(ownerCtx, owner.workspaceId)).slug).toBe(owner.workspaceSlug);
        expect(await resolveWorkspaceMembership(owner.userId, owner.workspaceSlug)).not.toBeNull();
        const after = await rowsOf(owner.workspaceId);
        // Whole: every table holds what it held (the audit trail gained the two rows that record it).
        expect({ ...after, AuditLog: 0 }).toEqual({ ...before, AuditLog: 0 });
        expect(await prisma.workspace.findUniqueOrThrow({ where: { id: owner.workspaceId }, select: { purgeAccountOfId: true, deletedAt: true } })).toEqual({ purgeAccountOfId: null, deletedAt: null });

        await requestWorkspaceDeletion(ctx, { confirmName: name }, { removeJobs });
        await backdate(owner.workspaceId);
        await expect(restoreWorkspace(ownerCtx, owner.workspaceId)).rejects.toBeInstanceOf(NotFoundError);
    });
});

describe('the purge, 30 days on', () => {
    it('leaves ZERO rows of the workspace in every workspace-scoped table — its audit trail included — nothing in storage, no job; one platform record', async () => {
        const { owner, ctx, bookIds, studyFolder: mine } = await populated();
        const neighbour = await populated();
        const before = await rowsOf(owner.workspaceId);
        // The fixture is not empty where it matters (a purge over nothing proves nothing).
        for (const t of ['Book', 'BibleElement', 'BibleEntryVersion', 'ManuscriptScene', 'SceneVersion', 'SceneElementLink', 'SceneBeatLink', 'MapSnapshot', 'WorkspaceMembership', 'ToolConnection', 'ToolLook', 'GameProjectLink', 'GameDocument', 'AgentRun', 'AgentStep', 'AgentToolCall', 'ToolApproval', 'ProjectCheckpoint', 'EngineReceipt', 'GameAsset', 'GameAssetVersion', 'GameMilestone', ...EVIDENCE_TABLES]) expect(before[t]).toBeGreaterThan(0);
        expect(SCOPED.length).toBeGreaterThanOrEqual(60);

        const storage = getStorageProvider();
        const key = buildWorkspaceObjectKey(owner.workspaceId, 'exports', 'archive.zip');
        await storage.write(key, Buffer.from('an object of the workspace'));
        const neighbourKey = buildWorkspaceObjectKey(neighbour.owner.workspaceId, 'exports', 'archive.zip');
        await storage.write(neighbourKey, Buffer.from('a neighbour’s object'));
        // 13.2: what the app keeps on this computer for a game's engine work, a book in Recently deleted included.
        const appData = await fs.mkdtemp(path.join(os.tmpdir(), 'ink-wsdel-'));
        const kept = (id: string) => path.join(appData, 'projects', id);
        for (const id of [...bookIds, ...neighbour.bookIds]) {
            await fs.mkdir(path.join(kept(id), 'checkpoints'), { recursive: true });
            await fs.writeFile(path.join(kept(id), 'checkpoints', 'tower.blend'), 'a scene');
            // 14.H, item 11: and every other thing Phase 14 keeps there: a file taken in, one half copied, what is shown of
            // a model, and a job folder of Blender's
            for (const [at, bytes] of [['blobs/ab/abcd', 'a model'], ['blobs/staging/half', 'half a copy'], ['previews/abcd/list.json', '{}'], ['jobs/call0001/job.json', '{}'], ['jobs/call0001/out/model.glb', 'glTF']]) {
                await fs.mkdir(path.dirname(path.join(kept(id), at)), { recursive: true });
                await fs.writeFile(path.join(kept(id), at), bytes);
            }
        }

        // 17.1: what a study keeps on this computer, under a random name that no row of a book holds.
        const studyFolder = (id: string) => path.join(appData, 'evidence', id);
        for (const id of [mine, neighbour.studyFolder]) {
            await fs.mkdir(path.join(studyFolder(id), 'captures'), { recursive: true });
            await fs.writeFile(path.join(studyFolder(id), 'captures', 'raw.bin'), 'a large raw file');
        }

        // 13.3: and copies in a folder the author chose, beside something of their own.
        const chosen = await fs.mkdtemp(path.join(os.tmpdir(), 'ink-chosen-'));
        await fs.writeFile(path.join(chosen, 'my own.txt'), 'the author’s');
        const more = await createBook(ctx, { title: 'Copies elsewhere', medium: 'GAME' });
        const { projectLinkId } = await seedEngineRows(ctx, more.id, 'chosen', chosen);
        await fs.mkdir(path.join(chosen, CHOSEN_CHECKPOINTS, projectLinkId), { recursive: true });

        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: owner.workspaceId } })).name;
        await requestWorkspaceDeletion(ctx, { confirmName: name, deleteAccount: true }, { removeJobs });
        // Not due yet: the purge leaves it.
        await purgeDeletedWorkspaces({ removeJobs, appData });
        expect((await rowsOf(owner.workspaceId)).Workspace).toBe(1);
        expect((await fs.readdir(path.join(appData, 'projects'))).length).toBe(4);
        expect((await fs.readdir(path.join(appData, 'evidence'))).length).toBe(2);

        await enqueue('prose-check', { workspaceId: owner.workspaceId, sceneId: 'sc_late' }, { queueName, delay: 600_000 });
        // Its job cursors are global rows no cascade reaches (7.4 review): one for it, one for the neighbour.
        const cursorNames = (id: string) => workspaceJobCursorNames(id);
        await runWithoutRls({ reason: 'test' }, async (db) => {
            for (const n of [...cursorNames(owner.workspaceId), ...cursorNames(neighbour.owner.workspaceId)]) await JobCursorRepository.save(db, n, 'abcdef01D');
        });
        await backdate(owner.workspaceId);
        const result = await purgeDeletedWorkspaces({ removeJobs, appData });
        expect(result).toMatchObject({ failed: 0 });
        expect(result.purged).toBeGreaterThanOrEqual(1);

        // The audit trail held the workspace's history up to the purge (a purge over an empty trail proves nothing)...
        expect(before.AuditLog).toBeGreaterThan(0);
        const after = await rowsOf(owner.workspaceId);
        const notEmpty = Object.entries(after).filter(([, n]) => n > 0);
        expect(notEmpty).toEqual([]);
        expect(after.AuditLog).toBe(0);
        // The neighbour is untouched.
        expect(await rowsOf(neighbour.owner.workspaceId)).toEqual(expect.objectContaining({ Workspace: 1, Book: expect.any(Number) }));
        expect((await rowsOf(neighbour.owner.workspaceId)).Book).toBeGreaterThan(0);
        // Storage: nothing under the workspace's prefix; the neighbour's object stands.
        await expect(storage.head(key)).rejects.toThrow();
        await expect(storage.head(neighbourKey)).resolves.toMatchObject({ sizeBytes: expect.any(Number) });
        await storage.delete(neighbourKey);
        // The computer's disk: neither book's folder; the neighbour's stand.
        expect((await fs.readdir(path.join(appData, 'projects'))).sort()).toEqual([...neighbour.bookIds].sort());
        // Nor the study's folder (17.1): the purge read where it was before the rows went. The neighbour's stands.
        expect(await fs.readdir(path.join(appData, 'evidence'))).toEqual([neighbour.studyFolder]);
        await fs.rm(appData, { recursive: true });
        expect(await fs.readdir(chosen)).toEqual(['my own.txt']);
        await fs.rm(chosen, { recursive: true });
        // Jobs: none names it.
        const named = (await getQueue(queueName).getJobs(['delayed', 'waiting', 'completed', 'failed'], 0, 500)).filter((j) => (j.data as { workspaceId?: string }).workspaceId === owner.workspaceId);
        expect(named).toEqual([]);
        // Its job cursors went with it; the neighbour's stand.
        const cursorsLeft = (id: string) => runWithoutRls({ reason: 'test' }, (db) => db.jobCursor.count({ where: { name: { in: cursorNames(id) } } }));
        expect(await cursorsLeft(owner.workspaceId)).toBe(0);
        expect(await cursorsLeft(neighbour.owner.workspaceId)).toBe(cursorNames(neighbour.owner.workspaceId).length);
        // The account: deleted, as asked, since it belonged to no other workspace.
        expect(await prisma.user.count({ where: { id: owner.userId } })).toBe(0);
        // ... and what remains is the platform's record: the id and a date, nothing else.
        const record = await runWithoutRls({ reason: 'test' }, (db) => db.purgedWorkspace.findMany({ where: { purgedWorkspaceId: owner.workspaceId } }));
        expect(record).toEqual([{ purgedWorkspaceId: owner.workspaceId, purgedAt: expect.any(Date) }]);
        // Nothing appends to a purged workspace's trail (a sign-in event, a job still running): refused by the database.
        // (The writer refuses first, finding no key; the database refuses whoever writes, the owning role included.)
        await expect(appendAuditEntry({ workspaceId: owner.workspaceId, actorUserId: null, actorType: 'SYSTEM', action: 'LATE', entityType: 'Test', entityId: null })).rejects.toThrow();
        await expect(
            prisma.$executeRaw`INSERT INTO "AuditLog" ("id", "workspaceId", "actorType", "action", "entityType", "detailsJson", "entryHash") VALUES (${randomUUID()}, ${owner.workspaceId}, 'SYSTEM', 'LATE', 'Test', '{}'::jsonb, 'x')`,
        ).rejects.toThrow(/AUDIT_WORKSPACE_GONE/);
        // The neighbour's trail is untouched.
        expect((await rowsOf(neighbour.owner.workspaceId)).AuditLog).toBeGreaterThan(0);
    });

    it('the audit trail admits no other delete: a standing workspace’s rows are refused even with the purge’s marker', async () => {
        const a = await createAccount();
        expect(await prisma.auditLog.count({ where: { workspaceId: a.workspaceId } })).toBeGreaterThan(0);
        await expect(prisma.auditLog.deleteMany({ where: { workspaceId: a.workspaceId } })).rejects.toThrow(/append-only/);
        await expect(
            runWithoutRls({ reason: 'test' }, (db) =>
                db.$transaction(async (tx) => {
                    await tx.$executeRaw`SELECT set_config('inkquisitor.workspace_purge', ${a.workspaceId}, true)`;
                    await tx.$executeRaw`DELETE FROM "AuditLog" WHERE "workspaceId" = ${a.workspaceId}`;
                }),
            ),
        ).rejects.toThrow(/append-only/);
        await expect(prisma.$executeRaw`TRUNCATE "AuditLog"`).rejects.toThrow(/append-only/);
        // The platform record is append-only too, and no workspace context can read it.
        await expect(runInWorkspaceContext(jobScope(a.workspaceId), (db) => db.purgedWorkspace.count())).rejects.toThrow(/permission denied/);
    });

    it('keeps the account of a requester who joined another workspace meanwhile', async () => {
        const a = await createAccount();
        const name = (await prisma.workspace.findUniqueOrThrow({ where: { id: a.workspaceId } })).name;
        await requestWorkspaceDeletion(workspaceCtx(a), { confirmName: name, deleteAccount: true }, { removeJobs });
        const b = await createAccount();
        await addMember(b.workspaceId, a.userId, 'READER');
        await backdate(a.workspaceId);
        await purgeDeletedWorkspaces({ removeJobs });
        expect(await prisma.workspace.count({ where: { id: a.workspaceId } })).toBe(0);
        expect(await prisma.user.count({ where: { id: a.userId } })).toBe(1);
    });
});
