/** What the engine tables hold whoever writes (Phase 13.2): triggers, CHECKs and grants, and the store of documents. */
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { deleteElement } from '@/app-layer/usecases/bible-elements';
import { EngineReceiptRepository } from '@/app-layer/repositories/tools.repository';
import { storeGameDocumentInTx, type GameDocumentWrite } from '@/app-layer/usecases/game-documents';
import { seedEngineRows } from '../helpers/engine-rows';
import { assetEntry } from '../helpers/game-assets';
import { makeGame } from '../helpers/tool-runs';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

let ctx: ReturnType<typeof workspaceCtx>;
let bookId: string;
beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
    bookId = await makeGame(ctx);
});
afterAll(() => prisma.$disconnect());

const store = (doc: Partial<GameDocumentWrite>, book = bookId) => runInWorkspaceContext(ctx, (db) => storeGameDocumentInTx(db, ctx.workspaceId, book, { kind: 'SPEC', levelElementId: null, formatVersion: 1, body: '{"n":1}', baseNumber: null, ...doc }));

describe('a document', () => {
    it('is numbered within its kind and its level; the same text again is the same document', async () => {
        const first = await store({});
        expect(first).toMatchObject({ created: true, document: { number: 1, kind: 'SPEC' } });
        expect(await store({})).toEqual({ document: first.document, created: false });
        expect(await store({ body: '{"n":2}' })).toMatchObject({ created: true, document: { number: 2 } });
        // Back to the first text is a new number: what was handed over last is what the newest one says.
        expect(await store({})).toMatchObject({ created: true, document: { number: 3 } });
        expect(await store({ formatVersion: 2 })).toMatchObject({ created: true, document: { number: 4 } });
        for (const level of ['level_one', 'level_two']) expect(await store({ kind: 'LAYOUT', levelElementId: level })).toMatchObject({ created: true, document: { number: 1, levelElementId: level } });
        expect(await store({}, await makeGame(ctx))).toMatchObject({ created: true, document: { number: 1 } });
    });

    it('two at once are two numbers, or one document when they are the same', async () => {
        const game = await makeGame(ctx);
        const two = await Promise.all([store({ body: '{"a":1}' }, game), store({ body: '{"a":2}' }, game)]);
        expect(two.map((d) => d.document.number).sort()).toEqual([1, 2]);
        const other = await makeGame(ctx);
        expect((await Promise.all([store({}, other), store({}, other)])).filter((d) => d.created)).toHaveLength(1);
    });

    it('is kept as its bytes, encrypted, and never changed or deleted by anybody', async () => {
        const game = await makeGame(ctx);
        const body = '{ "title":\n "The Drowned Tower" }';
        const { id } = (await store({ body }, game)).document;
        const [raw] = await prisma.$queryRaw<Array<{ body: string }>>`SELECT "body" FROM "GameDocument" WHERE "id" = ${id}`;
        expect(raw.body).toMatch(/^v2:/);
        expect(await runInWorkspaceContext(ctx, (db) => db.gameDocument.findUniqueOrThrow({ where: { id }, select: { body: true } }))).toEqual({ body });
        await expect(prisma.$executeRaw`UPDATE "GameDocument" SET "number" = 9 WHERE "id" = ${id}`).rejects.toThrow(/GAME_DOCUMENT_APPEND_ONLY/);
        await expect(prisma.$executeRaw`DELETE FROM "GameDocument" WHERE "id" = ${id}`).rejects.toThrow(/GAME_DOCUMENT_APPEND_ONLY/);
        await expect(runInWorkspaceContext(ctx, (db) => db.gameDocument.deleteMany({ where: { id } }))).rejects.toThrow(/permission denied/);
    });

    it('a level is a layout’s, and a layout’s always', async () => {
        await expect(store({ levelElementId: 'level_one', body: '{"x":1}' })).rejects.toThrow(/GameDocument_level_of_layout/);
        await expect(store({ kind: 'LAYOUT' })).rejects.toThrow(/GameDocument_level_of_layout/);
    });
});

