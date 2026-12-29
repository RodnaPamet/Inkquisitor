'use client';

/** Why no copy could be kept, or nothing was put back (Phase 13.3, D78): the reason in words, both sizes, and every file it names. */
import { useCallback, useId } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { CheckpointRefused } from '@/lib/tools/checkpoint-view';
import { countOf } from '@/lib/tools/checkpoint-view';
import { Rows } from './CallCard';
import { useEngineWords } from './use-engine-words';

const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;
/** A size as a file manager shows it. */
export function useFileSize(): (bytes: number) => string {
    const format = useFormatter();
    return useCallback(
        (bytes: number) => {
            const step = Math.min(UNITS.length - 1, Math.max(0, Math.floor(Math.log10(Math.max(1, bytes)) / 3)));
            return format.number(bytes / 1_000 ** step, { style: 'unit', unit: UNITS[step], unitDisplay: 'short', maximumFractionDigits: step === 0 ? 0 : 1 });
        },
        [format],
    );
}

/** A count in the page's language. */
export function useCount(): (n: number) => string {
    const format = useFormatter();
    return useCallback((n: number) => format.number(n), [format]);
}

export function WhyRefused({ refused }: { refused: CheckpointRefused }) {
    const t = useTranslations('game.engine.copies');
    const words = useEngineWords();
    const size = useFileSize();
    const n = useCount();
    const id = useId();
    // An editor's own reason says more than that there was one.
    const editor = refused.why === 'EDITOR';
    const key = `why.${refused.why ?? refused.code}`;
    return (
        <div className="space-y-tight text-sm text-content-default">
            <p>{!editor && t.has(key) ? t(key) : words.error(refused.code)}</p>
            {refused.space ? <p>{t(`room.${refused.space.disk}`, { needed: size(refused.space.neededBytes), free: size(refused.space.freeBytes) })}</p> : null}
            <Rows id={`${id}-files`} title={t('files', { count: countOf(refused.files) })} rows={refused.files.names} />
            {refused.files.more > 0 ? <p className="text-content-muted">{t('more', { count: n(refused.files.more) })}</p> : null}
        </div>
    );
}
