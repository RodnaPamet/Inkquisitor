import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AssetsPage } from '@/components/assets/AssetsPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getAssetsPage } from '@/app-layer/usecases/asset-page';
import { orNotFound } from '@/lib/bible/page-data';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('game.assets');
    return { title: t('title') };
}

/**
 * A game's Assets page (Phase 14.1, D77): each asset entry, its files, their checks and the decisions on them. The desktop
 * application's: a 404 in the hosted service, for a novel, and while the tools are not released. Whoever reads the game reads
 * it; `game.run` adds files and decides.
 */
export default async function BookAssetsPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const page = await orNotFound(getAssetsPage(ctx, bookId));
    return (
        <ClientMessages namespaces={['game.assets', 'game.engine.errors', 'ui.combobox', 'ui.recordStepper']}>
            <AssetsPage workspaceSlug={ctx.workspaceSlug} page={page} />
        </ClientMessages>
    );
}
