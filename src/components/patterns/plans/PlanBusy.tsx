'use client';

/**
 * A plan whose check could not run on this request: the process already runs as many checks as it may (429
 * PATTERN_CHECK_BUSY). Said in words, with a way to try again; nothing is retried by itself.
 */
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { APP_ROUTES } from '@/lib/app-routes';

export function PlanBusy({ workspaceSlug, book }: { workspaceSlug: string; book: { id: string; title: string } }) {
    const t = useTranslations('patterns.plans');
    const router = useRouter();
    return (
        <div className="space-y-section" data-testid="plan-busy">
            <PageHeader
                breadcrumbs={[
                    { label: t('breadcrumbBooks'), href: APP_ROUTES.books(workspaceSlug) },
                    { label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) },
                    { label: t('title'), href: APP_ROUTES.bookPatterns(workspaceSlug, book.id) },
                ]}
                title={t('title')}
            />
            <Card className="flex flex-wrap items-center justify-between gap-default p-4" role="status">
                <p className="text-sm text-content-default">{t('busy')}</p>
                <Button variant="primary" onClick={() => router.refresh()} id="plan-retry">
                    {t('retry')}
                </Button>
            </Card>
        </div>
    );
}
