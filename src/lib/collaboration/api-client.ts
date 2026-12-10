/**
 * The browser's side of collaboration and sharing (Phase 7.3, D46): one URL table over the routes, the usecases'
 * views as TYPES only, and the session refresh an accepted invitation needs. Client-safe: no import but types and the
 * bible API's `fetch` wrapper.
 */
import type { CollaboratorView, CreatedInvite, InviteView } from '@/app-layer/usecases/invites';
import type { CommentView, ThreadView } from '@/app-layer/usecases/comments';
import type { EditorQuestionView } from '@/app-layer/usecases/editor-questions';
import type { PresenceView } from '@/app-layer/usecases/presence';
import type { SharedElement, SharedField, SharedMapRelationNote, SharedRelation, SharedView, ShareLinkView } from '@/app-layer/usecases/share-links';

export type { CollaboratorView, CommentView, CreatedInvite, EditorQuestionView, InviteView, PresenceView, SharedElement, SharedField, SharedMapRelationNote, SharedRelation, SharedView, ShareLinkView, ThreadView };

const enc = encodeURIComponent;
const book = (slug: string, bookId: string) => `/api/w/${enc(slug)}/books/${enc(bookId)}`;

export const COLLAB_API = {
    invites: (slug: string) => `/api/w/${enc(slug)}/invites`,
    invite: (slug: string, id: string) => `/api/w/${enc(slug)}/invites/${enc(id)}`,
    collaboratorBooks: (slug: string, membershipId: string) => `/api/w/${enc(slug)}/collaborators/${enc(membershipId)}/books`,
    member: (slug: string, membershipId: string) => `/api/w/${enc(slug)}/members/${enc(membershipId)}`,
    redeem: () => '/api/account/invites/redeem',
    comments: (slug: string, bookId: string, subject?: { type: string; id: string }) =>
        `${book(slug, bookId)}/comments${subject ? `?type=${enc(subject.type)}&id=${enc(subject.id)}` : ''}`,
    thread: (slug: string, bookId: string, threadId: string) => `${book(slug, bookId)}/comments/threads/${enc(threadId)}`,
    comment: (slug: string, bookId: string, commentId: string) => `${book(slug, bookId)}/comments/messages/${enc(commentId)}`,
    editorQuestions: (slug: string, bookId: string, sessionId: string) => `${book(slug, bookId)}/interviews/${enc(sessionId)}/editor-questions`,
    editorQuestion: (slug: string, bookId: string, sessionId: string, id: string) => `${book(slug, bookId)}/interviews/${enc(sessionId)}/editor-questions/${enc(id)}`,
    shareLinks: (slug: string, bookId: string) => `${book(slug, bookId)}/share-links`,
    shareLink: (slug: string, bookId: string, id: string) => `${book(slug, bookId)}/share-links/${enc(id)}`,
    openShare: () => '/api/share',
    presence: (slug: string, bookId: string) => `${book(slug, bookId)}/presence`,
} as const;

/**
 * Ask NextAuth to re-read the session's workspace list (its `jwt` callback's `trigger: 'update'`): after an
 * invitation is accepted the proxy's pre-filter reads the claim, which only a new sign-in or this refreshes.
 */
export async function refreshSessionWorkspaces(): Promise<void> {
    const csrf = await fetch('/api/auth/csrf', { credentials: 'same-origin', cache: 'no-store' }).then((r) => (r.ok ? (r.json() as Promise<{ csrfToken?: string }>) : {}));
    await fetch('/api/auth/session', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ csrfToken: (csrf as { csrfToken?: string }).csrfToken ?? '', data: {} }),
    });
}

/** A token read from a URL fragment `#t=…` (the invitation and share pages), or null. */
export function tokenFromHash(hash: string): string | null {
    const m = /(?:^#|&)t=([A-Za-z0-9_-]{43})(?:&|$)/.exec(hash);
    return m ? m[1] : null;
}
