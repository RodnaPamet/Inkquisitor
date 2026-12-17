/**
 * Production refuses to start while something it requires is missing; every
 * other environment starts on its defaults.
 */
import { generateKeyPairSync } from 'node:crypto';
import { enforceProductionConfig, productionConfigProblems, productionConfigWarnings } from '@/lib/startup-checks';
import { isNextProductionBuild } from '@/lib/build-phase';
import { DEV_FALLBACK_AUTH_SECRET } from '@/lib/auth/auth-constants';
import { DEV_FALLBACK_DATA_ENCRYPTION_KEY } from '@/lib/security/encryption-constants';

// Assembled at run time: a secret-shaped literal in the tree trips the scanners.
const longValue = (seed: string) => `${seed}-`.repeat(8);

const GOOD = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://u:p@db:5432/ink',
    REDIS_URL: 'redis://:pw@redis:6379',
    CLAMAV_HOST: 'clamav:3310',
    FILE_STORAGE_ROOT: '/var/lib/inkquisitor/uploads',
    AUTH_SECRET: longValue('auth'),
    NEXTAUTH_URL: 'https://app.example',
    DATA_ENCRYPTION_KEY: longValue('kek'),
    ANTHROPIC_API_KEY: longValue('key'),
    AI_RETENTION_MODE: 'zdr',
    GOOGLE_CLIENT_ID: 'id.apps.example',
    GOOGLE_CLIENT_SECRET: longValue('google'),
};

it('development and test need nothing beyond their defaults', () => {
    expect(productionConfigProblems({ NODE_ENV: 'development' })).toEqual([]);
    expect(productionConfigProblems({ NODE_ENV: 'test' })).toEqual([]);
});

it('a complete production configuration passes', () => {
    expect(productionConfigProblems(GOOD)).toEqual([]);
});

