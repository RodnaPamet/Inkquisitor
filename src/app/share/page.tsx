import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SharedBook } from '@/components/collaboration/SharedBook';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('collaboration.shared');
    return { title: t('metaTitle'), robots: { index: false, follow: false, nocache: true }, referrer: 'no-referrer' };
}

/**
 * A read-only share link (Phase 7.3, D46). Public and signed out: the token is in the URL's fragment (`#t=…`), which
 * the server never sees in a URL and no referrer carries; the page POSTs it to `/api/share` and draws what comes back
 * — a book's bible entries and fields, or one map without its sticky notes. Nothing on it is a link into a workspace,
 * and nothing on it writes. Not indexed (`noindex`, and the route's `X-Robots-Tag`).
 */
export default function SharePage() {
    return (
        <ClientMessages namespaces={['canvas', 'collaboration.shared', 'game.maps.edge', 'game.maps.kinds', 'game.maps.preview']}>
            <main id="shared-book" className="mx-auto w-full max-w-4xl space-y-section px-6 py-page">
                <SharedBook />
            </main>
        </ClientMessages>
    );
}
