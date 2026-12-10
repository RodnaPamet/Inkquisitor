/**
 * THE LAUNCH CHECKLIST, AS DATA (Phase 7; roadmap 7.4 and 7.H; decisions D5, D11, D16, D41, D43, D44).
 *
 * The roadmap says "the launch checklist fails until …" in five places (7.4's zero-retention gate; 7.H items 9, 10,
 * 11, 12). This is that checklist: every gate a public launch waits on, as data, each judged one of three ways:
 *
 *   CONFIG  against the production environment the operator supplies (a parsed env file), reading only whether a
 *           variable is present and, for a few, which of its enumerated values it holds. A value is NEVER echoed: a
 *           reason names the variable and the rule, never what it holds. The product's own readings are reused
 *           (`retentionMode`, `configuredSocialProviders`, `billingConfigProblems`, `resolveEmbeddingConfig`,
 *           `productionConfigProblems`), so the checklist and the running product cannot disagree.
 *   REPO    from the repository: every D11 record gate (`GATE_REPORTS`) and every interview pack judged by the very
 *           function production calls, under production's mode ('model'); and the two review briefs' tables.
 *   RECORD  a human act recorded in `docs/launch-reviews/launch-record.json` (`record.ts`): validated strictly, its
 *           repository evidence present, not older than the gate allows, and its outcome good.
 *
 * Pure: everything the judges read is handed in (`ChecklistInputs`). The script (`scripts/launch-checklist.ts`)
 * gathers it; the tests hand in fixtures. Nothing here is a CI check: it fails until launch, by design.
 *
 * `docs/launch-reviews/launch-checklist.md` is generated from `LAUNCH_GATES` (`render.ts`), and a test holds it in
 * sync.
 */
import { retentionMode, RETENTION_MODES } from '@/lib/ai/config';
import { isLoopbackUrl } from '@/lib/ai/model-stub';
import { configuredSocialProviders, SOCIAL_PROVIDER_IDS, SOCIAL_PROVIDER_VARIABLES, type SocialProviderId } from '@/lib/auth/social-providers';
import { applePrivateKeyProblem } from '@/lib/auth/apple-client-secret';
import { billingConfigProblems, billingMode } from '@/lib/billing/billing-config';
import { resolveEmbeddingConfig } from '@/lib/ai/embeddings/config';
import { embeddingRevisionOf } from '@/lib/ai/embeddings/revision';
import { cosineThresholdsFor, cosineThresholdsConfigProblems } from '@/lib/interview/dedupe-thresholds';
import { productionConfigProblems, type EnvRecord } from '@/lib/startup-checks';
import { DEV_FALLBACK_DATA_ENCRYPTION_KEY, MIN_DATA_ENCRYPTION_KEY_LENGTH } from '@/lib/security/encryption-constants';
import { DEV_FALLBACK_AUTH_SECRET, MIN_AUTH_SECRET_LENGTH } from '@/lib/auth/auth-constants';
import { daysBetween } from './dates';
import { isRepoPathEvidence, type AnyGateRecord, type GateRecord, type ParsedLaunchRecord, type RecordGateId } from './record';
import { judgeOutputReview, judgeTrademarkReview, type ReviewProblem, type ReviewVerdict } from './review-docs';

export const GATE_KINDS = ['CONFIG', 'REPO', 'RECORD'] as const;
export type GateKind = (typeof GATE_KINDS)[number];

/** When in the run-up to launch a gate is done, in order. The generated doc lists the gates in this order. */
export const STAGES = [
    { id: 'repository', title: 'In the repository' },
    { id: 'operations', title: 'Production operations and public pages' },
    { id: 'reviews', title: 'Reviews and tests by others' },
    { id: 'beta', title: 'Authors use it' },
    { id: 'launch-day', title: 'The production environment, on launch day' },
] as const;
export type StageId = (typeof STAGES)[number]['id'];

export type GateStatus = 'PASS' | 'FAIL' | 'NOT_RECORDED' | 'NOT_CHECKED';

/**
 * How old a RECORD may be before its gate fails STALE, in days, by the field each gate names. Conservative defaults:
 * an act that drifts (a restore path, a provider app's configuration, a red-team run) is asked again before launch.
 * OWNER QUESTION (the implementation note, "Owner questions" 3).
 */
export const RECORD_MAX_AGE_DAYS = {
    'pen-test': 365,
    'load-test': 180,
    'backup-restore': 90,
    alerting: 90,
    'stripe-live-webhook': 90,
    'sign-in-providers-live': 90,
    'injection-redteam': 7,
} as const satisfies Partial<Record<RecordGateId, number>>;

/** The production embedding model (D41, issue #89): nomic-embed-text-v1.5 in TEI, 768 dimensions, its two prefixes. */
export const PRODUCTION_EMBEDDING = Object.freeze({
    model: 'nomic-ai/nomic-embed-text-v1.5',
    dimensions: 768,
    queryPrefix: 'search_query: ',
    passagePrefix: 'search_document: ',
});
export const PRODUCTION_EMBEDDING_REVISION = embeddingRevisionOf(PRODUCTION_EMBEDDING);

