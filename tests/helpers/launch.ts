/**
 * Fixtures for the launch checklist's tests (src/lib/launch/): a launch record in which every gate is recorded as
 * done, a production env that passes every CONFIG gate, and repository facts that pass every REPO gate — so a test
 * breaks ONE thing and sees ONE gate fail. Every value that looks like a credential is assembled at run time.
 */
import { LAUNCH_RECORD_FORMAT } from '@/lib/launch/record';
import { PRODUCTION_EMBEDDING, PRODUCTION_EMBEDDING_REVISION, type RepoFacts } from '@/lib/launch/checklist';

export const TODAY = '2026-12-10';

/** A fake value of the right length, assembled at run time (never a literal a secret scan could match). */
export const fakeSecret = (name: string) => ['launch', 'test', name, 'not', 'a', 'secret'].join('-').padEnd(48, '-x');

const common = (evidence = 'https://evidence.example.test/doc') => ({ recordedAt: '2026-12-01', recordedBy: 'A. Owner', evidence });

/** Every RECORD gate, recorded as done. */
export function fullRecord(): { format: string; gates: Record<string, unknown> } {
    return {
        format: LAUNCH_RECORD_FORMAT,
        gates: {
            'pen-test': { ...common(), tester: 'Example Security Ltd', reportDate: '2026-11-20', highFound: 1, mediumFound: 3, highOpen: 0, mediumOpen: 0 },
            'dast-and-scans': { ...common(), dastWorkflow: 'docs/ROADMAP.md', dastAuthenticated: true, dastNightly: true, dependencyScanBlocking: true, containerScanBlocking: true },
            'load-test': { ...common(), ranAt: '2026-11-25', trafficMultiple: 10, concurrentStreams: 200, streamCapacityEnforced: true },
            'abuse-controls': { ...common(), signUpThrottling: true, freeTierCostCeiling: true, providerRefusalsSurfaced: true },
            'billing-edge-cases': { ...common(), failedPayment: true, downgradeOverLimitReadOnly: true, refund: true },
            gdpr: { ...common(), dataExport: true, deletion: true, dpa: 'https://example.test/dpa', recordsOfProcessing: 'docs/your-data.md' },
            'incident-response': { ...common(), runbook: 'docs/backup-restore.md', onCallRota: 'https://example.test/rota' },
            'two-deploy-enum-rule': { ...common('docs/ROADMAP.md'), releaseProcedure: 'docs/ROADMAP.md' },
            staging: { ...common(), mirrorsProduction: true },
            'backup-restore': { ...common(), restoreTestedAt: '2026-11-30', restoredRowsVerified: true },
            alerting: { ...common(), uptimeAlerts: true, errorAlerts: true, testAlertReceivedAt: '2026-11-30' },
            'status-page': { ...common(), url: 'https://status.example.test' },
            'public-pages': {
                ...common(),
                privacyPolicy: 'https://example.test/privacy',
                subProcessors: 'https://example.test/sub-processors',
                terms: 'https://example.test/terms',
                aiUseStatement: 'https://example.test/ai-use',
                privacyStatesNoTraining: true,
                privacyStatesZeroRetention: true,
            },
            'embeddings-switch': { ...common(), revision: PRODUCTION_EMBEDDING_REVISION, vectorsRebuiltAt: '2026-11-15', oldRevisionDeleted: true, thresholdsCalibrated: true, searchP95Ms: 420 },
            'anthropic-evals-run': { ...common(), ranAt: '2026-11-10', workflowRun: 'https://example.test/run/1', recordsPullRequest: 'https://example.test/pull/2' },
            'stripe-live-webhook': { ...common(), verifiedAt: '2026-12-05', liveMode: true, eventTypes: ['checkout.session.completed', 'customer.subscription.deleted'] },
            'sign-in-providers-live': { ...common(), providers: { google: { verifiedAt: '2026-12-05', evidence: 'https://example.test/google' } } },
            'injection-redteam': { ...common(), nightlyEnabled: true, latestRunAt: '2026-12-09', latestRun: 'https://example.test/run/3', latestRunPassed: true },
            'author-trial': {
                ...common(),
                startedAt: '2026-10-01',
                endedAt: '2026-10-08',
                authors: 10,
                frictionPoints: [1, 2, 3, 4, 5].map((n) => ({ summary: `Friction ${n}`, resolution: n % 2 ? { pullRequest: `https://example.test/pull/${n}` } : { answer: 'Kept as it is, because…' } })),
            },
            'closed-beta': {
                ...common(),
                targetAgreedAt: '2026-10-10',
                targetEvidence: 'https://example.test/target',
                startedAt: '2026-10-12',
                endedAt: '2026-11-09',
                authors: 50,
                retentionTarget: { definition: 'Answered a question in week four', percent: 40 },
                retentionMeasuredPercent: 46,
                retentionMet: true,
            },
        },
    };
}

