import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { InterviewSession } from '@/components/interview/InterviewSession';
import { getWorkspacePageCtx } from '@/app-layer/context';
import { loadInterviewPage } from '@/app-layer/usecases/interview-pages';
import { orNotFound } from '@/lib/bible/page-data';
import { fieldLabelsFor, kindLabels } from '@/lib/interview/page-model';
import { bookEditAccess } from '@/app-layer/usecases/book-writability';
import { listEditorQuestions } from '@/app-layer/usecases/editor-questions';
import { EditorQuestionsPanel } from '@/components/collaboration/EditorQuestionsPanel';
import { fieldDefsFor } from '@/lib/bible/ui-model';
import { ClientMessages } from '@/lib/i18n/client-messages';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('interview.meta');
    return { title: t('session') };
}

/**
 * One interview (Phase 2.4), as stored: resume it where it was left. An
 * interview the book does not hold is a 404. `canEdit` is `bible.edit`; a
 * reader sees the questions and answers as text.
 */
export default async function InterviewPage({ params }: { params: Promise<{ workspaceSlug: string; bookId: string; sessionId: string }> }) {
    const { workspaceSlug, bookId, sessionId } = await params;
    const { ctx } = await getWorkspacePageCtx(workspaceSlug);
    const { canEdit } = await bookEditAccess(ctx, bookId);
    const { book, interview, elements, reconcileAttention } = await orNotFound(loadInterviewPage(ctx, bookId, sessionId));
    // Phase 7.3 (D46): editor questions, for the author (who answers them) and a collaborator who may ask.
    const showQueue = ctx.permissions.bible.edit || ctx.permissions.interview.ask;
    const queue = showQueue ? await orNotFound(listEditorQuestions(ctx, bookId, sessionId)) : null;
    const fieldDefsByKind = new Map(elements.map((e) => [e.kind, fieldDefsFor(e.kind)] as const));
    const askable = elements
        .filter((e) => !e.relation && !e.pending)
        .map((e) => ({ id: e.id, name: e.name, fields: (fieldDefsByKind.get(e.kind) ?? []).map((f) => ({ key: f.key, label: f.label })) }));
    const session = (
        <InterviewSession
            key={interview.session.id}
            workspaceSlug={ctx.workspaceSlug}
            book={{ id: book.id, title: book.title }}
            canEdit={canEdit}
            elements={elements}
            fieldLabels={fieldLabelsFor(elements.map((e) => e.kind))}
            kindLabels={kindLabels()}
            initial={{ kind: 'existing', interview }}
            reconcileAttention={reconcileAttention}
        />
    );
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
                'ui.combobox',
                'ui.recordStepper',
            ]}
        >
            {queue ? (
                <div className="space-y-section">
                    {session}
                    <EditorQuestionsPanel
                        workspaceSlug={ctx.workspaceSlug}
                        bookId={book.id}
                        sessionId={interview.session.id}
                        elements={askable}
                        canAsk={ctx.permissions.interview.ask && interview.session.status !== 'COMPLETED' && interview.session.status !== 'STOPPED'}
                        initial={queue.questions}
                        waitingAfterEnd={queue.waitingAfterEnd}
                        scope={queue.scope}
                    />
                </div>
            ) : (
                session
            )}
        </ClientMessages>
    );
}
