import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthCard } from '@/components/auth/AuthCard';
import { InviteRedeem } from '@/components/collaboration/InviteRedeem';
import { getSessionUser } from '@/app-layer/context';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('collaboration.invite');
    return { title: t('metaTitle'), robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/**
 * Accept an invitation (Phase 7.3, D45). Public: the token is in the URL's fragment (`#t=…`), which no server and no
 * referrer ever sees. Signed out, the page keeps the token for this tab and sends the person to sign in; signed in,
 * it offers Accept, which POSTs the token as the signed-in account. Only a provider-vouched sign-in of the invited
 * address is accepted (the usecase decides; a mismatch burns nothing).
 */
export default async function InvitePage() {
    const t = await getTranslations('collaboration.invite');
    const user = await getSessionUser();
    return (
        <AuthCard id="invite" title={t('title')}>
            <InviteRedeem signedIn={user !== null} />
        </AuthCard>
    );
}
