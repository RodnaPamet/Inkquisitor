/**
 * PRESENCE (Phase 7.3, decision D46): who else has an element, a scene or a map open. No realtime co-editing, no
 * websocket: an open page says so every `PRESENCE_HEARTBEAT_MS` (`POST …/presence`) and is "here" until
 * `PRESENCE_TTL_MS` after its last word. The version locks are unchanged: presence only tells two people they are both
 * there before one of them meets a 409.
 *
 * WHAT IS STORED: ids only — a key of workspace, book and subject ids, and the viewers' user ids with the time each
 * stops counting. No name, no text; the page reads names from the workspace's members under row-level security.
 *
 * WHERE: Redis in production (a sorted set per subject, score = expiry, one MULTI per heartbeat: drop the expired,
 * add this viewer, keep the key alive, read who is left), this process's memory in development and test (every
 * process of a production deployment must see the same viewers, so memory is not offered there). A store that fails
 * answers "nobody else" (logged, names only): presence is a courtesy, never a gate. The memory store sweeps on a
 * caller's turn and keeps at most `MEMORY_KEYS_MAX` subjects (no module-scope timer).
 */
import type Redis from 'ioredis';
import { env } from '@/env';
import { capabilities } from '@/lib/edition';
import { closeRedisClient, createRedisClientWithBoundedCommands } from '@/lib/redis';
import { logger } from '@/lib/observability/logger';
import { PRESENCE_TTL_MS, PRESENCE_VIEWERS_MAX } from './vocabulary';

export interface PresenceStore {
    readonly kind: 'memory' | 'redis';
    /** Record `userId` on `key` until `now + ttl`, and answer who is there now (at most `max + 1`, this viewer included). */
    beat(key: string, userId: string, now: number, ttlMs: number, max: number): Promise<string[]>;
}

const MEMORY_KEYS_MAX = 10_000;

export class MemoryPresenceStore implements PresenceStore {
    readonly kind = 'memory' as const;
    private readonly keys = new Map<string, Map<string, number>>();

    async beat(key: string, userId: string, now: number, ttlMs: number, max: number): Promise<string[]> {
        let viewers = this.keys.get(key);
        if (!viewers) {
            this.sweep(now);
            viewers = new Map();
            this.keys.set(key, viewers);
        }
        for (const [id, until] of viewers) if (until <= now) viewers.delete(id);
        viewers.set(userId, now + ttlMs);
        return [...viewers.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, max + 1)
            .map(([id]) => id);
    }

    private sweep(now: number): void {
        for (const [key, viewers] of this.keys) {
            for (const [id, until] of viewers) if (until <= now) viewers.delete(id);
            if (viewers.size === 0) this.keys.delete(key);
        }
        // Bounded: the oldest subjects go first when the map is still past its bound.
        while (this.keys.size >= MEMORY_KEYS_MAX) {
            const first = this.keys.keys().next().value;
            if (first === undefined) break;
            this.keys.delete(first);
        }
    }
}

const KEY_PREFIX = 'inkquisitor:presence:';

export class RedisPresenceStore implements PresenceStore {
    readonly kind = 'redis' as const;
    constructor(private readonly redis: Redis) {}

    async beat(key: string, userId: string, now: number, ttlMs: number, max: number): Promise<string[]> {
        const k = KEY_PREFIX + key;
        const res = await this.redis
            .multi()
            .zremrangebyscore(k, '-inf', String(now))
            .zadd(k, String(now + ttlMs), userId)
            .pexpire(k, ttlMs)
            .zrevrangebyscore(k, '+inf', String(now), 'LIMIT', 0, max + 1)
            .exec();
        const last = res?.[res.length - 1];
        return Array.isArray(last?.[1]) ? (last[1] as string[]) : [];
    }
}

let store: PresenceStore | null = null;
let storeRedis: Redis | null = null;

/** Where this process keeps presence: Redis where several processes serve one deployment, else its own memory. */
export function presenceStoreKind(): PresenceStore['kind'] {
    return env.NODE_ENV === 'production' && capabilities().sharedStore === 'SHARED' ? 'redis' : 'memory';
}

function processStore(): PresenceStore {
    if (store) return store;
    if (presenceStoreKind() === 'redis') {
        storeRedis ??= createRedisClientWithBoundedCommands('inkquisitor-presence');
        store = new RedisPresenceStore(storeRedis);
    } else store = new MemoryPresenceStore();
    return store;
}

/** A subject's presence key: ids only. */
export function presenceKey(workspaceId: string, bookId: string, subject: string): string {
    return `${workspaceId}:${bookId}:${subject}`;
}

/** Record this viewer and answer the OTHER viewers' user ids (at most `PRESENCE_VIEWERS_MAX`, and whether more). */
export async function heartbeat(key: string, userId: string, opts: { store?: PresenceStore; now?: number } = {}): Promise<{ others: string[]; more: boolean }> {
    const s = opts.store ?? processStore();
    try {
        const ids = await s.beat(key, userId, opts.now ?? Date.now(), PRESENCE_TTL_MS, PRESENCE_VIEWERS_MAX + 1);
        const others = ids.filter((id) => id !== userId);
        return { others: others.slice(0, PRESENCE_VIEWERS_MAX), more: others.length > PRESENCE_VIEWERS_MAX };
    } catch (err) {
        logger.warn('presence.store_unavailable', { component: 'presence', store: s.kind, errorName: err instanceof Error ? err.name : 'unknown' });
        return { others: [], more: false };
    }
}

/** Tests and the shutdown: forget the store and close its connection. */
export async function closePresenceStore(): Promise<void> {
    store = null;
    const client = storeRedis;
    storeRedis = null;
    if (client) await closeRedisClient(client);
}
