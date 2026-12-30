/**
 * The job layer without Redis: the registry, the schedules, the cron matcher,
 * the scheduler tick, the job-id check and the heartbeat writer.
 */
import { InternalError } from '@/lib/errors/types';
import { executorRegistry } from '@/app-layer/jobs/executor-registry';
import { SCHEDULED_JOBS } from '@/app-layer/jobs/schedules';
import { cronMatchesNow, scheduler } from '@/app-layer/jobs/scheduler';
import { registerSchedules } from '@/app-layer/jobs/register-schedules';
import { isValidBullMqJobId } from '@/app-layer/jobs/queue';
import {
    ALL_QUEUE_NAMES,
    EXPORT_QUEUE_NAME,
    GAME_QUEUE_NAME,
    TOOL_HOST_JOBS,
    JOB_DEFAULTS,
    LONG_JOB_CONCURRENCY,
    LONG_JOB_QUEUE_NAME,
    LONG_JOBS,
    LONG_JOBS_IN_FLIGHT_MAX,
    NIGHTLY_JOB_QUEUE_NAME,
    NIGHTLY_JOBS,
    QUEUE_NAME,
    queueOf,
    type JobName,
} from '@/app-layer/jobs/types';
import { relocateToOwnQueue } from '@/app-layer/jobs/worker';
import { WORKSPACE_DELETED } from '@/app-layer/jobs/workspace-isolation';
import {
    beat,
    isWorkerHealthy,
    WORKER_HEARTBEAT_KEY,
    WORKER_HEARTBEAT_TTL_SECONDS,
} from '@/app-layer/jobs/heartbeat';
import { OTEL_CARRIER_KEY, readTraceCarrier, stripTraceCarrier } from '@/lib/observability/job-trace';

afterEach(() => executorRegistry._reset());

describe('executor registry', () => {
    it('registers the heartbeat, the book purge (Phase 1.H), the call-log retention (2.H), the research run (2.6), the source ingestion (4.0), the fact layer’s dispatcher and extraction (4.1) the backfill (4.H-b), the embedding backfill (7.4), the question dedupe rekey (#43), and the nightly continuity dispatcher and check (4.2) and the stress test (4.3), the prose check (5.2), the draft reading’s dispatcher and run (5.3), the export build and retention (6.2), the data retention (#123, #115, #79), the account email and the lifecycle email’s dispatcher and send (7.2), nothing else', () => {
        expect(executorRegistry.listRegistered()).toEqual(['heartbeat', 'book-purge', 'scene-purge', 'workspace-purge', 'ai-call-log-retention', 'data-retention', 'export-build', 'export-retention', 'account-email', 'lifecycle-email-dispatch', 'lifecycle-email', 'research-run', 'source-ingest', 'fact-layer-dispatch', 'bible-facts', 'embedding-backfill', 'question-dedupe-rekey', 'fact-backfill', 'continuity-dispatch', 'continuity-check', 'draft-read-dispatch', 'draft-read', 'stress-test', 'prose-check']);
    });

    it('the heartbeat is a no-op that succeeds', async () => {
        const r = await executorRegistry.execute('heartbeat', {});
        expect(r).toMatchObject({ jobName: 'heartbeat', success: true, itemsActioned: 0 });
    });

    it('isolates a throwing executor into a failure result, and refuses a duplicate', async () => {
        executorRegistry._reset(false);
        executorRegistry.register('heartbeat', async () => {
            throw new InternalError('executor exploded');
        });
        const r = await executorRegistry.execute('heartbeat', {});
        // An AppError's own message is the failure reason; a third party's is
        // withheld (tests/unit/observability/safe-error.test.ts).
        expect(r).toMatchObject({ success: false, errorMessage: 'executor exploded' });
        expect(() => executorRegistry.register('heartbeat', async () => r)).toThrow(/Duplicate/);
    });

    it('a job with no executor fails without throwing', async () => {
        const r = await executorRegistry.execute('no-such-job' as 'heartbeat', {});
        expect(r.success).toBe(false);
        expect(r.errorMessage).toMatch(/No executor/);
    });
});

