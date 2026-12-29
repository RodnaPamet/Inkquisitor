import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SceneEditorPage } from '@/components/manuscript/SceneEditorPage';
import { SCENE_PANEL_TABS, type ScenePanelTab } from '@/lib/manuscript/vocabulary';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { loadScenePage } from '@/app-layer/usecases/manuscript-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { kindLabels } from '@/lib/interview/page-model';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('manuscript.meta');
    return { title: t('scene') };
}

/**
 * One scene's editor (Phase 5.1, D33): the prose, its details, linked elements,
 * note and history. A scene or book the workspace does not hold is a 404.
 */
export default async function ScenePage({
    params,
    searchParams,
}: {
    params: Promise<{ workspaceSlug: string; bookId: string; sceneId: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const { workspaceSlug, bookId, sceneId } = await params;
    const sp = await searchParams;
    const openAt = openAtOf(sp);
    const initialPanel = panelOf(sp);
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit, canComment } = await bookEditAccess(ctx, bookId);
    const data = await orNotFound(loadScenePage(ctx, bookId, sceneId));
    return (
        <ClientMessages
            namespaces={[
                'aiUse',
                'approval',
                'collaboration',
                'game.project',
                'manuscript.card',
                'manuscript.draft',
                'manuscript.editor',
                'manuscript.history',
                'manuscript.picker',
                'manuscript.proseChecks',
                'manuscript.reasons',
                'ui.combobox',
            ]}
        >
            <SceneEditorPage
                key={sceneId}
                workspaceSlug={ctx.workspaceSlug}
                book={{ id: data.book.id, title: data.book.title, medium: data.book.medium }}
                initial={data.scene}
                canEdit={canEdit}
                kindLabels={kindLabels()}
                openAt={openAt}
                initialPanel={initialPanel}
                userId={ctx.userId}
                collaboration={{ comments: ctx.permissions.comments.view ? { canWrite: canComment, canResolve: canComment && ctx.permissions.comments.resolve } : null }}
            />
        </ClientMessages>
    );
}

/** Phase 5.H-a: `?at=<offset>&len=<n>` (a word-search result): two bounded integers, else nothing. */
function openAtOf(sp: Record<string, string | string[] | undefined>): { start: number; length: number } | null {
    const one = (v: string | string[] | undefined) => (typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : null);
    const start = one(sp.at);
    const length = one(sp.len);
    return start === null ? null : { start, length: Math.min(length ?? 1, 10_000) };
}

/** The D36 addendum (decision C): `?panel=<tab>` (a word-search result in the scene's card) — one of the panel's tabs, else the default. */
function panelOf(sp: Record<string, string | string[] | undefined>): ScenePanelTab {
    const v = sp.panel;
    return typeof v === 'string' && (SCENE_PANEL_TABS as readonly string[]).includes(v) ? (v as ScenePanelTab) : 'details';
}
