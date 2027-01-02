import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PlanBusy } from '@/components/patterns/plans/PlanBusy';
import { PlanPage } from '@/components/patterns/plans/PlanPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getPlanPage, type PlanPageView } from '@/app-layer/usecases/recombination-plan-page';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { RateLimitedError } from '@/lib/errors/types';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('patterns.plans');
    return { title: `${t('title')} — Inkquisitor` };
}

/**
 * One story plan with its check, worked out on this request (Phase 8.3c; D55, D64): `bible.view` reads, a 404 for a
 * plan or book the viewer does not reach and while PATTERNS is off. While the process runs as many checks as it may
 * (429 PATTERN_CHECK_BUSY), the page says so and offers to try again; it is never a failure.
 */
export default async function PlanRoute({ params }: { params: Promise<{ workspaceSlug: string; bookId: string; planId: string }> }) {
    const { workspaceSlug, bookId, planId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    let view: PlanPageView | null = null;
    try {
        view = await orNotFound(getPlanPage(ctx, bookId, planId));
    } catch (err) {
        if (!(err instanceof RateLimitedError)) throw err;
    }
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    return (
        <ClientMessages namespaces={['billing', 'manuscript.picker', 'patterns.plans', 'ui.combobox']}>
            {view === null ? (
                <PlanBusy workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} />
            ) : (
                <PlanPage workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} view={view} canManageBilling={ctx.permissions.workspace.billing} />
            )}
        </ClientMessages>
    );
}
