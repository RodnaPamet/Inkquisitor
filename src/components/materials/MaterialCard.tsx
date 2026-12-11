'use client';

/**
 * One material (Phase 6.3, D40), on the Materials page and the author bio page alike: its short interview, its newest
 * draft LABELLED "a draft from your answers" with what each sentence came from (rendered as React text, never as
 * markup), the author's edit by sentence, its versions, and the draft button with its "at most" (4.3's confirmation).
 * What a viewer may do is `canEdit`, passed down; the server decides everything and the card reads it again after
 * every change (`onChanged`). Refusals are worded from their `details.reason`.
 */
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { isModelRefusal } from '@/lib/ai/model-refusal';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { MaterialVersionsDiff } from './MaterialVersionsDiff';
import { toast } from 'sonner';
import { History, PenLine, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Modal } from '@/components/ui/modal';
import { StatusBadge } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';
import { BibleApiError } from '@/lib/bible/api-client';
import { formatCost, type CitationView, type DraftAvailability, type EditItem, type MaterialActions, type QuestionView, type VersionsPage, type VersionView } from '@/lib/materials/api-client';
import { materialSlug, MATERIAL_REFUSALS, type MaterialItem, type MaterialKind } from '@/lib/materials/vocabulary';
import { usePlanRefusalText } from '@/components/billing/plan-refusal-message';

export interface MaterialCardProps {
    kind: MaterialKind;
    questions: QuestionView[];
    ready: boolean;
    latest: VersionView | null;
    versionCount: number;
    draft: DraftAvailability;
    canEdit: boolean;
    actions: MaterialActions;
    /** Phase 7.1 (D43): the plan that unlocks this material's draft, when the workspace's plan does not include it. */
    planGate?: React.ReactNode;
    /** Read the page again (after a change, or a refusal that moved a figure). */
    onChanged: () => Promise<void>;
    children?: React.ReactNode;
}

export function useMaterialReasonText() {
    const t = useTranslations('materials.reasons');
    const tAi = useTranslations('ai');
    const plan = usePlanRefusalText();
    return (err: unknown) => {
        // Phase 7.1 (D43): a deep-tier draft (the synopsis) needs a plan with the deep tier.
        const planned = plan(err);
        if (planned) return planned;
        const reason = err instanceof BibleApiError ? err.reason : null;
        // Phase 7.H-a: the model declined to draft from this content.
        if (isModelRefusal(reason)) return tAi('modelRefused');
        return reason && t.has(reason) ? t(reason) : t('generic');
    };
}

function CitationLine({ citation }: { citation: CitationView }) {
    const t = useTranslations('materials.citation');
    switch (citation.type) {
        case 'ANSWER':
            return (
                <li>
                    {t('answer', { question: citation.question })} <span className="text-content-default">“{citation.text}”</span>
                    {citation.current ? null : <span> · {t('answerChanged')}</span>}
                </li>
            );
        case 'FACT':
            return (
                <li>
                    {t('fact')} <span className="text-content-default">{citation.text}</span>
                    {citation.live ? null : <span> · {t('factGone')}</span>}
                </li>
            );
        case 'BOOK':
            return <li>{t(`book.${citation.id}`)}</li>;
        default:
            return <li>{t('missing')}</li>;
    }
}

/** A version's sentences, each with what it came from. */
export function DraftView({ version, kind }: { version: VersionView; kind: MaterialKind }) {
    const t = useTranslations('materials');
    const refused = MATERIAL_REFUSALS.reduce((n, code) => n + (version.refusals[code] ?? 0), 0);
    return (
        <div className="space-y-default" data-testid="material-draft" data-version={version.versionNumber}>
            <div className="flex flex-wrap items-center gap-tight">
                <StatusBadge variant="info" data-testid="material-draft-label">
                    {t('draftLabel')}
                </StatusBadge>
                <span className="text-xs text-content-muted">{t(version.origin === 'EDIT' ? 'versionEdited' : 'versionDrafted', { n: version.versionNumber })}</span>
            </div>
            <ol className="space-y-tight" aria-label={t('sentences')}>
                {version.items.map((item) => (
                    <li key={item.id} className={item.para ? 'pt-default' : undefined} data-testid="material-item" data-item={item.id} data-author={item.author ? 'true' : 'false'}>
                        <p className={kind === 'KEYWORDS' ? 'text-sm font-medium text-content-default' : 'text-sm text-content-default'}>{item.text}</p>
                        {item.flagged ? <p className="text-xs text-content-muted">{t('flagged')}</p> : null}
                        {item.author ? (
                            <p className="text-xs text-content-muted" data-testid="material-item-own">
                                {t('citation.own')}
                            </p>
                        ) : (
                            <ul className="list-disc pl-default text-xs text-content-muted" aria-label={t('citation.title')} data-testid="material-item-sources">
                                {item.sources.map((s) => {
                                    const c = version.citations[`${s.type}:${s.id}`];
                                    return c ? <CitationLine key={`${s.type}:${s.id}`} citation={c} /> : null;
                                })}
                            </ul>
                        )}
                    </li>
                ))}
            </ol>
            {refused > 0 ? <p className="text-xs text-content-muted">{t('refusedCount', { count: refused })}</p> : null}
        </div>
    );
}

