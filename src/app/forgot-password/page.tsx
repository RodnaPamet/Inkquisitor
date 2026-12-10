import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { ForgotPasswordForm } from '@/components/auth/ForgotPasswordForm';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('auth.forgot');
    return { title: t('metaTitle') };
}

/** Ask for a password reset link (Phase 7.2, D44). Public: the visitor is signed out by definition. */
export default async function Page() {
    const t = await getTranslations('auth.forgot');
    return (
        <AuthCard id="forgot-password" title={t('title')} description={t('description')}>
            <ForgotPasswordForm />
        </AuthCard>
    );
}
