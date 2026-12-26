'use client';

/**
 * A book's Materials page (Phase 6.3, D40): one card a material — logline, synopsis, query letter, blurb, comparable
 * titles, series potential, store description, keywords — each a short interview and a draft assembled from the
 * answers, LABELLED "a draft from your answers" wherever it is shown. The query letter's card carries the named
 * per-agent versions; the stores' card the validator's result over the store description and keywords; the last card
 * the workspace's author bio (stored once, reused by every book). Everything is read from the server and read again
 * after a change; nothing is computed in the browser.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { EntityDetailLayout } from '@/components/layout/EntityDetailLayout';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { useToastWithUndo } from '@/components/ui/hooks';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';
import { APP_ROUTES } from '@/lib/app-routes';
import { materialsApi, type MaterialActions, type MaterialsPage as MaterialsPageView, type QueryVariantView } from '@/lib/materials/api-client';
import type { StoreCheck } from '@/lib/materials/store-limits';
import { MATERIAL_TIERS, materialSlug, type MaterialKind } from '@/lib/materials/vocabulary';
import { DraftView, MaterialCard, useMaterialReasonText } from './MaterialCard';
import { PlanGate } from '@/components/billing/PlanGate';
import { planAllows, planUnlocking } from '@/lib/billing/plans';
import type { PlanAccess } from '@/lib/billing/view';

export interface MaterialsPageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    initial: MaterialsPageView;
    /** Phase 7.1 (D43): the workspace's plan; a deep-tier draft (the synopsis) names the plan that includes it. */
    planAccess?: PlanAccess | null;
}

function bookActions(slug: string, bookId: string, kind: MaterialKind): MaterialActions {
    return {
        saveAnswers: async (answers) => void (await materialsApi.saveAnswers(slug, bookId, kind, answers)),
        draft: async (confirm) => void (await materialsApi.draft(slug, bookId, kind, confirm)),
        edit: async (base, items) => void (await materialsApi.edit(slug, bookId, kind, base, items)),
        versions: (before) => materialsApi.versions(slug, bookId, kind, before),
        version: (n) => materialsApi.version(slug, bookId, kind, n),
    };
}

function VariantCard({ variant, canEdit, onSave, onDelete }: { variant: QueryVariantView; canEdit: boolean; onSave: (v: QueryVariantView, body: { agentName: string; personalLine: string; rebase?: boolean }) => Promise<boolean>; onDelete: (v: QueryVariantView) => void }) {
    const t = useTranslations('materials.variants');
    const [editing, setEditing] = useState(false);
    const [agentName, setAgentName] = useState(variant.agentName);
    const [personalLine, setPersonalLine] = useState(variant.personalLine);
    const [saving, setSaving] = useState(false);
    return (
        <li className="space-y-tight border-t border-border-subtle pt-default" data-testid="query-variant" data-variant={variant.id}>
            <div className="flex flex-wrap items-center justify-between gap-tight">
                <h4 className="text-sm font-semibold text-content-emphasis">{t('for', { agent: variant.agentName })}</h4>
                <span className="text-xs text-content-muted">{t('basedOn', { n: variant.basedOnVersion })}</span>
            </div>
            {editing ? (
                <form
                    className="space-y-default"
                    onSubmit={async (e) => {
                        e.preventDefault();
                        setSaving(true);
                        try {
                            if (await onSave(variant, { agentName, personalLine })) setEditing(false);
                        } finally {
                            setSaving(false);
                        }
                    }}
                >
                    <FormField label={t('agentName')} required>
                        <Input id={`variant-${variant.id}-agent`} value={agentName} onChange={(e) => setAgentName(e.target.value)} autoComplete="off" />
                    </FormField>
                    <FormField label={t('personalLine')} description={t('personalLineHelp')}>
                        <Textarea id={`variant-${variant.id}-line`} value={personalLine} onChange={(e) => setPersonalLine(e.target.value)} rows={3} />
                    </FormField>
                    <div className="flex flex-wrap gap-tight">
                        <Button type="submit" variant="primary" loading={saving}>
                            {t('save')}
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                            {t('cancel')}
                        </Button>
                    </div>
                </form>
            ) : (
                <div className="space-y-tight text-sm text-content-default" data-testid="query-variant-letter">
                    <StatusBadge variant="info">{t('draftLabel')}</StatusBadge>
                    <p>{t('greeting', { agent: variant.agentName })}</p>
                    {variant.personalLine ? <p className="whitespace-pre-line">{variant.personalLine}</p> : null}
                    <p>{variant.letter.map((i) => i.text).join(' ')}</p>
                </div>
            )}
            {variant.outdated ? <p className="text-xs text-content-muted">{t('outdated')}</p> : null}
            {canEdit && !editing ? (
                <div className="flex flex-wrap gap-tight">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setEditing(true)}>
                        {t('edit')}
                    </Button>
                    {variant.outdated ? (
                        <Button type="button" variant="secondary" size="sm" onClick={() => void onSave(variant, { agentName: variant.agentName, personalLine: variant.personalLine, rebase: true })}>
                            {t('rebase')}
                        </Button>
                    ) : null}
                    <Button type="button" variant="ghost" size="sm" onClick={() => onDelete(variant)}>
                        {t('remove')}
                    </Button>
                </div>
            ) : null}
        </li>
    );
}

