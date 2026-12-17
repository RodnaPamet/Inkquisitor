'use client';

/**
 * The operator's switch for the nightly Injection red-team workflow (owner decisions, 2026-12-17): On / Off, what a
 * night costs, how to run it once instead, and the workflow's last runs. Choosing On or Off PUTs the new value at
 * once (`…/operations/injection-redteam`); the switch shows the server's answer (GitHub's value read again after the
 * change), and a refusal is worded from its code (`operations.redteam.failure`), never the server's sentence. When
 * only the runs could not be listed, the switch still shows its state and the runs section says so (`runsFailure`)
 * rather than "has not run yet". The page reaches this panel only for the operator (every other workspace is a 404);
 * what it shows comes from the server.
 */
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { BIBLE_API, bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { isOperationsFailure, runEventLabel, runOutcomeLabel, type InjectionRedteamView, type OperationsFailure, type RunOutcomeLabel } from '@/lib/operations/view';

export interface InjectionRedteamPanelProps {
    workspaceSlug: string;
    /** The state read by the page, or null when it could not be read (then `failure` says why). */
    initial: InjectionRedteamView | null;
    failure: OperationsFailure | null;
}

const OUTCOME_TONE: Record<RunOutcomeLabel, 'neutral' | 'info' | 'success' | 'warning' | 'error'> = {
    QUEUED: 'info',
    IN_PROGRESS: 'info',
    SUCCESS: 'success',
    FAILURE: 'error',
    CANCELLED: 'warning',
    SKIPPED: 'neutral',
    OTHER: 'neutral',
};

export function InjectionRedteamPanel({ workspaceSlug, initial, failure: initialFailure }: InjectionRedteamPanelProps) {
    const t = useTranslations('operations.redteam');
    const [view, setView] = useState<InjectionRedteamView | null>(initial);
    const [failure, setFailure] = useState<OperationsFailure | 'OTHER' | null>(initialFailure);
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState<boolean | null>(null);

    async function choose(value: string) {
        if (!view || busy) return;
        const enabled = value === 'on';
        if (enabled === view.enabled) return;
        setBusy(true);
        setSaved(null);
        try {
            const next = await bibleFetch<InjectionRedteamView>(BIBLE_API.injectionRedteam(workspaceSlug), { method: 'PUT', body: { enabled } });
            setView(next);
            setFailure(null);
            setSaved(next.enabled);
        } catch (err) {
            const reason = reasonOf(err);
            setFailure(isOperationsFailure(reason) ? reason : 'OTHER');
        } finally {
            setBusy(false);
        }
    }

    return (
        <Card className="space-y-default p-4" data-testid="injection-redteam-panel">
            <h2 className="text-base font-semibold text-content-emphasis">{t('heading')}</h2>
            <p className="text-sm text-content-muted">{t('explanation')}</p>
            <p className="text-sm text-content-muted">{t('manual')}</p>
            {failure ? (
                <p role="alert" className="text-sm text-content-error" data-testid="injection-redteam-failure">
                    {t(`failure.${failure}`)}
                </p>
            ) : null}
            {view ? (
                <div className="space-y-tight">
                    <ToggleGroup
                        ariaLabel={t('switchLabel')}
                        options={[
                            { value: 'off', label: t('off') },
                            { value: 'on', label: t('on') },
                        ]}
                        selected={view.enabled ? 'on' : 'off'}
                        selectAction={(v: string) => void choose(v)}
                    />
                    <p className="text-sm text-content-default" aria-live="polite" data-testid="injection-redteam-state">
                        {busy ? t('saving') : saved !== null ? t(saved ? 'savedOn' : 'savedOff') : t(view.enabled ? 'stateOn' : 'stateOff')}
                    </p>
                </div>
            ) : null}
            {view ? (
                <section className="space-y-tight" aria-labelledby="injection-redteam-runs">
                    <h3 id="injection-redteam-runs" className="text-sm font-semibold text-content-emphasis">
                        {t('runsHeading')}
                    </h3>
                    {view.runsFailure ? (
                        <p className="text-sm text-content-muted" data-testid="injection-redteam-runs-failure">
                            {t('runsFailure')}
                        </p>
                    ) : view.runs.length === 0 ? (
                        <p className="text-sm text-content-muted">{t('noRuns')}</p>
                    ) : (
                        <ul className="space-y-tight" data-testid="injection-redteam-runs">
                            {view.runs.map((run, i) => {
                                const outcome = runOutcomeLabel(run);
                                return (
                                    <li key={`${run.createdAt}-${i}`} className="flex flex-wrap items-center gap-default text-sm text-content-default">
                                        <span>{formatDateTime(run.createdAt)}</span>
                                        <span className="text-content-muted">{t(`event.${runEventLabel(run)}`)}</span>
                                        <StatusBadge variant={OUTCOME_TONE[outcome]}>{t(`outcome.${outcome}`)}</StatusBadge>
                                        {run.htmlUrl ? (
                                            <a href={run.htmlUrl} target="_blank" rel="noopener noreferrer" className="text-content-brand hover:underline">
                                                {t('runLink')}
                                            </a>
                                        ) : null}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>
            ) : null}
        </Card>
    );
}
