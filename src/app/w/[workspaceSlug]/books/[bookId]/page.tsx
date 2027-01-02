import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { BookBoard } from '@/components/bible/BookBoard';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getPlanAccess } from '@/app-layer/usecases/billing';
import { loadBookPage } from '@/app-layer/usecases/bible-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { kindSummaries } from '@/lib/bible/ui-model';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { toolsAreOffered } from '@/app-layer/usecases/agent-run-common';
import { patternsPageOffered } from '@/app-layer/usecases/patterns-offered';
import { getBookTour } from '@/app-layer/usecases/onboarding';
import { bookAreaLabels } from '@/lib/bible/book-area-labels';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('bible.meta');
    return { title: t('book') };
}

/**
 * A book's home (Phase 1.2): the board of element kinds. The book and its
 * board (per kind: counts and filled fields by aggregate, the first entries)
 * come from `loadBookPage`; the kinds and their field counts from the
 * template registry. A book the workspace does not hold, or a deleted one, is
 * a 404.
 */
export default async function BookPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit } = await bookEditAccess(ctx, bookId);
    const { book, board, unknownKindEntries } = await orNotFound(loadBookPage(ctx, bookId));
    const planAccess = ctx.permissions.books.export ? await getPlanAccess(ctx) : null;
    // Phase 7.2 (D44): the guided tour, for a member who has one left to see.
    const tour = await getBookTour(ctx, book.id);
    return (
        <ClientMessages
            namespaces={[
                'bible.board',
                'bible.completeness',
                'bible.createElement',
                'bible.deleteBook',
                'bible.errors',
                'bible.stage',
                'bible.transfer',
                'billing',
                'canvas.kinds',
                'collaboration.nav',
                'game.board',
                'game.maps.kinds',
                'game.project',
                'interview.launch',
                'game.personas', 'interview.personas',
                'interview.setup',
                'manuscript.outline',
                'onboarding.sample',
                'onboarding.tour',
                'search',
                'ui.combobox',
            ]}
        >
            <BookBoard
                areaLabels={await bookAreaLabels()}
                workspaceSlug={ctx.workspaceSlug}
                book={book}
                kinds={kindSummaries(book.medium)}
                board={board}
                unknownKindEntries={unknownKindEntries}
                canEdit={canEdit}
                canDeleteBook={ctx.permissions.books.delete}
                canExport={ctx.permissions.books.export}
                canExportBible={ctx.permissions.bible.export}
                planAccess={planAccess}
                tour={tour}
                canSeeComments={ctx.permissions.comments.view}
                canShare={ctx.permissions.books.share && !book.sample}
                structureLabel={book.medium === 'GAME' ? (await getTranslations('game.structure'))('title') : null}
                patternsLabel={book.medium === 'BOOK' && patternsPageOffered() ? (await getTranslations('patterns.plans'))('title') : null}
                engineLabel={book.medium === 'GAME' && ctx.permissions.game.run && toolsAreOffered() ? (await getTranslations('game.engine'))('title') : null}
                assetsLabel={book.medium === 'GAME' && toolsAreOffered() ? (await getTranslations('game.assets'))('title') : null}
            />
        </ClientMessages>
    );
}