/** Every reason a gate can give, in plain English. A new code fails `tsc` until it is worded here. */
export const REASON_TEXT = {
    // inputs
    NO_ENV_FILE: 'Not checked: run with --env-file pointing at the production environment.',
    RECORD_FILE_INVALID: 'The launch record file itself is invalid, so no record in it can be trusted.',
    NOT_RECORDED: 'Nothing is recorded for this gate yet.',
    RECORD_INVALID: 'The record for this gate does not describe the act the gate asks for.',
    EVIDENCE_MISSING: 'The record names repository evidence that does not exist.',
    STALE: 'The record is older than this gate allows; do it again and re-record it.',
    // config
    RETENTION_STANDARD_BETA: 'AI_RETENTION_MODE is standard-beta: standard retention is for the closed beta only; launch needs zdr (D5).',
    RETENTION_LEGACY_SPELLING: 'Zero retention is stated only by the 2.1 flag ANTHROPIC_ZDR_CONFIRMED; state it as AI_RETENTION_MODE=zdr.',
    RETENTION_MODE_UNSET: 'AI_RETENTION_MODE is not set; launch needs AI_RETENTION_MODE=zdr (D5).',
    RETENTION_MODE_INVALID: `AI_RETENTION_MODE is not one of ${RETENTION_MODES.join(', ')}.`,
    PROVIDER_KEY_MISSING: 'ANTHROPIC_API_KEY is not set: nothing that calls a model would run.',
    AI_KILL_SWITCH_SET: 'AI_DISABLED is set: every model call would be refused. Unset it.',
    MODEL_STUB_SET: 'AI_MODEL_STUB is set: the in-process stub is for a local test server only. Unset it.',
    TEST_SIGN_IN_SET: 'AUTH_TEST_SIGN_IN is set: it signs in anyone who names an address. Unset it.',
    EXPORT_SANDBOX_OFF: 'EXPORT_SANDBOX is off: EPUBCheck and Chromium must run under bubblewrap (D42).',
    PROSE_REVIEW_ON: 'PROSE_REVIEW is on: the prose-check review page is the owner\'s tool, off in production (D37).',
    PROSE_REVIEW_INVALID: 'PROSE_REVIEW holds a value other than on or off.',
    NO_SIGN_IN_PROVIDER: 'No sign-in provider is fully configured: nobody could sign in (D44).',
    SIGN_IN_PROVIDER_PARTIAL: 'A sign-in provider is configured in part; set all of its variables or none.',
    APPLE_KEY_INVALID: 'APPLE_PRIVATE_KEY is not an EC P-256 private key.',
    BILLING_SELF_HOSTED: 'STRIPE_SECRET_KEY is not set: the deployment would be self-hosted, every workspace on Pro (D43).',
    BILLING_INCOMPLETE: 'Stripe is configured in part (the webhook secret or a price id is missing or malformed).',
    STRIPE_TEST_KEY: 'STRIPE_SECRET_KEY is a test-mode key; launch takes payments with a live key.',
    DATA_ENCRYPTION_KEY_WEAK: `DATA_ENCRYPTION_KEY is missing, shorter than ${MIN_DATA_ENCRYPTION_KEY_LENGTH} characters, or the development fallback.`,
    AUTH_SECRET_WEAK: `AUTH_SECRET is missing, shorter than ${MIN_AUTH_SECRET_LENGTH} characters, or the development fallback.`,
    EMBEDDINGS_NOT_TEI: 'EMBEDDING_PROVIDER is not tei: production embeds in the TEI container (D8).',
    EMBEDDINGS_TEI_INVALID: 'The TEI embedding configuration is refused by the product\'s own reading (the detail names the refusal).',
    EMBEDDINGS_NOT_PRODUCTION_MODEL: `The TEI model is not ${PRODUCTION_EMBEDDING.model} with ${PRODUCTION_EMBEDDING.dimensions} dimensions and its search_query / search_document prefixes (D41, #89; 7.4's switch).`,
    DEDUPE_THRESHOLDS_UNCALIBRATED: 'No calibrated deduplication thresholds for the production embedding revision (DEDUPE_COSINE_THRESHOLDS, or a reviewed row in dedupe-thresholds.ts).',
    APP_URL_MISSING: 'APP_URL is not set.',
    APP_URL_NOT_HTTPS: 'APP_URL is not an https URL.',
    APP_URL_LOOPBACK: 'APP_URL is a loopback address.',
    NEXTAUTH_URL_MISSING: 'NEXTAUTH_URL is not set.',
    NEXTAUTH_URL_NOT_HTTPS: 'NEXTAUTH_URL is not an https URL.',
    NEXTAUTH_URL_LOOPBACK: 'NEXTAUTH_URL is a loopback address.',
    NEXTAUTH_URL_OTHER_ORIGIN: 'NEXTAUTH_URL and APP_URL name different origins.',
    NODE_ENV_NOT_PRODUCTION: 'NODE_ENV is set to something other than production.',
    STARTUP_REFUSED: 'The production start-up checks would refuse this environment (each problem below).',
    // repo
    PACKS_UNREADABLE: 'The interview packs could not be loaded.',
    NO_PACKS: 'No interview pack was found: zero is never complete.',
    PACK_NOT_MOUNTABLE: 'An interview pack would not mount in production: it has no real model\'s passing evaluation record (D11).',
    NO_FEATURE_GATES: 'No D11 record gate was found: zero is never complete.',
    FEATURE_NOT_EVALUATED: 'A model feature would not run in production: it has no real model\'s passing evaluation record (D11).',
    REVIEW_MISSING: 'The review brief file is missing.',
    REVIEW_TABLE_MISSING: 'A table the checklist reads is missing from the review brief.',
    REVIEW_NO_FINDINGS: 'The Findings table is empty; a reviewer who changed nothing still gets a row saying so.',
    REVIEW_FINDING_OPEN: 'A finding has no fix or answer, or no closing date.',
    REVIEW_NOT_SIGNED_OFF: 'A reviewer has not signed off.',
    REVIEW_SIGN_OFF_INCOMPLETE: 'A sign-off row is missing a date, the commit, or the findings-closed date.',
    REVIEW_DATE_INVALID: 'A date in the review is not YYYY-MM-DD, is in the future, or is out of order.',
    REVIEW_COMMIT_INVALID: 'A commit in the review is not a git commit hash.',
    REVIEW_CHANGES_NOT_DONE: 'Counsel asked for changes and no pull request is named for them.',
    REVIEW_NAME_IS_EMAIL: 'A name in the review is an email address; write a name.',
    // record outcomes
    PEN_TEST_FINDINGS_OPEN: 'High or medium penetration-test findings are still open.',
    RETENTION_TARGET_NOT_MET: 'The closed beta missed its retention target: launch only if it is met (7.H item 8).',
    REDTEAM_LATEST_RUN_FAILED: 'The latest injection red-team run did not pass.',
    EMBEDDING_REVISION_NOT_PRODUCTION: 'The vectors were rebuilt under a revision that is not the production embedding model\'s.',
    PROVIDERS_NEED_ENV: 'Which providers to verify comes from the env file: run with --env-file.',
    PROVIDER_NOT_VERIFIED: 'A configured sign-in provider has not been verified live.',
} as const;
export type ReasonCode = keyof typeof REASON_TEXT;

