'use client';

/**
 * A book's comment threads, newest activity first (Phase 7.3, D46): each with what it is about and, for an element or a
 * scene, a link to it, where the thread can be answered beside its subject. A thread is resolved or reopened here.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { useToastWithUndo } from '@/components/ui/hooks';
import { StatusBadge } from '@/components/ui/status-badge';
import { bibleFetch } from '@/lib/bible/api-client';
import { APP_ROUTES } from '@/lib/app-routes';
import { COLLAB_API, type ThreadView } from '@/lib/collaboration/api-client';
import { ThreadCard, useCommentRefusal } from './CommentsPanel';

export interface BookCommentsProps {
    workspaceSlug: string;
    bookId: string;
    initial: { threads: ThreadView[]; truncated: boolean };
    canWrite: boolean;
    canResolve: boolean;
}

export function BookComments({ workspaceSlug, bookId, initial, canWrite, canResolve }: BookCommentsProps) {
    const t = useTranslations('collaboration.comments');
    const [view, setView] = useState(initial);
    const [busy, setBusy] = useState(false);
    const tCollab = useTranslations('collaboration');
    const triggerUndo = useToastWithUndo();
    const wordError = useCommentRefusal();
    const reload = async () => setView(await bibleFetch<{ threads: ThreadView[]; truncated: boolean }>(COLLAB_API.comments(workspaceSlug, bookId)));

    // A comment being deleted is hidden while its undo toast is open, and shown again on undo or a refusal (as the
    // subject's panel does): the OWNER's deletion of somebody else's comment from this page included.
    const [hidden, setHidden] = useState<Set<string>>(new Set());

    function remove(commentId: string) {
        setHidden((h) => new Set(h).add(commentId));
        const unhide = () => setHidden((h) => new Set([...h].filter((x) => x !== commentId)));
        triggerUndo({
            message: t('deleted'),
            undoMessage: tCollab('undo'),
            action: () => bibleFetch(COLLAB_API.comment(workspaceSlug, bookId, commentId), { method: 'DELETE' }),
            undoAction: unhide,
            onCommit: () => void reload().then(unhide, unhide),
            onError: (err: unknown) => {
                unhide();
                toast.error(wordError(err));
            },
        });
    }

    async function act(run: () => Promise<unknown>): Promise<boolean> {
        setBusy(true);
        let ok = false;
        try {
            await run();
            ok = true;
            await reload();
        } catch (err) {
            if (!ok) toast.error(wordError(err));
        }
        setBusy(false);
        return ok;
    }

    const hrefOf = (th: ThreadView) =>
        th.subject.type === 'ELEMENT' ? APP_ROUTES.bibleElement(workspaceSlug, bookId, th.subject.id) : th.subject.type === 'SCENE' ? APP_ROUTES.scene(workspaceSlug, bookId, th.subject.id) : null;

    const shown = view.threads.map((th) => ({ ...th, comments: th.comments.filter((c) => !hidden.has(c.id)) })).filter((th) => th.comments.length > 0);
    if (shown.length === 0) return <p className="text-sm text-content-muted">{t('noneOnBook')}</p>;
    return (
        <div className="space-y-default">
            {shown.map((th) => {
                const href = hrefOf(th);
                return (
                    <Card key={th.id} className="space-y-tight p-4">
                        <div className="flex flex-wrap items-center gap-tight">
                            <StatusBadge variant="neutral">{t(`subject.${th.subject.type}`)}</StatusBadge>
                            <span className="text-xs text-content-muted">{t('count', { count: th.commentCount })}</span>
                            {href ? (
                                <Link href={href} className="text-xs font-medium text-content-brand underline-offset-2 hover:underline">
                                    {t('open')}
                                </Link>
                            ) : null}
                        </div>
                        <ThreadCard
                            thread={th}
                            canWrite={canWrite}
                            canResolve={canResolve}
                            busy={busy}
                            onReply={(body) => act(() => bibleFetch(COLLAB_API.thread(workspaceSlug, bookId, th.id), { method: 'POST', body: { body } }))}
                            onResolve={(resolved) => act(() => bibleFetch(COLLAB_API.thread(workspaceSlug, bookId, th.id), { method: 'PATCH', body: { resolved } }))}
                            onEdit={(commentId, body) => act(() => bibleFetch(COLLAB_API.comment(workspaceSlug, bookId, commentId), { method: 'PATCH', body: { body } }))}
                            onDelete={remove}
                        />
                    </Card>
                );
            })}
            {view.truncated ? <p className="text-xs text-content-muted">{t('truncated')}</p> : null}
        </div>
    );
}
