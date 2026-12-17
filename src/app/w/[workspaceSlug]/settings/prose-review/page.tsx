import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProseReviewPanel } from '@/components/settings/ProseReviewPanel';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getProseUsefulnessReview, proseReviewEnabled } from '@/app-layer/usecases/prose-usefulness-review';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Prose-check review — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * The prose-check usefulness review (Phase 5.H-b, roadmap 5.H item 3, D36): the OWNER spot-checks the rubric's label
 * on each finding of the 500-finding sample over public-domain novels and overrules any of them, then exports the
 * overrules to commit. A 404 unless `PROSE_REVIEW` is on (on outside production) and the viewer holds
 * `workspace.manage`.
 */
export default async function ProseReviewPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const t = await getTranslations('proseReview');
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!proseReviewEnabled() || !ctx.permissions.workspace.manage) notFound();
    const view = await getProseUsefulnessReview(ctx);
    return (
        <ClientMessages namespaces={['proseReview']}>
            <div className="space-y-section" data-testid="prose-review-page">
                <PageHeader title={t('title')} description={t('description')} />
                <ProseReviewPanel workspaceSlug={ctx.workspaceSlug} initial={view} />
            </div>
        </ClientMessages>
    );
}
