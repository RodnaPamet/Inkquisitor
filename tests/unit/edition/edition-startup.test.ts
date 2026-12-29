/**
 * What each edition refuses to start with (10.3, D70), by name and rule and never by value, whatever NODE_ENV says:
 * the web server, the worker and the exporter all ask. The hosted service's own rules are
 * tests/unit/platform/startup-checks.test.ts.
 */
import { DEV_FALLBACK_AUTH_SECRET } from '@/lib/auth/auth-constants';
import { SOCIAL_PROVIDER_VARIABLES } from '@/lib/auth/social-providers';
import { DEV_FALLBACK_DATA_ENCRYPTION_KEY } from '@/lib/security/encryption-constants';
import { editionConfigProblems, enforceExporterConfig, enforceProductionConfig, productionConfigProblems, productionConfigWarnings, startupProblems, toolHostConfigProblems, enforceToolHostConfig, type EnvRecord } from '@/lib/startup-checks';
import { judgeGate, LAUNCH_GATES } from '@/lib/launch/checklist';
import { serverEnvRefusals } from '@/env-schema';
import { parseLaunchRecord } from '@/lib/launch/record';
import { fullRecord, passingEnv, passingRepo, TEST_OWNER, TODAY } from '../../helpers/launch';
import { DEFAULT_LOCAL_PORT, localEnvironment, localPort } from '../../../scripts/local-environment';

// Assembled at run time: a secret-shaped literal in the tree trips the scanners.
const longValue = (seed: string) => `${seed}-`.repeat(8);

/** The local edition as a person's own computer runs it: no provider, no model key, no scanner. */
const LOCAL: EnvRecord = {
    NODE_ENV: 'production',
    INKQUISITOR_EDITION: 'local',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/ink',
    REDIS_URL: 'redis://:pw@localhost:6379',
    FILE_STORAGE_ROOT: '/home/somebody/inkquisitor',
    APP_URL: 'http://localhost:4100',
    NEXTAUTH_URL: 'http://localhost:4100',
    AUTH_SECRET: longValue('auth'),
    DATA_ENCRYPTION_KEY: longValue('kek'),
};
const ONLINE: EnvRecord = {
    ...LOCAL,
    INKQUISITOR_EDITION: undefined,
    CLAMAV_HOST: 'clamav:3310',
    APP_URL: 'https://app.example',
    NEXTAUTH_URL: 'https://app.example',
    ANTHROPIC_API_KEY: longValue('key'),
    AI_RETENTION_MODE: 'zdr',
    GOOGLE_CLIENT_ID: 'id.apps.example',
    GOOGLE_CLIENT_SECRET: longValue('google'),
};
const ENVIRONMENTS = ['production', 'development', 'test', undefined];

describe('the local edition starts', () => {
    it.each(ENVIRONMENTS)('with no provider, no model key, no retention mode and no scanner (NODE_ENV %s)', (NODE_ENV) => {
        expect(startupProblems({ ...LOCAL, NODE_ENV })).toEqual([]);
    });

    it('and the env schema takes the same environment', () => {
        expect(serverEnvRefusals(LOCAL)).toEqual([]);
    });

    it('in its test lane with the stubbed model and the test sign-in, saying so', () => {
        const lane = { ...LOCAL, INKQUISITOR_LOCAL_TEST_LANE: '1', AI_MODEL_STUB: '1', AUTH_TEST_SIGN_IN: '1' };
        expect(startupProblems(lane)).toEqual([]);
        expect(productionConfigWarnings(lane).join('\n')).toMatch(/AI_MODEL_STUB=1[\s\S]*AUTH_TEST_SIGN_IN=1[\s\S]*STRUCTURAL/);
    });

    it('`next build` is no running process: it is asked nothing', () => {
        expect(startupProblems({ NODE_ENV: 'production', NEXT_PHASE: 'phase-production-build', INKQUISITOR_EDITION: 'local' })).toEqual([]);
    });
});

