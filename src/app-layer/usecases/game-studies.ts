/**
 * A STUDY OF A GAME (Phase 17.1; D81, D82): declare one, list them, read one, state what is declared of it, delete it.
 * No page yet, no model call, no tool: this is the ground 17.2 stands on.
 *
 * EVERY ENTRY asks, in this order: whether studies are there at all (`studiesOffered`: the 404 of a page that does not
 * exist while `GAME_STUDIES_RELEASED` is false, except on a test server); `game.study` (the OWNER and an EDITOR, never a
 * collaborator: a study belongs to the author, not to one book); and, before any write, whether this edition keeps
 * evidence (`evidenceKeptHere`: only the author's own computer does, so the hosted service refuses 403
 * `STUDY_LOCAL_ONLY` and its tables stay empty).
 *
 * THE ROWS ARE REACHED ONLY THROUGH `runInEvidenceRoom`. Every text of the game is cleaned by `storage.ts`, sealed with
 * the study's own key by `seal.ts`, and opened again only here, for the person who may read the study.
 *
 * A DECLARATION IS THE FIRST ASK of `judgeAct`: one that says the copy was not come by properly, that a duty stands in
 * the way, or that "own work" is held by someone else is refused by its code, audited GAME_STUDY_REFUSED, and NOT
 * stored. So is a study of files on a ground no file may be opened on. A refusal is audited in a transaction of its
 * own, after the one that found it has ended, so that the row outlives the refusal.
 *
 * THE AUDIT TRAIL holds ids, the basis, the country, a refusal's code and counts: never a game's, a studio's or a file's
 * name, and never a file's plain hash. Audit rows are written last.
 *
 * DELETING A STUDY removes its folder (`<app data>/evidence/<folderId>/`), then its rows and its key in one
 * transaction; the audit rows stay. With the key gone, an old copy of a sealed column opens nowhere.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import {
    EvidenceClaimRepository,
    EvidenceDeclarationRepository,
    EvidenceItemRepository,
    EvidenceKeyRepository,
    EvidenceStudyRepository,
    EvidenceUnitRepository,
    type EvidenceDeclarationRow,
    type EvidenceStudyRow,
} from '@/app-layer/repositories/evidence.repository';
import { GameStudyDeclarationInput, GameStudyInput } from '@/app-layer/schemas/game-studies';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { StudyRefusedError, assertActAllowed, judgeAct, playTarget, refusalOf, type ActGrant, type RightsDeclaration, type StudyTarget } from '@/lib/game/evidence/acts';
import { removeEvidenceFolder, newFolderId } from '@/lib/game/evidence/folders';
import { RIGHTS_MATRIX, STUDY_ACTS, type StudyAct, type StudyBasis } from '@/lib/game/evidence/rights';
import { runInEvidenceRoom, type EvidenceTx } from '@/lib/game/evidence/room';
import { newStudyKey, openEvidence, sealEvidence } from '@/lib/game/evidence/seal';
import { declarationDetailsForStorage, EvidenceTextError, oneGameKey, readDeclarationDetails, readStudyDetails, studyDetailsForStorage, type DeclarationDetails } from '@/lib/game/evidence/storage';
import {
    DECLARATIONS_PER_STUDY_MAX,
    STUDIES_PER_WORKSPACE_MAX,
    type RightsHolder,
    type StudyCountry,
    type StudyMode,
    type StudyRefusalDetails,
    type StudyState,
    type TargetAnswer,
    type TermsAnswer,
} from '@/lib/game/evidence/vocabulary';
import { evidenceKeptHere, studiesOffered } from '@/lib/game/studies-offered';
import { utcToday } from '@/lib/launch/dates';

/** While studies are not offered here, every route and page of them is the 404 of a page that does not exist. */
export function assertStudiesOffered(): void {
    if (!studiesOffered()) throw new NotFoundError('Not found.');
}

const refusedHere = (): ForbiddenError => new ForbiddenError('A study of a game is kept only on your own computer.', { reason: 'STUDY_LOCAL_ONLY' } satisfies StudyRefusalDetails);

