/**
 * One public page — the privacy policy, the terms, the AI-use statement or the sub-processor list (Phase 7.4) —
 * rendered from its spec (`LEGAL_DOCUMENTS`, `src/lib/legal/documents.ts`) and the catalogue's words
 * (`legal.<page>`), with the values the sentences name (`legalValues`) and the slots its sections carry. Signed out,
 * server-rendered, no client state.
 *
 * While `LEGAL_PAGES_DRAFT` is true every page opens with the draft marker; the owner turns it off once counsel has
 * reviewed the pages, and the launch checklist's `public-pages` gate refuses while it is on.
 */
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { PRODUCT_NAME } from '@/lib/product';
import { LEGAL_DOCUMENTS, LEGAL_PATHS, type LegalPage, type LegalSection } from '@/lib/legal/documents';
import { LEGAL_PAGES_DRAFT } from '@/lib/legal/status';
import type { ProviderRetentionStatement } from '@/lib/legal/retention';
import { PublicFooter } from './PublicFooter';
import { RetentionStatement } from './RetentionStatement';
import { SubProcessorTable } from './SubProcessorTable';
import { isPrivacyLink } from '@/lib/legal/sub-processors';

const range = (n = 0) => Array.from({ length: n }, (_, i) => i + 1);

export interface LegalDocumentProps {
    page: LegalPage;
    values: Record<string, string | number>;
    retention: ProviderRetentionStatement;
    /** Whether the draft marker shows: `LEGAL_PAGES_DRAFT` unless a test says otherwise. */
    draft?: boolean;
}

export function LegalDocument({ page, values, retention, draft = LEGAL_PAGES_DRAFT }: LegalDocumentProps) {
    const t = useTranslations(`legal.${page}`);
    const tl = useTranslations('legal');
    const section = (s: LegalSection) => {
        const key = (k: string) => t(`sections.${s.id}.${k}`, values);
        return (
            <section key={s.id} aria-labelledby={`${page}-${s.id}`} className="space-y-tight">
                <h2 id={`${page}-${s.id}`} className="text-lg font-semibold text-content-emphasis">
                    {key('title')}
                </h2>
                {range(s.paragraphs).map((i) => (
                    <p key={`p${i}`}>{key(`p${i}`)}</p>
                ))}
                {s.items ? (
                    <ul className="list-disc space-y-tight pl-5">
                        {range(s.items).map((i) => (
                            <li key={`i${i}`}>{key(`i${i}`)}</li>
                        ))}
                    </ul>
                ) : null}
                {range(s.after).map((i) => (
                    <p key={`q${i}`}>{key(`q${i}`)}</p>
                ))}
                {s.slot === 'retention' ? <RetentionStatement statement={retention} /> : null}
                {s.slot === 'subProcessors' ? <SubProcessorTable /> : null}
                {s.external?.length ? (
                    <ul className="space-y-tight">
                        {s.external.map((name) => {
                            const url = key(`external.${name}.url`);
                            const label = key(`external.${name}.label`);
                            return (
                                <li key={name}>
                                    {isPrivacyLink(url) ? (
                                        <a href={url} className="font-medium text-content-emphasis underline" rel="noopener noreferrer">
                                            {label}
                                        </a>
                                    ) : (
                                        label
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                ) : null}
                {s.links?.length ? (
                    <ul className="space-y-tight">
                        {s.links.map((to) => (
                            <li key={to}>
                                <Link href={LEGAL_PATHS[to]} className="font-medium text-content-emphasis underline">
                                    {tl(`links.${to}`)}
                                </Link>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </section>
        );
    };
    return (
        <main id={`legal-${page}`} className="mx-auto w-full max-w-3xl space-y-section px-6 py-page">
            <header className="space-y-default">
                <Link href="/" className="text-sm font-semibold text-content-emphasis">
                    {PRODUCT_NAME}
                </Link>
                <h1 className="text-3xl font-bold tracking-tight text-content-emphasis">{t('title')}</h1>
                <p className="text-sm text-content-muted">{tl('updated', values)}</p>
                {draft ? (
                    <p role="note" id="legal-draft-marker" className="rounded-md border border-border-emphasis bg-bg-muted p-4 text-sm font-medium text-content-emphasis">
                        {tl('draftBanner')}
                    </p>
                ) : null}
                <p className="text-content-default">{t('intro')}</p>
                <p className="text-sm text-content-muted">{tl('operatorLine', values)}</p>
            </header>
            <div className="space-y-section text-content-default">{LEGAL_DOCUMENTS[page].map(section)}</div>
            <PublicFooter className="border-t border-border-subtle pt-default" />
        </main>
    );
}