describe('a run, whoever writes', () => {
    let rows: Awaited<ReturnType<typeof seedEngineRows>>;
    beforeEach(async () => {
        bookId = await makeGame(ctx);
        rows = await seedEngineRows(ctx, bookId, 'whoever');
    });

    it('a call’s plan is fixed; it is intended before it is anything else; done has a verdict; a change stands on a checkpoint', async () => {
        const set = (sql: string) => prisma.$executeRawUnsafe(`UPDATE "AgentToolCall" SET ${sql} WHERE "id" = '${rows.callId}'`);
        const at = `now() AT TIME ZONE 'UTC'`;
        for (const change of [`"argsSha256" = '${'0'.repeat(64)}'`, `"stateSha256" = '${'0'.repeat(64)}'`, `"commandId" = 'scene.remove'`, `"effects" = ARRAY['READ']`, '"position" = 2']) await expect(set(change)).rejects.toThrow(/AGENT_TOOL_CALL_PLAN_FIXED/);
        await expect(set(`"status" = 'EXECUTED', "verdict" = 'MATCHED', "checkpointId" = '${rows.checkpointId}', "settledAt" = ${at}`)).rejects.toThrow(/AgentToolCall_change_was_intended/);
        await expect(set(`"status" = 'INTENDED', "intendedAt" = ${at}`)).rejects.toThrow(/AgentToolCall_change_has_checkpoint/);
        await expect(set(`"status" = 'EXECUTED', "intendedAt" = ${at}, "checkpointId" = '${rows.checkpointId}', "settledAt" = ${at}`)).rejects.toThrow(/AgentToolCall_change_has_verdict/);
        await expect(set(`"status" = 'FAILED', "intendedAt" = ${at}, "checkpointId" = '${rows.checkpointId}'`)).rejects.toThrow(/AgentToolCall_settled/);
        // No effects at all is a mistake, never a look: a NULL would pass every rule above.
        await expect(prisma.$executeRawUnsafe(`INSERT INTO "AgentToolCall" ("id", "workspaceId", "bookId", "runId", "position", "commandId", "commandVersion", "effects", "args", "argsSha256", "status", "settledAt")
            VALUES ('call_null_${rows.runId}', '${ctx.workspaceId}', '${bookId}', '${rows.runId}', 2, 'scene.create', 1, NULL, '{}', '${'0'.repeat(64)}', 'EXECUTED', ${at})`)).rejects.toThrow(/AgentToolCall_effects_known/);
        await expect(set(`"status" = 'DONE'`)).rejects.toThrow(/AgentToolCall_/);
    });

    it('an answer cannot be turned round, moved later or used after it lapsed, and one was given to each call at most', async () => {
        const insert = (id: string, call: string | null, over: { scope?: string; effects?: string; expires?: string } = {}) =>
            prisma.$executeRawUnsafe(
                `INSERT INTO "ToolApproval" ("id", "workspaceId", "bookId", "runId", "toolCallId", "scope", "decision", "commandSha256", "stateSha256", "effects", "decidedAt", "expiresAt")
                 VALUES ('${id}', '${ctx.workspaceId}', '${bookId}', '${rows.runId}', ${call ? `'${call}'` : 'NULL'}, '${over.scope ?? 'CALL'}', 'APPROVED', ${call ? `'${'a'.repeat(64)}', '${'b'.repeat(64)}'` : 'NULL, NULL'}, ARRAY['${over.effects ?? 'WRITE_SCENE'}'], (now() AT TIME ZONE 'UTC') - interval '20 minutes', ${over.expires ?? 'NULL'})`,
            );
        const lapsed = `(now() AT TIME ZONE 'UTC') - interval '5 minutes'`;
        await expect(insert('appr_second', rows.callId, { expires: lapsed })).rejects.toThrow(/ToolApproval_one_a_call|23505/);
        await expect(prisma.toolApproval.updateMany({ where: { toolCallId: rows.callId }, data: { decision: 'APPROVED' } })).rejects.toThrow(/TOOL_APPROVAL_USED_ONCE/);
        // For the rest of a run: a build, and nothing else.
        await expect(insert(`appr_${rows.runId}`, null, { scope: 'RUN' })).rejects.toThrow(/ToolApproval_scope_columns/);
        await expect(prisma.$executeRawUnsafe(`INSERT INTO "ToolApproval" ("id", "workspaceId", "bookId", "runId", "scope", "decision", "effects") VALUES ('appr_null_${rows.runId}', '${ctx.workspaceId}', '${bookId}', '${rows.runId}', 'RUN', 'APPROVED', NULL)`)).rejects.toThrow(/ToolApproval_effects_known/);
        await insert(`appr_${rows.runId}`, null, { scope: 'RUN', effects: 'BUILD' });

        const other = await seedEngineRows(ctx, await makeGame(ctx), 'lapsed');
        const call = await prisma.agentToolCall.findUniqueOrThrow({ where: { id: other.callId } });
        const second = await prisma.agentToolCall.create({ data: { ...call, args: '{}', dryRun: '{}', id: `call_${other.callId}`, position: 2 } });
        const approval = await prisma.toolApproval.create({
            data: { workspaceId: ctx.workspaceId, bookId: call.bookId, runId: other.runId, toolCallId: second.id, scope: 'CALL', decision: 'APPROVED', commandSha256: call.argsSha256, stateSha256: call.stateSha256, effects: call.effects, decidedAt: new Date(Date.now() - 20 * 60_000), expiresAt: new Date(Date.now() - 5 * 60_000) },
        });
        const change = (data: { usedAt?: Date; expiresAt?: Date }) => prisma.toolApproval.update({ where: { id: approval.id }, data });
        // Not even with a time written from before it lapsed: the trigger asks the database's clock.
        await expect(change({ usedAt: new Date(Date.now() - 10 * 60_000) })).rejects.toThrow(/TOOL_APPROVAL_USED_ONCE/);
        await expect(change({ expiresAt: new Date(Date.now() + 60_000) })).rejects.toThrow(/TOOL_APPROVAL_USED_ONCE/);
    });

    it('a run and what was done in it are never deleted by the product; an account that goes takes only its name', async () => {
        for (const table of ['AgentRun', 'AgentStep', 'AgentToolCall', 'ToolApproval', 'GameProjectLink', 'ProjectCheckpoint', 'EngineReceipt']) {
            await expect(runInWorkspaceContext(ctx, (db) => db.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "bookId" = '${bookId}'`))).rejects.toThrow(/permission denied/);
        }
        const { id: userId } = await createBareUser();
        await addMember(ctx.workspaceId, userId, 'EDITOR');
        const theirs = await seedEngineRows(workspaceCtx({ userId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR'), bookId, 'theirs').catch((err) => err);
        // One live run a project: the second folder is another, so both stand.
        expect(theirs).toMatchObject({ runId: expect.any(String) });
        await prisma.user.delete({ where: { id: userId } });
        expect(await prisma.agentRun.findUniqueOrThrow({ where: { id: theirs.runId }, select: { requestedById: true } })).toEqual({ requestedById: null });
        expect(await prisma.toolApproval.findFirstOrThrow({ where: { runId: theirs.runId }, select: { decidedById: true, decision: true } })).toEqual({ decidedById: null, decision: 'REFUSED' });
    });
});

describe('a receipt of an asset’s version (14.1), whoever writes', () => {
    it('names one version of an asset of its own game, and no document; and it outlives the bible entry with it', async () => {
        const game = await makeGame(ctx);
        const rows = await seedEngineRows(ctx, game, 'gatehouse');
        const entry = await assetEntry(ctx, game, 'Gatehouse');
        await prisma.gameAsset.update({ where: { id: rows.assetId }, data: { elementId: entry, state: 'DRAFT' } });
        const receipt = await prisma.engineReceipt.findFirstOrThrow({ where: { bookId: game, subject: 'ASSET_VERSION' } });
        expect(receipt).toMatchObject({ assetVersionId: rows.versionId, documentId: null });
        const set = (sql: string) => prisma.$executeRawUnsafe(`UPDATE "EngineReceipt" SET ${sql} WHERE "id" = '${receipt.id}'`);
        await expect(set(`"documentId" = '${rows.documentId}'`)).rejects.toThrow();
        await expect(set(`"assetVersionId" = NULL`)).rejects.toThrow();
        const elsewhere = await seedEngineRows(ctx, await makeGame(ctx), 'elsewhere');
        await expect(
            runInWorkspaceContext(ctx, (db) => EngineReceiptRepository.create(db, ctx.workspaceId, { bookId: game, projectLinkId: rows.projectLinkId, toolCallId: rows.callId, subject: 'ASSET_VERSION', assetVersionId: elsewhere.versionId, enginePath: 'Assets/a.fbx', settingsSha256: null, measured: null, verdict: 'MATCHED', stateSha256: '0'.repeat(64) })),
        ).rejects.toThrow(/EngineReceipt_.*assetVersionId/);

        await deleteElement(ctx, game, entry);
        expect(await prisma.gameAsset.findUniqueOrThrow({ where: { id: rows.assetId } })).toMatchObject({ elementId: null, state: 'RETIRED' });
        expect(await prisma.gameAssetVersion.count({ where: { id: rows.versionId } })).toBe(1);
        expect(await prisma.engineReceipt.findUniqueOrThrow({ where: { id: receipt.id } })).toEqual(receipt);
    });
});

it('what was asked to be added is all there or not at all, and says why only once it was refused (14.1)', async () => {
    const { assetId } = await seedEngineRows(ctx, await makeGame(ctx), 'asked');
    const set = (sql: string) => prisma.$executeRawUnsafe(`UPDATE "GameAsset" SET ${sql} WHERE "id" = '${assetId}'`);
    for (const wrong of [`"ask" = NULL`, `"askedAt" = NULL`, `"askReason" = 'FILE_MISSING'`, `"askState" = 'REFUSED'`, `"askState" = 'DONE'`, `"askState" = NULL`]) await expect([wrong, set(wrong)][1]).rejects.toThrow(/GameAsset_ask/);
    await set(`"askState" = 'REFUSED', "askReason" = 'FILE_MISSING', "askFile" = 0`);
    await set(`"askState" = NULL, "ask" = NULL, "askedAt" = NULL, "askedById" = NULL, "askReason" = NULL, "askFile" = NULL`);
});

it('what a run was asked for is an object that says what to do, or nothing (14.3)', async () => {
    const { runId } = await seedEngineRows(ctx, await makeGame(ctx), 'wanted');
    const set = (json: string) => prisma.$executeRawUnsafe(`UPDATE "AgentRun" SET "asked" = ${json} WHERE "id" = '${runId}'`);
    for (const wrong of [`'"GREYBOX"'::jsonb`, `'[]'::jsonb`, `'{}'::jsonb`, `'{"do":1}'::jsonb`, `'null'::jsonb`]) await expect([wrong, set(wrong)][1]).rejects.toThrow(/AgentRun_asked_shape/);
    await set(`NULL`);
});
