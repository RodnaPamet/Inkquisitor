'use client';

/**
 * When in the story a fact holds (reasoning roadmap I4.1): the time it states, and its place among the plot beats or
 * the timeline's events — what the check itself was given. Nothing is drawn for a fact that says neither.
 */
import { useTranslations } from 'next-intl';
import type { FactMoment } from '@/lib/continuity/api-client';

export function useFactWhen(): (moment: FactMoment) => string | null {
    const t = useTranslations('continuity.facts');
    return ({ storyTimeFrom, storyTimeTo, at }) => {
        const parts = [
            ...(storyTimeFrom || storyTimeTo ? [t('when', { from: storyTimeFrom ?? '', to: storyTimeTo ?? '' }).trim()] : []),
            ...(at ? [t(`place.${at.order}`, { position: at.position, element: at.elementName })] : []),
        ];
        return parts.length > 0 ? parts.join(' · ') : null;
    };
}
