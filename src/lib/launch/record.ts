/**
 * THE LAUNCH RECORD: `docs/launch-reviews/launch-record.json`, where the owner records each human act a launch gate
 * waits on (a pen test, the closed beta, the author trial, a provider verified live, …). Validated by a STRICT Zod
 * schema built for a given "today" (no date may lie in the future): an unknown gate id, an unknown field, a missing
 * evidence reference, a name that is an email address, are each refused by name.
 *
 * Two kinds of rule, kept apart on purpose:
 *
 *   THE SHAPE OF THE ACT is the schema's. A record that does not describe the act the gate asks for is refused: a
 *   closed beta of fewer than 50 authors, shorter than 28 days, or whose retention target was agreed after it started
 *   is not "the closed beta" (7.H item 8), and is not recorded at all.
 *   THE OUTCOME is the checklist's (`checklist.ts`). A truthful record of an act that went badly — a pen test with
 *   findings still open, a beta that missed its target, a red-team run that failed — is valid and is FAILED by its gate
 *   with a reason. Recording it honestly is never refused.
 *
 * Pure: no clock (today is passed in), no file reads.
 */
import { z } from 'zod';
import { daysBetween, isIsoDate } from './dates';

export const LAUNCH_RECORD_FORMAT = 'inkquisitor-launch-record/1';

/**
 * Who may sign a record (`recordedBy`). Null: any named person (never an email address). A list: only those names.
 * OWNER QUESTION (the implementation note, "Owner questions" 1): the conservative choice is the owner alone.
 */
export const ALLOWED_RECORD_SIGNERS: readonly string[] | null = null;

/** The minimum act each gate's record must describe (roadmap 7.H items 8 and 9; D16). */
export const CLOSED_BETA_MIN_AUTHORS = 50;
export const CLOSED_BETA_MIN_DAYS = 28;
export const AUTHOR_TRIAL_MIN_AUTHORS = 10;
export const AUTHOR_TRIAL_MIN_DAYS = 7;
export const AUTHOR_TRIAL_FRICTION_POINTS = 5;
/** 7.H item 3: ten times expected launch traffic. */
export const LOAD_TEST_MIN_MULTIPLE = 10;

const REPO_PATH = /^(?!\/)(?!.*(^|\/)\.{1,2}(\/|$))[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

function httpsUrlProblem(s: string): string | null {
    let u: URL;
    try {
        u = new URL(s);
    } catch {
        return 'not a URL';
    }
    if (u.protocol !== 'https:') return 'not an https URL';
    if (u.username || u.password) return 'a URL carrying credentials';
    return null;
}

/** An https URL, never one carrying credentials. */
const httpsUrl = z.string().max(2000).superRefine((s, ctx) => {
    const p = httpsUrlProblem(s);
    if (p) ctx.addIssue({ code: 'custom', message: `must be an https URL (${p})` });
});

/** Evidence: an https URL, or a path inside this repository (relative, no `..`). */
export const evidenceRef = z
    .string()
    .min(1, 'evidence is required')
    .max(2000)
    .superRefine((s, ctx) => {
        if (s === '') return;
        if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
            const p = httpsUrlProblem(s);
            if (p) ctx.addIssue({ code: 'custom', message: `evidence must be an https URL or a repository path (${p})` });
        } else if (!REPO_PATH.test(s)) {
            ctx.addIssue({ code: 'custom', message: 'evidence must be an https URL or a repository path (relative, no "..")' });
        }
    });

/** Whether an evidence reference is a repository path (to be checked for existence) rather than a URL. */
export function isRepoPathEvidence(ref: string): boolean {
    return !/^[a-z][a-z0-9+.-]*:/i.test(ref);
}

const personName = z
    .string()
    .trim()
    .min(1, 'a name is required')
    .max(120)
    .refine((s) => !s.includes('@'), 'a name, never an email address')
    .refine((s) => ![...s].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f), 'no control characters');

const shortText = (max: number) =>
    z
        .string()
        .trim()
        .min(1)
        .max(max)
        .refine((s) => !/[\w.+-]+@[\w-]+\.[\w.-]+/.test(s), 'no email address');

