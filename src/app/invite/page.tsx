import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { InviteRedeem } from '@/components/collaboration/InviteRedeem';
import { getSessionUser } from '@/app-layer/context';
import { accountDeletionPending } from '@/app-layer/usecases/data-retention';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('collaboration.invite');
    return { title: t('metaTitle'), robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/**
 * Accept an invitation (Phase 7.3, D46). Public: the token is in the URL's fragment (`#t=…`), which no server and no
 * referrer ever sees. Signed out, the page keeps the token for this tab and sends the person to sign in; signed in,
 * it offers Accept, which POSTs the token as the signed-in account. Only a provider-vouched sign-in of the invited
 * address is accepted (the usecase decides; a mismatch burns nothing). An account whose own deletion request stands is
 * told that accepting delays the deletion and does not cancel it (#79).
 */
export default async function InvitePage() {
    const t = await getTranslations('collaboration.invite');
    const user = await getSessionUser();
    const deletionPending = user ? await accountDeletionPending({ userId: user.userId }) : false;
    return (
        <ClientMessages namespaces={['collaboration.invite']}>
            <AuthCard id="invite" title={t('title')}>
                <InviteRedeem signedIn={user !== null} deletionPending={deletionPending} />
            </AuthCard>
        </ClientMessages>
    );
}
