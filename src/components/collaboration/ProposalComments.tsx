'use client';

/**
 * A proposed change's comments (Phase 7.3, D45), folded behind a button on each proposal card of the review page. The
 * page provides who may write and resolve (`ProposalCommentsProvider`); without a provider nothing is shown.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { MessageSquareText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CommentsPanel } from './CommentsPanel';

interface ProposalCommentsAccess {
    workspaceSlug: string;
    bookId: string;
    canWrite: boolean;
    canResolve: boolean;
}

const Ctx = createContext<ProposalCommentsAccess | null>(null);

export function ProposalCommentsProvider({ value, children }: { value: ProposalCommentsAccess | null; children: ReactNode }) {
    return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function ProposalComments({ proposalId }: { proposalId: string }) {
    const access = useContext(Ctx);
    const t = useTranslations('collaboration.comments');
    const [open, setOpen] = useState(false);
    if (!access) return null;
    return (
        <div className="space-y-tight" data-testid={`proposal-comments-${proposalId}`}>
            <Button size="sm" variant="secondary" icon={<MessageSquareText className="size-4" aria-hidden="true" />} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                {t('title')}
            </Button>
            {open ? <CommentsPanel workspaceSlug={access.workspaceSlug} bookId={access.bookId} subject={{ type: 'PROPOSAL', id: proposalId }} canWrite={access.canWrite} canResolve={access.canResolve} /> : null}
        </div>
    );
}
