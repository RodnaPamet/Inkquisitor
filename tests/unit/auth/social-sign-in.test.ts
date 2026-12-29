/**
 * Sign-in is social only (owner decision 2026-12-10, D44): which provider vouches for an address, which providers are
 * configured, when the test sign-in may exist, and Apple's client secret.
 */
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { oauthEmailIsVerified, oauthEmailOf } from '@/lib/auth/oauth-email-trust';
import {
    SOCIAL_PROVIDER_IDS,
    SOCIAL_PROVIDER_VARIABLES,
    configuredSocialProviders,
    socialProviderConfigProblems,
    socialProviderWarnings,
    testSignInEnabled,
    testSignInRequested,
} from '@/lib/auth/social-providers';
import {
    APPLE_SECRET_REFRESH_BEFORE_MS,
    APPLE_SECRET_TTL_SECONDS,
    _resetAppleClientSecretForTests,
    appleClientSecret,
    currentAppleClientSecret,
} from '@/lib/auth/apple-client-secret';
import { looksLikeEmail, normaliseEmail } from '@/lib/auth/email-address';
import { ONLINE } from '../../helpers/edition';

describe('oauthEmailIsVerified: an address counts only when its provider vouches for it', () => {
    it('Google: only the boolean true', () => {
        expect(oauthEmailIsVerified('google', { email_verified: true })).toBe(true);
        for (const v of ['true', 1, 'yes', false, null, undefined]) expect([v, oauthEmailIsVerified('google', { email_verified: v })]).toEqual([v, false]);
        // Microsoft's claim says nothing for Google.
        expect(oauthEmailIsVerified('google', { xms_edov: true })).toBe(false);
    });

    it('Microsoft: only xms_edov (the plain email on the common endpoint is settable by any directory admin)', () => {
        expect(oauthEmailIsVerified('azure-ad', { xms_edov: true })).toBe(true);
        expect(oauthEmailIsVerified('azure-ad', { xms_edov: 'true' })).toBe(true);
        for (const profile of [{ email: 'a@example.test' }, { email_verified: true }, { xms_edov: false }, { xms_edov: 'false' }, { xms_edov: 1 }, { xms_edov: 'TRUE ' }, {}]) {
            expect([profile, oauthEmailIsVerified('azure-ad', profile)]).toEqual([profile, false]);
        }
    });

    it('Apple: email_verified, which Apple sends as a boolean or the string "true"', () => {
        expect(oauthEmailIsVerified('apple', { email_verified: true })).toBe(true);
        expect(oauthEmailIsVerified('apple', { email_verified: 'true' })).toBe(true);
        expect(oauthEmailIsVerified('apple', { email_verified: 'true', is_private_email: 'true' })).toBe(true);
        for (const v of ['false', false, 1, undefined]) expect([v, oauthEmailIsVerified('apple', { email_verified: v })]).toEqual([v, false]);
    });

    it('any other provider, and no profile, vouch for nothing', () => {
        for (const provider of ['github', 'credentials', 'test-sign-in', '', 'GOOGLE']) expect([provider, oauthEmailIsVerified(provider, { email_verified: true, xms_edov: true })]).toEqual([provider, false]);
        for (const provider of SOCIAL_PROVIDER_IDS) {
            expect(oauthEmailIsVerified(provider, null)).toBe(false);
            expect(oauthEmailIsVerified(provider, undefined)).toBe(false);
        }
    });

    it('the address is the email claim and nothing else', () => {
        expect(oauthEmailOf({ email: 'a@example.test' })).toBe('a@example.test');
        for (const profile of [{ preferred_username: 'a@example.test' }, { upn: 'a@example.test' }, { email: '' }, { email: '  ' }, { email: 7 }, null, undefined]) {
            expect(oauthEmailOf(profile as never)).toBeNull();
        }
    });
});

describe('email addresses', () => {
    it('are trimmed and lower-cased, and must look like one', () => {
        expect(normaliseEmail('  Ada@Example.TEST ')).toBe('ada@example.test');
        expect(looksLikeEmail('ada@example.test')).toBe(true);
        for (const bad of ['', 'ada', 'ada@', '@example.test', 'ada@example', 'a da@example.test', 'ada@exa mple.test', 'ada@example.test\u0000']) expect([bad, looksLikeEmail(bad)]).toEqual([bad, false]);
    });
});