/** A refusal's row: its code and the matrix's names. In a transaction of its own, so that it stays. */
async function auditRefusal(ctx: WorkspaceRequestContext, studyId: string | null, refusal: StudyRefusalDetails): Promise<void> {
    await logEvent(ctx, { action: 'GAME_STUDY_REFUSED', entityType: 'EvidenceStudy', entityId: studyId, details: { code: refusal.reason, ...(refusal.basis ? { basis: refusal.basis } : {}), ...(refusal.act ? { act: refusal.act } : {}) } });
}

/** Every write begins here: studies are offered, the person may, and this edition keeps evidence. */
export async function assertMayWrite(ctx: WorkspaceRequestContext): Promise<void> {
    assertStudiesOffered();
    await assertPermission(ctx, 'game.study');
    if (!evidenceKeptHere()) {
        // No study is named: here it is known by the request alone and nothing has looked it up, and no text of a
        // caller's choosing goes into the trail.
        await auditRefusal(ctx, null, { reason: 'STUDY_LOCAL_ONLY' });
        throw refusedHere();
    }
}

function textRefusal(err: unknown): never {
    if (err instanceof EvidenceTextError) throw new ValidationError('That cannot be kept as it is.', { reason: 'STUDY_TEXT_INVALID', field: err.field, problem: err.problem });
    throw err;
}

export interface GameStudyView {
    id: string;
    title: string;
    version: string;
    platform: string;
    store: string;
    basis: StudyBasis;
    mode: StudyMode;
    state: StudyState;
    createdAt: string;
}

export interface GameStudyDeclarationView {
    id: string;
    lawfulCopy: boolean;
    noDuty: boolean;
    rightsHolder: RightsHolder | null;
    protection: TargetAnswer | null;
    antiCheat: TargetAnswer | null;
    online: TargetAnswer | null;
    termsBarAnalysis: TermsAnswer | null;
    country: StudyCountry;
    details: DeclarationDetails;
    createdAt: string;
}

export interface GameStudyDetail extends GameStudyView {
    /** The newest declaration: the one that counts. Null: nothing is declared yet, and nothing may be recorded. */
    declaration: GameStudyDeclarationView | null;
    /** How much the study holds, against its bounds. */
    counts: { units: number; items: number; claims: number };
    /**
     * Whether notes of play may be taken now, and by which code not: the same answer a writer gets, so a page never offers
     * what would be refused (an edition that keeps no evidence, a closed study, then the rights).
     */
    notes: { allowed: true } | { allowed: false; reason: StudyRefusalDetails['reason'] | 'STUDY_CLOSED' };
}

function studyView(row: EvidenceStudyRow, studyKey: string): GameStudyView {
    const details = readStudyDetails(openEvidence(row.sealed, studyKey));
    return { id: row.id, ...details, basis: row.basis as StudyBasis, mode: row.mode as StudyMode, state: row.state as StudyState, createdAt: row.createdAt.toISOString() };
}

function declarationView(row: EvidenceDeclarationRow, studyKey: string): GameStudyDeclarationView {
    return {
        id: row.id,
        lawfulCopy: row.lawfulCopy,
        noDuty: row.noDuty,
        rightsHolder: row.rightsHolder as RightsHolder | null,
        protection: row.protection as TargetAnswer | null,
        antiCheat: row.antiCheat as TargetAnswer | null,
        online: row.online as TargetAnswer | null,
        termsBarAnalysis: row.termsBarAnalysis as TermsAnswer | null,
        country: row.country as StudyCountry,
        details: readDeclarationDetails(openEvidence(row.sealed, studyKey)),
        createdAt: row.createdAt.toISOString(),
    };
}

/** The declaration as the rules read it. */
function rightsOf(study: EvidenceStudyRow, declaration: GameStudyDeclarationView | null): RightsDeclaration | null {
    if (declaration === null) return null;
    const { lawfulCopy, noDuty, rightsHolder, protection, antiCheat, online, termsBarAnalysis, details } = declaration;
    return { studyId: study.id, basis: study.basis as StudyBasis, lawfulCopy, noDuty, rightsHolder, protection, antiCheat, online, termsBarAnalysis, stale: study.state === 'STALE', permission: details.permission ? { acts: details.permission.acts, endsOn: details.permission.endsOn } : null };
}

