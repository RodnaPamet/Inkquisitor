/**
 * The links every signed-out page carries (Phase 7.4): the privacy policy, the terms, the sub-processor list, the
 * AI-use statement and the help site. Rendered by the landing page, the sign-in pages (`AuthCard`) and the four public
 * pages themselves. A plain component (no state): it renders on the server and on the client alike.
 */
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { LEGAL_PATHS } from '@/lib/legal/documents';
import { HELP_SITE_URL } from '@/lib/legal/operator';

export const FOOTER_LINKS = ['privacy', 'terms', 'subProcessors', 'aiUse'] as const;

export function PublicFooter({ className = '' }: { className?: string }) {
    const t = useTranslations('legal.footer');
    return (
        <footer className={`text-sm text-content-muted ${className}`} id="public-footer">
            <nav aria-label={t('label')}>
                <ul className="flex flex-wrap gap-x-default gap-y-tight">
                    {FOOTER_LINKS.map((page) => (
                        <li key={page}>
                            <Link href={LEGAL_PATHS[page]} className="underline hover:text-content-emphasis" id={`footer-${page}`}>
                                {t(page)}
                            </Link>
                        </li>
                    ))}
                    <li>
                        <a href={HELP_SITE_URL} className="underline hover:text-content-emphasis" id="footer-help" rel="noopener">
                            {t('help')}
                        </a>
                    </li>
                </ul>
            </nav>
        </footer>
    );
}
