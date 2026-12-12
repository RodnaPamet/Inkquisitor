import { APP_ROUTES } from '@/lib/app-routes';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { WelcomeForm } from '@/components/onboarding/WelcomeForm';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getOnboarding } from '@/app-layer/usecases/onboarding';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('onboarding.meta');
    return { title: t('welcome') };
}

/**
 * The welcome page (Phase 7.2, D44): a concept in one box, a genre and an audience, then straight into the premise
 * session. The workspace's root opens it for someone who may write while the workspace has no book and they have not
 * skipped it; it stays reachable afterwards (it then links back to the session, and offers the sample book).
 */
export default async function WelcomePage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    // Phase 7.3 (D46): a collaborator makes no book; its books are on the books page.
    if (!ctx.permissions.workspace.shared) redirect(APP_ROUTES.books(ctx.workspaceSlug));
    const t = await getTranslations('onboarding.welcome');
    const view = await getOnboarding(ctx);
    return (
        <ClientMessages namespaces={['onboarding']}>
            <div className="mx-auto w-full max-w-3xl space-y-section" data-testid="welcome-page">
                <PageHeader title={t('title')} description={t('description')} />
                <WelcomeForm workspaceSlug={ctx.workspaceSlug} view={view} canEdit={ctx.permissions.books.create} />
            </div>
        </ClientMessages>
    );
}