describe('which providers are configured', () => {
    const GOOGLE = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' };
    const MICROSOFT = { MICROSOFT_CLIENT_ID: 'id', MICROSOFT_CLIENT_SECRET: 's' };
    const P8 = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const APPLE = { APPLE_CLIENT_ID: 'id', APPLE_TEAM_ID: 't', APPLE_KEY_ID: 'k', APPLE_PRIVATE_KEY: P8 };

    it('a provider counts only with every variable, in the page\'s order; blank is unset', () => {
        expect(configuredSocialProviders(ONLINE)).toEqual([]);
        expect(configuredSocialProviders({ ...ONLINE, ...APPLE, ...GOOGLE, ...MICROSOFT })).toEqual(['google', 'azure-ad', 'apple']);
        expect(configuredSocialProviders({ ...ONLINE, ...GOOGLE, GOOGLE_CLIENT_SECRET: '  ' })).toEqual([]);
        for (const id of SOCIAL_PROVIDER_IDS) {
            const all = { ...GOOGLE, ...MICROSOFT, ...APPLE } as Record<string, string | undefined>;
            for (const name of SOCIAL_PROVIDER_VARIABLES[id]) {
                expect(configuredSocialProviders({ ...ONLINE, ...all, [name]: undefined })).not.toContain(id);
            }
        }
    });

    it('a provider set in part is a problem anywhere, naming what is missing', () => {
        expect(socialProviderConfigProblems({ ...ONLINE, NODE_ENV: 'development', GOOGLE_CLIENT_ID: 'id' })).toEqual([expect.stringContaining('missing: GOOGLE_CLIENT_SECRET')]);
        expect(socialProviderConfigProblems({ ...ONLINE, NODE_ENV: 'development', ...APPLE, APPLE_KEY_ID: undefined, APPLE_TEAM_ID: undefined })).toEqual([expect.stringContaining('missing: APPLE_TEAM_ID, APPLE_KEY_ID')]);
        expect(socialProviderConfigProblems({ ...ONLINE, NODE_ENV: 'development' })).toEqual([]);
    });

    it('an Apple key that is not an EC P-256 key is a problem anywhere, named without echoing it', () => {
        const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
        for (const NODE_ENV of ['development', 'production']) {
            for (const bad of ['not-a-key-at-all', rsa]) {
                const problems = socialProviderConfigProblems({ ...ONLINE, NODE_ENV, ...APPLE, APPLE_PRIVATE_KEY: bad });
                expect(problems).toEqual([expect.stringContaining('APPLE_PRIVATE_KEY is not an EC P-256 private key')]);
                expect(problems.join(' ')).not.toContain(bad.slice(0, 16));
            }
            // The one-line form of an env file is read.
            expect(socialProviderConfigProblems({ ...ONLINE, NODE_ENV, ...APPLE, APPLE_PRIVATE_KEY: P8.trim().replace(/\n/g, '\\n') })).toEqual([]);
        }
    });

    it('production needs at least one whole provider', () => {
        expect(socialProviderConfigProblems({ ...ONLINE, NODE_ENV: 'production' })).toEqual([expect.stringContaining('No sign-in provider is configured')]);
        for (const one of [GOOGLE, MICROSOFT, APPLE]) expect(socialProviderConfigProblems({ ...ONLINE, NODE_ENV: 'production', ...one })).toEqual([]);
    });
});