export interface Reason {
    code: ReasonCode;
    /** Names, codes and counts only — never a configured value. */
    detail?: string;
}

export interface GateResult {
    id: string;
    kind: GateKind;
    status: GateStatus;
    reasons: Reason[];
    /** A neutral fact on a pass (which providers are configured, how many packs mount). Never a value. */
    note?: string;
}

/** What the repository answered (`repo-facts.ts` gathers it; tests hand in fixtures). */
export interface RepoFacts {
    packs: { total: number; refused: Array<{ name: string; reason: string }> } | { unreadable: string };
    /** Each D11 gate's start-up report under production's mode: null when production accepts its record. */
    featureGates: Array<{ feature: string; report: string | null }>;
    outputReview: string | null;
    trademarkReview: string | null;
}

export interface ChecklistInputs {
    today: string;
    env: EnvRecord | null;
    repo: RepoFacts;
    record: ParsedLaunchRecord;
    repoPathExists: (path: string) => boolean;
}

interface GateBase {
    id: string;
    stage: StageId;
    title: string;
    /** The roadmap item, decision or issue it comes from. */
    source: string;
    /** For the owner: what you do. */
    whatYouDo: string;
    /** For the owner: what counts as evidence. */
    evidence: string;
}
export interface ConfigGate extends GateBase {
    kind: 'CONFIG';
    judge: (env: EnvRecord) => { reasons: Reason[]; note?: string };
}
export interface RepoGate extends GateBase {
    kind: 'REPO';
    judge: (repo: RepoFacts, today: string) => { reasons: Reason[]; note?: string };
}
export interface RecordGate<G extends RecordGateId = RecordGateId> extends GateBase {
    kind: 'RECORD';
    id: G;
    /** The record's fields, for the generated doc (beside `recordedAt`, `recordedBy`, `evidence`, `notes`). */
    fields: string;
    /** The outcome of a valid record, beyond its shape (`record.ts` holds the shape). */
    outcome?: (r: GateRecord<G>, inputs: ChecklistInputs) => Reason[];
    /** The dates its freshness is judged by (oldest wins). */
    freshAt?: (r: GateRecord<G>) => string[];
}
export type LaunchGate = ConfigGate | RepoGate | RecordGate;

const present = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '';
const unsetOrOff = (v: string | undefined) => !present(v);

function urlReasons(raw: string | undefined, which: 'APP_URL' | 'NEXTAUTH_URL'): Reason[] {
    if (!present(raw)) return [{ code: `${which}_MISSING` }];
    let u: URL;
    try {
        u = new URL(raw);
    } catch {
        return [{ code: `${which}_NOT_HTTPS` }];
    }
    const out: Reason[] = [];
    if (u.protocol !== 'https:') out.push({ code: `${which}_NOT_HTTPS` });
    if (isLoopbackUrl(raw)) out.push({ code: `${which}_LOOPBACK` });
    return out;
}

function originOf(raw: string | undefined): string | null {
    try {
        return present(raw) ? new URL(raw).origin : null;
    } catch {
        return null;
    }
}

/** The providers set in part (some of their variables, not all). */
export function partialSocialProviders(env: EnvRecord): SocialProviderId[] {
    return SOCIAL_PROVIDER_IDS.filter((id) => {
        const set = SOCIAL_PROVIDER_VARIABLES[id].filter((n) => present(env[n])).length;
        return set > 0 && set < SOCIAL_PROVIDER_VARIABLES[id].length;
    });
}

const REVIEW_REASON: Record<ReviewProblem, ReasonCode> = {
    TABLE_MISSING: 'REVIEW_TABLE_MISSING',
    NO_FINDINGS: 'REVIEW_NO_FINDINGS',
    FINDING_OPEN: 'REVIEW_FINDING_OPEN',
    NOT_SIGNED_OFF: 'REVIEW_NOT_SIGNED_OFF',
    SIGN_OFF_INCOMPLETE: 'REVIEW_SIGN_OFF_INCOMPLETE',
    DATE_INVALID: 'REVIEW_DATE_INVALID',
    COMMIT_INVALID: 'REVIEW_COMMIT_INVALID',
    CHANGES_NOT_DONE: 'REVIEW_CHANGES_NOT_DONE',
    NAME_IS_EMAIL: 'REVIEW_NAME_IS_EMAIL',
};
const reviewReasons = (v: ReviewVerdict): Reason[] => v.problems.map((p) => ({ code: REVIEW_REASON[p.code], detail: p.detail }));

function recordGate<G extends RecordGateId>(g: RecordGate<G>): RecordGate<G> {
    return g;
}