/** The schemas for one "today". */
export function recordSchemas(today: string) {
    const pastDate = z
        .string()
        .refine(isIsoDate, 'must be a date written YYYY-MM-DD')
        .refine((s) => !isIsoDate(s) || s <= today, `may not be in the future (today is ${today})`);

    const signer = personName.refine(
        (s) => ALLOWED_RECORD_SIGNERS === null || ALLOWED_RECORD_SIGNERS.includes(s),
        'is not one of the people allowed to sign a launch record (ALLOWED_RECORD_SIGNERS)',
    );

    const common = {
        recordedAt: pastDate,
        recordedBy: signer,
        evidence: evidenceRef,
        notes: shortText(2000).optional(),
    };
    const T = z.literal(true);

    const gates = {
        'pen-test': z.strictObject({
            ...common,
            tester: personName,
            reportDate: pastDate,
            highFound: z.int().min(0),
            mediumFound: z.int().min(0),
            highOpen: z.int().min(0),
            mediumOpen: z.int().min(0),
        }).refine((r) => r.highOpen <= r.highFound && r.mediumOpen <= r.mediumFound, {
            message: 'more findings open than were found',
            path: ['highOpen'],
        }),
        'dast-and-scans': z.strictObject({
            ...common,
            dastWorkflow: evidenceRef,
            dastAuthenticated: T,
            dastNightly: T,
            dependencyScanBlocking: T,
            containerScanBlocking: T,
        }),
        'load-test': z.strictObject({
            ...common,
            ranAt: pastDate,
            trafficMultiple: z.number().min(LOAD_TEST_MIN_MULTIPLE, `at least ${LOAD_TEST_MIN_MULTIPLE} times expected launch traffic`),
            concurrentStreams: z.int().min(1),
            streamCapacityEnforced: T,
        }),
        'abuse-controls': z.strictObject({
            ...common,
            signUpThrottling: T,
            freeTierCostCeiling: T,
            providerRefusalsSurfaced: T,
        }),
        'billing-edge-cases': z.strictObject({
            ...common,
            failedPayment: T,
            downgradeOverLimitReadOnly: T,
            refund: T,
        }),
        gdpr: z.strictObject({
            ...common,
            dataExport: T,
            deletion: T,
            dpa: evidenceRef,
            recordsOfProcessing: evidenceRef,
        }),
        'incident-response': z.strictObject({
            ...common,
            runbook: evidenceRef,
            onCallRota: evidenceRef,
        }),
        'two-deploy-enum-rule': z.strictObject({
            ...common,
            releaseProcedure: evidenceRef,
        }),
        staging: z.strictObject({
            ...common,
            mirrorsProduction: T,
        }),
        'backup-restore': z.strictObject({
            ...common,
            restoreTestedAt: pastDate,
            restoredRowsVerified: T,
        }),
        alerting: z.strictObject({
            ...common,
            uptimeAlerts: T,
            errorAlerts: T,
            testAlertReceivedAt: pastDate,
        }),
        'status-page': z.strictObject({
            ...common,
            url: httpsUrl,
        }),
        'public-pages': z.strictObject({
            ...common,
            privacyPolicy: httpsUrl,
            subProcessors: httpsUrl,
            terms: httpsUrl,
            aiUseStatement: httpsUrl,
            privacyStatesNoTraining: T,
            privacyStatesZeroRetention: T,
        }),
        'embeddings-switch': z.strictObject({
            ...common,
            revision: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:@/+-]{0,127}$/, 'must be an embedding revision'),
            vectorsRebuiltAt: pastDate,
            oldRevisionDeleted: T,
            thresholdsCalibrated: T,
            searchP95Ms: z.number().positive(),
        }),
        'anthropic-evals-run': z.strictObject({
            ...common,
            ranAt: pastDate,
            workflowRun: httpsUrl,
            recordsPullRequest: httpsUrl,
        }),
        'stripe-live-webhook': z.strictObject({
            ...common,
            verifiedAt: pastDate,
            liveMode: T,
            eventTypes: z.array(z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/, 'a Stripe event type')).min(1),
        }),
        'sign-in-providers-live': z
            .strictObject({
                ...common,
                providers: z
                    .strictObject({
                        google: z.strictObject({ verifiedAt: pastDate, evidence: evidenceRef }).optional(),
                        'azure-ad': z.strictObject({ verifiedAt: pastDate, evidence: evidenceRef, xmsEdovEmitted: T }).optional(),
                        apple: z.strictObject({ verifiedAt: pastDate, evidence: evidenceRef, relayAddressTested: T }).optional(),
                    })
                    .refine((p) => Object.keys(p).length > 0, 'at least one provider verified live'),
            }),
        'injection-redteam': z.strictObject({
            ...common,
            nightlyEnabled: T,
            latestRunAt: pastDate,
            latestRun: httpsUrl,
            latestRunPassed: z.boolean(),
        }),
        'author-trial': z
            .strictObject({
                ...common,
                startedAt: pastDate,
                endedAt: pastDate,
                authors: z.int().min(AUTHOR_TRIAL_MIN_AUTHORS, `at least ${AUTHOR_TRIAL_MIN_AUTHORS} authors (D16)`),
                frictionPoints: z
                    .array(
                        z.strictObject({
                            summary: shortText(300),
                            resolution: z.union([
                                z.strictObject({ pullRequest: httpsUrl }),
                                z.strictObject({ answer: shortText(1000) }),
                            ]),
                        }),
                    )
                    .length(AUTHOR_TRIAL_FRICTION_POINTS, `the top ${AUTHOR_TRIAL_FRICTION_POINTS} friction points, each fixed or answered`),
            })
            .superRefine((r, ctx) => {
                if (isIsoDate(r.startedAt) && isIsoDate(r.endedAt) && daysBetween(r.startedAt, r.endedAt) < AUTHOR_TRIAL_MIN_DAYS) {
                    ctx.addIssue({ code: 'custom', path: ['endedAt'], message: `the trial ran at least ${AUTHOR_TRIAL_MIN_DAYS} days` });
                }
            }),
        'closed-beta': z
            .strictObject({
                ...common,
                targetAgreedAt: pastDate,
                targetEvidence: evidenceRef,
                startedAt: pastDate,
                endedAt: pastDate,
                authors: z.int().min(CLOSED_BETA_MIN_AUTHORS, `at least ${CLOSED_BETA_MIN_AUTHORS} authors (7.H item 8)`),
                retentionTarget: z.strictObject({
                    definition: shortText(500),
                    percent: z.number().min(0).max(100),
                }),
                retentionMeasuredPercent: z.number().min(0).max(100),
                retentionMet: z.boolean(),
            })
            .superRefine((r, ctx) => {
                if (isIsoDate(r.targetAgreedAt) && isIsoDate(r.startedAt) && !(r.targetAgreedAt < r.startedAt)) {
                    ctx.addIssue({ code: 'custom', path: ['targetAgreedAt'], message: 'the retention target is agreed BEFORE the beta starts' });
                }
                if (isIsoDate(r.startedAt) && isIsoDate(r.endedAt) && daysBetween(r.startedAt, r.endedAt) < CLOSED_BETA_MIN_DAYS) {
                    ctx.addIssue({ code: 'custom', path: ['endedAt'], message: `the beta ran at least ${CLOSED_BETA_MIN_DAYS} days` });
                }
                if (r.retentionMet !== r.retentionMeasuredPercent >= r.retentionTarget.percent) {
                    ctx.addIssue({ code: 'custom', path: ['retentionMet'], message: 'disagrees with the measured and target percentages' });
                }
            }),
    } as const;
    return gates;
}

