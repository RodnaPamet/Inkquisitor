/**
 * Small pieces of the auth configuration: the secret, which POSTs carry a
 * credential, the sign-in error mapping, the providers.
 */
import { generateKeyPairSync } from 'node:crypto';
// NextAuth 4's own cookie table, by file (its exports map leaves it out): what `core/init.js` merges our `cookies` over.
import { defaultCookies } from '../../../node_modules/next-auth/core/lib/cookie';
import { authSecret, DEV_FALLBACK_AUTH_SECRET } from '@/lib/auth/auth-secret';
import { carriesCredential } from '@/lib/auth/credential-post';
import { signInErrorKey } from '@/components/auth/sign-in-errors';
import { slugify } from '@/app-layer/usecases/sign-up';

// NODE_ENV is typed read-only; tests flip it through a plain record.
const mutableEnv = process.env as Record<string, string | undefined>;

afterEach(() => {
    delete process.env.AUTH_SECRET;
    delete process.env.NEXT_PHASE;
    mutableEnv.NODE_ENV = 'test';
});

describe('authSecret', () => {
    it('reads AUTH_SECRET when set', () => {
        process.env.AUTH_SECRET = 'x'.repeat(40);
        expect(authSecret()).toBe('x'.repeat(40));
    });

    it('falls back to the documented development value outside production', () => {
        expect(authSecret()).toBe(DEV_FALLBACK_AUTH_SECRET);
    });

    it('throws in a running production process without it, but not during `next build`', () => {
        mutableEnv.NODE_ENV = 'production';
        expect(() => authSecret()).toThrow(/AUTH_SECRET is required/);
        process.env.NEXT_PHASE = 'phase-production-build';
        expect(authSecret()).toBe(DEV_FALLBACK_AUTH_SECRET);
    });
});

it('carriesCredential: the sign-in starts and the test sign-in\'s callback, in any case', () => {
    expect(carriesCredential(['callback', 'test-sign-in'])).toBe(true);
    expect(carriesCredential(['CALLBACK', 'Test-Sign-In'])).toBe(true);
    expect(carriesCredential(['signin', 'google'])).toBe(true);
    expect(carriesCredential(['SignIn', 'azure-ad'])).toBe(true);
    // There is no password provider: its callback is no route NextAuth knows.
    expect(carriesCredential(['callback', 'credentials'])).toBe(false);
    expect(carriesCredential(['signout'])).toBe(false);
    expect(carriesCredential(['session'])).toBe(false);
    expect(carriesCredential(['callback', 'google'])).toBe(false);
    expect(carriesCredential(undefined)).toBe(false);
});

it('signInErrorKey words an unvouched address, a refused test sign-in, and everything else generically', () => {
    expect(signInErrorKey('EmailNotVerified')).toBe('unvouched');
    expect(signInErrorKey('SignUpThrottled')).toBe('throttled');
    expect(signInErrorKey('CredentialsSignin')).toBe('invalid');
    expect(signInErrorKey('OAuthAccountNotLinked')).toBe('generic');
    expect(signInErrorKey('OAuthCallback')).toBe('generic');
    expect(signInErrorKey(null)).toBeNull();
});

it('slugify makes a URL-safe slug from free text', () => {
    expect(slugify("Ada's Quill Works")).toBe('ada-s-quill-works');
    expect(slugify('Ünïcödé  Désk')).toBe('unicode-desk');
    expect(slugify('!!!')).toBe('workspace');
    expect(slugify('x'.repeat(100))).toHaveLength(40);
    expect(slugify('a-'.repeat(30))).not.toMatch(/-$/);
});

