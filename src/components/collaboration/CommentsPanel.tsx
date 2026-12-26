'use client';

/**
 * A subject's comment threads (Phase 7.3, D46): an element's, a scene's or a proposed change's. Reads the threads
 * (newest activity first, bounded), and — for a viewer who may write — starts one, replies, edits one's own comment,
 * deletes a comment the server says the viewer may (`canDelete`: one's own, or anyone's for the workspace's OWNER;
 * through the undo toast), and resolves or reopens a thread when the viewer may. Comments are plain text rendered as
 * React text; they are never shown to a model. What the viewer may do comes from the page (`canWrite`, `canResolve`)
 * and from each comment (`canDelete`), never from a role read here.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { StatusBadge } from '@/components/ui/status-badge';
import { useToastWithUndo } from '@/components/ui/hooks';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { bibleFetch, reasonOf } from '@/lib/bible/api-client';
import { COLLAB_API, type ThreadView } from '@/lib/collaboration/api-client';
import { COMMENT_BODY_MAX, COMMENTS_PER_THREAD_MAX, type CommentSubjectType } from '@/lib/collaboration/vocabulary';

/** The refusals a comment write is worded from (`collaboration.comments.reasons`); any other is "did not save". */
const KNOWN_REASONS = ['COMMENT_EMPTY', 'COMMENT_TOO_LONG', 'THREAD_FULL', 'BOOK_THREADS_FULL', 'BOOK_READ_ONLY_ON_PLAN', 'SAMPLE_BOOK_READ_ONLY'];

/** A comment write's refusal in words, from its reason (never the server's sentence). */
export function useCommentRefusal(): (err: unknown) => string {
    const t = useTranslations('collaboration.comments');
    return (err: unknown) => {
        const reason = reasonOf(err);
        return reason && KNOWN_REASONS.includes(reason) ? t(`reasons.${reason}`) : t('failed');
    };
}

export interface CommentsPanelProps {
    workspaceSlug: string;
    bookId: string;
    subject: { type: CommentSubjectType; id: string };
    canWrite: boolean;
    canResolve: boolean;
    /** Threads already read on the server, or undefined to read them here. */
    initial?: { threads: ThreadView[]; truncated: boolean };
}

