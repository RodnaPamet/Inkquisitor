'use client';

/**
 * The prose-check usefulness review (Phase 5.H-b, roadmap 5.H item 3, D36): per rule, how useful its sampled findings
 * are by the rubric and with the owner's overrules; then the findings of one rule at a time, each in its public-domain
 * context with the rubric's label and why, and three choices — keep the rubric's label, or overrule it Useful or Not
 * useful. An overrule is saved at once (`PUT …/prose-usefulness`) and the figures move with it. Export downloads the
 * overrules as `overrules.json`, to commit beside the corpus, where they take precedence over the rubric.
 */
import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { BIBLE_API, bibleDownload, bibleFetch, reasonOf } from '@/lib/bible/api-client';
import type { ProseReviewItemView, ProseReviewView } from '@/lib/prose-checks/usefulness/review-view';

type Label = 'USEFUL' | 'NOT_USEFUL';

export interface ProseReviewPanelProps {
    workspaceSlug: string;
    initial: ProseReviewView;
}

interface Tally {
    labelled: number;
    useful: number;
}

const percent = (t: Tally) => (t.labelled === 0 ? null : Math.round((t.useful / t.labelled) * 1000) / 10);

export function ProseReviewPanel({ workspaceSlug, initial }: ProseReviewPanelProps) {
    const t = useTranslations('proseReview');
    const [items, setItems] = useState<ProseReviewItemView[]>(initial.items);
    const rules = initial.byRule.map((r) => r.ruleId);
    const [rule, setRule] = useState<string>(rules[0] ?? '');
    const [busy, setBusy] = useState<string | null>(null);

    const tallies = useMemo(() => {
        const out = new Map<string, { rubric: Tally; effective: Tally }>();
        for (const i of items) {
            const e = out.get(i.ruleId) ?? { rubric: { labelled: 0, useful: 0 }, effective: { labelled: 0, useful: 0 } };
            e.rubric.labelled++;
            if (i.rubric.label === 'USEFUL') e.rubric.useful++;
            e.effective.labelled++;
            if ((i.overrule ?? i.rubric.label) === 'USEFUL') e.effective.useful++;
            out.set(i.ruleId, e);
        }
        return out;
    }, [items]);
    const overruled = items.filter((i) => i.overrule !== null).length;
    const shown = items.filter((i) => i.ruleId === rule);

    async function overrule(item: ProseReviewItemView, label: Label | null) {
        setBusy(item.key);
        try {
            await bibleFetch(BIBLE_API.proseUsefulness(workspaceSlug), { method: 'PUT', body: { key: item.key, label } });
            setItems((all) => all.map((i) => (i.key === item.key ? { ...i, overrule: label } : i)));
        } catch (err) {
            toast.error(t('saveFailed', { reason: reasonOf(err) ?? '' }));
        } finally {
            setBusy(null);
        }
    }

    async function exportOverrules() {
        try {
            await bibleDownload(BIBLE_API.proseUsefulnessExport(workspaceSlug), 'overrules.json');
        } catch (err) {
            toast.error(t('saveFailed', { reason: reasonOf(err) ?? '' }));
        }
    }

    return (
        <div className="space-y-section">
            <Card className="space-y-default p-4" data-testid="prose-review-summary">
                <div className="flex flex-wrap items-center justify-between gap-default">
                    <p className="text-sm text-content-muted">{t('summary', { items: items.length, overruled, bar: Math.round(initial.bar * 100), version: initial.rulesVersion })}</p>
                    <Button variant="secondary" icon={<Download className="size-4" aria-hidden="true" />} onClick={() => void exportOverrules()} id="prose-review-export">
                        {t('export')}
                    </Button>
                </div>
                <ul className="divide-y divide-[var(--border-subtle)]" aria-label={t('byRule')}>
                    {initial.byRule.map((r) => {
                        const tally = tallies.get(r.ruleId) ?? { rubric: { labelled: 0, useful: 0 }, effective: { labelled: 0, useful: 0 } };
                        const rubric = percent(tally.rubric);
                        const effective = percent(tally.effective);
                        return (
                            <li key={r.ruleId} className="flex flex-wrap items-center justify-between gap-tight py-2 text-sm" data-testid="prose-review-rule" data-rule={r.ruleId}>
                                <span className="font-medium text-content-emphasis">{r.ruleId}</span>
                                <span className="text-content-muted">
                                    {t('ruleLine', { raised: r.raised, labelled: tally.rubric.labelled })}{' '}
                                    {rubric === null ? t('notAssessed') : t('rubricRate', { rate: rubric })} ·{' '}
                                    <span data-testid="prose-review-effective">{effective === null ? t('notAssessed') : t('effectiveRate', { rate: effective })}</span>
                                </span>
                            </li>
                        );
                    })}
                </ul>
            </Card>

            <div className="space-y-default">
                <ToggleGroup ariaLabel={t('chooseRule')} options={rules.map((r) => ({ value: r, label: r }))} selected={rule} selectAction={(v: string) => setRule(v)} />
                <ol className="space-y-default" aria-label={t('findingsOf', { rule })}>
                    {shown.map((item) => {
                        const effective = item.overrule ?? item.rubric.label;
                        return (
                            <li key={item.key} data-testid="prose-review-item" data-key={item.key}>
                                <Card className="space-y-tight p-4">
                                    <p className="text-xs text-content-muted">
                                        {item.id} · {item.book.title} ({item.book.genre}) · {t(`label.${item.rubric.label}`)} — {item.rubric.criterion}
                                    </p>
                                    <p className="text-sm text-content-default">
                                        …{item.before}
                                        <mark className="rounded-sm bg-bg-subtle px-0.5 font-semibold text-content-emphasis">{item.matched}</mark>
                                        {item.after}…
                                    </p>
                                    <div className="flex flex-wrap items-center gap-tight">
                                        <StatusBadge variant={effective === 'USEFUL' ? 'success' : 'neutral'} data-testid="prose-review-effective-label">
                                            {item.overrule ? t('overruledAs', { label: t(`label.${item.overrule}`) }) : t('rubricSays', { label: t(`label.${item.rubric.label}`) })}
                                        </StatusBadge>
                                        <Button size="sm" variant={item.overrule === 'USEFUL' ? 'primary' : 'secondary'} aria-pressed={item.overrule === 'USEFUL'} disabled={busy === item.key} onClick={() => void overrule(item, 'USEFUL')}>
                                            {t('useful')}
                                        </Button>
                                        <Button size="sm" variant={item.overrule === 'NOT_USEFUL' ? 'primary' : 'secondary'} aria-pressed={item.overrule === 'NOT_USEFUL'} disabled={busy === item.key} onClick={() => void overrule(item, 'NOT_USEFUL')}>
                                            {t('notUseful')}
                                        </Button>
                                        {item.overrule ? (
                                            <Button size="sm" variant="secondary" disabled={busy === item.key} onClick={() => void overrule(item, null)}>
                                                {t('useRubric')}
                                            </Button>
                                        ) : null}
                                    </div>
                                </Card>
                            </li>
                        );
                    })}
                </ol>
            </div>
        </div>
    );
}
