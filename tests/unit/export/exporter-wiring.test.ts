/**
 * The exporter is its own process on its own queue (Phase 6.2, D39): `export-build` travels on the export queue and
 * nowhere else, the worker's allowlist leaves it alone, the retention job stays with the worker (it needs neither
 * Java nor Chromium), and a production exporter refuses to start without the tools its image carries.
 */
import { EXPORT_QUEUE_NAME, EXPORTER_JOBS, QUEUE_NAME, queueOf } from '@/app-layer/jobs/types';
import { EXPORTER_SCHEDULES, SCHEDULED_JOBS } from '@/app-layer/jobs/schedules';
import { enforceExporterConfig, exporterConfigProblems } from '@/lib/startup-checks';

const longValue = (seed: string) => `${seed}-`.repeat(8);
const GOOD = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://u:p@db:5432/ink',
    REDIS_URL: 'redis://:pw@redis:6379',
    CLAMAV_HOST: 'clamav:3310',
    FILE_STORAGE_ROOT: '/var/lib/inkquisitor/uploads',
    AUTH_SECRET: longValue('auth'),
    NEXTAUTH_URL: 'https://app.example',
    DATA_ENCRYPTION_KEY: longValue('kek'),
    ANTHROPIC_API_KEY: longValue('key'),
    AI_RETENTION_MODE: 'zdr',
    EPUBCHECK_JAR: '/opt/epubcheck/epubcheck.jar',
    EXPORT_CHROMIUM_PATH: '/usr/bin/chromium-browser',
};

describe('the export queue', () => {
    it('carries export-build alone; everything else stays on the worker’s queue', () => {
        expect(EXPORTER_JOBS).toEqual(['export-build']);
        expect(EXPORT_QUEUE_NAME).not.toBe(QUEUE_NAME);
        expect(queueOf('export-build')).toBe(EXPORT_QUEUE_NAME);
        expect(queueOf('export-retention')).toBe(QUEUE_NAME);
        expect(queueOf('book-purge')).toBe(QUEUE_NAME);
    });

    it('the worker schedules the daily retention; the exporter schedules only its heartbeat', () => {
        expect(SCHEDULED_JOBS.map((s) => s.name)).toContain('export-retention');
        expect(SCHEDULED_JOBS.map((s) => s.name)).not.toContain('export-build');
        expect(EXPORTER_SCHEDULES.map((s) => s.name)).toEqual(['heartbeat']);
        const retention = SCHEDULED_JOBS.find((s) => s.name === 'export-retention')!;
        expect(retention.defaultPayload).toEqual({});
    });
});

describe('the exporter’s start-up checks', () => {
    it('a production exporter needs the EPUBCheck jar and a Chromium; development needs neither', () => {
        expect(exporterConfigProblems(GOOD)).toEqual([]);
        expect(exporterConfigProblems({ NODE_ENV: 'development' })).toEqual([]);
        expect(exporterConfigProblems({ ...GOOD, EPUBCHECK_JAR: undefined }).join(' ')).toMatch(/EPUBCHECK_JAR/);
        expect(exporterConfigProblems({ ...GOOD, EXPORT_CHROMIUM_PATH: '' }).join(' ')).toMatch(/EXPORT_CHROMIUM_PATH/);
    });

    it('exits 1 naming each problem, the web tier’s production checks included', () => {
        const lines: string[] = [];
        const codes: number[] = [];
        enforceExporterConfig({ ...GOOD, EPUBCHECK_JAR: undefined, AUTH_SECRET: undefined }, (l) => lines.push(l), (c) => codes.push(c));
        expect(codes).toEqual([1]);
        expect(lines.some((l) => /FATAL: EPUBCHECK_JAR/.test(l))).toBe(true);
        expect(lines.some((l) => /FATAL: AUTH_SECRET/.test(l))).toBe(true);
        const ok: number[] = [];
        enforceExporterConfig(GOOD, () => undefined, (c) => ok.push(c));
        expect(ok).toEqual([]);
    });
});
