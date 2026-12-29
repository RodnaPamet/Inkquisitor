/**
 * What the product does in each edition, asked where it is done (10.3, D70). THE FOUR TRAPS first: the stubbed model,
 * the test sign-in, structural pack records and the start-up checks beside them used to open on any loopback address,
 * which is every desktop application's. They are asked here through the records the product builds by hand
 * (`authEnv`, `deploymentPackRecordMode`, the embedding factory) as well as directly: a record that left the edition's
 * variables out would read as online and open all of them again.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn(async () => null) }));
// The one way a store reaches Redis: it answers no client, so a store that asks for one is seen asking.
const mockDial = jest.fn((name: string): never => {
    throw new Error(`asked Redis for ${name}`);
});
jest.mock('@/lib/redis', () => ({ ...jest.requireActual<typeof import('@/lib/redis')>('@/lib/redis'), createRedisClientWithBoundedCommands: (name: string) => mockDial(name) }));

import nodemailer from 'nodemailer';
import { NextRequest } from 'next/server';
import { authEnv, signInOptions } from '@/auth';
import { deploymentPackRecordMode } from '@/app-layer/usecases/interview-packs';
import { modelUnavailableReason } from '@/app-layer/usecases/model-calls';
import { emailsOn } from '@/app-layer/usecases/account-email';
import { aiConfigProblems, aiUnavailableReason, stubModelActive, type AiEnvRecord } from '@/lib/ai/config';
import { resolveEmbeddingConfig } from '@/lib/ai/embeddings/config';
import { getEmbeddingProvider } from '@/lib/ai/embeddings/select';
import { loopbackStubMode, stubModelProblems } from '@/lib/ai/model-stub';
import { socialProviderConfigProblems, testSignInEnabled } from '@/lib/auth/social-providers';
import { closePresenceStore, heartbeat, presenceStoreKind } from '@/lib/collaboration/presence-store';
import type { EditionVariables } from '@/lib/edition';
import { gameSwitchOn } from '@/lib/game/switch';
import { packRecordModeOf } from '@/lib/interview/pack-records-config';
import { _resetMailerForTesting, initMailerFromEnv, sendEmail } from '@/lib/mailer';
import { closeSwitchLockStore, switchLockStoreKind, withSwitchLock } from '@/lib/operations/switch-lock';
import { usesUpstash } from '@/lib/rate-limit/window-store';
import { resolveRedisUrl } from '@/lib/redis';
import { applySecurityHeaders, buildCspHeader } from '@/lib/security/csp';
import { chargeProseCheckRun, closeProseCheckBudget, proseBudgetStoreKind, sharedWindowStoreKind } from '@/lib/security/prose-check-rate-limit';
import { closeSignUpBudget, reserveSignUp } from '@/lib/security/sign-up-rate-limit';
import { proxy } from '@/proxy';
import { LOCAL, LOCAL_LANE, ONLINE } from '../../helpers/edition';

const LOOPBACK = { APP_URL: 'http://localhost:4100', NEXTAUTH_URL: 'http://localhost:4100' };
const PRODUCTION_LOOPBACK = { NODE_ENV: 'production', ...LOOPBACK, AI_MODEL_STUB: '1', AUTH_TEST_SIGN_IN: '1' };

/** Run `work` with the process's environment holding exactly `over` of these variables. */
const TOUCHED = ['NODE_ENV', 'INKQUISITOR_EDITION', 'INKQUISITOR_LOCAL_TEST_LANE', 'INKQUISITOR_PACKAGED', 'APP_URL', 'NEXTAUTH_URL', 'AI_MODEL_STUB', 'AUTH_TEST_SIGN_IN', 'ANTHROPIC_API_KEY', 'AI_RETENTION_MODE', 'REDIS_URL', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'EMAILS', 'SMTP_HOST', 'EMBEDDING_PROVIDER', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'RATE_LIMIT_MODE'];
const processEnv = process.env as Record<string, string | undefined>;
const saved = Object.fromEntries(TOUCHED.map((n) => [n, processEnv[n]]));
function setEnv(over: Record<string, string | undefined>): void {
    for (const n of TOUCHED) {
        const v = over[n];
        if (v === undefined) delete processEnv[n];
        else processEnv[n] = v;
    }
}
afterEach(() => {
    setEnv(saved);
});

