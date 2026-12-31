/**
 * The launch checklist's judges (src/lib/launch/checklist.ts): with everything recorded, configured and evaluated
 * every gate passes; each test breaks one thing and sees its gate fail, by its reason.
 */
import { readFileSync } from 'node:fs';
import { REPO_ROOT } from '../../helpers/repo-files';
import { fullRecord, passingEnv, passingRepo, TEST_OWNER, TODAY } from '../../helpers/launch';
import {
    judgeGate,
    LAUNCH_GATES,
    PRODUCTION_EMBEDDING_REVISION,
    REASON_TEXT,
    runChecklist,
    type ChecklistInputs,
    type GateResult,
    type RepoFacts,
    EXPORTER_IMAGE_ENV,
} from '@/lib/launch/checklist';
import { parseLaunchRecord, RECORD_GATE_IDS } from '@/lib/launch/record';
import { repoPathCommittedAt } from '@/lib/launch/repo-facts';
import { configuredSocialProviders, socialProviderConfigProblems } from '@/lib/auth/social-providers';
import { retentionMode } from '@/lib/ai/config';
import { billingConfigProblems, billingMode } from '@/lib/billing/billing-config';
import { serverEnvRefusals, serverEnvSchema } from '@/env-schema';
import { codeOf } from '../../helpers/source-blocks';
import { ONLINE } from '../../helpers/edition';

function inputs(over: Partial<ChecklistInputs> & { recordRaw?: unknown } = {}): ChecklistInputs {
    const { recordRaw, ...rest } = over;
    return {
        today: TODAY,
        env: passingEnv(),
        repo: passingRepo(),
        record: parseLaunchRecord(recordRaw ?? fullRecord(), TODAY, TEST_OWNER),
        repoPathCommitted: repoPathCommittedAt(REPO_ROOT),
        ...rest,
    };
}

function gate(id: string, i: ChecklistInputs = inputs()): GateResult {
    const g = LAUNCH_GATES.find((x) => x.id === id);
    if (!g) throw new Error(`no gate ${id}`);
    return judgeGate(g, i);
}

const codes = (r: GateResult) => r.reasons.map((x) => x.code);
const env = (over: Record<string, string | undefined>) => ({ ...passingEnv(), ...over });

