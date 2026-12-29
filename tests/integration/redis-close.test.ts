/**
 * `closeRedisClient` leaves nothing behind that keeps the process alive
 * (issue #9).
 *
 * The defect: ioredis answers `disconnect()` by arming a 2-second timer that
 * waits for its socket's `close` event. A socket that was REFUSED closed
 * before that and never closes again, so the timer always ran out, and the
 * integration run ended with "Jest did not exit one second after the test run
 * has completed". The readiness probe's client and the queue's producer both
 * meet a refused Redis in their suites. Measured here as the timers THE CLIENT
 * started that still hold the event loop (`timersLeftBy`: those made in the
 * async context its whole life runs in), never as the process's count of
 * `Timeout` resources: Jest starts and ends timers of its own beside a running
 * test (its reporter's 100 ms debounce, among others), so that count moves
 * while a test does nothing.
 *
 * Port 1 on loopback is closed, so the connection is refused locally and
 * nothing leaves the machine.
 */
import { AsyncLocalStorage, createHook } from 'node:async_hooks';
import Redis from 'ioredis';
import { closeRedisClient } from '@/lib/redis';
import { testRedisUrl } from '../helpers/test-redis';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The timers `life` started, and everything it started in turn, that still hold the event loop once it has settled. */
async function timersLeftBy(life: () => Promise<void>): Promise<number> {
    const mine = new AsyncLocalStorage<true>();
    const live = new Map<number, { hasRef(): boolean }>();
    const hook = createHook({
        init(id, type, _trigger, resource) {
            if (type === 'Timeout' && mine.getStore()) live.set(id, resource as { hasRef(): boolean });
        },
        destroy(id) {
            live.delete(id);
        },
    }).enable();
    try {
        await mine.run(true, life);
        // Node reports a cleared timer as gone a turn after it was cleared.
        for (let i = 0; i < 3; i++) await tick();
        return [...live.values()].filter((t) => t.hasRef()).length;
    } finally {
        hook.disable();
    }
}

function until(predicate: () => boolean, ms = 3_000): Promise<void> {
    const deadline = Date.now() + ms;
    return new Promise((resolve, reject) => {
        const poll = () => {
            if (predicate()) return resolve();
            if (Date.now() > deadline) return reject(new Error('condition not reached'));
            setImmediate(poll);
        };
        poll();
    });
}

/** A client sitting in `reconnecting` with its refused socket (a long back-off): the state that leaked. */
async function refusedClient(): Promise<Redis> {
    const client = new Redis('redis://127.0.0.1:1', { maxRetriesPerRequest: 1, retryStrategy: () => 60_000 });
    client.on('error', () => undefined);
    await until(() => client.status === 'reconnecting');
    return client;
}

it('a client whose connection was refused closes with no timer left running', async () => {
    // ioredis has nothing left to run for it: no reconnect, no socket timer.
    expect(await timersLeftBy(async () => closeRedisClient(await refusedClient()))).toBe(0);
});

it('the defect it is for is seen: a bare disconnect() of that client leaves its socket timer', async () => {
    let client: Redis | undefined;
    const left = await timersLeftBy(async () => {
        client = await refusedClient();
        client.disconnect();
    });
    // What closeRedisClient does for it, so this test leaves nothing itself.
    (client as unknown as { stream: { emit(event: 'close', hadError: boolean): boolean } }).stream.emit('close', false);
    expect(left).toBe(1);
});

it('a connected client is QUIT and leaves nothing either', async () => {
    const left = await timersLeftBy(async () => {
        const client = new Redis(testRedisUrl(), { maxRetriesPerRequest: 1 });
        expect(await client.ping()).toBe('PONG');
        await closeRedisClient(client);
        await until(() => client.status === 'end');
    });
    expect(left).toBe(0);
});

it('closing a client twice is harmless', async () => {
    const client = new Redis(testRedisUrl(), { lazyConnect: true });
    await closeRedisClient(client);
    await closeRedisClient(client);
    expect(client.status).toBe('end');
});
