'use client';

/**
 * Confirming an email address from a link (Phase 7.2, D44). The token is in the URL's FRAGMENT: read here, removed
 * from the address bar, and POSTed in a body. The confirmation counts only for the signed-in account the link was
 * sent to, so a signed-out visitor is asked to sign in first; the token waits in this tab's `sessionStorage` (it is
 * cleared on any definite answer) and the sign-in comes back here.
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { buttonVariants } from '@/components/ui/button-variants';
import { BibleApiError, reasonOf } from '@/lib/bible/api-client';
import { accountEmailApi, fragmentToken } from '@/lib/onboarding/api-client';

const STORAGE_KEY = 'inkquisitor.verify-email-token';
type State = { kind: 'working' } | { kind: 'done' } | { kind: 'signIn' } | { kind: 'error'; key: 'INVALID' | 'EXPIRED' | 'OTHER_ACCOUNT' | 'generic' };

function stored(): string | null {
    try {
        return window.sessionStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

function store(token: string | null): void {
    try {
        if (token === null) window.sessionStorage.removeItem(STORAGE_KEY);
        else window.sessionStorage.setItem(STORAGE_KEY, token);
    } catch {
        // No storage: the link can be opened again after signing in.
    }
}

export function VerifyEmail() {
    const t = useTranslations('auth.verify');
    const [state, setState] = useState<State>({ kind: 'working' });

    const sent = useRef(false);

    useEffect(() => {
        // Once: the token is single-use and the fragment is removed on the first read (an effect may run twice in development).
        if (sent.current) return;
        sent.current = true;
        const fromLink = fragmentToken(window.location.hash, 'token');
        if (fromLink) window.history.replaceState(null, '', window.location.pathname);
        const token = fromLink ?? stored();
        (token ? accountEmailApi.confirm(token) : Promise.reject(new BibleApiError(400, 'INVALID', null)))
            .then(() => {
                store(null);
                setState({ kind: 'done' });
            })
            .catch((err: unknown) => {
                if (token && err instanceof BibleApiError && err.status === 401) {
                    store(token);
                    setState({ kind: 'signIn' });
                    return;
                }
                const reason = reasonOf(err);
                // A link for another account stays usable: keep it for after the right sign-in.
                if (token && reason === 'OTHER_ACCOUNT') store(token);
                else store(null);
                setState({ kind: 'error', key: reason === 'INVALID' || reason === 'EXPIRED' || reason === 'OTHER_ACCOUNT' ? reason : 'generic' });
            });
    }, []);

    if (state.kind === 'working') {
        return (
            <p className="text-sm text-content-muted" role="status" data-testid="verify-working">
                {t('working')}
            </p>
        );
    }
    if (state.kind === 'signIn') {
        return (
            <div className="space-y-default" data-testid="verify-sign-in">
                <p className="text-sm text-content-default">{t('signIn')}</p>
                <Link href="/login?callbackUrl=%2Fverify-email" className={buttonVariants({ variant: 'primary' })} id="verify-to-sign-in">
                    {t('toSignIn')}
                </Link>
            </div>
        );
    }
    return (
        <div className="space-y-default" data-testid={state.kind === 'done' ? 'verify-done' : 'verify-error'}>
            <p className="text-sm text-content-default" role={state.kind === 'done' ? 'status' : 'alert'}>
                {state.kind === 'done' ? t('done') : t(`errors.${state.key}`)}
            </p>
            <Link href="/" className={buttonVariants({ variant: state.kind === 'done' ? 'primary' : 'secondary' })} id="verify-to-app">
                {t('toApp')}
            </Link>
        </div>
    );
}
