import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { InjectionRedteamPanel } from '@/components/settings/InjectionRedteamPanel';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { getInjectionRedteam, isOperatorContext, operationsFailureOf } from '@/app-layer/usecases/operations';
import type { InjectionRedteamView, OperationsFailure } from '@/lib/operations/view';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Operations — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * Operations (owner decisions, 2026-12-17): the operator's switch for the nightly Injection red-team workflow. A 404
 * for every workspace but `OPERATOR_WORKSPACE_ID`'s, and there for anyone but a full OWNER; the usecase asks again.
 * When GitHub cannot be read the page still renders, saying why.
 */
export default async function OperationsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const t = await getTranslations('operations');
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    if (!isOperatorContext(ctx)) notFound();
    let view: InjectionRedteamView | null = null;
    let failure: OperationsFailure | null = null;
    try {
        view = await getInjectionRedteam(ctx);
    } catch (err) {
        failure = operationsFailureOf(err);
        if (!failure) throw err;
    }
    return (
        <ClientMessages namespaces={['operations.redteam']}>
            <div className="space-y-section" data-testid="operations-page">
                <PageHeader title={t('title')} description={t('description')} />
                <InjectionRedteamPanel workspaceSlug={ctx.workspaceSlug} initial={view} failure={failure} />
            </div>
        </ClientMessages>
    );
}
