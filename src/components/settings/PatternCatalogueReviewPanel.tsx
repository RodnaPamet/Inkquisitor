'use client';

/**
 * The catalogue review (Phase 8.2, D54, D111): each work's committed reading, then one unit's occurrences, each with
 * its move, its bindings, the reading's gloss and the passage around its quote (the translator's words, set apart from
 * ours), and three verdicts — Accept, Reject, or Correct (another move or binding, and the gloss dropped or rewritten).
 * A verdict is saved at once (`PUT …/pattern-catalogue-review`). Export downloads `review.json`, to commit.
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { StatusBadge } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';
import { APP_ROUTES } from '@/lib/app-routes';
import { BIBLE_API, bibleDownload, bibleFetch, reasonOf } from '@/lib/bible/api-client';
import type { CatalogueReviewView, CatalogueVerdict, ReviewOccurrenceView, ReviewVerdictView } from '@/lib/patterns/catalogue/review-view';

export interface PatternCatalogueReviewPanelProps {
    workspaceSlug: string;
    initial: CatalogueReviewView;
}

type Shown = NonNullable<CatalogueReviewView['shown']>;

function hrefOf(workspaceSlug: string, work: string, unit?: string): string {
    const q = new URLSearchParams({ work });
    if (unit !== undefined) q.set('unit', unit);
    return `${APP_ROUTES.patternCatalogueReview(workspaceSlug)}?${q.toString()}`;
}

export function PatternCatalogueReviewPanel({ workspaceSlug, initial }: PatternCatalogueReviewPanelProps) {
    const t = useTranslations('patterns.review');
    const [occurrences, setOccurrences] = useState<ReviewOccurrenceView[]>(() => [...(initial.shown?.occurrences ?? [])]);
    const [busy, setBusy] = useState<string | null>(null);
    const [correcting, setCorrecting] = useState<string | null>(null);
    const shown = initial.shown;

    async function save(o: ReviewOccurrenceView, verdict: CatalogueVerdict | null, correction?: { move: string; args: Record<string, string>; gloss: string }) {
        if (shown === null) return;
        setBusy(o.contentHash);
        try {
            const body: Record<string, unknown> = { work: shown.work, contentHash: o.contentHash, verdict };
            if (correction !== undefined) Object.assign(body, { move: correction.move, args: correction.args, gloss: correction.gloss.trim() === '' ? null : correction.gloss });
            const result = await bibleFetch<{ gloss: string | null }>(BIBLE_API.patternCatalogueReview(workspaceSlug), { method: 'PUT', body });
            const next: ReviewVerdictView | null =
                verdict === null
                    ? null
                    : {
                          verdict,
                          move: correction?.move ?? null,
                          slots: correction === undefined ? null : Object.entries(correction.args).map(([slot, key]) => ({ slot, entityKey: key, entityName: shown.entities.find((e) => e.key === key)?.name ?? key })),
                          gloss: result.gloss,
                      };
            setOccurrences((all) => all.map((x) => (x.contentHash === o.contentHash ? { ...x, verdict: next } : x)));
            setCorrecting(null);
        } catch (err) {
            toast.error(t('saveFailed', { reason: reasonOf(err) ?? '' }));
        } finally {
            setBusy(null);
        }
    }

    async function exportReview(work: string) {
        try {
            await bibleDownload(BIBLE_API.patternCatalogueReviewExport(workspaceSlug, work), 'review.json');
        } catch (err) {
            toast.error(t('saveFailed', { reason: reasonOf(err) ?? '' }));
        }
    }

    return (
        <div className="space-y-section">
            {initial.works.map((w) => (
                <Card key={w.work} className="space-y-default p-4" data-testid="catalogue-review-work" data-work={w.work}>
                    <div className="flex flex-wrap items-center justify-between gap-default">
                        <Link href={hrefOf(workspaceSlug, w.work)} className="text-sm font-medium text-content-brand hover:underline" aria-current={shown?.work === w.work ? 'page' : undefined}>
                            {t(`works.${w.work}`)}
                        </Link>
                        {w.reading.state === 'READY' ? (
                            <Button variant="secondary" icon={<Download className="size-4" aria-hidden="true" />} onClick={() => void exportReview(w.work)} data-testid="catalogue-review-export">
                                {t('export')}
                            </Button>
                        ) : null}
                    </div>
                    {w.reading.state === 'NO_READING' ? <p className="text-sm text-content-muted">{t('noReading')}</p> : null}
                    {w.reading.state === 'REFUSED' ? <p className="text-sm text-content-muted">{t('refused', { reason: t(`refusals.${w.reading.reason}`) })}</p> : null}
                    {w.reading.state === 'READY' ? (
                        <>
                            <p className="text-sm text-content-muted">{t('summary', { reviewed: w.reviewed, occurrences: w.occurrences })}</p>
                            {w.staleVerdicts > 0 ? <p className="text-sm text-content-muted">{t('stale', { count: w.staleVerdicts })}</p> : null}
                            <nav aria-label={t('units')} className="flex flex-wrap gap-tight">
                                {w.units
                                    .filter((u) => u.occurrences > 0)
                                    .map((u) => (
                                        <Link key={u.unit} href={hrefOf(workspaceSlug, w.work, u.unit)} className="rounded-sm px-1 text-xs text-content-default hover:underline" aria-current={shown?.work === w.work && shown.unit === u.unit ? 'page' : undefined}>
                                            {t('unitLine', { unit: u.unit, reviewed: u.reviewed, occurrences: u.occurrences })}
                                        </Link>
                                    ))}
                            </nav>
                        </>
                    ) : null}
                </Card>
            ))}

            {shown !== null ? (
                <section className="space-y-default" aria-label={t('occurrencesOf', { unit: shown.unit })}>
                    {occurrences.length === 0 ? <p className="text-sm text-content-muted">{t('noOccurrences')}</p> : null}
                    <ol className="space-y-default">
                        {occurrences.map((o) => (
                            <li key={o.key} data-testid="catalogue-review-occurrence" data-key={o.key}>
                                <Card className="space-y-tight p-4">
                                    <p className="text-xs text-content-muted">
                                        {o.key} · {o.moveLabel} · {o.slots.map((s) => `${s.slot}: ${s.entityName}`).join(', ')}
                                    </p>
                                    <figure className="space-y-tight">
                                        <blockquote className="whitespace-pre-line border-l-2 border-border-subtle pl-3 font-serif text-sm text-content-default">
                                            {o.before}
                                            <mark className="rounded-sm bg-bg-subtle px-0.5 font-semibold text-content-emphasis">{o.quote}</mark>
                                            {o.after}
                                        </blockquote>
                                        <figcaption className="text-xs text-content-muted">{t('translatorCitation', { translator: shown.translator, citation: o.citation })}</figcaption>
                                    </figure>
                                    <p className="text-sm text-content-emphasis">
                                        <span className="text-xs text-content-muted">{t('gloss')}: </span>
                                        {o.gloss}
                                    </p>
                                    {o.flags.includes('POSSIBLE_INSTRUCTION') ? <StatusBadge variant="warning">{t('flagged')}</StatusBadge> : null}
                                    <div className="flex flex-wrap items-center gap-tight">
                                        <StatusBadge variant={o.verdict === null ? 'neutral' : o.verdict.verdict === 'REJECT' ? 'error' : 'success'} data-testid="catalogue-review-verdict">
                                            {o.verdict === null ? t('unreviewed') : t(`verdict.${o.verdict.verdict}`)}
                                        </StatusBadge>
                                        <Button size="sm" variant={o.verdict?.verdict === 'ACCEPT' ? 'primary' : 'secondary'} aria-pressed={o.verdict?.verdict === 'ACCEPT'} disabled={busy === o.contentHash} onClick={() => void save(o, 'ACCEPT')}>
                                            {t('accept')}
                                        </Button>
                                        <Button size="sm" variant={o.verdict?.verdict === 'REJECT' ? 'primary' : 'secondary'} aria-pressed={o.verdict?.verdict === 'REJECT'} disabled={busy === o.contentHash} onClick={() => void save(o, 'REJECT')}>
                                            {t('reject')}
                                        </Button>
                                        <Button size="sm" variant={o.verdict?.verdict === 'CORRECT' ? 'primary' : 'secondary'} aria-pressed={o.verdict?.verdict === 'CORRECT'} disabled={busy === o.contentHash} onClick={() => setCorrecting(o.contentHash)}>
                                            {t('correct')}
                                        </Button>
                                        {o.verdict !== null ? (
                                            <Button size="sm" variant="secondary" disabled={busy === o.contentHash} onClick={() => void save(o, null)}>
                                                {t('clear')}
                                            </Button>
                                        ) : null}
                                    </div>
                                    {o.verdict?.verdict === 'CORRECT' ? (
                                        <p className="text-xs text-content-muted" data-testid="catalogue-review-correction">
                                            {t('correctedTo', { move: shown.moves.find((m) => m.code === o.verdict?.move)?.label ?? o.verdict.move ?? '' })} · {(o.verdict.slots ?? []).map((s) => `${s.slot}: ${s.entityName}`).join(', ')} · {o.verdict.gloss ?? t('glossDropped')}
                                        </p>
                                    ) : null}
                                    {correcting === o.contentHash ? <CorrectionForm occurrence={o} shown={shown} busy={busy === o.contentHash} onCancel={() => setCorrecting(null)} onSave={(c) => void save(o, 'CORRECT', c)} /> : null}
                                </Card>
                            </li>
                        ))}
                    </ol>
                </section>
            ) : null}
        </div>
    );
}

function CorrectionForm({ occurrence, shown, busy, onCancel, onSave }: { occurrence: ReviewOccurrenceView; shown: Shown; busy: boolean; onCancel: () => void; onSave: (c: { move: string; args: Record<string, string>; gloss: string }) => void }) {
    const t = useTranslations('patterns.review');
    const [move, setMove] = useState<string>(occurrence.move);
    const [args, setArgs] = useState<Record<string, string>>(() => Object.fromEntries(occurrence.slots.map((s) => [s.slot, s.entityKey])));
    const [gloss, setGloss] = useState<string>('');
    const moveOptions: ComboboxOption<undefined>[] = useMemo(() => shown.moves.map((m) => ({ value: m.code, label: m.label })), [shown.moves]);
    const entityOptions: ComboboxOption<undefined>[] = useMemo(() => shown.entities.map((e) => ({ value: e.key, label: e.name })), [shown.entities]);
    const slots = shown.moves.find((m) => m.code === move)?.slots ?? [];
    return (
        <div className="space-y-default rounded-sm border border-border-subtle p-3" data-testid="catalogue-review-correction-form">
            <FormField label={t('move')}>
                <Combobox<undefined, undefined>
                    options={moveOptions}
                    selected={moveOptions.find((o) => o.value === move) ?? null}
                    onSelect={(o) => {
                        setMove(o.value);
                        setArgs({});
                    }}
                    placeholder={t('choose')}
                    buttonProps={{ 'aria-label': t('move') }}
                />
            </FormField>
            {slots.map((s) => (
                <FormField key={s.key} label={t('slotLabel', { slot: s.key })} required={s.required}>
                    <Combobox<undefined, undefined>
                        options={entityOptions}
                        selected={entityOptions.find((o) => o.value === args[s.key]) ?? null}
                        onSelect={(o) => setArgs((a) => ({ ...a, [s.key]: o.value }))}
                        placeholder={t('notBound')}
                        buttonProps={{ 'aria-label': t('slotLabel', { slot: s.key }) }}
                    />
                </FormField>
            ))}
            <FormField label={t('newGloss')} description={t('newGlossHelp')}>
                <Textarea value={gloss} onChange={(e) => setGloss(e.target.value)} rows={2} maxLength={800} />
            </FormField>
            <div className="flex flex-wrap gap-tight">
                <Button size="sm" variant="primary" disabled={busy} onClick={() => onSave({ move, args, gloss })}>
                    {t('saveCorrection')}
                </Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={onCancel}>
                    {t('cancel')}
                </Button>
            </div>
        </div>
    );
}