export function CommentsPanel({ workspaceSlug, bookId, subject, canWrite, canResolve, initial }: CommentsPanelProps) {
    const t = useTranslations('collaboration.comments');
    const tCollab = useTranslations('collaboration');
    const triggerUndo = useToastWithUndo();
    const [threads, setThreads] = useState<ThreadView[] | null>(initial?.threads ?? null);
    const [truncated, setTruncated] = useState(initial?.truncated ?? false);
    const [draft, setDraft] = useState('');
    const [busy, setBusy] = useState(false);
    const [hidden, setHidden] = useState<Set<string>>(new Set());
    const url = COLLAB_API.comments(workspaceSlug, bookId, subject);
    const wordError = useCommentRefusal();

    const reload = useCallback(async () => {
        const r = await bibleFetch<{ threads: ThreadView[]; truncated: boolean }>(url);
        setThreads(r.threads);
        setTruncated(r.truncated);
    }, [url]);

    useEffect(() => {
        if (initial) return;
        let live = true;
        bibleFetch<{ threads: ThreadView[]; truncated: boolean }>(url)
            .then((r) => {
                if (!live) return;
                setThreads(r.threads);
                setTruncated(r.truncated);
            })
            .catch(() => {
                if (live) setThreads([]);
            });
        return () => {
            live = false;
        };
    }, [initial, url]);

    async function start() {
        setBusy(true);
        try {
            await bibleFetch(url, { method: 'POST', body: { subject, body: draft } });
            setDraft('');
            await reload();
        } catch (err) {
            toast.error(wordError(err));
        }
        setBusy(false);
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

    const shown = (threads ?? []).map((th) => ({ ...th, comments: th.comments.filter((c) => !hidden.has(c.id)) })).filter((th) => th.comments.length > 0);

    return (
        <section className="space-y-default" aria-labelledby={`comments-${subject.id}`} data-testid="comments-panel">
            <h2 id={`comments-${subject.id}`} className="text-sm font-semibold text-content-emphasis">
                {t('title')}
            </h2>
            {threads === null ? null : shown.length === 0 ? <p className="text-sm text-content-muted">{t('none')}</p> : null}
            <ul className="space-y-default">
                {shown.map((th) => (
                    <li key={th.id}>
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
                    </li>
                ))}
            </ul>
            {truncated ? <p className="text-xs text-content-muted">{t('truncated')}</p> : null}
            {canWrite ? (
                <div className="space-y-tight">
                    <label htmlFor={`comment-new-${subject.id}`} className="text-xs font-medium text-content-muted">
                        {t('start')}
                    </label>
                    <Textarea id={`comment-new-${subject.id}`} value={draft} rows={3} maxLength={COMMENT_BODY_MAX} placeholder={t('placeholder')} onChange={(e) => setDraft(e.target.value)} />
                    <Button size="sm" variant="primary" disabled={busy || draft.trim() === ''} onClick={() => void start()} id={`comment-post-${subject.id}`}>
                        {t('post')}
                    </Button>
                </div>
            ) : null}
        </section>
    );
}

interface ThreadCardProps {
    thread: ThreadView;
    canWrite: boolean;
    canResolve: boolean;
    busy: boolean;
    onReply: (body: string) => Promise<boolean>;
    onResolve: (resolved: boolean) => Promise<boolean>;
    onEdit: (commentId: string, body: string) => Promise<boolean>;
    onDelete: (commentId: string) => void;
}

export function ThreadCard({ thread, canWrite, canResolve, busy, onReply, onResolve, onEdit, onDelete }: ThreadCardProps) {
    const t = useTranslations('collaboration.comments');
    const [reply, setReply] = useState('');
    const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
    // A thread at its cap takes no reply (the server refuses one, THREAD_FULL): say so in place of the reply box.
    const full = thread.commentCount >= COMMENTS_PER_THREAD_MAX;
    return (
        <article className="space-y-tight rounded-md border border-border-subtle p-3" data-testid={`thread-${thread.id}`} data-resolved={thread.resolved ? 'true' : undefined}>
            {thread.resolved ? <StatusBadge variant="neutral">{t('resolved')}</StatusBadge> : null}
            {/* The comments left out are the thread's oldest, so the notice stands where they would. */}
            {thread.truncated ? <p className="text-xs text-content-muted">{t('truncated')}</p> : null}
            <ol className="space-y-tight">
                {thread.comments.map((c) => (
                    <li key={c.id} className="space-y-tight" data-testid={`comment-${c.id}`}>
                        <p className="text-xs text-content-muted">
                            <span className="font-medium text-content-default">{c.mine ? t('you') : (c.authorName ?? t('someone'))}</span> · {formatDateTime(c.createdAt)}
                            {c.edited ? ` · ${t('edited')}` : ''}
                        </p>
                        {editing?.id === c.id ? (
                            <div className="space-y-tight">
                                <Textarea aria-label={t('edit')} value={editing.body} rows={3} maxLength={COMMENT_BODY_MAX} onChange={(e) => setEditing({ id: c.id, body: e.target.value })} />
                                <div className="flex gap-tight">
                                    <Button
                                        size="sm"
                                        variant="primary"
                                        disabled={busy || editing.body.trim() === ''}
                                        onClick={() => void onEdit(c.id, editing.body).then((ok) => ok && setEditing(null))}
                                    >
                                        {t('save')}
                                    </Button>
                                    <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                                        {t('cancel')}
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <p className="whitespace-pre-wrap text-sm text-content-default">{c.body}</p>
                        )}
                        {/* Edit is the writer's alone; Delete is offered where the server says (`canDelete`). */}
                        {canWrite && (c.mine || c.canDelete) && editing?.id !== c.id ? (
                            <div className="flex gap-tight">
                                {c.mine ? (
                                    <Button size="sm" variant="secondary" onClick={() => setEditing({ id: c.id, body: c.body })}>
                                        {t('edit')}
                                    </Button>
                                ) : null}
                                {c.canDelete ? (
                                    <Button size="sm" variant="secondary" onClick={() => onDelete(c.id)}>
                                        {t('delete')}
                                    </Button>
                                ) : null}
                            </div>
                        ) : null}
                    </li>
                ))}
            </ol>
            <div className="flex flex-wrap items-end gap-tight">
                {canWrite && full ? <p className="text-xs text-content-muted">{t('full')}</p> : null}
                {canWrite && !full ? (
                    <>
                        <Textarea aria-label={t('reply')} value={reply} rows={2} maxLength={COMMENT_BODY_MAX} placeholder={t('placeholder')} onChange={(e) => setReply(e.target.value)} />
                        <Button size="sm" variant="secondary" disabled={busy || reply.trim() === ''} onClick={() => void onReply(reply).then((ok) => ok && setReply(''))}>
                            {t('reply')}
                        </Button>
                    </>
                ) : null}
                {canResolve ? (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void onResolve(!thread.resolved)}>
                        {thread.resolved ? t('reopen') : t('resolve')}
                    </Button>
                ) : null}
            </div>
        </article>
    );
}
