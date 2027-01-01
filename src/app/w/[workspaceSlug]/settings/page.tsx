import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/layout/PageHeader';
import { AiUseStatement } from '@/components/settings/AiUseStatement';
import { EmailSettingsPanel } from '@/components/settings/EmailSettingsPanel';
import { NotificationSettingsPanel } from '@/components/settings/NotificationSettingsPanel';
import { SessionsPanel } from '@/components/settings/SessionsPanel';
import { RestorableWorkspaces } from '@/components/settings/RestorableWorkspaces';
import { YourDataPanel } from '@/components/settings/YourDataPanel';
import { getUserCtx, getWorkspacePageCtx } from '@/app-layer/context';
import { getAccountEmailStatus } from '@/app-layer/usecases/account-email';
import { getEmailPreferences } from '@/app-layer/usecases/email-preferences';
import { getNotificationPreferences } from '@/app-layer/usecases/notifications';
import { listMySessions } from '@/app-layer/usecases/sessions';
import { listRestorableWorkspaces } from '@/app-layer/usecases/workspace-deletion';
import { proseReviewEnabled } from '@/app-layer/usecases/prose-usefulness-review';
import { isOperatorContext } from '@/app-layer/usecases/operations';
import { patternCatalogueReviewOffered } from '@/app-layer/usecases/pattern-catalogue-review';
import { patternsPageOffered } from '@/app-layer/usecases/patterns-offered';
import { toolsAreOffered } from '@/app-layer/usecases/agent-run-common';
import { studiesOffered } from '@/lib/game/studies-offered';
import { APP_ROUTES } from '@/lib/app-routes';
import { currentSessionId } from '@/lib/auth/current-session';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Settings — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * Settings: the signed-in person's sessions; "How Inkquisitor uses AI", the written D3 statement every member reads
 * (Phase 5.H-a, roadmap 5.H item 5); and "Your data", the OWNER's full export and whole-workspace deletion (5.H-a,
 * D36), offered only when the role's permission set holds them. A person who still has a workspace never lands on
 * `/no-workspace`, so the deleted workspaces they may restore (an OWNER's, within 30 days) are listed here too. Since
 * 5.H-b an OWNER also finds the prose-check usefulness review here, while `PROSE_REVIEW` is on; since 6.3 every member
 * finds the workspace's author bio (D40), which the OWNER and EDITORs edit; since 7.1 the OWNER finds the plan and
 * billing page (D43); since 7.2 every member finds their own email choices (D44): the address emails go to and the
 * two lifecycle emails, off until turned on. Since 2026-12-17 the operator (the OWNERs of `OPERATOR_WORKSPACE_ID`, and
 * nobody else) finds Operations here: the switch for the nightly injection red-team. Since #110 every member finds their
 * in-app notification switches for this workspace, each on until turned off. Since 13.4 whoever may run a tool finds
 * Tools here, in the desktop application alone; since 17.2 whoever may study a game finds Studies of games, where
 * studies are offered.
 */
export default async function SettingsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const t = await getTranslations('pages.settings');
    const tReview = await getTranslations('proseReview');
    const tBio = await getTranslations('materials.bio');
    const tBilling = await getTranslations('billing');
    const tCollab = await getTranslations('collaboration.settings');
    const tOps = await getTranslations('operations');
    const tCatalogue = await getTranslations('patterns.review');
    const tPatterns = await getTranslations('patterns.catalogue');
    const tTools = await getTranslations('game.tools');
    const tStudy = await getTranslations('game.study');
    const { workspaceSlug } = await params;
    const { ctx: workspace, workspaceName } = await getWorkspacePageCtx(workspaceSlug);
    const ctx = await getUserCtx();
    const sessions = await listMySessions(ctx, await currentSessionId());
    const restorable = (await listRestorableWorkspaces(ctx)).workspaces;
    const emailAccount = await getAccountEmailStatus(ctx);
    const emailPreferences = (await getEmailPreferences(ctx)).preferences;
    const notificationPreferences = (await getNotificationPreferences(workspace)).preferences;
    return (
        <ClientMessages namespaces={['emailPrefs', 'noWorkspace.deleted', 'notifications.settings', 'settingsPage.sessions', 'settingsPage.yourData']}>
            <div className="space-y-section" data-testid="settings-page">
                <PageHeader title={t('title')} description={t('description')} />
                <SessionsPanel initialSessions={sessions} />
                <EmailSettingsPanel account={emailAccount} initialPreferences={emailPreferences} />
                <NotificationSettingsPanel workspaceSlug={workspace.workspaceSlug} initialPreferences={notificationPreferences} />
                <AiUseStatement />
                <YourDataPanel
                    workspaceSlug={workspace.workspaceSlug}
                    workspaceName={workspaceName}
                    canExport={workspace.permissions.workspace.export}
                    canDelete={workspace.permissions.workspace.delete}
                />
                <RestorableWorkspaces workspaces={restorable} />
                {workspace.permissions.workspace.billing ? (
                    <Card className="space-y-tight p-4" data-testid="billing-link">
                        <Link href={APP_ROUTES.billing(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-billing">
                            {tBilling('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tBilling('linkHelp')}</p>
                    </Card>
                ) : null}
                {workspace.permissions.workspace.shared ? (
                    <Card className="space-y-tight p-4" data-testid="author-bio-link">
                        <Link href={APP_ROUTES.authorBio(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-author-bio">
                            {tBio('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tBio('linkHelp')}</p>
                    </Card>
                ) : null}
                {workspace.permissions.members.manage ? (
                    <Card className="space-y-tight p-4" data-testid="collaborators-link">
                        <Link href={APP_ROUTES.collaborators(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-collaborators">
                            {tCollab('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tCollab('linkHelp')}</p>
                    </Card>
                ) : null}
                {proseReviewEnabled() && workspace.permissions.workspace.manage ? (
                    <Card className="space-y-tight p-4" data-testid="prose-review-link">
                        <Link href={APP_ROUTES.proseReview(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-prose-review">
                            {tReview('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tReview('linkHelp')}</p>
                    </Card>
                ) : null}
                {patternsPageOffered() && workspace.permissions.patterns.view ? (
                    <Card className="space-y-tight p-4" data-testid="patterns-link">
                        <Link href={APP_ROUTES.patterns(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-patterns">
                            {tPatterns('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tPatterns('linkHelp')}</p>
                    </Card>
                ) : null}
                {patternCatalogueReviewOffered(workspace) ? (
                    <Card className="space-y-tight p-4" data-testid="pattern-catalogue-review-link">
                        <Link href={APP_ROUTES.patternCatalogueReview(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-pattern-catalogue-review">
                            {tCatalogue('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tCatalogue('linkHelp')}</p>
                    </Card>
                ) : null}
                {isOperatorContext(workspace) ? (
                    <Card className="space-y-tight p-4" data-testid="operations-link">
                        <Link href={APP_ROUTES.operations(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-operations">
                            {tOps('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tOps('linkHelp')}</p>
                    </Card>
                ) : null}
                {toolsAreOffered() && workspace.permissions.game.run ? (
                    <Card className="space-y-tight p-4" data-testid="tools-link">
                        <Link href={APP_ROUTES.tools(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-tools">
                            {tTools('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tTools('linkHelp')}</p>
                    </Card>
                ) : null}
                {studiesOffered() && workspace.permissions.game.study ? (
                    <Card className="space-y-tight p-4" data-testid="game-studies-link">
                        <Link href={APP_ROUTES.gameStudies(workspace.workspaceSlug)} className="text-sm font-medium text-content-brand hover:underline" id="settings-game-studies">
                            {tStudy('link')}
                        </Link>
                        <p className="text-sm text-content-muted">{tStudy('linkHelp')}</p>
                    </Card>
                ) : null}
            </div>
        </ClientMessages>
    );
}
