'use client';

/**
 * Choosing a new password from a reset link (Phase 7.2, D44). The link's token is in the URL's FRAGMENT, read here
 * and removed from the address bar at once; it goes to the server only in the POST's body. Success signs every
 * browser out (the server revokes every session), so the form ends at the sign-in page.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/form-error';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@/lib/auth/password-limits';
import { BibleApiError, reasonOf } from '@/lib/bible/api-client';
import { accountEmailApi, fragmentToken } from '@/lib/onboarding/api-client';

type ErrorKey = 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'passwordTooShort' | 'passwordTooLong' | 'passwordBreached' | 'rateLimited' | 'generic';

const REASON_KEYS: Record<string, ErrorKey> = {
    TOKEN_INVALID: 'TOKEN_INVALID',
    TOKEN_EXPIRED: 'TOKEN_EXPIRED',
    PASSWORD_EMPTY: 'passwordTooShort',
    PASSWORD_TOO_SHORT: 'passwordTooShort',
    PASSWORD_TOO_LONG: 'passwordTooLong',
    PASSWORD_BREACHED: 'passwordBreached',
};

export function ResetPasswordForm() {
    const t = useTranslations('auth');
    const router = useRouter();
    /** undefined: not read yet; null: the page was opened without a link's token. */
    const [token, setToken] = useState<string | null | undefined>(undefined);
    const [password, setPassword] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<ErrorKey | null>(null);

    const read = useRef(false);

    useEffect(() => {
        // Once: the fragment is removed from the address bar on the first read (an effect may run twice in development).
        if (read.current) return;
        read.current = true;
        const found = fragmentToken(window.location.hash, 'token');
        if (found) window.history.replaceState(null, '', window.location.pathname);
        // The fragment exists only in the browser, so it is read after hydration, in a task of its own.
        void Promise.resolve().then(() => setToken(found));
    }, []);

    async function onSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!token) return;
        setError(null);
        if (password.length < MIN_PASSWORD_LENGTH) {
            setError('passwordTooShort');
            return;
        }
        setPending(true);
        try {
            await accountEmailApi.reset(token, password);
            router.replace('/login?reset=1');
            return;
        } catch (err) {
            const reason = reasonOf(err);
            setError(err instanceof BibleApiError && err.status === 429 ? 'rateLimited' : ((reason ? REASON_KEYS[reason] : undefined) ?? 'generic'));
        }
        setPending(false);
    }

    if (token === undefined) return null;

    const requestNew = (
        <Link href="/forgot-password" className="text-sm font-medium text-content-emphasis underline" id="reset-request-new">
            {t('reset.requestNew')}
        </Link>
    );

    if (token === null) {
        return (
            <div className="space-y-default" data-testid="reset-missing">
                <p className="text-sm text-content-default">{t('reset.missing')}</p>
                {requestNew}
            </div>
        );
    }

    const tokenDead = error === 'TOKEN_INVALID' || error === 'TOKEN_EXPIRED';
    return (
        <form onSubmit={onSubmit} className="space-y-default" noValidate id="reset-form">
            <FormField label={t('reset.newPassword')} required description={t('passwordHint', { min: MIN_PASSWORD_LENGTH })}>
                <Input
                    id="reset-new-password"
                    type="password"
                    name="password"
                    autoComplete="new-password"
                    maxLength={MAX_PASSWORD_LENGTH}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                />
            </FormField>
            {error ? (
                <FormError id="reset-error">
                    {tokenDead ? t(`reset.errors.${error}`) : t(`errors.${error}`, { min: MIN_PASSWORD_LENGTH, max: MAX_PASSWORD_LENGTH })}
                </FormError>
            ) : null}
            <Button type="submit" variant="primary" className="w-full" loading={pending} disabled={tokenDead} id="reset-submit" text={t('reset.submit')} />
            {tokenDead ? requestNew : null}
        </form>
    );
}
