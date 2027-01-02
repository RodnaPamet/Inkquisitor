'use client';

/**
 * A book's story plans (Phase 8.3c; D55, D58): the plans as a list, each opening its page; a new plan through a modal;
 * a plan deleted through the undo toast (Epic 67), hidden at once and deleted only when the toast runs out. What the
 * viewer may do is the server's (`access`): a reader, a collaborator without `patterns.plan` or a read-only book sees the
 * list and no control; a plan without the feature is named by the plan that unlocks it (`PlanGate`).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/layout/PageHeader';
import { PlanGate } from '@/components/billing/PlanGate';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { useToastWithUndo } from '@/components/ui/hooks';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Textarea } from '@/components/ui/textarea';
import type { BookPatternsView } from '@/app-layer/usecases/recombination-plan-page';
import { APP_ROUTES } from '@/lib/app-routes';
import { planUnlocking } from '@/lib/billing/plans';
import { planApi } from '@/lib/patterns/plans/api-client';
import { usePlanErrorText } from './plan-messages';

export interface BookPatternsPageProps {
    workspaceSlug: string;
    book: { id: string; title: string };
    view: BookPatternsView;
    canManageBilling: boolean;
}

export function BookPatternsPage({ workspaceSlug, book, view, canManageBilling }: BookPatternsPageProps) {
    const t = useTranslations('patterns.plans');
    const errorText = usePlanErrorText();
    const router = useRouter();
    const triggerUndo = useToastWithUndo();
    const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
    const [creating, setCreating] = useState(false);
    const shown = view.plans.filter((p) => !hidden.has(p.id));
    const { canChange, canDelete, featureMissing } = view.access;

    const remove = (plan: BookPatternsView['plans'][number]) => {
        const unhide = () => setHidden((h) => new Set([...h].filter((id) => id !== plan.id)));
        setHidden((h) => new Set([...h, plan.id]));
        triggerUndo({
            message: t('list.deleted', { title: plan.title }),
            undoMessage: t('list.undo'),
            action: () => planApi.remove({ workspaceSlug, bookId: book.id, planId: plan.id }, plan.version),
            undoAction: unhide,
            onCommit: () => router.refresh(),
            onError: (err: unknown) => {
                unhide();
                toast.error(errorText(err));
            },
        });
    };

    return (
        <div className="space-y-section" data-testid="book-patterns-page">
            <PageHeader
                breadcrumbs={[
                    { label: t('breadcrumbBooks'), href: APP_ROUTES.books(workspaceSlug) },
                    { label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) },
                    { label: t('title') },
                ]}
                title={t('title')}
                description={t('description')}
                actions={
                    canChange && view.room ? (
                        <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)} id="plan-create">
                            {t('list.create')}
                        </Button>
                    ) : undefined
                }
            />
            {featureMissing ? <PlanGate plan={planUnlocking('PATTERN_PLANS')} workspaceSlug={workspaceSlug} canManageBilling={canManageBilling} id="plans-plan-gate" /> : null}
            {!canChange && !featureMissing ? (
                <p className="text-sm text-content-muted" data-testid="plans-read-only">
                    {t('list.readOnly')}
                </p>
            ) : null}
            {canChange && !view.room ? <p className="text-sm text-content-muted">{t('list.full')}</p> : null}
            <Card className="p-4">
                {shown.length === 0 ? (
                    <p className="text-sm text-content-muted" data-testid="plans-none">
                        {t('list.none')}
                    </p>
                ) : (
                    <ul className="divide-y divide-border-subtle" aria-label={t('title')} data-testid="plans-list">
                        {shown.map((p) => (
                            <li key={p.id} className="flex flex-wrap items-center justify-between gap-tight py-2" data-testid="plan-row">
                                <Link href={APP_ROUTES.bookPatternPlan(workspaceSlug, book.id, p.id)} className="min-w-0 break-words text-sm font-medium text-content-emphasis hover:underline">
                                    {p.title}
                                </Link>
                                {canDelete ? (
                                    <Button variant="secondary" size="sm" icon={<Trash2 />} onClick={() => remove(p)} aria-label={`${t('list.delete')}: ${p.title}`}>
                                        {t('list.delete')}
                                    </Button>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                )}
                {view.truncated ? <p className="mt-2 text-xs text-content-muted">{t('list.truncated')}</p> : null}
            </Card>
            {canChange ? <CreatePlanModal open={creating} setOpen={setCreating} workspaceSlug={workspaceSlug} bookId={book.id} /> : null}
        </div>
    );
}

function CreatePlanModal({ open, setOpen, workspaceSlug, bookId }: { open: boolean; setOpen: Dispatch<SetStateAction<boolean>>; workspaceSlug: string; bookId: string }) {
    const t = useTranslations('patterns.plans.create');
    const errorText = usePlanErrorText();
    const router = useRouter();
    const [title, setTitle] = useState('');
    const [notes, setNotes] = useState('');
    const [touched, setTouched] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const missing = title.trim() === '';

    async function submit(e: FormEvent) {
        e.preventDefault();
        setTouched(true);
        if (missing) return;
        setSubmitting(true);
        setError(null);
        try {
            const { plan } = await planApi.create(workspaceSlug, bookId, { title, ...(notes.trim() !== '' ? { notes } : {}) });
            setOpen(false);
            router.push(APP_ROUTES.bookPatternPlan(workspaceSlug, bookId, plan.id));
        } catch (err) {
            setError(errorText(err));
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <Modal showModal={open} setShowModal={setOpen} title={t('title')}>
            <Modal.Form onSubmit={submit}>
                <Modal.Header title={t('title')} description={t('description')} />
                <Modal.Body className="space-y-default">
                    <FormField label={t('planTitle')} required error={touched && missing ? t('titleRequired') : undefined}>
                        <Input id="plan-create-title" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" />
                    </FormField>
                    <FormField label={t('notes')} description={t('notesHelp')}>
                        <Textarea id="plan-create-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
                    </FormField>
                    {error ? (
                        <p className="text-sm text-content-error" role="alert">
                            {error}
                        </p>
                    ) : null}
                </Modal.Body>
                <Modal.Actions>
                    <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                        {t('cancel')}
                    </Button>
                    <Button type="submit" variant="primary" loading={submitting} id="plan-create-submit">
                        {t('submit')}
                    </Button>
                </Modal.Actions>
            </Modal.Form>
        </Modal>
    );
}

