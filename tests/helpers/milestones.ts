/**
 * One milestone row and the recorded version it names (12.9), written through the repositories for the suites that need
 * a row of every table or a marked value in every encrypted column. The real path is `markGameMilestone`, which asks for
 * a game with an entry of its own; this one is for a fixture whose project is whatever it is.
 */
import { randomBytes } from 'node:crypto';
import { ExportSnapshotRepository } from '@/app-layer/repositories/export-file.repository';
import { GameMilestoneRepository } from '@/app-layer/repositories/game-readiness.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { serialiseGamePayload } from '@/lib/export/snapshot';
import { sanitiseMilestoneTitle } from '@/lib/game/readiness/storage';
import { GAME_SPEC_FORMAT_VERSION } from '@/lib/game/spec/schema';

export async function seedMilestone(ctx: WorkspaceRequestContext, bookId: string, title: string): Promise<{ milestoneId: string; snapshotId: string }> {
    return runInWorkspaceContext(ctx, async (db) => {
        const payload = serialiseGamePayload({ v: 1, bookId, title: 'A recorded game', entries: [], links: [], unknown: 0 });
        const snap = await ExportSnapshotRepository.create(db, ctx.workspaceId, { bookId, kind: 'GAME', contentHash: randomBytes(32).toString('hex'), payload, sceneIds: [], units: 0 });
        const row = await GameMilestoneRepository.create(db, ctx.workspaceId, { bookId, stage: 'CONCEPT', title: sanitiseMilestoneTitle(title)!, snapshotId: snap.id, specSha256: 'a'.repeat(64), specFormatVersion: GAME_SPEC_FORMAT_VERSION, createdById: ctx.userId });
        return { milestoneId: row.id, snapshotId: snap.id };
    });
}
