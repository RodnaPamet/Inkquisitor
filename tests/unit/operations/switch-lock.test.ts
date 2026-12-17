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
import { GITHUB_TIMEOUT_MS } from '@/lib/operations/github-variables';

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

it('the lock outlasts the longest change it guards: every GitHub call at its deadline', () => {
    // Read, write (a POST that loses a race is a POST and a PATCH), re-read: four requests at most.
    expect(SWITCH_LOCK_TTL_MS).toBeGreaterThan(4 * GITHUB_TIMEOUT_MS);
});
