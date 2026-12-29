/**
 * The storage the two edge tiers (auth, read) count in: Upstash when it is
 * configured, an in-process fixed window when it is not.
 *
 * ── WHEN UPSTASH IS USED ─────────────────────────────────────────────
 *
 * Exactly when BOTH `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`
 * are set and `RATE_LIMIT_MODE` is not `memory`. inflect-compliance
 * defaulted the mode to `upstash` and then fell back to memory when the
 * client could not be built; here the fall-back is the rule, decided from
 * the configuration in one predicate (`usesUpstash`), so a development
 * machine with no Upstash account gets working limits with no setting.
 * The memory store gives each process its own budget: with N instances the
 * effective ceiling is N times the preset, which is why production should
 * configure Upstash.
 *
 * ── NO TIMER ─────────────────────────────────────────────────────────
 *
 * Expired windows are swept on a caller's turn, at most once per
 * `SWEEP_INTERVAL_MS`, never by a module-scope `setInterval`: an interval
 * nothing clears keeps its module graph alive for the life of the process,
 * which under Jest's in-band runner is every test file that imported it
 * (inflect-compliance #4613). `tests/guards/no-module-scope-timers.test.ts`
 * holds the rule for all of `src/`.
 *
 * Both stores are fail-open by the callers' contract: a backend that throws
 * lets the request through and logs, because an Upstash outage must not take
 * sign-in down with it.
 */
import { Ratelimit } from '@upstash/ratelimit';
// The fetch-only entry. The package root resolves to its Node entry, which
// reads `process.version` for telemetry: a Node-only API in the proxy's graph,
// and the build's Edge Runtime warning (issue #8). This one uses `fetch` alone.
import { Redis } from '@upstash/redis/cloudflare';
import { env } from '@/env';
import { capabilities } from '@/lib/edition';
import { clientRateLimitKeyFrom } from '@/lib/http/client-ip';

export interface WindowCheck {
    ok: boolean;
    limit: number;
    remaining: number;
    /** Unix-ms timestamp at which the window resets. */
    reset: number;
    /** Whole seconds until the window resets; 0 when allowed, 1+ when blocked. */
    retryAfter: number;
}

export interface WindowPolicy {
    limit: number;
    windowMs: number;
}

/** True when this process counts in Upstash rather than in memory: never where the counts are one process's own (the local edition). */
export function usesUpstash(): boolean {
    return capabilities().sharedStore === 'SHARED' && env.RATE_LIMIT_MODE !== 'memory' && !!env.UPSTASH_REDIS_REST_URL && !!env.UPSTASH_REDIS_REST_TOKEN;
}

// ─── Memory ──────────────────────────────────────────────────────────

const SWEEP_INTERVAL_MS = 60 * 1000;

/**
 * The most windows one store holds (audit A-78). A new key past it gives up the window made longest ago (the map's
 * first: a window made again moves to the end), in constant time, so no stream of new keys can grow the process's
 * heap without bound. Real callers are far fewer: a key is a (client address, user, admitted workspace) once the
 * proxy keys the read tier only on a claimed slug.
 */
export const MEMORY_WINDOW_MAX_KEYS = 50_000;

export class MemoryWindowStore {
    private readonly windows = new Map<string, { count: number; resetAt: number }>();
    private lastSweepAt = 0;

    constructor(
        private readonly now: () => number = Date.now,
        private readonly maxKeys: number = MEMORY_WINDOW_MAX_KEYS,
    ) {}

    check(key: string, policy: WindowPolicy): WindowCheck {
        const now = this.now();
        this.sweep(now);
        let record = this.windows.get(key);
        if (!record || now >= record.resetAt) {
            if (record) this.windows.delete(key);
            else if (this.windows.size >= this.maxKeys) this.dropOldest();
            record = { count: 0, resetAt: now + policy.windowMs };
            this.windows.set(key, record);
        }
        record.count++;
        const ok = record.count <= policy.limit;
        return {
            ok,
            limit: policy.limit,
            remaining: Math.max(0, policy.limit - record.count),
            reset: record.resetAt,
            retryAfter: ok ? 0 : Math.max(1, Math.ceil((record.resetAt - now) / 1000)),
        };
    }

    /** Keys currently held; a test reads it to see the sweep. */
    get size(): number {
        return this.windows.size;
    }

    clear(): void {
        this.windows.clear();
        this.lastSweepAt = 0;
    }

    private sweep(now: number): void {
        if (now - this.lastSweepAt < SWEEP_INTERVAL_MS) return;
        this.lastSweepAt = now;
        for (const [key, record] of this.windows) {
            if (now >= record.resetAt) this.windows.delete(key);
        }
    }

    /** At the bound: the window made longest ago goes. */
    private dropOldest(): void {
        const oldest = this.windows.keys().next();
        if (!oldest.done) this.windows.delete(oldest.value);
    }
}

// ─── Upstash ─────────────────────────────────────────────────────────

let redis: Redis | null = null;
const limiters = new Map<string, Ratelimit>();

/** The process's Upstash client (only when `usesUpstash()`); the sign-in lockout counts in it too. */
export function upstashRedis(): Redis {
    redis ??= new Redis({ url: env.UPSTASH_REDIS_REST_URL!, token: env.UPSTASH_REDIS_REST_TOKEN! });
    return redis;
}

/** A sliding-window Upstash limiter for one policy, built on first use. */
function upstashLimiter(prefix: string, policy: WindowPolicy): Ratelimit {
    const id = `${prefix}:${policy.limit}:${policy.windowMs}`;
    let limiter = limiters.get(id);
    if (!limiter) {
        limiter = new Ratelimit({
            redis: upstashRedis(),
            limiter: Ratelimit.slidingWindow(policy.limit, `${policy.windowMs} ms`),
            prefix,
        });
        limiters.set(id, limiter);
    }
    return limiter;
}

/** Count one request against `key`, in whichever backend is configured. */
export async function checkWindow(
    store: MemoryWindowStore,
    prefix: string,
    key: string,
    policy: WindowPolicy,
): Promise<WindowCheck> {
    if (!usesUpstash()) return store.check(`${prefix}:${key}`, policy);
    const r = await upstashLimiter(prefix, policy).limit(key);
    return {
        ok: r.success,
        limit: r.limit,
        remaining: r.remaining,
        reset: r.reset,
        retryAfter: r.success ? 0 : Math.max(1, Math.ceil((r.reset - Date.now()) / 1000)),
    };
}

/**
 * The client key an edge request is charged to: the X-Forwarded-For entry
 * `TRUSTED_PROXY_HOPS` from the right, never the client-supplied leftmost one,
 * canonicalised, an IPv6 address masked to its /64
 * (src/lib/http/client-ip.ts, the one place the rule lives).
 */
export function edgeClientIp(headers: Headers): string {
    return clientRateLimitKeyFrom(headers);
}

/** True when the edge tiers are switched off for this process. */
export function edgeRateLimitBypassed(): boolean {
    if (env.RATE_LIMIT_ENABLED === '0') return true;
    return env.NODE_ENV === 'test' && env.RATE_LIMIT_ENABLED !== '1';
}
