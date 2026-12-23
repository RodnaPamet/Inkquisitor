import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { SignInPanel } from '@/components/auth/SignInPanel';
import { signInOptions } from '@/auth';
import { getSessionUser } from '@/app-layer/context';
import { homePathFor } from '@/app-layer/usecases/entry-redirect';
import { currentGateClaims } from '@/lib/auth/current-session';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const metadata: Metadata = { title: 'Create an account — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * Sign up: an account and a workspace of one's own (owner decision D4), made by the first sign-in with Google,
 * Microsoft or Apple. There is no form to fill in: the provider proves the address.
 */
export default async function SignUpPage() {
    // The proxy sends a signed-in document request to the entry route first (issue #121); this is the backstop.
    const user = await getSessionUser();
    if (user) redirect(await homePathFor(user.userId, await currentGateClaims()));
    const t = await getTranslations('auth');
    const options = signInOptions();
    return (
        <ClientMessages namespaces={['auth']}>
            <AuthCard id="signup" title={t('signup.title')} description={t('signup.description')}>
                <SignInPanel mode="signup" providers={options.providers} testSignIn={options.testSignIn} callbackUrl="/" initialError={null} />
            </AuthCard>
        </ClientMessages>
    );
}
