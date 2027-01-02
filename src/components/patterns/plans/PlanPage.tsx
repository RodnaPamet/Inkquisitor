'use client';

/**
 * One story plan (Phase 8.3c; D55, D58, D63, D64): its patterns and their pins, its roles bound to the book's entries
 * through a picker of the kinds each takes, its steps linked to beats or skipped, and the check worked out on this read:
 * what is missing, what conflicts and how each constraint stands, every finding linking to the row it names. Each part
 * is a list a screen reader reads in order.
 *
 * EVERY CHANGE NAMES THE VERSION ON SCREEN. A refusal of the version lock (409 VERSION_CONFLICT) is said, with Reload;
 * nothing is sent again by itself. Any other refusal is worded from its code. A change offered is one the server takes
 * (`access.canChange`, computed as the server decides); a reader sees the plan and no control.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/layout/PageHeader';
import { PlanGate } from '@/components/billing/PlanGate';
import { ElementPicker } from '@/components/manuscript/ElementPicker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { StatusBadge } from '@/components/ui/status-badge';
import type { PlanConstraintRow, PlanFinding, PlanLink, PlanPageView, PlanPatternRow } from '@/app-layer/usecases/recombination-plan-page';
import { APP_ROUTES } from '@/lib/app-routes';
import { planUnlocking } from '@/lib/billing/plans';
import { planApi, type PlanIds } from '@/lib/patterns/plans/api-client';
import { AddPatternModal } from './AddPatternModal';
import { isVersionConflict, usePlanErrorText } from './plan-messages';

export interface PlanPageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    view: PlanPageView;
    canManageBilling: boolean;
}

const VERDICT_TONE = { NOT_ASSESSED: 'neutral', NO_VERDICT: 'neutral', CONFLICTS: 'error', INCOMPLETE: 'warning', SATISFIED: 'success' } as const;

export function PlanPage({ workspaceSlug, book, view, canManageBilling }: PlanPageProps) {
    const t = useTranslations('patterns.plans');
    const errorText = usePlanErrorText();
    const router = useRouter();
    const [pending, setPending] = useState(false);
    const [conflict, setConflict] = useState(false);
    const [adding, setAdding] = useState(false);
    const [renaming, setRenaming] = useState(false);
    const ids: PlanIds = { workspaceSlug, bookId: book.id, planId: view.id };
    const canChange = view.access.canChange && !conflict;

    /** One change against the version on screen; the page is read again after it, never sent twice. */
    async function act(change: (version: number) => Promise<unknown>): Promise<boolean> {
        if (pending || conflict) return false;
        setPending(true);
        try {
            await change(view.version);
            router.refresh();
            return true;
        } catch (err) {
            if (isVersionConflict(err)) setConflict(true);
            else toast.error(errorText(err));
            return false;
        } finally {
            setPending(false);
        }
    }

    const last = view.patterns.length > 0 ? view.patterns[view.patterns.length - 1].position : null;

    return (
        <div className="space-y-section" data-testid="plan-page">
            <PageHeader
                breadcrumbs={[
                    { label: t('breadcrumbBooks'), href: APP_ROUTES.books(workspaceSlug) },
                    { label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) },
                    { label: t('title'), href: APP_ROUTES.bookPatterns(workspaceSlug, book.id) },
                    { label: view.title },
                ]}
                title={view.title}
                description={view.notes ?? undefined}
                actions={
                    canChange ? (
                        <Button variant="secondary" icon={<Pencil />} onClick={() => setRenaming(true)} id="plan-rename">
                            {t('rename.action')}
                        </Button>
                    ) : undefined
                }
            />
            {conflict ? (
                <Card className="flex flex-wrap items-center justify-between gap-default p-4" role="alert" data-testid="plan-conflict">
                    <p className="text-sm text-content-default">{t('versionConflict')}</p>
                    <Button
                        variant="primary"
                        onClick={() => {
                            setConflict(false);
                            router.refresh();
                        }}
                        id="plan-reload"
                    >
                        {t('reload')}
                    </Button>
                </Card>
            ) : null}
            {view.access.featureMissing ? <PlanGate plan={planUnlocking('PATTERN_PLANS')} workspaceSlug={workspaceSlug} canManageBilling={canManageBilling} id="plan-plan-gate" /> : null}

            <Card className="space-y-tight p-4" data-testid="plan-verdict" data-verdict={view.verdict}>
                <h2 className="text-sm font-semibold text-content-emphasis">{t('verdictTitle')}</h2>
                <StatusBadge variant={VERDICT_TONE[view.verdict]}>{t(`verdict.${view.verdict}`)}</StatusBadge>
                {view.truncated ? (
                    <p className="text-sm text-content-muted" data-testid="plan-truncated">
                        {t('truncated')}
                    </p>
                ) : null}
                {view.unreviewed.length > 0 ? (
                    <p className="text-sm text-content-muted" data-testid="plan-unreviewed">
                        {t('unreviewed', { tables: view.unreviewed.map((x) => (t.has(`tables.${x}`) ? t(`tables.${x}`) : x)).join('; ') })}
                    </p>
                ) : null}
            </Card>

            <section className="space-y-default" aria-labelledby="plan-patterns-title">
                <div className="flex flex-wrap items-center justify-between gap-tight">
                    <h2 id="plan-patterns-title" className="text-base font-semibold text-content-emphasis">
                        {t('patternsTitle')}
                    </h2>
                    {canChange && view.catalogue !== null && view.patterns.length < 6 ? (
                        <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)} id="plan-add-pattern" disabled={pending}>
                            {t('addPattern')}
                        </Button>
                    ) : null}
                </div>
                {canChange && view.catalogue === null ? <p className="text-sm text-content-muted">{t('add.catalogueMissing')}</p> : null}
                {view.patterns.length === 0 ? (
                    <p className="text-sm text-content-muted" data-testid="plan-no-patterns">
                        {t('noPatterns')}
                    </p>
                ) : (
                    <ol className="space-y-tight" data-testid="plan-patterns">
                        {view.patterns.map((p) => (
                            <PatternRow
                                key={p.position}
                                p={p}
                                canChange={canChange}
                                pending={pending}
                                isLast={p.position === last}
                                onRepin={() => void act((v) => planApi.repin(ids, v, p.position))}
                                onRemove={() => void act((v) => planApi.removeLastPattern(ids, v))}
                            />
                        ))}
                    </ol>
                )}
            </section>

            <section className="space-y-default" aria-labelledby="plan-roles-title">
                <h2 id="plan-roles-title" className="text-base font-semibold text-content-emphasis">
                    {t('rolesTitle')}
                </h2>
                {view.roles.length === 0 ? (
                    <p className="text-sm text-content-muted">{t('noRoles')}</p>
                ) : (
                    <ul className="space-y-tight" data-testid="plan-roles">
                        {view.roles.map((r) => (
                            <li key={r.key} id={r.anchor} className="space-y-tight rounded-md border border-border-subtle p-3" data-testid="plan-role" data-role={r.key}>
                                <div className="flex flex-wrap items-baseline justify-between gap-tight">
                                    <span className="text-sm font-medium text-content-emphasis">{r.label}</span>
                                    <span className="text-xs text-content-muted">{t('takes', { kinds: r.kindLabels.join(', ') })}</span>
                                </div>
                                {r.element ? (
                                    <Link href={APP_ROUTES.bibleElement(workspaceSlug, book.id, r.element.id)} className="text-sm text-content-brand hover:underline">
                                        {r.element.name}
                                    </Link>
                                ) : (
                                    <p className="text-sm text-content-muted">{r.elementLost ? t('elementLost') : t('notBound')}</p>
                                )}
                                {canChange ? (
                                    <div className="flex flex-wrap items-center gap-tight">
                                        <div className="min-w-0 flex-1">
                                            <ElementPicker
                                                id={`${r.anchor}-picker`}
                                                workspaceSlug={workspaceSlug}
                                                bookId={book.id}
                                                kinds={r.kinds}
                                                selected={r.element}
                                                onSelect={(e) => void act((v) => planApi.bindRole(ids, v, r.key, e?.id ?? null))}
                                                placeholder={t('bind', { role: r.label })}
                                                disabled={pending}
                                            />
                                        </div>
                                        {r.element ? (
                                            <Button variant="secondary" size="sm" disabled={pending} onClick={() => void act((v) => planApi.bindRole(ids, v, r.key, null))}>
                                                {t('unbind')}
                                            </Button>
                                        ) : null}
                                    </div>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <section className="space-y-default" aria-labelledby="plan-steps-title">
                <h2 id="plan-steps-title" className="text-base font-semibold text-content-emphasis">
                    {t('stepsTitle')}
                </h2>
                {view.steps.length === 0 ? (
                    <p className="text-sm text-content-muted">{t('noSteps')}</p>
                ) : (
                    <ol className="space-y-tight" data-testid="plan-steps">
                        {view.steps.map((s) => (
                            <li key={s.key} id={s.anchor} className="space-y-tight rounded-md border border-border-subtle p-3" data-testid="plan-step" data-step={s.key}>
                                <div className="flex flex-wrap items-baseline justify-between gap-tight">
                                    <span className="text-sm font-medium text-content-emphasis">{s.label}</span>
                                    {s.skipped ? <StatusBadge variant="neutral">{t('skipped')}</StatusBadge> : null}
                                </div>
                                {s.beat ? (
                                    <Link href={APP_ROUTES.bibleElement(workspaceSlug, book.id, s.beat.id)} className="text-sm text-content-brand hover:underline">
                                        {s.beat.name}
                                    </Link>
                                ) : s.skipped ? null : (
                                    <p className="text-sm text-content-muted">{s.beatLost ? t('beatLost') : t('noBeat')}</p>
                                )}
                                {canChange ? (
                                    <div className="flex flex-wrap items-center gap-tight">
                                        {s.skipped ? null : (
                                            <div className="min-w-0 flex-1">
                                                <ElementPicker
                                                    id={`${s.anchor}-picker`}
                                                    workspaceSlug={workspaceSlug}
                                                    bookId={book.id}
                                                    kinds={['PLOT_BEAT']}
                                                    selected={s.beat}
                                                    onSelect={(e) => void act((v) => planApi.setStep(ids, v, s.key, e?.id ?? null, false))}
                                                    placeholder={t('beatFor', { step: s.label })}
                                                    disabled={pending}
                                                />
                                            </div>
                                        )}
                                        <Button variant="secondary" size="sm" disabled={pending} onClick={() => void act((v) => planApi.setStep(ids, v, s.key, null, !s.skipped))}>
                                            {s.skipped ? t('unskip') : t('skip')}
                                        </Button>
                                    </div>
                                ) : null}
                            </li>
                        ))}
                    </ol>
                )}
            </section>

            <Findings title={t('gapsTitle')} none={t('noGaps')} id="plan-gaps" findings={view.gaps} kind="gap" workspaceSlug={workspaceSlug} bookId={book.id} assessed={view.verdict !== 'NOT_ASSESSED'} />
            <Findings title={t('conflictsTitle')} none={t('noConflicts')} id="plan-conflicts" findings={view.conflicts} kind="conflict" workspaceSlug={workspaceSlug} bookId={book.id} assessed={view.verdict !== 'NOT_ASSESSED'} />

            <section className="space-y-default" aria-labelledby="plan-constraints-title">
                <h2 id="plan-constraints-title" className="text-base font-semibold text-content-emphasis">
                    {t('constraintsTitle')}
                </h2>
                {view.constraints.length === 0 ? (
                    <p className="text-sm text-content-muted">{t('noConstraints')}</p>
                ) : (
                    <ul className="space-y-tight" data-testid="plan-constraints">
                        {view.constraints.map((c) => (
                            <ConstraintLine key={c.key} c={c} />
                        ))}
                    </ul>
                )}
            </section>

            {canChange && view.catalogue !== null ? <AddPatternModal open={adding} setOpen={setAdding} catalogue={view.catalogue} plan={view} onAdd={(body) => act((v) => planApi.addPattern(ids, v, body))} /> : null}
            {canChange ? <RenameModal open={renaming} setOpen={setRenaming} title={view.title} onSave={(title) => act((v) => planApi.rename(ids, v, { title }))} /> : null}
        </div>
    );
}

function PatternRow({ p, canChange, pending, isLast, onRepin, onRemove }: { p: PlanPatternRow; canChange: boolean; pending: boolean; isLast: boolean; onRepin: () => void; onRemove: () => void }) {
    const t = useTranslations('patterns.plans');
    const pinText = p.pin.state === 'NOT_ASSESSED' ? t(`pin.NOT_ASSESSED_${p.pin.reason}`) : t(`pin.${p.pin.state}`);
    const tone = p.pin.state === 'CURRENT' ? 'success' : p.pin.state === 'NOT_ASSESSED' ? 'neutral' : 'warning';
    return (
        <li className="flex flex-wrap items-center justify-between gap-tight rounded-md border border-border-subtle p-3" data-testid="plan-pattern" data-pin={p.pin.state}>
            <div className="min-w-0 space-y-tight">
                <p className="text-xs text-content-muted">
                    {t('patternPosition', { position: p.position })}
                    {p.operator ? ` · ${t(`operator.${p.operator}`)}` : null}
                </p>
                <p className="break-words text-sm font-medium text-content-emphasis">{p.label ?? p.key}</p>
                <StatusBadge variant={tone}>{pinText}</StatusBadge>
            </div>
            {canChange ? (
                <div className="flex flex-wrap items-center gap-tight">
                    {p.pin.state === 'CHANGED' ? (
                        <Button variant="secondary" size="sm" disabled={pending} onClick={onRepin} data-testid="plan-repin">
                            {t('repin')}
                        </Button>
                    ) : null}
                    {isLast ? (
                        <Button variant="secondary" size="sm" disabled={pending} onClick={onRemove} data-testid="plan-remove-pattern">
                            {t('removeLast')}
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </li>
    );
}

function FindingLink({ link, workspaceSlug, bookId }: { link: PlanLink; workspaceSlug: string; bookId: string }) {
    const href = link.to === 'ELEMENT' ? APP_ROUTES.bibleElement(workspaceSlug, bookId, link.id) : `#${link.anchor}`;
    return (
        <Link href={href} className="text-xs text-content-brand hover:underline">
            {link.label}
        </Link>
    );
}

function Findings({ title, none, id, findings, kind, workspaceSlug, bookId, assessed }: { title: string; none: string; id: string; findings: readonly PlanFinding[]; kind: 'gap' | 'conflict'; workspaceSlug: string; bookId: string; assessed: boolean }) {
    const t = useTranslations('patterns.plans');
    const text = (f: PlanFinding): string => {
        if (f.code === 'OUT_OF_ORDER') return t(`conflict.OUT_OF_ORDER_${f.words.order === 'TELLING' ? 'TELLING' : 'STORY'}`, f.words);
        return kind === 'gap' ? t(`gap.${f.code}`, f.words) : t(`conflict.${f.code}`, f.words);
    };
    return (
        <section className="space-y-default" aria-labelledby={`${id}-title`}>
            <h2 id={`${id}-title`} className="text-base font-semibold text-content-emphasis">
                {title}
            </h2>
            {findings.length === 0 ? (
                assessed ? <p className="text-sm text-content-muted">{none}</p> : null
            ) : (
                <ul className="space-y-tight" data-testid={id}>
                    {findings.map((f, i) => (
                        <li key={i} className="space-y-tight rounded-md border border-border-subtle p-3" data-testid={`${id}-item`} data-code={f.code}>
                            <p className="text-sm text-content-default">{text(f)}</p>
                            {f.lost && (f.code === 'ROLE_UNBOUND' || f.code === 'STEP_UNREALIZED') ? <p className="text-xs text-content-muted">{t(`lost.${f.code}`)}</p> : null}
                            {f.links.length > 0 ? (
                                <p className="flex flex-wrap gap-tight" aria-label={t('linksLabel')}>
                                    {f.links.map((l, j) => (
                                        <FindingLink key={j} link={l} workspaceSlug={workspaceSlug} bookId={bookId} />
                                    ))}
                                </p>
                            ) : null}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function ConstraintLine({ c }: { c: PlanConstraintRow }) {
    const t = useTranslations('patterns.plans');
    const text = c.kind === 'BEFORE' ? t(`constraint.BEFORE_${c.order === 'TELLING' ? 'TELLING' : 'STORY'}`, c.words) : t(`constraint.${c.kind}`, c.words);
    const r = c.result;
    const state = r === null ? t('state.UNSET') : r.state === 'UNKNOWN' || r.state === 'NOT_ASSESSED' ? t(`state.${r.state}_${r.reason}`) : t(`state.${r.state}`);
    const tone = r === null ? 'neutral' : r.state === 'HOLDS' ? 'success' : r.state === 'BROKEN' ? 'error' : r.state === 'OPEN' ? 'warning' : 'neutral';
    return (
        <li className="flex flex-wrap items-center justify-between gap-tight" data-testid="plan-constraint" data-state={r?.state ?? 'UNSET'}>
            <span className="text-sm text-content-default">{text}</span>
            <StatusBadge variant={tone}>{state}</StatusBadge>
        </li>
    );
}

function RenameModal({ open, setOpen, title, onSave }: { open: boolean; setOpen: Dispatch<SetStateAction<boolean>>; title: string; onSave: (title: string) => Promise<boolean> }) {
    const t = useTranslations('patterns.plans');
    const [value, setValue] = useState(title);
    const [saving, setSaving] = useState(false);
    async function submit(e: FormEvent) {
        e.preventDefault();
        if (value.trim() === '') return;
        setSaving(true);
        const ok = await onSave(value);
        setSaving(false);
        if (ok) setOpen(false);
    }
    return (
        <Modal showModal={open} setShowModal={setOpen} title={t('rename.title')}>
            <Modal.Form onSubmit={submit}>
                <Modal.Header title={t('rename.title')} />
                <Modal.Body className="space-y-default">
                    <FormField label={t('create.planTitle')} required error={value.trim() === '' ? t('create.titleRequired') : undefined}>
                        <Input id="plan-rename-title" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" />
                    </FormField>
                </Modal.Body>
                <Modal.Actions>
                    <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                        {t('rename.cancel')}
                    </Button>
                    <Button type="submit" variant="primary" loading={saving} id="plan-rename-submit">
                        {t('rename.save')}
                    </Button>
                </Modal.Actions>
            </Modal.Form>
        </Modal>
    );
}
