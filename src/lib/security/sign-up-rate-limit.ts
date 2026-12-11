/**
 * SIGN-UP THROTTLING (Phase 7.H-a, roadmap 7.H item 4 "Abuse"). Sign-in is social only (D44), so a new account costs a
 * Google, Microsoft or Apple identity, which is cheap to make in bulk; every new account is a new workspace with its own
 * data key and a Free plan's $2 of model calls a month (D43). This bounds how many NEW accounts one client address may
 * make: `SIGN_UP_LIMIT`, five an hour. An account that already exists is never charged — a returning person, a second
 * provider linked to a known address, and an account from before claimed by its first vouched sign-in are all resolved
 * before the reservation (`resolveByProvedEmail` in `src/app-layer/usecases/sign-up.ts` reserves only on the path that
 * PROVISIONS).
 *
 * THE KEY is the client address every rate-limit tier keys on (`clientRateLimitKeyFrom`, src/lib/http/client-ip.ts:
 * the X-Forwarded-For entry `TRUSTED_PROXY_HOPS` from the right, an IPv6 client masked to its /64, `unknown` when it
 * cannot be trusted — then every request shares one budget, the safe direction). Never a value the client chooses.
 * next-auth's `signIn` callback is handed no request, so the address is read from the request's own headers
 * (`next/headers`), as the session record reads it.
 *
 * RESERVED BEFORE THE WORK, IN ONE ATOMIC STEP, in a store every process shares: the prose checks' store and Lua
 * script (`prose-check-rate-limit.ts`, under its own key prefix): Upstash when configured, otherwise Redis in production,
 * otherwise this process's memory. A store that fails DEGRADES to this process's memory (logged, names only), so a
 * Redis outage neither stops sign-up nor switches the bound off. A reservation is spent even if provisioning then fails:
 * the attempt is what is bounded.
 *
 * A REFUSAL writes no audit row (there is no account or workspace yet for it to belong to) and logs no address: a
 * counter (`auth.sign_ups.throttled`) and one log line naming the code and the store. The sign-in page words it from
 * `?error=SignUpThrottled` (`src/components/auth/sign-in-errors.ts`). Off where the other tiers are off
 * (`isRateLimitBypassed`: tests, `RATE_LIMIT_ENABLED=0`).
 */
