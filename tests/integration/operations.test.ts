/**
 * The operator's switch for the nightly injection red-team (owner decisions, 2026-12-17), against a real PostgreSQL:
 * the usecase's gate and its audit row. GitHub is a fake seam (`deps.github`); no test reaches GitHub.
 *
 *   - only a full OWNER of `OPERATOR_WORKSPACE_ID` reads or sets it; an OWNER of any other workspace, or of every
 *     workspace while the variable is unset, is answered 404 (never a 403 that says the feature exists);
 *   - an EDITOR, a READER and every collaborator kind of the operator's workspace are refused 403 with AUTHZ_DENIED;
 *   - a change writes the variable, then one OPERATIONS_INJECTION_REDTEAM_SET row naming `{ enabled }` and nothing
 *     else; an unchanged value writes nothing and audits nothing; a GitHub failure is a 503 naming its code, with
 *     no row;
 *   - the answer is the variable READ AGAIN after the change, never the value asked for (and the written value when
 *     that re-read fails); a runs failure is `runsFailure` in the answer, never a 503 for a change that was made; nor
 *     is an audit row that cannot be written after GitHub accepted the change (logged by code and ids, counted);
 *   - a token that cannot reach the repository (GitHub answers it 404) is GITHUB_FORBIDDEN, never "absent, off";
 *   - two changes at once are serialised by the switch's lock: the second reads what the first wrote (both audited,
 *     the final state the second's); a change waiting past the lock is 409 SWITCH_BUSY and a failing lock store 503
 *     LOCK_UNAVAILABLE, neither writing anything; the Redis store takes and releases only its own token.
 */
import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runWithoutRls, WORKSPACE_TX_OPTIONS } from '@/lib/db/rls-middleware';
import Redis from 'ioredis';
import { closeRedisClient } from '@/lib/redis';
import { ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError } from '@/lib/errors/types';
import { COLLABORATOR_KINDS, COLLABORATOR_ROLE } from '@/lib/collaboration/vocabulary';
import { memberContext } from '@/app-layer/member-context';
import { getInjectionRedteam, isOperatorContext, OPERATIONS_AUDIT_FAILED, operationsFailureOf, setInjectionRedteam } from '@/app-layer/usecases/operations';
import * as auditWriter from '@/lib/audit/audit-writer';
import { logger } from '@/lib/observability/logger';
import { createGithubOperations, GITHUB_TIMEOUT_MS, GithubOperationsError, type GithubOperations, type VariableState } from '@/lib/operations/github-variables';
import { MemorySwitchLockStore, RedisSwitchLockStore, SWITCH_LOCK_KEY, SWITCH_LOCK_TTL_MS, type SwitchLockStore } from '@/lib/operations/switch-lock';
import type { WorkflowRunView } from '@/lib/operations/view';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';
import { testRedisUrl } from '../helpers/test-redis';

afterAll(() => prisma.$disconnect());