it.each([
    ['REDIS_URL missing', { REDIS_URL: undefined }, /REDIS_URL is required/],
    ['REDIS_URL unauthenticated', { REDIS_URL: 'redis://redis:6379' }, /password/],
    ['DATABASE_URL missing', { DATABASE_URL: '' }, /DATABASE_URL/],
    ['s3 without a bucket', { STORAGE_PROVIDER: 's3' }, /S3_BUCKET/],
    ['local storage on the temp-directory default', { FILE_STORAGE_ROOT: undefined }, /FILE_STORAGE_ROOT/],
    ['explicitly local storage with no root', { STORAGE_PROVIDER: 'local', FILE_STORAGE_ROOT: ' ' }, /FILE_STORAGE_ROOT/],
    ['no virus scanner', { CLAMAV_HOST: undefined }, /CLAMAV_HOST/],
    ['half an Upstash configuration', { UPSTASH_REDIS_REST_URL: 'https://x.upstash.io' }, /UPSTASH/],
    ['AUTH_SECRET missing', { AUTH_SECRET: undefined }, /AUTH_SECRET is required/],
    ['AUTH_SECRET too short', { AUTH_SECRET: 'short' }, /AUTH_SECRET is required/],
    ['AUTH_SECRET is the development fallback', { AUTH_SECRET: DEV_FALLBACK_AUTH_SECRET }, /AUTH_SECRET is the documented development fallback/],
    ['NEXTAUTH_URL missing', { NEXTAUTH_URL: undefined }, /NEXTAUTH_URL/],
    ['DATA_ENCRYPTION_KEY missing', { DATA_ENCRYPTION_KEY: undefined }, /DATA_ENCRYPTION_KEY is required/],
    ['DATA_ENCRYPTION_KEY too short', { DATA_ENCRYPTION_KEY: 'x'.repeat(31) }, /DATA_ENCRYPTION_KEY is required/],
    ['DATA_ENCRYPTION_KEY is the development fallback', { DATA_ENCRYPTION_KEY: DEV_FALLBACK_DATA_ENCRYPTION_KEY }, /development fallback/],
    ['half a Google configuration', { GOOGLE_CLIENT_SECRET: undefined }, /GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET are set together or not at all \(missing: GOOGLE_CLIENT_SECRET\)/],
    ['half a Microsoft configuration', { MICROSOFT_CLIENT_ID: 'app-id' }, /MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET are set together or not at all/],
    ['Apple with its key missing', { APPLE_CLIENT_ID: 'com.example.web', APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY' }, /missing: APPLE_PRIVATE_KEY/],
    ['no sign-in provider at all (sign-in is social only)', { GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined }, /No sign-in provider is configured/],
    ['the test sign-in on a real host', { AUTH_TEST_SIGN_IN: '1', APP_URL: 'https://app.example' }, /AUTH_TEST_SIGN_IN=1 signs in anyone who names an address/],
    ['the test sign-in with only one loopback URL', { AUTH_TEST_SIGN_IN: '1', APP_URL: 'http://localhost:3000' }, /AUTH_TEST_SIGN_IN=1 signs in anyone/],
    ['a malformed test sign-in flag', { AUTH_TEST_SIGN_IN: 'yes' }, /AUTH_TEST_SIGN_IN must be 1 or unset/],
    ['the embedding stub', { EMBEDDING_PROVIDER: 'stub' }, /EMBEDDING_PROVIDER=stub is for development and test/],
    ['TEI with no URL', { EMBEDDING_PROVIDER: 'tei', EMBEDDING_TEI_MODEL: 'm', EMBEDDING_TEI_DIMENSIONS: '384' }, /EMBEDDING_TEI_BASE_URL is required/],
    [
        'TEI outside the deployment',
        { EMBEDDING_PROVIDER: 'tei', EMBEDDING_TEI_BASE_URL: 'https://93.184.216.34', EMBEDDING_TEI_MODEL: 'm', EMBEDDING_TEI_DIMENSIONS: '384' },
        /EMBEDDING_TEI_BASE_URL must name a service inside the deployment/,
    ],
    ['no model key (2.2: the question engine calls a model; issue #30 item 1)', { ANTHROPIC_API_KEY: undefined }, /ANTHROPIC_API_KEY is required/],
    ['a model key with no declared retention mode (D5)', { AI_RETENTION_MODE: undefined }, /declared retention mode/],
    ['a model key with ZDR stated as 0 and no mode', { AI_RETENTION_MODE: undefined, ANTHROPIC_ZDR_CONFIRMED: '0' }, /declared retention mode/],
    ['an unknown retention mode', { AI_RETENTION_MODE: 'standard' }, /AI_RETENTION_MODE must be one of/],
    ['standard-beta contradicting the ZDR statement', { AI_RETENTION_MODE: 'standard-beta', ANTHROPIC_ZDR_CONFIRMED: '1' }, /contradicts/],
    ['ambient SDK headers', { ANTHROPIC_CUSTOM_HEADERS: 'anthropic-beta: x' }, /ANTHROPIC_CUSTOM_HEADERS must be unset/],
    ['a malformed AI ceiling', { AI_MONTHLY_CEILING_USD_DEFAULT: '25 dollars' }, /AI_MONTHLY_CEILING_USD_DEFAULT/],
    ['a ceiling past the bound', { AI_MONTHLY_CEILING_USD_DEFAULT: '1000000' }, /AI_MONTHLY_CEILING_USD_DEFAULT/],
    ['a malformed kill switch', { AI_DISABLED: 'yes' }, /AI_DISABLED must be 0 or 1/],
])('refuses: %s', (_name, override, message) => {
    const problems = productionConfigProblems({ ...GOOD, ...override });
    expect(problems.join(' ')).toMatch(message);
});

it('S3 storage needs no FILE_STORAGE_ROOT', () => {
    expect(productionConfigProblems({ ...GOOD, FILE_STORAGE_ROOT: undefined, STORAGE_PROVIDER: 's3', S3_BUCKET: 'b' })).toEqual([]);
});

it('embeddings: unset is no problem yet (nothing embeds before 2.1), and a whole TEI route inside the deployment passes', () => {
    expect(productionConfigProblems(GOOD)).toEqual([]);
    expect(
        productionConfigProblems({
            ...GOOD,
            EMBEDDING_PROVIDER: 'tei',
            EMBEDDING_TEI_BASE_URL: 'http://tei:80',
            EMBEDDING_TEI_MODEL: 'BAAI/bge-small-en-v1.5',
            EMBEDDING_TEI_DIMENSIONS: '384',
        }),
    ).toEqual([]);
});

it('the model layer: a key with a declared retention mode passes (either mode, or the 2.1 statement); AI switched off needs no key', () => {
    expect(productionConfigProblems(GOOD)).toEqual([]);
    expect(productionConfigProblems({ ...GOOD, AI_RETENTION_MODE: 'standard-beta' })).toEqual([]);
    expect(productionConfigProblems({ ...GOOD, AI_RETENTION_MODE: undefined, ANTHROPIC_ZDR_CONFIRMED: '1' })).toEqual([]);
    expect(productionConfigProblems({ ...GOOD, ANTHROPIC_API_KEY: undefined, AI_RETENTION_MODE: undefined, AI_DISABLED: '1', AI_MONTHLY_CEILING_USD_DEFAULT: '12.50' })).toEqual([]);
});

it('an operations setting set without its pair starts, with one WARN naming the missing one (2026-12-17); never a refusal', () => {
    const id = 'c' + 'a'.repeat(24);
    const token = 'github_pat_' + 'T'.repeat(30);
    expect(productionConfigWarnings({ ...GOOD, OPERATOR_WORKSPACE_ID: id, GITHUB_OPERATIONS_TOKEN: token })).toEqual([]);
    const lines: string[] = [];
    const exit = jest.fn();
    enforceProductionConfig({ ...GOOD, GITHUB_OPERATIONS_TOKEN: token }, (l) => lines.push(l), exit);
    expect(exit).not.toHaveBeenCalled();
    expect(lines).toEqual([expect.stringMatching(/^\[startup\] WARN: GITHUB_OPERATIONS_TOKEN is set without OPERATOR_WORKSPACE_ID/)]);
    expect(lines.join('\n')).not.toContain(token);
    expect(productionConfigProblems({ ...GOOD, OPERATOR_WORKSPACE_ID: id })).toEqual([]);
    expect(productionConfigWarnings({ ...GOOD, OPERATOR_WORKSPACE_ID: id })).toEqual([expect.stringMatching(/^OPERATOR_WORKSPACE_ID is set without GITHUB_OPERATIONS_TOKEN/)]);
});

it('standard-beta retention starts, with one WARN naming it at every start; zero retention starts quietly', () => {
    expect(productionConfigWarnings(GOOD)).toEqual([]);
    expect(productionConfigWarnings({ ...GOOD, AI_RETENTION_MODE: 'standard-beta' })).toEqual([expect.stringMatching(/^AI_RETENTION_MODE=standard-beta: /)]);
    expect(productionConfigWarnings({ NODE_ENV: 'development', ANTHROPIC_API_KEY: 'k', AI_RETENTION_MODE: 'standard-beta' })).toEqual([]);
    const lines: string[] = [];
    const exit = jest.fn();
    enforceProductionConfig({ ...GOOD, AI_RETENTION_MODE: 'standard-beta' }, (l) => lines.push(l), exit);
    expect(exit).not.toHaveBeenCalled();
    expect(lines).toEqual([expect.stringMatching(/^\[startup\] WARN: AI_RETENTION_MODE=standard-beta: .*decision D5/)]);
});

it('scanning disabled needs no scanner', () => {
    expect(productionConfigProblems({ ...GOOD, CLAMAV_HOST: undefined, AV_SCAN_MODE: 'disabled' })).toEqual([]);
});

it('enforce reports each problem and exits 1; a good config does neither', () => {
    const lines: string[] = [];
    const exit = jest.fn();
    enforceProductionConfig({ NODE_ENV: 'production' }, (l) => lines.push(l), exit);
    expect(exit).toHaveBeenCalledWith(1);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.every((l) => l.startsWith('[startup] FATAL: '))).toBe(true);

    const exit2 = jest.fn();
    enforceProductionConfig(GOOD, () => undefined, exit2);
    expect(exit2).not.toHaveBeenCalled();
});

describe('next build', () => {
    // `next build` runs as NODE_ENV=production and imports every route module,
    // with no runtime secret present. It must not be refused; the server it
    // builds is checked when it starts.
    const BUILD = { NODE_ENV: 'production', NEXT_PHASE: 'phase-production-build' };

    it('the build phase is the value Next itself sets', () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { PHASE_PRODUCTION_BUILD } = require('next/constants') as { PHASE_PRODUCTION_BUILD: string };
        expect(isNextProductionBuild({ NEXT_PHASE: PHASE_PRODUCTION_BUILD })).toBe(true);
    });

    it('a build with no runtime configuration is not refused', () => {
        expect(productionConfigProblems(BUILD)).toEqual([]);
        expect(productionConfigProblems({ ...BUILD, REDIS_URL: 'redis://localhost:6379' })).toEqual([]);
    });

    it('only the build phase is exempt: the running server is still refused', () => {
        for (const phase of [undefined, '', 'phase-production-server', 'phase-development-server', 'phase-export']) {
            expect(isNextProductionBuild({ NEXT_PHASE: phase })).toBe(false);
            expect(productionConfigProblems({ NODE_ENV: 'production', NEXT_PHASE: phase }).join(' ')).toMatch(
                /REDIS_URL is required/,
            );
        }
    });
});

