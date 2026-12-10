import { redirect } from 'next/navigation';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { shouldWelcome } from '@/app-layer/usecases/onboarding';
import { APP_ROUTES } from '@/lib/app-routes';

export const dynamic = 'force-dynamic';

/**
 * A workspace's root opens its Books page; or, for someone who may write in a workspace with no book who has not
 * skipped it, the welcome page (Phase 7.2, D44).
 */
export default async function WorkspaceHome({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    redirect((await shouldWelcome(ctx)) ? APP_ROUTES.welcome(ctx.workspaceSlug) : APP_ROUTES.books(ctx.workspaceSlug));
}