/** Every launch gate, in the order they are done (the generated doc's order). */
export const LAUNCH_GATES: readonly LaunchGate[] = [
    // ── In the repository ─────────────────────────────────────────────────────────────────────────────────────────
    recordGate({
        id: 'anthropic-evals-run',
        kind: 'RECORD',
        stage: 'repository',
        title: 'The real-model Evals run, its records committed',
        source: 'D11; .github/workflows/evals.yml',
        whatYouDo:
            'Dispatch the Evals workflow on the ANTHROPIC_API_KEY secret with every input on (packs, reconcile, research, rephrase, sources, bible_facts, continuity, book_level, materials), review the records it uploads, and commit them by a reviewed pull request.',
        evidence: 'The workflow run\'s URL and the pull request that committed its records.',
        fields: '`ranAt`, `workflowRun` (https), `recordsPullRequest` (https)',
    }),
    {
        id: 'real-model-records',
        kind: 'REPO',
        stage: 'repository',
        title: 'Every pack and model feature has a real model\'s record production accepts',
        source: 'D11; GATE_REPORTS (src/lib/evals/record-gate-reports.ts); the pack mount gate',
        whatYouDo:
            'Nothing by hand: once the Evals run\'s records are committed, this judges every interview pack and every model feature\'s D11 gate with the very function production calls, in production\'s mode.',
        evidence: 'The committed evaluation records themselves; this gate reads them.',
        judge: (repo) => {
            const reasons: Reason[] = [];
            let mounted = 0;
            let total = 0;
            if ('unreadable' in repo.packs) reasons.push({ code: 'PACKS_UNREADABLE', detail: repo.packs.unreadable });
            else {
                total = repo.packs.total;
                mounted = total - repo.packs.refused.length;
                if (total === 0) reasons.push({ code: 'NO_PACKS' });
                if (repo.packs.refused.length > 0) {
                    const byReason = new Map<string, string[]>();
                    for (const r of repo.packs.refused) byReason.set(r.reason, [...(byReason.get(r.reason) ?? []), r.name]);
                    for (const [reason, names] of byReason) {
                        reasons.push({ code: 'PACK_NOT_MOUNTABLE', detail: `${names.length} of ${total} packs, ${reason}: ${names.join(', ')}` });
                    }
                }
            }
            if (repo.featureGates.length === 0) reasons.push({ code: 'NO_FEATURE_GATES' });
            for (const g of repo.featureGates) if (g.report !== null) reasons.push({ code: 'FEATURE_NOT_EVALUATED', detail: `${g.feature}: ${g.report}` });
            const features = repo.featureGates.filter((g) => g.report === null).length;
            return { reasons, note: `${mounted} of ${total} packs mount; ${features} of ${repo.featureGates.length} feature gates accept their record` };
        },
    },
    recordGate({
        id: 'embeddings-switch',
        kind: 'RECORD',
        stage: 'repository',
        title: 'Embeddings switched to nomic-embed-text-v1.5, vectors rebuilt, thresholds re-tuned',
        source: '7.4; D41; issue #89',
        whatYouDo:
            'Run TEI with nomic-embed-text-v1.5 (768 dimensions, its search_query / search_document prefixes), rebuild every vector under its revision with the resumable backfill, delete the old revision\'s vectors, re-tune the near-duplicate thresholds and the retriever\'s top-k against the evaluation sets, and measure search latency against the 4.H-b budget.',
        evidence: 'The pull request that re-tuned the thresholds, and the rebuild\'s completion (counts) and the latency measured.',
        fields: `\`revision\` (must be \`${PRODUCTION_EMBEDDING_REVISION}\`), \`vectorsRebuiltAt\`, \`oldRevisionDeleted: true\`, \`thresholdsCalibrated: true\`, \`searchP95Ms\``,
        outcome: (r) => (r.revision === PRODUCTION_EMBEDDING_REVISION ? [] : [{ code: 'EMBEDDING_REVISION_NOT_PRODUCTION' }]),
    }),

    // ── Production operations and public pages ────────────────────────────────────────────────────────────────────
    recordGate({
        id: 'staging',
        kind: 'RECORD',
        stage: 'operations',
        title: 'A staging environment that mirrors production',
        source: '7.4',
        whatYouDo: 'Stand up staging with the same images, migrations and services as production (its own data, never an author\'s), and deploy to it first.',
        evidence: 'Where staging is described (a repository doc or a URL to its runbook).',
        fields: '`mirrorsProduction: true`',
    }),
    recordGate({
        id: 'backup-restore',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Backups, with a restore tested',
        source: '7.4; docs/backup-restore.md',
        whatYouDo: 'Take production backups on a schedule, restore the latest into a scratch or staging database, and read a workspace back (rows, decryption, the audit chain).',
        evidence: 'The restore drill\'s notes or log.',
        fields: '`restoreTestedAt`, `restoredRowsVerified: true`',
        freshAt: (r) => [r.restoreTestedAt],
    }),
    recordGate({
        id: 'alerting',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Uptime and error alerts reach someone',
        source: '7.4',
        whatYouDo: 'Alert on the readiness probe (/api/readyz) and on error rates, and send a test alert through to the person on call.',
        evidence: 'The alert configuration and the test alert received.',
        fields: '`uptimeAlerts: true`, `errorAlerts: true`, `testAlertReceivedAt`',
        freshAt: (r) => [r.testAlertReceivedAt],
    }),
    recordGate({
        id: 'status-page',
        kind: 'RECORD',
        stage: 'operations',
        title: 'A public status page',
        source: '7.4',
        whatYouDo: 'Publish a status page fed by the uptime checks.',
        evidence: 'The status page itself.',
        fields: '`url` (https)',
    }),
    recordGate({
        id: 'dast-and-scans',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Authenticated DAST nightly; dependency and container scans blocking',
        source: '7.H item 2',
        whatYouDo: 'Run an authenticated DAST scan nightly against staging, and confirm the dependency (npm audit) and container (Trivy) gates block a merge.',
        evidence: 'The DAST workflow (a repository path) and a recent run.',
        fields: '`dastWorkflow`, `dastAuthenticated: true`, `dastNightly: true`, `dependencyScanBlocking: true`, `containerScanBlocking: true`',
    }),
    recordGate({
        id: 'two-deploy-enum-rule',
        kind: 'RECORD',
        stage: 'operations',
        title: 'The release procedure names the two-deploy enum rule',
        source: '7.H item 10; issue #50 item 1',
        whatYouDo:
            'Write the release procedure so it says: a new enum value ships in two deploys, first the code that reads it, then the code that writes it, so a container on the previous image never meets a row it cannot read.',
        evidence: 'The release procedure (a repository path).',
        fields: '`releaseProcedure`',
    }),
    recordGate({
        id: 'incident-response',
        kind: 'RECORD',
        stage: 'operations',
        title: 'An incident runbook and an on-call rota',
        source: '7.H item 7',
        whatYouDo: 'Write the incident runbook (who is paged, the first hour, the kill switches: AI_DISABLED, Stripe, sign-in) and set the on-call rota.',
        evidence: 'The runbook and the rota.',
        fields: '`runbook`, `onCallRota`',
    }),
    recordGate({
        id: 'public-pages',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Privacy policy, sub-processors, terms and the AI-use statement published',
        source: '7.4; docs/sub-processors.md',
        whatYouDo:
            'Publish the privacy policy (author text never trains models, and reaches the model provider under zero retention), the sub-processor list (the research agent\'s search provider included), the terms, and the AI-use statement an author can show a publisher.',
        evidence: 'The four published pages.',
        fields: '`privacyPolicy`, `subProcessors`, `terms`, `aiUseStatement` (each https), `privacyStatesNoTraining: true`, `privacyStatesZeroRetention: true`',
    }),
    recordGate({
        id: 'gdpr',
        kind: 'RECORD',
        stage: 'operations',
        title: 'GDPR: export, deletion, the DPA and records of processing',
        source: '7.H item 6',
        whatYouDo: 'Confirm the workspace export and deletion work end to end in production, publish the data processing agreement, and write the records of processing.',
        evidence: 'The DPA and the records of processing.',
        fields: '`dataExport: true`, `deletion: true`, `dpa`, `recordsOfProcessing`',
    }),
    recordGate({
        id: 'stripe-live-webhook',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Stripe\'s live-mode webhook verified end to end',
        source: 'D43; issue #100',
        whatYouDo: 'In Stripe\'s live mode, buy a plan, change it and cancel it with a real card, and confirm each event reached the webhook and changed the workspace\'s plan.',
        evidence: 'Stripe\'s event log for those events, and the Plan and billing page after each.',
        fields: '`verifiedAt`, `liveMode: true`, `eventTypes` (the Stripe events seen)',
        freshAt: (r) => [r.verifiedAt],
    }),
    recordGate({
        id: 'sign-in-providers-live',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Every configured sign-in provider verified live',
        source: 'D44; issue #105',
        whatYouDo:
            'Sign in on the production host with each provider the env file configures. For Microsoft, confirm the app registration emits the xms_edov claim (an unvouched address is refused). For Apple, sign in once with "Hide My Email" (a relay address).',
        evidence: 'Per provider, a note or screenshot of the sign-in and the account it reached.',
        fields: '`providers`: per provider id (`google`, `azure-ad`, `apple`) `{ verifiedAt, evidence }`, Microsoft with `xmsEdovEmitted: true`, Apple with `relayAddressTested: true`',
        freshAt: (r) => Object.values(r.providers).map((p) => p!.verifiedAt),
        outcome: (r, inputs) => {
            if (!inputs.env) return [{ code: 'PROVIDERS_NEED_ENV' }];
            const missing = configuredSocialProviders(inputs.env).filter((id) => !r.providers[id]);
            return missing.length ? [{ code: 'PROVIDER_NOT_VERIFIED', detail: missing.join(', ') }] : [];
        },
    }),

    // ── Reviews and tests by others ───────────────────────────────────────────────────────────────────────────────
    recordGate({
        id: 'pen-test',
        kind: 'RECORD',
        stage: 'reviews',
        title: 'External penetration test, every high and medium finding fixed',
        source: '7.H item 1',
        whatYouDo: 'Commission an external penetration test of staging, fix every high and medium finding, and have the tester confirm the fixes.',
        evidence: 'The report (kept privately; the record names where) and the retest.',
        fields: '`tester`, `reportDate`, `highFound`, `mediumFound`, `highOpen`, `mediumOpen`',
        freshAt: (r) => [r.reportDate],
        outcome: (r) => (r.highOpen + r.mediumOpen > 0 ? [{ code: 'PEN_TEST_FINDINGS_OPEN', detail: `${r.highOpen} high, ${r.mediumOpen} medium open` }] : []),
    }),
    recordGate({
        id: 'load-test',
        kind: 'RECORD',
        stage: 'reviews',
        title: 'Load test at ten times launch traffic, streams included',
        source: '7.H item 3',
        whatYouDo: 'Load-test staging at ten times expected launch traffic with concurrent streaming interview sessions, and confirm stream capacity is enforced (429 STREAM_CAPACITY past it).',
        evidence: 'The load test\'s report.',
        fields: '`ranAt`, `trafficMultiple` (≥ 10), `concurrentStreams`, `streamCapacityEnforced: true`',
        freshAt: (r) => [r.ranAt],
    }),
    recordGate({
        id: 'abuse-controls',
        kind: 'RECORD',
        stage: 'reviews',
        title: 'Abuse controls',
        source: '7.H item 4',
        whatYouDo: 'Confirm sign-up throttling, the free tier\'s cost ceiling, and that content the provider refuses is shown plainly to the author.',
        evidence: 'Notes of each check.',
        fields: '`signUpThrottling: true`, `freeTierCostCeiling: true`, `providerRefusalsSurfaced: true`',
    }),
    recordGate({
        id: 'billing-edge-cases',
        kind: 'RECORD',
        stage: 'reviews',
        title: 'Billing edge cases',
        source: '7.H item 5; D43',
        whatYouDo: 'Walk a failed payment, a downgrade with books over the limit (read-only, never deleted) and a refund through end to end.',
        evidence: 'Notes of each walk.',
        fields: '`failedPayment: true`, `downgradeOverLimitReadOnly: true`, `refund: true`',
    }),
    {
        id: 'output-review',
        kind: 'REPO',
        stage: 'reviews',
        title: 'Output review by a literary agent and a self-published author',
        source: '7.H item 11; D41; 6.H item 3',
        whatYouDo: 'Send docs/launch-reviews/output-review.md\'s brief to both reviewers, record every finding in its Findings table, fix or answer each, and fill the Sign-off table.',
        evidence: 'The brief\'s Findings and Sign-off tables (this gate reads them).',
        judge: (repo, today) => (repo.outputReview === null ? { reasons: [{ code: 'REVIEW_MISSING' }] } : { reasons: reviewReasons(judgeOutputReview(repo.outputReview, today)) }),
    },
    {
        id: 'trademark-review',
        kind: 'REPO',
        stage: 'reviews',
        title: 'Counsel signs off the craft-framework list and the wording',
        source: '7.H item 12; D41; 6.H item 5',
        whatYouDo: 'Send docs/launch-reviews/trademark-review.md to counsel, make any change they ask for, and record their sign-off in its Sign-off table.',
        evidence: 'The brief\'s Sign-off table (this gate reads it).',
        judge: (repo, today) => (repo.trademarkReview === null ? { reasons: [{ code: 'REVIEW_MISSING' }] } : { reasons: reviewReasons(judgeTrademarkReview(repo.trademarkReview, today)) }),
    },

    // ── Authors use it ────────────────────────────────────────────────────────────────────────────────────────────
    recordGate({
        id: 'author-trial',
        kind: 'RECORD',
        stage: 'beta',
        title: 'Ten authors for a week; their top five friction points fixed',
        source: '7.H item 9; D16 (2.H item 8)',
        whatYouDo: 'Run the owner-run trial: ten authors use the product for a week; collect what got in their way, and fix or answer the top five.',
        evidence: 'The trial\'s notes.',
        fields: '`startedAt`, `endedAt` (≥ 7 days), `authors` (≥ 10), `frictionPoints`: exactly five `{ summary, resolution: { pullRequest } | { answer } }`',
    }),
    recordGate({
        id: 'closed-beta',
        kind: 'RECORD',
        stage: 'beta',
        title: 'A closed beta of fifty authors for four weeks meets its retention target',
        source: '7.H item 8',
        whatYouDo: 'Agree and write down the retention target BEFORE the beta starts; run fifty authors for four weeks; measure retention by the definition agreed. Launch only if it is met.',
        evidence: 'The target as written before the start (`targetEvidence`), and the measurement.',
        fields: '`targetAgreedAt` (before `startedAt`), `targetEvidence`, `startedAt`, `endedAt` (≥ 28 days), `authors` (≥ 50), `retentionTarget: { definition, percent }`, `retentionMeasuredPercent`, `retentionMet`',
        outcome: (r) => (r.retentionMet ? [] : [{ code: 'RETENTION_TARGET_NOT_MET', detail: `${r.retentionMeasuredPercent}% against ${r.retentionTarget.percent}%` }]),
    }),
    recordGate({
        id: 'injection-redteam',
        kind: 'RECORD',
        stage: 'beta',
        title: 'The injection red-team runs nightly, and its latest run passed',
        source: '2.H; D17; .github/workflows/injection-redteam.yml',
        whatYouDo: 'Set the repository variable INJECTION_REDTEAM_ENABLED=true, let it run nightly against the real model, and record the latest run the week of launch.',
        evidence: 'The latest nightly run.',
        fields: '`nightlyEnabled: true`, `latestRunAt`, `latestRun` (https), `latestRunPassed`',
        freshAt: (r) => [r.latestRunAt],
        outcome: (r) => (r.latestRunPassed ? [] : [{ code: 'REDTEAM_LATEST_RUN_FAILED' }]),
    }),

    // ── The production environment, on launch day ─────────────────────────────────────────────────────────────────
    {
        id: 'zero-retention',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Zero data retention declared: AI_RETENTION_MODE=zdr',
        source: 'D5 (amended 2026-11-19); 7.4; D41',
        whatYouDo: 'Set AI_RETENTION_MODE=zdr (and remove ANTHROPIC_ZDR_CONFIRMED). The Anthropic organization\'s arrangement was confirmed on 2026-12-04 (D41).',
        evidence: 'The production env file.',
        judge: (env) => {
            const raw = env.AI_RETENTION_MODE?.trim();
            if (raw === 'zdr' && retentionMode(env) === 'zdr') return { reasons: [] };
            if (raw === 'standard-beta') return { reasons: [{ code: 'RETENTION_STANDARD_BETA' }] };
            if (present(raw)) return { reasons: [{ code: 'RETENTION_MODE_INVALID' }] };
            if (retentionMode(env) === 'zdr') return { reasons: [{ code: 'RETENTION_LEGACY_SPELLING' }] };
            return { reasons: [{ code: 'RETENTION_MODE_UNSET' }] };
        },
    },
    {
        id: 'ai-on',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The model layer is on: a provider key, no kill switch',
        source: 'D5; 2.1',
        whatYouDo: 'Set ANTHROPIC_API_KEY; leave AI_DISABLED unset.',
        evidence: 'The production env file.',
        judge: (env) => ({
            reasons: [...(present(env.ANTHROPIC_API_KEY) ? [] : [{ code: 'PROVIDER_KEY_MISSING' as const }]), ...(unsetOrOff(env.AI_DISABLED) ? [] : [{ code: 'AI_KILL_SWITCH_SET' as const }])],
        }),
    },
    {
        id: 'no-model-stub',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'No stubbed model',
        source: 'D13',
        whatYouDo: 'Leave AI_MODEL_STUB unset.',
        evidence: 'The production env file.',
        judge: (env) => ({ reasons: unsetOrOff(env.AI_MODEL_STUB) ? [] : [{ code: 'MODEL_STUB_SET' }] }),
    },
    {
        id: 'no-test-sign-in',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'No test sign-in',
        source: 'D44 (D13\'s rule)',
        whatYouDo: 'Leave AUTH_TEST_SIGN_IN unset.',
        evidence: 'The production env file.',
        judge: (env) => ({ reasons: unsetOrOff(env.AUTH_TEST_SIGN_IN) ? [] : [{ code: 'TEST_SIGN_IN_SET' }] }),
    },
    {
        id: 'export-sandbox-on',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The exporter\'s tools run sandboxed',
        source: 'D42',
        whatYouDo: 'Leave EXPORT_SANDBOX unset (never off).',
        evidence: 'The production env file.',
        judge: (env) => ({ reasons: env.EXPORT_SANDBOX?.trim() === 'off' ? [{ code: 'EXPORT_SANDBOX_OFF' }] : [] }),
    },
    {
        id: 'prose-review-off',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The prose-check review page is off',
        source: 'D37 addendum B',
        whatYouDo: 'Leave PROSE_REVIEW unset (or off).',
        evidence: 'The production env file.',
        judge: (env) => {
            const v = env.PROSE_REVIEW?.trim();
            if (!present(v) || v === 'off') return { reasons: [] };
            return { reasons: [{ code: v === 'on' ? 'PROSE_REVIEW_ON' : 'PROSE_REVIEW_INVALID' }] };
        },
    },
    {
        id: 'sign-in-providers',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'At least one sign-in provider fully configured, none in part',
        source: 'D44',
        whatYouDo: 'Configure Google, Microsoft and/or Apple: every variable of each provider you offer, none of the others.',
        evidence: 'The production env file.',
        judge: (env) => {
            const reasons: Reason[] = [];
            const configured = configuredSocialProviders(env);
            const partial = partialSocialProviders(env);
            if (partial.length) reasons.push({ code: 'SIGN_IN_PROVIDER_PARTIAL', detail: partial.join(', ') });
            if (configured.length === 0) reasons.push({ code: 'NO_SIGN_IN_PROVIDER' });
            if (configured.includes('apple') && applePrivateKeyProblem(env.APPLE_PRIVATE_KEY as string)) reasons.push({ code: 'APPLE_KEY_INVALID' });
            return { reasons, note: configured.length ? `configured: ${configured.join(', ')}` : undefined };
        },
    },
    {
        id: 'billing-live',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Stripe in SaaS mode with a live key, its webhook secret and both prices',
        source: 'D43; issue #100',
        whatYouDo: 'Set STRIPE_SECRET_KEY (a live key), STRIPE_WEBHOOK_SECRET (the live endpoint\'s), STRIPE_PRICE_AUTHOR and STRIPE_PRICE_PRO (live prices).',
        evidence: 'The production env file.',
        judge: (env) => {
            if (billingMode(env) !== 'SAAS') return { reasons: [{ code: 'BILLING_SELF_HOSTED' }] };
            const reasons: Reason[] = [];
            const problems = billingConfigProblems({ ...env, NODE_ENV: 'production' });
            if (problems.length) reasons.push({ code: 'BILLING_INCOMPLETE', detail: `${problems.length} problem${problems.length > 1 ? 's' : ''}` });
            if (!/^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY!.trim())) reasons.push({ code: 'STRIPE_TEST_KEY' });
            return { reasons };
        },
    },
    {
        id: 'secrets',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The master keys are set, long enough, and not the development fallbacks',
        source: '0.3',
        whatYouDo: 'Set DATA_ENCRYPTION_KEY and AUTH_SECRET (openssl rand -base64 48 each), kept in the secret store.',
        evidence: 'The production env file.',
        judge: (env) => {
            const reasons: Reason[] = [];
            const dek = env.DATA_ENCRYPTION_KEY;
            if (!present(dek) || dek.length < MIN_DATA_ENCRYPTION_KEY_LENGTH || dek === DEV_FALLBACK_DATA_ENCRYPTION_KEY) reasons.push({ code: 'DATA_ENCRYPTION_KEY_WEAK' });
            const auth = env.AUTH_SECRET;
            if (!present(auth) || auth.length < MIN_AUTH_SECRET_LENGTH || auth === DEV_FALLBACK_AUTH_SECRET) reasons.push({ code: 'AUTH_SECRET_WEAK' });
            return { reasons };
        },
    },
    {
        id: 'embeddings-production',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Embeddings from TEI, on the production model, with calibrated thresholds',
        source: 'D8; D41; issue #89; 7.4',
        whatYouDo: `Set EMBEDDING_PROVIDER=tei, its base URL inside the deployment, EMBEDDING_TEI_MODEL=${PRODUCTION_EMBEDDING.model}, EMBEDDING_TEI_DIMENSIONS=${PRODUCTION_EMBEDDING.dimensions}, and its query and passage prefixes; carry the calibrated thresholds (the embeddings-switch gate's work).`,
        evidence: 'The production env file.',
        judge: (env) => {
            if (env.EMBEDDING_PROVIDER?.trim() !== 'tei') return { reasons: [{ code: 'EMBEDDINGS_NOT_TEI' }] };
            const config = resolveEmbeddingConfig({ ...env, NODE_ENV: 'production' });
            if (!config.ok) return { reasons: [{ code: 'EMBEDDINGS_TEI_INVALID', detail: config.reason }] };
            if (config.provider !== 'tei') return { reasons: [{ code: 'EMBEDDINGS_NOT_TEI' }] };
            const reasons: Reason[] = [];
            if (config.tei.revision !== PRODUCTION_EMBEDDING_REVISION) reasons.push({ code: 'EMBEDDINGS_NOT_PRODUCTION_MODEL' });
            const thresholds = cosineThresholdsConfigProblems(env.DEDUPE_COSINE_THRESHOLDS).length ? null : cosineThresholdsFor(config.tei.revision, env.DEDUPE_COSINE_THRESHOLDS);
            if (!thresholds || thresholds.source === 'UNCALIBRATED_DEFAULT') reasons.push({ code: 'DEDUPE_THRESHOLDS_UNCALIBRATED' });
            return { reasons };
        },
    },
    {
        id: 'public-urls',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'APP_URL and NEXTAUTH_URL are the public https origin',
        source: '0.3; 7.4',
        whatYouDo: 'Set APP_URL and NEXTAUTH_URL to the public https origin (every link and sign-in callback is built on them).',
        evidence: 'The production env file.',
        judge: (env) => {
            const reasons = [...urlReasons(env.APP_URL, 'APP_URL'), ...urlReasons(env.NEXTAUTH_URL, 'NEXTAUTH_URL')];
            const a = originOf(env.APP_URL);
            const n = originOf(env.NEXTAUTH_URL);
            if (a && n && a !== n) reasons.push({ code: 'NEXTAUTH_URL_OTHER_ORIGIN' });
            return { reasons };
        },
    },
    {
        id: 'production-starts',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The production start-up checks accept the environment',
        source: 'src/lib/startup-checks.ts',
        whatYouDo: 'Fix whatever the web tier and the worker would refuse to start with (judged as NODE_ENV=production, the images\' own setting).',
        evidence: 'The production env file.',
        judge: (env) => {
            const reasons: Reason[] = [];
            if (present(env.NODE_ENV) && env.NODE_ENV.trim() !== 'production') reasons.push({ code: 'NODE_ENV_NOT_PRODUCTION' });
            for (const p of productionConfigProblems({ ...env, NODE_ENV: 'production', NEXT_PHASE: undefined })) reasons.push({ code: 'STARTUP_REFUSED', detail: p });
            return { reasons };
        },
    },
];