describe('providers (sign-in is social only, owner decision 2026-12-10)', () => {
    const VARS = [
        'GOOGLE_CLIENT_ID',
        'GOOGLE_CLIENT_SECRET',
        'MICROSOFT_CLIENT_ID',
        'MICROSOFT_CLIENT_SECRET',
        'APPLE_CLIENT_ID',
        'APPLE_TEAM_ID',
        'APPLE_KEY_ID',
        'APPLE_PRIVATE_KEY',
        'AUTH_TEST_SIGN_IN',
        'APP_URL',
        'NEXTAUTH_URL',
    ];
    function load() {
        let mod: typeof import('@/auth') | undefined;
        jest.isolateModules(() => {
            // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module per env
            mod = require('@/auth') as typeof import('@/auth');
        });
        return mod!;
    }
    // next-auth merges a provider's `options` over its defaults per request: the id it answers to is the options' one.
    const ids = () => load().authOptions.providers.map((p) => (p.options as { id?: string } | undefined)?.id ?? p.id);
    const notASecret = (name: string) => ['not', 'a', 'secret', name].join('-');
    const p8 = () => generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    afterEach(() => {
        for (const v of VARS) delete process.env[v];
        mutableEnv.NODE_ENV = 'test';
    });

    it('with nothing configured there is NO provider: never a password one', () => {
        expect(ids()).toEqual([]);
        expect(load().signInOptions()).toEqual({ providers: [], testSignIn: false });
    });

    it('each provider is registered only when EVERY one of its variables is set', () => {
        process.env.GOOGLE_CLIENT_ID = 'client.apps.example';
        expect(ids()).toEqual([]);
        process.env.GOOGLE_CLIENT_SECRET = notASecret('google');
        expect(ids()).toEqual(['google']);

        process.env.MICROSOFT_CLIENT_ID = 'app-id';
        expect(ids()).toEqual(['google']);
        process.env.MICROSOFT_CLIENT_SECRET = notASecret('microsoft');
        expect(ids()).toEqual(['google', 'azure-ad']);

        process.env.APPLE_CLIENT_ID = 'com.example.web';
        process.env.APPLE_TEAM_ID = 'TEAM123456';
        process.env.APPLE_KEY_ID = 'KEY1234567';
        expect(ids()).toEqual(['google', 'azure-ad']);
        process.env.APPLE_PRIVATE_KEY = p8();
        expect(ids()).toEqual(['google', 'azure-ad', 'apple']);
        expect(load().signInOptions().providers).toEqual(['google', 'azure-ad', 'apple']);
    });

    it('Microsoft is the multi-tenant common endpoint, and its profile is the ID token alone (no Graph call)', async () => {
        process.env.MICROSOFT_CLIENT_ID = 'app-id';
        process.env.MICROSOFT_CLIENT_SECRET = notASecret('microsoft');
        const ms = load().authOptions.providers.find((p) => p.id === 'azure-ad') as unknown as {
            wellKnown: string;
            options: { tenantId: string; profile: (profile: Record<string, unknown>, tokens: Record<string, unknown>) => unknown };
        };
        expect(ms.wellKnown).toContain('login.microsoftonline.com/common/v2.0/');
        expect(ms.options.tenantId).toBe('common');
        const before = globalThis.fetch;
        const fetched = jest.fn();
        globalThis.fetch = fetched as unknown as typeof fetch;
        try {
            expect(await ms.options.profile({ sub: 'ms-sub', name: 'Cal', email: 'cal@example.test' }, { access_token: 'at' })).toEqual({ id: 'ms-sub', name: 'Cal', email: 'cal@example.test', image: null });
        } finally {
            globalThis.fetch = before;
        }
        expect(fetched).not.toHaveBeenCalled();
    });

    it('Apple presents a client secret minted from its key, and every auth cookie stays SameSite=Lax (issue #106 item 5)', () => {
        process.env.APPLE_CLIENT_ID = 'com.example.web';
        process.env.APPLE_TEAM_ID = 'TEAM123456';
        process.env.APPLE_KEY_ID = 'KEY1234567';
        process.env.APPLE_PRIVATE_KEY = p8();
        const { authOptions } = load();
        const apple = authOptions.providers.find((p) => p.id === 'apple') as unknown as { options: { clientId: string; clientSecret: string } };
        expect(apple.options.clientId).toBe('com.example.web');
        const [header, payload] = apple.options.clientSecret.split('.').slice(0, 2).map((part) => JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>);
        expect(header).toEqual({ alg: 'ES256', kid: 'KEY1234567', typ: 'JWT' });
        expect(payload).toMatchObject({ iss: 'TEAM123456', sub: 'com.example.web', aud: 'https://appleid.apple.com' });
        // NextAuth 4 has ONE cookie table for every provider (core/init.js merges `authOptions.cookies` over its
        // defaults once): a SameSite=None cookie for Apple would be SameSite=None for Google and Microsoft too. Apple's
        // cross-site form POST is relayed same-origin instead, so no override exists, with Apple configured or not.
        expect(authOptions.cookies).toBeUndefined();
        for (const secure of [true, false]) {
            const table = { ...defaultCookies(secure), ...authOptions.cookies };
            for (const [name, cookie] of Object.entries(table)) expect([name, cookie.options.sameSite]).toEqual([name, 'lax']);
        }
        for (const v of VARS) delete process.env[v];
        expect(load().authOptions.cookies).toBeUndefined();
    });

    it('an Apple key that is not a key never throws from the provider\'s options: next-auth reads them on every request, a session read included', () => {
        process.env.GOOGLE_CLIENT_ID = 'client.apps.example';
        process.env.GOOGLE_CLIENT_SECRET = notASecret('google');
        process.env.APPLE_CLIENT_ID = 'com.example.web';
        process.env.APPLE_TEAM_ID = 'TEAM123456';
        process.env.APPLE_KEY_ID = 'KEY1234567';
        process.env.APPLE_PRIVATE_KEY = 'not a key at all';
        const { authOptions } = load();
        const apple = authOptions.providers.find((p) => p.id === 'apple') as unknown as { options: Record<string, unknown> };
        // What next-auth's own provider parsing does with the options, once per request.
        let entries: Array<[string, unknown]> = [];
        expect(() => {
            entries = Object.entries(apple.options);
        }).not.toThrow();
        // No usable secret: Apple's own token exchange fails, and nothing else does.
        expect(Object.fromEntries(entries).clientSecret).toBe('');
    });

    it('the test sign-in is registered only by its flag, and in production only on a loopback server', () => {
        process.env.AUTH_TEST_SIGN_IN = '1';
        expect(ids()).toEqual(['test-sign-in']);
        process.env.AUTH_TEST_SIGN_IN = '0';
        expect(ids()).toEqual([]);

        mutableEnv.NODE_ENV = 'production';
        process.env.AUTH_SECRET = 'x'.repeat(40);
        process.env.AUTH_TEST_SIGN_IN = '1';
        expect(ids()).toEqual([]); // no URLs at all
        process.env.APP_URL = 'https://app.example';
        process.env.NEXTAUTH_URL = 'https://app.example';
        expect(ids()).toEqual([]);
        process.env.APP_URL = 'http://localhost:3100';
        expect(ids()).toEqual([]); // one loopback URL is not two
        process.env.NEXTAUTH_URL = 'http://localhost:3100';
        expect(ids()).toEqual(['test-sign-in']);
        expect(load().signInOptions()).toEqual({ providers: [], testSignIn: true });
    });

    it('sessions are JWTs that live as long as their session row', () => {
        const options = load().authOptions;
        expect(options.session).toEqual({ strategy: 'jwt', maxAge: 30 * 24 * 60 * 60 });
        expect(options.pages).toEqual({ signIn: '/login', error: '/login' });
    });
});
