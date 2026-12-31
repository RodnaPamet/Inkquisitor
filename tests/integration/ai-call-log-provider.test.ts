/**
 * A CALL NAMES ITS PROVIDER (subphase 10.4, D76): every `AiCallLog` row carries `provider`, written by the call itself
 * through the product's own path, a row written without one (an older release's, during a roll or after a rollback)
 * reads the hosted provider, and the two CHECKs hold the shapes the code holds.
 */
import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db';
import { MODEL_ID_MAX_LENGTH } from '@/lib/ai/model-id';
import { seedAiCall } from '../helpers/ai-calls';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

let account: Awaited<ReturnType<typeof createAccount>>;
beforeAll(async () => {
    account = await createAccount({ workspaceName: 'Provider column' });
});

const id = () => `call-${randomBytes(8).toString('hex')}`;

/** Inserts one row as the superuser: the columns given, and the rest the least a row needs. */
async function insertRow(columns: { provider?: string; model?: string }): Promise<string> {
    const rowId = id();
    const model = columns.model ?? 'claude-haiku-5-5';
    const ws = account.workspaceId;
    if (columns.provider === undefined) {
        await prisma.$executeRaw`
            INSERT INTO "AiCallLog" ("id", "workspaceId", "purpose", "promptId", "promptVersion", "tier", "model", "outputMode", "attempts",
                "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "costMicroUsd", "costEstimated", "worstCaseMicroUsd",
                "durationMs", "outcome", "guardReviewRequired", "startedAt")
            VALUES (${rowId}, ${ws}, 'test.provider', 'test.provider', '1', 'FAST', ${model}, 'json_schema', 1, 0, 0, 0, 0, 0, false, 0, 0, 'OK', false, now())`;
    } else {
        await prisma.$executeRaw`
            INSERT INTO "AiCallLog" ("id", "workspaceId", "purpose", "promptId", "promptVersion", "tier", "model", "outputMode", "attempts",
                "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "costMicroUsd", "costEstimated", "worstCaseMicroUsd",
                "durationMs", "outcome", "guardReviewRequired", "startedAt", "provider")
            VALUES (${rowId}, ${ws}, 'test.provider', 'test.provider', '1', 'FAST', ${model}, 'json_schema', 1, 0, 0, 0, 0, 0, false, 0, 0, 'OK', false, now(), ${columns.provider})`;
    }
    return rowId;
}

it('a call made through the product’s own path records its provider', async () => {
    const callId = await seedAiCall(workspaceCtx(account), null, 'provider');
    const row = await prisma.aiCallLog.findUniqueOrThrow({ where: { id: callId }, select: { provider: true, model: true } });
    expect(row).toEqual({ provider: 'anthropic', model: 'claude-haiku-5-5' });
});

it('a row written without a provider (the release before) reads the hosted provider', async () => {
    const rowId = await insertRow({});
    const row = await prisma.aiCallLog.findUniqueOrThrow({ where: { id: rowId }, select: { provider: true } });
    expect(row.provider).toBe('anthropic');
});

it('the provider CHECK takes the shape the code takes, and refuses others', async () => {
    await expect(insertRow({ provider: 'local-runtime' })).resolves.toEqual(expect.any(String));
    for (const bad of ['Anthropic', 'a', '1provider', 'has space', 'x'.repeat(41)]) {
        await expect(insertRow({ provider: bad })).rejects.toThrow(/AiCallLog_provider_shape/);
    }
});

it('the model CHECK takes the widened shape and its length, and refuses what the constant refuses', async () => {
    for (const good of ['qwen3:8b', 'meta/llama-4.1', 'a'.repeat(MODEL_ID_MAX_LENGTH)]) await expect(insertRow({ model: good })).resolves.toEqual(expect.any(String));
    for (const bad of ['a'.repeat(MODEL_ID_MAX_LENGTH + 1), 'claude..x', 'Claude', 'a b', "a'b", 'a/b/c']) {
        await expect(insertRow({ model: bad })).rejects.toThrow(/AiCallLog_model_shape/);
    }
});

it('both CHECKs are validated, not left NOT VALID', async () => {
    const rows = await prisma.$queryRaw<Array<{ conname: string; convalidated: boolean }>>`
        SELECT conname::text AS conname, convalidated FROM pg_constraint
        WHERE conrelid = '"AiCallLog"'::regclass AND conname IN ('AiCallLog_provider_shape', 'AiCallLog_model_shape')
        ORDER BY conname`;
    expect(rows).toEqual([
        { conname: 'AiCallLog_model_shape', convalidated: true },
        { conname: 'AiCallLog_provider_shape', convalidated: true },
    ]);
});
