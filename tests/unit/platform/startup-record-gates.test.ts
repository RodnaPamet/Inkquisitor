/**
 * Every model feature's D11 gate is reported at start (Phase 4.H-a, #63).
 * Until 4.H-a only the reconcile step's report was read, so a production
 * deployment with no record for the continuity check, the stress test, the gap
 * ranking or the tie-break said nothing until an author asked why the feature
 * did nothing.
 */
jest.mock('@/lib/startup-checks', () => ({ enforceProductionConfig: jest.fn() }));
jest.mock('@/lib/security/encryption-sentinel', () => ({ runEncryptionSentinel: jest.fn() }));
jest.mock('@/lib/observability/instrumentation', () => ({ initTelemetry: jest.fn() }));
jest.mock('@/lib/observability/sentry', () => ({ initSentry: jest.fn() }));
jest.mock('@/lib/mailer', () => ({ initMailerFromEnv: jest.fn() }));
jest.mock('@/lib/observability/shutdown', () => ({ installShutdownHandlers: jest.fn() }));

import { repoRelativeFiles } from '../../helpers/repo-files';
import { registerNode } from '@/instrumentation-node';
import { GATE_REPORTS, recordGateReports } from '@/lib/evals/record-gate-reports';
import { gameReconcileGate, gameReconcileGateReport } from '@/lib/game/reconcile/record-gate';

const env = process.env as Record<string, string | undefined>;
const saved = { NODE_ENV: env.NODE_ENV, NEXT_PHASE: env.NEXT_PHASE };

afterEach(() => {
    env.NODE_ENV = saved.NODE_ENV;
    if (saved.NEXT_PHASE === undefined) delete env.NEXT_PHASE;
    else env.NEXT_PHASE = saved.NEXT_PHASE;
});

const GATE_FILE = /^src\/lib\/.*(?:record-gate|compaction-gate)\.ts$/;

it('every gate module’s exported report is listed', async () => {
    const files = repoRelativeFiles().filter((f) => GATE_FILE.test(f));
    expect(files.length).toBeGreaterThan(0);
    const listed = new Set(Object.values(GATE_REPORTS));
    for (const file of files) {
        const mod = (await import(`../../../${file}`)) as Record<string, unknown>;
        const reports = Object.entries(mod).filter(([name, v]) => /GateReport$/.test(name) && typeof v === 'function');
        expect({ file, reports: reports.length }).toEqual({ file, reports: 1 });
        expect({ file, listed: listed.has(reports[0][1] as never) }).toEqual({ file, listed: true });
    }
    expect(listed.size).toBe(files.length);
});

it('production: every committed record is a real model\u2019s, so no gate is left unmounted and no gate line is written', async () => {
    env.NODE_ENV = 'production';
    delete env.NEXT_PHASE;
    expect(await recordGateReports('model')).toEqual([]);
    const lines: string[] = [];
    const exit = jest.fn();
    await registerNode({ report: (l) => void lines.push(l), exit });
    expect(exit).not.toHaveBeenCalled();
    for (const phrase of ['reconcile step', 'deep continuity check', 'stress test', 'gap hunt', 'tie-break', 'rounds summary']) {
        expect(lines.filter((l) => l.startsWith('[startup] WARN: ') && l.includes(phrase))).toEqual([]);
    }
});

it('the game reconcile\u2019s record is owed (12.5b): its gate refuses it in production, and its line is written only once games are released', async () => {
    expect(await gameReconcileGate('model')).toMatchObject({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED' });
    expect(await gameReconcileGateReport('model')).toBeNull();
    expect(await gameReconcileGateReport('model', true)).toMatch(/^the game's reconcile has no evaluation record this deployment accepts \(STRUCTURAL_RECORD_REFUSED\)/);
    expect(await gameReconcileGateReport('structural', true)).toBeNull();
});

it('development accepts the structural records: no gate line', async () => {
    expect(await recordGateReports('structural')).toEqual([]);
});
