/**
 * What a model record names since 10.4 (D76): the provider and the model of every tier, as the tiers resolve in the
 * tests (no `AI_MODEL_*` override). A fixture that plays a real model's record spreads it into its `generator`, so the
 * gate judges the record's content, as it did before, and not what it vouches for (tests of that name it themselves).
 */
import { MODEL_TIERS } from '@/lib/ai/tiers';
import { vouchedModelsNow } from '@/lib/evals/record-generator';

export const HOSTED_VOUCH = vouchedModelsNow(MODEL_TIERS);