/** A production env that passes every CONFIG gate. */
export function passingEnv(): Record<string, string> {
    const space = PRODUCTION_EMBEDDING;
    return {
        NODE_ENV: 'production',
        DATABASE_URL: `postgresql://app:${fakeSecret('db')}@db.internal:5432/ink`,
        REDIS_URL: `redis://:${fakeSecret('redis')}@redis.internal:6379`,
        STORAGE_PROVIDER: 's3',
        S3_BUCKET: 'launch-test-bucket',
        CLAMAV_HOST: 'clamav.internal',
        AUTH_SECRET: fakeSecret('auth'),
        DATA_ENCRYPTION_KEY: fakeSecret('kek'),
        APP_URL: 'https://app.example.test',
        NEXTAUTH_URL: 'https://app.example.test',
        ANTHROPIC_API_KEY: fakeSecret('model'),
        AI_RETENTION_MODE: 'zdr',
        GOOGLE_CLIENT_ID: 'launch-test.apps.example',
        GOOGLE_CLIENT_SECRET: fakeSecret('google'),
        STRIPE_SECRET_KEY: ['sk', 'live', 'launchtestkey0001'].join('_'),
        STRIPE_WEBHOOK_SECRET: ['whsec', 'launchtestsecret01'].join('_'),
        STRIPE_PRICE_AUTHOR: 'price_launchAuthor',
        STRIPE_PRICE_PRO: 'price_launchPro',
        EMBEDDING_PROVIDER: 'tei',
        EMBEDDING_TEI_BASE_URL: 'http://10.0.0.5:8080',
        EMBEDDING_TEI_MODEL: space.model,
        EMBEDDING_TEI_DIMENSIONS: String(space.dimensions),
        EMBEDDING_TEI_QUERY_PREFIX: space.queryPrefix,
        EMBEDDING_TEI_PASSAGE_PREFIX: space.passagePrefix,
        DEDUPE_COSINE_THRESHOLDS: `${PRODUCTION_EMBEDDING_REVISION}=0.9,0.95`,
    };
}

/** A filled-in output review (both reviewers, one finding closed). */
export const DONE_OUTPUT_REVIEW = [
    '# Output review',
    '',
    '## Findings',
    '',
    '| # | Reviewer | Output | What they said | What changes | Fixed by / answer | Closed |',
    '|---|---|---|---|---|---|---|',
    '| 1 | Agent | DOCX | The header is fine. | Nothing | Answered: kept | 2026-11-20 |',
    '',
    '## Sign-off',
    '',
    '| Reviewer | Date reviewed | Commit reviewed | All findings closed (date) |',
    '|---|---|---|---|',
    '| Literary agent | 2026-11-18 | 0123abc | 2026-11-20 |',
    '| Self-published author | 2026-11-19 | 0123abc | 2026-11-20 |',
    '',
].join('\n');

export const DONE_TRADEMARK_REVIEW = [
    '# Trademark review',
    '',
    '## Sign-off',
    '',
    '| Counsel | Date | Commit reviewed | Changes asked for | Done (pull request) |',
    '|---|---|---|---|---|',
    '| Example LLP | 2026-11-21 | 0123abc | none | |',
    '',
].join('\n');

/** Repository facts that pass every REPO gate. */
export function passingRepo(): RepoFacts {
    return {
        packs: { total: 3, refused: [] },
        featureGates: [
            { feature: 'reconcile', report: null },
            { feature: 'research', report: null },
        ],
        outputReview: DONE_OUTPUT_REVIEW,
        trademarkReview: DONE_TRADEMARK_REVIEW,
    };
}
