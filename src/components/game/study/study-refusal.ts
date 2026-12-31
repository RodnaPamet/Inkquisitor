'use client';

/** A refusal of the study routes in words, from its `details.reason` (Phase 17.2): the play interview's own, then 17.1's. */
import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { reasonOf } from '@/lib/bible/api-client';

export function useStudyRefusal(): (err: unknown) => string {
    const play = useTranslations('game.study.play.refusals');
    const study = useTranslations('game.study.refusals');
    const page = useTranslations('game.study.page');
    return useCallback(
        (err) => {
            const reason = reasonOf(err);
            if (reason && play.has(reason)) return play(reason);
            if (reason && study.has(reason)) return study(reason);
            return page('generic');
        },
        [play, study, page],
    );
}
