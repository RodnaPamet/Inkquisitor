import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { StudyPage } from '@/components/game/study/StudyPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getStudyWorkbook } from '@/app-layer/usecases/game-study-play';
import { orNotFound } from '@/lib/bible/page-data';
import { studiesOffered } from '@/lib/game/studies-offered';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('game.study.list');
    return { title: t('title') };
}

/**
 * One study of a game (Phase 17.2, D81): Play, Notes, What I found, About this study. The 404 a page that does not
 * exist gets while studies are not offered, for an unknown study, and for whoever may not study (`game.study`).
 */
export default async function GameStudyPage({ params }: { params: Promise<{ workspaceSlug: string; studyId: string }> }) {
    if (!studiesOffered()) notFound();
    const { workspaceSlug, studyId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!ctx.permissions.game.study) notFound();
    const workbook = await orNotFound(getStudyWorkbook(ctx, studyId));
    return (
        <ClientMessages namespaces={['game.study', 'ui.recordStepper']}>
            <div data-testid="game-study-page">
                <StudyPage workspaceSlug={ctx.workspaceSlug} initial={workbook} />
            </div>
        </ClientMessages>
    );
}
