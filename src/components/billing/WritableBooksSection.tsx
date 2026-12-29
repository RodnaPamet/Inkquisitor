'use client';

/**
 * Which books stay writable (the 7.1 review, #97; owner decision 2026-12-05): when the workspace holds more books than
 * its plan allows, the books past the limit are read-only — never deleted. The OWNER picks up to the plan's limit;
 * until they do, the books most recently worked on stay writable. Saving sends the choice
 * (`PUT …/billing/writable-books`); the server decides and answers the books as they now stand. An upgrade makes every
 * book writable, and this section is not shown.
 */
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { GameBadge } from '@/components/game/GameBadge';
import { BibleApiError } from '@/lib/bible/api-client';
import { billingApi } from '@/lib/billing/api-client';
import type { Plan } from '@/lib/billing/plans';
import type { WritableBooksView } from '@/lib/billing/view';

const KNOWN_ERRORS = ['WITHIN_PLAN', 'TOO_MANY_BOOKS', 'NO_BOOKS_NAMED'] as const;

export function WritableBooksSection({ workspaceSlug, plan, initial }: { workspaceSlug: string; plan: Plan; initial: WritableBooksView }) {
    const t = useTranslations('billing.writable');
    const tPlan = useTranslations('billing');
    const [view, setView] = useState<WritableBooksView | null>(initial);
    const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(initial.books.filter((b) => b.writable).map((b) => b.id)));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saved, setSaved] = useState(false);

    if (!view) {
        return (
            <Card className="space-y-tight p-4" data-testid="billing-writable-books">
                <p role="status" className="text-sm text-content-default">
                    {t('allWritable')}
                </p>
            </Card>
        );
    }

    const toggle = (id: string, on: boolean) => {
        setSaved(false);
        setPicked((prev) => {
            const next = new Set(prev);
            if (on) next.add(id);
            else next.delete(id);
            return next;
        });
    };

    const save = async () => {
        setBusy(true);
        setError(null);
        try {
            const res = await billingApi.setWritableBooks(workspaceSlug, [...picked]);
            setView(res.writableBooks);
            if (res.writableBooks) setPicked(new Set(res.writableBooks.books.filter((b) => b.writable).map((b) => b.id)));
            setSaved(true);
        } catch (err) {
            const reason = err instanceof BibleApiError ? err.reason : null;
            setError((KNOWN_ERRORS as readonly string[]).includes(reason ?? '') ? t(`errors.${reason}`) : t('errors.generic'));
        } finally {
            setBusy(false);
        }
    };

    const over = picked.size > view.allows;
    return (
        <Card className="space-y-default p-4" data-testid="billing-writable-books">
            <h2 className="text-base font-semibold text-content-emphasis" id="billing-writable-books-title">
                {t('title')}
            </h2>
            <p className="text-sm text-content-default">{t('body', { plan: tPlan(`planName.${plan}`), allows: view.allows, current: view.current })}</p>
            <p className="text-sm text-content-muted">{view.chosen ? t('chosen') : t('defaulted')}</p>
            <fieldset className="space-y-tight" aria-labelledby="billing-writable-books-title">
                <legend className="sr-only">{t('legend', { allows: view.allows })}</legend>
                {view.books.map((b) => (
                    <label key={b.id} className="flex items-center gap-tight text-sm text-content-default">
                        <Checkbox id={`writable-book-${b.id}`} checked={picked.has(b.id)} onCheckedChange={(v) => toggle(b.id, v === true)} disabled={busy} />
                        <span>{b.title}</span>
                        <GameBadge medium={b.medium} />
                        <span className="text-xs text-content-muted">{b.writable ? t('writableNow') : t('readOnlyNow')}</span>
                    </label>
                ))}
            </fieldset>
            {view.truncated ? <p className="text-xs text-content-muted">{t('truncated', { count: view.books.length })}</p> : null}
            <p className={over ? 'text-sm text-content-error' : 'text-sm text-content-muted'} aria-live="polite">
                {t('picked', { count: picked.size, allows: view.allows })}
            </p>
            <Button onClick={() => void save()} loading={busy} disabled={busy || picked.size === 0 || over} id="billing-writable-books-save">
                {t('save')}
            </Button>
            {saved ? (
                <p role="status" className="text-sm text-content-default">
                    {t('savedNote')}
                </p>
            ) : null}
            {error ? (
                <p role="alert" className="text-sm text-content-error">
                    {error}
                </p>
            ) : null}
        </Card>
    );
}
