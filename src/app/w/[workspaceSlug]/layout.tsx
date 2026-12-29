import type { ReactNode } from 'react';
import { PaymentNoticeBanner } from '@/components/billing/PaymentNoticeBanner';
import { WorkspaceAddressMoved } from '@/components/layout/WorkspaceAddressMoved';
import { WorkspaceAppShell } from '@/components/layout/WorkspaceAppShell';
import { pageCapabilities } from '@/lib/edition';
import { EditionScopeProvider } from '@/lib/workspace/edition-scope';
import { WorkspaceProvider } from '@/lib/workspace/workspace-context';
import { getCurrentWorkspaceView } from '@/lib/workspace/current-workspace';
import { ViewerScopeProvider } from '@/lib/workspace/viewer-scope';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

/**
 * Every page in a workspace renders inside the shell with that workspace in
 * context. `getCurrentWorkspace` checks the membership in the database (the
 * edge gate only pre-filters on the JWT claim) and redirects a visitor with no
 * session to /login and a non-member to /no-workspace. `ViewerScopeProvider`
 * says whether the viewer is a collaborator, who is never shown a plan's name (7.3, D46). The OWNER alone is shown the
 * payment banner while a renewal has failed (D48, 7.H-a; `getPaymentNotice`). A page reached at the workspace's alias
 * (the name-derived slug it had before A-118, collab-1) renders as the workspace and moves itself to the workspace's own
 * slug once the session's gate admits it there (`WorkspaceAddressMoved`). `EditionScopeProvider`
 * says what this edition offers (10.3, D70): worked out here, so the browser is told and never reads a variable.
 */
export default async function WorkspaceLayout({ children, params }: { children: ReactNode; params: Promise<{ workspaceSlug: string }> }) {
    const { workspaceSlug } = await params;
    const { workspace, collaborator, paymentNotice } = await getCurrentWorkspaceView(workspaceSlug);
    return (
        <ClientMessages namespaces={['billing.paymentNotice', 'nav', 'notifications.bell', 'roles']}>
            <WorkspaceProvider value={workspace}>
                <ViewerScopeProvider collaborator={collaborator}>
                    <EditionScopeProvider capabilities={pageCapabilities()}>
                        <WorkspaceAppShell>
                            {workspace.workspaceSlug !== workspaceSlug && <WorkspaceAddressMoved from={workspaceSlug} to={workspace.workspaceSlug} />}
                            {paymentNotice && <PaymentNoticeBanner workspaceSlug={workspace.workspaceSlug} notice={paymentNotice} />}
                            {children}
                        </WorkspaceAppShell>
                    </EditionScopeProvider>
                </ViewerScopeProvider>
            </WorkspaceProvider>
        </ClientMessages>
    );
}
