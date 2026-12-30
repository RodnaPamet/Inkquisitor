import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { GameReadinessPage } from '@/components/game/readiness/GameReadinessPage';
import { ReadinessPage } from '@/components/readiness/ReadinessPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { listGameMilestones } from '@/app-layer/usecases/game-milestones';
import { getGameReadiness } from '@/app-layer/usecases/game-readiness';
import { getBookReadiness } from '@/app-layer/usecases/readiness';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { kindSummaries } from '@/lib/bible/ui-model';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('readiness');
    return { title: t('title') };
}

/**
 * A book's Readiness page (Phase 6.1, D38): each stage's checklist and the final checklist of its publishing path,
 * computed from the book's rows on this request (never stored). A book the workspace does not hold is a 404.
 *
 * A GAME's (12.9, D74) is a checklist of its own, by its own stages, and its milestones: read by its own usecase and drawn
 * by its own components, with its own words. A book's page is as it was.
 */
export default async function BookReadinessPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit, canDeleteParts } = await bookEditAccess(ctx, bookId);
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    if (book.medium === 'GAME') {
        const view = await orNotFound(getGameReadiness(ctx, bookId));
        const { milestones, max } = await orNotFound(listGameMilestones(ctx, bookId));
        const kindLabels = Object.fromEntries(kindSummaries('GAME').map((k) => [k.kind, k.label] as const));
        return (
            <ClientMessages namespaces={['game.milestones']}>
                <GameReadinessPage workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} view={view} milestones={milestones} milestonesMax={max} kindLabels={kindLabels} canEdit={canEdit} canDelete={canDeleteParts && ctx.permissions.books.delete} />
            </ClientMessages>
        );
    }
    const initial = await orNotFound(getBookReadiness(ctx, bookId));
    return (
        <ClientMessages namespaces={['bible.errors', 'readiness', 'ui.recordStepper']}>
            <ReadinessPage workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} initial={initial} canEdit={canEdit} />
        </ClientMessages>
    );
}