describe('the four traps, a production build with both addresses loopback', () => {
    const at = (edition: EditionVariables) => ({ ...edition, ...PRODUCTION_LOOPBACK });

    it.each([
        ['online: the end-to-end suite’s server', ONLINE, true],
        ['local: a desktop application', LOCAL, false],
        ['local, in its test lane', LOCAL_LANE, true],
        ['local, in the lane but packaged', { ...LOCAL_LANE, INKQUISITOR_PACKAGED: '1' }, false],
    ] as const)('%s', (_name, edition, open) => {
        const e = at(edition);
        // directly
        expect(loopbackStubMode(e)).toBe(open);
        expect(stubModelActive(e)).toBe(open);
        expect(stubModelProblems(e)).toHaveLength(open ? 0 : 1);
        expect(testSignInEnabled(e)).toBe(open);
        expect(packRecordModeOf(e)).toBe(open ? 'structural' : 'model');
        expect(gameSwitchOn(undefined, e, false)).toBe(open);
        // and through the records the product builds from its own environment
        setEnv(e);
        expect(testSignInEnabled(authEnv())).toBe(open);
        expect(signInOptions().testSignIn).toBe(open);
        expect(deploymentPackRecordMode()).toBe(open ? 'structural' : 'model');
        expect(modelUnavailableReason()).toBe(open ? null : 'CREDENTIAL_NOT_CONFIGURED');
    });

    it('local with NODE_ENV=development is no test server either', () => {
        const e = { ...at(LOCAL), NODE_ENV: 'development' };
        expect(packRecordModeOf(e)).toBe('model');
        expect(packRecordModeOf({ ...LOCAL, NODE_ENV: 'test' })).toBe('model');
        expect(packRecordModeOf({ ...ONLINE, NODE_ENV: 'development' })).toBe('structural');
        expect([stubModelActive(e), testSignInEnabled(e)]).toEqual([false, false]);
        expect(stubModelProblems(e)).toHaveLength(1);
        setEnv(e);
        expect([deploymentPackRecordMode(), testSignInEnabled(authEnv())]).toEqual(['model', false]);
    });

    it('authEnv carries the three variables', () => {
        setEnv({ ...LOCAL_LANE, INKQUISITOR_PACKAGED: '0' });
        expect(authEnv()).toMatchObject({ INKQUISITOR_EDITION: 'local', INKQUISITOR_LOCAL_TEST_LANE: '1', INKQUISITOR_PACKAGED: '0' });
    });
});

describe('signing in', () => {
    it('the local edition asks for no provider, and offers none though one is configured', () => {
        expect(socialProviderConfigProblems({ ...LOCAL, NODE_ENV: 'production' })).toEqual([]);
        expect(socialProviderConfigProblems({ ...ONLINE, NODE_ENV: 'production' })).toHaveLength(1);
        const google = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'x' };
        setEnv({ ...LOCAL, ...google });
        expect(signInOptions().providers).toEqual([]);
        setEnv(google);
        expect(signInOptions().providers).toEqual(['google']);
    });
});