const RUN: WorkflowRunView = { event: 'schedule', status: 'completed', conclusion: 'success', createdAt: '2026-12-16T01:23:05.000Z', htmlUrl: 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/1' };

interface FakeOptions {
    fail?: GithubOperationsError | null;
    runsFail?: GithubOperationsError | null;
    /** Awaited inside every write, before it lands: a test holds a write open with it. */
    duringWrite?: () => Promise<void>;
    /** Answers to the reads after the first, in order (then the state): a re-read that sees another hand. */
    laterReads?: Array<VariableState | GithubOperationsError>;
}

function fakeGithub(initial: VariableState, options: GithubOperationsError | null | FakeOptions = null) {
    const opts: FakeOptions = options instanceof GithubOperationsError || options === null ? { fail: options } : options;
    let reads = 0;
    const fake = {
        state: { ...initial },
        writes: [] as Array<[boolean, boolean]>,
        log: [] as string[],
        async readVariable(): Promise<VariableState> {
            if (opts.fail) throw opts.fail;
            reads += 1;
            fake.log.push(`read:${fake.state.enabled}`);
            if (reads > 1 && opts.laterReads?.length) {
                const next = opts.laterReads.shift()!;
                if (next instanceof GithubOperationsError) throw next;
                return { ...next };
            }
            return { ...fake.state };
        },
        async writeVariable(enabled: boolean, exists: boolean) {
            fake.log.push(`write:${enabled}:start`);
            if (opts.duringWrite) await opts.duringWrite();
            fake.writes.push([enabled, exists]);
            fake.state = { enabled, exists: true };
            fake.log.push(`write:${enabled}:end`);
        },
        async listRuns() {
            if (opts.runsFail) throw opts.runsFail;
            return [RUN];
        },
    } satisfies GithubOperations & Record<string, unknown>;
    return fake;
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
/** A lock of the test's own (never the process's), polling on the next tick. */
const lockOf = (store: SwitchLockStore = new MemorySwitchLockStore()) => ({ store, sleep: tick });

const previous = process.env.OPERATOR_WORKSPACE_ID;
afterEach(() => {
    if (previous === undefined) delete process.env.OPERATOR_WORKSPACE_ID;
    else process.env.OPERATOR_WORKSPACE_ID = previous;
});

async function rows(workspaceId: string, action: string) {
    return runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findMany({ where: { workspaceId, action }, select: { detailsJson: true, actorUserId: true }, take: 10 }));
}

describe('the operator gate', () => {
    it('the operator workspace\'s OWNER reads the switch and its runs', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const ctx = workspaceCtx(account);
        expect(isOperatorContext(ctx)).toBe(true);
        await expect(getInjectionRedteam(ctx, { github: fakeGithub({ enabled: true, exists: true }) })).resolves.toEqual({ enabled: true, runs: [RUN], runsFailure: null });
    });

    it('an OWNER of another workspace is answered 404, and so is every OWNER while no workspace is named', async () => {
        const operator = await createAccount();
        const other = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = operator.workspaceId;
        const github = fakeGithub({ enabled: false, exists: false });
        await expect(getInjectionRedteam(workspaceCtx(other), { github })).rejects.toBeInstanceOf(NotFoundError);
        await expect(setInjectionRedteam(workspaceCtx(other), { enabled: true }, { github })).rejects.toBeInstanceOf(NotFoundError);
        expect(isOperatorContext(workspaceCtx(other))).toBe(false);

        delete process.env.OPERATOR_WORKSPACE_ID;
        await expect(getInjectionRedteam(workspaceCtx(operator), { github })).rejects.toBeInstanceOf(NotFoundError);
        expect(isOperatorContext(workspaceCtx(operator))).toBe(false);
        expect(github.writes).toEqual([]);
    });

    it('an EDITOR, a READER and every collaborator of the operator workspace are refused 403 with AUTHZ_DENIED', async () => {
        const operator = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = operator.workspaceId;
        const github = fakeGithub({ enabled: false, exists: false });
        const people: Array<ReturnType<typeof workspaceCtx>> = [];
        for (const role of ['EDITOR', 'READER'] as const) {
            const user = await createBareUser();
            await addMember(operator.workspaceId, user.id, role);
            people.push(workspaceCtx({ userId: user.id, workspaceId: operator.workspaceId, workspaceSlug: operator.workspaceSlug }, role));
        }
        for (const kind of COLLABORATOR_KINDS) {
            const user = await createBareUser();
            await prisma.workspaceMembership.create({ data: { workspaceId: operator.workspaceId, userId: user.id, role: COLLABORATOR_ROLE[kind], collaboratorKind: kind } });
            people.push(
                memberContext(
                    { requestId: `test-${randomBytes(4).toString('hex')}`, userId: user.id, workspaceId: operator.workspaceId, workspaceSlug: operator.workspaceSlug },
                    { role: COLLABORATOR_ROLE[kind], collaboratorKind: kind, bookGrants: [] },
                ),
            );
        }
        for (const ctx of people) {
            expect(isOperatorContext(ctx)).toBe(false);
            const before = (await rows(operator.workspaceId, 'AUTHZ_DENIED')).filter((r) => r.actorUserId === ctx.userId).length;
            await expect(setInjectionRedteam(ctx, { enabled: true }, { github })).rejects.toBeInstanceOf(ForbiddenError);
            expect((await rows(operator.workspaceId, 'AUTHZ_DENIED')).filter((r) => r.actorUserId === ctx.userId).length).toBe(before + 1);
        }
        expect(github.writes).toEqual([]);
    });
});

