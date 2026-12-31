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
 *           `startupProblems`, `exporterConfigProblems`, and `serverEnvRefusals` over the very schema
 *           `src/env.ts` validates at load), so the checklist and the running product cannot disagree; a switch whose
 *           reader takes no env object is judged by the same enumeration `src/env-schema.ts` declares.
 *   REPO    from the repository: every D11 record gate (`GATE_REPORTS`) and every interview pack judged by the very
 *           function production calls, under production's mode ('model'); and counsel's sign-off in the trademark brief
 *           as committed, its commit checked against git (in this history, and nothing counsel reviewed changed since).
 *   RECORD  a human act recorded in `docs/launch-reviews/launch-record.json` as committed (`record.ts`): validated
 *           strictly, signed by the owner (D45), its repository evidence a file committed at HEAD, not older than the
 *           gate allows, and its outcome good.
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
import { exporterConfigProblems, startupProblems, type EnvRecord } from '@/lib/startup-checks';
import { serverEnvRefusals } from '@/env-schema';
import { capabilities, editionIsReadable, editionVariables, wholeEnvironment } from '@/lib/edition';
import { DEV_FALLBACK_DATA_ENCRYPTION_KEY, MIN_DATA_ENCRYPTION_KEY_LENGTH } from '@/lib/security/encryption-constants';
import { DEV_FALLBACK_AUTH_SECRET, MIN_AUTH_SECRET_LENGTH } from '@/lib/auth/auth-constants';
import { daysBetween } from './dates';
import { isRepoPathEvidence, type AnyGateRecord, type GateRecord, type ParsedLaunchRecord, type RecordGateId } from './record';
import { judgeTrademarkReview, type ReviewProblem, type ReviewVerdict } from './review-docs';
import { NODE_NON_HEAP_HEADROOM_MB, type HostWebMemory } from './web-memory-budget';

export const GATE_KINDS = ['CONFIG', 'REPO', 'RECORD'] as const;
export type GateKind = (typeof GATE_KINDS)[number];

