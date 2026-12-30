import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { StudiesList } from '@/components/game/study/StudiesList';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { listGameStudies } from '@/app-layer/usecases/game-studies';
import { orNotFound } from '@/lib/bible/page-data';
import { studiesOffered } from '@/lib/game/studies-offered';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('game.study.list');
    return { title: t('title') };
}

/**
 * Studies of games (Phase 17.2, D81): the workspace's studies and a new one, for whoever may study (`game.study`). The
 * 404 a page that does not exist gets while studies are not offered here, and for everybody else in the workspace.
 */
export default async function GameStudiesPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    if (!studiesOffered()) notFound();
    const t = await getTranslations('game.study.list');
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.game.study) notFound();
    const list = await orNotFound(listGameStudies(ctx));
    return (
        <ClientMessages namespaces={['game.study']}>
            <div className="space-y-section" data-testid="game-studies-page">
                <PageHeader title={t('title')} description={t('description')} />
                <StudiesList workspaceSlug={ctx.workspaceSlug} studies={list.studies} truncated={list.truncated} max={list.max} />
            </div>
        </ClientMessages>
    );
}