async function requireStudy(db: EvidenceTx, workspaceId: string, studyId: string): Promise<{ study: EvidenceStudyRow; studyKey: string }> {
    const study = await EvidenceStudyRepository.find(db, workspaceId, studyId);
    const studyKey = study ? await EvidenceKeyRepository.find(db, workspaceId, studyId) : null;
    // A study without its key cannot be read by anyone: it is answered as gone.
    if (!study || studyKey === null) throw new NotFoundError('Study not found.');
    return { study, studyKey };
}

/**
 * THE GRANT FOR AN ACT ON A STUDY, inside the room: the newest declaration, read as the rules read it, asked of
 * `assertActAllowed`. Every writer of evidence (17.2 on) asks here, in the request and again in the job, and hands the
 * answer to the repository. A closed study takes nothing more (409 `STUDY_CLOSED`).
 */
export async function actGrantInRoom(db: EvidenceTx, workspaceId: string, studyId: string, act: StudyAct, target: StudyTarget): Promise<ActGrant> {
    const { study, studyKey } = await requireStudy(db, workspaceId, studyId);
    if (study.state === 'CLOSED') throw new ConflictError('This study is closed.', { reason: 'STUDY_CLOSED' });
    const newest = await EvidenceDeclarationRepository.newest(db, workspaceId, studyId);
    return assertActAllowed(rightsOf(study, newest ? declarationView(newest, studyKey) : null), act, target);
}

/**
 * THE WAY EVERY WRITER OF EVIDENCE COMES IN (17.2 on), in the request and again in the job: studies are offered, the
 * person may, this edition keeps evidence; then, in the room and under the study's lock, the grant for `act`, handed to
 * `work` with the transaction. A REFUSED ACT IS AUDITED: the refusal is found inside the transaction, which rolls back,
 * and its row (the code, the ground and the act) is written after it, in a transaction of its own. Nothing else is
 * caught: a 404 for a study that is not there and a 409 for a closed one pass as they are.
 */
export async function withActGrant<T>(ctx: WorkspaceRequestContext, studyId: string, act: StudyAct, target: StudyTarget, work: (db: EvidenceTx, grant: ActGrant) => Promise<T>): Promise<T> {
    await assertMayWrite(ctx);
    try {
        return await runInEvidenceRoom(ctx, async (db) => {
            await EvidenceStudyRepository.lock(db, studyId);
            return work(db, await actGrantInRoom(db, ctx.workspaceId, studyId, act, target));
        });
    } catch (err) {
        if (err instanceof StudyRefusedError) await auditRefusal(ctx, studyId, err.refusal);
        throw err;
    }
}

export async function listGameStudies(ctx: WorkspaceRequestContext): Promise<{ studies: GameStudyView[]; truncated: boolean; max: number }> {
    assertStudiesOffered();
    await assertPermission(ctx, 'game.study');
    return runInEvidenceRoom(ctx, async (db) => {
        const rows = await EvidenceStudyRepository.list(db, ctx.workspaceId, STUDIES_PER_WORKSPACE_MAX + 1);
        const shown = rows.slice(0, STUDIES_PER_WORKSPACE_MAX);
        const studies: GameStudyView[] = [];
        for (const row of shown) {
            const studyKey = await EvidenceKeyRepository.find(db, ctx.workspaceId, row.id);
            if (studyKey !== null) studies.push(studyView(row, studyKey));
        }
        return { studies, truncated: rows.length > STUDIES_PER_WORKSPACE_MAX, max: STUDIES_PER_WORKSPACE_MAX };
    });
}

export async function getGameStudy(ctx: WorkspaceRequestContext, studyId: string): Promise<GameStudyDetail> {
    assertStudiesOffered();
    await assertPermission(ctx, 'game.study');
    return runInEvidenceRoom(ctx, async (db) => {
        const { study, studyKey } = await requireStudy(db, ctx.workspaceId, studyId);
        const newest = await EvidenceDeclarationRepository.newest(db, ctx.workspaceId, studyId);
        const declaration = newest ? declarationView(newest, studyKey) : null;
        const verdict = judgeAct(rightsOf(study, declaration), 'PLAY_NOTES', playTarget(utcToday()));
        // In the order `withActGrant` asks: this edition keeps evidence, the study is open, then the grant.
        const notes: GameStudyDetail['notes'] = !evidenceKeptHere()
            ? { allowed: false, reason: 'STUDY_LOCAL_ONLY' }
            : study.state === 'CLOSED'
              ? { allowed: false, reason: 'STUDY_CLOSED' }
              : verdict.allowed
                ? { allowed: true }
                : { allowed: false, reason: verdict.reason };
        return {
            ...studyView(study, studyKey),
            declaration,
            counts: {
                units: await EvidenceUnitRepository.count(db, ctx.workspaceId, studyId),
                items: await EvidenceItemRepository.count(db, ctx.workspaceId, studyId),
                claims: await EvidenceClaimRepository.count(db, ctx.workspaceId, studyId),
            },
            notes,
        };
    });
}

