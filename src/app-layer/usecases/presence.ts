/**
 * Presence (Phase 7.3, D46): `POST …/books/:bookId/presence { subject }` — "I have this open" — answering who else
 * does. A subject is `element:<id>`, `scene:<id>` or `map:<KIND>` of the book; the caller must be able to read it
 * (`bible.view`, the book in its scope, the subject the book's: a scene a live one), so only someone who may read a
 * subject is ever recorded on it, and only they are told who else is there. The store holds ids only
 * (`src/lib/collaboration/presence-store.ts`); names are read here from the workspace's members, and a viewer who is
 * no longer a member is left out. Nothing is written to the database and nothing is audited (a heartbeat is not an
 * act). The version locks are unchanged.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { CommentRepository } from '@/app-layer/repositories/collaboration.repository';
import { MembershipRepository } from '@/app-layer/repositories/membership.repository';
import { mediumOf } from '@/lib/bible/kinds';
import { isShippedMapKind, mapInMedium } from '@/lib/canvas/map-kinds';
import { heartbeat, presenceKey } from '@/lib/collaboration/presence-store';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { NotFoundError, ValidationError } from '@/lib/errors/types';
import { requireBook } from './bible-common';

export interface PresenceView {
    others: Array<{ userId: string; name: string | null }>;
    more: boolean;
}

const SUBJECT = /^(element|scene|map):([A-Za-z0-9_-]{1,64})$/;

export async function recordPresence(ctx: WorkspaceRequestContext, bookId: string, subject: string): Promise<PresenceView> {
    await assertPermission(ctx, 'bible.view');
    const m = SUBJECT.exec(subject);
    if (!m) throw new ValidationError('Unknown subject.', { reason: 'PRESENCE_SUBJECT_INVALID' });
    const [, type, id] = m;
    await runInWorkspaceContext(ctx, async (db) => {
        const book = await requireBook(db, ctx, bookId);
        const known =
            type === 'map'
                ? isShippedMapKind(id) && mapInMedium(id, mediumOf(book.medium))
                : await CommentRepository.subjectInBook(db, ctx.workspaceId, bookId, type === 'element' ? 'elementId' : 'sceneId', id);
        if (!known) throw new NotFoundError('Not found.');
    });
    const { others, more } = await heartbeat(presenceKey(ctx.workspaceId, bookId, `${type}:${id}`), ctx.userId);
    if (others.length === 0) return { others: [], more: false };
    const members = await runInWorkspaceContext(ctx, (db) => MembershipRepository.listForWorkspace(db, ctx.workspaceId));
    const byId = new Map(members.map((r) => [r.user.id, r.user.name] as const));
    return { others: others.filter((uid) => byId.has(uid)).map((uid) => ({ userId: uid, name: byId.get(uid) ?? null })), more };
}
