/**
 * WHAT STATE AN ASSET AND ITS VERSIONS ARE IN, AND WHO MAY MOVE THEM (Phase 14.1, D77). Pure and client-safe: every rule of
 * it is here, and the database holds the same moves by trigger (`game_asset_version_rules`).
 *
 * THE ASSET is the plan: DRAFT, LOCKED (the author settled what is asked for: nothing of it changes until they open it
 * again) or RETIRED (put away, or its bible entry was deleted; its versions stay). THE VERSION is the bytes:
 *
 *   REGISTERED   → CHECKING                         code
 *   CHECKING     → CHECKED or CHECK_FAILED          code; back to REGISTERED when whoever was checking died
 *   CHECKED      → APPROVED, RETAKE or REJECTED     a PERSON, and nobody else
 *   APPROVED     → SUPERSEDED                       code, when a newer one of the asset is approved
 *
 * The rest never move. What was refused, or failed, is answered by a NEW version: nothing here is edited in place, so an
 * approval can never slide from the bytes it was given for to others.
 *
 * NOT STATES: "out of date" is worked out when it is read (`isOutOfDate`), and "in the engine" is a receipt.
 */
import type { AssetManifest, CheckResult } from './schema';
import type { LicenceStanding } from './licences';
import { ENGINE_ROLES, TARGET_PROFILES, type Engine, type TargetProfile } from './vocabulary';

export const ASSET_STATES = ['DRAFT', 'LOCKED', 'RETIRED'] as const;
export type AssetState = (typeof ASSET_STATES)[number];

export const VERSION_STATES = ['REGISTERED', 'CHECKING', 'CHECKED', 'CHECK_FAILED', 'APPROVED', 'RETAKE', 'REJECTED', 'SUPERSEDED'] as const;
export type VersionState = (typeof VERSION_STATES)[number];

export const VERSION_MOVES: Readonly<Record<VersionState, readonly VersionState[]>> = Object.freeze({
    REGISTERED: ['CHECKING'],
    CHECKING: ['CHECKED', 'CHECK_FAILED', 'REGISTERED'],
    CHECKED: ['APPROVED', 'RETAKE', 'REJECTED'],
    CHECK_FAILED: [],
    APPROVED: ['SUPERSEDED'],
    RETAKE: [],
    REJECTED: [],
    SUPERSEDED: [],
});
export const ASSET_DECISIONS = ['APPROVED', 'RETAKE', 'REJECTED'] as const satisfies readonly VersionState[];
export type AssetDecision = (typeof ASSET_DECISIONS)[number];
/** States a person's decision led to: each holds when, and for which hash. */
export const DECIDED_STATES = [...ASSET_DECISIONS, 'SUPERSEDED'] as const satisfies readonly VersionState[];

/**
 * What the checks make of a version. Every check that must hold of any file has to have PASSED: one that failed holds it
 * back, and so does one nobody could make, because "not assessed" is not "nothing wrong" (rule 6). No such check at all is
 * a file nobody looked at. READY checks wait for an approval, and a TOOL check never holds anything back.
 */
export function checkOutcome(results: readonly CheckResult[]): Extract<VersionState, 'CHECKED' | 'CHECK_FAILED'> {
    const must = results.filter((r) => r.stage === 'SOURCE' && r.blocks);
    return must.length > 0 && must.every((r) => r.verdict === 'PASS') ? 'CHECKED' : 'CHECK_FAILED';
}

/** Why an engine cannot take a version yet: it has no file for it, a check of that file failed, or one was never made. */
export type NotReadyReason = 'NO_FILE' | 'CHECK_FAILED' | 'NOT_CHECKED';
export interface EngineVerdict {
    readonly engine: Engine;
    readonly profile: TargetProfile;
    readonly ready: boolean;
    readonly reason: NotReadyReason | null;
}

/** One verdict for each engine the asset is for, each by its own profile. None picked is no verdict, and not a pass. */
export function engineVerdicts(profiles: readonly TargetProfile[], manifest: Pick<AssetManifest, 'representations' | 'results'>): EngineVerdict[] {
    return profiles.map((profile) => {
        const engine = TARGET_PROFILES[profile];
        const must = manifest.results.filter((r) => r.stage === 'READY' && r.blocks && r.profile === profile);
        const reason = !manifest.representations.some((r) => r.role === ENGINE_ROLES[engine])
            ? 'NO_FILE'
            : must.some((r) => r.verdict === 'FAIL')
              ? 'CHECK_FAILED'
              : must.length === 0 || must.some((r) => r.verdict !== 'PASS')
                ? 'NOT_CHECKED'
                : null;
        return { engine, profile, ready: reason === null, reason };
    });
}

export const ASSET_REFUSALS = [
    'ASSET_NOT_CHECKED',
    'ASSET_CHANGED',
    'LICENCE_UNKNOWN',
    'LICENCE_NOT_ALLOWED',
    'NOT_ENGINE_READY',
    'ASSET_RETIRED',
    'ASSET_LOCKED',
    'REPAIRS_SPENT',
] as const;
export type AssetRefusal = (typeof ASSET_REFUSALS)[number];

export interface DecisionFacts {
    readonly decision: AssetDecision;
    /** The hash the person was shown. */
    readonly shownSha256: string;
    readonly versionSha256: string;
    readonly state: VersionState;
    readonly profiles: readonly TargetProfile[];
    readonly manifest: Pick<AssetManifest, 'representations' | 'results'>;
    readonly licence: LicenceStanding;
}

/**
 * Why a decision cannot be taken, or null. A retake and a rejection ask only that the version was checked and is the one that
 * was shown; an approval also asks where it came from and whether every engine it is for can take it.
 */
export function decisionRefusal(f: DecisionFacts): { reason: AssetRefusal; details: Record<string, unknown> } | null {
    if (f.state !== 'CHECKED') return { reason: 'ASSET_NOT_CHECKED', details: { state: f.state } };
    if (f.shownSha256 !== f.versionSha256) return { reason: 'ASSET_CHANGED', details: {} };
    if (f.decision !== 'APPROVED') return null;
    if (f.licence.standing === 'UNKNOWN') return { reason: 'LICENCE_UNKNOWN', details: { licence: f.licence.code } };
    if (f.licence.standing === 'REFUSED') return { reason: 'LICENCE_NOT_ALLOWED', details: { licence: f.licence.code, name: f.licence.name, because: f.licence.because } };
    const verdicts = engineVerdicts(f.profiles, f.manifest);
    const lacking = verdicts.filter((v) => !v.ready);
    if (verdicts.length === 0 || lacking.length > 0) return { reason: 'NOT_ENGINE_READY', details: { engines: lacking.map(({ engine, profile, reason }) => ({ engine, profile, reason })) } };
    return null;
}

/** A repair is a new version made from one that failed its checks. This many in a row, and then a person has to look. */
export const REPAIRS_IN_A_ROW_MAX = 5;
/** `parents`: the states of the new version's parent, its parent, and so on. */
export function repairsSpent(parents: readonly VersionState[]): boolean {
    const standing = parents.findIndex((s) => s !== 'CHECK_FAILED');
    return (standing === -1 ? parents.length : standing) > REPAIRS_IN_A_ROW_MAX;
}

/** The bible entry has been saved since the version was made for it. Null: the entry is gone, and there is nothing to compare. */
export const isOutOfDate = (madeFor: Pick<AssetManifest, 'bibleVersionId'>, newestVersionId: string | null): boolean | null => (newestVersionId === null ? null : madeFor.bibleVersionId !== newestVersionId);
