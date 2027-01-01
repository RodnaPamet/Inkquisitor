import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { StoryMapWorkspace } from '@/components/canvas/StoryMapWorkspace';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { loadStoryMapPage } from '@/app-layer/usecases/story-maps';
import { orNotFound } from '@/lib/bible/page-data';
import { fieldDefsFor, kindSummaries, relationOptionsFor } from '@/lib/bible/ui-model';
import { MAP_ELEMENT_KINDS, isGameMap, mapKindFromSlug } from '@/lib/canvas/map-kinds';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ kind: string }> }): Promise<Metadata> {
    const { kind } = await params;
    const value = mapKindFromSlug(kind);
    if (!value) return { title: undefined };
    return { title: isGameMap(value) ? (await getTranslations('game.maps.kinds'))(value) : (await getTranslations('canvas.kinds'))(value) };
}

/**
 * One of a book's story maps (Phase 3.1, decision D18: the relationship map,
 * the plot board, the timeline; 12.6: a game's four beside them). The canvas is loaded in the browser only,
 * behind an error boundary (`StoryMapWorkspace`). A book the workspace does
 * not hold, or a map this project does not have, is a 404. `canEdit` is
 * `bible.edit`; a reader sees the map read-only. Each kind the map draws
 * (Phase 3.2) hands over its relation options (the type picker) and its
 * template fields (the element sheet), as plain data.
 */
export default async function StoryMapPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string; kind: string }> }) {
    const { workspaceSlug, bookId, kind } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit } = await bookEditAccess(ctx, bookId);
    const data = await orNotFound(loadStoryMapPage(ctx, bookId, kind));
    const kinds = kindSummaries(data.book.medium);
    const drawn = MAP_ELEMENT_KINDS[data.kind];
    return (
        <ClientMessages
            namespaces={[
                'bible.completeness',
                'bible.errors',
                'bible.fields',
                'billing',
                'canvas',
                'collaboration.presence',
                'enrichment',
                'game.condition',
                'game.maps',
                'game.number',
                'game.personas', 'interview.personas',
                'interview.setup',
                'manuscript.beatScenes',
                'richtext',
                'ui.combobox',
            ]}
        >
            <StoryMapWorkspace
                workspaceSlug={ctx.workspaceSlug}
                book={data.book}
                kind={data.kind}
                kindSlug={kind}
                initialMap={data.map}
                kindLabels={Object.fromEntries(kinds.map((k) => [k.kind, k.label]))}
                fieldCounts={Object.fromEntries(kinds.map((k) => [k.kind, k.fieldCount]))}
                relationOptions={Object.fromEntries(drawn.map((k) => [k, relationOptionsFor(k, data.book.medium)]))}
                fieldDefs={Object.fromEntries(drawn.map((k) => [k, fieldDefsFor(k)]))}
                canEdit={canEdit}
                showPresence
            />
        </ClientMessages>
    );
}
