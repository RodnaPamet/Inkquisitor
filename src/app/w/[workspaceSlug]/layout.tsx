import type { ReactNode } from 'react';
import { PaymentNoticeBanner } from '@/components/billing/PaymentNoticeBanner';
import { WorkspaceAppShell } from '@/components/layout/WorkspaceAppShell';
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
 * payment banner while a renewal has failed (D48, 7.H-a; `getPaymentNotice`).
 */
export default async function WorkspaceLayout({ children, params }: { children: ReactNode; params: Promise<{ workspaceSlug: string }> }) {
    const { workspaceSlug } = await params;
    const { workspace, collaborator, paymentNotice } = await getCurrentWorkspaceView(workspaceSlug);
    return (
        <ClientMessages namespaces={['billing.paymentNotice', 'nav', 'notifications.bell', 'roles']}>
            <WorkspaceProvider value={workspace}>
                <ViewerScopeProvider collaborator={collaborator}>
                    <WorkspaceAppShell>
                        {paymentNotice && <PaymentNoticeBanner workspaceSlug={workspace.workspaceSlug} notice={paymentNotice} />}
                        {children}
                    </WorkspaceAppShell>
                </ViewerScopeProvider>
            </WorkspaceProvider>
        </ClientMessages>
    );
}
