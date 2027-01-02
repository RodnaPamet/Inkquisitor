'use client';

/**
 * "Use in a book" and "Use in a new book" on a catalogue pattern (Phase 8.3c; D55): a plan made in a book the viewer
 * may plan in, with the pattern added as its first. Each step is its own request (a new book, then the plan, then the
 * pattern); a step that fails after an earlier one succeeded says what was made and links to it, so nothing made is
 * hidden and nothing is undone behind the author's back.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import type { PlannableBooksView } from '@/app-layer/usecases/recombination-plan-page';
import { APP_ROUTES } from '@/lib/app-routes';
import { BIBLE_API, bibleFetch } from '@/lib/bible/api-client';
import { planApi } from '@/lib/patterns/plans/api-client';
import { usePlanErrorText } from './plan-messages';

export interface UseInBookProps {
    workspaceSlug: string;
    pattern: { name: string; label: string };
    plannable: PlannableBooksView;
}

type Made = { kind: 'BOOK'; bookId: string; reason: string } | { kind: 'PLAN'; bookId: string; planId: string; reason: string };

export function UseInBook({ workspaceSlug, pattern, plannable }: UseInBookProps) {
    const t = useTranslations('patterns.plans.use');
    const [mode, setMode] = useState<'BOOK' | 'NEW' | null>(null);
    if (!plannable.canPlan) return null;
    return (
        <div className="flex flex-wrap gap-tight" data-testid="pattern-use">
            {plannable.books.length > 0 ? (
                <Button variant="secondary" size="sm" onClick={() => setMode('BOOK')} data-testid="pattern-use-in-book">
                    {t('inBook')}
                </Button>
            ) : null}
            {plannable.canCreateBook ? (
                <Button variant="secondary" size="sm" onClick={() => setMode('NEW')} data-testid="pattern-use-in-new-book">
                    {t('inNewBook')}
                </Button>
            ) : null}
            {mode !== null ? <UseModal mode={mode} setMode={setMode} workspaceSlug={workspaceSlug} pattern={pattern} books={plannable.books} /> : null}
        </div>
    );
}

function UseModal({ mode, setMode, workspaceSlug, pattern, books }: { mode: 'BOOK' | 'NEW'; setMode: Dispatch<SetStateAction<'BOOK' | 'NEW' | null>>; workspaceSlug: string; pattern: { name: string; label: string }; books: PlannableBooksView['books'] }) {
    const t = useTranslations('patterns.plans.use');
    const errorText = usePlanErrorText();
    const router = useRouter();
    const [open, setOpen] = useState(true);
    const [bookId, setBookId] = useState<string | null>(null);
    const [bookTitle, setBookTitle] = useState('');
    const [planTitle, setPlanTitle] = useState(pattern.label);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [made, setMade] = useState<Made | null>(null);

    useEffect(() => {
        if (!open) setMode(null);
    }, [open, setMode]);

    const options: ComboboxOption<string>[] = books.map((b) => ({ value: b.id, label: b.title }));
    const ready = planTitle.trim() !== '' && (mode === 'BOOK' ? bookId !== null : bookTitle.trim() !== '');

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!ready || made) return;
        setSending(true);
        setError(null);
        let target = bookId;
        try {
            if (mode === 'NEW') {
                const { book } = await bibleFetch<{ book: { id: string } }>(BIBLE_API.books(workspaceSlug), { method: 'POST', body: { title: bookTitle } });
                target = book.id;
            }
        } catch (err) {
            setError(errorText(err));
            setSending(false);
            return;
        }
        const theBook = target!;
        let plan: { id: string; version: number };
        try {
            plan = (await planApi.create(workspaceSlug, theBook, { title: planTitle })).plan;
        } catch (err) {
            if (mode === 'NEW') setMade({ kind: 'BOOK', bookId: theBook, reason: errorText(err) });
            else setError(errorText(err));
            setSending(false);
            return;
        }
        try {
            await planApi.addPattern({ workspaceSlug, bookId: theBook, planId: plan.id }, plan.version, { patternKey: pattern.name });
        } catch (err) {
            setMade({ kind: 'PLAN', bookId: theBook, planId: plan.id, reason: errorText(err) });
            setSending(false);
            return;
        }
        setSending(false);
        setOpen(false);
        router.push(APP_ROUTES.bookPatternPlan(workspaceSlug, theBook, plan.id));
    }

    const title = mode === 'BOOK' ? t('title', { pattern: pattern.label }) : t('titleNew', { pattern: pattern.label });
    return (
        <Modal showModal={open} setShowModal={setOpen} title={title}>
            <Modal.Form onSubmit={submit}>
                <Modal.Header title={title} />
                <Modal.Body className="space-y-default">
                    {mode === 'BOOK' ? (
                        <FormField label={t('book')} required>
                            <Combobox<false, string>
                                id="pattern-use-book"
                                options={options}
                                selected={options.find((o) => o.value === bookId) ?? null}
                                setSelected={(o) => setBookId(o?.value ?? null)}
                                placeholder={t('chooseBook')}
                                searchPlaceholder={t('searchBooks')}
                                emptyState={t('noBooks')}
                                matchTriggerWidth
                            />
                        </FormField>
                    ) : (
                        <FormField label={t('bookTitle')} required>
                            <Input id="pattern-use-book-title" value={bookTitle} onChange={(e) => setBookTitle(e.target.value)} autoComplete="off" />
                        </FormField>
                    )}
                    <FormField label={t('planTitle')} required>
                        <Input id="pattern-use-plan-title" value={planTitle} onChange={(e) => setPlanTitle(e.target.value)} autoComplete="off" />
                    </FormField>
                    {error ? (
                        <p className="text-sm text-content-error" role="alert">
                            {error}
                        </p>
                    ) : null}
                    {made ? (
                        <div className="space-y-tight" role="alert" data-testid="pattern-use-made">
                            <p className="text-sm text-content-default">{made.kind === 'BOOK' ? t('bookMadeNoPlan', { reason: made.reason }) : t('planMadeNoPattern', { reason: made.reason })}</p>
                            <Link
                                href={made.kind === 'BOOK' ? APP_ROUTES.book(workspaceSlug, made.bookId) : APP_ROUTES.bookPatternPlan(workspaceSlug, made.bookId, made.planId)}
                                className="text-sm text-content-brand hover:underline"
                            >
                                {made.kind === 'BOOK' ? t('openBook') : t('openPlan')}
                            </Link>
                        </div>
                    ) : null}
                </Modal.Body>
                <Modal.Actions>
                    <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                        {t('cancel')}
                    </Button>
                    <Button type="submit" variant="primary" loading={sending} disabled={!ready || made !== null} id="pattern-use-submit">
                        {t('submit')}
                    </Button>
                </Modal.Actions>
            </Modal.Form>
        </Modal>
    );
}