describe('schedules', () => {
    it('every scheduled job has an executor and defaults', () => {
        expect(scheduler.validateRegistrations()).toEqual({ valid: true, missing: [] });
        for (const s of SCHEDULED_JOBS) expect(JOB_DEFAULTS[s.name]).toBeDefined();
    });

    it('the book purge runs once a day, off the hour', () => {
        const purge = SCHEDULED_JOBS.find((s) => s.name === 'book-purge');
        expect(purge?.pattern).toMatch(/^([1-9]|[1-5]\d) \d{1,2} \* \* \*$/);
    });

    it('the scene and workspace purges run once a day, off the hour, after the book purge (Phase 5.H-a)', () => {
        for (const name of ['scene-purge', 'workspace-purge'] as const) {
            const purge = SCHEDULED_JOBS.find((s) => s.name === name);
            expect(purge?.pattern).toMatch(/^([1-9]|[1-5]\d) \d{1,2} \* \* \*$/);
        }
    });

    it('the call-log retention runs once a day, off the hour (Phase 2.H)', () => {
        const retention = SCHEDULED_JOBS.find((s) => s.name === 'ai-call-log-retention');
        expect(retention?.pattern).toMatch(/^([1-9]|[1-5]\d) \d{1,2} \* \* \*$/);
    });

    it('the data retention runs once a day, off the hour, after the workspace purge (#123, #115, #79)', () => {
        const retention = SCHEDULED_JOBS.find((s) => s.name === 'data-retention');
        expect(retention?.pattern).toMatch(/^([1-9]|[1-5]\d) \d{1,2} \* \* \*$/);
        const purge = SCHEDULED_JOBS.find((s) => s.name === 'workspace-purge')!;
        const at = (p: string) => Number(p.split(' ')[1]) * 60 + Number(p.split(' ')[0]);
        expect(at(retention!.pattern)).toBeGreaterThan(at(purge.pattern));
    });

    it('the heartbeat TTL survives at least three missed beats of its cron', () => {
        const hb = SCHEDULED_JOBS.find((s) => s.name === 'heartbeat');
        const minutes = Number(/^\*\/(\d+) /.exec(hb!.pattern)?.[1]);
        expect(minutes).toBeGreaterThan(0);
        expect(WORKER_HEARTBEAT_TTL_SECONDS).toBeGreaterThanOrEqual(minutes * 60 * 3);
    });

    it('registerSchedules upserts each schedule with its JOB_DEFAULTS as opts', async () => {
        const calls: unknown[][] = [];
        const count = await registerSchedules({ upsertJobScheduler: async (...args: unknown[]) => { calls.push(args); return undefined as never; } } as never);
        expect(count).toBe(SCHEDULED_JOBS.length);
        expect(calls[0][0]).toBe('heartbeat');
        expect(calls[0][1]).toEqual({ pattern: '*/2 * * * *' });
        expect(calls[0][2]).toMatchObject({ name: 'heartbeat', opts: { attempts: 1 } });
    });

    it('the queue has a product-specific name', () => {
        expect(QUEUE_NAME).toBe('inkquisitor-jobs');
    });

    it('the long model jobs and the nightly per-book jobs travel on queues of their own (A-67); every other job but the export and the tool host’s stays on the main one', () => {
        expect(new Set([QUEUE_NAME, LONG_JOB_QUEUE_NAME, NIGHTLY_JOB_QUEUE_NAME, EXPORT_QUEUE_NAME, GAME_QUEUE_NAME]).size).toBe(5);
        expect(ALL_QUEUE_NAMES).toEqual([QUEUE_NAME, LONG_JOB_QUEUE_NAME, NIGHTLY_JOB_QUEUE_NAME, EXPORT_QUEUE_NAME, GAME_QUEUE_NAME]);
        for (const name of Object.keys(JOB_DEFAULTS) as JobName[]) {
            const expected =
                name === 'export-build' ? EXPORT_QUEUE_NAME : TOOL_HOST_JOBS.includes(name) ? GAME_QUEUE_NAME : LONG_JOBS.includes(name) ? LONG_JOB_QUEUE_NAME : NIGHTLY_JOBS.includes(name) ? NIGHTLY_JOB_QUEUE_NAME : QUEUE_NAME;
            expect([name, queueOf(name)]).toEqual([name, expected]);
            // The main Worker moves what is not its own to its own queue, and never the exporter's job or the tool host's to the worker.
            expect([name, relocateToOwnQueue(name)]).toEqual([name, [QUEUE_NAME, EXPORT_QUEUE_NAME, GAME_QUEUE_NAME].includes(expected) ? null : expected]);
        }
        expect([...LONG_JOBS].sort()).toEqual(['research-run', 'source-ingest', 'stress-test']);
        expect([...NIGHTLY_JOBS].sort()).toEqual(['continuity-check', 'draft-read']);
        // What starts a tool on the author's computer (13.2): the tool host's alone, in the desktop application.
        expect([...TOOL_HOST_JOBS].sort()).toEqual(['asset-check', 'asset-errand', 'asset-file', 'asset-preview', 'game-run', 'project-bible', 'project-folder', 'run-rollback', 'tool-call-check', 'tools-discover']);
        // The dispatchers that fan the nightly jobs out are short, and stay the main Worker's.
        expect(queueOf('continuity-dispatch')).toBe(QUEUE_NAME);
        expect(queueOf('draft-read-dispatch')).toBe(QUEUE_NAME);
        // One workspace at its long-job bound still leaves another a long slot.
        expect(LONG_JOBS_IN_FLIGHT_MAX).toBeGreaterThan(0);
        expect(LONG_JOB_CONCURRENCY).toBeGreaterThan(LONG_JOBS_IN_FLIGHT_MAX);
    });

    it('the worker process consumes the long and nightly queues with their own jobs alone, and closes them on shutdown', () => {
        const fs = jest.requireActual('node:fs') as typeof import('node:fs');
        const src = fs.readFileSync('scripts/worker.ts', 'utf8');
        const boot = src.slice(src.indexOf('async function bootstrap'), src.indexOf('async function shutdown'));
        const call = (name: string) => {
            const from = boot.indexOf(`${name} = createJobWorker(`);
            expect(from).toBeGreaterThanOrEqual(0);
            return boot.slice(from, boot.indexOf('});', from));
        };
        const long = call('longWorker');
        expect(long).toContain('queueName: LONG_JOB_QUEUE_NAME,');
        expect(long).toContain('concurrency: LONG_JOB_CONCURRENCY,');
        expect(long).toContain('jobs: LONG_JOBS,');
        const nightly = call('nightlyWorker');
        expect(nightly).toContain('queueName: NIGHTLY_JOB_QUEUE_NAME,');
        expect(nightly).toContain('concurrency: NIGHTLY_JOB_CONCURRENCY,');
        expect(nightly).toContain('jobs: NIGHTLY_JOBS,');
        expect(boot).toContain('worker = createJobWorker({ connection, log, relocateTo: relocateToOwnQueue });');
        const shutdown = src.slice(src.indexOf('async function shutdown'));
        expect(shutdown).toContain('await Promise.all([worker?.close(), longWorker?.close(), nightlyWorker?.close()]);');
    });

    it('the release rules name every queue and every job routed off the main one: a rollback to a release that does not consume a queue strands what waits on it', () => {
        // A release from before A-67 consumes only the main and the exporter queues, so a rollback past it leaves every
        // long and nightly job unrun; the operator reads what that does, and what a later queue must do instead, in
        // docs/deployment.md, "Releasing". A queue added, or a job moved off the main one, names itself there too.
        const fs = jest.requireActual('node:fs') as typeof import('node:fs');
        const doc = fs.readFileSync('docs/deployment.md', 'utf8');
        const from = doc.indexOf('\n## Releasing\n');
        expect(from).toBeGreaterThanOrEqual(0);
        const end = doc.indexOf('\n## ', from + 1);
        const releasing = doc.slice(from, end === -1 ? undefined : end);
        expect(releasing).toContain('**A new job queue ships in two deploys**');
        expect(releasing).toContain('**Rolling back past that release strands what waits on the two queues**');
        // jobs-1: what a deleted workspace's stranded job does when it is reached is the code's answer, named there.
        expect(releasing).toContain(`\`${WORKSPACE_DELETED}\``);
        const routedOff = (Object.keys(JOB_DEFAULTS) as JobName[]).filter((name) => queueOf(name) !== QUEUE_NAME);
        expect(routedOff.length).toBeGreaterThan(0);
        for (const name of [...ALL_QUEUE_NAMES, ...routedOff]) expect([name, releasing.includes(`\`${name}\``)]).toEqual([name, true]);
    });
});

