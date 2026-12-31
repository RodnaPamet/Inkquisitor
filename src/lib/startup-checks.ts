/**
 * What production refuses to start without.
 *
 * Every platform-service variable is optional with a safe DEVELOPMENT
 * default. A default that points at local infrastructure (the compose Redis,
 * a temp-directory file store, no virus scanner) is exactly wrong in
 * production, so this is the list a production process must have instead.
 *
 * It is a pure function of the environment so it is unit-tested directly,
 * and it is asked in two places, because they are two processes:
 *   - the web tier, `src/instrumentation.ts`;
 *   - the worker, `scripts/worker.ts`, which never loads the Next hook.
 * Both exit 1 with `[startup] FATAL: …` on any problem. The env schema
 * (`src/env.ts`) repeats the REDIS_URL rule for a process with validation
 * on; this list is what holds when `SKIP_ENV_VALIDATION=1` leaks into a
 * runtime container, which is the one variable an image is most likely to
 * carry, because the build sets it on purpose.
 *
 * THE EDITION'S OWN RULES (`editionConfigProblems`, 10.3) are the part asked
 * WHATEVER NODE_ENV says: which variables the local edition refuses, and the
 * ones only it may set. A desktop application is no less one for having been
 * started in development.
 *
 * A new required variable is added here, in `.env.example` (with the note
 * that production requires it) and in a case of
 * `tests/unit/platform/startup-checks.test.ts`.
 */

import { isNextProductionBuild } from './build-phase';
import { DEV_FALLBACK_DATA_ENCRYPTION_KEY, MIN_DATA_ENCRYPTION_KEY_LENGTH } from './security/encryption-constants';
import { DEV_FALLBACK_AUTH_SECRET, MIN_AUTH_SECRET_LENGTH } from './auth/auth-constants';
import { embeddingConfigProblems } from './ai/embeddings/config';
import { aiConfigProblems, aiConfigWarnings } from './ai/config';
import { stubModelProblems } from './ai/model-stub';
import { editionIsReadable, editionVariableProblems, isLocalEdition, isTestServer, testServerRule, wholeEnvironment } from './edition';
import { packRecordModeOf } from './interview/pack-records-config';
import { retentionConfigProblems } from './ai/call-log-retention';
import { cosineThresholdsConfigProblems } from './interview/dedupe-thresholds';
import { billingConfigProblems } from './billing/billing-config';
import { gameConfigProblems } from './game/switch';
import { patternsConfigProblems } from './patterns/switch';
import { toolsOffered } from './game/tools-offered';
import { SOCIAL_PROVIDER_VARIABLES, socialProviderConfigProblems, socialProviderWarnings, testSignInProblems } from './auth/social-providers';
import { operationsConfigWarnings } from './operations/config';

export { MIN_AUTH_SECRET_LENGTH };

/** The environment as a plain record (`process.env`, or a test's object). */
export type EnvRecord = Readonly<Record<string, string | undefined>>;

const present = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '';

const REDIS_REQUIRED = 'REDIS_URL is required: rate limits and the job queue depend on it.';

/** The two secrets every deployment and every local copy holds: long enough, and not the ones the repository publishes. */
function secretProblems(e: EnvRecord): string[] {
    const problems: string[] = [];
    if (!present(e.AUTH_SECRET) || e.AUTH_SECRET.length < MIN_AUTH_SECRET_LENGTH) {
        problems.push(
            `AUTH_SECRET is required, at least ${MIN_AUTH_SECRET_LENGTH} characters: it signs every session. ` +
                'Generate one with: openssl rand -base64 48',
        );
    } else if (e.AUTH_SECRET === DEV_FALLBACK_AUTH_SECRET) {
        problems.push('AUTH_SECRET is the documented development fallback; set a secret of your own.');
    }
    if (!present(e.DATA_ENCRYPTION_KEY) || e.DATA_ENCRYPTION_KEY.length < MIN_DATA_ENCRYPTION_KEY_LENGTH) {
        problems.push(
            `DATA_ENCRYPTION_KEY is required, at least ${MIN_DATA_ENCRYPTION_KEY_LENGTH} characters: it wraps every ` +
                "workspace's data key. Generate one with: openssl rand -base64 48",
        );
    } else if (e.DATA_ENCRYPTION_KEY === DEV_FALLBACK_DATA_ENCRYPTION_KEY) {
        problems.push('DATA_ENCRYPTION_KEY is the documented development fallback; set a key of your own.');
    }
    return problems;
}

/** The local edition's one kind of address: this computer by name, over http, with its port. */
const LOCAL_ADDRESS = /^http:\/\/localhost:\d{1,5}\/?$/;