function Variants({ workspaceSlug, bookId, variants, hasLetter, canEdit, onChanged }: { workspaceSlug: string; bookId: string; variants: QueryVariantView[]; hasLetter: boolean; canEdit: boolean; onChanged: () => Promise<void> }) {
    const t = useTranslations('materials.variants');
    const reasonText = useMaterialReasonText();
    const triggerUndo = useToastWithUndo();
    const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
    const [agentName, setAgentName] = useState('');
    const [personalLine, setPersonalLine] = useState('');
    const [adding, setAdding] = useState(false);
    const shown = variants.filter((v) => !hidden.has(v.id));
    return (
        <section className="space-y-default" aria-labelledby="query-variants-title" id="query-variants">
            <h3 id="query-variants-title" className="text-sm font-semibold text-content-emphasis">
                {t('title')}
            </h3>
            <p className="text-sm text-content-muted">{t('help')}</p>
            {shown.length === 0 ? <p className="text-sm text-content-muted">{t('none')}</p> : null}
            <ul className="space-y-default">
                {shown.map((v) => (
                    <VariantCard
                        key={`${v.id}:${v.version}`}
                        variant={v}
                        canEdit={canEdit}
                        onSave={async (variant, body) => {
                            try {
                                await materialsApi.updateVariant(workspaceSlug, bookId, variant.id, { expectedVersion: variant.version, ...body });
                                toast.success(t('saved'));
                                await onChanged();
                                return true;
                            } catch (err) {
                                toast.error(reasonText(err));
                                return false;
                            }
                        }}
                        onDelete={(variant) => {
                            const unhide = () => setHidden((h) => new Set([...h].filter((id) => id !== variant.id)));
                            setHidden((h) => new Set([...h, variant.id]));
                            triggerUndo({
                                message: t('removed', { agent: variant.agentName }),
                                undoMessage: t('undo'),
                                action: () => materialsApi.deleteVariant(workspaceSlug, bookId, variant.id),
                                undoAction: unhide,
                                onCommit: () => void onChanged().then(unhide, () => undefined),
                                onError: (err: unknown) => {
                                    unhide();
                                    toast.error(reasonText(err));
                                },
                            });
                        }}
                    />
                ))}
            </ul>
            {canEdit && hasLetter ? (
                <form
                    className="space-y-default"
                    aria-label={t('add')}
                    onSubmit={async (e) => {
                        e.preventDefault();
                        setAdding(true);
                        try {
                            await materialsApi.createVariant(workspaceSlug, bookId, agentName, personalLine);
                            setAgentName('');
                            setPersonalLine('');
                            toast.success(t('added'));
                            await onChanged();
                        } catch (err) {
                            toast.error(reasonText(err));
                        } finally {
                            setAdding(false);
                        }
                    }}
                >
                    <FormField label={t('agentName')} required>
                        <Input id="variant-new-agent" value={agentName} onChange={(e) => setAgentName(e.target.value)} autoComplete="off" />
                    </FormField>
                    <FormField label={t('personalLine')} description={t('personalLineHelp')}>
                        <Textarea id="variant-new-line" value={personalLine} onChange={(e) => setPersonalLine(e.target.value)} rows={3} />
                    </FormField>
                    <Button type="submit" variant="secondary" icon={<Plus className="size-4" />} loading={adding} disabled={agentName.trim() === ''} id="variant-add">
                        {t('add')}
                    </Button>
                </form>
            ) : null}
        </section>
    );
}

