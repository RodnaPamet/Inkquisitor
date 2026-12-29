/**
 * What the four public pages share (Phase 7.4): the values their sentences name and the model provider's retention,
 * both read from this deployment's configuration on every request (the pages are dynamic: a retention mode changed in
 * the environment is what the next request says).
 */
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { env } from '@/env';
import { wholeEnvironment } from '@/lib/edition';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { retentionDays } from '@/lib/ai/call-log-retention';
import { legalValues, type LegalPage } from '@/lib/legal/documents';
import { providerRetentionStatement } from '@/lib/legal/retention';

export async function legalMetadata(page: LegalPage): Promise<Metadata> {
    const t = await getTranslations(`legal.${page}`);
    return { title: t('metaTitle') };
}

export function LegalPageView({ page }: { page: LegalPage }) {
    return <LegalDocument page={page} values={legalValues(retentionDays(env.AI_CALL_LOG_RETENTION_DAYS))} retention={providerRetentionStatement(wholeEnvironment(env))} />;
}
