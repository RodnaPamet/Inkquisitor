import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { ResetPasswordForm } from '@/components/auth/ResetPasswordForm';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('auth.reset');
    return { title: t('metaTitle') };
}

/** Choose a new password from a reset link (Phase 7.2, D44). Public: the link's token, read from the URL's fragment in the browser, is the credential. */
export default async function Page() {
    const t = await getTranslations('auth.reset');
    return (
        <AuthCard id="reset-password" title={t('title')} description={t('description')}>
            <ResetPasswordForm />
        </AuthCard>
    );
}
