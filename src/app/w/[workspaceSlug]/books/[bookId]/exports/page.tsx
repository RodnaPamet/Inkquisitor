import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ExportsPage } from '@/components/exports/ExportsPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getExportsPage } from '@/app-layer/usecases/exports';
import { getPlanAccess } from '@/app-layer/usecases/billing';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('exports');
    return { title: t('title') };
}

/**
 * A book's Exports page (Phase 6.2, D39): request a DOCX, EPUB or print PDF of the manuscript or the bible as PDF or
 * Markdown, or a game's spec (12.4), follow each build, read EPUBCheck's verdict and download a ready file. `books.export` (OWNER and EDITOR);
 * a READER is told the page is not theirs. A book the workspace does not hold is a 404.
 */
export default async function BookExportsPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    const initial = ctx.permissions.books.export ? await orNotFound(getExportsPage(ctx, bookId)) : null;
    const planAccess = initial ? await getPlanAccess(ctx) : null;
    return (
        <ClientMessages namespaces={['billing', 'exports', 'game.exports', 'ui.recordStepper']}>
            <ExportsPage workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} initial={initial} planAccess={planAccess} />
        </ClientMessages>
    );
}
