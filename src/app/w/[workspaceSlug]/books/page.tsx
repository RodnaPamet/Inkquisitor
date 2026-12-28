import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { BooksList } from '@/components/bible/BooksList';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { loadBooksPage } from '@/app-layer/usecases/bible-pages';
import { getPlanAccess } from '@/app-layer/usecases/billing';
import { readOnlyBookIds } from '@/app-layer/usecases/book-writability';
import { env } from '@/env';
import { gameSwitchOn } from '@/lib/game/switch';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('bible.meta');
    return { title: t('books') };
}

/**
 * The workspace's books (Phase 1.2). Read on the server through the 1.1
 * usecase; whether the viewer may create one is their permission set's
 * `bible.edit`, never a role name read in the browser.
 */
export default async function BooksPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
    const { workspaceSlug } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { books, truncated } = await loadBooksPage(ctx);
    const planAccess = ctx.permissions.bible.edit ? await getPlanAccess(ctx) : null;
    const readOnlyIds = [...(await readOnlyBookIds(ctx))];
    return (
        <ClientMessages
            namespaces={[
                'bible.books',
                'bible.createBook',
                'bible.errors',
                'bible.stage',
                'billing',
                'game.create',
                'game.project',
                'onboarding.sample',
                'sources',
            ]}
        >
            <BooksList
                workspaceSlug={ctx.workspaceSlug}
                books={books}
                truncated={truncated}
                canEdit={ctx.permissions.books.create}
                canSeeSeries={ctx.permissions.series.view}
                canManageDeleted={ctx.permissions.books.delete}
                planAccess={planAccess}
                readOnlyIds={readOnlyIds}
                canMakeGame={gameSwitchOn(env.GAME)}
            />
        </ClientMessages>
    );
}