describe('setting the switch', () => {
    it('a change writes the variable, then audits { enabled } alone; unchanged writes and audits nothing', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const ctx = workspaceCtx(account);
        const github = fakeGithub({ enabled: false, exists: false });

        // Off and absent, asked off: nothing.
        await expect(setInjectionRedteam(ctx, { enabled: false }, { github })).resolves.toEqual({ enabled: false, runs: [RUN], runsFailure: null });
        expect(github.writes).toEqual([]);
        expect(await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).toEqual([]);

        // On: POSTed (absent), one row.
        await expect(setInjectionRedteam(ctx, { enabled: true }, { github })).resolves.toEqual({ enabled: true, runs: [RUN], runsFailure: null });
        expect(github.writes).toEqual([[true, false]]);
        expect((await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson)).toEqual([{ enabled: true }]);

        // On again: nothing more.
        await setInjectionRedteam(ctx, { enabled: true }, { github });
        expect(github.writes).toEqual([[true, false]]);

        // Off: PATCHed (exists), a second row.
        await setInjectionRedteam(ctx, { enabled: false }, { github });
        expect(github.writes).toEqual([[true, false], [false, true]]);
        const audited = (await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson);
        expect(audited).toHaveLength(2);
        expect(audited).toEqual(expect.arrayContaining([{ enabled: true }, { enabled: false }]));
    });

    it('refuses a body that is not exactly { enabled: boolean }', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const github = fakeGithub({ enabled: false, exists: false });
        for (const body of [{}, { enabled: 'true' }, { enabled: true, extra: 1 }, null]) {
            await expect(setInjectionRedteam(workspaceCtx(account), body, { github })).rejects.toThrow();
        }
        expect(github.writes).toEqual([]);
    });

    it('a GitHub failure is a 503 naming its code, and nothing is audited', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        for (const code of ['TOKEN_NOT_CONFIGURED', 'GITHUB_UNAUTHORIZED', 'GITHUB_FORBIDDEN', 'GITHUB_UNAVAILABLE'] as const) {
            const github = fakeGithub({ enabled: false, exists: false }, new GithubOperationsError(code));
            const err = await setInjectionRedteam(workspaceCtx(account), { enabled: true }, { github }).catch((e: unknown) => e);
            expect(err).toBeInstanceOf(ServiceUnavailableError);
            expect(operationsFailureOf(err)).toBe(code);
            expect(github.writes).toEqual([]);
        }
        expect(await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).toEqual([]);
    });

    it('a switch-off through the real seam, whose token cannot reach the repository (every call 404), is GITHUB_FORBIDDEN, never a quiet Off', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const sent: string[] = [];
        const github = createGithubOperations('github_pat_TESTONLY0000000000000000000000', async (url, init) => {
            sent.push(`${String(init.method)} ${url}`);
            return new Response(null, { status: 404 });
        });
        for (const run of [() => getInjectionRedteam(workspaceCtx(account), { github }), () => setInjectionRedteam(workspaceCtx(account), { enabled: false }, { github, lock: lockOf() })]) {
            const err = await run().catch((e: unknown) => e);
            expect(err).toBeInstanceOf(ServiceUnavailableError);
            expect(operationsFailureOf(err)).toBe('GITHUB_FORBIDDEN');
        }
        // Read, probe, (the GET's runs); nothing was written.
        expect(sent.filter((s) => !s.startsWith('GET '))).toEqual([]);
        expect(sent).toContain('GET https://api.github.com/repos/RodnaPamet/Inkquisitor/actions/variables?per_page=1');
        expect(await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).toEqual([]);
    });

    it('with no token configured, the real seam sends nothing and answers TOKEN_NOT_CONFIGURED', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const token = process.env.GITHUB_OPERATIONS_TOKEN;
        delete process.env.GITHUB_OPERATIONS_TOKEN;
        const fetchSpy = jest.spyOn(globalThis, 'fetch');
        try {
            const err = await getInjectionRedteam(workspaceCtx(account)).catch((e: unknown) => e);
            expect(operationsFailureOf(err)).toBe('TOKEN_NOT_CONFIGURED');
            expect(fetchSpy).not.toHaveBeenCalled();
        } finally {
            fetchSpy.mockRestore();
            if (token !== undefined) process.env.GITHUB_OPERATIONS_TOKEN = token;
        }
    });
});

