'use client';

/**
 * One-click unsubscribe (Phase 7.2, D44): opening the link in an email IS the click. The page reads the signed token
 * from the URL's fragment, turns that one category off with a POST, and says so; "Turn it back on" undoes it with the
 * same token. No sign-in. (A page fetched without running scripts — a mail scanner's preview — changes nothing.)
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import type { LifecycleEmailCategory } from '@/lib/email/vocabulary';
import { accountEmailApi, fragmentToken } from '@/lib/onboarding/api-client';

type State = { kind: 'working' } | { kind: 'invalid' } | { kind: 'set'; category: LifecycleEmailCategory; subscribed: boolean };

export function Unsubscribe() {
    const t = useTranslations('emailPrefs');
    const [state, setState] = useState<State>({ kind: 'working' });
    const [busy, setBusy] = useState(false);
    const token = useRef<string | null>(null);

    const sent = useRef(false);

    useEffect(() => {
        if (sent.current) return;
        sent.current = true;
        token.current = fragmentToken(window.location.hash, 't');
        (token.current ? accountEmailApi.unsubscribe(token.current, false) : Promise.reject(new Error('no token')))
            .then((r) => {
                setState({ kind: 'set', ...r });
            })
            .catch(() => {
                setState({ kind: 'invalid' });
            });
    }, []);

    async function resubscribe() {
        if (!token.current) return;
        setBusy(true);
        try {
            setState({ kind: 'set', ...(await accountEmailApi.unsubscribe(token.current, true)) });
        } catch {
            setState({ kind: 'invalid' });
        }
        setBusy(false);
    }

    if (state.kind === 'working') {
        return (
            <p className="text-sm text-content-muted" role="status" data-testid="unsubscribe-working">
                {t('unsubscribe.working')}
            </p>
        );
    }
    if (state.kind === 'invalid') {
        return (
            <div className="space-y-default" data-testid="unsubscribe-invalid">
                <p className="text-sm text-content-default" role="alert">
                    {t('unsubscribe.invalid')}
                </p>
                <Link href="/" className={buttonVariants({ variant: 'secondary' })} id="unsubscribe-to-app">
                    {t('unsubscribe.toApp')}
                </Link>
            </div>
        );
    }
    const category = t(`categories.${state.category}.label`);
    return (
        <div className="space-y-default" data-testid="unsubscribe-done" data-subscribed={state.subscribed ? 'true' : 'false'}>
            <p className="text-sm text-content-default" role="status">
                {state.subscribed ? t('unsubscribe.undone', { category }) : t('unsubscribe.done', { category })}
            </p>
            {state.subscribed ? null : <Button variant="secondary" loading={busy} onClick={() => void resubscribe()} id="unsubscribe-undo" text={t('unsubscribe.undo')} />}
        </div>
    );
}
