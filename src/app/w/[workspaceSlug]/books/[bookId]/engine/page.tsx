import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { EnginePage } from '@/components/engine/EnginePage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getEnginePage } from '@/app-layer/usecases/engine-page';
import { orNotFound } from '@/lib/bible/page-data';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('game.engine');
    return { title: t('title') };
}

/**
 * A game's Engine page (Phase 13.2, D77): link an engine project's folder, start a run, and decide each plan. The desktop
 * application's: a 404 in the hosted service, for a novel, and while the tools are not released. `game.run` (OWNER and
 * EDITOR); anyone else who may read the game is told the page is not theirs.
 */
export default async function BookEnginePage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { book, initial, canRun, limitedProtection } = await orNotFound(getEnginePage(ctx, bookId));
    return (
        <ClientMessages namespaces={['game.engine', 'ui.recordStepper']}>
            <EnginePage workspaceSlug={ctx.workspaceSlug} book={book} initial={initial} canRun={canRun} limitedProtection={limitedProtection} />
        </ClientMessages>
    );
}