describe('the answer after a change', () => {
    it('is the variable read again, not the value asked for', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        // Another hand put it back between this write and the re-read: the answer says Off.
        const github = fakeGithub({ enabled: false, exists: true }, { laterReads: [{ enabled: false, exists: true }] });
        await expect(setInjectionRedteam(workspaceCtx(account), { enabled: true }, { github, lock: lockOf() })).resolves.toEqual({ enabled: false, runs: [RUN], runsFailure: null });
        expect(github.writes).toEqual([[true, true]]);
        expect((await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson)).toEqual([{ enabled: true }]);
    });

    it('is the written value when the re-read fails after a write GitHub accepted, never a 503', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const github = fakeGithub({ enabled: false, exists: true }, { laterReads: [new GithubOperationsError('GITHUB_UNAVAILABLE')] });
        await expect(setInjectionRedteam(workspaceCtx(account), { enabled: true }, { github, lock: lockOf() })).resolves.toEqual({ enabled: true, runs: [RUN], runsFailure: null });
        expect((await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson)).toEqual([{ enabled: true }]);
    });

    it('is the re-read value when the audit row cannot be written after GitHub accepted the change: logged by code and ids, never "could not be changed"', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const ctx = workspaceCtx(account);
        const github = fakeGithub({ enabled: false, exists: true });
        // The writer as it was before the spy replaces it on the module (`requireActual` is that same, spied object).
        const original = auditWriter.appendAuditEntry;
        const append = jest.spyOn(auditWriter, 'appendAuditEntry');
        append.mockImplementation(async (input) => {
            if (input.action === 'OPERATIONS_INJECTION_REDTEAM_SET') throw new Error(`injected audit failure ${account.workspaceId} github_pat_TESTONLY`);
            return original(input);
        });
        const errorLog = jest.spyOn(logger, 'error');
        try {
            await expect(setInjectionRedteam(ctx, { enabled: true }, { github, lock: lockOf() })).resolves.toEqual({ enabled: true, runs: [RUN], runsFailure: null });
        } finally {
            append.mockRestore();
        }
        try {
            // The change was made, and the variable was read again after it.
            expect(github.writes).toEqual([[true, true]]);
            expect(github.log).toEqual(['read:false', 'write:true:start', 'write:true:end', 'read:true']);
            expect(await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).toEqual([]);
            const lines = errorLog.mock.calls.filter(([msg]) => msg === 'operations.injection_redteam_audit_failed');
            expect(lines).toHaveLength(1);
            expect(lines[0][1]).toEqual({ component: 'operations', code: OPERATIONS_AUDIT_FAILED, workspaceId: account.workspaceId, userId: ctx.userId, enabled: true, errorName: 'Error' });
            // A code and ids: never the failure's message (or anything it carried).
            expect(JSON.stringify(lines[0][1])).not.toMatch(/injected|github_pat/);
        } finally {
            errorLog.mockRestore();
        }
    });

    it('a runs failure after a successful write is runsFailure in the answer, not a 503; the GET answers the same way', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const github = fakeGithub({ enabled: false, exists: false }, { runsFail: new GithubOperationsError('GITHUB_FORBIDDEN', 404) });
        await expect(setInjectionRedteam(workspaceCtx(account), { enabled: true }, { github, lock: lockOf() })).resolves.toEqual({ enabled: true, runs: [], runsFailure: 'GITHUB_FORBIDDEN' });
        expect(github.writes).toEqual([[true, false]]);
        expect((await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson)).toEqual([{ enabled: true }]);
        await expect(getInjectionRedteam(workspaceCtx(account), { github })).resolves.toEqual({ enabled: true, runs: [], runsFailure: 'GITHUB_FORBIDDEN' });
    });
});

