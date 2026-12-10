'use client';

/**
 * The guided tour on a book's board (Phase 7.2, D44): three steps — the bible, the canvas, what to grill next — each
 * with one action. A step is marked seen when its action is taken; the tour goes away when every step is seen or the
 * member hides it, and stays away (the member's own `OnboardingState` row). It is a panel on the page, never an
 * overlay: nothing on the board is covered or blocked by it.
 *
 * "What to grill next" names the bible's own kind and field labels (`topic`), never the author's words.
 */
import { useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card } from '@/components/ui/card';
import type { BookTourView } from '@/app-layer/usecases/onboarding';
import { APP_ROUTES } from '@/lib/app-routes';
import { onboardingApi } from '@/lib/onboarding/api-client';
import { TOUR_STEPS, type TourStep } from '@/lib/onboarding/vocabulary';

export interface OnboardingTourProps {
    workspaceSlug: string;
    bookId: string;
    initial: BookTourView;
    /** The board is the sample book's: the tour says it is read-only (D44). */
    sample?: boolean;
}

export function OnboardingTour({ workspaceSlug, bookId, initial, sample = false }: OnboardingTourProps) {
    const t = useTranslations('onboarding.tour');
    const [seen, setSeen] = useState<readonly TourStep[]>(initial.tour.seen);
    const [hidden, setHidden] = useState(initial.tour.dismissed);

    if (hidden || TOUR_STEPS.every((s) => seen.includes(s))) return null;

    function mark(step: TourStep) {
        if (seen.includes(step)) return;
        setSeen((prev) => [...prev, step]);
        // Told, never awaited: a link's navigation must not wait on it, and a failure only shows the step again.
        void onboardingApi.tour(workspaceSlug, { seen: step }).catch(() => undefined);
    }

    function dismiss() {
        setHidden(true);
        void onboardingApi.tour(workspaceSlug, { dismiss: true }).catch(() => undefined);
    }

    const hrefs: Record<Exclude<TourStep, 'BIBLE'>, string> = {
        CANVAS: APP_ROUTES.storyMap(workspaceSlug, bookId, 'relationship'),
        GRILL_NEXT: APP_ROUTES.interrogate(workspaceSlug, bookId),
    };

    return (
        <Card className="space-y-default p-5" id="onboarding-tour" data-testid="onboarding-tour" role="region" aria-label={t('title')}>
            <div className="flex flex-wrap items-start justify-between gap-default">
                <div className="space-y-tight">
                    <h2 className="text-lg font-semibold text-content-emphasis">{t('title')}</h2>
                    <p className="text-sm text-content-muted" data-testid="tour-progress">
                        {t('progress', { seen: seen.length, total: TOUR_STEPS.length })}
                    </p>
                    {sample ? (
                        <p className="text-sm text-content-default" data-testid="tour-sample-note">
                            {t('sampleNote')}
                        </p>
                    ) : null}
                </div>
                <Button variant="secondary" size="sm" onClick={dismiss} id="tour-dismiss" text={t('dismiss')} />
            </div>
            <ol className="grid gap-default md:grid-cols-3">
                {TOUR_STEPS.map((step) => {
                    const done = seen.includes(step);
                    return (
                        <li key={step} className="space-y-tight rounded-md border border-border-subtle p-4" data-testid={`tour-step-${step}`} data-seen={done ? 'true' : 'false'}>
                            <h3 className="flex items-center gap-tight text-sm font-semibold text-content-emphasis">
                                {done ? <Check className="size-4" aria-hidden="true" /> : null}
                                {t(`steps.${step}.title`)}
                            </h3>
                            <p className="text-sm text-content-muted">{t(`steps.${step}.body`)}</p>
                            {step === 'GRILL_NEXT' && initial.topic ? (
                                <p className="text-sm text-content-default" data-testid="tour-topic">
                                    {t('steps.GRILL_NEXT.topic', { kind: initial.topic.kindLabel, field: initial.topic.fieldLabel })}
                                </p>
                            ) : null}
                            {step === 'BIBLE' ? (
                                done ? null : <Button variant="secondary" size="sm" onClick={() => mark('BIBLE')} id="tour-action-BIBLE" text={t('steps.BIBLE.action')} />
                            ) : (
                                <Link href={hrefs[step]} onClick={() => mark(step)} className={buttonVariants({ variant: 'secondary', size: 'sm' })} id={`tour-action-${step}`}>
                                    {t(`steps.${step}.action`)}
                                </Link>
                            )}
                        </li>
                    );
                })}
            </ol>
        </Card>
    );
}