/** When in the run-up to launch a gate is done, in order. The generated doc lists the gates in this order. */
export const STAGES = [
    { id: 'repository', title: 'In the repository' },
    { id: 'operations', title: 'Production operations and public pages' },
    { id: 'reviews', title: 'Reviews and tests by others' },
    { id: 'owner-test', title: 'The owner tests it' },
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
    'dast-and-scans': 30,
    'ai-use-record': 90,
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
    EVIDENCE_MISSING: 'The record names repository evidence that is not a regular file committed at HEAD (untracked, ignored, a directory and a symlink are refused).',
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
    GAME_ON: 'GAME is on: game projects are not part of this launch (D68, D74). Unset it.',
    GAME_INVALID: 'GAME holds a value other than on or off.',
    PATTERNS_ON: 'PATTERNS is on: story patterns are not part of this launch (D51, D65). Unset it.',
    PATTERNS_INVALID: 'PATTERNS holds a value other than on or off.',
    PATTERN_CATALOGUE_REVIEW_ON: 'PATTERN_CATALOGUE_REVIEW is on: the catalogue review page is the owner\'s tool, off in production (D111).',
    PATTERN_CATALOGUE_REVIEW_INVALID: 'PATTERN_CATALOGUE_REVIEW holds a value other than on or off.',
    NO_SIGN_IN_PROVIDER: 'No sign-in provider is fully configured: nobody could sign in (D44).',
    SIGN_IN_PROVIDER_PARTIAL: 'A sign-in provider is configured in part; set all of its variables or none.',
    APPLE_KEY_INVALID: 'APPLE_PRIVATE_KEY is not an EC P-256 private key.',
    BILLING_SELF_HOSTED: 'STRIPE_SECRET_KEY is not set: the deployment would be self-hosted, every workspace on Pro (D43).',
    BILLING_INCOMPLETE: 'Stripe is configured in part (the webhook secret or a price id is missing or malformed).',
    STRIPE_TEST_KEY: 'STRIPE_SECRET_KEY is a test-mode key; launch takes payments with a live key.',
    DATA_ENCRYPTION_KEY_WEAK: `DATA_ENCRYPTION_KEY is missing, shorter than ${MIN_DATA_ENCRYPTION_KEY_LENGTH} characters, or the development fallback.`,
    AUTH_SECRET_WEAK: `AUTH_SECRET is missing, shorter than ${MIN_AUTH_SECRET_LENGTH} characters, or the development fallback.`,
    DEPLOY_FILE_MISSING: 'A file a release needs is not committed at HEAD (the deploy set, apply and drift scripts, or a VM workflow; the detail names it).',
    DEPLOY_COMPOSE_UNREADABLE: 'deploy/docker-compose.prod.yml at HEAD cannot be read the way the checklist reads it (the detail names the refusal).',
    WEB_MEMORY_OVER_LIMIT: `The web container cannot hold the source readers at their worst beside its own heap: its stated V8 heap, ${NODE_NON_HEAP_HEADROOM_MB} MB of Node outside its heap and the readers at their worst (src/lib/launch/web-memory-budget.ts) pass its mem_limit, so a hostile upload can take the whole web tier past it and the kernel kills it (the detail names the host and the sum).`,
    WEB_MEMORY_UNREADABLE: 'The web service\'s mem_limit or stated V8 heap cannot be read from the compose files at HEAD (the detail names what).',
    COMPOSE_VARIABLE_MISSING: 'A variable deploy/docker-compose.prod.yml requires is not set in the env file: Compose would refuse to start (the detail names it).',
    COMPOSE_PASSWORD_NOT_URL_SAFE: 'A database or Redis password is not URL-safe (letters, digits, - and _, at least 24): the compose file builds the connection URLs from it (the detail names it).',
    TEI_REVISION_NOT_A_COMMIT: 'TEI_MODEL_REVISION is not a 40-character commit hash of the model repository: TEI must load one fixed revision.',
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
    EDITION_NOT_HOSTED: 'The environment names the local (desktop) edition; the hosted service runs the online one.',
    STARTUP_REFUSED: 'The production start-up checks, or the env schema every process validates at load, would refuse this environment (each problem below).',
    EXPORTER_REFUSED: 'The exporter\'s production start-up checks would refuse this environment over its image\'s own settings (each problem below).',
    RATE_LIMITS_OFF: 'RATE_LIMIT_ENABLED is not 1: every rate-limit tier would be off. Leave it unset or 1.',
    AV_SCAN_NOT_STRICT: 'AV_SCAN_MODE is not strict: an upload or export the virus scan cannot vouch for would be accepted. Leave it unset or strict.',
    EMAILS_OFF: 'EMAILS is off: no welcome or lifecycle email would be queued or sent (D44). Leave it unset or on.',
    PROSE_CHECKS_OFF: 'PROSE_CHECKS is off: no scene would be prose-checked (D34). Leave it unset or on.',
    SWITCH_INVALID: 'A switch holds a value src/env.ts does not declare: the process would refuse to start.',
    SMTP_HOST_MISSING: 'SMTP_HOST is not set: mail would go to the console sink and reach nobody.',
    SENTRY_DSN_MISSING: 'SENTRY_DSN is not set, or not a URL: errors would not be reported, and alerting on them has nothing to read.',
    // repo
    RECORDS_NOT_AS_COMMITTED: 'The packs and evaluation records were judged from the working tree, which differs from HEAD where they live (or git could not say): what ships is HEAD. Commit or discard the changes, or run on a clean checkout.',
    PACKS_UNREADABLE: 'The interview packs could not be loaded.',
    NO_PACKS: 'No interview pack was found: zero is never complete.',
    PACK_NOT_MOUNTABLE: 'An interview pack would not mount in production: it has no real model\'s passing evaluation record (D11).',
    NO_FEATURE_GATES: 'No D11 record gate was found: zero is never complete.',
    FEATURE_NOT_EVALUATED: 'A model feature would not run in production: it has no real model\'s passing evaluation record (D11).',
    REVIEW_MISSING: 'The trademark review brief is missing.',
    REVIEW_TABLE_MISSING: 'A table the checklist reads is missing from the review brief.',
    REVIEW_NOT_SIGNED_OFF: 'Counsel has not signed off.',
    REVIEW_SIGN_OFF_INCOMPLETE: 'The sign-off row is missing counsel\'s name, the date, the commit or the changes asked for.',
    REVIEW_DATE_INVALID: 'A date in the review is not YYYY-MM-DD, is in the future, or is out of order.',
    REVIEW_COMMIT_INVALID: 'A commit in the review is not a git commit hash.',
    REVIEW_CHANGES_NOT_DONE: 'Counsel asked for changes and no pull request is named for them.',
    REVIEW_NAME_IS_EMAIL: 'A name in the review is an email address; write a name.',
    REVIEW_PULL_REQUEST_INVALID: 'The "Done (pull request)" column is not an https URL.',
    REVIEW_COMMIT_NOT_FOUND: 'The commit counsel reviewed is not a commit in this repository.',
    REVIEW_COMMIT_NOT_IN_HISTORY: 'The commit counsel reviewed is not in the history of what ships (HEAD).',
    REVIEW_COMMIT_UNANSWERED: 'Git could not say whether the reviewed commit is in the history of HEAD (a shallow clone?): fetch the full history.',
    REVIEW_STALE: 'The sign-off no longer covers what ships: what counsel reviewed has changed since the reviewed commit (the paths below). Ask counsel to review again.',
    // record outcomes
    PEN_TEST_FINDINGS_OPEN: 'High or medium penetration-test findings are still open.',
    REDTEAM_LATEST_RUN_FAILED: 'The latest injection red-team run did not pass.',
    BACKUPS_NOT_IN_SERVICE: 'Backups are off: BACKUPS_IN_SERVICE (src/lib/legal/backups.ts) is false while the service is self-hosted on the Mac Mini (D47). It turns true only when the owner turns backups on, in a reviewed pull request.',
    LEGAL_PAGES_DRAFT: 'The public pages still say "Draft — pending legal review": LEGAL_PAGES_DRAFT (src/lib/legal/status.ts) is true until counsel has reviewed them and the owner turns it off.',
    EMBEDDING_REVISION_NOT_PRODUCTION: 'The vectors were rebuilt under a revision that is not the production embedding model\'s.',
    PROVIDERS_NEED_ENV: 'Not checked: which providers to verify comes from the env file; run with --env-file.',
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
    /** The trademark brief as committed at HEAD (null when HEAD holds none). */
    trademarkReview: string | null;
    /** What git says of the commit the newest sign-off names (null when it names none shaped like a hash). */
    trademarkCommit: TrademarkCommitStanding | null;
    /** The deployment files at HEAD (7.4): the deploy set's and the tooling's paths missing, and the compose file's reading. */
    deployment: { missing: string[]; composeProblem: string | null };
    /**
     * The paths where the packs and records live whose working copy differs from HEAD (`RECORD_GATE_INPUT_PATHS`), or
     * null when git could not say: the pack and record judges read the working tree, so they speak for HEAD only when
     * this is empty (audit A-94).
     */
    recordInputsUncommitted: string[] | null;
    /** Whether the public pages still carry the draft marker (`LEGAL_PAGES_DRAFT` as committed; Phase 7.4). */
    legalPagesDraft: boolean;
    /** Whether backups are in service (`BACKUPS_IN_SERVICE` as committed; D47: false while self-hosted). */
    backupsInService: boolean;
    /**
     * The web container's memory on each host with the source readers at their worst (`web-memory-budget.ts`, from the
     * compose files as committed and this code's reader bounds), or what could not be read.
     */
    webMemory: { hosts: HostWebMemory[] } | { problem: string };
}

