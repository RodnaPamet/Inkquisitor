import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { StructurePage } from '@/components/game/structure/StructurePage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getGameStructure } from '@/app-layer/usecases/game-structure';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { kindSummaries } from '@/lib/bible/ui-model';
import { STRUCTURE_KINDS, type StructureKind } from '@/lib/game/structure/vocabulary';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('game.structure');
    return { title: t('title') };
}

/**
 * A game's structure checks (12.7, D74): worked out from its bible on this request, never stored. Whoever reads the game
 * reads them, in both editions. A book, like a game the workspace does not hold, is a 404.
 */
export default async function GameStructurePage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const view = await orNotFound(getGameStructure(ctx, bookId));
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    const labels = new Map(kindSummaries('GAME').map((k) => [k.kind as string, k.label] as const));
    const kindLabels = Object.fromEntries(STRUCTURE_KINDS.map((k) => [k, labels.get(k)!])) as Record<StructureKind, string>;
    return (
        <ClientMessages namespaces={['ui.recordStepper']}>
            <StructurePage workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} view={view} kindLabels={kindLabels} />
        </ClientMessages>
    );
}