describe('the gate list', () => {
    it('every gate id is unique, and every gate the record file can hold is a RECORD gate here', () => {
        const ids = LAUNCH_GATES.map((g) => g.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(LAUNCH_GATES.filter((g) => g.kind === 'RECORD').map((g) => g.id).sort()).toEqual([...RECORD_GATE_IDS].sort());
    });

    it('every reason is worded', () => {
        for (const text of Object.values(REASON_TEXT)) expect(text.length).toBeGreaterThan(10);
    });

    it('with everything done, every gate passes and the checklist is ready', () => {
        const { results, ready } = runChecklist(inputs());
        expect(results.filter((r) => r.status !== 'PASS').map((r) => [r.id, r.reasons])).toEqual([]);
        expect(ready).toBe(true);
    });
});

describe('RECORD gates', () => {
    it('an empty record fails every RECORD gate (NOT RECORDED), and the checklist is not ready', () => {
        const { results, ready } = runChecklist(inputs({ recordRaw: { format: 'inkquisitor-launch-record/1', gates: {} } }));
        const record = results.filter((r) => r.kind === 'RECORD');
        expect(record).toHaveLength(RECORD_GATE_IDS.length);
        expect(record.every((r) => r.status === 'NOT_RECORDED')).toBe(true);
        expect(ready).toBe(false);
    });

    it('a record file that cannot be trusted fails every RECORD gate', () => {
        const raw = fullRecord();
        (raw.gates as Record<string, unknown>)['made-up'] = {};
        const { results } = runChecklist(inputs({ recordRaw: raw }));
        expect(results.filter((r) => r.kind === 'RECORD').every((r) => r.status === 'FAIL' && codes(r)[0] === 'RECORD_FILE_INVALID')).toBe(true);
    });

    it('an invalid entry fails its gate RECORD_INVALID, naming the field', () => {
        const raw = fullRecord();
        (raw.gates as Record<string, Record<string, unknown>>)['status-page'].url = 'http://status.example.test';
        const r = gate('status-page', inputs({ recordRaw: raw }));
        expect(r.status).toBe('FAIL');
        expect(r.reasons).toEqual([{ code: 'RECORD_INVALID', detail: expect.stringMatching(/^url: /) }]);
    });

    it('repository evidence that does not exist fails EVIDENCE_MISSING', () => {
        const raw = fullRecord();
        (raw.gates as Record<string, Record<string, unknown>>)['release-procedure'].releaseProcedure = 'docs/release-procedure.md';
        expect(gate('release-procedure', inputs({ recordRaw: raw })).reasons).toEqual([{ code: 'EVIDENCE_MISSING', detail: 'docs/release-procedure.md' }]);
        // a directory is not evidence, nor is a path git ignores
        for (const p of ['docs', 'node_modules/next/package.json']) {
            (raw.gates as Record<string, Record<string, unknown>>)['release-procedure'].releaseProcedure = p;
            expect(gate('release-procedure', inputs({ recordRaw: raw })).reasons).toEqual([{ code: 'EVIDENCE_MISSING', detail: p }]);
        }
    });

    it('a record older than its gate allows fails STALE', () => {
        const raw = fullRecord();
        (raw.gates as Record<string, Record<string, unknown>>)['injection-redteam'].latestRunAt = '2026-12-01';
        expect(codes(gate('injection-redteam', inputs({ recordRaw: raw })))).toEqual(['STALE']);
    });

    it('a pen test with a medium finding still open fails', () => {
        const raw = fullRecord();
        (raw.gates as Record<string, Record<string, unknown>>)['pen-test'].mediumOpen = 1;
        expect(codes(gate('pen-test', inputs({ recordRaw: raw })))).toEqual(['PEN_TEST_FINDINGS_OPEN']);
    });

    it('the DAST and scans record goes stale after 30 days (D45)', () => {
        const at = (recordedAt: string) => {
            const raw = fullRecord();
            (raw.gates as Record<string, Record<string, unknown>>)['dast-and-scans'].recordedAt = recordedAt;
            return codes(gate('dast-and-scans', inputs({ recordRaw: raw })));
        };
        expect(at('2026-11-10')).toEqual([]);
        expect(at('2026-11-09')).toEqual(['STALE']);
    });

    it('the owner\'s test replaces the author trial, the closed beta and the output review (D45)', () => {
        const ids = LAUNCH_GATES.map((g) => g.id);
        expect(ids).toContain('owner-test');
        for (const gone of ['author-trial', 'closed-beta', 'output-review']) expect(ids).not.toContain(gone);
        expect(ids).toContain('trademark-review');
        expect(LAUNCH_GATES.find((g) => g.id === 'owner-test')!.kind).toBe('RECORD');
    });

    it('a record signed by anybody but the owner fails its gate (D45)', () => {
        const raw = fullRecord();
        (raw.gates as Record<string, Record<string, unknown>>)['owner-test'].recordedBy = 'B. Somebody';
        expect(codes(gate('owner-test', inputs({ recordRaw: raw })))).toEqual(['RECORD_INVALID']);
    });

    it('a red-team run that failed fails', () => {
        const raw = fullRecord();
        (raw.gates as Record<string, Record<string, unknown>>)['injection-redteam'].latestRunPassed = false;
        expect(codes(gate('injection-redteam', inputs({ recordRaw: raw })))).toEqual(['REDTEAM_LATEST_RUN_FAILED']);
    });

    it('vectors rebuilt under another revision fail', () => {
        const raw = fullRecord();
        (raw.gates as Record<string, Record<string, unknown>>)['embeddings-switch'].revision = 'BAAI/bge-small-en-v1.5:d384:p00000000';
        expect(codes(gate('embeddings-switch', inputs({ recordRaw: raw })))).toEqual(['EMBEDDING_REVISION_NOT_PRODUCTION']);
    });

    it('every provider the env file configures must be verified live; without the env file it cannot pass', () => {
        expect(gate('sign-in-providers-live', inputs({ env: env({ MICROSOFT_CLIENT_ID: 'm', MICROSOFT_CLIENT_SECRET: 's' }) })).reasons).toEqual([
            { code: 'PROVIDER_NOT_VERIFIED', detail: 'azure-ad' },
        ]);
        const unchecked = gate('sign-in-providers-live', inputs({ env: null }));
        expect([unchecked.status, codes(unchecked)]).toEqual(['NOT_CHECKED', ['PROVIDERS_NEED_ENV']]);
        // anything else wrong with the record still FAILS without the env file
        const raw = fullRecord();
        (raw.gates as Record<string, Record<string, unknown>>)['sign-in-providers-live'].recordedAt = '2027-01-01';
        expect(gate('sign-in-providers-live', inputs({ env: null, recordRaw: raw })).status).toBe('FAIL');
    });
});

describe('CONFIG gates', () => {
    it('without an env file every CONFIG gate is NOT CHECKED, and the checklist is not ready', () => {
        const { results, ready } = runChecklist(inputs({ env: null }));
        const config = results.filter((r) => r.kind === 'CONFIG');
        expect(config.length).toBeGreaterThan(0);
        expect(config.every((r) => r.status === 'NOT_CHECKED')).toBe(true);
        expect(ready).toBe(false);
    });

    it('the production safety switches: unset or the safe value passes; off fails by name; an undeclared value fails', () => {
        const cases: Array<[string, string, string, string]> = [
            ['rate-limits-on', 'RATE_LIMIT_ENABLED', '0', 'RATE_LIMITS_OFF'],
            ['av-scan-strict', 'AV_SCAN_MODE', 'permissive', 'AV_SCAN_NOT_STRICT'],
            ['av-scan-strict', 'AV_SCAN_MODE', 'disabled', 'AV_SCAN_NOT_STRICT'],
            ['emails-on', 'EMAILS', 'off', 'EMAILS_OFF'],
            ['prose-checks-on', 'PROSE_CHECKS', 'off', 'PROSE_CHECKS_OFF'],
        ];
        for (const [id, name, off, code] of cases) {
            expect([id, codes(gate(id, inputs({ env: env({ [name]: undefined }) })))]).toEqual([id, []]);
            expect([id, codes(gate(id, inputs({ env: env({ [name]: off }) })))]).toEqual([id, [code]]);
            expect([id, codes(gate(id, inputs({ env: env({ [name]: 'yes' }) })))]).toEqual([id, ['SWITCH_INVALID']]);
        }
        expect(codes(gate('rate-limits-on', inputs({ env: env({ RATE_LIMIT_ENABLED: '1' }) })))).toEqual([]);
        expect(codes(gate('av-scan-strict', inputs({ env: env({ AV_SCAN_MODE: 'strict' }) })))).toEqual([]);
    });

    it('mail leaves the process and errors are reported', () => {
        expect(codes(gate('emails-on', inputs({ env: env({ SMTP_HOST: undefined }) })))).toEqual(['SMTP_HOST_MISSING']);
        expect(codes(gate('error-reporting', inputs({ env: env({ SENTRY_DSN: undefined }) })))).toEqual(['SENTRY_DSN_MISSING']);
        expect(codes(gate('error-reporting', inputs({ env: env({ SENTRY_DSN: 'not a url' }) })))).toEqual(['SENTRY_DSN_MISSING']);
    });

    it('the exporter is judged over its image\'s own settings, which match deploy/exporter/Dockerfile', () => {
        expect(codes(gate('exporter-starts', inputs()))).toEqual([]);
        expect(codes(gate('exporter-starts', inputs({ env: env({ EXPORT_SANDBOX: 'off' }) })))).toEqual(['EXPORTER_REFUSED']);
        expect(codes(gate('exporter-starts', inputs({ env: env({ EPUBCHECK_JAR: '' }) })))).toEqual(['EXPORTER_REFUSED']);
        const dockerfile = readFileSync(`${REPO_ROOT}/deploy/exporter/Dockerfile`, 'utf8');
        const runner = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));
        const declared = Object.fromEntries([...runner.matchAll(/^ENV ([A-Z_]+)=(\S+)$/gm)].map((m) => [m[1], m[2]]));
        expect(EXPORTER_IMAGE_ENV).toEqual(declared);
    });

    it('zero retention: standard-beta fails, the 2.1 flag alone fails, unset fails, zdr passes', () => {
        expect(codes(gate('zero-retention', inputs({ env: env({ AI_RETENTION_MODE: 'standard-beta' }) })))).toEqual(['RETENTION_STANDARD_BETA']);
        expect(codes(gate('zero-retention', inputs({ env: env({ AI_RETENTION_MODE: undefined, ANTHROPIC_ZDR_CONFIRMED: '1' }) })))).toEqual(['RETENTION_LEGACY_SPELLING']);
        expect(codes(gate('zero-retention', inputs({ env: env({ AI_RETENTION_MODE: undefined }) })))).toEqual(['RETENTION_MODE_UNSET']);
        expect(codes(gate('zero-retention', inputs({ env: env({ AI_RETENTION_MODE: 'ZDR' }) })))).toEqual(['RETENTION_MODE_INVALID']);
        expect(gate('zero-retention').status).toBe('PASS');
    });

    it('agrees with the product\'s own retention reading: a pass is always retentionMode zdr', () => {
        for (const e of [{ AI_RETENTION_MODE: 'zdr' }, { AI_RETENTION_MODE: 'standard-beta' }, { AI_RETENTION_MODE: undefined, ANTHROPIC_ZDR_CONFIRMED: '1' }, { AI_RETENTION_MODE: 'other' }]) {
            const r = gate('zero-retention', inputs({ env: env(e) }));
            if (r.status === 'PASS') expect(retentionMode(env(e))).toBe('zdr');
        }
    });

    it.each([
        ['ai-on', { AI_DISABLED: '1' }, 'AI_KILL_SWITCH_SET'],
        ['ai-on', { ANTHROPIC_API_KEY: undefined }, 'PROVIDER_KEY_MISSING'],
        ['no-model-stub', { AI_MODEL_STUB: '1' }, 'MODEL_STUB_SET'],
        ['no-test-sign-in', { AUTH_TEST_SIGN_IN: '1' }, 'TEST_SIGN_IN_SET'],
        ['export-sandbox-on', { EXPORT_SANDBOX: 'off' }, 'EXPORT_SANDBOX_OFF'],
        ['prose-review-off', { PROSE_REVIEW: 'on' }, 'PROSE_REVIEW_ON'],
        ['game-off', { GAME: 'on' }, 'GAME_ON'],
        ['game-off', { GAME: 'yes' }, 'GAME_INVALID'],
        ['patterns-off', { PATTERNS: 'on' }, 'PATTERNS_ON'],
        ['patterns-off', { PATTERNS: 'yes' }, 'PATTERNS_INVALID'],
        ['billing-live', { STRIPE_SECRET_KEY: undefined }, 'BILLING_SELF_HOSTED'],
        ['billing-live', { STRIPE_SECRET_KEY: ['sk', 'test', 'launchtestkey0001'].join('_') }, 'STRIPE_TEST_KEY'],
        ['billing-live', { STRIPE_PRICE_PRO: undefined }, 'BILLING_INCOMPLETE'],
        ['secrets', { DATA_ENCRYPTION_KEY: 'short' }, 'DATA_ENCRYPTION_KEY_WEAK'],
        ['secrets', { AUTH_SECRET: undefined }, 'AUTH_SECRET_WEAK'],
        ['embeddings-production', { EMBEDDING_PROVIDER: undefined }, 'EMBEDDINGS_NOT_TEI'],
        ['embeddings-production', { EMBEDDING_TEI_BASE_URL: 'https://8.8.8.8:8080' }, 'EMBEDDINGS_TEI_INVALID'],
        ['embeddings-production', { DEDUPE_COSINE_THRESHOLDS: undefined }, 'DEDUPE_THRESHOLDS_UNCALIBRATED'],
        ['public-urls', { APP_URL: 'http://app.example.test' }, 'APP_URL_NOT_HTTPS'],
        ['public-urls', { NEXTAUTH_URL: 'https://localhost:3000' }, 'NEXTAUTH_URL_LOOPBACK'],
        ['public-urls', { NEXTAUTH_URL: 'https://auth.example.test' }, 'NEXTAUTH_URL_OTHER_ORIGIN'],
        ['production-starts', { REDIS_URL: undefined }, 'STARTUP_REFUSED'],
        ['production-starts', { NODE_ENV: 'development' }, 'NODE_ENV_NOT_PRODUCTION'],
    ])('%s fails when %j: %s', (id, over, code) => {
        const r = gate(id, inputs({ env: env(over) }));
        expect(r.status).toBe('FAIL');
        expect(codes(r)).toContain(code);
    });

    describe('production-starts judges the env schema every process validates at load (A-93)', () => {
        // Values the start-up checks do not read but src/env.ts's schema refuses: each would stop web, worker and exporter.
        const refused: Array<[string, string]> = [
            ['OPERATOR_WORKSPACE_ID', 'my-workspace'],
            ['GITHUB_OPERATIONS_TOKEN', 'ghp_x'],
            ['SMTP_PORT', 'twenty-five'],
            ['TRUSTED_PROXY_HOPS', '11'],
            ['LOG_LEVEL', 'loud'],
            ['ANTHROPIC_WORKSPACE_ID', 'not a workspace id'],
        ];
        it.each(refused)('%s=%j fails, naming the variable and never its value', (name, value) => {
            const r = gate('production-starts', inputs({ env: env({ [name]: value }) }));
            expect(r.status).toBe('FAIL');
            expect(r.reasons).toEqual([{ code: 'STARTUP_REFUSED', detail: expect.stringContaining(name) }]);
            expect(JSON.stringify(r.reasons)).not.toContain(value);
        });

        it('reads an empty value as unset, as t3-env does, and names a variable the start-up checks named only once', () => {
            expect(codes(gate('production-starts', inputs({ env: env({ OPERATOR_WORKSPACE_ID: '', SMTP_PORT: '' }) })))).toEqual([]);
            expect(serverEnvRefusals({ ...passingEnv(), REDIS_URL: undefined })).toContain('REDIS_URL');
            const r = gate('production-starts', inputs({ env: env({ REDIS_URL: undefined }) }));
            expect(r.reasons.filter((x) => /REDIS_URL/.test(x.detail ?? ''))).toHaveLength(1);
        });

        it('the schema the gate reads is the one src/env.ts validates, with every variable wired', () => {
            const envSource = codeOf(readFileSync(`${REPO_ROOT}/src/env.ts`, 'utf8'));
            expect(envSource).toMatch(/\bserver:\s*serverEnvSchema\(process\.env\),/);
            const block = /runtimeEnv:\s*\{([^}]*)\}/.exec(envSource)![1];
            const wired = [...block.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*:/gm)].map((m) => m[1]).sort();
            expect(Object.keys(serverEnvSchema({})).sort()).toEqual(wired);
        });

        it('the schema\'s production rules judge the environment handed to them, not this process\'s', () => {
            expect(process.env.NODE_ENV).not.toBe('production');
            expect(serverEnvRefusals({ ...passingEnv(), AUTH_SECRET: 'short' })).toContain('AUTH_SECRET');
            expect(serverEnvRefusals({ ...passingEnv(), NODE_ENV: 'development', AUTH_SECRET: 'short' })).not.toContain('AUTH_SECRET');
            expect(serverEnvRefusals(passingEnv())).toEqual([]);
        });
    });

    it('the BAAI model in TEI is not the production model (7.4 switches it)', () => {
        const r = gate('embeddings-production', inputs({ env: env({ EMBEDDING_TEI_MODEL: 'BAAI/bge-small-en-v1.5', EMBEDDING_TEI_DIMENSIONS: '384', EMBEDDING_TEI_QUERY_PREFIX: undefined, EMBEDDING_TEI_PASSAGE_PREFIX: undefined }) }));
        expect(codes(r)).toEqual(['EMBEDDINGS_NOT_PRODUCTION_MODEL', 'DEDUPE_THRESHOLDS_UNCALIBRATED']);
        expect(PRODUCTION_EMBEDDING_REVISION).toMatch(/^nomic-ai\/nomic-embed-text-v1\.5:d768:p[0-9a-f]{8}$/);
    });

    describe('the sign-in gate agrees with the start-up check (src/lib/auth/social-providers.ts)', () => {
        const cases: Array<Record<string, string | undefined>> = [
            {},
            { GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined },
            { GOOGLE_CLIENT_SECRET: undefined },
            { MICROSOFT_CLIENT_ID: 'm' },
            { MICROSOFT_CLIENT_ID: 'm', MICROSOFT_CLIENT_SECRET: 's' },
            { GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined, APPLE_CLIENT_ID: 'a', APPLE_TEAM_ID: 't', APPLE_KEY_ID: 'k', APPLE_PRIVATE_KEY: 'not a key' },
        ];
        it.each(cases.map((c) => [JSON.stringify(c), c]))('%s', (_label, over) => {
            const e = env(over);
            const pass = gate('sign-in-providers', inputs({ env: e })).status === 'PASS';
            expect(pass).toBe(socialProviderConfigProblems({ ...ONLINE, ...e, NODE_ENV: 'production', AUTH_TEST_SIGN_IN: undefined }).length === 0);
            if (pass) expect(configuredSocialProviders({ ...ONLINE, ...e }).length).toBeGreaterThan(0);
        });
    });

    it('the billing gate passes only where the start-up check accepts SaaS mode', () => {
        for (const over of [{}, { STRIPE_WEBHOOK_SECRET: undefined }, { STRIPE_PRICE_AUTHOR: 'price_launchPro' }, { STRIPE_SECRET_KEY: 'pk_live_nope' }]) {
            const e = env(over);
            if (gate('billing-live', inputs({ env: e })).status === 'PASS') {
                expect(billingMode(e)).toBe('SAAS');
                expect(billingConfigProblems({ ...e, NODE_ENV: 'production' })).toEqual([]);
            }
        }
    });
});

