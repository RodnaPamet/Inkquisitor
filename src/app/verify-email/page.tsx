import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { VerifyEmail } from '@/components/auth/VerifyEmail';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('auth.verify');
    return { title: t('metaTitle') };
}

/** Confirm an email address from a link (Phase 7.2, D44). The page is public; the confirmation itself needs the session of the account the link was sent to. */
export default async function Page() {
    const t = await getTranslations('auth.verify');
    return (
        <AuthCard id="verify-email" title={t('title')}>
            <VerifyEmail />
        </AuthCard>
    );
}
