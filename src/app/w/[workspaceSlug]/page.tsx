import { redirect } from 'next/navigation';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { workspaceHomePath } from '@/app-layer/usecases/entry-redirect';
import { currentGateClaims } from '@/lib/auth/current-session';

export const dynamic = 'force-dynamic';

/**
 * A workspace's root opens its Books page; or, for someone who may write in a workspace with no book who has not
 * skipped it, the welcome page (Phase 7.2, D44). The proxy rewrites a document request for this address to the entry
 * route (`src/app/api/entry/route.ts`), which answers the same redirect as a bare 307 (issue #121); this page answers
 * a client navigation's request and any spelling the proxy does not rewrite.
 */
export default async function WorkspaceHome({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    redirect(await workspaceHomePath(ctx, { requestedSlug: workspaceSlug, claims: await currentGateClaims() }));
}
