/**
 * A production server whose configuration fails to LOAD exits 1.
 *
 * The env schema throws at module load (REDIS_URL missing with validation on,
 * an invalid URL, …). Next treats a throw from the instrumentation hook as
 * "Failed to prepare server" and keeps the process running, answering 500 on
 * every route, /api/livez included. So `registerNode` must run the refusal
 * before loading any `@/env` importer, and turn a load failure into exit 1.
 */
jest.mock('@/lib/startup-checks', () => ({ enforceProductionConfig: jest.fn() }));
jest.mock('@/lib/observability/instrumentation', () => {
    throw new Error('Invalid environment variables\n  REDIS_URL: REDIS_URL is REQUIRED in production');
});
jest.mock('@/lib/observability/sentry', () => ({ initSentry: jest.fn() }));
jest.mock('@/lib/mailer', () => ({ initMailerFromEnv: jest.fn() }));
jest.mock('@/lib/observability/shutdown', () => ({ installShutdownHandlers: jest.fn() }));

import * as fs from 'node:fs';
import * as path from 'node:path';
import { registerNode } from '@/instrumentation-node';
import { enforceProductionConfig } from '@/lib/startup-checks';

const env = process.env as Record<string, string | undefined>;
const saved = { NODE_ENV: env.NODE_ENV, NEXT_PHASE: env.NEXT_PHASE };

afterEach(() => {
    env.NODE_ENV = saved.NODE_ENV;
    env.NEXT_PHASE = saved.NEXT_PHASE;
    if (saved.NEXT_PHASE === undefined) delete env.NEXT_PHASE;
});

it('production: a service that fails to load is a FATAL line and exit 1, after the refusal ran', async () => {
    env.NODE_ENV = 'production';
    delete env.NEXT_PHASE;
    const lines: string[] = [];
    const exit = jest.fn();
    await registerNode({ report: (l) => void lines.push(l), exit });
    expect(enforceProductionConfig).toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
    expect(lines).toEqual([
        "[startup] FATAL: the server's configuration failed to load: Invalid environment variables",
    ]);
});

it('development: the load error is thrown as it is, so the dev overlay shows it', async () => {
    env.NODE_ENV = 'development';
    const exit = jest.fn();
    await expect(registerNode({ report: () => undefined, exit })).rejects.toThrow(/Invalid environment variables/);
    expect(exit).not.toHaveBeenCalled();
});

it('next build is not a running server: the error is thrown, not an exit', async () => {
    env.NODE_ENV = 'production';
    env.NEXT_PHASE = 'phase-production-build';
    const exit = jest.fn();
    await expect(registerNode({ report: () => undefined, exit })).rejects.toThrow();
    expect(exit).not.toHaveBeenCalled();
});

it('instrumentation-node.ts statically imports no module that loads @/env', () => {
    // A static import is evaluated before registerNode's first line, so the
    // env schema would throw before the refusal could run.
    const src = fs.readFileSync(path.resolve(__dirname, '../../../src/instrumentation-node.ts'), 'utf8');
    const staticImports = [...src.matchAll(/^import\s[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1]);
    expect(staticImports.sort()).toEqual(['@/lib/build-phase', '@/lib/startup-checks']);
    for (const p of ['src/lib/startup-checks.ts', 'src/lib/build-phase.ts']) {
        const dep = fs.readFileSync(path.resolve(__dirname, '../../..', p), 'utf8');
        expect(dep).not.toMatch(/from '@\/env'/);
    }
});

describe('the pack mount report (Phase 2.3, D11)', () => {
    it('names how many packs cannot mount and why, in counts and codes; nothing when all mount', async () => {
        const { mountReport } = await import('@/instrumentation-node');
        expect(mountReport(new Map([['a', { ok: true as const }]]))).toBeNull();
        const line = mountReport(
            new Map<string, { ok: true } | { ok: false; reason: string }>([
                ['craft-plot', { ok: false, reason: 'STRUCTURAL_RECORD_REFUSED' }],
                ['craft-mood', { ok: false, reason: 'STRUCTURAL_RECORD_REFUSED' }],
                ['persona-socratic', { ok: false, reason: 'NO_RECORD' }],
                ['craft-pov', { ok: true }],
            ]),
        );
        expect(line).toBe('3 of 4 interview packs cannot mount (STRUCTURAL_RECORD_REFUSED ×2, NO_RECORD ×1): interviews that need them answer 503 PACKS_NOT_MOUNTABLE.');
    });

    it('the shipped packs, as production judges them: every one mounts on a real model\u2019s record, so production says nothing', async () => {
        const { mountReport } = await import('@/instrumentation-node');
        const { packMounts } = await import('@/lib/interview/pack-mount');
        const { getPacks } = await import('@/lib/interview/packs');
        // 12.5a: as the server reports them, a game's are left out while games are dark (`judgedPackNames`); with them,
        // their sixteen structural records are named.
        const { judgedPackNames } = await import('@/lib/interview/pack-mount');
        expect(mountReport(await packMounts(getPacks(), 'model', judgedPackNames(getPacks())))).toBeNull();
        expect(mountReport(await packMounts(getPacks(), 'model', judgedPackNames(getPacks(), true)))).toMatch(/^16 of 43 interview packs cannot mount \(STRUCTURAL_RECORD_REFUSED ×16\)/);
    });

    it('structural records, as production judges them: every one refused, so production says so at every start', async () => {
        const { mountReport } = await import('@/instrumentation-node');
        const { packMounts } = await import('@/lib/interview/pack-mount');
        const { structuralPacks } = await import('../../helpers/structural-packs');
        const copy = await structuralPacks();
        try {
            expect(mountReport(await packMounts(copy.registry, 'model'))).toMatch(/^43 of 43 interview packs cannot mount \(STRUCTURAL_RECORD_REFUSED ×43\)/);
        } finally {
            copy.remove();
        }
    }, 300_000);
});
