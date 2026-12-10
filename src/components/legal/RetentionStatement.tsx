/**
 * What the model provider does with an author's text, as THIS deployment is configured (Phase 7.4, D5): the
 * statement is chosen by `providerRetentionStatement` from the environment, never written into a page, so a page
 * rendered during the closed beta never claims zero data retention.
 */
import { useTranslations } from 'next-intl';
import { RETENTION_STATEMENT_KEY, type ProviderRetentionStatement } from '@/lib/legal/retention';

export function RetentionStatement({ statement }: { statement: ProviderRetentionStatement }) {
    const t = useTranslations('legal.retention');
    return (
        <div className="rounded-md border border-border-subtle bg-bg-muted p-4" data-testid="retention-statement" data-statement={statement}>
            <p className="text-sm font-medium text-content-emphasis">{t('heading')}</p>
            <p className="mt-tight text-sm text-content-default">{t(RETENTION_STATEMENT_KEY[statement])}</p>
        </div>
    );
}
