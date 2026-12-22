/**
 * The red-team switch's lock (the 2026-12-17 review): two changes never run at once; a change waits for the other
 * and then runs; past the wait it is SwitchBusyError; a store that fails is SwitchLockUnavailableError and the work
 * never runs; the lock is released when the work throws; a holder whose lock expired never releases its successor's.
 */
import {
    MemorySwitchLockStore,
    SWITCH_LOCK_KEY,
    SWITCH_LOCK_TTL_MS,
    SwitchBusyError,
    SwitchLockUnavailableError,
    withSwitchLock,
    type SwitchLockStore,
} from '@/lib/operations/switch-lock';
import { createGithubOperations, GITHUB_TIMEOUT_MS } from '@/lib/operations/github-variables';
import { WORKSPACE_TX_OPTIONS } from '@/lib/db/rls-middleware';

// The audit transaction's bounds are read from the real module; its client is never used here.
jest.mock('@/lib/db', () => ({ prisma: {} }));

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
}

it('two changes never overlap: the second waits for the first and then runs', async () => {
    const store = new MemorySwitchLockStore();
    const order: string[] = [];
    const firstMayEnd = deferred();
    const first = withSwitchLock(
        async () => {
            order.push('first:start');
            await firstMayEnd.promise;
            order.push('first:end');
            return 'first';
        },
        { store, sleep: tick },
    );
    await tick();
    const second = withSwitchLock(
        async () => {
            order.push('second:start');
            return 'second';
        },
        { store, sleep: tick },
    );
    for (let i = 0; i < 5; i += 1) await tick();
    expect(order).toEqual(['first:start']);
    firstMayEnd.resolve();
    await expect(Promise.all([first, second])).resolves.toEqual(['first', 'second']);
    expect(order).toEqual(['first:start', 'first:end', 'second:start']);
});

it('a change that cannot take the lock within the wait is SwitchBusyError, and its work never runs', async () => {
    const store = new MemorySwitchLockStore();
    expect(await store.acquire(SWITCH_LOCK_KEY, 'someone-else', SWITCH_LOCK_TTL_MS)).toBe(true);
    let clock = 0;
    const sleeps: number[] = [];
    const work = jest.fn(async () => 'ran');
    await expect(
        withSwitchLock(work, {
            store,
            waitMs: 1_000,
            pollMs: 250,
            now: () => clock,
            sleep: async (ms) => {
                sleeps.push(ms);
                clock += ms;
            },
        }),
    ).rejects.toBeInstanceOf(SwitchBusyError);
    expect(work).not.toHaveBeenCalled();
    expect(sleeps).toEqual([250, 250, 250, 250]);
});

it('a store that fails is SwitchLockUnavailableError, with no cause, and the work never runs', async () => {
    const store: SwitchLockStore = {
        kind: 'redis',
        acquire: async () => {
            throw new Error('ECONNREFUSED redis://:secret@redis:6379');
        },
        release: async () => undefined,
    };
    const work = jest.fn(async () => 'ran');
    const err = await withSwitchLock(work, { store }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SwitchLockUnavailableError);
    expect((err as Error).cause).toBeUndefined();
    expect(String((err as Error).message)).not.toContain('secret');
    expect(work).not.toHaveBeenCalled();
});

it('the lock is released when the work throws, and a failing release never hides the work\'s outcome', async () => {
    const store = new MemorySwitchLockStore();
    await expect(withSwitchLock(async () => Promise.reject(new Error('work failed')), { store })).rejects.toThrow('work failed');
    await expect(withSwitchLock(async () => 'next', { store })).resolves.toBe('next');

    const failingRelease: SwitchLockStore = { kind: 'redis', acquire: async () => true, release: async () => Promise.reject(new Error('gone')) };
    await expect(withSwitchLock(async () => 'kept', { store: failingRelease })).resolves.toBe('kept');
});

it('an expired lock may be taken, and its old holder never releases the new one', async () => {
    let clock = 0;
    const store = new MemorySwitchLockStore(() => clock);
    expect(await store.acquire(SWITCH_LOCK_KEY, 'old', 1_000)).toBe(true);
    expect(await store.acquire(SWITCH_LOCK_KEY, 'new', 1_000)).toBe(false);
    clock = 1_001;
    expect(await store.acquire(SWITCH_LOCK_KEY, 'new', 1_000)).toBe(true);
    await store.release(SWITCH_LOCK_KEY, 'old');
    expect(await store.acquire(SWITCH_LOCK_KEY, 'third', 1_000)).toBe(false);
    await store.release(SWITCH_LOCK_KEY, 'new');
    expect(await store.acquire(SWITCH_LOCK_KEY, 'third', 1_000)).toBe(true);
});

it('the lock outlasts the longest change it guards: every GitHub call at its deadline, and the audit row\'s transaction', async () => {
    // The worst change, counted through the real seam: a read that answers 404 and its probe of the repository's
    // variables, a POST that loses a race (409) and its PATCH, a re-read that answers 404 and its probe. Six
    // requests, each up to its deadline; between the write and the re-read, the audit row's transaction (a wait for
    // a connection, then its own timeout). The integration suite counts the same change through the usecase.
    const answers = [404, 200, 409, 204, 404, 200];
    let sent = 0;
    const github = createGithubOperations('test-token', async () => {
        const status = answers[sent];
        sent += 1;
        if (status === undefined) throw new Error('unexpected call');
        return new Response(null, { status });
    });
    const current = await github.readVariable();
    expect(current).toEqual({ enabled: false, exists: false });
    await github.writeVariable(true, current.exists);
    await expect(github.readVariable()).resolves.toEqual({ enabled: false, exists: false });
    expect(sent).toBe(answers.length);
    expect(SWITCH_LOCK_TTL_MS).toBeGreaterThan(sent * GITHUB_TIMEOUT_MS + WORKSPACE_TX_OPTIONS.maxWait + WORKSPACE_TX_OPTIONS.timeout);
});
