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
 *   NONE_SENT       no key is configured: no model call can leave this installation.
 *   NOT_DECLARED    a key with no declared mode (production refuses to start so; a development machine may not):
 *                   the page says standard retention may apply, never less.
 */
import { retentionMode, type AiEnvRecord } from '@/lib/ai/config';

export const PROVIDER_RETENTION_STATEMENTS = ['ZERO_RETENTION', 'STANDARD_BETA', 'NONE_SENT', 'NOT_DECLARED'] as const;
export type ProviderRetentionStatement = (typeof PROVIDER_RETENTION_STATEMENTS)[number];

/**
 * With a key configured, the MODE decides, the kill switch included (7.4 review): `AI_DISABLED=1` is a switch an
 * operator turns off and on, and text sent while it was off is held on the terms the mode names. Only an installation
 * with no key at all says it sends nothing, and even then the sentence is about what it does now, never about text
 * already sent.
 */
export function providerRetentionStatement(e: AiEnvRecord): ProviderRetentionStatement {
    if (typeof e.ANTHROPIC_API_KEY !== 'string' || e.ANTHROPIC_API_KEY.trim() === '') return 'NONE_SENT';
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