describe('REPO gates', () => {
    const repo = (over: Partial<RepoFacts>): ChecklistInputs => inputs({ repo: { ...passingRepo(), ...over } });

    it('a pack refused in production fails, naming it and why', () => {
        const r = gate('real-model-records', repo({ packs: { total: 3, refused: [{ name: 'craft-premise', reason: 'STRUCTURAL_RECORD_REFUSED' }] } }));
        expect(r.reasons).toEqual([{ code: 'PACK_NOT_MOUNTABLE', detail: '1 of 3 packs, STRUCTURAL_RECORD_REFUSED: craft-premise' }]);
    });

    it('zero packs, or zero gates, is never a pass', () => {
        expect(codes(gate('real-model-records', repo({ packs: { total: 0, refused: [] } })))).toEqual(['NO_PACKS']);
        expect(codes(gate('real-model-records', repo({ featureGates: [] })))).toEqual(['NO_FEATURE_GATES']);
    });

    it('the deployment gate names each missing file and a compose file it cannot read (7.4)', () => {
        expect(codes(gate('deployment-files', repo({})))).toEqual([]);
        const r = gate('deployment-files', repo({ deployment: { missing: ['deploy/apply.sh'], composeProblem: 'UNSUPPORTED_INTERPOLATION' } }));
        expect(r.reasons).toEqual([
            { code: 'DEPLOY_FILE_MISSING', detail: 'deploy/apply.sh' },
            { code: 'DEPLOY_COMPOSE_UNREADABLE', detail: 'UNSUPPORTED_INTERPOLATION' },
        ]);
    });

    it('a feature gate that reports fails', () => {
        expect(codes(gate('real-model-records', repo({ featureGates: [{ feature: 'reconcile', report: 'no record (STRUCTURAL_RECORD_REFUSED)' }] })))).toEqual(['FEATURE_NOT_EVALUATED']);
    });

    it('a sign-off whose commit git cannot vouch for fails, by what git said', () => {
        expect(codes(gate('trademark-review', repo({ trademarkCommit: { standing: 'NOT_A_COMMIT' } })))).toEqual(['REVIEW_COMMIT_NOT_FOUND']);
        expect(codes(gate('trademark-review', repo({ trademarkCommit: { standing: 'NOT_IN_HISTORY' } })))).toEqual(['REVIEW_COMMIT_NOT_IN_HISTORY']);
        expect(codes(gate('trademark-review', repo({ trademarkCommit: { standing: 'UNANSWERED' } })))).toEqual(['REVIEW_COMMIT_UNANSWERED']);
        const stale = gate('trademark-review', repo({ trademarkCommit: { standing: 'REVIEWED_PATHS_CHANGED', changed: ['messages/en.json'] } }));
        expect(stale.reasons).toEqual([{ code: 'REVIEW_STALE', detail: '1 file(s) changed: messages/en.json' }]);
        expect(REASON_TEXT.REVIEW_STALE).toMatch(/no longer covers what ships/);
    });

    it('the committed trademark brief, as it stands, is not signed off', () => {
        const read = (p: string) => readFileSync(`${REPO_ROOT}/docs/launch-reviews/${p}`, 'utf8');
        expect(codes(gate('trademark-review', repo({ trademarkReview: read('trademark-review.md') })))).toEqual(['REVIEW_NOT_SIGNED_OFF']);
        expect(codes(gate('trademark-review', repo({ trademarkReview: null })))).toEqual(['REVIEW_MISSING']);
    });
});
