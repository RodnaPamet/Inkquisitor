'use client';

/** "Also here: …" (Phase 7.3, D45): the other members with the same element, scene or map open. Nothing when alone. */
import { useTranslations } from 'next-intl';
import { Users } from 'lucide-react';
import { StatusBadge } from '@/components/ui/status-badge';
import { usePresence } from './use-presence';

export function PresenceBadge({ workspaceSlug, bookId, subject }: { workspaceSlug: string; bookId: string; subject: string }) {
    const t = useTranslations('collaboration.presence');
    const { others, more } = usePresence(workspaceSlug, bookId, subject);
    if (others.length === 0) return null;
    const names = others.map((o) => o.name ?? t('someone')).join(', ') + (more ? `, ${t('andMore')}` : '');
    return (
        <span role="status" data-testid="presence-badge">
            <StatusBadge variant="info" icon={Users} data-testid="presence-names">
                {t('alsoHere', { names })}
            </StatusBadge>
        </span>
    );
}
