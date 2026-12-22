'use client';

/**
 * The welcome page's form (Phase 7.2, D44): one box for the concept, a genre and an audience, and one button that
 * makes the book and goes straight to its premise session (`premiseSessionQuery`: five questions, recommended answers
 * offered). The session page starts the session itself, so the first question streams in with no further click.
 *
 * What the viewer may do (`canEdit`) is decided on the server and passed down. A refusal is worded from its
 * `details.reason` (`onboarding.errors`), never from the server's message.
 */
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card } from '@/components/ui/card';
import { FormError } from '@/components/ui/form-error';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import type { OnboardingView } from '@/app-layer/usecases/onboarding';
import { APP_ROUTES } from '@/lib/app-routes';
import { BibleApiError, reasonOf } from '@/lib/bible/api-client';
import { onboardingApi } from '@/lib/onboarding/api-client';
import {
    AUDIENCE_CHOICES,
    GENRE_CHOICES,
    ONBOARDING_CONCEPT_MAX,
    premiseSessionQuery,
    type AudienceChoiceKey,
    type GenreChoiceKey,
} from '@/lib/onboarding/vocabulary';

const KNOWN_ERRORS = ['CONCEPT_EMPTY', 'CONCEPT_TOO_LONG', 'PLAN_LIMIT_EXCEEDED', 'SAMPLE_BOOK_EXISTS', 'SAMPLE_BOOK_FAILED'] as const;
type ErrorKey = (typeof KNOWN_ERRORS)[number] | 'generic';

function errorKeyOf(err: unknown): ErrorKey {
    const reason = reasonOf(err);
    return (KNOWN_ERRORS as readonly string[]).includes(reason ?? '') ? (reason as ErrorKey) : 'generic';
}

export interface WelcomeFormProps {
    workspaceSlug: string;
    view: OnboardingView;
    canEdit: boolean;
}