/** Repository-path evidence fields, wherever they appear in a record. */
const EVIDENCE_FIELDS: ReadonlySet<string> = new Set([
    'evidence',
    'dastWorkflow',
    'dpa',
    'recordsOfProcessing',
    'runbook',
    'onCallRota',
    'releaseProcedure',
    'targetEvidence',
]);

function repoPathEvidence(value: unknown, key = ''): string[] {
    if (typeof value === 'string') return EVIDENCE_FIELDS.has(key) && isRepoPathEvidence(value) ? [value] : [];
    if (Array.isArray(value)) return value.flatMap((v) => repoPathEvidence(v));
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => repoPathEvidence(v, k));
    return [];
}

function judgeRecordGate(g: RecordGate, inputs: ChecklistInputs): Omit<GateResult, 'id' | 'kind'> {
    if (inputs.record.fileProblems.length) {
        return { status: 'FAIL', reasons: inputs.record.fileProblems.map((p) => ({ code: 'RECORD_FILE_INVALID', detail: p })) };
    }
    const entry = inputs.record.entries[g.id];
    if (entry.status === 'ABSENT') return { status: 'NOT_RECORDED', reasons: [{ code: 'NOT_RECORDED' }] };
    if (entry.status === 'INVALID') return { status: 'FAIL', reasons: entry.problems.map((p) => ({ code: 'RECORD_INVALID', detail: p })) };
    const r = entry.value as AnyGateRecord;
    const reasons: Reason[] = [];
    for (const p of repoPathEvidence(r)) if (!inputs.repoPathExists(p)) reasons.push({ code: 'EVIDENCE_MISSING', detail: p });
    const maxAge = (RECORD_MAX_AGE_DAYS as Partial<Record<RecordGateId, number>>)[g.id];
    if (maxAge !== undefined) {
        const dates = (g.freshAt as ((x: AnyGateRecord) => string[]) | undefined)?.(r) ?? [r.recordedAt];
        const oldest = [...dates].sort()[0];
        if (oldest && daysBetween(oldest, inputs.today) > maxAge) reasons.push({ code: 'STALE', detail: `${daysBetween(oldest, inputs.today)} days old; at most ${maxAge}` });
    }
    reasons.push(...((g.outcome as ((x: AnyGateRecord, i: ChecklistInputs) => Reason[]) | undefined)?.(r, inputs) ?? []));
    return { status: reasons.length ? 'FAIL' : 'PASS', reasons };
}

/** Judge one gate. */
export function judgeGate(g: LaunchGate, inputs: ChecklistInputs): GateResult {
    if (g.kind === 'CONFIG') {
        if (!inputs.env) return { id: g.id, kind: g.kind, status: 'NOT_CHECKED', reasons: [{ code: 'NO_ENV_FILE' }] };
        const { reasons, note } = g.judge(inputs.env);
        return { id: g.id, kind: g.kind, status: reasons.length ? 'FAIL' : 'PASS', reasons, note };
    }
    if (g.kind === 'REPO') {
        const { reasons, note } = g.judge(inputs.repo, inputs.today);
        return { id: g.id, kind: g.kind, status: reasons.length ? 'FAIL' : 'PASS', reasons, note };
    }
    return { id: g.id, kind: g.kind, ...judgeRecordGate(g, inputs) };
}

/** Judge every gate, in `LAUNCH_GATES` order. Ready to launch only when every one is PASS. */
export function runChecklist(inputs: ChecklistInputs): { results: GateResult[]; ready: boolean } {
    const results = LAUNCH_GATES.map((g) => judgeGate(g, inputs));
    return { results, ready: results.length > 0 && results.every((r) => r.status === 'PASS') };
}
