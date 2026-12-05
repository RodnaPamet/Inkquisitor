/**
 * THREADS PLANTED AND PAID OFF BY SCENES (Phase 5.3, D35 item 4): the author's decision on a link the nightly draft
 * reading PROPOSED ("this scene plants / pays off this thread", citing the scene's sentence). `bible.edit` decides;
 * once (409 LINK_DECIDED otherwise, nothing written): CONFIRM shows the link on the thread (the Continuity page) and the
 * scene (the editor's side panel); REJECT records the decision, and that thread, scene and role are never proposed
 * again (the unique key). A flagged link (D14) is decided like any other, one by one. A link changes nothing else:
 * the thread's state stays the author's (a confirmed PAYS does not close a promise by itself). Audit last.
 *
 * 5.H-b (issue #75 item 2): CONFIRMING RE-CHECKS THE QUOTE. A link was proposed from the scene's text as it was read;
 * a confirmation is refused 409 QUOTE_GONE, nothing written, when the scene's text has changed since and no longer
 * holds the cited sentence (its plain text, as the reading read it: `sceneProseText`). The text is read in the
 * decision's transaction and never leaves it. A rejection needs no quote.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { ThreadSceneLinkRepository } from '@/app-layer/repositories/draft-facts.repository';
import { ThreadSceneLinkDecisionInput } from '@/app-layer/schemas/draft';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError } from '@/lib/errors/types';
import type { LinkStatus } from '@/lib/draft-facts/vocabulary';
import { ProseCheckRepository } from '@/app-layer/repositories/prose-check.repository';
import { draftTextKey } from '@/lib/draft-facts/keys';
import { sceneProseText } from '@/lib/prose-checks/scene-text';
import { requireWritableBook } from './book-writability';

export async function decideThreadSceneLink(ctx: WorkspaceRequestContext, bookId: string, linkId: string, input: unknown): Promise<{ id: string; status: LinkStatus }> {
    await assertPermission(ctx, 'bible.edit');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        const parsed = ThreadSceneLinkDecisionInput.parse(input);
        const link = await ThreadSceneLinkRepository.find(db, ctx.workspaceId, bookId, linkId);
        if (!link) throw new NotFoundError('Link not found.');
        if (link.status !== 'PENDING') throw new ConflictError('This link was already decided.', { reason: 'LINK_DECIDED', status: link.status });
        const status = parsed.decision === 'CONFIRM' ? 'CONFIRMED' : 'REJECTED';
        if (status === 'CONFIRMED') {
            const scene = await ProseCheckRepository.sceneForCheck(db, ctx.workspaceId, link.sceneId);
            const stillSays = scene !== null && (draftTextKey(ctx.workspaceId, scene.text) === link.sceneTextKey || sceneProseText(scene.text).text.includes(link.quote));
            if (!stillSays) throw new ConflictError('The scene no longer says this.', { reason: 'QUOTE_GONE' });
        }
        if (!(await ThreadSceneLinkRepository.decide(db, ctx.workspaceId, link.id, { status, decidedById: ctx.userId, at: new Date() }))) {
            throw new ConflictError('This link was already decided.', { reason: 'LINK_DECIDED' });
        }
        // AUDIT LAST (3.H).
        await logEvent(ctx, { action: 'THREAD_SCENE_LINK_DECIDED', entityType: 'StoryThreadSceneLink', entityId: link.id, details: { bookId, threadId: link.threadId, sceneId: link.sceneId, role: link.role, decision: parsed.decision } }, { db });
        return { id: link.id, status };
    });
}
