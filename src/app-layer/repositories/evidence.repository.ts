/**
 * THE EVIDENCE ROOM'S ROWS (Phase 17.1; D81, D82). Every method takes an `EvidenceTx`, the transaction
 * `runInEvidenceRoom` hands out, so an ordinary workspace transaction is refused by `tsc` before the database refuses
 * it by policy. Every query filters by workspace; every list is bounded.
 *
 * EVIDENCE IS WRITTEN ONLY AGAINST A GRANT: a part, a piece of evidence, a claim and a run each take the `ActGrant`
 * `assertActAllowed` answered for that very study (`src/lib/game/evidence/acts.ts`), and refuse anything else. A study,
 * its key and its declaration are what a grant is made from, so they take none.
 *
 * A `sealed` column arrives sealed (`src/lib/game/evidence/seal.ts`) and leaves sealed: this file never opens one.
 * The study's key is encrypted by the extension like any manifest column.
 *
 * LOCK ORDER: `evidence-studies:<workspaceId>` (the count of studies), then `evidence-study:<studyId>`, then rows;
 * the audit trail's lock last. No bible lock is ever held with them: a study belongs to no book.
 */
import type { Prisma } from '@prisma/client';
import { ConflictError } from '@/lib/errors/types';
import type { EvidenceKind } from '@/lib/game/dissection/evidence';
import { isActGrant, type ActGrant } from '@/lib/game/evidence/acts';
import type { StudyAct, StudyBasis } from '@/lib/game/evidence/rights';
import type { EvidenceTx } from '@/lib/game/evidence/room';
import { CLAIMS_PER_STUDY_MAX, ITEMS_PER_STUDY_MAX, UNITS_PER_STUDY_MAX } from '@/lib/game/evidence/vocabulary';
import type { ClaimDecision, ClaimMaker, RightsHolder, RunState, StudyCountry, StudyMode, StudyState, TargetAnswer, TermsAnswer, UnitState } from '@/lib/game/evidence/vocabulary';

type Db = EvidenceTx;

/** A writer was handed something that `assertActAllowed` did not answer for this study. A bug of ours, never the author's. */
export class EvidenceNotGrantedError extends Error {
    constructor() {
        super('evidence may be written only against a grant for its own study');
        this.name = 'EvidenceNotGrantedError';
    }
}
function held(grant: ActGrant, studyId: string): void {
    if (!isActGrant(grant) || grant.studyId !== studyId) throw new EvidenceNotGrantedError();
}

/**
 * A study holds so many parts, pieces of evidence and claims and no more (`vocabulary.ts`): counted in the writer
 * itself, so no caller can forget it, under the study's lock, which `withActGrant` holds (409 `STUDY_FULL`, naming what
 * and how many).
 */
function roomFor(count: number, what: 'units' | 'items' | 'claims', max: number): void {
    if (count >= max) throw new ConflictError('This study holds as much as it may.', { reason: 'STUDY_FULL', what, max });
}

const STUDY_SELECT = { id: true, sealed: true, folderId: true, basis: true, mode: true, state: true, oneGameKey: true, createdAt: true, updatedAt: true } as const;
export type EvidenceStudyRow = Prisma.EvidenceStudyGetPayload<{ select: typeof STUDY_SELECT }>;

export const EvidenceStudyRepository = {
    /** Whoever counts the workspace's studies, to add one, waits here. */
    async lockWorkspace(db: Db, workspaceId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'evidence-studies:' + workspaceId}))`;
    },
    /** Whoever counts, adds to or deletes one study waits here. */
    async lock(db: Db, studyId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'evidence-study:' + studyId}))`;
    },
    async count(db: Db, workspaceId: string): Promise<number> {
        return db.evidenceStudy.count({ where: { workspaceId } });
    },
    async find(db: Db, workspaceId: string, id: string): Promise<EvidenceStudyRow | null> {
        return db.evidenceStudy.findFirst({ where: { workspaceId, id }, select: STUDY_SELECT });
    },
    /** Newest first; `take` rows. */
    async list(db: Db, workspaceId: string, take: number): Promise<EvidenceStudyRow[]> {
        return db.evidenceStudy.findMany({ where: { workspaceId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: STUDY_SELECT });
    },
    async create(db: Db, workspaceId: string, data: { sealed: string; folderId: string; basis: StudyBasis; mode: StudyMode; oneGameKey: string }): Promise<EvidenceStudyRow> {
        return db.evidenceStudy.create({ data: { workspaceId, ...data }, select: STUDY_SELECT });
    },
    async setState(db: Db, workspaceId: string, id: string, state: StudyState): Promise<boolean> {
        const { count } = await db.evidenceStudy.updateMany({ where: { workspaceId, id }, data: { state } });
        return count === 1;
    },
    /** The study and, by cascade, every row of it and its key. False when it was not there. */
    async delete(db: Db, workspaceId: string, id: string): Promise<boolean> {
        const { count } = await db.evidenceStudy.deleteMany({ where: { workspaceId, id } });
        return count === 1;
    },
};

