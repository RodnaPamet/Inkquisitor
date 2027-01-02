import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { PatternsCatalogue } from '@/components/patterns/PatternsCatalogue';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getPatternsPage, patternsPageOffered } from '@/app-layer/usecases/patterns-page';
import { getPlannableBooks } from '@/app-layer/usecases/recombination-plan-page';
import { ServiceUnavailableError } from '@/lib/errors/types';
import { ClientMessages } from '@/lib/i18n/client-messages';
import type { PatternsPageView } from '@/lib/patterns/catalogue/patterns-view';

export const metadata: Metadata = { title: 'Story patterns — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * The built-in story-pattern catalogue (Phase 8.2, D65): `patterns.view` (every member and collaborator), a 404 while
 * PATTERNS is off. It reads the catalogue mounted at boot and calls no model; a catalogue that does not mount is said
 * so (the API answers 503 CATALOGUE_NOT_MOUNTABLE), and with none committed it says no catalogue is mounted yet.
 */
export default async function PatternsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const t = await getTranslations('patterns.catalogue');
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.patterns.view || !patternsPageOffered()) notFound();
    let view: PatternsPageView | null = null;
    try {
        view = await getPatternsPage(ctx);
    } catch (err) {
        if (!(err instanceof ServiceUnavailableError)) throw err;
    }
    // 8.3c: "Use in a book" on each pattern, for a viewer who may plan (a mounted catalogue only).
    const plannable = view?.state === 'MOUNTED' ? await getPlannableBooks(ctx) : null;
    return (
        <ClientMessages namespaces={['billing', 'patterns.catalogue', 'patterns.plans.refusals', 'patterns.plans.use', 'ui.combobox']}>
            <div className="space-y-section" data-testid="patterns-page">
                <PageHeader title={t('title')} description={t('description')} />
                {view === null ? (
                    <Card className="p-4" data-testid="patterns-not-mountable">
                        <p className="text-sm text-content-muted">{t('notMountable')}</p>
                    </Card>
                ) : (
                    <PatternsCatalogue view={view} use={plannable ? { workspaceSlug: ctx.workspaceSlug, plannable } : undefined} />
                )}
            </div>
        </ClientMessages>
    );
}