describe('the local edition refuses, whatever NODE_ENV says', () => {
    const cases: ReadonlyArray<readonly [string, Record<string, string | undefined>, RegExp]> = [
        ...Object.values(SOCIAL_PROVIDER_VARIABLES).flat().map((name) => [name, { [name]: 'planted-value' }, new RegExp(`^${name} is refused in the local edition`)] as const),
        ['a Stripe key', { STRIPE_SECRET_KEY: 'planted-value' }, /^STRIPE_SECRET_KEY is refused/],
        ['a mail server', { SMTP_HOST: 'planted-value' }, /^SMTP_HOST is refused/],
        ['Upstash', { UPSTASH_REDIS_REST_URL: 'planted-value', UPSTASH_REDIS_REST_TOKEN: 'planted-value' }, /^UPSTASH_REDIS_REST_TOKEN is refused/],
        ['any other Upstash variable', { UPSTASH_VECTOR_URL: 'planted-value' }, /^UPSTASH_VECTOR_URL is refused/],
        ['a trusted proxy', { TRUSTED_PROXY_HOPS: '1' }, /^TRUSTED_PROXY_HOPS must be 0/],
        ['the test sign-in outside the lane', { AUTH_TEST_SIGN_IN: '1' }, /^AUTH_TEST_SIGN_IN=1 .*test lane/],
        ['the stubbed model outside the lane', { AI_MODEL_STUB: '1' }, /^AI_MODEL_STUB=1 .*test lane/],
        ['the test lane in a packaged build', { INKQUISITOR_LOCAL_TEST_LANE: '1', INKQUISITOR_PACKAGED: '1' }, /^INKQUISITOR_LOCAL_TEST_LANE=1 is refused in a packaged build/],
        ['a lane that is not 0 or 1', { INKQUISITOR_LOCAL_TEST_LANE: 'planted-value' }, /^INKQUISITOR_LOCAL_TEST_LANE must be 0 or 1/],
        ['a package mark that is not 0 or 1', { INKQUISITOR_PACKAGED: 'planted-value' }, /^INKQUISITOR_PACKAGED must be 0 or 1/],
        ['no AUTH_SECRET', { AUTH_SECRET: undefined }, /^AUTH_SECRET is required/],
        ['the published AUTH_SECRET', { AUTH_SECRET: DEV_FALLBACK_AUTH_SECRET }, /^AUTH_SECRET is the documented development fallback/],
        ['no data key', { DATA_ENCRYPTION_KEY: undefined }, /^DATA_ENCRYPTION_KEY is required/],
        ['the published data key', { DATA_ENCRYPTION_KEY: DEV_FALLBACK_DATA_ENCRYPTION_KEY }, /^DATA_ENCRYPTION_KEY is the documented development fallback/],
        ['no Redis (until 11.2)', { REDIS_URL: undefined }, /^REDIS_URL is required/],
    ];
    it.each(cases)('%s', (_name, over, expected) => {
        for (const NODE_ENV of ENVIRONMENTS) {
            const problems = startupProblems({ ...LOCAL, NODE_ENV, ...over });
            expect(problems.filter((p) => expected.test(p))).toHaveLength(1);
            expect(problems.join('\n')).not.toContain('planted-value');
        }
    });

    it.each(['https://localhost:4100', 'http://localhost', 'http://127.0.0.1:4100', 'http://[::1]:4100', 'http://app.example:4100', 'http://localhost:4100/app', 'http://localhost.example:4100', 'http://user@localhost:4100', '', undefined])(
        'an address that is not http://localhost:<port>: %j',
        (url) => {
            for (const name of ['APP_URL', 'NEXTAUTH_URL']) {
                expect(editionConfigProblems({ ...LOCAL, [name]: url }).map((p) => p.split(' ')[0])).toEqual([name]);
            }
        },
    );

    it('says each thing once, though two sets of rules find it', () => {
        const problems = startupProblems({ ...LOCAL, AI_MODEL_STUB: '1', AUTH_TEST_SIGN_IN: '1', AUTH_SECRET: undefined, REDIS_URL: undefined });
        expect(problems.map((p) => p.split(/[ =]/)[0]).sort()).toEqual(['AI_MODEL_STUB', 'AUTH_SECRET', 'AUTH_TEST_SIGN_IN', 'REDIS_URL']);
    });
});

