/**
 * ONE CHANGE OF THE RED-TEAM SWITCH AT A TIME (the 2026-12-17 review).
 *
 * A change is read → write if changed → audit → re-read: one to six HTTP calls to GitHub (a read that answers 404
 * is followed by a probe of the repository's variables, and a POST that loses a race by its PATCH).
 * Two OWNERs choosing On and Off at once must not interleave those calls (each could read the other's old value and
 * both audit a change that only one of them made), so the whole sequence runs under one lock on one fixed key.
 *
 * WHY NOT A DATABASE LOCK. The codebase's locks are `pg_advisory_xact_lock` inside a transaction; holding one here
 * would hold a transaction (and a pooled connection) open across up to a minute of HTTP, and a short
 * check-and-record transaction cannot keep a second change from starting its HTTP calls meanwhile. A SESSION
 * advisory lock (`pg_advisory_lock`) is not safe either: `DATABASE_URL` is PgBouncer in transaction mode, so the lock
 * and its unlock may run on different server connections, and a lock taken on one is never released by the other.
 * (No generic lock helper exists in the codebase to reuse; this follows the shared-store shape the presence store and
 * the rate windows use.)
 *
 * SO REDIS, as the presence store and the shared rate windows already use it: `SET key token NX PX ttl` to take the
 * lock, and a compare-and-delete script to release only one's own token, so a holder whose lock expired never
 * releases its successor's. In production the store is Redis (the process's own bounded client, closed at shutdown);
 * in development and test it is this process's memory, which is all one process needs.
 *
 * The TTL (`SWITCH_LOCK_TTL_MS`) outlasts the worst hold: six GitHub calls at their ten-second deadline (a read that
 * answers 404 and its probe, a POST that loses a race and its PATCH, a re-read that answers 404 and its probe), plus
 * the audit row's transaction (`WORKSPACE_TX_OPTIONS`: five seconds for a connection, ten to finish), 75 seconds in
 * all, with fifteen to spare for the audit's data-key read and the lock's own round trips. A new GitHub call inside
 * the lock raises the TTL with it: the unit and integration tests count the calls the worst change makes and hold
 * the TTL above them. A caller waits for the lock up to `SWITCH_LOCK_WAIT_MS`,
 * then is refused `SWITCH_BUSY`; a store that fails is `LOCK_UNAVAILABLE` (fail closed: an unserialised write is what
 * the lock exists to stop).
 */
import { randomBytes } from 'node:crypto';
import type Redis from 'ioredis';
import { env } from '@/env';
import { capabilities } from '@/lib/edition';
import { closeRedisClient, createRedisClientWithBoundedCommands } from '@/lib/redis';

export const SWITCH_LOCK_KEY = 'inkquisitor:operations:injection-redteam';
export const SWITCH_LOCK_TTL_MS = 90_000;
export const SWITCH_LOCK_WAIT_MS = 15_000;
export const SWITCH_LOCK_POLL_MS = 250;

export interface SwitchLockStore {
    readonly kind: 'redis' | 'memory';
    /** Take `key` for `token` for `ttlMs`; false while another token holds it. */
    acquire(key: string, token: string, ttlMs: number): Promise<boolean>;
    /** Release `key` only while `token` still holds it. */
    release(key: string, token: string): Promise<void>;
}

export class SwitchBusyError extends Error {
    constructor() {
        super('Another change of the switch is in progress.');
        this.name = 'SwitchBusyError';
    }
}

export class SwitchLockUnavailableError extends Error {
    constructor() {
        super('The switch lock could not be taken.');
        this.name = 'SwitchLockUnavailableError';
    }
}

export class MemorySwitchLockStore implements SwitchLockStore {
    readonly kind = 'memory' as const;
    private readonly held = new Map<string, { token: string; until: number }>();
    constructor(private readonly now: () => number = () => Date.now()) {}

    async acquire(key: string, token: string, ttlMs: number): Promise<boolean> {
        const current = this.held.get(key);
        if (current && current.until > this.now()) return false;
        this.held.set(key, { token, until: this.now() + ttlMs });
        return true;
    }

    async release(key: string, token: string): Promise<void> {
        if (this.held.get(key)?.token === token) this.held.delete(key);
    }
}

/** Delete the key only while it still holds this caller's token. */
const RELEASE_SCRIPT = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end`;

export class RedisSwitchLockStore implements SwitchLockStore {
    readonly kind = 'redis' as const;
    constructor(private readonly redis: Redis) {}

    async acquire(key: string, token: string, ttlMs: number): Promise<boolean> {
        return (await this.redis.set(key, token, 'PX', ttlMs, 'NX')) === 'OK';
    }

    async release(key: string, token: string): Promise<void> {
        await this.redis.eval(RELEASE_SCRIPT, 1, key, token);
    }
}

let store: SwitchLockStore | null = null;
let storeRedis: Redis | null = null;

/** Where the lock lives: Redis where several processes serve one deployment, else this process's memory. */
export function switchLockStoreKind(): SwitchLockStore['kind'] {
    return env.NODE_ENV === 'production' && capabilities().sharedStore === 'SHARED' ? 'redis' : 'memory';
}

function processStore(): SwitchLockStore {
    if (store) return store;
    if (switchLockStoreKind() === 'redis') {
        storeRedis ??= createRedisClientWithBoundedCommands('inkquisitor-operations-lock');
        store = new RedisSwitchLockStore(storeRedis);
    } else store = new MemorySwitchLockStore();
    return store;
}

/** The shutdown and the tests: forget the store and close its connection. */
export async function closeSwitchLockStore(): Promise<void> {
    store = null;
    const client = storeRedis;
    storeRedis = null;
    if (client) await closeRedisClient(client);
}

export interface SwitchLockOptions {
    store?: SwitchLockStore;
    waitMs?: number;
    pollMs?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
}

/** Run `work` holding the switch's lock; `SwitchBusyError` past the wait, `SwitchLockUnavailableError` when the store fails. */
export async function withSwitchLock<T>(work: () => Promise<T>, opts: SwitchLockOptions = {}): Promise<T> {
    const s = opts.store ?? processStore();
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const now = opts.now ?? (() => Date.now());
    const waitMs = opts.waitMs ?? SWITCH_LOCK_WAIT_MS;
    const pollMs = opts.pollMs ?? SWITCH_LOCK_POLL_MS;
    const token = randomBytes(16).toString('hex');
    const deadline = now() + waitMs;
    for (;;) {
        let taken: boolean;
        try {
            taken = await s.acquire(SWITCH_LOCK_KEY, token, SWITCH_LOCK_TTL_MS);
        } catch {
            throw new SwitchLockUnavailableError();
        }
        if (taken) break;
        if (now() >= deadline) throw new SwitchBusyError();
        await sleep(pollMs);
    }
    try {
        return await work();
    } finally {
        // A failed release leaves the key to expire with its TTL; the work's own outcome stands.
        await s.release(SWITCH_LOCK_KEY, token).catch(() => undefined);
    }
}