/**
 * Every reason this environment does not fit the edition it names (10.3, D70), WHATEVER NODE_ENV says; empty when it
 * does. By name and rule, never a value. A value that names no edition is the one refusal: nothing else can be judged.
 *
 * online   refuses the two variables only the local edition has. Everything else is `productionConfigProblems`'.
 * local    refuses what would reach outside this computer or prove nobody: a sign-in provider, Stripe, a mail server,
 *          Upstash, a trusted proxy, an address other than http://localhost:<port>; and the test sign-in and the stubbed
 *          model outside its own test lane. It does NOT ask for a sign-in provider, a model key, a retention mode or a
 *          virus scanner. It still asks for both secrets, and for Redis until 11.2 takes it away.
 */
export function editionConfigProblems(e: EnvRecord): string[] {
    if (isNextProductionBuild(e)) return [];
    const own = editionVariableProblems(e);
    const whole = wholeEnvironment(e);
    if (!editionIsReadable(e) || !isLocalEdition(whole)) return own;
    const problems = [...own];

    const refused: ReadonlyArray<readonly [name: string, why: string]> = [
        ...Object.values(SOCIAL_PROVIDER_VARIABLES).flat().map((name) => [name, 'it signs in one person, on this computer, with no provider'] as const),
        ['STRIPE_SECRET_KEY', 'it has no plans and takes no payment'],
        ['SMTP_HOST', 'it sends no email'],
        ...Object.keys(e).filter((name) => name.startsWith('UPSTASH_')).sort().map((name) => [name, 'its counts and locks stay in its own process'] as const),
    ];
    for (const [name, why] of refused) if (present(e[name])) problems.push(`${name} is refused in the local edition: ${why}. Unset it.`);

    if (present(e.TRUSTED_PROXY_HOPS) && Number(e.TRUSTED_PROXY_HOPS) !== 0) {
        problems.push('TRUSTED_PROXY_HOPS must be 0 (or unset) in the local edition: no proxy stands in front of it, so a forwarded address is whatever the caller wrote.');
    }
    for (const name of ['APP_URL', 'NEXTAUTH_URL'] as const) {
        if (!LOCAL_ADDRESS.test(e[name] ?? '')) problems.push(`${name} must be http://localhost:<port> in the local edition: it answers this computer and nothing else.`);
    }
    problems.push(...testSignInProblems(whole), ...stubModelProblems(whole), ...secretProblems(e));
    if (!present(e.REDIS_URL)) problems.push(REDIS_REQUIRED);
    return problems;
}

/** Every reason this process must not start: the edition's rules, then production's, each said once. */
export function startupProblems(e: EnvRecord): string[] {
    return [...new Set([...editionConfigProblems(e), ...productionConfigProblems(e)])];
}