describe('the model layer', () => {
    const production = { NODE_ENV: 'production' };

    it('starts with no key in the local edition; online it does not', () => {
        expect(aiConfigProblems({ ...LOCAL, ...production })).toEqual([]);
        expect(aiConfigProblems({ ...ONLINE, ...production })).toHaveLength(1);
    });

    it('a call still needs a key and, in production, how it is retained: nothing is sent under terms nobody declared', () => {
        const key: AiEnvRecord = { ...LOCAL, ...production, ANTHROPIC_API_KEY: 'k' };
        expect(aiConfigProblems(key)).toEqual([]);
        expect(aiUnavailableReason({ ...LOCAL, ...production })).toBe('CREDENTIAL_NOT_CONFIGURED');
        expect(aiUnavailableReason(key)).toBe('RETENTION_MODE_UNDECLARED');
        expect(aiUnavailableReason({ ...key, AI_RETENTION_MODE: 'zdr' })).toBeNull();
    });

    it('the stub embedder is a test server’s: the local edition never gets it, from the factory either', () => {
        for (const NODE_ENV of ['production', 'development', 'test']) expect(resolveEmbeddingConfig({ ...LOCAL, NODE_ENV })).toEqual({ ok: false, reason: 'EMBEDDING_NOT_CONFIGURED' });
        expect(resolveEmbeddingConfig({ ...ONLINE, NODE_ENV: 'development' })).toMatchObject({ ok: true, provider: 'stub' });
        expect(resolveEmbeddingConfig({ ...LOCAL_LANE, NODE_ENV: 'development' })).toMatchObject({ ok: true, provider: 'stub' });
        // production is strict in both editions, a test server included
        expect(resolveEmbeddingConfig({ ...LOCAL_LANE, NODE_ENV: 'production' }).ok).toBe(false);
        setEnv({ ...LOCAL, NODE_ENV: 'development' });
        expect(getEmbeddingProvider()).toMatchObject({ ok: false, reason: 'EMBEDDING_NOT_CONFIGURED' });
        setEnv({ NODE_ENV: 'development' });
        expect(getEmbeddingProvider()).toMatchObject({ ok: true });
    });
});

describe('counts and locks', () => {
    const kinds = () => ({ presence: presenceStoreKind(), signUps: sharedWindowStoreKind(), prose: proseBudgetStoreKind(), operations: switchLockStoreKind() });

    it('use this process’s memory in local production, and Redis in online production', () => {
        setEnv({ ...LOCAL, NODE_ENV: 'production' });
        expect(kinds()).toEqual({ presence: 'memory', signUps: 'memory', prose: 'memory', operations: 'memory' });
        setEnv({ NODE_ENV: 'production' });
        expect(kinds()).toEqual({ presence: 'redis', signUps: 'redis', prose: 'redis', operations: 'redis' });
        setEnv({ NODE_ENV: 'development' });
        expect(kinds()).toEqual({ presence: 'memory', signUps: 'memory', prose: 'memory', operations: 'memory' });
    });

    it('and the stores themselves are those: local production counts, locks and sees who is here with no Redis asked for', async () => {
        const bypass = () => false;
        const asks: Record<string, () => Promise<unknown>> = {
            presence: () => heartbeat('w:b:element', 'someone'),
            prose: () => chargeProseCheckRun('w', { bypass }),
            'sign-ups': () => reserveSignUp('client', { bypass }),
            operations: () => withSwitchLock(async () => 'held'),
        };
        const forget = () => Promise.all([closePresenceStore(), closeProseCheckBudget(), closeSignUpBudget(), closeSwitchLockStore()]);
        try {
            await forget();
            mockDial.mockClear();
            setEnv({ ...LOCAL, NODE_ENV: 'production', REDIS_URL: 'redis://:x@localhost:6390' });
            expect(await asks.presence()).toEqual({ others: [], more: false });
            expect(await heartbeat('w:b:element', 'another')).toEqual({ others: ['someone'], more: false });
            expect(await asks.prose()).toBe(0);
            await asks['sign-ups']();
            expect(await asks.operations()).toBe('held');
            expect(mockDial).not.toHaveBeenCalled();
            await forget();
            setEnv({ NODE_ENV: 'production', REDIS_URL: 'redis://:x@localhost:6390' });
            for (const ask of Object.values(asks)) await expect(ask()).rejects.toThrow(/asked Redis for/);
            expect(mockDial).toHaveBeenCalledTimes(4);
        } finally {
            await forget();
        }
    });

    it('never use Upstash in the local edition, though both variables are set', () => {
        const upstash = { NODE_ENV: 'production', UPSTASH_REDIS_REST_URL: 'https://x.upstash.example', UPSTASH_REDIS_REST_TOKEN: 't' };
        setEnv(upstash);
        expect([usesUpstash(), sharedWindowStoreKind()]).toEqual([true, 'upstash']);
        setEnv({ ...upstash, ...LOCAL });
        expect([usesUpstash(), sharedWindowStoreKind()]).toEqual([false, 'memory']);
    });

    it('the local edition never guesses a Redis address, development included', () => {
        setEnv({ NODE_ENV: 'development' });
        expect(resolveRedisUrl()).toBe('redis://localhost:6379');
        for (const NODE_ENV of ['development', 'production']) {
            setEnv({ ...LOCAL, NODE_ENV });
            expect(() => resolveRedisUrl()).toThrow(/REDIS_URL is required/);
            setEnv({ ...LOCAL, NODE_ENV, REDIS_URL: 'redis://localhost:6390' });
            expect(resolveRedisUrl()).toBe('redis://localhost:6390');
        }
    });
});

