import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { PatternCatalogueReviewPanel } from '@/components/settings/PatternCatalogueReviewPanel';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getPatternCatalogueReview, patternCatalogueReviewOffered } from '@/app-layer/usecases/pattern-catalogue-review';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Catalogue review — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * The catalogue review (Phase 8.2, D54, D111): the operator accepts, corrects or rejects each occurrence of a catalogue
 * work's committed reading, unit by unit, and exports the verdicts as `review.json` to commit. A 404 unless
 * PATTERN_CATALOGUE_REVIEW and PATTERNS are on, outside the operator's workspace, and for anyone without
 * `workspace.manage`.
 */
export default async function PatternCatalogueReviewPage({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const t = await getTranslations('patterns.review');
    const { workspaceSlug } = await params;
    const sp = await searchParams;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.workspace.manage || !patternCatalogueReviewOffered(ctx)) notFound();
    const one = (v: string | string[] | undefined) => (typeof v === 'string' && v.length <= 40 ? v : undefined);
    const work = one(sp.work);
    const query: Record<string, string> = {};
    if (work === 'commedia' || work === 'odyssey') query.work = work;
    const unit = one(sp.unit);
    if (unit !== undefined) query.unit = unit;
    const view = await getPatternCatalogueReview(ctx, query);
    return (
        <ClientMessages namespaces={['patterns.review', 'ui.combobox']}>
            <div className="space-y-section" data-testid="pattern-catalogue-review-page">
                <PageHeader title={t('title')} description={t('description')} />
                <PatternCatalogueReviewPanel key={`${view.shown?.work ?? ''}:${view.shown?.unit ?? ''}`} workspaceSlug={ctx.workspaceSlug} initial={view} />
            </div>
        </ClientMessages>
    );
}