/** Every reason this environment is not fit to run production. Empty when it is. */
export function productionConfigProblems(e: EnvRecord): string[] {
    if (e.NODE_ENV !== 'production') return [];
    // `next build` is not a running production process: it holds none of the
    // runtime configuration, and the server it builds is checked when it starts.
    if (isNextProductionBuild(e)) return [];
    // Which rules apply depends on the edition: one that cannot be read is the one problem worth naming.
    if (!editionIsReadable(e)) return editionVariableProblems(e);
    const whole = wholeEnvironment(e);
    const local = isLocalEdition(whole);
    const problems: string[] = [];

    if (!present(e.DATABASE_URL)) problems.push('DATABASE_URL is required.');

    if (!present(e.REDIS_URL)) {
        problems.push(REDIS_REQUIRED);
    } else {
        try {
            if (!new URL(e.REDIS_URL).password) {
                problems.push('REDIS_URL must carry a password (redis://:PASSWORD@HOST:6379).');
            }
        } catch {
            problems.push('REDIS_URL is not a valid URL.');
        }
    }

    if (e.STORAGE_PROVIDER === 's3') {
        if (!present(e.S3_BUCKET)) problems.push('S3_BUCKET is required when STORAGE_PROVIDER=s3.');
    } else if (!present(e.FILE_STORAGE_ROOT)) {
        // Local storage's development default is a folder under the OS temp
        // directory, which a container loses on restart.
        problems.push(
            'FILE_STORAGE_ROOT is required for local storage (STORAGE_PROVIDER unset or local): point it at a ' +
                'persistent volume, or set STORAGE_PROVIDER=s3.',
        );
    }

    // The local edition ships no scanner (11.x): what a person opens on their own computer is theirs to trust.
    if (!local && e.AV_SCAN_MODE !== 'disabled' && !present(e.CLAMAV_HOST)) {
        problems.push(
            'CLAMAV_HOST is required unless AV_SCAN_MODE=disabled: without a scanner every upload stays unscanned ' +
                'and, in strict mode, undownloadable.',
        );
    }

    // ── Identity and encryption (Phase 0.3) ──
    problems.push(...secretProblems(e));
    if (!present(e.NEXTAUTH_URL)) {
        problems.push('NEXTAUTH_URL is required: sign-in callbacks are built on it (https://your.host).');
    }
    // ── Sign-in (owner decision 2026-12-10): social only. A provider set in
    // part, no provider at all, or the test sign-in on a real host.
    // src/lib/auth/social-providers.ts is the one reading.
    problems.push(...socialProviderConfigProblems(whole));

    // ── Embeddings (subphase 2.0): never the stub, and a TEI route that is
    // whole and inside the deployment. src/lib/ai/embeddings/config.ts is the
    // one reading of these variables; the factory asks it too.
    problems.push(...embeddingConfigProblems(whole));

    // ── The model layer (Phase 2.1, amended in 2.2): the provider key is
    // required (the question engine calls a model) unless AI_DISABLED=1; a key
    // only with a declared retention mode (D5, amended 2026-11-19); no ambient
    // SDK headers; a well-formed ceiling and kill switch.
    // src/lib/ai/config.ts is the one reading.
    problems.push(...aiConfigProblems(whole));
    // The call log's retention (Phase 2.H): a whole number of days, at least the database's floor.
    problems.push(...retentionConfigProblems(e.AI_CALL_LOG_RETENTION_DAYS));
    // Deduplication's per-revision cosine thresholds (Phase 2.H): what the parse
    // refuses would otherwise throw in every round's generation.
    problems.push(...cosineThresholdsConfigProblems(e.DEDUPE_COSINE_THRESHOLDS));

    // ── Interview packs (D11, D13): production mounts a pack only on a real
    // model's evaluation record. The model stub of a test server is the one
    // exception (`packRecordModeOf`); this holds it to a test server whatever
    // that rule says, so no edit to it can open a real host or a desktop app.
    if (packRecordModeOf(whole) === 'structural' && !isTestServer(e)) {
        problems.push(
            'Interview packs would mount on structural evaluation records, which only a test server with ' +
                `AI_MODEL_STUB=1 may do (D13): ${testServerRule(whole)}.`,
        );
    }

    // ── Billing (Phase 7.1, D43): a Stripe key only with its webhook secret and both plans' prices.
    // src/lib/billing/billing-config.ts is the one reading.
    problems.push(...billingConfigProblems(e));

    // ── Game projects (12.1, D74): `GAME=on` on a real host only once they are released. src/lib/game/switch.ts is the
    // one reading.
    problems.push(...gameConfigProblems(e));

    // ── Story patterns (8.2, D65): `PATTERNS=on` on a real host only once they are released. src/lib/patterns/switch.ts
    // is the one reading.
    problems.push(...patternsConfigProblems(e));

    if (present(e.UPSTASH_REDIS_REST_URL) !== present(e.UPSTASH_REDIS_REST_TOKEN)) {
        problems.push(
            'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set together or not at all: with one of them ' +
                'the rate limiter silently falls back to a per-process memory budget.',
        );
    }

    return problems;
}

/**
 * What this production environment runs with but must say out loud at every
 * start: standard model-provider retention during the closed beta
 * (`AI_RETENTION_MODE=standard-beta`, decision D5 amended 2026-11-19), the
 * stubbed model, structural pack records on its loopback test server
 * (D13), and an operations setting set without its pair (2026-12-17).
 * Fixed sentences naming settings, never author text. Empty outside
 * production.
 */
export function productionConfigWarnings(e: EnvRecord): string[] {
    if (e.NODE_ENV !== 'production' || isNextProductionBuild(e)) return [];
    // An edition that cannot be read is refused below; until then there is nothing true to warn about.
    if (!editionIsReadable(e)) return [];
    const whole = wholeEnvironment(e);
    const warnings = [...aiConfigWarnings(whole), ...socialProviderWarnings(whole), ...operationsConfigWarnings(e)];
    if (packRecordModeOf(whole) === 'structural') {
        warnings.push(
            'Interview packs mount on STRUCTURAL evaluation records (D13: the loopback-only model stub). ' +
                'A local test server only; a real deployment mounts a pack only on a real model\'s record (D11).',
        );
    }
    return warnings;
}

/**
 * Refuse to start, on the edition's rules in every environment and on
 * production's in production: report each problem on stderr and exit 1. Before that,
 * report each warning (`[startup] WARN: …`), which never stops the process.
 * `report` and `exit` are seams for the test; the defaults are the real
 * process.
 */
export function enforceProductionConfig(
    e: EnvRecord,
    report: (line: string) => void = (line) => process.stderr.write(line + '\n'),
    exit: (code: number) => void = (code) => process.exit(code),
): void {
    for (const w of productionConfigWarnings(e)) report(`[startup] WARN: ${w}`);
    const problems = startupProblems(e);
    if (problems.length === 0) return;
    for (const p of problems) report(`[startup] FATAL: ${p}`);
    exit(1);
}