export const EvidenceKeyRepository = {
    /** The key as it is, opened by the extension; null when the study (and so its key) is gone. */
    async find(db: Db, workspaceId: string, studyId: string): Promise<string | null> {
        return (await db.evidenceKey.findFirst({ where: { workspaceId, studyId }, select: { studyKey: true } }))?.studyKey ?? null;
    },
    async create(db: Db, workspaceId: string, studyId: string, studyKey: string): Promise<void> {
        await db.evidenceKey.create({ data: { workspaceId, studyId, studyKey }, select: { id: true } });
    },
};

const DECLARATION_SELECT = { id: true, studyId: true, lawfulCopy: true, noDuty: true, rightsHolder: true, protection: true, antiCheat: true, online: true, termsBarAnalysis: true, country: true, sealed: true, createdAt: true } as const;
export type EvidenceDeclarationRow = Prisma.EvidenceDeclarationGetPayload<{ select: typeof DECLARATION_SELECT }>;
export interface DeclarationData {
    lawfulCopy: boolean;
    noDuty: boolean;
    rightsHolder: RightsHolder | null;
    protection: TargetAnswer | null;
    antiCheat: TargetAnswer | null;
    online: TargetAnswer | null;
    termsBarAnalysis: TermsAnswer | null;
    country: StudyCountry;
    sealed: string;
}

