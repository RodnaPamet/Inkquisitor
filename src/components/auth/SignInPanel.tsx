'use client';

/**
 * How a person signs in, and so how an account is made: Google, Microsoft or Apple (owner decision 2026-12-10, D44).
 * There is no password form. The server says which providers are configured; only those get a button, and with none
 * the panel says so.
 *
 * `testSignIn` adds the TEST sign-in's form (a loopback test server or a development machine: `AUTH_TEST_SIGN_IN=1`),
 * labelled as what it is. It is never rendered on a real deployment, where the provider is not registered either.
 */
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signIn } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { FormError } from '@/components/ui/form-error';
import { TEST_SIGN_IN_PROVIDER_ID, type SocialProviderId } from '@/lib/auth/sign-in-providers';
import { signInErrorKey } from './sign-in-errors';

const PROVIDER_LABEL: Readonly<Record<SocialProviderId, 'google' | 'microsoft' | 'apple'>> = { google: 'google', 'azure-ad': 'microsoft', apple: 'apple' };

export interface SignInPanelProps {
    mode: 'login' | 'signup';
    providers: readonly SocialProviderId[];
    testSignIn: boolean;
    callbackUrl: string;
    initialError: string | null;
}

export function SignInPanel({ mode, providers, testSignIn, callbackUrl, initialError }: SignInPanelProps) {
    const t = useTranslations('auth');
    const router = useRouter();
    const [error, setError] = useState<string | null>(initialError);
    const [starting, setStarting] = useState<SocialProviderId | null>(null);
    const [email, setEmail] = useState('');
    const [name, setName] = useState('');
    const [pending, setPending] = useState(false);
    const errorKey = signInErrorKey(error);

    function start(provider: SocialProviderId) {
        setStarting(provider);
        setError(null);
        void signIn(provider, { callbackUrl }).catch(() => {
            setStarting(null);
            setError('generic');
        });
    }

    async function onTestSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPending(true);
        setError(null);
        try {
            const result = await signIn(TEST_SIGN_IN_PROVIDER_ID, { email, name, redirect: false, callbackUrl });
            if (result && result.ok && !result.error) {
                router.replace(callbackUrl);
                return;
            }
            setError(result?.error ?? 'generic');
        } catch {
            setError('generic');
        }
        setPending(false);
    }

    return (
        <div className="space-y-default" id="sign-in-panel">
            {providers.length > 0 ? (
                <div className="space-y-compact" id="sign-in-providers">
                    {providers.map((provider) => (
                        <Button
                            key={provider}
                            type="button"
                            variant="secondary"
                            className="w-full"
                            id={`sign-in-${provider}`}
                            loading={starting === provider}
                            disabled={starting !== null && starting !== provider}
                            onClick={() => start(provider)}
                            text={t(`providers.${PROVIDER_LABEL[provider]}`)}
                        />
                    ))}
                </div>
            ) : (
                <p className="text-sm text-content-default" role="status" id="sign-in-none">
                    {t('noProviders')}
                </p>
            )}
            {errorKey ? <FormError id="sign-in-error">{t(`errors.${errorKey}`)}</FormError> : null}
            {providers.length > 0 ? <p className="text-sm text-content-muted">{t(mode === 'signup' ? 'signup.how' : 'login.how')}</p> : null}
            {testSignIn ? (
                <form onSubmit={onTestSubmit} className="space-y-default border-t border-border-subtle pt-4" noValidate id="test-sign-in-form">
                    <div className="space-y-tight">
                        <h2 className="text-sm font-semibold text-content-emphasis">{t('test.title')}</h2>
                        <p className="text-sm text-content-muted">{t('test.help')}</p>
                    </div>
                    <FormField label={t('email')} required>
                        <Input id="test-sign-in-email" type="email" name="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
                    </FormField>
                    <FormField label={t('name')}>
                        <Input id="test-sign-in-name" type="text" name="name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
                    </FormField>
                    <Button type="submit" variant="primary" className="w-full" loading={pending} id="test-sign-in-submit" text={t('test.submit')} />
                </form>
            ) : null}
            <p className="text-sm text-content-muted">
                {t(mode === 'signup' ? 'signup.haveAccount' : 'login.noAccount')}{' '}
                <Link href={mode === 'signup' ? '/login' : '/signup'} className="font-medium text-content-emphasis underline" id="sign-in-other">
                    {t(mode === 'signup' ? 'signup.toLogin' : 'login.toSignUp')}
                </Link>
            </p>
            {/* Phase 7.4: what signing in agrees to, linked (the terms and the privacy policy). */}
            <p className="text-xs text-content-muted" id="sign-in-agreement">
                {t('agreement.before')}{' '}
                <Link href="/terms" className="underline" id="sign-in-terms">
                    {t('agreement.terms')}
                </Link>{' '}
                {t('agreement.and')}{' '}
                <Link href="/privacy" className="underline" id="sign-in-privacy">
                    {t('agreement.privacy')}
                </Link>
                {t('agreement.after')}
            </p>
        </div>
    );
}
