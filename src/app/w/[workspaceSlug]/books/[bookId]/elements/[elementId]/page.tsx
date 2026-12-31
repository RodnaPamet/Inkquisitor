import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ElementPage } from '@/components/bible/ElementPage';
import { UnknownElement } from '@/components/bible/UnknownElement';
import { toolsAreOffered } from '@/app-layer/usecases/agent-run-common';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { loadElementOrUnknown, VERSION_PAGE_SIZE } from '@/app-layer/usecases/bible-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { fieldDefsFor, relationOptionsFor } from '@/lib/bible/ui-model';
import { kindLabels } from '@/lib/interview/page-model';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('bible.meta');
    return { title: t('element') };
}

/**
 * One bible element (Phase 1.2). Everything the page needs is read here
 * through `loadElementOrUnknown` — the book, the element with its fields and
 * relations, the first page of versions — and the kind's template is handed
 * over as plain data. The relation picker searches the book on demand. An
 * element the book does not hold (or of a deleted book) is a 404.
 */
export default async function BibleElementPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string; elementId: string }> }) {
    const { workspaceSlug, bookId, elementId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit, canDeleteParts, canComment } = await bookEditAccess(ctx, bookId);
    const loaded = await orNotFound(loadElementOrUnknown(ctx, bookId, elementId));
    const t = await getTranslations('bible.meta');
    const tBoard = await getTranslations('bible.board');
    // The layout is where a level meets the tools, so it is there where they are (13.2).
    const hasLayout = !loaded.unknownKind && loaded.book.medium === 'GAME' && loaded.element.kind === 'LEVEL' && toolsAreOffered();
    const layoutLabel = hasLayout ? (await getTranslations('game.layout'))('tab') : undefined;
    return (
        <ClientMessages
            namespaces={[
                'approval',
                'bible.autosave',
                'bible.details',
                'bible.element',
                'bible.errors',
                'bible.fields',
                'bible.history',
                'bible.relationSheet',
                'bible.relations',
                'bible.source',
                'bible.status',
                'billing',
                'canvas',
                'collaboration',
                'game.condition',
                'game.engine.errors',
                'game.entryAddress',
                'game.layout',
                'game.maps.edge',
                'game.maps.kinds',
                'game.maps.preview',
                'game.number',
                'game.personas', 'interview.personas',
                'interview.setup',
                'manuscript.beatScenes',
                'richtext',
                'ui.combobox',
                'ui.recordStepper',
            ]}
        >
            {/* 12.2: an entry a later version wrote, of a kind this one has no template for: the page says so and shows no more. */}
            {loaded.unknownKind ? (
                <UnknownElement workspaceSlug={ctx.workspaceSlug} book={{ id: loaded.book.id, title: loaded.book.title }} title={t('element')} booksLabel={tBoard('breadcrumbBooks')} />
            ) : (
                <ElementPage
                    workspaceSlug={ctx.workspaceSlug}
                    book={{ id: loaded.book.id, title: loaded.book.title }}
                    element={loaded.element}
                    fieldDefs={fieldDefsFor(loaded.element.kind)}
                    kindLabels={kindLabels()}
                    relationOptions={relationOptionsFor(loaded.element.kind, loaded.book.medium)}
                    initialVersions={loaded.versions}
                    versionPageSize={VERSION_PAGE_SIZE}
                    mapPreviews={loaded.maps}
                    canEdit={canEdit}
                    canDelete={canDeleteParts}
                    collaboration={{ comments: ctx.permissions.comments.view ? { canWrite: canComment, canResolve: canComment && ctx.permissions.comments.resolve } : null }}
                    layoutLabel={layoutLabel}
                    canBuildLevel={hasLayout && ctx.permissions.game.run}
                    showsAddress={loaded.book.medium === 'GAME'}
                />
            )}
        </ClientMessages>
    );
}
