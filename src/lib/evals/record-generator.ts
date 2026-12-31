/**
 * WHAT AN EVALUATION RECORD VOUCHES FOR (subphase 10.4, decision D76): the one shape of a record's `generator`, read by
 * every grader, and the one check every gate asks of a model's record.
 *
 * A record's `generator` has always said WHO made it: `kind` (`structural`, the reference answers; `model`, a real
 * model's) and `id` (the structural generator's id, or `evals-run:<run id>`). Since 10.4 a model's record also says
 * what the calls were made ON: `provider` (a provider id, `src/lib/ai/providers/types.ts`) and `models` (each tier the
 * feature uses, with the model id its calls went to). It vouches for that provider and those models and for no other
 * (D76): a gate refuses a model record whose provider or model is not the one each of the feature's tiers resolves to
 * NOW (`src/lib/ai/tiers.ts`, an `AI_MODEL_*` override included), `RECORD_FOR_ANOTHER_MODEL`, exactly as a missing
 * record is refused, and a model record that names no provider is refused the same way, since it vouches for nothing
 * one can name. A structural record names neither (its schema refuses one that does) and is judged as before: it
 * mounts only where the deployment accepts structural records (`packRecordModeOf`, over `isTestServer`).
 *
 * `npm run packs:evaluate` writes both members from the calls the run made (the run's own call log, by prompt id),
 * never from a setting. The records committed before 10.4 were backfilled from the tier defaults at the commit each
 * Evals run ran on (`docs/implementation-notes/2026-12-31-10.4-model-providers.md`, its table).
 *
 * Pure but for `vouchedModelsNow`, which reads the deployment's tiers. No author text.
 */
import { z } from 'zod';
import { MODEL_ID_MAX_LENGTH, MODEL_ID_PATTERN } from '@/lib/ai/model-id';
import { PROVIDER_ID_PATTERN } from '@/lib/ai/providers/types';
import { MODEL_TIERS, resolvedTier, type ModelTier } from '@/lib/ai/tiers';

/** The two makers of a record. */
export const RECORD_GENERATOR_KINDS = ['structural', 'model'] as const;
export type RecordGeneratorKind = (typeof RECORD_GENERATOR_KINDS)[number];

const ModelIdSchema = z.string().max(MODEL_ID_MAX_LENGTH).regex(MODEL_ID_PATTERN);

/** Each tier a feature's calls used, with the model id they went to. */
export const RecordModelsSchema = z
    .object({ fast: ModelIdSchema.optional(), balanced: ModelIdSchema.optional(), deep: ModelIdSchema.optional() })
    .strict();
export type RecordModels = z.infer<typeof RecordModelsSchema>;

/** A record's maker, and (for a model's record) what its calls ran on. */
export const RecordGeneratorSchema = z
    .object({
        kind: z.enum(RECORD_GENERATOR_KINDS),
        /** The structural generator's id, or the Evals run's (`evals-run:<run id>`, never a model name). */
        id: z.string().min(1).max(128),
        /** The provider the calls went to (a model's record only). */
        provider: z.string().regex(PROVIDER_ID_PATTERN).optional(),
        /** Each tier the feature uses, with its model id (a model's record only). */
        models: RecordModelsSchema.optional(),
    })
    .strict()
    .refine((g) => g.kind === 'model' || (g.provider === undefined && g.models === undefined), {
        message: 'a structural record names no provider and no model',
    });
export type RecordGenerator = z.infer<typeof RecordGeneratorSchema>;

/** What a model record must name for a feature's tiers to be vouched for: the provider and model each resolves to. */
export interface VouchedModels {
    readonly provider: string;
    readonly models: RecordModels;
}

/** Each of `tiers` as it resolves now (the deployment's tiers and overrides), in the shape a record names them. */
export function vouchedModelsNow(tiers: readonly ModelTier[]): VouchedModels {
    const providers = new Set<string>();
    const models: { -readonly [T in ModelTier]?: string } = {};
    for (const tier of MODEL_TIERS) {
        if (!tiers.includes(tier)) continue;
        const r = resolvedTier(tier);
        providers.add(r.provider);
        models[tier] = r.model;
    }
    // One provider for all a feature's tiers: a feature whose tiers resolved to two would need a record from each.
    return { provider: [...providers].sort().join('+'), models };
}

