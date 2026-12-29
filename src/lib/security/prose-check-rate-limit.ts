/**
 * THE PROSE CHECKS' WORK BOUND PER WORKSPACE (Phase 5.2, D34 item 1; a SHARED store since 5.H-b, issue #73 item 7).
 * The checks are deterministic code, so the cap is work, not money: each check is bounded in text
 * (`PROSE_CHECK_TEXT_MAX_CHARS`), repeated saves of a scene coalesce in the queue (`prose-check-schedule.ts`), and a
 * workspace runs at most `PROSE_CHECK_RUNS_LIMIT` checks a minute — a check past it is put back on the queue for when
 * the minute frees, never dropped and never run.
 *
 * Charged by the WORKER, once a check is about to run (a save that only reschedules a waiting check charges nothing).
 * Until 5.H-b the minute was counted in each worker's memory, so N workers gave a workspace N minutes. It is now
 * counted in a store every worker shares, chosen as the sign-in lockout's was (removed with password sign-in, Phase 7.2):
 *
 *   Upstash configured (both UPSTASH_REDIS_REST_* set)  → Upstash (REST)
 *   otherwise, a production process                     → Redis (REDIS_URL, which production requires)
 *   otherwise (development, test)                       → this process's memory
 *
 * THE CHECK IS RESERVED BEFORE IT RUNS, IN ONE ATOMIC STEP: a Lua script on Redis and Upstash (`RESERVE_RUN_SCRIPT`),
 * a body with no await in memory. It drops the window's expired runs, refuses when the workspace has run its limit
 * (answering how long until the oldest leaves the window), and otherwise records this run — so two workers can never
 * both read 59 and both run. A store that fails DEGRADES to this process's memory (logged, names only):
 * a Redis outage must not stop every check, nor switch the bound off. Off where the other tiers are off
 * (`isRateLimitBypassed`: tests, `RATE_LIMIT_ENABLED=0`).
 */
import type Redis from 'ioredis';
import { env } from '@/env';
import { capabilities } from '@/lib/edition';
import { logger } from '@/lib/observability/logger';
import { closeRedisClient, createRedisClientWithBoundedCommands } from '@/lib/redis';
import { upstashRedis, usesUpstash } from '@/lib/rate-limit/window-store';
import type { RateLimitConfig } from './rate-limit';
import { isRateLimitBypassed } from './rate-limit-middleware';

/** Checks a workspace runs a minute: a busy author's pauses and a chapter re-run, with room to spare. */
export const PROSE_CHECK_RUNS_LIMIT: RateLimitConfig = { maxAttempts: 60, windowMs: 60_000 };

/** A refused check waits at least this long (the queue's own delay granularity). */
const MIN_WAIT_MS = 1_000;
const KEY_PREFIX = 'inkq:prose-runs:';

/** One reservation: whether this run may go, how many the window holds with it, and how long until a refused one may. */
export interface RunReservation {
    allowed: boolean;
    count: number;
    retryAfterMs: number;
}

/** Where a workspace's runs are counted. `reserve` is ONE atomic step (the header). */
export interface RunWindowStore {
    readonly kind: 'memory' | 'redis' | 'upstash';
    reserve(key: string, now: number, config: RateLimitConfig): Promise<RunReservation>;
}

/** Swept on a caller's turn, never on a timer (tests/guards/no-module-scope-timers.test.ts). */
const SWEEP_INTERVAL_MS = 5 * 60_000;

export class MemoryRunStore implements RunWindowStore {
    readonly kind = 'memory' as const;
    private readonly runs = new Map<string, { at: number[]; windowMs: number }>();
    private lastSweepAt = 0;

    /** Atomic because nothing in it awaits: the read and the write happen in one turn. */
    async reserve(key: string, now: number, config: RateLimitConfig): Promise<RunReservation> {
        this.sweep(now);
        const at = (this.runs.get(key)?.at ?? []).filter((t) => t > now - config.windowMs);
        if (at.length >= config.maxAttempts) {
            this.runs.set(key, { at, windowMs: config.windowMs });
            return { allowed: false, count: at.length, retryAfterMs: Math.max(0, at[0] + config.windowMs - now) };
        }
        at.push(now);
        this.runs.set(key, { at, windowMs: config.windowMs });
        return { allowed: true, count: at.length, retryAfterMs: 0 };
    }

    /** Keys held; a test reads it to see the sweep. */
    get size(): number {
        return this.runs.size;
    }

    private sweep(now: number): void {
        if (now - this.lastSweepAt < SWEEP_INTERVAL_MS) return;
        this.lastSweepAt = now;
        for (const [key, entry] of this.runs) if (!entry.at.some((t) => t > now - entry.windowMs)) this.runs.delete(key);
    }
}

/**
 * The reservation as one Redis script: a sorted set per workspace (score = the run's time, member = time plus a
 * nonce). Redis runs a script with no other command interleaved, which is the atomicity the count needs.
 *
 *   KEYS[1] the key; ARGV: now, window cutoff, limit, window ms, member. Returns { allowed (1/0), count, retryAfterMs }.
 */
export const RESERVE_RUN_SCRIPT = `
local k = KEYS[1]
local now = tonumber(ARGV[1])
local limit = tonumber(ARGV[3])
local window = tonumber(ARGV[4])
redis.call('ZREMRANGEBYSCORE', k, '-inf', ARGV[2])
local count = redis.call('ZCARD', k)
if count >= limit then
  local oldest = tonumber(redis.call('ZRANGE', k, 0, 0, 'WITHSCORES')[2])
  local wait = oldest + window - now
  if wait < 0 then wait = 0 end
  return {0, count, wait}
end
redis.call('ZADD', k, now, ARGV[5])
redis.call('PEXPIRE', k, window)
return {1, count + 1, 0}
`;