export function WelcomeForm({ workspaceSlug, view, canEdit }: WelcomeFormProps) {
    const t = useTranslations('onboarding');
    const router = useRouter();
    const [concept, setConcept] = useState('');
    const [title, setTitle] = useState('');
    const [genre, setGenre] = useState<GenreChoiceKey>('other');
    const [audience, setAudience] = useState<AudienceChoiceKey>('unsure');
    const [busy, setBusy] = useState<'start' | 'skip' | 'sample' | null>(null);
    const [error, setError] = useState<ErrorKey | null>(null);
    const [sampleError, setSampleError] = useState<ErrorKey | null>(null);

    // The premise session that exists, reopened; a new one only when there is none yet (A-83): the new-interview page
    // starts a session, with a model call and a question reservation, every time it is opened.
    const sessionHref = (bookId: string, premiseElementId: string, premiseSessionId: string | null | undefined) =>
        premiseSessionId ? APP_ROUTES.interview(workspaceSlug, bookId, premiseSessionId) : APP_ROUTES.newInterview(workspaceSlug, bookId, premiseSessionQuery(premiseElementId));

    async function onSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError(null);
        if (concept.trim().length === 0) {
            setError('CONCEPT_EMPTY');
            return;
        }
        setBusy('start');
        try {
            const started = await onboardingApi.start(workspaceSlug, { concept, ...(title.trim() ? { title: title.trim() } : {}), genre, audience });
            router.push(sessionHref(started.bookId, started.premiseElementId, null));
        } catch (err) {
            if (err instanceof BibleApiError && err.reason === 'ALREADY_STARTED') {
                const d = err.details as { bookId?: string; premiseElementId?: string; premiseSessionId?: string | null } | null;
                if (d?.bookId && d.premiseElementId) {
                    router.push(sessionHref(d.bookId, d.premiseElementId, d.premiseSessionId));
                    return;
                }
            }
            setError(errorKeyOf(err));
            setBusy(null);
        }
    }

    async function skip() {
        setBusy('skip');
        try {
            await onboardingApi.skip(workspaceSlug);
        } catch {
            // Skipping is a convenience: the books page opens either way.
        }
        router.push(APP_ROUTES.books(workspaceSlug));
    }

    async function addSample() {
        setSampleError(null);
        setBusy('sample');
        try {
            const { bookId } = await onboardingApi.sampleBook(workspaceSlug);
            router.push(APP_ROUTES.book(workspaceSlug, bookId));
        } catch (err) {
            setSampleError(errorKeyOf(err));
            setBusy(null);
        }
    }

    if (!canEdit) {
        return (
            <Card className="space-y-default p-6" data-testid="welcome-reader">
                <p className="text-sm text-content-muted">{t('welcome.readerNote')}</p>
                <Link href={APP_ROUTES.books(workspaceSlug)} className={buttonVariants({ variant: 'primary' })} id="welcome-to-books">
                    {t('welcome.toBooks')}
                </Link>
            </Card>
        );
    }

    const errorText = error ? t(`errors.${error}`, { max: ONBOARDING_CONCEPT_MAX }) : null;

    return (
        <div className="space-y-section" data-testid="welcome">
            {view.bookId && view.premiseElementId ? (
                <Card className="space-y-default p-6" data-testid="welcome-started">
                    <p className="text-sm text-content-muted">{t('welcome.started')}</p>
                    <Link href={sessionHref(view.bookId, view.premiseElementId, view.premiseSessionId)} className={buttonVariants({ variant: 'primary' })} id="welcome-resume">
                        {t('welcome.resume')}
                    </Link>
                </Card>
            ) : (
                <Card className="p-6">
                    <form onSubmit={onSubmit} className="space-y-default" noValidate id="welcome-form">
                        <FormField label={t('welcome.concept')} required description={t('welcome.conceptHelp')}>
                            <Textarea
                                id="welcome-concept"
                                name="concept"
                                rows={7}
                                maxLength={ONBOARDING_CONCEPT_MAX}
                                value={concept}
                                onChange={(e) => setConcept(e.target.value)}
                                autoFocus
                            />
                        </FormField>
                        <p className="text-xs text-content-muted" data-testid="welcome-concept-count">
                            {t('welcome.conceptCount', { count: concept.length, max: ONBOARDING_CONCEPT_MAX })}
                        </p>
                        <fieldset className="space-y-tight">
                            <legend className="text-sm font-medium text-content-emphasis">{t('welcome.genre')}</legend>
                            <RadioGroup value={genre} onValueChange={(v) => setGenre(v as GenreChoiceKey)} aria-label={t('welcome.genre')} className="flex flex-wrap gap-default">
                                {GENRE_CHOICES.map((g) => (
                                    <div key={g.key} className="flex items-center gap-tight">
                                        <RadioGroupItem value={g.key} id={`welcome-genre-${g.key}`} />
                                        <label htmlFor={`welcome-genre-${g.key}`} className="text-sm text-content-default">
                                            {t(`genres.${g.key}`)}
                                        </label>
                                    </div>
                                ))}
                            </RadioGroup>
                        </fieldset>
                        <fieldset className="space-y-tight">
                            <legend className="text-sm font-medium text-content-emphasis">{t('welcome.audience')}</legend>
                            <RadioGroup
                                value={audience}
                                onValueChange={(v) => setAudience(v as AudienceChoiceKey)}
                                aria-label={t('welcome.audience')}
                                className="flex flex-wrap gap-default"
                            >
                                {AUDIENCE_CHOICES.map((a) => (
                                    <div key={a.key} className="flex items-center gap-tight">
                                        <RadioGroupItem value={a.key} id={`welcome-audience-${a.key}`} />
                                        <label htmlFor={`welcome-audience-${a.key}`} className="text-sm text-content-default">
                                            {t(`audiences.${a.key}`)}
                                        </label>
                                    </div>
                                ))}
                            </RadioGroup>
                        </fieldset>
                        <FormField label={t('welcome.bookTitle')} description={t('welcome.bookTitleHelp')}>
                            <Input id="welcome-title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} />
                        </FormField>
                        {errorText ? <FormError id="welcome-error">{errorText}</FormError> : null}
                        <p className="text-xs text-content-muted">{t('welcome.ai')}</p>
                        <div className="flex flex-wrap items-center gap-default">
                            <Button type="submit" variant="primary" loading={busy === 'start'} disabled={busy !== null && busy !== 'start'} id="welcome-submit" text={t('welcome.submit')} />
                            <Button type="button" variant="secondary" loading={busy === 'skip'} disabled={busy !== null && busy !== 'skip'} onClick={() => void skip()} id="welcome-skip" text={t('welcome.skip')} />
                        </div>
                    </form>
                </Card>
            )}
            <Card className="space-y-default p-6" data-testid="welcome-sample">
                <div className="space-y-tight">
                    <h2 className="text-lg font-semibold text-content-emphasis">{t('sample.title')}</h2>
                    <p className="text-sm text-content-muted">{t('sample.description')}</p>
                </div>
                {view.sampleBookId ? (
                    <Link href={APP_ROUTES.book(workspaceSlug, view.sampleBookId)} className={buttonVariants({ variant: 'secondary' })} id="welcome-sample-open">
                        {t('sample.open')}
                    </Link>
                ) : (
                    <Button type="button" variant="secondary" loading={busy === 'sample'} disabled={busy !== null && busy !== 'sample'} onClick={() => void addSample()} id="welcome-sample-add" text={t('sample.add')} />
                )}
                {sampleError ? <FormError id="welcome-sample-error">{t(`errors.${sampleError}`, { max: ONBOARDING_CONCEPT_MAX })}</FormError> : null}
            </Card>
        </div>
    );
}