export const EvidenceDeclarationRepository = {
    /** The one that counts. */
    async newest(db: Db, workspaceId: string, studyId: string): Promise<EvidenceDeclarationRow | null> {
        return db.evidenceDeclaration.findFirst({ where: { workspaceId, studyId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: DECLARATION_SELECT });
    },
    async count(db: Db, workspaceId: string, studyId: string): Promise<number> {
        return db.evidenceDeclaration.count({ where: { workspaceId, studyId } });
    },
    async create(db: Db, workspaceId: string, studyId: string, data: DeclarationData): Promise<EvidenceDeclarationRow> {
        return db.evidenceDeclaration.create({ data: { workspaceId, studyId, ...data }, select: DECLARATION_SELECT });
    },
};

const UNIT_SELECT = { id: true, studyId: true, state: true, position: true, sealed: true } as const;
export type EvidenceUnitRow = Prisma.EvidenceUnitGetPayload<{ select: typeof UNIT_SELECT }>;

export const EvidenceUnitRepository = {
    async count(db: Db, workspaceId: string, studyId: string): Promise<number> {
        return db.evidenceUnit.count({ where: { workspaceId, studyId } });
    },
    /** In the author's order; `take` rows. */
    async list(db: Db, workspaceId: string, studyId: string, take: number): Promise<EvidenceUnitRow[]> {
        return db.evidenceUnit.findMany({ where: { workspaceId, studyId }, orderBy: [{ position: 'asc' }, { id: 'asc' }], take, select: UNIT_SELECT });
    },
    async create(db: Db, grant: ActGrant, workspaceId: string, studyId: string, data: { state: UnitState; position: number; sealed: string }): Promise<EvidenceUnitRow> {
        held(grant, studyId);
        roomFor(await db.evidenceUnit.count({ where: { workspaceId, studyId } }), 'units', UNITS_PER_STUDY_MAX);
        return db.evidenceUnit.create({ data: { workspaceId, studyId, ...data }, select: UNIT_SELECT });
    },
};

const ITEM_SELECT = { id: true, studyId: true, kind: true, sealed: true, createdAt: true } as const;
export type EvidenceItemRow = Prisma.EvidenceItemGetPayload<{ select: typeof ITEM_SELECT }>;

export const EvidenceItemRepository = {
    async count(db: Db, workspaceId: string, studyId: string): Promise<number> {
        return db.evidenceItem.count({ where: { workspaceId, studyId } });
    },
    /** Oldest first; `take` rows. */
    async list(db: Db, workspaceId: string, studyId: string, take: number): Promise<EvidenceItemRow[]> {
        return db.evidenceItem.findMany({ where: { workspaceId, studyId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: ITEM_SELECT });
    },
    async create(db: Db, grant: ActGrant, workspaceId: string, studyId: string, data: { kind: EvidenceKind; sealed: string }): Promise<EvidenceItemRow> {
        held(grant, studyId);
        roomFor(await db.evidenceItem.count({ where: { workspaceId, studyId } }), 'items', ITEMS_PER_STUDY_MAX);
        return db.evidenceItem.create({ data: { workspaceId, studyId, ...data }, select: ITEM_SELECT });
    },
};

const CLAIM_SELECT = { id: true, studyId: true, code: true, status: true, sealed: true, madeBy: true, decision: true, decidedAt: true, createdAt: true } as const;
export type EvidenceClaimRow = Prisma.EvidenceClaimGetPayload<{ select: typeof CLAIM_SELECT }>;

export const EvidenceClaimRepository = {
    async count(db: Db, workspaceId: string, studyId: string): Promise<number> {
        return db.evidenceClaim.count({ where: { workspaceId, studyId } });
    },
    /** Oldest first; `take` rows. */
    async list(db: Db, workspaceId: string, studyId: string, take: number): Promise<EvidenceClaimRow[]> {
        return db.evidenceClaim.findMany({ where: { workspaceId, studyId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: CLAIM_SELECT });
    },
    /** The claim and what it rests on. An item of another study is refused by the citation's own key. */
    async create(db: Db, grant: ActGrant, workspaceId: string, studyId: string, data: { code: string; status: string; sealed: string; madeBy: ClaimMaker; itemIds: readonly string[] }): Promise<EvidenceClaimRow> {
        held(grant, studyId);
        roomFor(await db.evidenceClaim.count({ where: { workspaceId, studyId } }), 'claims', CLAIMS_PER_STUDY_MAX);
        const { itemIds, ...claim } = data;
        const row = await db.evidenceClaim.create({ data: { workspaceId, studyId, ...claim }, select: CLAIM_SELECT });
        if (itemIds.length > 0) await db.evidenceCitation.createMany({ data: itemIds.map((itemId) => ({ workspaceId, studyId, claimId: row.id, itemId })) });
        return row;
    },
    /** Decided once, from PENDING, in the statement itself. */
    async decide(db: Db, workspaceId: string, id: string, decision: Exclude<ClaimDecision, 'PENDING'>, at: Date): Promise<boolean> {
        const { count } = await db.evidenceClaim.updateMany({ where: { workspaceId, id, decision: 'PENDING' }, data: { decision, decidedAt: at } });
        return count === 1;
    },
};

const RUN_SELECT = { id: true, studyId: true, act: true, tool: true, toolVersion: true, state: true, outcome: true, requestedById: true, startedAt: true, heartbeatAt: true, finishedAt: true, fileCount: true, itemCount: true, createdAt: true } as const;
export type EvidenceRunRow = Prisma.EvidenceRunGetPayload<{ select: typeof RUN_SELECT }>;

export const EvidenceRunRepository = {
    /** Newest first; `take` rows. */
    async list(db: Db, workspaceId: string, studyId: string, take: number): Promise<EvidenceRunRow[]> {
        return db.evidenceRun.findMany({ where: { workspaceId, studyId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: RUN_SELECT });
    },
    /** A run is of the act it was granted for, and of no other. */
    async create(db: Db, grant: ActGrant, workspaceId: string, studyId: string, data: { tool: string; toolVersion: string; requestedById: string | null; state?: RunState }): Promise<EvidenceRunRow> {
        held(grant, studyId);
        const act: StudyAct = grant.act;
        return db.evidenceRun.create({ data: { workspaceId, studyId, act, ...data }, select: RUN_SELECT });
    },
};
