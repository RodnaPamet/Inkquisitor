import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { FactsReview } from '@/components/sources/FactsReview';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { listSeriesFacts } from '@/app-layer/usecases/source-facts';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('sources.facts');
    return { title: t('seriesTitle') };
}

/** The series library's facts (Phase 4.0, D26), confirmed once for every book that draws on them. */
export default async function SeriesFactsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    // Phase 7.3 (D46 answer 12): every member and a co-author read the series library; only a member changes it.
    if (!ctx.permissions.series.view) notFound();
    const initial = await listSeriesFacts(ctx);
    return (
        <ClientMessages namespaces={['sources.facts', 'sources.reasons', 'ui.recordStepper']}>
            <FactsReview workspaceSlug={ctx.workspaceSlug} book={null} initial={initial} canEdit={ctx.permissions.bible.edit && ctx.permissions.workspace.shared} />
        </ClientMessages>
    );
}