describe('cron matcher and tick', () => {
    it('matches steps, lists, ranges and exact values in UTC', () => {
        const t = new Date('2026-11-18T10:04:00Z'); // Wednesday
        expect(cronMatchesNow('*/2 * * * *', t)).toBe(true);
        expect(cronMatchesNow('*/3 * * * *', t)).toBe(false);
        expect(cronMatchesNow('4 10 * * 3', t)).toBe(true);
        expect(cronMatchesNow('0,4 9-11 18 11 *', t)).toBe(true);
        expect(cronMatchesNow('4 10 * * 1', t)).toBe(false);
    });

    it('honours a schedule timezone', () => {
        const t = new Date('2026-07-01T07:30:00Z');
        expect(cronMatchesNow('30 9 * * *', t, 'Europe/Sofia')).toBe(false);
        expect(cronMatchesNow('30 10 * * *', t, 'Europe/Sofia')).toBe(true);
    });

    it('tick runs exactly the jobs that are due', async () => {
        // The fact layer's dispatcher (4.1) is due every minute; here it is a no-op, as the heartbeat is (no database in a unit test).
        const spy = jest.fn(async () => ({ jobName: 'fact-layer-dispatch', jobRunId: 'x', success: true, startedAt: '', completedAt: '', durationMs: 0, itemsScanned: 0, itemsActioned: 0, itemsSkipped: 0 }));
        executorRegistry._reset(false);
        executorRegistry.register('heartbeat', async () => ({ jobName: 'heartbeat', jobRunId: 'h', success: true, startedAt: '', completedAt: '', durationMs: 0, itemsScanned: 0, itemsActioned: 0, itemsSkipped: 0 }));
        executorRegistry.register('fact-layer-dispatch', spy);
        try {
            const due = await scheduler.tick(new Date('2026-11-18T10:04:00Z'));
            expect(due.jobsExecuted).toBe(2); // the heartbeat (every two minutes) and the dispatcher
            expect(due.jobsSucceeded).toBe(2);
            const odd = await scheduler.tick(new Date('2026-11-18T10:07:00Z'));
            expect(odd.jobsExecuted).toBe(1); // the dispatcher alone
            expect(spy).toHaveBeenCalledTimes(2);
        } finally {
            executorRegistry._reset();
        }
    });
});