describe('email', () => {
    it('the local edition sends none, whatever EMAILS says', () => {
        setEnv({ EMAILS: 'on' });
        expect(emailsOn()).toBe(true);
        setEnv({ ...LOCAL, EMAILS: 'on' });
        expect(emailsOn()).toBe(false);
        setEnv({ EMAILS: 'off' });
        expect(emailsOn()).toBe(false);
    });

    it('and chooses no mail server, though one is named: a send reaches nobody and says so', async () => {
        const transport = jest.spyOn(nodemailer, 'createTransport');
        const message = { to: 'someone@example.test', subject: 'x', text: 'x' };
        try {
            _resetMailerForTesting();
            setEnv({ ...LOCAL, NODE_ENV: 'production', SMTP_HOST: 'mail.example' });
            initMailerFromEnv();
            expect(await sendEmail(message)).toEqual({ delivered: false });
            expect(transport).not.toHaveBeenCalled();
            setEnv({ NODE_ENV: 'production', SMTP_HOST: 'mail.example' });
            initMailerFromEnv();
            expect(transport).toHaveBeenCalledTimes(1);
        } finally {
            transport.mockRestore();
            _resetMailerForTesting();
        }
    });
});

describe('transport', () => {
    const NONCE = 'AAAAAAAAAAAAAAAAAAAAAA==';
    const directives = (csp: string) => csp.split(';').map((d) => d.trim());

    it('the local policy is the online one but for upgrade-insecure-requests, directive by directive', () => {
        const online = directives(buildCspHeader(NONCE, false, true));
        const local = directives(buildCspHeader(NONCE, false, false));
        expect(online).toContain('upgrade-insecure-requests');
        expect(local).toEqual(online.filter((d) => d !== 'upgrade-insecure-requests'));
        expect(directives(buildCspHeader(NONCE))).toEqual(online);
    });

    it('only an https product sends HSTS; every other security header stands', () => {
        const stamped = (hsts: boolean) => {
            const h = new Headers();
            applySecurityHeaders(h, 'x', hsts);
            return Object.fromEntries(h);
        };
        const { 'strict-transport-security': hsts, ...rest } = stamped(true);
        expect(hsts).toMatch(/max-age=/);
        expect(stamped(false)).toEqual(rest);
    });

    it('the proxy asks the edition for both', async () => {
        const answered = async (over: Record<string, string | undefined>) => {
            setEnv({ NODE_ENV: 'production', ...over });
            const res = await proxy(new NextRequest('http://localhost:4100/login'));
            const csp = (res.headers.get('content-security-policy') ?? '').replace(/'nonce-[^']+'/g, "'nonce'");
            const headers = Object.fromEntries([...res.headers].filter(([n]) => !['content-security-policy', 'x-request-id'].includes(n) && !n.startsWith('x-middleware')));
            return { csp: directives(csp), headers };
        };
        const online = await answered({});
        const local = await answered(LOCAL);
        expect(online.csp).toContain('upgrade-insecure-requests');
        expect(online.headers).toHaveProperty('strict-transport-security');
        expect(local.csp).toEqual(online.csp.filter((d) => d !== 'upgrade-insecure-requests'));
        const { 'strict-transport-security': _hsts, ...rest } = online.headers;
        expect(local.headers).toEqual(rest);
    });
});
