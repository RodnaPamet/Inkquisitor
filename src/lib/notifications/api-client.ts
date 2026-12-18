/**
 * The browser's side of in-app notifications (issue #110): the URL table and the calls, the views as types only.
 * Client-safe.
 */
import { bibleFetch } from '@/lib/bible/api-client';
import type { NotificationKind, NotificationPreferenceView, NotificationView } from './vocabulary';

const enc = encodeURIComponent;

export const NOTIFICATIONS_API = {
    list: (slug: string) => `/api/w/${enc(slug)}/notifications`,
    unreadCount: (slug: string) => `/api/w/${enc(slug)}/notifications/unread-count`,
    read: (slug: string) => `/api/w/${enc(slug)}/notifications/read`,
    preferences: (slug: string) => `/api/w/${enc(slug)}/notification-preferences`,
} as const;

export const notificationsApi = {
    list: (slug: string) => bibleFetch<{ notifications: NotificationView[]; truncated: boolean }>(NOTIFICATIONS_API.list(slug)),
    unreadCount: (slug: string) => bibleFetch<{ unread: number; capped: boolean }>(NOTIFICATIONS_API.unreadCount(slug)),
    markRead: (slug: string, body: { ids: string[] } | { all: true }) => bibleFetch<{ marked: number }>(NOTIFICATIONS_API.read(slug), { method: 'POST', body }),
    setPreference: (slug: string, kind: NotificationKind, enabled: boolean) =>
        bibleFetch<{ preferences: NotificationPreferenceView[] }>(NOTIFICATIONS_API.preferences(slug), { method: 'PUT', body: { kind, enabled } }),
};
