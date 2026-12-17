import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { AuthorBioPanel } from '@/components/materials/AuthorBioPanel';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getAuthorBio } from '@/app-layer/usecases/materials';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Author bio — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * The workspace's author bio (Phase 6.3, D40): a short interview about the author, drafted from the answers and edited
 * by the OWNER or an EDITOR (`authorBio.edit`, owner decision 2026-12-04), read by every member. Stored once a workspace, reused by every book's materials.
 */
export default async function AuthorBioPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const t = await getTranslations('materials.bio');
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const view = await getAuthorBio(ctx);
    return (
        <ClientMessages namespaces={['approval', 'billing', 'materials']}>
            <div className="space-y-section" data-testid="author-bio-page">
                <PageHeader title={t('pageTitle')} description={t('pageDescription')} />
                <AuthorBioPanel workspaceSlug={ctx.workspaceSlug} initial={view} />
            </div>
        </ClientMessages>
    );
}
