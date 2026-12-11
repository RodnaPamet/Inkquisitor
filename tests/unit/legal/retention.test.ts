/**
 * The public pages' retention statement is READ FROM THE CONFIGURATION (Phase 7.4, D5): a deployment that has not
 * declared zero data retention never says it has.
 */
import { PROVIDER_RETENTION_STATEMENTS, RETENTION_STATEMENT_KEY, providerRetentionStatement } from '@/lib/legal/retention';
import messages from '../../../messages/en.json';

const KEY = 'sk-ant-test'; // pragma: allowlist secret

describe('providerRetentionStatement', () => {
    it.each([
        ['zdr declared', { ANTHROPIC_API_KEY: KEY, AI_RETENTION_MODE: 'zdr', NODE_ENV: 'production' }, 'ZERO_RETENTION'],
        ['the 2.1 spelling of zdr', { ANTHROPIC_API_KEY: KEY, ANTHROPIC_ZDR_CONFIRMED: '1', NODE_ENV: 'production' }, 'ZERO_RETENTION'],
        ['the closed beta', { ANTHROPIC_API_KEY: KEY, AI_RETENTION_MODE: 'standard-beta', NODE_ENV: 'production' }, 'STANDARD_BETA'],
        ['a key with no mode (development)', { ANTHROPIC_API_KEY: KEY, NODE_ENV: 'development' }, 'NOT_DECLARED'],
        ['a key with no mode (production)', { ANTHROPIC_API_KEY: KEY, NODE_ENV: 'production' }, 'NOT_DECLARED'],
        ['an unknown mode', { ANTHROPIC_API_KEY: KEY, AI_RETENTION_MODE: 'forever', NODE_ENV: 'production' }, 'NOT_DECLARED'],
        ['no key', { NODE_ENV: 'production', AI_RETENTION_MODE: 'zdr' }, 'NONE_SENT'],
        ['the kill switch, even with zdr', { ANTHROPIC_API_KEY: KEY, AI_RETENTION_MODE: 'zdr', AI_DISABLED: '1' }, 'NONE_SENT'],
    ])('%s', (_what, env, expected) => {
        expect(providerRetentionStatement(env)).toBe(expected);
    });

    it('claims zero retention only for ZERO_RETENTION, and never says "zero" otherwise', () => {
        const words = messages.legal.retention as Record<string, string>;
        for (const statement of PROVIDER_RETENTION_STATEMENTS) {
            const text = words[RETENTION_STATEMENT_KEY[statement]];
            expect([statement, typeof text]).toEqual([statement, 'string']);
            if (statement === 'ZERO_RETENTION') expect(text).toMatch(/zero data retention arrangement/);
            else expect([statement, /zero data retention (arrangement|terms)\b.*:/i.test(text) || /under a zero data retention arrangement: it/.test(text)]).toEqual([statement, false]);
        }
        expect(words.standardBeta).toMatch(/not yet under zero data retention/);
        expect(words.notDeclared).not.toMatch(/zero/i);
        expect(words.noneSent).not.toMatch(/zero/i);
    });

    it('every statement says the text is not used to train models, where any is sent', () => {
        const words = messages.legal.retention as Record<string, string>;
        for (const statement of ['ZERO_RETENTION', 'STANDARD_BETA', 'NOT_DECLARED'] as const) {
            expect(words[RETENTION_STATEMENT_KEY[statement]]).toMatch(/train/);
        }
    });
});
