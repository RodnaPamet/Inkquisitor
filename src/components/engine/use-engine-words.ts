'use client';

/** Every code of the Engine page in words (Phase 13.2): a refusal's reason, a call's error, a command. The server's sentence is never shown. */
import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { BibleApiError, reasonOf } from '@/lib/bible/api-client';

export interface EngineWords {
    /** Why a request was refused. */
    refusal: (err: unknown) => string;
    /** Why a step did not happen, or what is known of it. */
    error: (code: string) => string;
    command: (id: string) => string;
}

export function useEngineWords(): EngineWords {
    const t = useTranslations('game.engine');
    const refusal = useCallback(
        (err: unknown) => {
            const reason = reasonOf(err);
            const problem = err instanceof BibleApiError && reason === 'PATH_INVALID' ? String((err.details as { problem?: unknown } | undefined)?.problem) : null;
            const key = problem ? `refusals.path.${problem}` : `refusals.${reason}`;
            return t.has(key) ? t(key) : t('refusals.generic');
        },
        [t],
    );
    const error = useCallback((code: string) => (t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic', { code })), [t]);
    const command = useCallback((id: string) => (t.has(`call.commands.${id.split('.').join('_')}`) ? t(`call.commands.${id.split('.').join('_')}`) : id), [t]);
    return { refusal, error, command };
}
