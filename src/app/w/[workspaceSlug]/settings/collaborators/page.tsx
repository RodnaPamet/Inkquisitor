import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { CollaboratorsPanel } from '@/components/collaboration/CollaboratorsPanel';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { listBooks } from '@/app-layer/usecases/books';
import { listCollaborators, listInvites } from '@/app-layer/usecases/invites';
import { getPlanAccess } from '@/app-layer/usecases/billing';
import { planAllows, planUnlocking } from '@/lib/billing/plans';
import { APP_ROUTES } from '@/lib/app-routes';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Collaborators — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * Settings → Collaborators (Phase 7.3, D46): the OWNER's (`members.manage`); a 404 for anyone else, as the routes
 * answer 403. The plan's verdict is read here and shown beside the form (`PlanGate`), never by hiding it.
 */
export default async function CollaboratorsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const t = await getTranslations('collaboration.page');
    const tSettings = await getTranslations('billing');
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.members.manage) notFound();
    const [books, invites, collaborators, access] = await Promise.all([listBooks(ctx), listInvites(ctx), listCollaborators(ctx), getPlanAccess(ctx)]);
    // A full member's page: the plan is always told to one (null only for a collaborator, who never reaches here).
    if (!access) notFound();
    return (
        <ClientMessages namespaces={['billing', 'collaboration', 'game.project', 'ui.combobox']}>
            <div className="space-y-section" data-testid="collaborators-page">
                <PageHeader back={{ href: APP_ROUTES.settings(ctx.workspaceSlug), label: tSettings('backToSettings') }} title={t('title')} description={t('description')} />
                <CollaboratorsPanel
                    workspaceSlug={ctx.workspaceSlug}
                    books={books.books.filter((b) => !b.sample).map((b) => ({ id: b.id, title: b.title, medium: b.medium }))}
                    invites={invites.invites}
                    collaborators={collaborators}
                    allowed={planAllows(access.plan, 'COLLABORATORS')}
                    unlockedBy={planUnlocking('COLLABORATORS')}
                    canManageBilling={access.canManageBilling}
                />
            </div>
        </ClientMessages>
    );
}
