/**
 * Collaboration test helpers (Phase 7.3, D46): one row of every collaboration table for a book, through the product's
 * own usecases where one writes it — an invitation (and one accepted, so a collaborator membership and its book grant),
 * a comment thread with a comment and a reply (so an in-app notification of the book, #110), a notification
 * preference, an editor question, a share link — each carrying a caller's marker.
 */
import { randomUUID } from 'node:crypto';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createInvite, redeemInvite } from '@/app-layer/usecases/invites';
import { addComment, createThread } from '@/app-layer/usecases/comments';
import { setNotificationPreference } from '@/app-layer/usecases/notifications';
import { memberContext } from '@/app-layer/member-context';
import { prisma } from '@/lib/db';
import { createShareLink } from '@/app-layer/usecases/share-links';
import { EditorQuestionRepository } from '@/app-layer/repositories/collaboration.repository';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { plainLine } from '@/lib/bible/text';
import { createAccount, uniqueEmail } from './workspaces';

export async function seedCollaboration(
    ctx: WorkspaceRequestContext,
    ids: { bookId: string; elementId: string; sessionId: string },
    mark: string,
): Promise<{ collaboratorUserId: string; threadId: string }> {
    const send = async () => ({ delivered: true });
    await createInvite(ctx, { email: uniqueEmail(`open-${mark}`), kind: 'EDITOR', bookIds: [ids.bookId] }, { send });
    const email = uniqueEmail(`accepted-${mark}`);
    const collaborator = await createAccount({ email });
    const { link } = await createInvite(ctx, { email, kind: 'CO_AUTHOR', bookIds: [ids.bookId] }, { send });
    await redeemInvite({ requestId: randomUUID(), userId: collaborator.userId }, link.split('#t=')[1]);
    const thread = await createThread(ctx, ids.bookId, { subject: { type: 'ELEMENT', id: ids.elementId }, body: `A comment ${mark}` });
    // The co-author's reply notifies the OWNER (a notification of the book, #110); the acceptance above notified them
    // of the invitation (one of no book); and the OWNER turns one kind off (a preference row).
    const membership = await prisma.workspaceMembership.findFirstOrThrow({
        where: { workspaceId: ctx.workspaceId, userId: collaborator.userId },
        select: { role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    const coAuthor = memberContext({ requestId: randomUUID(), userId: collaborator.userId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, membership);
    await addComment(coAuthor, ids.bookId, thread.id, `A reply ${mark}`);
    await setNotificationPreference(ctx, { kind: 'EDITOR_QUESTION_ANSWERED', enabled: false });
    await runInWorkspaceContext(ctx, (db) =>
        EditorQuestionRepository.create(db, {
            workspaceId: ctx.workspaceId,
            bookId: ids.bookId,
            sessionId: ids.sessionId,
            elementId: ids.elementId,
            fieldKey: 'wound',
            text: plainLine(`An editor question ${mark}?`),
            dedupeTokens: ['seed', mark],
            askedById: ctx.userId,
        }),
    );
    await createShareLink(ctx, ids.bookId, { subject: 'BIBLE' });
    return { collaboratorUserId: collaborator.userId, threadId: thread.id };
}
