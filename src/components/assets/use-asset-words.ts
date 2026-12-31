'use client';

/** Every code of the Assets page in words (Phase 14.1): a refusal, a check and what it found. The server's sentence is never shown. */
import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { useCount, useFileSize } from '@/components/engine/use-figures';
import { BibleApiError, reasonOf } from '@/lib/bible/api-client';
import { ALLOWED_IS, isCheckId } from '@/lib/game/asset/check-ids';
import type { CheckResult } from '@/lib/game/asset/schema';
import { shownText } from '@/lib/tools/shown-text';

export interface AssetWords {
    /** Why a request was refused. */
    refusal: (err: unknown) => string;
    /** Why a file was not taken in, or a check has no answer. */
    reason: (code: string) => string;
    check: (id: string) => string;
    /** What a check found, and what it allows. Null when the reason says it all. */
    figures: (r: CheckResult) => string | null;
}

export function useAssetWords(): AssetWords {
    const t = useTranslations('game.assets');
    const size = useFileSize();
    const count = useCount();
    const reason = useCallback((code: string) => (t.has(`reasons.${code}`) ? t(`reasons.${code}`) : t('reasons.generic')), [t]);
    const refusal = useCallback(
        (err: unknown) => {
            const code = reasonOf(err);
            const problem = err instanceof BibleApiError && code === 'PATH_INVALID' ? String((err.details as { problem?: unknown } | undefined)?.problem) : null;
            if (problem) return t.has(`reasons.path.${problem}`) ? t(`reasons.path.${problem}`) : t('reasons.generic');
            if (!code && err instanceof BibleApiError && err.status === 400) return t('reasons.INVALID');
            return reason(String(code));
        },
        [t, reason],
    );
    const check = useCallback((id: string) => (t.has(`checks.names.${id}`) ? t(`checks.names.${id}`) : id), [t]);
    const figures = useCallback(
        (r: CheckResult) => {
            const words = (v: number | string): string => {
                if (typeof v === 'string') return shownText(v);
                if (r.unit === 'byte') return size(v);
                return r.unit && t.has(`checks.units.${r.unit}`) ? t(`checks.units.${r.unit}`, { count: v }) : count(v);
            };
            if (r.found === null) return r.allowed === null ? null : t('checks.allowedOnly', { allowed: words(r.allowed) });
            const found = words(r.found);
            if (r.allowed === null) return t('checks.found', { found });
            if (r.allowed === 0) return r.found === 0 ? t('checks.noneFound') : t('checks.noneAllowed', { found });
            return t(`checks.${(isCheckId(r.check) && ALLOWED_IS[r.check]) || 'AT_MOST'}`, { found, allowed: words(r.allowed) });
        },
        [t, size, count],
    );
    return { refusal, reason, check, figures };
}
