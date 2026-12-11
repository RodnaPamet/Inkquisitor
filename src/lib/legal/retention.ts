/**
 * WHAT THE PUBLIC PAGES SAY ABOUT THE MODEL PROVIDER'S RETENTION (Phase 7.4; decision D5, amended 2026-11-19).
 *
 * The privacy policy, the sub-processor list and the AI-use statement say how Anthropic keeps what it receives, and
 * the truthful answer depends on how this deployment is configured. So it is READ FROM THE CONFIGURATION, by the same
 * readers the model layer uses (`retentionMode`, `aiUnavailableReason`), never written into the page: a page rendered
 * during the closed beta says standard retention, and only a deployment that declares `AI_RETENTION_MODE=zdr` says
 * zero data retention. Pure; `tests/unit/legal/retention.test.ts` holds every arm.
 *
 *   ZERO_RETENTION  `AI_RETENTION_MODE=zdr` (or 2.1's `ANTHROPIC_ZDR_CONFIRMED=1`): the operator's Anthropic
 *                   organization has a zero-data-retention arrangement.
 *   STANDARD_BETA   `AI_RETENTION_MODE=standard-beta`: the closed beta, under Anthropic's standard retention.
 *   NONE_SENT       the kill switch is on, or no key is configured: no model call can leave this installation.
 *   NOT_DECLARED    a key with no declared mode (production refuses to start so; a development machine may not):
 *                   the page says standard retention may apply, never less.
 */
import { aiUnavailableReason, retentionMode, type AiEnvRecord } from '@/lib/ai/config';

export const PROVIDER_RETENTION_STATEMENTS = ['ZERO_RETENTION', 'STANDARD_BETA', 'NONE_SENT', 'NOT_DECLARED'] as const;
export type ProviderRetentionStatement = (typeof PROVIDER_RETENTION_STATEMENTS)[number];

export function providerRetentionStatement(e: AiEnvRecord): ProviderRetentionStatement {
    const unavailable = aiUnavailableReason(e);
    if (unavailable === 'AI_DISABLED' || unavailable === 'CREDENTIAL_NOT_CONFIGURED') return 'NONE_SENT';
    const mode = retentionMode(e);
    if (mode === 'zdr') return 'ZERO_RETENTION';
    if (mode === 'standard-beta') return 'STANDARD_BETA';
    return 'NOT_DECLARED';
}

/** The message key (under `legal.retention`) each statement is worded by. */
export const RETENTION_STATEMENT_KEY: Record<ProviderRetentionStatement, string> = {
    ZERO_RETENTION: 'zeroRetention',
    STANDARD_BETA: 'standardBeta',
    NONE_SENT: 'noneSent',
    NOT_DECLARED: 'notDeclared',
};