describe('the online edition', () => {
    it('starts as it did, and adds no rule outside production', () => {
        expect(startupProblems(ONLINE)).toEqual([]);
        expect(startupProblems({ ...ONLINE, INKQUISITOR_EDITION: 'online' })).toEqual([]);
        expect(startupProblems({ NODE_ENV: 'development' })).toEqual([]);
        expect(startupProblems({})).toEqual([]);
        // the hosted service still needs what the local edition does not
        for (const [name, over] of Object.entries({ ANTHROPIC_API_KEY: { AI_RETENTION_MODE: undefined }, CLAMAV_HOST: {}, GOOGLE_CLIENT_ID: { GOOGLE_CLIENT_SECRET: undefined } })) {
            expect(productionConfigProblems({ ...ONLINE, ...over, [name]: undefined })).toHaveLength(1);
        }
    });

    it.each(['INKQUISITOR_LOCAL_TEST_LANE', 'INKQUISITOR_PACKAGED'])('refuses %s, whatever its value and NODE_ENV', (name) => {
        for (const NODE_ENV of ENVIRONMENTS) for (const value of ['1', '0']) {
            expect(startupProblems({ ...ONLINE, NODE_ENV, [name]: value })).toEqual([expect.stringMatching(new RegExp(`^${name} belongs to the local edition`))]);
        }
    });
});

describe('a value that names no edition', () => {
    it('is the one refusal, whatever NODE_ENV says, and is never repeated', () => {
        for (const NODE_ENV of ENVIRONMENTS) {
            const e = { NODE_ENV, INKQUISITOR_EDITION: 'planted-value' };
            expect(startupProblems(e)).toEqual(['INKQUISITOR_EDITION must be online or local, or unset (online).']);
            expect(productionConfigWarnings(e)).toEqual([]);
        }
    });
});

describe('every process asks', () => {
    const run = (enforce: (e: EnvRecord, report: (l: string) => void, exit: (c: number) => void) => void, e: EnvRecord) => {
        const lines: string[] = [];
        const codes: number[] = [];
        enforce(e, (l) => lines.push(l), (c) => codes.push(c));
        return { lines, codes };
    };
    const PROCESSES = {
        'the web server and the worker': enforceProductionConfig,
        'the exporter': (e: EnvRecord, report: (l: string) => void, exit: (c: number) => void) => enforceExporterConfig(e, () => ({ ok: true }), report, exit),
    };

    it.each(Object.entries(PROCESSES))('%s exits 1 on the edition’s rules, development included', (_name, enforce) => {
        for (const e of [
            { NODE_ENV: 'development', INKQUISITOR_EDITION: 'nonsense' },
            { NODE_ENV: 'development', INKQUISITOR_LOCAL_TEST_LANE: '1' },
            { ...LOCAL, NODE_ENV: 'development', SMTP_HOST: 'mail.example' },
            { ...LOCAL, NODE_ENV: 'development', INKQUISITOR_LOCAL_TEST_LANE: '1', INKQUISITOR_PACKAGED: '1' },
        ]) {
            const { lines, codes } = run(enforce, e);
            expect(codes).toEqual([1]);
            expect(lines).toEqual([expect.stringMatching(/^\[startup\] FATAL: /)]);
        }
        expect(run(enforce, { NODE_ENV: 'development' })).toEqual({ lines: [], codes: [] });
        expect(run(enforce, { ...LOCAL, NODE_ENV: 'development' })).toEqual({ lines: [], codes: [] });
    });
});