function Interview({ kind, questions, canEdit, actions, onChanged }: { kind: MaterialKind; questions: QuestionView[]; canEdit: boolean; actions: MaterialActions; onChanged: () => Promise<void> }) {
    const t = useTranslations('materials');
    const reasonText = useMaterialReasonText();
    const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(questions.map((q) => [q.key, q.answer?.text ?? ''])));
    const [saving, setSaving] = useState(false);
    const asked = questions.filter((q) => q.answeredByBook === null);
    const changed = asked.filter((q) => (values[q.key] ?? '') !== (q.answer?.text ?? ''));
    const slug = materialSlug(kind);
    return (
        <form
            className="space-y-default"
            aria-label={t('interview', { material: t(`kinds.${kind}.title`) })}
            onSubmit={async (e) => {
                e.preventDefault();
                if (changed.length === 0) return;
                setSaving(true);
                try {
                    await actions.saveAnswers(changed.map((q) => ({ key: q.key, text: values[q.key] ?? '' })));
                    toast.success(t('answersSaved'));
                    await onChanged();
                } catch (err) {
                    toast.error(reasonText(err));
                } finally {
                    setSaving(false);
                }
            }}
        >
            {questions.map((q) =>
                q.answeredByBook !== null ? (
                    <p key={q.key} className="text-sm text-content-muted" data-testid="material-answered-by-book">
                        {q.text} {t(`answeredByBook.${q.answeredByBook}`)}
                    </p>
                ) : canEdit ? (
                    <FormField key={q.key} label={q.text} required={q.required} description={q.lines ? t('oneALine') : undefined}>
                        <Textarea id={`material-${slug}-${q.key}`} value={values[q.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [q.key]: e.target.value }))} rows={q.lines ? 4 : 3} />
                    </FormField>
                ) : (
                    <div key={q.key} className="space-y-tight">
                        <p className="text-sm font-medium text-content-emphasis">{q.text}</p>
                        <p className="whitespace-pre-line text-sm text-content-default">{q.answer?.text ?? t('unanswered')}</p>
                    </div>
                ),
            )}
            {canEdit && asked.length > 0 ? (
                <Button type="submit" variant="secondary" loading={saving} disabled={changed.length === 0} id={`material-${slug}-save-answers`}>
                    {t('saveAnswers')}
                </Button>
            ) : null}
        </form>
    );
}

