'use client';

/**
 * The book's PROSE CHECKS settings (Phase 5.2, D34), below the manuscript's
 * outline: the style sheet the checks read (a link to its STYLE element, or how
 * to make one), the rules — each on or off for the book —, the
 * inclusive-language check (off until the author turns it on, and never applied
 * to speech), the notes the author dismissed (all of them can be brought back),
 * and the book's character names that look or sound alike.
 *
 * Banned and favoured words, the tense, person, spelling and speech marks are
 * the STYLE element's fields, edited on its page like every bible entry. A
 * reader reads the settings as text.
 *
 * PART SHEETS (the D37 addendum A): each STYLE entry scoped to one part lists
 * the manuscript's parts; the author ticks the parts it covers (a part another
 * sheet covers is shown with that sheet's name and cannot be ticked — the
 * server refuses it too, 409 STYLE_PART_TAKEN).
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { APP_ROUTES } from '@/lib/app-routes';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { MANUSCRIPT_API } from '@/lib/manuscript/api-client';
import { PROSE_CHECK_REASONS, PROSE_RULES, TOGGLEABLE_RULE_IDS, type ProseCheckSettingsView, type ProseRuleId } from '@/lib/prose-checks/vocabulary';

export interface ProseCheckSettingsProps {
    workspaceSlug: string;
    bookId: string;
    canEdit: boolean;
}

export function ProseCheckSettings({ workspaceSlug, bookId, canEdit }: ProseCheckSettingsProps) {
    const t = useTranslations('manuscript.proseChecks');
    const [view, setView] = useState<ProseCheckSettingsView | null>(null);
    const [error, setError] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        let live = true;
        bibleFetch<ProseCheckSettingsView>(MANUSCRIPT_API.proseSettings(workspaceSlug, bookId))
            .then((v) => {
                if (live) setView(v);
            })
            .catch(() => {
                if (live) setError(true);
            });
        return () => {
            live = false;
        };
    }, [workspaceSlug, bookId]);

    const save = useCallback(
        async (next: { alexEnabled: boolean; rulesOff: ProseRuleId[]; rulesOn: ProseRuleId[] }) => {
            setSaving(true);
            setError(false);
            try {
                setView(await bibleFetch<ProseCheckSettingsView>(MANUSCRIPT_API.proseSettings(workspaceSlug, bookId), { method: 'PUT', body: next }));
            } catch {
                setError(true);
            } finally {
                setSaving(false);
            }
        },
        [workspaceSlug, bookId],
    );

    const [partsReason, setPartsReason] = useState<string | null>(null);
    const saveParts = useCallback(
        async (elementId: string, partIds: string[]) => {
            setSaving(true);
            setPartsReason(null);
            try {
                setView(await bibleFetch<ProseCheckSettingsView>(MANUSCRIPT_API.proseStyleSheetParts(workspaceSlug, bookId, elementId), { method: 'PUT', body: { partIds } }));
            } catch (err) {
                const reason = reasonOf(err);
                setPartsReason(reason && (PROSE_CHECK_REASONS as readonly string[]).includes(reason) ? reason : 'UNKNOWN');
            } finally {
                setSaving(false);
            }
        },
        [workspaceSlug, bookId],
    );

    const clearDismissals = useCallback(async () => {
        setSaving(true);
        try {
            await bibleFetch(MANUSCRIPT_API.proseDismissals(workspaceSlug, bookId), { method: 'DELETE' });
            setView((v) => (v ? { ...v, dismissals: 0 } : v));
        } catch {
            setError(true);
        } finally {
            setSaving(false);
        }
    }, [workspaceSlug, bookId]);

    return (
        <section aria-labelledby="prose-check-settings-title" data-testid="prose-check-settings">
            <Card className="space-y-default p-4">
                <div className="space-y-tight">
                    <h2 id="prose-check-settings-title" className="text-lg font-semibold text-content-emphasis">
                        {t('settings.title')}
                    </h2>
                    <p className="text-sm text-content-muted">{t('settings.help')}</p>
                </div>
                {!view ? (
                    <p className="text-sm text-content-muted" role="status">
                        {error ? t('settings.loadError') : t('settings.loading')}
                    </p>
                ) : (
                    <>
                        <p className="text-sm text-content-default" data-testid="prose-style-sheet">
                            {view.styleSheet ? (
                                <>
                                    {t('settings.sheet')}{' '}
                                    <Link className="font-medium text-content-brand hover:underline" href={APP_ROUTES.bibleElement(workspaceSlug, bookId, view.styleSheet.elementId)}>
                                        {view.styleSheet.name}
                                    </Link>
                                </>
                            ) : (
                                t('settings.noSheet')
                            )}
                        </p>

                        {view.partSheets.length > 0 ? (
                            <div className="space-y-tight" data-testid="prose-part-sheets">
                                <p className="text-sm text-content-muted">{t('settings.partSheetsHelp')}</p>
                                {view.partSheets.map((sheet) => (
                                    <fieldset key={sheet.elementId} className="space-y-tight" data-testid="prose-part-sheet">
                                        <legend className="text-sm font-medium text-content-emphasis">
                                            <Link className="text-content-brand hover:underline" href={APP_ROUTES.bibleElement(workspaceSlug, bookId, sheet.elementId)}>
                                                {sheet.name}
                                            </Link>
                                        </legend>
                                        {view.parts.length === 0 ? <p className="text-sm text-content-muted">{t('settings.noParts')}</p> : null}
                                        <ul className="grid gap-tight sm:grid-cols-2">
                                            {view.parts.map((part, i) => {
                                                const covers = sheet.partIds.includes(part.id);
                                                const other = view.partSheets.find((o) => o.elementId !== sheet.elementId && o.partIds.includes(part.id)) ?? null;
                                                const label = part.title ?? t('settings.untitledPart', { n: i + 1 });
                                                const box = `prose-part-${sheet.elementId}-${part.id}`;
                                                return (
                                                    <li key={part.id} className="flex items-start gap-tight">
                                                        {canEdit ? (
                                                            <Checkbox
                                                                id={box}
                                                                checked={covers}
                                                                disabled={saving || other !== null}
                                                                onCheckedChange={(v) => void saveParts(sheet.elementId, v === true ? [...sheet.partIds, part.id] : sheet.partIds.filter((p) => p !== part.id))}
                                                            />
                                                        ) : null}
                                                        <label htmlFor={canEdit ? box : undefined} className="text-sm text-content-default">
                                                            {label}
                                                            {canEdit ? null : <span className="text-content-muted"> · {covers ? t('settings.on') : t('settings.off')}</span>}
                                                            {other ? <span className="block text-xs text-content-muted">{t('settings.partCoveredBy', { name: other.name })}</span> : null}
                                                        </label>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                        {sheet.deletedParts > 0 ? <p className="text-xs text-content-muted">{t('settings.deletedParts', { count: sheet.deletedParts })}</p> : null}
                                    </fieldset>
                                ))}
                                {partsReason ? (
                                    <p className="text-sm text-content-error" role="alert" data-testid="prose-part-sheets-error">
                                        {partsReason === 'UNKNOWN' ? t('settings.saveError') : t(`reasons.${partsReason}`)}
                                    </p>
                                ) : null}
                            </div>
                        ) : null}

                        <fieldset className="space-y-tight">
                            <legend className="text-sm font-medium text-content-emphasis">{t('settings.rules')}</legend>
                            <ul className="grid gap-tight sm:grid-cols-2">
                                {TOGGLEABLE_RULE_IDS.map((rule) => {
                                    // 5.H-b review: an opt-in rule is off until turned on (`rulesOn`); every other one on until turned off.
                                    const optIn = PROSE_RULES[rule].optIn === true;
                                    const on = optIn ? view.rulesOn.includes(rule) : !view.rulesOff.includes(rule);
                                    const toggle = (v: boolean) =>
                                        optIn
                                            ? { alexEnabled: view.alexEnabled, rulesOff: view.rulesOff, rulesOn: v ? [...view.rulesOn, rule] : view.rulesOn.filter((r) => r !== rule) }
                                            : { alexEnabled: view.alexEnabled, rulesOff: v ? view.rulesOff.filter((r) => r !== rule) : [...view.rulesOff, rule], rulesOn: view.rulesOn };
                                    return (
                                        <li key={rule} className="flex items-start gap-tight">
                                            {canEdit ? (
                                                <Checkbox
                                                    id={`prose-rule-${rule}`}
                                                    checked={on}
                                                    disabled={saving}
                                                    onCheckedChange={(v) => void save(toggle(v === true))}
                                                />
                                            ) : null}
                                            <label htmlFor={canEdit ? `prose-rule-${rule}` : undefined} className="text-sm text-content-default">
                                                {t(`rules.${rule}.name`)}
                                                {canEdit ? null : <span className="text-content-muted"> · {on ? t('settings.on') : t('settings.off')}</span>}
                                                <span className="block text-xs text-content-muted">
                                                    {t(`rules.${rule}.about`)}
                                                    {optIn ? <> {t('settings.optIn')}</> : null}
                                                </span>
                                            </label>
                                        </li>
                                    );
                                })}
                            </ul>
                        </fieldset>

                        <div className="flex items-start gap-tight">
                            {canEdit ? (
                                <Checkbox id="prose-alex" checked={view.alexEnabled} disabled={saving} onCheckedChange={(v) => void save({ alexEnabled: v === true, rulesOff: view.rulesOff, rulesOn: view.rulesOn })} />
                            ) : null}
                            <label htmlFor={canEdit ? 'prose-alex' : undefined} className="text-sm text-content-default">
                                {t('rules.inclusive-language.name')}
                                {canEdit ? null : <span className="text-content-muted"> · {view.alexEnabled ? t('settings.on') : t('settings.off')}</span>}
                                <span className="block text-xs text-content-muted">{t('settings.alexHelp')}</span>
                            </label>
                        </div>

                        <div className="flex flex-wrap items-center gap-default text-sm text-content-default">
                            <span data-testid="prose-dismissals">{t('settings.dismissals', { count: view.dismissals })}</span>
                            {canEdit && view.dismissals > 0 ? (
                                <Button variant="secondary" size="sm" icon={<RotateCcw className="size-4" aria-hidden="true" />} onClick={() => void clearDismissals()} disabled={saving} id="prose-clear-dismissals">
                                    {t('settings.clearDismissals')}
                                </Button>
                            ) : null}
                        </div>

                        <div className="space-y-tight">
                            <h3 className="text-sm font-medium text-content-emphasis">{t('settings.similarNames')}</h3>
                            {view.similarNames.length === 0 ? (
                                <p className="text-sm text-content-muted">{t('settings.similarNone')}</p>
                            ) : (
                                <ul className="space-y-tight text-sm text-content-default" data-testid="prose-similar-names">
                                    {view.similarNames.map((p) => (
                                        <li key={`${p.a.id}-${p.b.id}`}>
                                            {t('settings.similarPair', { a: p.a.name, b: p.b.name })} <span className="text-content-muted">· {t(`settings.why.${p.why}`)}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {view.similarNamesCut ? <p className="text-xs text-content-muted">{t('settings.similarCut')}</p> : null}
                        </div>
                        {error ? (
                            <p className="text-sm text-content-error" role="alert">
                                {t('settings.saveError')}
                            </p>
                        ) : null}
                    </>
                )}
            </Card>
        </section>
    );
}