import type Redis from 'ioredis';
import { metrics, type Counter } from '@opentelemetry/api';
import { UNKNOWN_CLIENT, clientRateLimitKeyFrom } from '@/lib/http/client-ip';
import { RateLimitedError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { closeRedisClient, createRedisClientWithBoundedCommands } from '@/lib/redis';
import { upstashRedis } from '@/lib/rate-limit/window-store';
import { MemoryRunStore, RedisRunStore, UpstashRunStore, sharedWindowStoreKind, type RunReservation, type RunWindowStore, type UpstashEvalLike } from './prose-check-rate-limit';
import type { RateLimitConfig } from './rate-limit';
import { isRateLimitBypassed } from './rate-limit-middleware';

/** New accounts one client address may make an hour (owner's default, 7.H-a): a household or a classroom, not a farm. */
export const SIGN_UP_LIMIT: RateLimitConfig = { maxAttempts: 5, windowMs: 60 * 60_000 };

/** The sign-in page's `?error=` code for a refused sign-up. */
export const SIGN_UP_THROTTLED_SIGN_IN_ERROR = 'SignUpThrottled';

/** The key prefix in the shared store (beside the prose checks' `inkq:prose-runs:`). */
const KEY_PREFIX = 'inkq:sign-ups:';

/** A new account was refused: this address has made `SIGN_UP_LIMIT` already this hour. 429, nothing written. */
export class SignUpThrottledError extends RateLimitedError {
    constructor(readonly retryAfterMs: number) {
        super('Too many new accounts from this network; try again later.', { reason: 'SIGN_UP_THROTTLED', retryAfterMs });
        this.name = 'SignUpThrottledError';
    }
}

let throttled: Counter | null = null;

function countThrottled(): void {
    throttled ??= metrics.getMeter('inkquisitor').createCounter('auth.sign_ups.throttled', { description: 'New accounts refused by the sign-up throttle (7.H item 4)', unit: '1' });
    throttled.add(1);
}

/** One client address's hour over a store, degrading to this process's memory when the store fails. */
export class SignUpBudget {
    private readonly fallback = new MemoryRunStore();

    constructor(
        private readonly store: RunWindowStore,
        private readonly config: RateLimitConfig = SIGN_UP_LIMIT,
        private readonly now: () => number = () => Date.now(),
    ) {}

    get storeKind(): RunWindowStore['kind'] {
        return this.store.kind;
    }

    /** Reserve one new account for the client key. */
    async reserve(clientKey: string): Promise<RunReservation> {
        const key = `ip:${clientKey}`;
        const at = this.now();
        if (this.store.kind === 'memory') return this.store.reserve(key, at, this.config);
        try {
            return await this.store.reserve(key, at, this.config);
        } catch (err) {
            logger.warn('auth.sign_up_budget_store_unavailable', { component: 'auth', store: this.store.kind, errorName: err instanceof Error ? err.name : 'unknown' });
            return this.fallback.reserve(key, at, this.config);
        }
    }
}

let budget: SignUpBudget | null = null;
let budgetRedis: Redis | null = null;

function processBudget(): SignUpBudget {
    if (budget) return budget;
    const kind = sharedWindowStoreKind();
    if (kind === 'upstash') budget = new SignUpBudget(new UpstashRunStore(upstashRedis() as unknown as UpstashEvalLike, KEY_PREFIX));
    else if (kind === 'redis') {
        budgetRedis ??= createRedisClientWithBoundedCommands('inkquisitor-sign-up-budget');
        budget = new SignUpBudget(new RedisRunStore(budgetRedis, KEY_PREFIX));
    } else budget = new SignUpBudget(new MemoryRunStore());
    return budget;
}

/**
 * The client key of the request being handled (the address the rate-limit tiers charge), or `UNKNOWN_CLIENT` outside a
 * request (a script, a test): read from the request's own headers, never a value the client chose.
 */
export async function requestClientKey(): Promise<string> {
    try {
        const mod = await import('next/headers');
        return clientRateLimitKeyFrom((await mod.headers()) as unknown as Headers);
    } catch {
        // Once a process: a sign-up outside a request scope shares one bucket with every other such sign-up.
        if (!warnedNoRequestScope) {
            warnedNoRequestScope = true;
            logger.warn('auth.sign_up_no_request_scope', { component: 'auth', reason: 'NO_REQUEST_HEADERS', sharedBucket: true });
        }
        return UNKNOWN_CLIENT;
    }
}

let warnedNoRequestScope = false;

/**
 * Charge one NEW ACCOUNT to the client's hour, or throw `SignUpThrottledError` before anything is provisioned. Called
 * only on the path that provisions; an existing account is never charged.
 */
export async function reserveSignUp(clientKey: string, opts: { budget?: SignUpBudget; bypass?: () => boolean } = {}): Promise<void> {
    if ((opts.bypass ?? isRateLimitBypassed)()) return;
    const b = opts.budget ?? processBudget();
    const r = await b.reserve(clientKey);
    if (r.allowed) return;
    countThrottled();
    // `sharedBucket`: the refused key is the one every unidentified client shares (never the address itself).
    logger.info('auth.sign_up_throttled', { component: 'auth', reason: 'SIGN_UP_THROTTLED', store: b.storeKind, sharedBucket: clientKey === UNKNOWN_CLIENT });
    throw new SignUpThrottledError(r.retryAfterMs);
}

/** Tests and shutdown: forget this process's budget and close its connection. */
export async function closeSignUpBudget(): Promise<void> {
    budget = null;
    const client = budgetRedis;
    budgetRedis = null;
    if (client) await closeRedisClient(client);
}
