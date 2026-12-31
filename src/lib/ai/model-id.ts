/**
 * WHAT A MODEL ID MAY LOOK LIKE: one rule, in one place (subphase 10.4).
 *
 * The rule stood in four copies until 10.4 (the tiers, three lines of the env
 * schema, the call record's fallback and the database's `AiCallLog_model_shape`
 * CHECK). It is this constant now; the CHECK spells the same pattern and bound,
 * and `tests/integration/ai-call-log-provider.test.ts` compares the CHECK in the
 * database with them.
 *
 * Widened from the hosted provider's spelling (lower-case words, digits, dots
 * and dashes) to the shapes other providers use: an optional `org/` before the
 * name and an optional `:tag` after it (`org/name:tag`), and `_` as a
 * separator. Every part is runs of lower-case letters and digits joined by ONE
 * separator (`.`, `_` or `-`), so a space, a quote, `..`, an upper-case letter,
 * a leading or trailing separator and a second `/` or `:` are refused. At most
 * `MODEL_ID_MAX_LENGTH` characters, judged before the pattern is tried.
 *
 * LINEAR: every repetition is a run of one class followed by a REQUIRED
 * separator from a class it does not share, so no two quantifiers can trade
 * characters (`tests/unit/ai/model-id.test.ts` counts the work). The pattern is
 * written so PostgreSQL's regular expressions read it exactly as JavaScript
 * does: classes, `(?:…)`, `+`, `*` and `?`, nothing else.
 *
 * Side-effect free: `src/env-schema.ts` imports it.
 */

/** The longest model id a tier, an override or the call log takes. */
export const MODEL_ID_MAX_LENGTH = 100;

const PART = '[a-z0-9]+(?:[._-][a-z0-9]+)*';

/** The pattern's source, exactly as the CHECK `AiCallLog_model_shape` spells it. */
export const MODEL_ID_PATTERN_SOURCE = `^(?:${PART}/)?${PART}(?::${PART})?$`;

/** The pattern itself. Test a value with `isModelId`, which also bounds its length. */
export const MODEL_ID_PATTERN = new RegExp(MODEL_ID_PATTERN_SOURCE);

/** Whether `value` is a model id of the accepted shape and length. */
export function isModelId(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= MODEL_ID_MAX_LENGTH && MODEL_ID_PATTERN.test(value);
}