describe('job ids and trace carrier', () => {
    it('accepts BullMQ-valid custom ids only', () => {
        expect(isValidBullMqJobId('heartbeat-123')).toBe(true);
        expect(isValidBullMqJobId('a:b:c')).toBe(true);
        expect(isValidBullMqJobId('a:b')).toBe(false);
        expect(isValidBullMqJobId('a:b:c:d')).toBe(false);
    });

    it('the carrier is read and stripped before an executor sees the payload', () => {
        const data = { workspaceId: 'w1', [OTEL_CARRIER_KEY]: { traceparent: '00-abc' } };
        expect(readTraceCarrier(data)).toEqual({ traceparent: '00-abc' });
        expect(stripTraceCarrier(data)).toEqual({ workspaceId: 'w1' });
    });
});

describe('heartbeat', () => {
    it('writes the key with the TTL, and swallows a failed write', async () => {
        const set = jest.fn().mockResolvedValue('OK');
        await beat({ set } as never, () => 42);
        expect(set).toHaveBeenCalledWith(WORKER_HEARTBEAT_KEY, '42', 'EX', WORKER_HEARTBEAT_TTL_SECONDS);
        await expect(beat({ set: jest.fn().mockRejectedValue(new Error('down')) } as never)).resolves.toBeUndefined();
    });

    it('healthy means the key exists', async () => {
        expect(await isWorkerHealthy({ exists: async () => 1 } as never)).toBe(true);
        expect(await isWorkerHealthy({ exists: async () => 0 } as never)).toBe(false);
        expect(await isWorkerHealthy({ exists: async () => { throw new Error('x'); } } as never)).toBe(false);
    });
});