function Editor({ kind, version, actions, onDone }: { kind: MaterialKind; version: VersionView; actions: MaterialActions; onDone: (saved: boolean) => Promise<void> }) {
    const t = useTranslations('materials.edit');
    const tm = useTranslations('materials');
    const reasonText = useMaterialReasonText();
    const [items, setItems] = useState<Array<EditItem & { key: string }>>(() => version.items.map((i: MaterialItem) => ({ key: i.id, id: i.id, text: i.text, para: i.para })));
    const [saving, setSaving] = useState(false);
    const [added, setAdded] = useState(0);
    const slug = materialSlug(kind);
    return (
        <form
            className="space-y-default"
            aria-label={t('titleOf', { material: tm(`kinds.${kind}.title`) })}
            onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                try {
                    await actions.edit(
                        version.versionNumber,
                        items.map(({ id, text, para }) => (id ? { id, text, para } : { text, para })),
                    );
                    toast.success(t('saved'));
                    await onDone(true);
                } catch (err) {
                    toast.error(reasonText(err));
                } finally {
                    setSaving(false);
                }
            }}
        >
            <p className="text-sm text-content-muted">{t('help')}</p>
            <ol className="space-y-default">
                {items.map((item, index) => (
                    <li key={item.key} className="space-y-tight" data-testid="material-edit-item">
                        <FormField label={t('sentence', { n: index + 1 })}>
                            <Textarea id={`material-${slug}-edit-${item.key}`} value={item.text} rows={2} onChange={(e) => setItems((list) => list.map((x) => (x.key === item.key ? { ...x, text: e.target.value } : x)))} />
                        </FormField>
                        <div className="flex flex-wrap items-center gap-tight">
                            {index > 0 ? (
                                <Button type="button" variant="ghost" size="sm" aria-pressed={item.para === true} onClick={() => setItems((list) => list.map((x) => (x.key === item.key ? { ...x, para: !x.para } : x)))}>
                                    {item.para ? t('paragraphStarts') : t('paragraphSame')}
                                </Button>
                            ) : null}
                            <Button type="button" variant="ghost" size="sm" icon={<Trash2 className="size-4" />} onClick={() => setItems((list) => list.filter((x) => x.key !== item.key))}>
                                {t('remove')}
                            </Button>
                        </div>
                    </li>
                ))}
            </ol>
            <div className="flex flex-wrap items-center gap-tight">
                <Button
                    type="button"
                    variant="secondary"
                    icon={<Plus className="size-4" />}
                    onClick={() => {
                        setItems((list) => [...list, { key: `new-${added + 1}`, text: '', para: false }]);
                        setAdded((n) => n + 1);
                    }}
                    id={`material-${slug}-add-sentence`}
                >
                    {t('add')}
                </Button>
                <Button type="submit" variant="primary" loading={saving} disabled={items.length === 0} id={`material-${slug}-save-edit`}>
                    {t('save')}
                </Button>
                <Button type="button" variant="ghost" onClick={() => void onDone(false)}>
                    {t('cancel')}
                </Button>
            </div>
        </form>
    );
}

