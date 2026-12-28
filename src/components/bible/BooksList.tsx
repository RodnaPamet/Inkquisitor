'use client';

/**
 * The workspace's books (Phase 1.2), on the lifted `<EntityListPage>`. A
 * row opens the book's home; an author who may edit gets the create button,
 * which opens `<CreateBookModal>`. Whether they may is the server's answer
 * (`bible.edit` on the page's context), passed in as `canEdit`.
 *
 * The list holds the most recently updated `BOOK_LIST_MAX` books and says so
 * when the workspace has more (`truncated`, Phase 1.H). The workspace's
 * OWNER (`canManageDeleted`, `books.delete`) also gets "Recently deleted",
 * where a deleted book can be restored for 30 days.
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Library, Plus, Trash2 } from 'lucide-react';
import { EntityListPage } from '@/components/layout/EntityListPage';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusBadge } from '@/components/ui/status-badge';
import { createColumns } from '@/components/ui/table';
import { formatDate } from '@inkquisitor/ui/lib/format-date';
import { APP_ROUTES } from '@/lib/app-routes';
import type { BookView } from '@/lib/bible/api-client';
import { GameBadge } from '@/components/game/GameBadge';
import { CreateBookModal } from './CreateBookModal';
import { PlanGate } from '@/components/billing/PlanGate';
import { planAllowing, planLimit } from '@/lib/billing/plans';
import type { PlanAccess } from '@/lib/billing/view';

export interface BooksListProps {
    workspaceSlug: string;
    books: BookView[];
    /** The workspace holds more live books than `books` (the most recently updated). */
    truncated?: boolean;
    canEdit: boolean;
    /** Phase 7.3 (D46): the series library is the workspace's; a collaborator is not offered it (`workspace.shared`). */
    canSeeSeries?: boolean;
    /** The viewer may see and restore deleted books (`books.delete`). */
    canManageDeleted?: boolean;
    /** Phase 7.1 (D43): the workspace's plan and its live books; past the plan's book limit, New book names the plan that allows more. */
    planAccess?: PlanAccess | null;
    liveBooks?: number;
    /** The 7.1 review (#97): the books read-only on the plan (past its book limit, not among the writable ones). */
    readOnlyIds?: readonly string[];
    /** 12.1 (D74): the deployment makes games (the GAME switch), so New book offers the choice. */
    canMakeGame?: boolean;
}

export function BooksList({ workspaceSlug, books, truncated = false, canEdit, canSeeSeries = true, canManageDeleted = false, planAccess = null, liveBooks = books.filter((b) => !b.sample).length, readOnlyIds = [], canMakeGame = false }: BooksListProps) {
    const readOnly = useMemo(() => new Set(readOnlyIds), [readOnlyIds]);
    const booksAllowed = planAccess ? planLimit(planAccess.plan, 'BOOKS') : null;
    const tSources = useTranslations('sources');
    const t = useTranslations('bible.books');
    const tStage = useTranslations('bible.stage');
    const tSample = useTranslations('onboarding.sample');
    const router = useRouter();
    const [creating, setCreating] = useState(false);

    const columns = useMemo(
        () =>
            createColumns<BookView>([
                {
                    id: 'title',
                    header: t('columns.title'),
                    cell: ({ row }) => (
                        <span className="inline-flex flex-wrap items-center gap-tight">
                            <Link href={APP_ROUTES.book(workspaceSlug, row.original.id)} className="font-medium text-content-emphasis hover:underline">
                                {row.original.title}
                            </Link>
                            <GameBadge medium={row.original.medium} />
                            {row.original.sample ? (
                                <StatusBadge variant="info" data-testid="sample-book-badge">
                                    {tSample('badge')}
                                </StatusBadge>
                            ) : null}
                            {readOnly.has(row.original.id) ? (
                                <StatusBadge variant="warning" data-testid="book-read-only-badge">
                                    {t('readOnlyOnPlan')}
                                </StatusBadge>
                            ) : null}
                        </span>
                    ),
                },
                { id: 'stage', header: t('columns.stage'), cell: ({ row }) => <StatusBadge variant="neutral">{tStage(row.original.stage)}</StatusBadge> },
                { id: 'genre', header: t('columns.genre'), cell: ({ row }) => row.original.genre ?? '—' },
                { id: 'updated', header: t('columns.updated'), cell: ({ row }) => formatDate(row.original.updatedAt) },
            ]),
        [t, tStage, workspaceSlug, readOnly],
    );

    const actions = (
            <div className="flex flex-wrap items-center gap-tight">
                {canSeeSeries ? (
                    <Link href={APP_ROUTES.series(workspaceSlug)} className={buttonVariants({ variant: 'secondary' })} id="series-library-link">
                        <Library className="size-4" aria-hidden="true" />
                        {tSources('seriesTitle')}
                    </Link>
                ) : null}
                {canManageDeleted ? (
                    <Link href={APP_ROUTES.deletedBooks(workspaceSlug)} className={buttonVariants({ variant: 'secondary' })} id="deleted-books-link">
                        <Trash2 className="size-4" aria-hidden="true" />
                        {t('recentlyDeleted')}
                    </Link>
                ) : null}
                {canEdit ? (
                    <Button variant="primary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setCreating(true)} id="create-book">
                        {t('create')}
                    </Button>
                ) : null}
                {canEdit && planAccess && booksAllowed !== null && liveBooks >= booksAllowed ? (
                    <PlanGate plan={planAllowing('BOOKS', liveBooks + 1)} workspaceSlug={workspaceSlug} canManageBilling={planAccess.canManageBilling} id="create-book-plan" />
                ) : null}
            </div>
        );

    return (
        <EntityListPage<BookView>
            header={{
                title: t('title'),
                description: truncated
                    ? t('truncated', { count: books.length })
                    : books.length === 1
                      ? t('countOne')
                      : books.length > 1
                        ? t('count', { count: books.length })
                        : t('description'),
                actions,
            }}
            table={{
                data: books,
                columns,
                getRowId: (b) => b.id,
                onRowClick: (row) => router.push(APP_ROUTES.book(workspaceSlug, row.original.id)),
                selectionEnabled: false,
                emptyState: <EmptyState icon={Library} title={t('empty')} description={canEdit ? t('emptyHint') : undefined} />,
                resourceName: (plural) => (plural ? t('resourcePlural') : t('resourceSingular')),
                'data-testid': 'books-table',
            }}
        >
            {canEdit ? <CreateBookModal open={creating} setOpen={setCreating} workspaceSlug={workspaceSlug} canMakeGame={canMakeGame} /> : null}
        </EntityListPage>
    );
}