export type RecordGateId = keyof ReturnType<typeof recordSchemas>;

/** Every gate the record file may hold, in the order the schema declares them. */
export const RECORD_GATE_IDS = Object.keys(recordSchemas('2000-01-01')) as RecordGateId[];

export type GateRecord<G extends RecordGateId> = z.infer<ReturnType<typeof recordSchemas>[G]>;
export type AnyGateRecord = { [G in RecordGateId]: GateRecord<G> }[RecordGateId];

/** The whole file as one strict schema (an unknown key anywhere is refused by name). */
export function launchRecordSchema(today: string) {
    const gates = recordSchemas(today);
    const shape = Object.fromEntries(RECORD_GATE_IDS.map((id) => [id, gates[id].optional()])) as {
        [G in RecordGateId]: z.ZodOptional<ReturnType<typeof recordSchemas>[G]>;
    };
    return z.strictObject({ format: z.literal(LAUNCH_RECORD_FORMAT), gates: z.strictObject(shape) });
}

/** One gate's entry as the checklist reads it. */
export type RecordEntry = { status: 'ABSENT' } | { status: 'VALID'; value: AnyGateRecord } | { status: 'INVALID'; problems: string[] };

export interface ParsedLaunchRecord {
    /** Problems with the file itself (format, unknown gate ids). Any one fails every RECORD gate. */
    fileProblems: string[];
    entries: Record<RecordGateId, RecordEntry>;
}

/** Zod's issues as `path: message` lines, never the value that failed. */
export function issueLines(error: z.ZodError, prefix = ''): string[] {
    return error.issues.map((i) => {
        const path = [prefix, ...i.path.map(String)].filter(Boolean).join('.');
        const msg = i.code === 'unrecognized_keys' ? `unknown field${i.keys.length > 1 ? 's' : ''} ${i.keys.map((k) => `"${k}"`).join(', ')}` : i.message;
        return path ? `${path}: ${msg}` : msg;
    });
}

/**
 * Parse the file's JSON value gate by gate, so one bad entry fails its own gate and not the others; an unknown gate id
 * or a wrong format is a file problem that fails them all (the file cannot be trusted to say what it means).
 */
export function parseLaunchRecord(raw: unknown, today: string): ParsedLaunchRecord {
    const entries = Object.fromEntries(RECORD_GATE_IDS.map((id) => [id, { status: 'ABSENT' } as RecordEntry])) as Record<RecordGateId, RecordEntry>;
    const fileProblems: string[] = [];
    const top = z.strictObject({ format: z.literal(LAUNCH_RECORD_FORMAT), gates: z.record(z.string(), z.unknown()) }).safeParse(raw);
    if (!top.success) {
        return { fileProblems: issueLines(top.error), entries };
    }
    const schemas = recordSchemas(today);
    for (const [id, value] of Object.entries(top.data.gates)) {
        if (!(RECORD_GATE_IDS as readonly string[]).includes(id)) {
            fileProblems.push(`gates: unknown gate id "${id}"`);
            continue;
        }
        const gid = id as RecordGateId;
        const parsed = schemas[gid].safeParse(value);
        entries[gid] = parsed.success ? { status: 'VALID', value: parsed.data as AnyGateRecord } : { status: 'INVALID', problems: issueLines(parsed.error) };
    }
    return { fileProblems, entries };
}