/** What git says of a reviewed commit (`repo-facts.ts`, `trademarkCommitStanding`). */
export type TrademarkCommitStanding =
    | { standing: 'COVERS' }
    | { standing: 'NOT_A_COMMIT' }
    | { standing: 'NOT_IN_HISTORY' }
    | { standing: 'UNANSWERED' }
    | { standing: 'REVIEWED_PATHS_CHANGED'; changed: string[] };

export interface ChecklistInputs {
    today: string;
    env: EnvRecord | null;
    repo: RepoFacts;
    record: ParsedLaunchRecord;
    /** Whether a repository path is a regular file committed at HEAD (`repoPathCommittedAt`). */
    repoPathCommitted: (path: string) => boolean;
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

function isUrl(raw: string): boolean {
    try {
        new URL(raw);
        return true;
    } catch {
        return false;
    }
}

/**
 * A switch `src/env.ts` declares as an enumeration: unset or `safe` passes; another declared value fails `offCode`;
 * a value it does not declare fails SWITCH_INVALID (the process would refuse to start on it).
 */
function switchReasons(raw: string | undefined, declared: readonly string[], safe: string, offCode: ReasonCode): Reason[] {
    if (!present(raw) || raw === safe) return [];
    return declared.includes(raw) ? [{ code: offCode }] : [{ code: 'SWITCH_INVALID' }];
}

/**
 * The exporter image's own environment (`ENV` lines of deploy/exporter/Dockerfile), under which the env file is
 * judged for the exporter; a test holds it equal to the Dockerfile.
 */
export const EXPORTER_IMAGE_ENV: Readonly<Record<string, string>> = Object.freeze({
    NODE_ENV: 'production',
    EPUBCHECK_JAR: '/opt/epubcheck/epubcheck.jar',
    EPUBCHECK_JAVA: '/usr/lib/jvm/default-jvm/bin/java',
    EXPORT_CHROMIUM_PATH: '/usr/bin/chromium-browser',
    EXPORT_BWRAP_PATH: '/usr/bin/bwrap',
});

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
    NOT_SIGNED_OFF: 'REVIEW_NOT_SIGNED_OFF',
    SIGN_OFF_INCOMPLETE: 'REVIEW_SIGN_OFF_INCOMPLETE',
    DATE_INVALID: 'REVIEW_DATE_INVALID',
    COMMIT_INVALID: 'REVIEW_COMMIT_INVALID',
    CHANGES_NOT_DONE: 'REVIEW_CHANGES_NOT_DONE',
    NAME_IS_EMAIL: 'REVIEW_NAME_IS_EMAIL',
    PULL_REQUEST_INVALID: 'REVIEW_PULL_REQUEST_INVALID',
};
const reviewReasons = (v: ReviewVerdict): Reason[] => v.problems.map((p) => ({ code: REVIEW_REASON[p.code], detail: p.detail }));

function recordGate<G extends RecordGateId>(g: RecordGate<G>): RecordGate<G> {
    return g;
}

/**
 * The variables deploy/docker-compose.prod.yml requires (`${NAME:?…}`) that the env file must hold; the others
 * (`APPLY_TIME_VARIABLES` in compose-env.ts) are deploy/apply.sh's. A test holds this list equal to the compose file.
 */