describe('the launch checklist', () => {
    const judge = (env: Record<string, string | undefined>) =>
        judgeGate(LAUNCH_GATES.find((g) => g.id === 'production-starts')!, {
            today: TODAY,
            env,
            repo: passingRepo(),
            record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER),
            repoPathCommitted: () => true,
        });

    it('fails production-starts for a hosted deployment set to the local edition, or to none', () => {
        expect(judge(passingEnv()).status).toBe('PASS');
        expect(judge({ ...passingEnv(), INKQUISITOR_EDITION: 'online' }).status).toBe('PASS');
        expect(judge({ ...passingEnv(), INKQUISITOR_EDITION: 'local' })).toMatchObject({ status: 'FAIL', reasons: [{ code: 'EDITION_NOT_HOSTED' }] });
        // …even one the local edition would start with
        expect(judge(LOCAL)).toMatchObject({ status: 'FAIL', reasons: [{ code: 'EDITION_NOT_HOSTED' }] });
        expect(judge({ ...passingEnv(), INKQUISITOR_EDITION: 'nonsense' })).toMatchObject({ status: 'FAIL', reasons: [{ code: 'STARTUP_REFUSED', detail: expect.stringContaining('INKQUISITOR_EDITION') }] });
        expect(judge({ ...passingEnv(), INKQUISITOR_LOCAL_TEST_LANE: '1' })).toMatchObject({ status: 'FAIL', reasons: [{ code: 'STARTUP_REFUSED', detail: expect.stringContaining('INKQUISITOR_LOCAL_TEST_LANE') }] });
    });
});

describe('npm run local', () => {
    const secrets = { AUTH_SECRET: longValue('auth'), DATA_ENCRYPTION_KEY: longValue('kek') };

    it('makes an environment the local edition starts with, from the two secrets and a database', () => {
        const e = localEnvironment({ ...secrets, DATABASE_URL: LOCAL.DATABASE_URL }, DEFAULT_LOCAL_PORT);
        expect(startupProblems(e)).toEqual([]);
        expect(serverEnvRefusals(e)).toEqual([]);
        expect(e).toMatchObject({ APP_URL: 'http://localhost:3000', NEXTAUTH_URL: 'http://localhost:3000', TRUSTED_PROXY_HOPS: '0', EMAILS: 'off' });
    });

    it('overrides the addresses a hosted set-up left in the shell, and leaves a provider for the start-up check to name', () => {
        const e = localEnvironment({ ...secrets, APP_URL: 'https://app.example', TRUSTED_PROXY_HOPS: '2', GOOGLE_CLIENT_ID: 'id' }, 4100);
        expect(e.APP_URL).toBe('http://localhost:4100');
        expect(startupProblems(e)).toEqual([expect.stringMatching(/^GOOGLE_CLIENT_ID is refused/)]);
        // no secret of its own making: rows sealed under a key made up at each start could never be read again
        expect(startupProblems(localEnvironment({}, 4100)).map((p) => p.split(' ')[0])).toEqual(['AUTH_SECRET', 'DATA_ENCRYPTION_KEY']);
    });

    it('takes PORT, and nothing that is not one', () => {
        expect(localPort({})).toBe(DEFAULT_LOCAL_PORT);
        expect(localPort({ PORT: '4100' })).toBe(4100);
        for (const PORT of ['0', '65536', 'x', '-1', '80.5']) expect(localPort({ PORT })).toBeNull();
    });
});

describe('the tool host (Phase 13.2)', () => {
    const LANE: EnvRecord = { ...LOCAL, INKQUISITOR_LOCAL_TEST_LANE: '1' };
    it.each([
        ['the test lane of the local edition', LANE, []],
        ['a person’s own copy, until the tools are released', LOCAL, ['not released']],
        ['the lane with games switched off', { ...LANE, GAME: 'off' }, ['not released']],
        ['the hosted service', ONLINE, ['local edition only', 'not released']],
        ['a hosted test server', { ...ONLINE, NODE_ENV: 'development', APP_URL: 'http://localhost:3000', NEXTAUTH_URL: 'http://localhost:3000' }, ['local edition only', 'not released']],
        ['no folder of its own', { ...LANE, FILE_STORAGE_ROOT: ' ' }, ['FILE_STORAGE_ROOT is required by the tool host']],
    ] as Array<[string, EnvRecord, string[]]>)('%s', (_what, e, named) => {
        expect(toolHostConfigProblems(e)).toEqual(named.map((n) => expect.stringContaining(n)));
        const lines: string[] = [];
        const codes: number[] = [];
        enforceToolHostConfig(e, (l) => lines.push(l), (c) => codes.push(c));
        expect(codes).toEqual(named.length > 0 ? [1] : []);
        for (const n of named) expect(lines.join('\n')).toContain(n);
    });
});
