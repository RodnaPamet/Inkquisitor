/**
 * The sign-up throttle (Phase 7.H-a, roadmap 7.H item 4): `SIGN_UP_LIMIT` new accounts an hour per client address,
 * reserved before the account is made, degrading to this process's memory when the shared store fails, and off where
 * the rate tiers are off. The integration suite (`tests/integration/sign-up.test.ts`) drives it through the real
 * provisioning path and the real Redis script.
 */
import { MemoryRunStore, type RunWindowStore } from '@/lib/security/prose-check-rate-limit';
import { SIGN_UP_LIMIT, SignUpBudget, SignUpThrottledError, reserveSignUp } from '@/lib/security/sign-up-rate-limit';

describe('the sign-up throttle', () => {
    it('is five new accounts an hour, a named constant', () => {
        expect(SIGN_UP_LIMIT).toEqual({ maxAttempts: 5, windowMs: 3_600_000 });
    });

    it('refuses the sixth new account from one address within the hour, and lets one through once the oldest leaves', async () => {
        let now = 1_000_000;
        const budget = new SignUpBudget(new MemoryRunStore(), SIGN_UP_LIMIT, () => now);
        for (let i = 0; i < 5; i++) await expect(reserveSignUp('203.0.113.1', { budget, bypass: () => false })).resolves.toBeUndefined();
        const err = await reserveSignUp('203.0.113.1', { budget, bypass: () => false }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(SignUpThrottledError);
        expect((err as SignUpThrottledError).retryAfterMs).toBe(3_600_000);
        // Another address is its own bucket.
        await expect(reserveSignUp('198.51.100.1', { budget, bypass: () => false })).resolves.toBeUndefined();
        now += 3_600_001;
        await expect(reserveSignUp('203.0.113.1', { budget, bypass: () => false })).resolves.toBeUndefined();
    });

    it('charges nothing where the rate tiers are off', async () => {
        const budget = new SignUpBudget(new MemoryRunStore(), { maxAttempts: 1, windowMs: 60_000 });
        for (let i = 0; i < 5; i++) await expect(reserveSignUp('203.0.113.2', { budget, bypass: () => true })).resolves.toBeUndefined();
    });

    it('a shared store that fails degrades to this process’s memory: still bounded, never switched off', async () => {
        const broken: RunWindowStore = { kind: 'redis', reserve: async () => Promise.reject(new Error('connection refused')) };
        const budget = new SignUpBudget(broken, { maxAttempts: 2, windowMs: 60_000 });
        await reserveSignUp('203.0.113.3', { budget, bypass: () => false });
        await reserveSignUp('203.0.113.3', { budget, bypass: () => false });
        await expect(reserveSignUp('203.0.113.3', { budget, bypass: () => false })).rejects.toBeInstanceOf(SignUpThrottledError);
    });
});