function Stores({ stores }: { stores: StoreCheck[] }) {
    const t = useTranslations('materials.stores');
    return (
        <Card className="space-y-default p-default" aria-labelledby="material-stores-title" id="material-stores" data-testid="material-stores">
            <h2 id="material-stores-title" className="text-base font-semibold text-content-emphasis">
                {t('title')}
            </h2>
            <p className="text-sm text-content-muted">{t('help')}</p>
            <ul className="divide-y divide-[var(--border-subtle)]">
                {stores.map((s) => (
                    <li key={s.store} className="space-y-tight py-default" data-testid="material-store" data-store={s.store} data-status={s.status}>
                        <div className="flex flex-wrap items-center justify-between gap-tight">
                            <span className="text-sm font-medium text-content-emphasis">{s.name}</span>
                            <StatusBadge variant={s.status === 'OK' ? 'success' : s.status === 'VIOLATIONS' ? 'warning' : 'neutral'}>{t(`status.${s.status}`)}</StatusBadge>
                        </div>
                        {s.violations.length > 0 ? (
                            <ul className="list-disc pl-default text-sm text-content-default">
                                {s.violations.map((v, i) => (
                                    <li key={`${v.code}-${i}`} data-testid="material-store-violation" data-code={v.code}>
                                        {t(`violation.${v.code}`, { limit: v.limit ?? 0, actual: v.actual ?? 0, n: (v.index ?? 0) + 1, tag: v.tag ?? '' })}
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        {s.unchecked.length > 0 ? <p className="text-xs text-content-muted">{t('unchecked', { count: s.unchecked.length })}</p> : null}
                    </li>
                ))}
            </ul>
            <p className="text-xs text-content-muted">{t('unverified')}</p>
        </Card>
    );
}

export function MaterialsPage({ workspaceSlug, book, initial, planAccess = null }: MaterialsPageProps) {
    const t = useTranslations('materials');
    const [view, setView] = useState(initial);
    const reload = async () => {
        try {
            setView(await materialsApi.page(workspaceSlug, book.id));
        } catch {
            // The page stays as it was; the next load reads it again.
        }
    };
    const hasLetter = view.materials.some((m) => m.kind === 'QUERY_LETTER' && m.latest !== null);
    return (
        <EntityDetailLayout
            id="materials-page"
            breadcrumbs={[{ label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) }, { label: t('title') }]}
            title={t('title')}
            meta={<span className="text-sm text-content-muted">{t('subtitle')}</span>}
        >
            <div className="space-y-section">
                <p className="text-sm text-content-muted">{t('intro')}</p>
                {view.materials.map((m) => (
                    <MaterialCard
                        key={`${m.kind}:${m.versionCount}`}
                        kind={m.kind}
                        questions={m.questions}
                        ready={m.ready}
                        latest={m.latest}
                        versionCount={m.versionCount}
                        draft={m.draft}
                        canEdit={view.canEdit}
                        actions={bookActions(workspaceSlug, book.id, m.kind)}
                        planGate={
                            planAccess && MATERIAL_TIERS[m.kind] === 'deep' && !planAllows(planAccess.plan, 'DEEP_TIER') ? (
                                <PlanGate plan={planUnlocking('DEEP_TIER')} workspaceSlug={workspaceSlug} canManageBilling={planAccess.canManageBilling} id={`material-${materialSlug(m.kind)}-plan`} />
                            ) : null
                        }
                        onChanged={reload}
                    >
                        {m.kind === 'QUERY_LETTER' ? <Variants workspaceSlug={workspaceSlug} bookId={book.id} variants={view.queryVariants} hasLetter={hasLetter} canEdit={view.canEdit} onChanged={reload} /> : null}
                    </MaterialCard>
                ))}
                <Stores stores={view.stores} />
                <Card className="space-y-default p-default" aria-labelledby="material-bio-title" id="material-bio" data-testid="material-bio">
                    <h2 id="material-bio-title" className="text-base font-semibold text-content-emphasis">
                        {t('kinds.AUTHOR_BIO.title')}
                    </h2>
                    {view.bio.shared ? (
                        <>
                            <p className="text-sm text-content-muted">{t('bio.reused')}</p>
                            {view.bio.latest ? <DraftView version={view.bio.latest} kind="AUTHOR_BIO" /> : <p className="text-sm text-content-muted">{t('bio.none')}</p>}
                            <Link href={APP_ROUTES.authorBio(workspaceSlug)} className={buttonVariants({ variant: 'secondary' })} id="material-bio-open">
                                {view.bio.canEdit ? t('bio.edit') : t('bio.open')}
                            </Link>
                        </>
                    ) : (
                        // A-76: a collaborator may not read the bio; the card says whose it is, never whether there is one.
                        <p className="text-sm text-content-muted" id="material-bio-not-shared">
                            {t('bio.notShared')}
                        </p>
                    )}
                </Card>
            </div>
        </EntityDetailLayout>
    );
}
