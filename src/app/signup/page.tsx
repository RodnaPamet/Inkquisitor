import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { SignInPanel } from '@/components/auth/SignInPanel';
import { signInOptions } from '@/auth';
import { getSessionUser } from '@/app-layer/context';

export const metadata: Metadata = { title: 'Create an account — Inkquisitor' };
export const dynamic = 'force-dynamic';

/**
 * Sign up: an account and a workspace of one's own (owner decision D4), made by the first sign-in with Google,
 * Microsoft or Apple. There is no form to fill in: the provider proves the address.
 */
export default async function SignUpPage() {
    if (await getSessionUser()) redirect('/');
    const t = await getTranslations('auth');
    const options = signInOptions();
    return (
        <AuthCard id="signup" title={t('signup.title')} description={t('signup.description')}>
            <SignInPanel mode="signup" providers={options.providers} testSignIn={options.testSignIn} callbackUrl="/" initialError={null} />
        </AuthCard>
    );
}
