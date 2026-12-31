/**
 * WHAT A CHECK ALLOWS (Phase 14.1, D77), from `check-limits.json`: data, not code, as the word ranges of the genres are
 * (`src/lib/readiness/genre-word-ranges.json`). Each row says for whom it stands, its value, its unit, whether it holds a
 * version back or only warns, and where the value came from. Pure and client-safe; the file is parsed as this module loads,
 * so a bad edit fails every test and the build, and never a check.
 *
 *   profiles, assetTypes, budgetClasses   whom the row is for; null is everybody. Two rows of one check that could both
 *                                         stand for one asset are refused, so there is never a choice between two limits
 *   value null                            nobody has set one: the check warns "no limit set" and holds nothing back
 *   source                                never empty. `reviewedAt` and `reviewedBy` are the owner's, both or neither
 *
 * `version` is the asset file's `checkSetVersion`. A change of a value or of a check moves it, so a version says which set
 * judged it.
 */
import { z } from 'zod';
import raw from './check-limits.json';
import { CHECK_IDS, CHECKS, type CheckId } from './check-ids';
import { budgetClassSchema } from './schema';
import { ASSET_TYPES, CHECK_STAGES, TARGET_PROFILE_IDS, type AssetType, type TargetProfile } from './vocabulary';

const rowSchema = z.strictObject({
    check: z.enum(CHECK_IDS),
    stage: z.enum(CHECK_STAGES),
    profiles: z.array(z.enum(TARGET_PROFILE_IDS)).min(1).nullable(),
    assetTypes: z.array(z.enum(ASSET_TYPES)).min(1).nullable(),
    budgetClasses: z.array(budgetClassSchema).min(1).nullable(),
    value: z.number().nullable(),
    unit: z.string().max(32).nullable(),
    blocks: z.boolean(),
    source: z.string().trim().min(1).max(400),
    reviewedAt: z.iso.date().nullable(),
    reviewedBy: z.string().min(1).max(120).nullable(),
});
export type CheckLimit = z.infer<typeof rowSchema>;

const meet = <T>(a: readonly T[] | null, b: readonly T[] | null): boolean => a === null || b === null || a.some((x) => b.includes(x));

export const checkLimitsSchema = z.strictObject({ $comment: z.string(), version: z.int().min(1), limits: z.array(rowSchema).min(1) }).superRefine((file, ctx) => {
    const issue = (message: string): void => ctx.addIssue({ code: 'custom', message });
    for (const [i, a] of file.limits.entries()) {
        if ((a.reviewedAt === null) !== (a.reviewedBy === null)) issue(`${a.check}: reviewedAt and reviewedBy are set together`);
        if ((a.stage === 'READY') !== (a.profiles !== null)) issue(`${a.check}: what must hold before an approval says for which engines, and nothing else does`);
        if (a.stage === 'TOOL' && a.blocks) issue(`${a.check}: a check only a tool can make holds nothing back`);
        for (const b of file.limits.slice(i + 1)) {
            if (a.check === b.check && meet(a.profiles, b.profiles) && meet(a.assetTypes, b.assetTypes) && meet(a.budgetClasses, b.budgetClasses)) issue(`${a.check}: two rows for one asset`);
        }
    }
    for (const check of CHECK_IDS) if (!file.limits.some((l) => l.check === check)) issue(`${check} (row ${CHECKS[check]}) has no limit`);
});

/** Whom a limit is asked for. */
export interface LimitFor {
    readonly profile: TargetProfile | null;
    readonly assetType: AssetType;
    readonly budgetClass: string | null;
}

export interface CheckLimits {
    readonly version: number;
    readonly rows: readonly CheckLimit[];
    /** The one row that stands for this asset, or null: the check does not apply to it. */
    find(check: CheckId, of: LimitFor): CheckLimit | null;
    /** The value of a row that stands for every file. Throws where there is none: it is asked for by our own code. */
    always(check: CheckId): number;
    /** The budgets the file knows, for the page to offer. */
    readonly budgetClasses: readonly string[];
}

/** Limits from a file's content: the committed one, or a test's. */
export function checkLimits(content: unknown): CheckLimits {
    const { version, limits } = checkLimitsSchema.parse(content);
    const has = <T>(list: readonly T[] | null, one: T | null): boolean => list === null || (one !== null && list.includes(one));
    const find = (check: CheckId, of: LimitFor): CheckLimit | null => limits.find((l) => l.check === check && has(l.profiles, of.profile) && has(l.assetTypes, of.assetType) && has(l.budgetClasses, of.budgetClass)) ?? null;
    return {
        version,
        rows: limits,
        find,
        always(check) {
            const row = limits.find((l) => l.check === check && l.profiles === null && l.assetTypes === null && l.budgetClasses === null);
            if (!row || row.value === null) throw new Error(`${check} has no limit that always stands`);
            return row.value;
        },
        budgetClasses: [...new Set(limits.flatMap((l) => l.budgetClasses ?? []))],
    };
}

export const CHECK_LIMITS: CheckLimits = checkLimits(raw);

/** Whether an engine wants smaller versions of a model of this kind; one with a detail system of its own does not. */
export const wantsLevels = (of: LimitFor, limits: CheckLimits = CHECK_LIMITS): boolean => limits.find('lod_levels', of) !== null;

/** What a file may claim before anything opens it (`prefilter.ts`). */
export const PREFILTER_BOUNDS = Object.freeze({ bytes: CHECK_LIMITS.always('file_bytes'), triangles: CHECK_LIMITS.always('declared_triangles'), pictureSide: CHECK_LIMITS.always('picture_side') });
