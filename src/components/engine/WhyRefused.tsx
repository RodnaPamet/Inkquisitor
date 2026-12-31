'use client';

/** Why no copy could be kept, or nothing was put back (Phase 13.3, D78): the reason in words, both sizes, and every file it names. */
import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { useCount, useFileSize } from './use-figures';
import type { CheckpointRefused } from '@/lib/tools/checkpoint-view';
import { countOf } from '@/lib/tools/checkpoint-view';
import { Rows } from './CallCard';
import { useEngineWords } from './use-engine-words';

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
