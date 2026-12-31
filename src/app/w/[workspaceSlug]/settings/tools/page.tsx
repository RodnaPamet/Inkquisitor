import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { getAssetLibrary } from '@/app-layer/usecases/asset-errands';
import { ToolsPage } from '@/components/tools/ToolsPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getTools } from '@/app-layer/usecases/tools';
import { orNotFound } from '@/lib/bible/page-data';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('game.tools');
    return { title: t('title') };
}

/**
 * Tools (Phase 13.4, D77): the programs found on this computer, for whoever may run them (`game.run`). The desktop
 * application's: a 404 in the hosted service, while the tools are not released, and for everybody else in the workspace.
 */
export default async function SettingsToolsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const t = await getTranslations('game.tools');
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.game.run) notFound();
    const initial = await orNotFound(getTools(ctx));
    const library = await orNotFound(getAssetLibrary(ctx));
    return (
        <ClientMessages namespaces={['game.tools']}>
            <div className="space-y-section" data-testid="tools-page">
                <PageHeader title={t('title')} description={t('description')} />
                <ToolsPage workspaceSlug={ctx.workspaceSlug} initial={initial} libraryOn={library.on} />
            </div>
        </ClientMessages>
    );
}
