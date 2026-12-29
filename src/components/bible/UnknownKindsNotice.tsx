'use client';

/**
 * The one line every reader shows when it left entries out (12.2): a release that does not know a kind of entry (a
 * later one wrote it, and this one runs beside it or after a rollback) never fails its page and never leaves the entry
 * out in silence. Nothing is drawn when nothing was left out. The words are `common.unknownKinds`, which every page
 * holds; the files written outside a page carry the same line (`unknownKindsLine`).
 */
import { useTranslations } from 'next-intl';

export function UnknownKindsNotice({ count }: { count: number }) {
    const t = useTranslations('common');
    if (count <= 0) return null;
    return (
        <p className="text-sm text-content-muted" data-testid="unknown-kinds">
            {t('unknownKinds', { count })}
        </p>
    );
}