export async function getGameStudyDeclaration(ctx: WorkspaceRequestContext, studyId: string): Promise<{ declaration: GameStudyDeclarationView | null }> {
    return { declaration: (await getGameStudy(ctx, studyId)).declaration };
}

/** The file acts: what a study of files is for. */
const FILE_STUDY_ACTS = STUDY_ACTS.filter((a) => a !== 'PLAY_NOTES' && a !== 'PROTECTED_CONTENT');

/**
 * Declare a study. 403 with the cell's code for a study of files on a ground no file may be opened on (D81: tools open
 * the author's own games only), audited; 409 `STUDIES_FULL` at the bound. Nothing is declared of it yet: until
 * `declareGameStudy`, every act is refused `RIGHTS_BASIS_MISSING`.
 */
export async function createGameStudy(ctx: WorkspaceRequestContext, input: unknown): Promise<GameStudyView> {
    await assertMayWrite(ctx);
    const data = GameStudyInput.parse(input);
    const { basis, mode, ...texts } = data;
    if (mode === 'FILES' && !FILE_STUDY_ACTS.some((act) => RIGHTS_MATRIX[basis][act].state === 'ALLOW')) {
        // The plainest file act names the refusal: its cell says who would have to open it.
        const state = RIGHTS_MATRIX[basis].PLAIN_FILES.state;
        const refusal: StudyRefusalDetails = { reason: state === 'COUNSEL' ? 'RIGHTS_AWAITS_COUNSEL' : state === 'OWNER' ? 'RIGHTS_AWAITS_OWNER' : 'RIGHTS_ACT_NOT_ALLOWED', basis, act: 'PLAIN_FILES' };
        await auditRefusal(ctx, null, refusal);
        throw new StudyRefusedError(refusal);
    }
    let details;
    try {
        details = studyDetailsForStorage(texts);
    } catch (err) {
        textRefusal(err);
    }
    const studyKey = newStudyKey();
    return runInEvidenceRoom(ctx, async (db) => {
        await EvidenceStudyRepository.lockWorkspace(db, ctx.workspaceId);
        if ((await EvidenceStudyRepository.count(db, ctx.workspaceId)) >= STUDIES_PER_WORKSPACE_MAX) throw new ConflictError('This workspace holds as many studies as it may.', { reason: 'STUDIES_FULL', max: STUDIES_PER_WORKSPACE_MAX });
        const row = await EvidenceStudyRepository.create(db, ctx.workspaceId, { sealed: sealEvidence(details, studyKey), folderId: newFolderId(), basis, mode, oneGameKey: oneGameKey(ctx.workspaceId, details.title) });
        await EvidenceKeyRepository.create(db, ctx.workspaceId, row.id, studyKey);
        await logEvent(ctx, { action: 'GAME_STUDY_CREATED', entityType: 'EvidenceStudy', entityId: row.id, details: { basis, mode } }, { db });
        return studyView(row, studyKey);
    });
}

/**
 * State what is declared of a study: appended, and the newest counts. 400 `DECLARATION_INCOMPLETE` for a study of files
 * that leaves an answer out; 403 `COPY_NOT_LAWFUL`, `DUTY_NOT_TO_LOOK` or `RIGHTS_BASIS_MISMATCH`, audited and not
 * stored; 409 `STUDY_CLOSED`.
 */
