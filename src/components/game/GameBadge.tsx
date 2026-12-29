'use client';

/**
 * The "Game" badge beside a project's title (12.1, D74), wherever titles are listed: a workspace may hold a novel and
 * its game under one name. A book carries none, so its lists look as they did.
 */
import { useTranslations } from 'next-intl';
import { StatusBadge } from '@/components/ui/status-badge';
import type { ProjectMedium } from '@/lib/bible/kinds';

export function GameBadge({ medium }: { medium: ProjectMedium | undefined }) {
    const t = useTranslations('game.project');
    if (medium !== 'GAME') return null;
    return (
        <StatusBadge variant="info" data-testid="game-badge">
            {t('badge')}
        </StatusBadge>
    );
}
