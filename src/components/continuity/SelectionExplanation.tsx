'use client';

/**
 * Reasoning roadmap I4: "Why these facts were checked together" — on the Continuity page's nightly card, the latest
 * night's oversized subjects (more facts than one check holds), each with what its check held and why, and its witness
 * pairs (a fact new to the check beside an older fact it could contradict) as the facts stand NOW. I4.H: an editor
 * (`canEdit`, `bible.edit`, passed down) may dismiss a subject's explanation — it stays hidden while later nights explain
 * the same pairs — and show the dismissed ones again; a reader sees the explanation and the count, and no control.
 * Every text renders as React text; reasons are worded from their codes; a fact no longer in the book says so.
 */
import { useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import type { ContinuityPage, SelectionFactView, SelectionSubjectView } from '@/lib/continuity/api-client';

function PairFact({ fact, label }: { fact: SelectionFactView | null; label: string }) {
    const t = useTranslations('continuity.selection');
    return (
        <p className="min-w-0 break-words text-sm text-content-default">
            <span className="font-medium text-content-emphasis">{label}: </span>
            {fact ? fact.statement : <span className="italic text-content-muted">{t('unavailable')}</span>}
        </p>
    );
}

function SubjectExplanation({ subject, onDismiss }: { subject: SelectionSubjectView; onDismiss: ((s: SelectionSubjectView) => void) | null }) {
    const t = useTranslations('continuity.selection');
    const name = subject.elementName ?? t('subjectGone');
    return (
        <li className="space-y-tight rounded-md border border-border-subtle p-compact" data-testid="selection-subject">
            <div className="flex flex-wrap items-start justify-between gap-tight">
                <p className="min-w-0 break-words text-sm font-medium text-content-emphasis">{name}</p>
                {onDismiss ? (
                    <Button type="button" size="sm" variant="secondary" onClick={() => onDismiss(subject)} aria-label={t('dismissLabel', { subject: name })} data-testid="selection-dismiss">
                        {t('dismiss')}
                    </Button>
                ) : null}
            </div>
            <p className="text-sm text-content-muted">{t('facts', { fresh: subject.newFacts, sent: subject.factsSent, omitted: subject.factsOmitted })}</p>
            <p className="text-sm text-content-muted">{t('pairsCount', { shown: subject.pairsShown, omitted: subject.pairsOmitted })}</p>
            {subject.reasons.map((r) => (
                <p key={r} className="text-sm text-content-muted" data-testid="selection-reason">
                    {t(`reasons.${r}`)}
                </p>
            ))}
            {subject.pairs.length > 0 ? (
                <ul className="space-y-tight" aria-label={t('pairsLabel', { subject: subject.elementName ?? t('subjectGone') })}>
                    {subject.pairs.map((p, i) => (
                        <li key={`${p.newFact?.id ?? 'gone'}-${p.oldFact?.id ?? 'gone'}-${i}`} className="space-y-tight border-l-2 border-border-subtle pl-compact" data-testid="selection-pair">
                            <PairFact fact={p.newFact} label={t('newFact')} />
                            <PairFact fact={p.oldFact} label={t('oldFact')} />
                            <StatusBadge variant={p.shown ? 'success' : 'warning'} data-testid="selection-pair-status">
                                {p.shown ? t('shown') : t('cut')}
                            </StatusBadge>
                        </li>
                    ))}
                </ul>
            ) : null}
            {subject.pairsCut ? <p className="text-sm text-content-muted">{t('pairsCut')}</p> : null}
        </li>
    );
}

export function SelectionExplanation({
    selection,
    canEdit = false,
    onDismiss = () => undefined,
    onShowDismissed = () => undefined,
}: {
    selection: ContinuityPage['selection'];
    canEdit?: boolean;
    onDismiss?: (s: SelectionSubjectView) => void;
    onShowDismissed?: () => void;
}) {
    const t = useTranslations('continuity.selection');
    // With every subject dismissed the section still stands, so the count (and, for an editor, the way back) is shown.
    if (selection.subjects.length === 0 && selection.dismissed === 0) return null;
    return (
        <section className="space-y-tight" aria-labelledby="continuity-selection-title" data-testid="continuity-selection">
            <h3 id="continuity-selection-title" className="text-sm font-semibold text-content-emphasis">
                {t('title')}
            </h3>
            <p className="text-sm text-content-muted">{selection.checkedAt ? t('intro', { when: formatDateTime(selection.checkedAt) }) : t('introUndated')}</p>
            {selection.subjects.length > 0 ? (
            <ul className="space-y-tight">
                {selection.subjects.map((s) => (
                    <SubjectExplanation key={s.subjectKey} subject={s} onDismiss={canEdit ? onDismiss : null} />
                ))}
            </ul>
            ) : null}
            {selection.dismissed > 0 ? (
                <div className="flex flex-wrap items-center gap-tight" data-testid="continuity-selection-dismissed">
                    <p className="text-sm text-content-muted">{t('dismissedCount', { count: selection.dismissed })}</p>
                    {canEdit ? (
                        <Button type="button" size="sm" variant="secondary" onClick={onShowDismissed} data-testid="selection-show-dismissed">
                            {t('showDismissed')}
                        </Button>
                    ) : null}
                </div>
            ) : null}
            {selection.truncated ? (
                <p className="text-sm text-content-muted" data-testid="continuity-selection-truncated">
                    {t('truncated')}
                </p>
            ) : null}
        </section>
    );
}