export const COMPOSE_ENV_FILE_VARIABLES = ['AUTH_SECRET', 'DATA_ENCRYPTION_KEY', 'POSTGRES_PASSWORD', 'REDIS_PASSWORD', 'TEI_MODEL_REVISION'] as const;
/** The passwords the compose file writes into connection URLs: they must not need escaping there. */
export const COMPOSE_URL_PASSWORDS = ['POSTGRES_PASSWORD', 'REDIS_PASSWORD'] as const;
const URL_SAFE_PASSWORD = /^[A-Za-z0-9_-]{24,}$/;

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
        evidence: 'The committed evaluation records themselves; this gate reads them, and only from a working tree that matches HEAD where they live.',
        judge: (repo) => {
            const reasons: Reason[] = [];
            // The judges below read the working tree; their verdict is HEAD's only while it matches HEAD there (A-94).
            const uncommitted = repo.recordInputsUncommitted;
            if (uncommitted === null) reasons.push({ code: 'RECORDS_NOT_AS_COMMITTED', detail: 'git could not say whether the working tree matches HEAD' });
            else if (uncommitted.length > 0) {
                const shown = uncommitted.slice(0, 5).join(', ');
                reasons.push({ code: 'RECORDS_NOT_AS_COMMITTED', detail: `${uncommitted.length} path(s) differ from HEAD: ${shown}${uncommitted.length > 5 ? ', …' : ''}` });
            }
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
            'Follow docs/deployment.md, "Switching the embedding model": deploy with TEI serving nomic-embed-text-v1.5 at a pinned revision; let the embedding-backfill job verify every workspace (`node dist/embeddings-admin.mjs status` says READY TO RETIRE); retire the old revision (`retire <old> --confirm`, audited per workspace); run `node dist/embedding-calibration.mjs` and land a reviewed CALIBRATED_COSINE_THRESHOLDS row (or record why the default stands) from its report; its latency gate must pass.',
        evidence: 'The status and retire output (counts), the calibration report, and the pull request that recorded the thresholds.',
        fields: `\`revision\` (must be \`${PRODUCTION_EMBEDDING_REVISION}\`), \`vectorsRebuiltAt\`, \`oldRevisionDeleted: true\`, \`thresholdsCalibrated: true\`, \`searchP95Ms\``,
        outcome: (r) => (r.revision === PRODUCTION_EMBEDDING_REVISION ? [] : [{ code: 'EMBEDDING_REVISION_NOT_PRODUCTION' }]),
    }),

    // ── Production operations and public pages ────────────────────────────────────────────────────────────────────
    {
        id: 'deployment-files',
        kind: 'REPO',
        stage: 'operations',
        title: 'The deployment is in the repository: the compose file, the deploy set, apply, drift and the VM workflows',
        source: '7.4; D47',
        whatYouDo: 'Nothing by hand: this checks HEAD holds every file the deploy set lists, the apply and drift scripts and the three dispatch workflows, and that the compose file reads.',
        evidence: 'The committed files themselves; this gate reads them.',
        judge: (repo) => {
            const reasons: Reason[] = repo.deployment.missing.map((rel) => ({ code: 'DEPLOY_FILE_MISSING' as const, detail: rel }));
            if (repo.deployment.composeProblem !== null) reasons.push({ code: 'DEPLOY_COMPOSE_UNREADABLE', detail: repo.deployment.composeProblem });
            return { reasons };
        },
    },
    {
        id: 'web-memory',
        kind: 'REPO',
        stage: 'operations',
        title: 'The web container holds the source readers at their worst, beside its own heap, on every host',
        source: 'A-40 and its review',
        whatYouDo:
            'An owner decision. A source upload is read in the web process, so its readers\' memory is the web container\'s: its stated V8 heap, Node\'s memory outside the heap and the readers at their worst (one read running, its upload and its worker or archive, and the reads allowed to wait) must fit under the web service\'s mem_limit, or one hostile upload can have the kernel kill the web tier. The readers\' bounds are sized to read a 150,000-word Word manuscript, so make the room in the deployment: raise the web mem_limit (on the Mac Mini within the 12 GB OrbStack is given, which may mean lowering another service), lower the web\'s V8 heap, or run the source readers in a container of their own with its own limit. This gate reads the compose files as committed and passes once the sum fits on both hosts.',
        evidence: 'The committed compose files and the readers\' bounds; this gate computes the sum.',
        judge: (repo) => {
            if ('problem' in repo.webMemory) return { reasons: [{ code: 'WEB_MEMORY_UNREADABLE', detail: repo.webMemory.problem }] };
            const reasons: Reason[] = repo.webMemory.hosts
                .filter((h) => !h.fits)
                .map((h) => ({ code: 'WEB_MEMORY_OVER_LIMIT' as const, detail: `${h.host}: ${h.heapMb} (heap) + ${h.headroomMb} (Node outside its heap) + ${h.parseMb} (the source readers) = ${h.usedMb} MB of ${h.limitMb} MB` }));
            return { reasons };
        },
    },
    recordGate({
        id: 'staging',
        kind: 'RECORD',
        stage: 'operations',
        title: 'A staging environment that mirrors production',
        source: '7.4',
        whatYouDo:
            'There is no staging while the service is self-hosted on the Mac Mini (D47, 2026-12-11), so this stays open. Once on the VM, follow docs/deployment.md, "Staging": the same compose file and images as production, its own project, env file, data and hostname (standard-beta retention only there), deployed first with the VM apply workflow (environment staging).',
        evidence: 'docs/deployment.md and the VM apply run that deployed staging.',
        fields: '`mirrorsProduction: true`',
    }),
    recordGate({
        id: 'backup-restore',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Backups, with a restore tested',
        source: '7.4; docs/backup-restore.md',
        whatYouDo:
            'Backups are off while the service is self-hosted on the Mac Mini (D47, 2026-12-11), so this fails BACKUPS_NOT_IN_SERVICE whatever the record says. To pass it: turn backups on (BACKUPS_IN_SERVICE in a reviewed pull request), follow docs/backup-restore.md, "Production backups" (backup.env, the age keys, the nightly encrypted dump off-site, kept 35 days), then run the restore drill, which restores the newest backup into a scratch database and verifies rows, every workspace key and every audit chain.',
        evidence: 'The restore-drill run\'s log (counts and VERIFIED, no data).',
        fields: '`restoreTestedAt`, `restoredRowsVerified: true`',
        freshAt: (r) => [r.restoreTestedAt],
        // D47: no backups while self-hosted; a record cannot pass while BACKUPS_IN_SERVICE is false at HEAD.
        outcome: (_r, inputs) => (inputs.repo.backupsInService ? [] : [{ code: 'BACKUPS_NOT_IN_SERVICE' }]),
    }),
    recordGate({
        id: 'alerting',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Uptime and error alerts reach someone',
        source: '7.4',
        whatYouDo:
            'Follow docs/operations/monitoring.md: monitors on /api/livez and /api/readyz for production (through the tunnel on the Mac Mini), Sentry alert rules on new issues and error rate, the backup heartbeat once backups are on, and a test alert of each kind received by the person on call.',
        evidence: 'The monitor and alert-rule list (names only) and the test alerts received.',
        fields: '`uptimeAlerts: true`, `errorAlerts: true`, `testAlertReceivedAt`',
        freshAt: (r) => [r.testAlertReceivedAt],
    }),
    recordGate({
        id: 'status-page',
        kind: 'RECORD',
        stage: 'operations',
        title: 'A public status page',
        source: '7.4',
        whatYouDo: 'Follow docs/operations/monitoring.md, "The status page": publish status.prosveta.club from the uptime provider, fed by the production monitors.',
        evidence: 'The status page itself.',
        fields: '`url` (https)',
    }),
    recordGate({
        id: 'dast-and-scans',
        kind: 'RECORD',
        stage: 'operations',
        title: 'Authenticated DAST nightly; dependency and container scans blocking',
        source: '7.H item 2',
        whatYouDo: 'Confirm the nightly DAST workflow (.github/workflows/dast.yml, docs/operations/dast.md: this commit\'s production build booted in CI, signed in as an author, an OWASP ZAP baseline scan of the workspace pages and the API\'s reads; an unlisted alert or any High fails it) ran green, and that the dependency (npm audit, CI\'s Security job) and container (Trivy, CI\'s Docker job) gates block a merge. Production is never scanned (owner decision 2026-12-11).',
        evidence: 'The DAST workflow (.github/workflows/dast.yml) and a recent green run\'s URL.',
        fields: '`dastWorkflow`, `dastAuthenticated: true`, `dastNightly: true`, `dependencyScanBlocking: true`, `containerScanBlocking: true`',
    }),
    recordGate({
        id: 'release-procedure',
        kind: 'RECORD',
        stage: 'operations',
        title: 'The release procedure: migrations forward-only, and the two-deploy enum rule',
        source: '7.4 (migrations as forward-only); 7.H item 10; issue #50 item 1',
        whatYouDo:
            'Read docs/deployment.md, "Releasing": migrations only go forward (a bad one is fixed by the next migration, never rolled back; apply runs them before the new app starts); a new enum value ships in two deploys, first the code that reads it, then the code that writes it. Record that file as the procedure.',
        evidence: 'The release procedure (docs/deployment.md, committed in this repository).',
        fields: '`releaseProcedure`, `forwardOnlyMigrations: true`, `twoDeployEnumRule: true`',
    }),
    recordGate({
        id: 'incident-response',
        kind: 'RECORD',
        stage: 'operations',
        title: 'An incident runbook and an on-call rota',
        source: '7.H item 7',
        whatYouDo: 'Read docs/operations/incident-response.md (who is paged, the first hour, the kill switches: AI_DISABLED, Stripe, sign-in, a rollback) and set the on-call rota.',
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
            'Publish the privacy policy (author text never trains models, and reaches the model provider under zero retention), the sub-processor list (the research agent\'s web search, through Anthropic, included), the terms, and the AI-use statement an author can show a publisher.',
        evidence: 'The four published pages.',
        fields: '`privacyPolicy`, `subProcessors`, `terms`, `aiUseStatement` (each https), `privacyStatesNoTraining: true`, `privacyStatesZeroRetention: true`',
        // 7.4: the pages carry the draft marker until counsel reviews them; a record cannot pass while they do.
        outcome: (_r, inputs) => (inputs.repo.legalPagesDraft ? [{ code: 'LEGAL_PAGES_DRAFT' }] : []),
    }),
    recordGate({
        id: 'ai-use-record',
        kind: 'RECORD',
        stage: 'operations',
        title: 'The per-book AI-use record: exportable, and true to the ledger',
        source: '7.4 (the AI-use statement\'s exportable per-book record)',
        whatYouDo:
            'On the production host, export one book\'s AI-use record (what the product did and did not write, drawn from AiCallLog and the version sources) and check it against that book\'s own calls and versions.',
        evidence: 'The exported record and a note of what it was checked against.',
        fields: '`verifiedAt`, `perBookExportAvailable: true`, `matchesCallLogAndVersionSources: true`',
        freshAt: (r) => [r.verifiedAt],
    }),
    recordGate({
        id: 'help-site',
        kind: 'RECORD',
        stage: 'operations',
        title: 'The help site published: a guide per page, and the how-tos',
        source: '7.4 (help site)',
        whatYouDo: 'Publish the help site (docs-site.yml), written for authors, with a guide for every page of the product and the how-tos.',
        evidence: 'The published site.',
        fields: '`url` (https), `guidePerPage: true`, `howTosPublished: true`',
    }),
    recordGate({
        id: 'gdpr',
        kind: 'RECORD',
        stage: 'operations',
        title: 'GDPR: export, deletion, the DPA and records of processing',
        source: '7.H item 6',
        whatYouDo: 'Confirm the workspace export and deletion work end to end in production, publish the data processing agreement, and write the records of processing.',
        evidence: 'The DPA and the records of processing: the drafts are docs/legal/dpa.md and docs/legal/records-of-processing.md (7.H-a), each pending legal review.',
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
            const missing = configuredSocialProviders(wholeEnvironment(inputs.env)).filter((id) => !r.providers[id]);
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
        whatYouDo: 'Follow docs/operations/load-test.md: run `npm run load:http` with 100 authors (ten times the expected launch concurrency of about ten, owner decision 2026-12-11), streaming interview rounds included, on the Mac Mini itself (the figures in that doc are a Linux VM\'s) BEFORE production takes traffic or in a maintenance window with production stopped, never beside the live service: the published web image of the launch commit in the scratch Compose project `scripts/load-test/docker-compose.load-test.yml` (PgBouncer, the Mac\'s 2,112 MB limit and 896 MB heap, a scratch database named in DATABASE_URL, no tunnel connector), with the stubbed model at a real model\'s latency, and confirm stream capacity is enforced: every refusal named (429 STREAM_CAPACITY past it), every accepted stream completed, nothing failed or hung.',
        evidence: 'The load test\'s JSON report (`--out`) and its summary.',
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
        evidence: 'Notes of each check. Built in 7.H-a: tests/integration/sign-up.test.ts (throttling), tests/integration/billing.test.ts and tests/guards/model-calls-pass-the-ledger.test.ts (the ceiling), tests/rendered/model-refusal.test.tsx (refusals).',
        fields: '`signUpThrottling: true`, `freeTierCostCeiling: true`, `providerRefusalsSurfaced: true`',
    }),
    recordGate({
        id: 'billing-edge-cases',
        kind: 'RECORD',
        stage: 'reviews',
        title: 'Billing edge cases',
        source: '7.H item 5; D43',
        whatYouDo: 'Walk a failed payment, a downgrade with books over the limit (read-only, never deleted) and a refund through end to end.',
        evidence: 'Notes of each walk. Built (D48, 7.H-a): tests/integration/billing.test.ts and book-writability.test.ts; the refund runbook in docs/operations/incident-response.md.',
        fields: '`failedPayment: true`, `downgradeOverLimitReadOnly: true`, `refund: true`',
    }),
    {
        id: 'trademark-review',
        kind: 'REPO',
        stage: 'reviews',
        title: 'Counsel signs off the craft-framework list and the wording',
        source: '7.H item 12; D41; 6.H item 5',
        whatYouDo:
            'Send docs/launch-reviews/trademark-review.md to counsel, make any change they ask for, and record their sign-off in its Sign-off table by a merged pull request. The commit they reviewed must be in the history of what ships, and nothing they reviewed (the framework-name list and its scan, the packs, templates, readiness model, materials vocabulary, sample book, message catalogue and help site) may change after it, or the sign-off no longer covers what ships. The pattern wording is not part of it: it is reviewed in its own brief, docs/launch-reviews/pattern-review.md, before the pattern feature is released.',
        evidence: 'The brief\'s Sign-off table as committed (this gate reads it, and asks git about its commit).',
        judge: (repo, today) => {
            if (repo.trademarkReview === null) return { reasons: [{ code: 'REVIEW_MISSING' }] };
            const reasons = reviewReasons(judgeTrademarkReview(repo.trademarkReview, today));
            const c = repo.trademarkCommit;
            if (c && c.standing === 'NOT_A_COMMIT') reasons.push({ code: 'REVIEW_COMMIT_NOT_FOUND' });
            if (c && c.standing === 'NOT_IN_HISTORY') reasons.push({ code: 'REVIEW_COMMIT_NOT_IN_HISTORY' });
            if (c && c.standing === 'UNANSWERED') reasons.push({ code: 'REVIEW_COMMIT_UNANSWERED' });
            if (c && c.standing === 'REVIEWED_PATHS_CHANGED') {
                const shown = c.changed.slice(0, 10);
                reasons.push({ code: 'REVIEW_STALE', detail: `${c.changed.length} file(s) changed: ${shown.join(', ')}${c.changed.length > shown.length ? ', …' : ''}` });
            }
            return { reasons };
        },
    },

    // ── The owner tests it ───────────────────────────────────────────────────────────────────────────────────────
    recordGate({
        id: 'owner-test',
        kind: 'RECORD',
        stage: 'owner-test',
        title: 'The owner\'s own end-to-end test of the product, exports and readiness checklists included',
        source: 'D45 (replaces 7.H items 8, 9 and 11: the closed beta, the author trial, the output review)',
        whatYouDo:
            'Use the product end to end as an author would: sign in, the first session, the bible, the maps, interviews, the manuscript, every export format (DOCX, EPUB, print PDF, Markdown) and the readiness checklists on both publishing paths. Fix or answer what you find. docs/launch-reviews/output-review.md is a brief you may still use.',
        evidence: 'Your notes, or the list of issues found and how each was fixed or answered. There is no minimum count.',
        fields: '`exportsTested: true`, `readinessChecklistsTested: true`, optional `issues`: `{ summary, resolution: { pullRequest } | { answer } }`',
    }),
    recordGate({
        id: 'injection-redteam',
        kind: 'RECORD',
        stage: 'owner-test',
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
        id: 'game-off',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Game projects are off',
        source: 'D68, D74',
        whatYouDo: 'Leave GAME unset (or off): the launch is of books. Games have a release of their own.',
        evidence: 'The production env file.',
        judge: (env) => {
            const v = env.GAME?.trim();
            if (!present(v) || v === 'off') return { reasons: [] };
            return { reasons: [{ code: v === 'on' ? 'GAME_ON' : 'GAME_INVALID' }] };
        },
    },
    {
        id: 'patterns-off',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Story patterns are off',
        source: 'D51, D65',
        whatYouDo: 'Leave PATTERNS unset (or off): story patterns have a release of their own (8.H).',
        evidence: 'The production env file.',
        judge: (env) => {
            const v = env.PATTERNS?.trim();
            if (!present(v) || v === 'off') return { reasons: [] };
            return { reasons: [{ code: v === 'on' ? 'PATTERNS_ON' : 'PATTERNS_INVALID' }] };
        },
    },
    {
        id: 'pattern-catalogue-review-off',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The catalogue review page is off',
        source: 'D111',
        whatYouDo: 'Leave PATTERN_CATALOGUE_REVIEW unset (or off).',
        evidence: 'The production env file.',
        judge: (env) => {
            const v = env.PATTERN_CATALOGUE_REVIEW?.trim();
            if (!present(v) || v === 'off') return { reasons: [] };
            return { reasons: [{ code: v === 'on' ? 'PATTERN_CATALOGUE_REVIEW_ON' : 'PATTERN_CATALOGUE_REVIEW_INVALID' }] };
        },
    },
    {
        id: 'rate-limits-on',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Rate limits on',
        source: '0.4 (the three rate-limit tiers); 2.H (model calls a minute)',
        whatYouDo: 'Leave RATE_LIMIT_ENABLED unset (or 1).',
        evidence: 'The production env file.',
        judge: (env) => ({ reasons: switchReasons(env.RATE_LIMIT_ENABLED, ['0', '1'], '1', 'RATE_LIMITS_OFF') }),
    },
    {
        id: 'av-scan-strict',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Virus scanning strict',
        source: '0.4 (ClamAV); 1.3; 6.2',
        whatYouDo: 'Leave AV_SCAN_MODE unset (or strict).',
        evidence: 'The production env file.',
        judge: (env) => ({ reasons: switchReasons(env.AV_SCAN_MODE, ['strict', 'permissive', 'disabled'], 'strict', 'AV_SCAN_NOT_STRICT') }),
    },
    {
        id: 'emails-on',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Emails on, and delivered',
        source: 'D44',
        whatYouDo: 'Leave EMAILS unset (or on), and set SMTP_HOST so mail leaves the process (unset, it goes to the console sink).',
        evidence: 'The production env file.',
        judge: (env) => ({
            reasons: [...switchReasons(env.EMAILS, ['on', 'off'], 'on', 'EMAILS_OFF'), ...(present(env.SMTP_HOST) ? [] : [{ code: 'SMTP_HOST_MISSING' as const }])],
        }),
    },
    {
        id: 'prose-checks-on',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Prose checks on',
        source: 'D34',
        whatYouDo: 'Leave PROSE_CHECKS unset (or on).',
        evidence: 'The production env file.',
        judge: (env) => ({ reasons: switchReasons(env.PROSE_CHECKS, ['on', 'off'], 'on', 'PROSE_CHECKS_OFF') }),
    },
    {
        id: 'error-reporting',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'Errors reported (Sentry)',
        source: '7.4 (uptime and error alerts); 0.4',
        whatYouDo: 'Set SENTRY_DSN, so errors are reported and the error alerts have something to read.',
        evidence: 'The production env file.',
        judge: (env) => ({ reasons: present(env.SENTRY_DSN) && isUrl(env.SENTRY_DSN) ? [] : [{ code: 'SENTRY_DSN_MISSING' }] }),
    },
    {
        id: 'exporter-starts',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The exporter\'s start-up checks accept the environment',
        source: 'D39; D42; src/lib/startup-checks.ts (exporterConfigProblems)',
        whatYouDo: 'Fix whatever the exporter would refuse to start with, judged over its image\'s own settings (deploy/exporter/Dockerfile) with the env file on top, as the container sees them.',
        evidence: 'The production env file.',
        judge: (env) => ({
            reasons: exporterConfigProblems({ ...EXPORTER_IMAGE_ENV, ...env, NODE_ENV: 'production' }).map((p) => ({ code: 'EXPORTER_REFUSED' as const, detail: p })),
        }),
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
            const configured = configuredSocialProviders(wholeEnvironment(env));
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
            const config = resolveEmbeddingConfig({ ...env, ...editionVariables(env), NODE_ENV: 'production' });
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
        id: 'compose-variables',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The env file holds what the production compose file requires',
        source: '7.4 (D47); deploy/docker-compose.prod.yml',
        whatYouDo: 'Set every variable the compose file requires: the two service passwords (letters, digits, - and _, at least 24), the data key, the auth secret and TEI_MODEL_REVISION (the model repository\'s commit, docs/deployment.md).',
        evidence: 'The production env file.',
        judge: (env) => {
            const reasons: Reason[] = [];
            for (const name of COMPOSE_ENV_FILE_VARIABLES) if (!present(env[name])) reasons.push({ code: 'COMPOSE_VARIABLE_MISSING', detail: name });
            for (const name of COMPOSE_URL_PASSWORDS) if (present(env[name]) && !URL_SAFE_PASSWORD.test(env[name])) reasons.push({ code: 'COMPOSE_PASSWORD_NOT_URL_SAFE', detail: name });
            if (present(env.TEI_MODEL_REVISION) && !/^[0-9a-f]{40}$/.test(env.TEI_MODEL_REVISION)) reasons.push({ code: 'TEI_REVISION_NOT_A_COMMIT' });
            return { reasons };
        },
    },
    {
        id: 'production-starts',
        kind: 'CONFIG',
        stage: 'launch-day',
        title: 'The production start-up checks accept the environment',
        source: 'src/lib/startup-checks.ts; src/env-schema.ts (the schema src/env.ts validates at load)',
        whatYouDo:
            'Fix whatever the web tier, the worker and the exporter would refuse to start with: the start-up checks, and the schema every process validates its environment against when it loads (judged as NODE_ENV=production, the images\' own setting).',
        evidence: 'The production env file.',
        judge: (env) => {
            const reasons: Reason[] = [];
            if (present(env.NODE_ENV) && env.NODE_ENV.trim() !== 'production') reasons.push({ code: 'NODE_ENV_NOT_PRODUCTION' });
            const asProduction: EnvRecord = { ...env, NODE_ENV: 'production', NEXT_PHASE: undefined };
            // The desktop edition's rules would pass a set-up no hosted service may run (no sign-in provider, no
            // address of its own): naming it is this gate's failure, and its other rules say nothing about a launch.
            if (editionIsReadable(env) && !capabilities(wholeEnvironment(env)).launchGate) return { reasons: [...reasons, { code: 'EDITION_NOT_HOSTED' }] };
            const startup = startupProblems(asProduction);
            for (const p of startup) reasons.push({ code: 'STARTUP_REFUSED', detail: p });
            // Every process also validates src/env.ts's schema at load (audit A-93): a variable it refuses stops the
            // process before the start-up checks run. Named only (never its value), and only where the start-up
            // checks have not already named it.
            for (const name of serverEnvRefusals(asProduction)) {
                if (startup.some((p) => new RegExp(`\\b${name}\\b`).test(p))) continue;
                reasons.push({ code: 'STARTUP_REFUSED', detail: `${name} is refused by the env schema (src/env-schema.ts): every process would exit at load.` });
            }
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
    for (const p of repoPathEvidence(r)) if (!inputs.repoPathCommitted(p)) reasons.push({ code: 'EVIDENCE_MISSING', detail: p });
    const maxAge = (RECORD_MAX_AGE_DAYS as Partial<Record<RecordGateId, number>>)[g.id];
    if (maxAge !== undefined) {
        const dates = (g.freshAt as ((x: AnyGateRecord) => string[]) | undefined)?.(r) ?? [r.recordedAt];
        const oldest = [...dates].sort()[0];
        if (oldest && daysBetween(oldest, inputs.today) > maxAge) reasons.push({ code: 'STALE', detail: `${daysBetween(oldest, inputs.today)} days old; at most ${maxAge}` });
    }
    reasons.push(...((g.outcome as ((x: AnyGateRecord, i: ChecklistInputs) => Reason[]) | undefined)?.(r, inputs) ?? []));
    // A valid record whose only open question is one the env file answers is NOT CHECKED without it, never a FAIL.
    if (reasons.length > 0 && reasons.every((x) => x.code === 'PROVIDERS_NEED_ENV')) return { status: 'NOT_CHECKED', reasons };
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

/**
 * The REPO and RECORD gates' standing without an env file (`--no-config`, the Launch check workflow): `ok` when every
 * one of them passes but those whose only open question is the env file's (NOT CHECKED, `PROVIDERS_NEED_ENV`). Never a
 * launch verdict: the CONFIG gates are not judged.
 */
export function repoAndRecordStanding(results: readonly GateResult[]): { ok: boolean; passed: number; envOnly: number; total: number } {
    const judged = results.filter((r) => r.kind !== 'CONFIG');
    const passed = judged.filter((r) => r.status === 'PASS').length;
    const envOnly = judged.filter((r) => r.status === 'NOT_CHECKED').length;
    return { ok: passed > 0 && passed + envOnly === judged.length, passed, envOnly, total: judged.length };
}