function reserveArgs(now: number, config: RateLimitConfig): string[] {
    return [String(now), String(now - config.windowMs), String(config.maxAttempts), String(config.windowMs), `${now}:${Math.random().toString(36).slice(2, 10)}`];
}

function reservationOf(reply: unknown): RunReservation {
    if (!Array.isArray(reply) || reply.length !== 3) throw new Error('prose-run script: unexpected reply');
    const [allowed, count, wait] = reply.map(Number);
    if (![allowed, count, wait].every(Number.isFinite)) throw new Error('prose-run script: unexpected reply');
    return { allowed: allowed === 1, count, retryAfterMs: wait };
}

export class RedisRunStore implements RunWindowStore {
    readonly kind = 'redis' as const;
    /** `prefix` namespaces the keys: the prose checks' by default; the sign-up throttle (7.H-a) passes its own. */
    constructor(
        private readonly redis: Redis,
        private readonly prefix: string = KEY_PREFIX,
    ) {}

    async reserve(key: string, now: number, config: RateLimitConfig): Promise<RunReservation> {
        return reservationOf(await this.redis.eval(RESERVE_RUN_SCRIPT, 1, this.prefix + key, ...reserveArgs(now, config)));
    }
}

/** The subset of the Upstash client this store uses: the same script, over REST. */
export interface UpstashEvalLike {
    eval(script: string, keys: string[], args: string[]): Promise<unknown>;
}

export class UpstashRunStore implements RunWindowStore {
    readonly kind = 'upstash' as const;
    constructor(
        private readonly redis: UpstashEvalLike,
        private readonly prefix: string = KEY_PREFIX,
    ) {}

    async reserve(key: string, now: number, config: RateLimitConfig): Promise<RunReservation> {
        return reservationOf(await this.redis.eval(RESERVE_RUN_SCRIPT, [this.prefix + key], reserveArgs(now, config)));
    }
}

/** A workspace's minute over a store, degrading to this process's memory when the store fails. */
export class ProseCheckBudget {
    private readonly fallback = new MemoryRunStore();

    constructor(
        private readonly store: RunWindowStore,
        private readonly config: RateLimitConfig = PROSE_CHECK_RUNS_LIMIT,
        private readonly now: () => number = () => Date.now(),
    ) {}

    get storeKind(): RunWindowStore['kind'] {
        return this.store.kind;
    }

    /** Reserve one check for the workspace: 0 when it may run now, else the milliseconds until it may. */
    async charge(workspaceId: string): Promise<number> {
        const key = `ws:${workspaceId}`;
        const at = this.now();
        let r: RunReservation;
        if (this.store.kind === 'memory') {
            r = await this.store.reserve(key, at, this.config);
        } else {
            try {
                r = await this.store.reserve(key, at, this.config);
            } catch (err) {
                logger.warn('prose-checks.budget_store_unavailable', { component: 'prose-checks', store: this.store.kind, errorName: err instanceof Error ? err.name : 'unknown' });
                r = await this.fallback.reserve(key, at, this.config);
            }
        }
        return r.allowed ? 0 : Math.max(MIN_WAIT_MS, r.retryAfterMs);
    }
}

/**
 * Which shared store this process's configuration selects (the header): the prose checks' minute and the sign-up
 * throttle (Phase 7.H-a, `sign-up-rate-limit.ts`) count in the same kind of store, by the same rule.
 */
export function sharedWindowStoreKind(): RunWindowStore['kind'] {
    if (usesUpstash()) return 'upstash';
    if (env.NODE_ENV === 'production' && capabilities().sharedStore === 'SHARED') return 'redis';
    return 'memory';
}

/** Which store the prose checks' minute counts in (the header). */
export function proseBudgetStoreKind(): RunWindowStore['kind'] {
    return sharedWindowStoreKind();
}

let budget: ProseCheckBudget | null = null;
let budgetRedis: Redis | null = null;

function processBudget(): ProseCheckBudget {
    if (budget) return budget;
    const kind = proseBudgetStoreKind();
    if (kind === 'upstash') budget = new ProseCheckBudget(new UpstashRunStore(upstashRedis() as unknown as UpstashEvalLike));
    else if (kind === 'redis') {
        budgetRedis ??= createRedisClientWithBoundedCommands('inkquisitor-prose-budget');
        budget = new ProseCheckBudget(new RedisRunStore(budgetRedis));
    } else budget = new ProseCheckBudget(new MemoryRunStore());
    return budget;
}

/** Charge one check to the workspace's minute: 0 when it may run now, else the milliseconds until it may. */
export async function chargeProseCheckRun(workspaceId: string, opts: { budget?: ProseCheckBudget; bypass?: () => boolean } = {}): Promise<number> {
    if ((opts.bypass ?? isRateLimitBypassed)()) return 0;
    return (opts.budget ?? processBudget()).charge(workspaceId);
}

/** The worker's shutdown (and tests): forget this process's budget and close its connection. */
export async function closeProseCheckBudget(): Promise<void> {
    budget = null;
    const client = budgetRedis;
    budgetRedis = null;
    if (client) await closeRedisClient(client);
}