describe('the test sign-in (D13\'s rule)', () => {
    const LOOPBACK = { APP_URL: 'http://127.0.0.1:3100', NEXTAUTH_URL: 'http://localhost:3100' };

    it('is off unless the flag is exactly 1', () => {
        for (const v of [undefined, '', '0', 'true', 'yes', ' ']) {
            expect([v, testSignInRequested({ ...ONLINE, AUTH_TEST_SIGN_IN: v })]).toEqual([v, false]);
            expect(testSignInEnabled({ ...ONLINE, NODE_ENV: 'development', AUTH_TEST_SIGN_IN: v })).toBe(false);
        }
        expect(testSignInEnabled({ ...ONLINE, NODE_ENV: 'development', AUTH_TEST_SIGN_IN: '1' })).toBe(true);
        expect(testSignInEnabled({ ...ONLINE, NODE_ENV: 'test', AUTH_TEST_SIGN_IN: '1' })).toBe(true);
    });

    it('in production it exists only when APP_URL and NEXTAUTH_URL are BOTH loopback', () => {
        const on = { NODE_ENV: 'production', AUTH_TEST_SIGN_IN: '1' };
        expect(testSignInEnabled({ ...ONLINE, ...on, ...LOOPBACK })).toBe(true);
        for (const urls of [
            {},
            { APP_URL: LOOPBACK.APP_URL },
            { NEXTAUTH_URL: LOOPBACK.NEXTAUTH_URL },
            { ...LOOPBACK, APP_URL: 'https://app.example' },
            { ...LOOPBACK, NEXTAUTH_URL: 'https://app.example' },
            { APP_URL: 'http://localhost.evil.example', NEXTAUTH_URL: 'http://localhost.evil.example' },
            { APP_URL: 'http://10.0.0.5:3000', NEXTAUTH_URL: 'http://10.0.0.5:3000' },
        ]) {
            expect([urls, testSignInEnabled({ ...ONLINE, ...on, ...urls })]).toEqual([urls, false]);
            expect(socialProviderConfigProblems({ ...ONLINE, ...on, ...urls, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' })).toEqual([expect.stringContaining('AUTH_TEST_SIGN_IN=1 signs in anyone who names an address')]);
        }
    });

    it('warns whenever it is on, and never otherwise', () => {
        expect(socialProviderWarnings({ ...ONLINE, NODE_ENV: 'production', AUTH_TEST_SIGN_IN: '1', ...LOOPBACK })).toEqual([expect.stringContaining('the test sign-in is on')]);
        expect(socialProviderWarnings({ ...ONLINE, NODE_ENV: 'production', AUTH_TEST_SIGN_IN: '1', APP_URL: 'https://app.example', NEXTAUTH_URL: 'https://app.example' })).toEqual([]);
        expect(socialProviderWarnings({ ...ONLINE, NODE_ENV: 'production' })).toEqual([]);
    });
});

describe('Apple\'s client secret', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const material = { clientId: 'com.example.web', teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: pem };
    const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>;

    beforeEach(() => _resetAppleClientSecretForTests());

    it('is an ES256 JWT naming the team, the key and the client, that Apple can verify with the public key', () => {
        const now = new Date('2026-12-10T00:00:00Z');
        const secret = appleClientSecret(material, now);
        const [h, p, sig] = secret.split('.');
        expect(decode(h)).toEqual({ alg: 'ES256', kid: 'KEY1234567', typ: 'JWT' });
        const iat = Math.floor(now.getTime() / 1000);
        expect(decode(p)).toEqual({ iss: 'TEAM123456', iat, exp: iat + APPLE_SECRET_TTL_SECONDS, aud: 'https://appleid.apple.com', sub: 'com.example.web' });
        // Under Apple's six-month limit.
        expect(APPLE_SECRET_TTL_SECONDS).toBeLessThan(15_777_000);
        expect(verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey(publicKey.export({ type: 'spki', format: 'pem' }).toString()), dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))).toBe(true);
        // A raw (r || s) signature, as JWS requires: 64 bytes, not DER.
        expect(Buffer.from(sig, 'base64url')).toHaveLength(64);
    });

    it('reads a key whose line breaks are written as \\n (an env file\'s one-line form)', () => {
        const oneLine = pem.trim().replace(/\n/g, '\\n');
        expect(oneLine).not.toContain('\n');
        expect(() => appleClientSecret({ ...material, privateKey: oneLine })).not.toThrow();
    });

    it('refuses a key that is not an EC P-256 key, without echoing it', () => {
        const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
        expect(() => appleClientSecret({ ...material, privateKey: rsa })).toThrow(/not an EC P-256 private key/);
        const p384 = generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
        expect(() => appleClientSecret({ ...material, privateKey: p384 })).toThrow(/not an EC P-256 private key/);
        let message = '';
        try {
            appleClientSecret({ ...material, privateKey: 'not a key at all' });
        } catch (err) {
            message = String((err as Error).message);
        }
        expect(message).not.toBe('');
        expect(message).not.toContain('not a key at all');
    });

    it('is held while it has life left and replaced before it runs out', () => {
        const t0 = new Date('2026-12-10T00:00:00Z');
        const first = currentAppleClientSecret(material, t0);
        expect(currentAppleClientSecret(material, new Date(t0.getTime() + 60_000))).toBe(first);
        const nearEnd = new Date(t0.getTime() + APPLE_SECRET_TTL_SECONDS * 1000 - APPLE_SECRET_REFRESH_BEFORE_MS + 1000);
        const second = currentAppleClientSecret(material, nearEnd);
        expect(second).not.toBe(first);
        expect(decode(second.split('.')[1]).iat).toBe(Math.floor(nearEnd.getTime() / 1000));
        // Other key material is never answered with the held secret.
        expect(decode(currentAppleClientSecret({ ...material, keyId: 'OTHERKEY00' }, nearEnd).split('.')[0]).kid).toBe('OTHERKEY00');
    });
});
