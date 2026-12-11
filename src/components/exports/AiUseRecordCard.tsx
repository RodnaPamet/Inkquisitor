'use client';

/**
 * The book's AI-use record on its Exports page (Phase 7.4): one Markdown file counting what the product did for the
 * book and where every saved change came from, with no text of the book, for the author to show a publisher. Built on
 * request and downloaded at once (nothing is stored), through `bibleDownload`, so a refusal is shown, never saved.
 * The book's title goes in only when the author ticks "Include the book's title" (owner decision 2026-12-10; off
 * by default, and not remembered: every download asks again).
 */
import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { BIBLE_API, bibleDownload } from '@/lib/bible/api-client';
import { LEGAL_PATHS } from '@/lib/legal/paths';

export function AiUseRecordCard({ workspaceSlug, bookId }: { workspaceSlug: string; bookId: string }) {
    const t = useTranslations('exports.aiUseRecord');
    const [busy, setBusy] = useState(false);
    const [includeTitle, setIncludeTitle] = useState(false);
    async function download() {
        setBusy(true);
        try {
            await bibleDownload(BIBLE_API.exportAiUse(workspaceSlug, bookId, includeTitle), 'ai-use-record.md');
        } catch {
            toast.error(t('failed'));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Card className="space-y-tight p-default" aria-labelledby="exports-ai-use-title" id="exports-ai-use">
            <h2 id="exports-ai-use-title" className="text-base font-semibold text-content-emphasis">
                {t('title')}
            </h2>
            <p className="text-sm text-content-muted">{t('help')}</p>
            <p className="text-sm text-content-muted">
                <Link href={LEGAL_PATHS.aiUse} className="underline" id="exports-ai-use-statement">
                    {t('statement')}
                </Link>
            </p>
            <div className="flex items-start gap-tight">
                <Checkbox id="exports-ai-use-title-opt-in" checked={includeTitle} disabled={busy} onCheckedChange={(v) => setIncludeTitle(v === true)} aria-describedby="exports-ai-use-title-help" />
                <div>
                    <label htmlFor="exports-ai-use-title-opt-in" className="text-sm text-content-emphasis">
                        {t('includeTitle')}
                    </label>
                    <p id="exports-ai-use-title-help" className="text-sm text-content-muted">
                        {t('includeTitleHelp')}
                    </p>
                </div>
            </div>
            <div>
                <Button variant="secondary" icon={<Download className="size-4" aria-hidden="true" />} loading={busy} onClick={() => void download()} id="exports-ai-use-download">
                    {t('download')}
                </Button>
            </div>
        </Card>
    );
}