/** The key a gate's cached verdict is kept under beside its mode: what it was judged against, so none outlives it. */
export function vouchKey(now: VouchedModels): string {
    return `${now.provider}|${MODEL_TIERS.map((t) => `${t}=${now.models[t] ?? ''}`).join(',')}`;
}

/**
 * Why a MODEL record does not vouch for `now`, or null when it does: it names no provider, another provider, or for
 * one of the feature's tiers no model or another model. Words and ids only; never a record's text.
 */
export function recordForAnotherModel(generator: RecordGenerator, now: VouchedModels): string | null {
    if (generator.kind !== 'model') return null;
    if (generator.provider === undefined) return 'the record names no provider (D76: it vouches for no model one can name)';
    if (generator.provider !== now.provider) return `the record was made on provider ${generator.provider}, and the feature's tiers now resolve to ${now.provider}`;
    for (const tier of MODEL_TIERS) {
        const wanted = now.models[tier];
        if (wanted === undefined) continue;
        const made = generator.models?.[tier];
        if (made === undefined) return `the record names no model for the ${tier} tier`;
        if (made !== wanted) return `the record was made on ${made} for the ${tier} tier, which now resolves to ${wanted}`;
    }
    return null;
}

/** The code a gate refuses such a record with (D76), beside its NO_PASSING_RECORD and STRUCTURAL_RECORD_REFUSED. */
export const RECORD_FOR_ANOTHER_MODEL = 'RECORD_FOR_ANOTHER_MODEL';

/**
 * What a model run's calls of the given prompts went to, read from the run's own call log (`AiCallLog`, by prompt
 * id): the provider and each tier's model. An evaluation run hands its writers one (`scripts/evaluate-packs.ts`); a
 * tier whose calls went to two models is no record of one, and the reader throws rather than pick.
 */
export type CallsMade = (promptIds: readonly string[]) => Promise<VouchedModels>;

/** One row of what a run's call log holds for a prompt: a tier (as stored, `FAST` | `BALANCED` | `DEEP`) and where its calls went. */
export interface CallMadeRow {
    readonly tier: string;
    readonly provider: string;
    readonly model: string;
}

/** The rows of a run's call log as a record names them. Throws on a tier of two models or a call of two providers. */
export function vouchedFromCalls(rows: readonly CallMadeRow[]): VouchedModels {
    const providers = new Set(rows.map((r) => r.provider));
    if (providers.size > 1) throw new Error('the run’s calls went to more than one provider: a record vouches for one');
    const models: { -readonly [T in ModelTier]?: string } = {};
    for (const row of rows) {
        const tier = row.tier.toLowerCase() as ModelTier;
        if (!MODEL_TIERS.includes(tier)) throw new Error('a call of an unknown tier');
        if (models[tier] !== undefined && models[tier] !== row.model) throw new Error(`the run’s ${tier} calls went to more than one model: a record vouches for one`);
        models[tier] = row.model;
    }
    return { provider: [...providers][0] ?? '', models };
}

/**
 * The record with what its calls ran on named in its `generator`: a model's record only (a structural one is returned
 * as it is). A run that made no call names no provider, so its record vouches for nothing and every gate refuses it.
 */
export function withVouch<R extends { readonly generator: RecordGenerator }>(record: R, vouch: VouchedModels): R {
    if (record.generator.kind !== 'model') return record;
    const { kind, id } = record.generator;
    const generator: RecordGenerator = vouch.provider === '' ? { kind, id } : { kind, id, provider: vouch.provider, models: { ...vouch.models } };
    return { ...record, generator };
}

/** `withVouch` over the run's calls of `promptIds`, when the run made calls at all (`callsMade` null: a structural run). */
export async function stampedRecord<R extends { readonly generator: RecordGenerator }>(record: R, callsMade: CallsMade | null | undefined, promptIds: readonly string[]): Promise<R> {
    if (!callsMade || record.generator.kind !== 'model') return record;
    return withVouch(record, await callsMade(promptIds));
}
