'use client';

/**
 * "Forgot your password?" (Phase 7.2, D44). The answer shown is the same whatever the address: the server says
 * nothing about whether an account uses it. Only a malformed address or a rate limit is an error here.
 */
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/form-error';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { BibleApiError } from '@/lib/bible/api-client';
import { accountEmailApi } from '@/lib/onboarding/api-client';

export function ForgotPasswordForm() {
    const t = useTranslations('auth');
    const [email, setEmail] = useState('');
    const [pending, setPending] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState<'invalidEmail' | 'rateLimited' | 'generic' | null>(null);

    async function onSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError(null);
        setPending(true);
        try {
            await accountEmailApi.forgot(email);
            setSent(true);
        } catch (err) {
            const status = err instanceof BibleApiError ? err.status : 0;
            setError(status === 429 ? 'rateLimited' : status === 400 ? 'invalidEmail' : 'generic');
        }
        setPending(false);
    }

    if (sent) {
        return (
            <div className="space-y-default" data-testid="forgot-sent">
                <p className="text-sm text-content-default" role="status">
                    {t('forgot.sent')}
                </p>
                <Link href="/login" className="text-sm font-medium text-content-emphasis underline">
                    {t('forgot.toLogin')}
                </Link>
            </div>
        );
    }

    return (
        <form onSubmit={onSubmit} className="space-y-default" noValidate id="forgot-form">
            <FormField label={t('email')} required>
                <Input id="forgot-email" type="email" name="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </FormField>
            {error ? <FormError id="forgot-error">{t(`errors.${error}`)}</FormError> : null}
            <Button type="submit" variant="primary" className="w-full" loading={pending} id="forgot-submit" text={t('forgot.submit')} />
            <p className="text-sm text-content-muted">
                <Link href="/login" className="font-medium text-content-emphasis underline">
                    {t('forgot.toLogin')}
                </Link>
            </p>
        </form>
    );
}