describe('sign-in is social only (owner decision 2026-12-10)', () => {
    const NONE = { GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined };
    const LOOPBACK = { APP_URL: 'http://localhost:3100', NEXTAUTH_URL: 'http://localhost:3100' };

    const P8 = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    it('Apple configured with a key that is not one refuses to start', () => {
        const apple = { ...GOOD, ...NONE, APPLE_CLIENT_ID: 'com.example.web', APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY' };
        expect(productionConfigProblems({ ...apple, APPLE_PRIVATE_KEY: longValue('p8') })).toEqual([expect.stringContaining('APPLE_PRIVATE_KEY is not an EC P-256 private key')]);
    });

    it('any one provider, fully configured, is enough', () => {
        expect(productionConfigProblems({ ...GOOD, ...NONE, MICROSOFT_CLIENT_ID: 'app', MICROSOFT_CLIENT_SECRET: longValue('ms') })).toEqual([]);
        expect(productionConfigProblems({ ...GOOD, ...NONE, APPLE_CLIENT_ID: 'com.example.web', APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY', APPLE_PRIVATE_KEY: P8 })).toEqual([]);
    });

    it('a loopback test server may run on the test sign-in alone, and says so at every start', () => {
        const e = { ...GOOD, ...NONE, ...LOOPBACK, AUTH_TEST_SIGN_IN: '1' };
        expect(productionConfigProblems(e)).toEqual([]);
        expect(productionConfigWarnings(e)).toEqual([expect.stringMatching(/^AUTH_TEST_SIGN_IN=1: the test sign-in is on\./)]);
        // Beside a real provider too, it is said.
        expect(productionConfigWarnings({ ...GOOD, ...LOOPBACK, AUTH_TEST_SIGN_IN: '1' })).toHaveLength(1);
        expect(productionConfigWarnings(GOOD)).toEqual([]);
    });

    it('the flag set to 0 is off: a real host starts, and no provider is still refused', () => {
        expect(productionConfigProblems({ ...GOOD, AUTH_TEST_SIGN_IN: '0' })).toEqual([]);
        expect(productionConfigProblems({ ...GOOD, ...NONE, ...LOOPBACK, AUTH_TEST_SIGN_IN: '0' }).join(' ')).toMatch(/No sign-in provider is configured/);
    });

    it('development starts with nothing configured', () => {
        expect(productionConfigProblems({ NODE_ENV: 'development' })).toEqual([]);
    });
});
