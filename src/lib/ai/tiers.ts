/**
 * THE MODEL TIERS — the one file that says which model does what.
 *
 * New for Inkquisitor (Phase 2.1); the deployment-chooses-the-model rule is
 * inflect-compliance's (`toolRunnerModelFor` in
 * `src/lib/agentic/tool-runner/client.ts`): a feature names a TIER, never a
 * model id, so nothing an author or a prompt writes can pick a model this
 * deployment does not offer.
 *
 *   fast      classification, extraction      claude-haiku-5-5   effort low
 *   balanced  question generation             claude-sonnet-5-5  effort medium
 *   deep      book-level analysis             claude-opus-5-5    effort high
 *
 * Each tier's MODEL is overridable by `AI_MODEL_FAST` / `AI_MODEL_BALANCED` /
 * `AI_MODEL_DEEP` (optional; an unknown model id is priced at the dearest
 * rates and sent only what every model accepts, see `./pricing.ts` and
 * `./model-capabilities.ts`). The rest of a tier is code:
 *
 *   maxOutputTokens  `max_tokens` of every request. It bounds thinking and
 *                    answer together, and it is the output half of the worst
 *                    case the spend ceiling checks. A prompt template may ask
 *                    for LESS, never more (`./prompt.ts`).
 *   timeoutMs        the hard deadline of one `callStructured`, repair and the
 *                    SDK's retries included: past it the request is aborted
 *                    and the call ends TIMEOUT.
 *   effort           `output_config.effort`, where the model's row accepts it.
 *
 * The defaults are the current generation's three models (claude-api skill,
 * model table cached 2026-11-03; pricing read 2026-11-19).
 *
 * ── ONE MAP A PROVIDER (subphase 10.4, D76) ─────────────────────────────────
 *
 * The tier table is one map per model provider (`PROVIDER_TIER_DEFAULTS`), and
 * a deployment picks a provider PER TIER, never per prompt (`providerForTier`).
 * Today every tier names the one provider, `anthropic`, and `TIER_DEFAULTS` is
 * its map: the request frame (`./prompt-frame.ts`) is that provider's. What a
 * tier resolves to NOW, provider and model, is `resolvedTier`: what a call
 * records and what an evaluation record must name to vouch for it
 * (`src/lib/evals/record-generator.ts`).
 */
import { env } from '@/env';
import { isModelId } from './model-id';
import type { ProviderId } from './providers/types';

export const MODEL_TIERS = ['fast', 'balanced', 'deep'] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

export type Effort = 'low' | 'medium' | 'high';

export interface TierDefaults {
    readonly model: string;
    readonly maxOutputTokens: number;
    readonly timeoutMs: number;
    readonly effort: Effort;
}

/** Each provider's tier map. A `Record`, so a provider without one fails `tsc`. */
export const PROVIDER_TIER_DEFAULTS: Readonly<Record<ProviderId, Readonly<Record<ModelTier, TierDefaults>>>> = {
    anthropic: {
        fast: { model: 'claude-haiku-5-5', maxOutputTokens: 4_096, timeoutMs: 60_000, effort: 'low' },
        balanced: { model: 'claude-sonnet-5-5', maxOutputTokens: 16_000, timeoutMs: 180_000, effort: 'medium' },
        deep: { model: 'claude-opus-5-5', maxOutputTokens: 32_000, timeoutMs: 600_000, effort: 'high' },
    },
};

/** The hosted provider's map: the one every tier names today, and the request frame's. */
export const TIER_DEFAULTS: Readonly<Record<ModelTier, TierDefaults>> = PROVIDER_TIER_DEFAULTS.anthropic;

/**
 * The provider a tier runs on. One for every tier today; a second provider,
 * and any setting that picks one, is added only by a decision of its own (D76).
 */
export function providerForTier(tier: ModelTier): ProviderId {
    void tier;
    return 'anthropic';
}

/** The env variable that overrides each tier's model. */
export const TIER_MODEL_ENV: Readonly<Record<ModelTier, 'AI_MODEL_FAST' | 'AI_MODEL_BALANCED' | 'AI_MODEL_DEEP'>> = {
    fast: 'AI_MODEL_FAST',
    balanced: 'AI_MODEL_BALANCED',
    deep: 'AI_MODEL_DEEP',
};

/**
 * The model a tier runs on: the deployment's override, else its provider's
 * default. A malformed override is ignored (with the default used), never sent:
 * the env schema refuses it in a validated process, and this is the second line.
 */
export function modelForTier(tier: ModelTier): string {
    const configured = env[TIER_MODEL_ENV[tier]]?.trim();
    return configured && isModelId(configured) ? configured : PROVIDER_TIER_DEFAULTS[providerForTier(tier)][tier].model;
}

/** What a tier resolves to now: its provider and its model. */
export interface ResolvedTier {
    readonly provider: ProviderId;
    readonly model: string;
}

export function resolvedTier(tier: ModelTier): ResolvedTier {
    return { provider: providerForTier(tier), model: modelForTier(tier) };
}
