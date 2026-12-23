import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { SignInPanel } from '@/components/auth/SignInPanel';
import { signInOptions } from '@/auth';
import { getSessionUser } from '@/app-layer/context';
import { postSignInPath } from '@/lib/auth/redirect-path';
import { loginPathFor } from '@/app-layer/usecases/entry-redirect';
import { currentGateClaims } from '@/lib/auth/current-session';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Sign in — Inkquisitor' };
export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | null {
    return (Array.isArray(value) ? value[0] : value) ?? null;
}

/** Sign in with Google, Microsoft or Apple (those configured). A signed-in visitor goes on. */
export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
    const params = await searchParams;
    const callbackUrl = postSignInPath(first(params.callbackUrl));
    // The proxy sends a signed-in document request to the entry route first (issue #121); this is the backstop.
    const user = await getSessionUser();
    if (user) redirect(await loginPathFor(user.userId, first(params.callbackUrl), await currentGateClaims()));
    const t = await getTranslations('auth');
    const tc = await getTranslations('common');
    const options = signInOptions();
    return (
        <ClientMessages namespaces={['auth']}>
            <AuthCard id="login" title={t('login.title')} description={t('login.description', { app: tc('appName') })}>
                <SignInPanel mode="login" providers={options.providers} testSignIn={options.testSignIn} callbackUrl={callbackUrl} initialError={first(params.error)} />
            </AuthCard>
        </ClientMessages>
    );
}