export async function declareGameStudy(ctx: WorkspaceRequestContext, studyId: string, input: unknown): Promise<GameStudyDeclarationView> {
    await assertMayWrite(ctx);
    const data = GameStudyDeclarationInput.parse(input);
    const answers = { rightsHolder: data.rightsHolder ?? null, protection: data.protection ?? null, antiCheat: data.antiCheat ?? null, online: data.online ?? null, termsBarAnalysis: data.termsBarAnalysis ?? null };
    let details;
    try {
        details = declarationDetailsForStorage(data.details ?? {});
    } catch (err) {
        textRefusal(err);
    }
    // What the study is, read first and alone: the refusal below is audited after this transaction has ended.
    const study = await runInEvidenceRoom(ctx, async (db) => (await requireStudy(db, ctx.workspaceId, studyId)).study);
    if (study.state === 'CLOSED') throw new ConflictError('This study is closed.', { reason: 'STUDY_CLOSED' });
    if (study.mode === 'FILES') {
        const missing = (Object.keys(answers) as Array<keyof typeof answers>).filter((k) => answers[k] === null);
        if (missing.length > 0) throw new ValidationError('A study of files needs every answer.', { reason: 'DECLARATION_INCOMPLETE', missing });
    }
    const basis = study.basis as StudyBasis;
    const asked: RightsDeclaration = { studyId, basis, lawfulCopy: data.lawfulCopy, noDuty: data.noDuty, rightsHolder: answers.rightsHolder, protection: answers.protection, antiCheat: answers.antiCheat, online: answers.online, termsBarAnalysis: answers.termsBarAnalysis, stale: false, permission: null };
    const verdict = judgeAct(asked, 'PLAY_NOTES', playTarget(utcToday()));
    if (!verdict.allowed) {
        const refusal = refusalOf(verdict);
        await auditRefusal(ctx, studyId, refusal);
        throw new StudyRefusedError(refusal);
    }
    return runInEvidenceRoom(ctx, async (db) => {
        await EvidenceStudyRepository.lock(db, studyId);
        const { study: now, studyKey } = await requireStudy(db, ctx.workspaceId, studyId);
        if (now.state === 'CLOSED') throw new ConflictError('This study is closed.', { reason: 'STUDY_CLOSED' });
        if ((await EvidenceDeclarationRepository.count(db, ctx.workspaceId, studyId)) >= DECLARATIONS_PER_STUDY_MAX) throw new ConflictError('This study holds as many declarations as it may.', { reason: 'STUDY_FULL', what: 'declarations', max: DECLARATIONS_PER_STUDY_MAX });
        const row = await EvidenceDeclarationRepository.create(db, ctx.workspaceId, studyId, { lawfulCopy: data.lawfulCopy, noDuty: data.noDuty, ...answers, country: data.country, sealed: sealEvidence(details, studyKey) });
        // A new declaration is the answer to a stale one.
        if (now.state === 'STALE') await EvidenceStudyRepository.setState(db, ctx.workspaceId, studyId, 'OPEN');
        await logEvent(ctx, { action: 'GAME_STUDY_DECLARED', entityType: 'EvidenceStudy', entityId: studyId, details: { basis, country: data.country, declarationId: row.id } }, { db });
        return declarationView(row, studyKey);
    });
}

export interface StudyDeletionDeps {
    /** Where the app's data is; null: nowhere, and no folder is looked for. A test hands its own. */
    appData?: string | null;
}

/** Delete a study: its folder, then its rows and its key. The audit rows stay. */
export async function deleteGameStudy(ctx: WorkspaceRequestContext, studyId: string, deps: StudyDeletionDeps = {}): Promise<void> {
    // No "kept here" question: what a study holds may always be taken away, wherever it lies.
    assertStudiesOffered();
    await assertPermission(ctx, 'game.study');
    const { folderId } = await runInEvidenceRoom(ctx, async (db) => (await requireStudy(db, ctx.workspaceId, studyId)).study);
    // The folder first: a row deleted while its folder stayed would leave files nothing names any more.
    if (deps.appData === undefined) await removeEvidenceFolder(folderId);
    else await removeEvidenceFolder(folderId, deps.appData);
    await runInEvidenceRoom(ctx, async (db) => {
        await EvidenceStudyRepository.lock(db, studyId);
        const counts = { items: await EvidenceItemRepository.count(db, ctx.workspaceId, studyId), claims: await EvidenceClaimRepository.count(db, ctx.workspaceId, studyId) };
        if (!(await EvidenceStudyRepository.delete(db, ctx.workspaceId, studyId))) throw new NotFoundError('Study not found.');
        await logEvent(ctx, { action: 'GAME_STUDY_DELETED', entityType: 'EvidenceStudy', entityId: studyId, details: counts }, { db });
    });
}
