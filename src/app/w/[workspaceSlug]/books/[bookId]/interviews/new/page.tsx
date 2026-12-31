import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { InterviewSession } from '@/components/interview/InterviewSession';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { loadNewInterviewPage } from '@/app-layer/usecases/interview-pages';
import { APP_ROUTES } from '@/lib/app-routes';
import { orNotFound } from '@/lib/bible/page-data';
import { setupFromQuery } from '@/lib/interview/setup';
import { fieldLabelsFor, kindLabels } from '@/lib/interview/page-model';
import { requireBookForPage } from '@/app-layer/usecases/source-pages';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('interview.meta');
    return { title: t('new') };
}

/**
 * A new interview (Phase 2.4), started on this page with the setup the sheet
 * put in the query (`interviewSetupQuery`): the first round streams in here,
 * and the address becomes the session's own as soon as it exists. A query
 * that names no interview, or a viewer who may not run one (`bible.edit`), is
 * sent to the book's interviews.
 *
 * The page STARTS the interview by itself only when it was reached from this
 * site (`Sec-Fetch-Site: same-origin`: an in-app link, the setup sheet's
 * navigation). Reached any other way — a link on another site or in an email,
 * a typed or bookmarked address, a browser that names no fetch site — it shows
 * a Start button: a GET must never start a session and spend the author's
 * model budget and question allowance on somebody else's say (audit A-82).
 */
export default async function NewInterviewPage({
    params,
    searchParams,
}: {
    params: Promise<{ workspaceSlug: string; bookId: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const { workspaceSlug, bookId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit } = await bookEditAccess(ctx, bookId);
    // Asked first (12.1): which kinds an address may name is the project's medium's to say.
    const { medium } = await orNotFound(requireBookForPage(ctx, bookId));
    const parsed = setupFromQuery(await searchParams, medium);
    if (!parsed || !canEdit) redirect(APP_ROUTES.interviews(ctx.workspaceSlug, bookId));
    const { book, elements } = await orNotFound(loadNewInterviewPage(ctx, bookId, parsed.target));
    const autoStart = (await headers()).get('sec-fetch-site') === 'same-origin';
    return (
        <ClientMessages
            namespaces={[
                'ai',
                'billing',
                'collaboration.editorQuestions',
                'interview.card',
                'interview.errors',
                'interview.kinds',
                'interview.panel',
                'game.personas', 'interview.personas',
                'interview.scope',
                'interview.session',
                'interview.status',
                'interview.stop',
                'ui.recordStepper',
            ]}
        >
            <InterviewSession
                workspaceSlug={ctx.workspaceSlug}
                book={{ id: book.id, title: book.title }}
                canEdit
                elements={elements}
                fieldLabels={fieldLabelsFor(elements.map((e) => e.kind))}
                kindLabels={kindLabels()}
                initial={{ kind: 'start', target: parsed.target, setup: parsed.setup, autoStart }}
            />
        </ClientMessages>
    );
}
