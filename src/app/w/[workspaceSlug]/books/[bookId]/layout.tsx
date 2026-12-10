import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { bookInScope } from '@/app-layer/policies/book-scope.policy';
import { bookReadOnlyNotice } from '@/app-layer/usecases/book-writability';
import { APP_ROUTES } from '@/lib/app-routes';

export const dynamic = 'force-dynamic';

/**
 * Every page of one book (the 7.1 review, #97). When the workspace holds more books than its plan allows and this book
 * is not among the writable ones, every page of it says so plainly, above the page: the book can be read, searched,
 * exported and deleted, nothing else. The OWNER is sent to the Plan and billing page to choose which books stay
 * writable; anyone else is told who can. Each page also hands its editor `canEdit` false (`bookEditAccess`), and the
 * server refuses every write whatever a page shows (403 BOOK_READ_ONLY_ON_PLAN).
 *
 * THE SAMPLE BOOK (owner decision 2026-12-10, D44) is read-only for everyone on every plan, with its own sentence: it
 * can be read, searched, exported and deleted whole, and nothing in it changed (403 SAMPLE_BOOK_READ_ONLY).
 *
 * A COLLABORATOR (Phase 7.3, D46) opens only the books its membership was granted: any other is a 404 here, as it is
 * at every usecase and route.
 */
export default async function BookLayout({ children, params }: { children: ReactNode; params: Promise<{ workspaceSlug: string; bookId: string }> }) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    // Phase 7.3 (D46): a collaborator opens only the books it was granted; every usecase refuses the rest too.
    if (!bookInScope(ctx, bookId)) notFound();
    const notice = await bookReadOnlyNotice(ctx, bookId);
    if (!notice) return children;
    if (notice.sample) {
        const tSample = await getTranslations('onboarding.sample');
        return (
            <>
                <div role="status" id="sample-book-read-only-notice" className="mb-default rounded-md border border-border-default bg-bg-subtle px-default py-compact text-sm text-content-default">
                    <p className="font-medium">{tSample('readOnlyTitle')}</p>
                    <p>{tSample('readOnlyBody')}</p>
                </div>
                {children}
            </>
        );
    }
    const t = await getTranslations('billing');
    const plan = t(`planName.${notice.plan}`);
    const unlockedBy = t(`planName.${notice.unlockedBy}`);
    return (
        <>
            <div role="status" id="book-read-only-notice" className="mb-default rounded-md border border-border-default bg-bg-warning px-default py-compact text-sm text-content-warning">
                <p className="font-medium">{t('readOnly.title')}</p>
                <p>{t('readOnly.body', { plan, allows: notice.allows, current: notice.current, unlockedBy })}</p>
                {ctx.permissions.workspace.billing ? (
                    <p>
                        <Link href={APP_ROUTES.billing(ctx.workspaceSlug)} className="font-medium underline">
                            {t('readOnly.choose')}
                        </Link>
                    </p>
                ) : (
                    <p>{t('readOnly.askOwner')}</p>
                )}
            </div>
            {children}
        </>
    );
}
