'use client';

/**
 * The notification bell (issue #110; owner decisions 2026-12-18): the top bar's unread count and the list behind it.
 *
 * POLL, NEVER PUSH: the count is asked when the bell mounts, when the page changes and when the tab is shown again, at
 * most once every `UNREAD_POLL_MIN_INTERVAL_MS`, and never while the tab is hidden. The list is read when the bell is
 * opened. Opening a notification marks it read; "Mark all read" marks every one. A failed read leaves the bell as it
 * was (a count it could not read is not shown as zero).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { formatDateTime } from '@inkquisitor/ui/lib/format-date';
import { Popover } from '@/components/ui/popover';
import { HIT_AREA_CLASS } from '@/components/ui/hit-area';
import { NAV_BAR_SLOT_PRESS } from '@/components/layout/nav-bar';
import { notificationsApi } from '@/lib/notifications/api-client';
import { UNREAD_COUNT_CAP, UNREAD_POLL_MIN_INTERVAL_MS, type NotificationView } from '@/lib/notifications/vocabulary';

const BELL_BUTTON_CLASS = `relative inline-flex h-[22px] w-[22px] pointer-coarse:min-h-11 pointer-coarse:min-w-11 items-center justify-center rounded-md text-content-muted transition-colors duration-150 ease-out hover:text-content-emphasis focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-bg-page ${NAV_BAR_SLOT_PRESS} ${HIT_AREA_CLASS}`;

type ListState = { status: 'idle' } | { status: 'loading' } | { status: 'failed' } | { status: 'ready'; items: NotificationView[]; truncated: boolean };

export function NotificationBell({ workspaceSlug }: { workspaceSlug: string }) {
    const t = useTranslations('notifications.bell');
    const pathname = usePathname();
    const [open, setOpen] = useState(false);
    const [unread, setUnread] = useState<{ count: number; capped: boolean } | null>(null);
    const [list, setList] = useState<ListState>({ status: 'idle' });
    const lastAsked = useRef(0);

    /** The unread count, or null when the tab is hidden or it was asked too recently. */
    const askCount = useCallback(
        (force: boolean): Promise<{ unread: number; capped: boolean } | null> => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return Promise.resolve(null);
            const now = Date.now();
            if (!force && now - lastAsked.current < UNREAD_POLL_MIN_INTERVAL_MS) return Promise.resolve(null);
            lastAsked.current = now;
            return notificationsApi.unreadCount(workspaceSlug);
        },
        [workspaceSlug],
    );

    const refreshCount = useCallback(
        (force = false) => {
            askCount(force)
                .then((answer) => {
                    if (answer) setUnread({ count: answer.unread, capped: answer.capped });
                })
                // Keep what the bell showed: an unread count it could not read is not zero.
                .catch(() => undefined);
        },
        [askCount],
    );

    useEffect(() => {
        let live = true;
        askCount(false)
            .then((answer) => {
                if (live && answer) setUnread({ count: answer.unread, capped: answer.capped });
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [askCount, pathname]);

    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState === 'visible') refreshCount();
        };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', onVisible);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', onVisible);
        };
    }, [refreshCount]);

    const loadList = useCallback(async () => {
        setList({ status: 'loading' });
        try {
            const answer = await notificationsApi.list(workspaceSlug);
            setList({ status: 'ready', items: answer.notifications, truncated: answer.truncated });
        } catch {
            setList({ status: 'failed' });
        }
    }, [workspaceSlug]);

    const onOpenChange = useCallback(
        (next: boolean) => {
            setOpen(next);
            if (next) {
                void loadList();
                refreshCount(true);
            }
        },
        [loadList, refreshCount],
    );

    async function markRead(ids: string[] | 'all') {
        try {
            await notificationsApi.markRead(workspaceSlug, ids === 'all' ? { all: true } : { ids });
            setList((state) =>
                state.status === 'ready'
                    ? { ...state, items: state.items.map((n) => (ids === 'all' || ids.includes(n.id) ? { ...n, read: true } : n)) }
                    : state,
            );
            refreshCount(true);
        } catch {
            // The notification stays unread; the next open reads it again.
        }
    }

    const count = unread?.count ?? 0;
    const badge = unread && count > 0 ? (unread.capped || count > UNREAD_COUNT_CAP ? `${UNREAD_COUNT_CAP}+` : String(count)) : null;
    // The server's count covers every notification, the list only the newest: an unread one past the list is cleared
    // only by "Mark all read", so the count offers it too.
    const anyUnread = count > 0 || (list.status === 'ready' && list.items.some((n) => !n.read));

    return (
        <Popover
            openPopover={open}
            setOpenPopover={onOpenChange}
            align="end"
            side="bottom"
            sideOffset={8}
            popoverContentClassName="w-[320px] p-2"
            contentLabel={t('title')}
            content={
                <div className="space-y-tight" data-testid="notification-list">
                    <div className="flex items-center justify-between gap-tight px-1">
                        <h2 className="text-sm font-semibold text-content-emphasis">{t('title')}</h2>
                        {anyUnread ? (
                            <button
                                type="button"
                                className="rounded text-xs text-content-muted underline-offset-2 hover:text-content-emphasis hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                                onClick={() => void markRead('all')}
                                data-testid="notifications-mark-all"
                            >
                                {t('markAllRead')}
                            </button>
                        ) : null}
                    </div>
                    {list.status === 'loading' || list.status === 'idle' ? (
                        <p className="px-1 py-2 text-sm text-content-muted" role="status">
                            {t('loading')}
                        </p>
                    ) : list.status === 'failed' ? (
                        <p className="px-1 py-2 text-sm text-content-error" role="alert">
                            {t('failed')}
                        </p>
                    ) : list.items.length === 0 ? (
                        <p className="px-1 py-2 text-sm text-content-muted" data-testid="notifications-empty">
                            {t('empty')}
                        </p>
                    ) : (
                        <ul className="max-h-[360px] space-y-tight overflow-y-auto">
                            {list.items.map((n) => {
                                const text = wordingOf(t, n);
                                const when = formatDateTime(n.createdAt);
                                const body = (
                                    <>
                                        <span className={n.read ? 'text-content-muted' : 'font-medium text-content-emphasis'}>{text}</span>
                                        <span className="block text-xs text-content-muted">{when}</span>
                                    </>
                                );
                                const rowClass = 'block rounded-md px-2 py-1.5 text-sm hover:bg-bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';
                                return (
                                    <li key={n.id} data-testid="notification-row" data-read={n.read ? 'true' : 'false'}>
                                        {n.href ? (
                                            <Link
                                                href={n.href}
                                                className={rowClass}
                                                onClick={() => {
                                                    if (!n.read) void markRead([n.id]);
                                                    setOpen(false);
                                                }}
                                            >
                                                {!n.read ? <span className="sr-only">{t('unread')} </span> : null}
                                                {body}
                                            </Link>
                                        ) : (
                                            <button
                                                type="button"
                                                className={`${rowClass} w-full text-left`}
                                                onClick={() => {
                                                    if (!n.read) void markRead([n.id]);
                                                }}
                                            >
                                                {!n.read ? <span className="sr-only">{t('unread')} </span> : null}
                                                {body}
                                                <span className="block text-xs text-content-muted">{t('gone')}</span>
                                            </button>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {list.status === 'ready' && list.truncated ? <p className="px-1 text-xs text-content-muted">{t('truncated')}</p> : null}
                </div>
            }
        >
            <button
                type="button"
                className={BELL_BUTTON_CLASS}
                aria-label={badge ? t('openWithUnread', { count: badge }) : t('open')}
                aria-expanded={open}
                aria-haspopup="dialog"
                data-testid="top-chrome-notifications"
            >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {badge ? (
                    <span
                        className="absolute -right-1.5 -top-1.5 min-w-[16px] rounded-full bg-[var(--brand-default)] px-1 text-center text-[10px] font-semibold leading-4 text-content-inverted"
                        aria-hidden="true"
                        data-testid="notifications-badge"
                    >
                        {badge}
                    </span>
                ) : null}
            </button>
        </Popover>
    );
}

type Translate = ReturnType<typeof useTranslations<'notifications.bell'>>;

function wordingOf(t: Translate, n: NotificationView): string {
    const actor = n.actorName ?? t('someone');
    const book = n.bookTitle ?? t('aBook');
    switch (n.kind) {
        case 'COMMENT':
            return t('kinds.COMMENT', { actor, book });
        case 'EDITOR_QUESTION_ANSWERED':
            return t('kinds.EDITOR_QUESTION_ANSWERED', { actor, book });
        case 'INVITE_ACCEPTED':
            return t('kinds.INVITE_ACCEPTED', { actor });
        case 'BACKGROUND_REFUSED':
            return t('kinds.BACKGROUND_REFUSED', { book, count: n.count ?? 0 });
    }
}
