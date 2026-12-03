/**
 * The worker warms the evaluation records at boot (Phase 5.H-b, issue #77 item 1), as the web tier does: every pack's
 * verdict once, and every D11 gate's report, before it takes a job — so no job is the first to replay them inside its
 * own transaction. The warm-up is fail-soft and reports counts and reasons only.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { warmEvaluationRecords } from '@/app-layer/jobs/worker-warmup';

it('checks every pack once and reports refusals and gates by count and reason', async () => {
    const asked: unknown[] = [];
    const r = await warmEvaluationRecords({
        loadPacks: () => 'registry',
        mounts: async (packs) => {
            asked.push(packs);
            return new Map<string, { ok: true } | { ok: false; reason: string }>([
                ['a', { ok: true }],
                ['b', { ok: false, reason: 'NO_RECORD' }],
                ['c', { ok: false, reason: 'NO_RECORD' }],
            ]);
        },
        gates: async () => ['reconcile: no record'],
    });
    expect(asked).toEqual(['registry']);
    expect(r).toEqual({ packs: 3, refused: 2, warnings: ['2 of 3 interview packs cannot mount (NO_RECORD ×2)', 'reconcile: no record'] });
});

it('the worker warms them at boot, before it starts taking jobs (the web tier warms its own)', () => {
    const src = readFileSync(path.join(__dirname, '../../../scripts/worker.ts'), 'utf8');
    const boot = src.slice(src.indexOf('async function bootstrap'), src.indexOf('async function shutdown'));
    const warm = boot.indexOf('warmEvaluationRecords(await defaultWarmupDeps())');
    expect(warm).toBeGreaterThan(-1);
    expect(warm).toBeLessThan(boot.indexOf('createJobWorker('));
});

it('the default deps check every pack the registry holds, under the deployment’s record mode', async () => {
    const { getPacks } = await import('@/lib/interview/packs');
    const { defaultWarmupDeps } = await import('@/app-layer/jobs/worker-warmup');
    const r = await warmEvaluationRecords(await defaultWarmupDeps());
    expect(r.packs).toBe(Object.keys(getPacks().files).length);
    expect(r.packs).toBeGreaterThan(0);
}, 60_000);
