import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { MaterialsPage } from '@/components/materials/MaterialsPage';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getPlanAccess } from '@/app-layer/usecases/billing';
import { getMaterialsPage } from '@/app-layer/usecases/materials';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { orNotFound } from '@/lib/bible/page-data';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('materials');
    return { title: t('title') };
}

/**
 * A book's Materials page (Phase 6.3, D40): each submission and launch material's short interview and the draft
 * assembled from its answers, labelled as a draft from them. A book the workspace does not hold is a 404.
 */
export default async function BookMaterialsPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const book = await orNotFound(requireBookForPage(ctx, bookId));
    const initial = await orNotFound(getMaterialsPage(ctx, bookId));
    const planAccess = await getPlanAccess(ctx);
    return <MaterialsPage workspaceSlug={ctx.workspaceSlug} book={{ id: book.id, title: book.title }} initial={initial} planAccess={planAccess} />;
}