describe('two changes at once', () => {
    it('are serialised: the second reads what the first wrote, both are audited, and the final state is the second\'s', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        let releaseFirstWrite!: () => void;
        const firstWriteHeld = new Promise<void>((resolve) => (releaseFirstWrite = resolve));
        let writesSeen = 0;
        const github = fakeGithub(
            { enabled: false, exists: true },
            {
                duringWrite: async () => {
                    writesSeen += 1;
                    if (writesSeen === 1) await firstWriteHeld;
                },
            },
        );
        const lock = lockOf();
        const ctx = workspaceCtx(account);
        const on = setInjectionRedteam(ctx, { enabled: true }, { github, lock });
        // Let the first change take the lock and reach its (held) write.
        for (let i = 0; i < 50 && github.log.length < 2; i += 1) await tick();
        const off = setInjectionRedteam(ctx, { enabled: false }, { github, lock });
        for (let i = 0; i < 20; i += 1) await tick();
        // The second has not read while the first holds the lock.
        expect(github.log).toEqual(['read:false', 'write:true:start']);
        releaseFirstWrite();
        const [first, second] = await Promise.all([on, off]);
        expect(github.log).toEqual(['read:false', 'write:true:start', 'write:true:end', 'read:true', 'read:true', 'write:false:start', 'write:false:end', 'read:false']);
        expect(first.enabled).toBe(true);
        expect(second.enabled).toBe(false);
        expect(github.state.enabled).toBe(false);
        const audited = (await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson);
        expect(audited).toHaveLength(2);
        expect(audited).toEqual(expect.arrayContaining([{ enabled: true }, { enabled: false }]));
    });

    it('the worst change holds the lock for no more than its TTL: six GitHub calls under it through the real seam, and the audit row', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        // Absent, created meanwhile by another hand (the POST loses, 409, and PATCHes), then deleted again before the
        // re-read: every read answers 404 and is followed by its probe.
        let held = false;
        const inner = new MemorySwitchLockStore();
        const store: SwitchLockStore = {
            kind: 'memory',
            acquire: async (key, token, ttl) => (held = await inner.acquire(key, token, ttl)),
            release: async (key, token) => {
                held = false;
                await inner.release(key, token);
            },
        };
        const underLock: string[] = [];
        const github = createGithubOperations('github_pat_TESTONLY0000000000000000000000', async (url, init) => {
            const method = String(init.method);
            if (held) underLock.push(`${method} ${url.replace('https://api.github.com/repos/RodnaPamet/Inkquisitor/actions/', '')}`);
            if (url.includes('/runs?')) return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
            if (url.endsWith('/variables?per_page=1')) return new Response(JSON.stringify({ total_count: 0, variables: [] }), { status: 200 });
            if (method === 'POST') return new Response(null, { status: 409 });
            if (method === 'PATCH') return new Response(null, { status: 204 });
            return new Response(null, { status: 404 });
        });
        await expect(setInjectionRedteam(workspaceCtx(account), { enabled: true }, { github, lock: lockOf(store) })).resolves.toEqual({ enabled: false, runs: [], runsFailure: null });
        expect(underLock).toEqual([
            'GET variables/INJECTION_REDTEAM_ENABLED',
            'GET variables?per_page=1',
            'POST variables',
            'PATCH variables/INJECTION_REDTEAM_ENABLED',
            'GET variables/INJECTION_REDTEAM_ENABLED',
            'GET variables?per_page=1',
        ]);
        // The audit row was written under the lock too: its transaction's wait and timeout are part of the hold.
        expect((await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson)).toEqual([{ enabled: true }]);
        expect(SWITCH_LOCK_TTL_MS).toBeGreaterThan(underLock.length * GITHUB_TIMEOUT_MS + WORKSPACE_TX_OPTIONS.maxWait + WORKSPACE_TX_OPTIONS.timeout);
    });

    it('a change waiting past the lock is 409 SWITCH_BUSY; a failing lock store is 503 LOCK_UNAVAILABLE; neither writes', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const github = fakeGithub({ enabled: false, exists: true });

        const held = new MemorySwitchLockStore();
        expect(await held.acquire(SWITCH_LOCK_KEY, 'another-change', SWITCH_LOCK_TTL_MS)).toBe(true);
        let clock = 0;
        const busy = await setInjectionRedteam(workspaceCtx(account), { enabled: true }, {
            github,
            lock: { store: held, waitMs: 1_000, pollMs: 250, now: () => clock, sleep: async (ms) => void (clock += ms) },
        }).catch((e: unknown) => e);
        expect(busy).toBeInstanceOf(ConflictError);
        expect((busy as ConflictError).details).toEqual({ reason: 'SWITCH_BUSY' });

        const broken: SwitchLockStore = { kind: 'redis', acquire: async () => Promise.reject(new Error('ECONNREFUSED')), release: async () => undefined };
        const down = await setInjectionRedteam(workspaceCtx(account), { enabled: true }, { github, lock: { store: broken } }).catch((e: unknown) => e);
        expect(down).toBeInstanceOf(ServiceUnavailableError);
        expect(operationsFailureOf(down)).toBe('LOCK_UNAVAILABLE');

        expect(github.log).toEqual([]);
        expect(github.writes).toEqual([]);
        expect(await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).toEqual([]);
    });

    it('the Redis store takes the key once, and releases only its own token', async () => {
        const redis = new Redis(testRedisUrl(), { lazyConnect: true, maxRetriesPerRequest: 1 });
        const key = `test:operations-lock:${randomBytes(6).toString('hex')}`;
        try {
            await redis.connect();
            const store = new RedisSwitchLockStore(redis);
            expect(await store.acquire(key, 'a', 10_000)).toBe(true);
            expect(await store.acquire(key, 'b', 10_000)).toBe(false);
            await store.release(key, 'b');
            expect(await redis.get(key)).toBe('a');
            const ttl = await redis.pttl(key);
            expect(ttl).toBeGreaterThan(0);
            expect(ttl).toBeLessThanOrEqual(10_000);
            await store.release(key, 'a');
            expect(await redis.get(key)).toBeNull();
            expect(await store.acquire(key, 'b', 10_000)).toBe(true);
        } finally {
            await redis.del(key).catch(() => undefined);
            await closeRedisClient(redis);
        }
    });
});
