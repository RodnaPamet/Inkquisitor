/**
 * One row of every table of the evidence room (Phase 17.1), for the suites that ask about every table (isolation, the
 * room's own lock, deletion, the full export, the sinks). The study and what is declared of it go through the usecases,
 * in the local edition's lane (the only place a study is kept); the rest through the repositories, against a grant, as
 * 17.2 will write them.
 */
import {
    EvidenceAskRepository,
    EvidenceClaimRepository,
    EvidenceItemRepository,
    EvidenceRunRepository,
    EvidenceSessionRepository,
    EvidenceUnitRepository,
} from '@/app-layer/repositories/evidence.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { actGrantInRoom, createGameStudy, declareGameStudy } from '@/app-layer/usecases/game-studies';
import { playTarget } from '@/lib/game/evidence/acts';
import { runInEvidenceRoom } from '@/lib/game/evidence/room';
import { sealEvidence } from '@/lib/game/evidence/seal';
import { askForStorage, claimForStorage, itemForStorage, unitForStorage } from '@/lib/game/evidence/storage';
import { prisma } from '@/lib/db';
import { inLocalLane } from './edition';

export interface EvidenceRows {
    studyId: string;
    folderId: string;
    declarationId: string;
    unitId: string;
    itemId: string;
    claimId: string;
    runId: string;
    sessionId: string;
    askId: string;
}

/** `tag` is in every text of the rows: the study's title, the declaration's names, the part, the note and the claim. */
export async function seedEvidence(ctx: WorkspaceRequestContext, tag: string): Promise<EvidenceRows> {
    const { workspaceId } = ctx;
    const { study, declaration } = await inLocalLane(async () => {
        const made = await createGameStudy(ctx, { title: `Lanternfall ${tag}`, version: `1.0 ${tag}`, platform: `desk ${tag}`, store: `shop ${tag}`, basis: 'OWN_WORK', mode: 'FILES' });
        const declared = await declareGameStudy(ctx, made.id, {
            lawfulCopy: true,
            noDuty: true,
            country: 'BULGARIA',
            rightsHolder: 'ME',
            protection: 'NO',
            antiCheat: 'NO',
            online: 'NO',
            termsBarAnalysis: 'NOT_STATED',
            details: { rightsHolderName: `holder ${tag}`, thirdPartyParts: [`plugin ${tag}`], codeLicence: `licence ${tag}`, files: [{ path: `game/${tag}.pak`, sha256: 'ab'.repeat(32) }] },
        });
        return { study: made, declaration: declared };
    });
    const rows = await runInEvidenceRoom(ctx, async (db) => {
        const grant = await actGrantInRoom(db, workspaceId, study.id, 'PLAY_NOTES', playTarget('2026-12-30'));
        const key = (await db.evidenceKey.findFirstOrThrow({ where: { workspaceId, studyId: study.id }, select: { studyKey: true } })).studyKey;
        const unit = await EvidenceUnitRepository.create(db, grant, workspaceId, study.id, { state: 'READ', position: 0, sealed: sealEvidence(unitForStorage({ name: `harbour ${tag}` }), key) });
        const session = await EvidenceSessionRepository.create(db, grant, workspaceId, study.id, { position: 0, unitId: unit.id, lengthMode: 'QUESTIONS', questionsMax: 5, captured: new Date('2026-12-30T00:00:00.000Z') });
        const ask = await EvidenceAskRepository.create(db, grant, workspaceId, study.id, { sessionId: session.id, position: 0, templateKey: 'ten.cost', sealed: sealEvidence(askForStorage({ text: `What did the lamps cost ${tag}?` }), key) });
        const quote = `the lamps cost oil ${tag}`;
        const item = await EvidenceItemRepository.create(db, grant, workspaceId, study.id, {
            kind: 'PLAY_NOTE',
            sealed: sealEvidence(itemForStorage({ evidence: { kind: 'PLAY_NOTE', locator: { noteId: 'note1', span: { start: 0, end: quote.length }, sessionId: session.id, date: '2026-12-30', quote } }, text: quote }), key),
        });
        await EvidenceAskRepository.settle(db, grant, workspaceId, study.id, ask.id, 'ANSWERED', item.id);
        await EvidenceSessionRepository.end(db, grant, workspaceId, study.id, session.id, 'DONE', new Date());
        const claim = await EvidenceClaimRepository.create(db, grant, workspaceId, study.id, { code: 'game:EARN', status: 'OBSERVED', sealed: sealEvidence(claimForStorage({ text: `oil is earned at the harbour ${tag}` }), key), madeBy: 'AUTHOR', itemIds: [item.id] });
        const run = await EvidenceRunRepository.create(db, grant, workspaceId, study.id, { tool: 'rea', toolVersion: '1.0.0', requestedById: ctx.userId });
        return { unitId: unit.id, itemId: item.id, claimId: claim.id, runId: run.id, sessionId: session.id, askId: ask.id };
    });
    const { folderId } = await prisma.evidenceStudy.findUniqueOrThrow({ where: { id: study.id }, select: { folderId: true } });
    return { studyId: study.id, folderId, declarationId: declaration.id, ...rows };
}