function Versions({ kind, actions, open, setOpen }: { kind: MaterialKind; actions: MaterialActions; open: boolean; setOpen: (v: boolean) => void }) {
    const t = useTranslations('materials.versions');
    const reasonText = useMaterialReasonText();
    const [page, setPage] = useState<VersionsPage | null>(null);
    const [viewing, setViewing] = useState<VersionView | null>(null);
    const [loading, setLoading] = useState(false);
    const loadMore = async (before: number) => {
        setLoading(true);
        try {
            const next = await actions.versions(before);
            setPage((p) => (p ? { versions: [...p.versions, ...next.versions], nextBefore: next.nextBefore } : next));
        } catch (err) {
            toast.error(reasonText(err));
        } finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        if (!open) return;
        let live = true;
        actions.versions(null).then(
            (first) => live && setPage(first),
            (err: unknown) => live && toast.error(reasonText(err)),
        );
        return () => {
            live = false;
        };
        // The first page is read each time the list opens; `actions` and the wording are stable for the card's life.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);
    return (
        <Modal
            showModal={open}
            setShowModal={(v) => {
                const next = typeof v === 'function' ? v(open) : v;
                setOpen(next);
                if (!next) {
                    setViewing(null);
                    setPage(null);
                }
            }}
            title={t('title')}
        >
            <Modal.Header title={t('title')} description={t('help')} />
            <Modal.Body className="space-y-default">
                {viewing ? (
                    <div className="space-y-default">
                        <Button type="button" variant="ghost" onClick={() => setViewing(null)}>
                            {t('back')}
                        </Button>
                        <DraftView version={viewing} kind={kind} />
                    </div>
                ) : (
                    <>
                        {page && page.versions.length > 1 ? <MaterialVersionsDiff versions={page.versions} actions={actions} /> : null}
                        <ul className="space-y-tight" data-testid="material-versions">
                            {(page?.versions ?? []).map((v) => (
                                <li key={v.versionNumber} className="flex flex-wrap items-center justify-between gap-tight">
                                    <span className="text-sm text-content-default">{t(v.origin === 'EDIT' ? 'edited' : 'drafted', { n: v.versionNumber, at: formatDateTime(v.createdAt) })}</span>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={async () => {
                                            try {
                                                setViewing(await actions.version(v.versionNumber));
                                            } catch (err) {
                                                toast.error(reasonText(err));
                                            }
                                        }}
                                    >
                                        {t('open', { n: v.versionNumber })}
                                    </Button>
                                </li>
                            ))}
                            {page?.nextBefore ? (
                                <li>
                                    <Button type="button" variant="ghost" loading={loading} onClick={() => void loadMore(page.nextBefore!)}>
                                        {t('more')}
                                    </Button>
                                </li>
                            ) : null}
                        </ul>
                    </>
                )}
            </Modal.Body>
        </Modal>
    );
}

export function MaterialCard({ kind, questions, ready, latest, versionCount, draft, canEdit, actions, planGate = null, onChanged, children }: MaterialCardProps) {
    const t = useTranslations('materials');
    const reasonText = useMaterialReasonText();
    const [confirming, setConfirming] = useState(false);
    const [editing, setEditing] = useState(false);
    const [versionsOpen, setVersionsOpen] = useState(false);
    const slug = materialSlug(kind);
    const status = latest ? 'DRAFTED' : ready ? 'READY' : 'INTERVIEW';

    const runDraft = async () => {
        if (!draft.available) return;
        try {
            await actions.draft(draft.worstMicroUsd);
            toast.success(t('drafted'));
            await onChanged();
        } catch (err) {
            if (err instanceof BibleApiError && err.reason === 'ESTIMATE_CHANGED') await onChanged();
            toast.error(reasonText(err));
            throw err;
        }
    };

    return (
        <Card className="space-y-default p-default" aria-labelledby={`material-${slug}-title`} id={`material-${slug}`} data-testid="material-card" data-kind={kind} data-status={status}>
            <div className="flex flex-wrap items-baseline justify-between gap-tight">
                <h2 id={`material-${slug}-title`} className="text-base font-semibold text-content-emphasis">
                    {t(`kinds.${kind}.title`)}
                </h2>
                <StatusBadge variant={status === 'DRAFTED' ? 'success' : status === 'READY' ? 'info' : 'neutral'} data-testid="material-status">
                    {t(`status.${status}`)}
                </StatusBadge>
            </div>
            <p className="text-sm text-content-muted">{t(`kinds.${kind}.help`)}</p>
            <Interview key={questions.map((q) => `${q.key}:${q.answer?.revision ?? 0}`).join(',')} kind={kind} questions={questions} canEdit={canEdit} actions={actions} onChanged={onChanged} />
            {latest ? (
                editing ? (
                    <Editor
                        kind={kind}
                        version={latest}
                        actions={actions}
                        onDone={async (saved) => {
                            setEditing(false);
                            if (saved) await onChanged();
                        }}
                    />
                ) : (
                    <DraftView version={latest} kind={kind} />
                )
            ) : null}
            <div className="flex flex-wrap items-center gap-tight">
                {canEdit ? (
                    draft.available ? (
                        <Button type="button" variant="primary" icon={<Sparkles className="size-4" />} onClick={() => setConfirming(true)} id={`material-${slug}-draft`}>
                            {t('draft', { worst: formatCost(draft.worstMicroUsd) })}
                        </Button>
                    ) : (
                        <span className="text-sm text-content-muted" data-testid="material-blocked">
                            {draft.reason === 'NOT_READY' ? t('blocked.NOT_READY', { count: draft.missing?.length ?? 0 }) : t(`blocked.${draft.reason}`)}
                        </span>
                    )
                ) : null}
                {canEdit ? planGate : null}
                {canEdit && latest && !editing ? (
                    <Button type="button" variant="secondary" icon={<PenLine className="size-4" />} onClick={() => setEditing(true)} id={`material-${slug}-edit`}>
                        {t('editDraft')}
                    </Button>
                ) : null}
                {versionCount > 0 ? (
                    <Button type="button" variant="ghost" icon={<History className="size-4" />} onClick={() => setVersionsOpen(true)} id={`material-${slug}-versions`}>
                        {t('versionsButton', { count: versionCount })}
                    </Button>
                ) : null}
            </div>
            {children}
            {draft.available ? (
                <Modal.Confirm
                    showModal={confirming}
                    setShowModal={setConfirming}
                    title={t('confirm.title', { material: t(`kinds.${kind}.title`) })}
                    description={t('confirm.body', { worst: formatCost(draft.worstMicroUsd) })}
                    tone="info"
                    confirmLabel={t('confirm.label', { worst: formatCost(draft.worstMicroUsd) })}
                    onConfirm={runDraft}
                />
            ) : null}
            <Versions kind={kind} actions={actions} open={versionsOpen} setOpen={setVersionsOpen} />
        </Card>
    );
}
