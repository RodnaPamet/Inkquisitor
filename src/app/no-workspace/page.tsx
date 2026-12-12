import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { SignOutButton } from '@/components/auth/SignOutButton';
import { RestorableWorkspaces } from '@/components/settings/RestorableWorkspaces';
import { SessionClaimsKeeper } from '@/components/auth/SessionClaimsKeeper';
import { getSessionUser, getUserCtx, holdsAdmittedWorkspace } from '@/app-layer/context';
import { listRestorableWorkspaces } from '@/app-layer/usecases/workspace-deletion';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'No workspace — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * Where the workspace gate sends a page request for a workspace the session
 * does not belong to (or that does not exist — the same answer, so slugs
 * cannot be probed). Since Phase 5.H-a it also lists the signed-in person's
 * DELETED workspaces they may still restore (an OWNER's, within 30 days).
 *
 * A signed-in person whom the database lists in a workspace the layout would
 * admit (`holdsAdmittedWorkspace`) may have been
 * sent here by a claim that is merely old (a workspace joined or restored on
 * another device, issue #12): the page asks for the claims to be read again, so
 * "Home" reaches it.
 */
export default async function NoWorkspacePage() {
    const t = await getTranslations('noWorkspace');
    const user = await getSessionUser();
    const restorable = user ? (await listRestorableWorkspaces(await getUserCtx())).workspaces : [];
    const belongsSomewhere = user ? await holdsAdmittedWorkspace(user.userId) : false;
    return (
        <ClientMessages namespaces={['auth.signout', 'noWorkspace.deleted']}>
            <AuthCard id="no-workspace" title={t('title')} description={t('description')}>
                {user ? <SessionClaimsKeeper refreshNow={belongsSomewhere} /> : null}
                <RestorableWorkspaces workspaces={restorable} />
                <Link href="/" className="block text-sm font-medium text-content-emphasis underline" id="no-workspace-home">
                    {t('home')}
                </Link>
                {user ? <SignOutButton variant="secondary" /> : null}
            </AuthCard>
        </ClientMessages>
    );
}
