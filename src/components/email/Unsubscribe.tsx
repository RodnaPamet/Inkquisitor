'use client';

/**
 * One-click unsubscribe (Phase 7.2, D44): opening the link in an email IS the click. The page reads the signed token
 * from the URL's fragment, turns that one category off with a POST, and says so. No sign-in. Turning the email back on
 * is Settings → Email, signed in (issue #106 item 3, owner decision 2026-12-18), so the page links to the app rather
 * than offering an undo. A link past its year says it has expired. (A page fetched without running scripts — a mail
 * scanner's preview — changes nothing.)
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { buttonVariants } from '@/components/ui/button-variants';
import type { LifecycleEmailCategory } from '@/lib/email/vocabulary';
import { reasonOf } from '@/lib/bible/api-client';
import { accountEmailApi, fragmentToken } from '@/lib/onboarding/api-client';

type State = { kind: 'working' } | { kind: 'invalid' } | { kind: 'expired' } | { kind: 'done'; category: LifecycleEmailCategory };

export function Unsubscribe() {
    const t = useTranslations('emailPrefs');
    const [state, setState] = useState<State>({ kind: 'working' });
    const sent = useRef(false);

    useEffect(() => {
        if (sent.current) return;
        sent.current = true;
        const token = fragmentToken(window.location.hash, 't');
        (token ? accountEmailApi.unsubscribe(token) : Promise.reject(new Error('no token')))
            .then((r) => {
                setState({ kind: 'done', category: r.category });
            })
            .catch((err: unknown) => {
                setState({ kind: reasonOf(err) === 'TOKEN_EXPIRED' ? 'expired' : 'invalid' });
            });
    }, []);

    const toApp = (
        <Link href="/" className={buttonVariants({ variant: 'secondary' })} id="unsubscribe-to-app">
            {t('unsubscribe.toApp')}
        </Link>
    );

    if (state.kind === 'working') {
        return (
            <p className="text-sm text-content-muted" role="status" data-testid="unsubscribe-working">
                {t('unsubscribe.working')}
            </p>
        );
    }
    if (state.kind === 'invalid' || state.kind === 'expired') {
        return (
            <div className="space-y-default" data-testid={state.kind === 'expired' ? 'unsubscribe-expired' : 'unsubscribe-invalid'}>
                <p className="text-sm text-content-default" role="alert">
                    {t(state.kind === 'expired' ? 'unsubscribe.expired' : 'unsubscribe.invalid')}
                </p>
                {toApp}
            </div>
        );
    }
    return (
        <div className="space-y-default" data-testid="unsubscribe-done">
            <p className="text-sm text-content-default" role="status">
                {t('unsubscribe.done', { category: t(`categories.${state.category}.label`) })}
            </p>
            <p className="text-sm text-content-muted">{t('unsubscribe.backOn')}</p>
            {toApp}
        </div>
    );
}
