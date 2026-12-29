'use client';

/**
 * The page of an entry of a kind this version does not know (12.2): the way back to its book and the one line that
 * says what was left out. Nothing of the entry is shown, since what its fields mean is its template's to say.
 */
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { APP_ROUTES } from '@/lib/app-routes';
import { UnknownKindsNotice } from './UnknownKindsNotice';

export function UnknownElement({ workspaceSlug, book, title, booksLabel }: { workspaceSlug: string; book: { id: string; title: string }; title: string; booksLabel: string }) {
    return (
        <DashboardLayout
            data-testid="unknown-element"
            header={{
                breadcrumbs: [{ label: booksLabel, href: APP_ROUTES.books(workspaceSlug) }, { label: book.title, href: APP_ROUTES.book(workspaceSlug, book.id) }, { label: title }],
                title,
            }}
        >
            <UnknownKindsNotice count={1} />
        </DashboardLayout>
    );
}