/**
 * Phase 6.2 (D39): what the EXPORTER process cannot run without in production, beside everything the worker needs.
 * Its image carries a JRE, EPUBCheck and Chromium; a production exporter missing either path would mark every EPUB
 * "not validated" or fail every print interior, so it refuses to start instead.
 */
export function exporterConfigProblems(e: EnvRecord): string[] {
    if (e.NODE_ENV !== 'production') return [];
    const problems: string[] = [];
    if (!e.EPUBCHECK_JAR) problems.push('EPUBCHECK_JAR is required by the exporter in production (the EPUBCheck jar the image carries).');
    if (!e.EXPORT_CHROMIUM_PATH) problems.push('EXPORT_CHROMIUM_PATH is required by the exporter in production (the Chromium the image carries).');
    if (e.EXPORT_SANDBOX === 'off') problems.push('EXPORT_SANDBOX=off is refused in production: EPUBCheck and Chromium read the author\'s book and run only under bubblewrap there (6.H-b, D42).');
    return problems;
}

/** What the exporter's sandbox probe answered (`probeBwrap` in src/lib/export/sandbox.ts). */
export type SandboxProbe = { ok: true } | { ok: false; why: string };

/**
 * The tools' sandbox at start (6.H-b, D42). With `EXPORT_SANDBOX=off` nothing is probed (production refuses the flag
 * above; anywhere else it is a WARN: the tools run unsandboxed). Otherwise bubblewrap must run here: in production a
 * failing probe is FATAL (the container must allow unprivileged user namespaces), elsewhere a WARN (the tools will
 * not run, and an export that needs one fails SANDBOX_UNAVAILABLE).
 */
export function exporterSandboxCheck(e: EnvRecord, probe: () => SandboxProbe): { problems: string[]; warnings: string[] } {
    if (e.EXPORT_SANDBOX === 'off') {
        return e.NODE_ENV === 'production' ? { problems: [], warnings: [] } : { problems: [], warnings: ['EXPORT_SANDBOX=off: EPUBCheck and Chromium run WITHOUT the bubblewrap sandbox (development only).'] };
    }
    const p = probe();
    if (p.ok) return { problems: [], warnings: [] };
    const line = `bubblewrap (${e.EXPORT_BWRAP_PATH ?? '/usr/bin/bwrap'}) cannot run the tools' sandbox here (${p.why}); the container must allow unprivileged user namespaces (docs/exporter-sandbox.md).`;
    return e.NODE_ENV === 'production' ? { problems: [line], warnings: [] } : { problems: [], warnings: [`${line} EPUBCheck and Chromium will not run; set EXPORT_SANDBOX=off on a development machine to run them unsandboxed.`] };
}

/** The exporter's start: the edition's and production's checks, then its own. */
export function enforceExporterConfig(
    e: EnvRecord,
    probe: () => SandboxProbe,
    report: (line: string) => void = (line) => process.stderr.write(line + '\n'),
    exit: (code: number) => void = (code) => process.exit(code),
): void {
    const sandbox = exporterSandboxCheck(e, probe);
    for (const w of [...productionConfigWarnings(e), ...sandbox.warnings]) report(`[startup] WARN: ${w}`);
    const problems = [...startupProblems(e), ...exporterConfigProblems(e), ...sandbox.problems];
    if (problems.length === 0) return;
    for (const p of problems) report(`[startup] FATAL: ${p}`);
    exit(1);
}

/**
 * Phase 13.2 (D77): what the TOOL HOST refuses to start without, whatever NODE_ENV says. It opens the author's own
 * project, so it is the desktop application's alone; it is not there while the tools are not offered; and a checkpoint
 * kept in the system's temporary folder, the storage's own default, is not one.
 */
export function toolHostConfigProblems(e: EnvRecord): string[] {
    const problems: string[] = [];
    if (!isLocalEdition(e)) problems.push('The tool host runs in the local edition only: the hosted service drives no tool.');
    if (!toolsOffered(e.GAME, e)) problems.push('The tools are not released: the tool host starts only on a test server (src/lib/game/release.ts).');
    if (!e.FILE_STORAGE_ROOT?.trim()) problems.push('FILE_STORAGE_ROOT is required by the tool host: its files must not be in the system\'s temporary folder.');
    return problems;
}

/** The tool host's start: the edition's and production's checks, then its own. */
export function enforceToolHostConfig(e: EnvRecord, report: (line: string) => void = (line) => process.stderr.write(line + '\n'), exit: (code: number) => void = (code) => process.exit(code)): void {
    for (const w of productionConfigWarnings(e)) report(`[startup] WARN: ${w}`);
    const problems = [...startupProblems(e), ...toolHostConfigProblems(e)];
    if (problems.length === 0) return;
    for (const p of problems) report(`[startup] FATAL: ${p}`);
    exit(1);
}
