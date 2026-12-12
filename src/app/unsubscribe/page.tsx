import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { Unsubscribe } from '@/components/email/Unsubscribe';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('emailPrefs.unsubscribe');
    return { title: t('metaTitle') };
}

/** One-click unsubscribe from a lifecycle email (Phase 7.2, D44). Public, no sign-in: the signed token in the link's fragment names one account and one category. */
export default async function Page() {
    const t = await getTranslations('emailPrefs.unsubscribe');
    return (
        <ClientMessages namespaces={['emailPrefs']}>
            <AuthCard id="unsubscribe" title={t('title')}>
                <Unsubscribe />
            </AuthCard>
        </ClientMessages>
    );
}
