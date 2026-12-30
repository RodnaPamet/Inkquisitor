/**
 * THE PLAY INTERVIEW (Phase 17.2; D81, D75): the author plays a game, and the product asks what happened, what it cost,
 * what it gave and what they felt. Each answer is one PLAY_NOTE of the evidence room; the author marks what a note says
 * as a claim; "What I found" reads the kept claims back, through the logic engine. No model is called, no file of the
 * game is opened, and nothing reaches the bible.
 *
 * NOT THE INTERVIEW ENGINE. `InterviewSession`, `Question` and `Answer` live in the design room, and its prompts read
 * them: a note about someone else's game must not be among them. A sitting is an `EvidenceSession`, a question an
 * `EvidenceAsk`, an answer an `EvidenceItem`, every word sealed with the study's own key.
 *
 * EVERY WRITE COMES IN THROUGH `withActGrant(…, 'PLAY_NOTES', …)` (`game-studies.ts`): studies offered, `game.study`, an
 * edition that keeps evidence, then, in the room and under the study's lock, the newest declaration asked of
 * `assertActAllowed`. A study nothing is declared of is refused RIGHTS_BASIS_MISSING, and so no sitting starts; a
 * refused act is audited. Notes of play are open on every ground, OBSERVE_ONLY included; every tool act stays refused.
 *
 * WHAT IS KEPT, AND HOW:
 *   - an answer is a note, append-only: a correction is a new note naming the old one, and the question then names the
 *     new note. Its locator names the note itself, its first words as its quote;
 *   - the author may mark words of a note as the GAME'S OWN (a line it showed) or as SOMEONE ELSE'S (a quote of a guide):
 *     each is found in the note as it is kept, else refused QUOTE_NOT_IN_NOTE. Neither is ever sent to a model (17.3);
 *   - a mark is a claim, OBSERVED (INTENT_UNKNOWN for a question about why), made by the AUTHOR, citing the note, its
 *     words found in the note as it is kept; its slots are the move's, filled with the kinds the move accepts; a figure
 *     carries its unit, how many times it was seen, the version and the platform (NUMBER_INCOMPLETE otherwise);
 *   - an experiment is three notes and one EXPERIMENT item over them, cited by the claim it tests;
 *   - published writing is a WEB_PAGE item the author wrote down: we fetch nothing, so it carries no page hash and
 *     reads "not checked by Inkquisitor"; a quote of it is at most PUBLISHED_QUOTE_WORDS_MAX words;
 *   - a picture is pointed at (a time or a file's name), never imported.
 *
 * "DOWNLOAD MY NOTES" is built in the request from the rows and stored nowhere: evidence is not backed up, so the
 * author's own copy is this.
 *
 * LOCK ORDER: `withActGrant`'s (the study's lock), then rows; the audit row last. Audit rows hold ids, codes and counts,
 * never a word of a note.
 */
import { randomUUID } from 'node:crypto';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import {
    EvidenceAskRepository,
    EvidenceClaimRepository,
    EvidenceItemRepository,
    EvidenceKeyRepository,
    EvidenceSessionRepository,
    EvidenceStudyRepository,
    EvidenceUnitRepository,
    type EvidenceAskRow,
    type EvidenceClaimRow,
    type EvidenceItemRow,
    type EvidenceSessionRow,
    type EvidenceStudyRow,
    type EvidenceUnitRow,
} from '@/app-layer/repositories/evidence.repository';
import { AddUnitInput, AnswerInput, CorrectionInput, DecideInput, ExperimentInput, MarkInput, SetUnitInput, StartSessionInput, WebNoteInput } from '@/app-layer/schemas/game-study-play';
import { assertMayWrite, assertStudiesOffered, getGameStudy, withActGrant, type GameStudyDetail } from '@/app-layer/usecases/game-studies';
import { plainBlock } from '@/lib/bible/text';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { EVIDENCE_QUOTE_MAX_CHARS, FOLDED_QUOTE_MIN_CHARS, WEB_QUOTE_MAX_CHARS, evidenceKindsBehind, type ClaimStatus, type EvidenceKind } from '@/lib/game/dissection/evidence';
import { GAME_MOVE_GROUPS, gameCode, gameMoveOf, type GameMoveGroup } from '@/lib/game/dissection/vocabulary';
import { playTarget } from '@/lib/game/evidence/acts';
import { foldRoleName, foundInStudy, type FoundView } from '@/lib/game/evidence/found';
import { nextPlayQuestion, type ClaimSeen } from '@/lib/game/evidence/next-question';
import { PLAY_QUESTIONS_HASH, playTemplate, type PlayQuestionGroup } from '@/lib/game/evidence/play-questions';
import { runInEvidenceRoom, type EvidenceTx } from '@/lib/game/evidence/room';
import { openEvidence, sealEvidence } from '@/lib/game/evidence/seal';
import {
    askForStorage,
    claimForStorage,
    claimShapeOk,
    EvidenceTextError,
    itemForStorage,
    readAskDetails,
    readClaimDetails,
    readItemDetails,
    readStudyDetails,
    readUnitDetails,
    unitForStorage,
    type ClaimDetails,
    type ItemDetails,
    type MarkedSpan,
    type StudyDetails,
} from '@/lib/game/evidence/storage';
import {
    ASKS_PER_STUDY_MAX,
    CLAIMS_PER_STUDY_MAX,
    EXPERIMENT_TRIES,
    ITEMS_PER_STUDY_MAX,
    PUBLISHED_QUOTE_WORDS_MAX,
    SESSION_QUESTIONS_MAX,
    SESSION_QUESTIONS_MIN,
    SESSION_UNTIL_STOPPED_MAX,
    SESSIONS_PER_STUDY_MAX,
    UNITS_PER_STUDY_MAX,
    type AskState,
    type ClaimDecision,
    type PlayRefusal,
    type SessionLengthMode,
    type SessionState,
    type UnitState,
} from '@/lib/game/evidence/vocabulary';
import { utcToday } from '@/lib/launch/dates';
import { locateQuote } from '@/lib/sources/quote';

const today = (): string => utcToday();
/**
 * The latest day a person may name as today: UTC's next. The author names the day as their own clock has it, and east
 * of Greenwich that is tomorrow in UTC for hours of every night (one in Bulgaria at one in the morning).
 */
const latestOwnDay = (): string => utcToday(new Date(Date.now() + 24 * 60 * 60 * 1000));

/**
 * A request's body, read only once the door has said yes: a route hands its reader (`() => readJsonBody(req)`), a test
 * the value itself. So the hosted edition, and a person who may not study, get the same 403 or 404 whatever was sent,
 * a body that is not JSON included, and no body is read while the room's transaction is open.
 */
export type StudyBody = unknown | (() => Promise<unknown>);
const bodyOf = async (input: StudyBody): Promise<unknown> => (typeof input === 'function' ? (input as () => Promise<unknown>)() : input);
/** What the claims of one study cite, read at once: four citations a claim on average, the cut named. */
const CITATIONS_READ_MAX = CLAIMS_PER_STUDY_MAX * 4;
const newNoteId = (): string => randomUUID().replace(/-/g, '');

function refuse(status: 400 | 409, reason: PlayRefusal, message: string, details: Record<string, unknown> = {}): never {
    if (status === 400) throw new ValidationError(message, { reason, ...details });
    throw new ConflictError(message, { reason, ...details });
}

function textRefusal(err: unknown): never {
    if (err instanceof EvidenceTextError) throw new ValidationError('That cannot be kept as it is.', { reason: 'STUDY_TEXT_INVALID', field: err.field, problem: err.problem });
    throw err;
}

/** Sanitise and seal, or the 400 the text earned. */
function sealed<T>(make: () => Parameters<typeof sealEvidence<T>>[0], studyKey: string): string {
    try {
        return sealEvidence(make(), studyKey);
    } catch (err) {
        textRefusal(err);
    }
}

// ─── Views ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface UnitView {
    id: string;
    name: string;
    state: UnitState;
    position: number;
    /** A sitting has been about it. */
    discussed: boolean;
}

export interface SessionView {
    id: string;
    position: number;
    unitId: string | null;
    lengthMode: SessionLengthMode;
    questionsMax: number | null;
    captured: string;
    state: SessionState;
    asked: number;
    answered: number;
}

export interface AskView {
    id: string;
    sessionId: string;
    position: number;
    templateKey: string;
    group: PlayQuestionGroup | null;
    text: string;
    state: AskState;
    noteId: string | null;
    /** What an answer to it can lead to: the moves and kinds the mark form offers first. */
    leadsTo: { moves: string[]; roleKinds: string[] };
    /** A mark on its answer is about what the makers meant. */
    intent: boolean;
}

export interface NoteView {
    id: string;
    kind: 'PLAY_NOTE' | 'WEB_PAGE' | 'EXPERIMENT';
    /** The question it answered, as it was shown; null for a note that answered none. */
    question: string | null;
    askId: string | null;
    sessionId: string | null;
    date: string;
    text: string;
    marks: { gameWords: MarkedSpan[]; othersWords: MarkedSpan[] };
    picture: { at: string; file: string } | null;
    corrects: string | null;
    /** A newer note corrects this one: it stands, as what was written then, and is not offered to mark. */
    correctedBy: string | null;
    /** Published writing: where, and the quote kept as someone else's words. Never fetched. */
    web: { address: string; quote: string | null; checked: false } | null;
    /** An experiment: its question, its steps and the notes of its tries. */
    experiment: { question: string; steps: string[]; parts: string[] } | null;
    createdAt: string;
}

export interface ClaimView {
    id: string;
    code: string;
    move: string | null;
    group: GameMoveGroup | null;
    status: ClaimStatus;
    decision: ClaimDecision;
    text: string;
    quote: { itemId: string; start: number; end: number } | null;
    slots: Record<string, { name: string; kind: string }>;
    number: ClaimDetails['number'] | null;
    ownReading: boolean;
    cites: string[];
    /** How many different kinds of evidence stand behind it: a count, never a score. */
    kindsBehind: number;
    /** It says one thing causes another, so an experiment is offered. */
    offersExperiment: boolean;
    hasExperiment: boolean;
}

export interface StudyWorkbook {
    study: GameStudyDetail;
    units: UnitView[];
    sessions: SessionView[];
    /** The sitting under way and its question, if one is. */
    open: { session: SessionView; ask: AskView | null } | null;
    asks: AskView[];
    notes: NoteView[];
    claims: ClaimView[];
    found: FoundView;
    /** Which wording the questions were asked from. */
    questionsHash: string;
    /** A list was read to its bound and cut there: named, never silent. */
    truncated: { units: boolean; sessions: boolean; asks: boolean; notes: boolean; claims: boolean };
}

/** What the room holds of one study, opened. */
interface Opened {
    study: EvidenceStudyRow;
    details: StudyDetails;
    studyKey: string;
    units: Array<EvidenceUnitRow & { name: string }>;
    sessions: EvidenceSessionRow[];
    asks: Array<EvidenceAskRow & { text: string }>;
    items: Array<EvidenceItemRow & { details: ItemDetails }>;
    claims: Array<EvidenceClaimRow & { details: ClaimDetails; cites: string[] }>;
    truncated: StudyWorkbook['truncated'];
}

async function openStudy(db: EvidenceTx, workspaceId: string, studyId: string): Promise<Opened> {
    const study = await EvidenceStudyRepository.find(db, workspaceId, studyId);
    const studyKey = study ? await EvidenceKeyRepository.find(db, workspaceId, studyId) : null;
    if (!study || studyKey === null) throw new NotFoundError('Study not found.');
    const units = await EvidenceUnitRepository.list(db, workspaceId, studyId, UNITS_PER_STUDY_MAX + 1);
    const sessions = await EvidenceSessionRepository.list(db, workspaceId, studyId, SESSIONS_PER_STUDY_MAX + 1);
    const asks = await EvidenceAskRepository.list(db, workspaceId, studyId, ASKS_PER_STUDY_MAX + 1);
    const items = await EvidenceItemRepository.list(db, workspaceId, studyId, ITEMS_PER_STUDY_MAX + 1);
    const claims = await EvidenceClaimRepository.list(db, workspaceId, studyId, CLAIMS_PER_STUDY_MAX + 1);
    const citations = await EvidenceClaimRepository.citations(db, workspaceId, studyId, CITATIONS_READ_MAX + 1);
    const cites = new Map<string, string[]>();
    for (const c of citations.slice(0, CITATIONS_READ_MAX)) cites.set(c.claimId, [...(cites.get(c.claimId) ?? []), c.itemId]);
    const open = <T>(row: { sealed: string }, read: (doc: unknown) => T): T => read(openEvidence(row.sealed, studyKey));
    return {
        study,
        details: open(study, readStudyDetails),
        studyKey,
        units: units.slice(0, UNITS_PER_STUDY_MAX).map((u) => ({ ...u, name: open(u, readUnitDetails).name })),
        sessions: sessions.slice(0, SESSIONS_PER_STUDY_MAX),
        asks: asks.slice(0, ASKS_PER_STUDY_MAX).map((a) => ({ ...a, text: open(a, readAskDetails).text })),
        items: items.slice(0, ITEMS_PER_STUDY_MAX).map((i) => ({ ...i, details: open(i, readItemDetails) })),
        claims: claims.slice(0, CLAIMS_PER_STUDY_MAX).map((c) => ({ ...c, details: open(c, readClaimDetails), cites: cites.get(c.id) ?? [] })),
        truncated: {
            units: units.length > UNITS_PER_STUDY_MAX,
            sessions: sessions.length > SESSIONS_PER_STUDY_MAX,
            asks: asks.length > ASKS_PER_STUDY_MAX,
            notes: items.length > ITEMS_PER_STUDY_MAX,
            claims: claims.length > CLAIMS_PER_STUDY_MAX || citations.length > CITATIONS_READ_MAX,
        },
    };
}

const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

function askView(a: Opened['asks'][number]): AskView {
    const template = playTemplate(a.templateKey);
    return {
        id: a.id,
        sessionId: a.sessionId,
        position: a.position,
        templateKey: a.templateKey,
        group: template?.group ?? null,
        text: a.text,
        state: a.state as AskState,
        noteId: a.itemId,
        leadsTo: { moves: [...(template?.leadsTo.moves ?? [])], roleKinds: [...(template?.leadsTo.roleKinds ?? [])] },
        intent: template?.intent === true,
    };
}

function sessionView(s: EvidenceSessionRow, asks: Opened['asks']): SessionView {
    const mine = asks.filter((a) => a.sessionId === s.id);
    return {
        id: s.id,
        position: s.position,
        unitId: s.unitId,
        lengthMode: s.lengthMode as SessionLengthMode,
        questionsMax: s.questionsMax,
        captured: isoDay(s.captured),
        state: s.state as SessionState,
        asked: mine.length,
        answered: mine.filter((a) => a.state === 'ANSWERED').length,
    };
}

/** A move that says one thing leads to another: what an experiment can test. */
function saysACause(code: string, slots: Record<string, unknown>): boolean {
    if (!gameMoveOf(code)) return false;
    return ('takes' in slots && 'gives' in slots) || 'cause' in slots || 'needs' in slots;
}

function noteViews(o: Opened): NoteView[] {
    const askOf = new Map<string, Opened['asks'][number]>();
    // A question names its newest note; the notes it corrected answered it too.
    const byId = new Map(o.items.map((i) => [i.id, i]));
    for (const a of o.asks) {
        for (let id = a.itemId; id; id = byId.get(id)?.details.corrects ?? null) askOf.set(id, a);
    }
    const correctedBy = new Map<string, string>();
    for (const i of o.items) if (i.details.corrects) correctedBy.set(i.details.corrects, i.id);
    return o.items
        .filter((i) => i.kind === 'PLAY_NOTE' || i.kind === 'WEB_PAGE' || i.kind === 'EXPERIMENT')
        .map((i) => {
            const e = i.details.evidence;
            const a = askOf.get(i.id) ?? null;
            return {
                id: i.id,
                kind: i.kind as NoteView['kind'],
                question: a?.text ?? null,
                askId: a?.id ?? null,
                sessionId: e.kind === 'PLAY_NOTE' ? e.locator.sessionId : null,
                date: e.kind === 'PLAY_NOTE' ? e.locator.date : e.kind === 'WEB_PAGE' ? e.locator.date : isoDay(i.createdAt),
                text: i.details.text,
                marks: i.details.marks ?? { gameWords: [], othersWords: [] },
                picture: i.details.picture ?? null,
                corrects: i.details.corrects ?? null,
                correctedBy: correctedBy.get(i.id) ?? null,
                web: e.kind === 'WEB_PAGE' ? { address: e.locator.address, quote: e.locator.quote ?? null, checked: false as const } : null,
                experiment: e.kind === 'EXPERIMENT' ? { question: e.locator.question, steps: [...e.locator.steps], parts: [...e.locator.parts] } : null,
                createdAt: i.createdAt.toISOString(),
            };
        });
}

function claimViews(o: Opened): ClaimView[] {
    const kindOf = new Map(o.items.map((i) => [i.id, i.kind as EvidenceKind]));
    return o.claims.map((c) => {
        const move = gameMoveOf(c.code);
        const slots = c.details.slots ?? {};
        return {
            id: c.id,
            code: c.code,
            move: move?.code ?? null,
            group: move?.group ?? null,
            status: c.status as ClaimStatus,
            decision: c.decision as ClaimDecision,
            text: c.details.text,
            quote: c.details.quote ?? null,
            slots,
            number: c.details.number ?? null,
            ownReading: c.details.ownReading === true,
            cites: c.cites,
            kindsBehind: evidenceKindsBehind(c.cites.flatMap((id) => (kindOf.has(id) ? [{ kind: kindOf.get(id)! }] : []))),
            offersExperiment: saysACause(c.code, slots),
            hasExperiment: c.cites.some((id) => kindOf.get(id) === 'EXPERIMENT'),
        };
    });
}

function workbookOf(o: Opened, study: GameStudyDetail): StudyWorkbook {
    const sessions = o.sessions.map((s) => sessionView(s, o.asks));
    const asks = o.asks.map(askView);
    const discussed = new Set(o.sessions.flatMap((s) => (s.unitId ? [s.unitId] : [])));
    const openSession = sessions.find((s) => s.state === 'OPEN') ?? null;
    const claims = claimViews(o);
    return {
        study,
        units: o.units.map((u) => ({ id: u.id, name: u.name, state: u.state as UnitState, position: u.position, discussed: discussed.has(u.id) })),
        sessions,
        open: openSession ? { session: openSession, ask: asks.find((a) => a.sessionId === openSession.id && a.state === 'ASKED') ?? null } : null,
        asks,
        notes: noteViews(o),
        claims,
        found: foundInStudy({
            units: o.units.map((u) => ({ id: u.id, name: u.name, state: u.state as UnitState })),
            sessions: o.sessions.map((s) => ({ id: s.id, unitId: s.unitId })),
            claims: claims.filter((c) => c.decision === 'KEPT').map((c) => ({ id: c.id, code: c.code, slots: c.slots, noteId: c.quote?.itemId ?? null })),
            notes: o.items.flatMap((i) => (i.details.evidence.kind === 'PLAY_NOTE' ? [{ id: i.id, sessionId: i.details.evidence.locator.sessionId }] : [])),
        }),
        questionsHash: PLAY_QUESTIONS_HASH,
        truncated: o.truncated,
    };
}

/** The study and everything recorded in it, opened for the person who may read it. */
export async function getStudyWorkbook(ctx: WorkspaceRequestContext, studyId: string): Promise<StudyWorkbook> {
    const study = await getGameStudy(ctx, studyId);
    const opened = await runInEvidenceRoom(ctx, (db) => openStudy(db, ctx.workspaceId, studyId));
    return workbookOf(opened, study);
}

/** A write against the grant for notes of play, then the workbook as it stands after it. */
async function playWrite(ctx: WorkspaceRequestContext, studyId: string, work: (db: EvidenceTx, grant: Parameters<Parameters<typeof withActGrant>[4]>[1], o: Opened) => Promise<void>): Promise<StudyWorkbook> {
    await withActGrant(ctx, studyId, 'PLAY_NOTES', playTarget(today()), async (db, grant) => work(db, grant, await openStudy(db, ctx.workspaceId, studyId)));
    return getStudyWorkbook(ctx, studyId);
}

// ─── Parts ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** List a part of the game the author knows of. It is CUT ("not read yet") until the author says it was read. */
export async function addStudyUnit(ctx: WorkspaceRequestContext, studyId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const data = AddUnitInput.parse(body);
        const count = await EvidenceUnitRepository.count(db, ctx.workspaceId, studyId);
        if (count >= UNITS_PER_STUDY_MAX) throw new ConflictError('This study lists as many parts as it may.', { reason: 'STUDY_FULL', what: 'units', max: UNITS_PER_STUDY_MAX });
        const position = o.units.length === 0 ? 0 : Math.max(...o.units.map((u) => u.position)) + 1;
        await EvidenceUnitRepository.create(db, grant, ctx.workspaceId, studyId, { state: 'CUT', position, sealed: sealed(() => unitForStorage(data), o.studyKey) });
    });
}

export async function setStudyUnitState(ctx: WorkspaceRequestContext, studyId: string, unitId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, grant) => {
        const { state } = SetUnitInput.parse(body);
        if (!(await EvidenceUnitRepository.setState(db, grant, ctx.workspaceId, studyId, unitId, state))) refuse(400, 'UNIT_UNKNOWN', 'No such part of this study.');
    });
}

// ─── Sittings and their questions ───────────────────────────────────────────────────────────────────────────────────

function sessionRoom(s: EvidenceSessionRow, asked: number): number {
    return s.lengthMode === 'QUESTIONS' ? (s.questionsMax ?? SESSION_QUESTIONS_MIN) - asked : SESSION_UNTIL_STOPPED_MAX - asked;
}

/** What the picker is told about the study as it stands. */
function pickInput(o: Opened, sessionId: string, extra: { asked?: Array<{ templateKey: string; text: string; state: AskState }> } = {}) {
    const groupOfItem = new Map<string, PlayQuestionGroup | null>();
    const byId = new Map(o.items.map((i) => [i.id, i]));
    for (const a of o.asks) for (let id = a.itemId; id; id = byId.get(id)?.details.corrects ?? null) groupOfItem.set(id, playTemplate(a.templateKey)?.group ?? null);
    const claims: ClaimSeen[] = o.claims.map((c) => ({ code: c.code, slots: c.details.slots ?? {}, rejected: c.decision === 'REJECTED', askGroup: c.details.quote ? (groupOfItem.get(c.details.quote.itemId) ?? null) : null }));
    const asked = [...o.asks.map((a) => ({ templateKey: a.templateKey, text: a.text, state: a.state as AskState })), ...(extra.asked ?? [])];
    const inSitting = [...o.asks.filter((a) => a.sessionId === sessionId).map((a) => ({ templateKey: a.templateKey, text: a.text, state: a.state as AskState })), ...(extra.asked ?? [])];
    const discussed = new Set(o.sessions.flatMap((s) => (s.unitId ? [s.unitId] : [])));
    return { asked, sitting: inSitting, last: inSitting[inSitting.length - 1] ?? null, claims, parts: o.units.map((u) => ({ name: u.name, discussed: discussed.has(u.id) })) };
}

/** Ask the next question of a sitting, or end it DONE when its length is reached or nothing is left to ask. */
async function askNext(db: EvidenceTx, grant: Parameters<Parameters<typeof withActGrant>[4]>[1], ctx: WorkspaceRequestContext, o: Opened, session: EvidenceSessionRow, settled: { templateKey: string; text: string; state: AskState } | null): Promise<'ASKED' | 'DONE'> {
    const asked = o.asks.filter((a) => a.sessionId === session.id).length;
    const total = o.asks.length;
    const picked = sessionRoom(session, asked) > 0 && total < ASKS_PER_STUDY_MAX ? nextPlayQuestion(pickInput(o, session.id, settled ? { asked: [settled] } : {})) : null;
    if (picked === null) {
        await EvidenceSessionRepository.end(db, grant, ctx.workspaceId, o.study.id, session.id, 'DONE', new Date());
        return 'DONE';
    }
    await EvidenceAskRepository.create(db, grant, ctx.workspaceId, o.study.id, { sessionId: session.id, position: asked, templateKey: picked.templateKey, sealed: sealed(() => askForStorage({ text: picked.text }), o.studyKey) });
    return 'ASKED';
}

/**
 * Start a sitting: the part played, how long, the day of the play. One sitting at a time (409 SESSION_OPEN); refused
 * RIGHTS_BASIS_MISSING until the study's two questions are answered yes; 409 NOTHING_TO_ASK when every question of the
 * file has been asked in this study, and nothing is written.
 */
export async function startStudySession(ctx: WorkspaceRequestContext, studyId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const data = StartSessionInput.parse(body);
        const sittingLength = data.lengthMode === 'QUESTIONS' ? (data.questions ?? 10) : null;
        if (sittingLength !== null && (sittingLength < SESSION_QUESTIONS_MIN || sittingLength > SESSION_QUESTIONS_MAX)) refuse(400, 'SESSION_LENGTH_INVALID', 'A sitting asks five to thirty questions.', { min: SESSION_QUESTIONS_MIN, max: SESSION_QUESTIONS_MAX });
        if (data.captured > latestOwnDay()) refuse(400, 'SESSION_DATE_AHEAD', 'The day of the play is not ahead of today.');
        if (await EvidenceSessionRepository.open(db, ctx.workspaceId, studyId)) refuse(409, 'SESSION_OPEN', 'A sitting of this study is still open. Stop it first.');
        if (data.unitId !== null && !o.units.some((u) => u.id === data.unitId)) refuse(400, 'UNIT_UNKNOWN', 'No such part of this study.');
        const count = await EvidenceSessionRepository.count(db, ctx.workspaceId, studyId);
        if (count >= SESSIONS_PER_STUDY_MAX) throw new ConflictError('This study holds as many sittings as it may.', { reason: 'STUDY_FULL', what: 'sessions', max: SESSIONS_PER_STUDY_MAX });
        // A study that has asked all it may starts no sitting: one would end at once, with nothing asked.
        if (o.asks.length >= ASKS_PER_STUDY_MAX) throw new ConflictError('This study has asked as many questions as it may.', { reason: 'STUDY_FULL', what: 'asks', max: ASKS_PER_STUDY_MAX });
        const position = o.sessions.length === 0 ? 0 : Math.max(...o.sessions.map((s) => s.position)) + 1;
        // Asked before anything is written: a sitting that would ask nothing is never started.
        if (nextPlayQuestion(pickInput({ ...o, sessions: [...o.sessions] }, '')) === null) refuse(409, 'NOTHING_TO_ASK', 'Every question has been asked in this study.');
        const session = await EvidenceSessionRepository.create(db, grant, ctx.workspaceId, studyId, { position, unitId: data.unitId, lengthMode: data.lengthMode, questionsMax: sittingLength, captured: new Date(`${data.captured}T00:00:00.000Z`) });
        await askNext(db, grant, ctx, { ...o, sessions: [...o.sessions, session] }, session, null);
        await logEvent(ctx, { action: 'GAME_STUDY_SESSION_STARTED', entityType: 'EvidenceStudy', entityId: studyId, details: { sessionId: session.id, lengthMode: data.lengthMode, questionCount: sittingLength } }, { db });
    });
}

/** The question asked now in an open sitting, or the refusal that says why it cannot be answered. */
function openAsk(o: Opened, askId: string): { ask: Opened['asks'][number]; session: EvidenceSessionRow } {
    const ask = o.asks.find((a) => a.id === askId);
    if (!ask) throw new NotFoundError('Question not found.');
    const session = o.sessions.find((s) => s.id === ask.sessionId)!;
    if (session.state !== 'OPEN') refuse(409, 'SESSION_ENDED', 'This sitting has ended.');
    if (ask.state !== 'ASKED') refuse(409, 'QUESTION_ANSWERED', 'This question has been answered or skipped already.');
    return { ask, session };
}

/** Where words the author marked stand in a note as it is kept: exactly, else as the source library's check folds them. */
export function findInNote(words: string, note: string): MarkedSpan | null {
    const wanted = plainBlock(words);
    if (wanted === '') return null;
    const exact = note.indexOf(wanted);
    if (exact >= 0) return { start: exact, end: exact + wanted.length };
    return wanted.length >= FOLDED_QUOTE_MIN_CHARS ? locateQuote(wanted, note) : null;
}

/** A note's own locator: the note, and its first words as its quote, cut where the cut is stable. */
function noteLocator(id: string, sessionId: string, date: string, clean: string) {
    let end = Math.min(clean.length, EVIDENCE_QUOTE_MAX_CHARS);
    if (end < clean.length && end > 0 && /[\uD800-\uDBFF]/.test(clean[end - 1]!)) end--;
    while (end > 0 && /\s/.test(clean[end - 1]!)) end--;
    return { kind: 'PLAY_NOTE' as const, locator: { noteId: id, span: { start: 0, end }, sessionId, date, quote: clean.slice(0, end) } };
}

/** A note made fit to keep, its marked words found in it. */
function noteDocument(input: { text: string; marks?: { gameWords: string[]; othersWords: string[] }; picture?: { at: string; file: string } }, id: string, sessionId: string, date: string, corrects?: string) {
    const clean = plainBlock(input.text);
    if (clean === '') throw new ValidationError('An answer needs some words.', { reason: 'STUDY_TEXT_INVALID', field: 'text', problem: 'EMPTY' });
    const spans = (list: readonly string[]): MarkedSpan[] =>
        list.map((words) => {
            const at = findInNote(words, clean);
            if (at === null) refuse(400, 'QUOTE_NOT_IN_NOTE', 'Those words are not in the note.');
            return at;
        });
    const marks = input.marks ? { gameWords: spans(input.marks.gameWords), othersWords: spans(input.marks.othersWords) } : undefined;
    return () => itemForStorage({ evidence: noteLocator(id, sessionId, date, clean), text: clean, ...(marks ? { marks } : {}), ...(input.picture ? { picture: input.picture } : {}), ...(corrects ? { corrects } : {}) });
}

/** Answer the question asked now: one note, and the next question (or the sitting's end). */
export async function answerStudyQuestion(ctx: WorkspaceRequestContext, studyId: string, askId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const data = AnswerInput.parse(body);
        const { ask, session } = openAsk(o, askId);
        await assertItemRoom(db, ctx, studyId, 1);
        const id = newNoteId();
        await EvidenceItemRepository.create(db, grant, ctx.workspaceId, studyId, { id, kind: 'PLAY_NOTE', sealed: sealed(noteDocument(data, id, session.id, isoDay(session.captured)), o.studyKey) });
        if (!(await EvidenceAskRepository.settle(db, grant, ctx.workspaceId, studyId, ask.id, 'ANSWERED', id))) refuse(409, 'QUESTION_ANSWERED', 'This question has been answered or skipped already.');
        const settled = { ...ask, state: 'ANSWERED', itemId: id };
        await askNext(db, grant, ctx, { ...o, asks: o.asks.map((a) => (a.id === ask.id ? settled : a)) }, session, null);
    });
}

/** Skip the question asked now. It is not asked again in this study. */
export async function skipStudyQuestion(ctx: WorkspaceRequestContext, studyId: string, askId: string): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const { ask, session } = openAsk(o, askId);
        if (!(await EvidenceAskRepository.settle(db, grant, ctx.workspaceId, studyId, ask.id, 'SKIPPED', null))) refuse(409, 'QUESTION_ANSWERED', 'This question has been answered or skipped already.');
        await askNext(db, grant, ctx, { ...o, asks: o.asks.map((a) => (a.id === ask.id ? { ...a, state: 'SKIPPED' } : a)) }, session, null);
    });
}

/** Stop the sitting. What was answered stays; the question shown and not answered stays asked. */
export async function stopStudySession(ctx: WorkspaceRequestContext, studyId: string, sessionId: string): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const session = o.sessions.find((s) => s.id === sessionId);
        if (!session) throw new NotFoundError('Sitting not found.');
        if (!(await EvidenceSessionRepository.end(db, grant, ctx.workspaceId, studyId, sessionId, 'STOPPED', new Date()))) refuse(409, 'SESSION_ENDED', 'This sitting has ended.');
        await logEvent(ctx, { action: 'GAME_STUDY_SESSION_ENDED', entityType: 'EvidenceStudy', entityId: studyId, details: { sessionId, state: 'STOPPED', asked: o.asks.filter((a) => a.sessionId === sessionId).length } }, { db });
    });
}

async function assertItemRoom(db: EvidenceTx, ctx: WorkspaceRequestContext, studyId: string, more: number): Promise<void> {
    if ((await EvidenceItemRepository.count(db, ctx.workspaceId, studyId)) + more > ITEMS_PER_STUDY_MAX) throw new ConflictError('This study holds as many pieces of evidence as it may.', { reason: 'STUDY_FULL', what: 'items', max: ITEMS_PER_STUDY_MAX });
}

/** The newest note of a chain of corrections, or the refusal that says this one is not it. */
function noteToChange(o: Opened, itemId: string): Opened['items'][number] {
    const item = o.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundError('Note not found.');
    if (item.kind !== 'PLAY_NOTE' || item.details.evidence.kind !== 'PLAY_NOTE') refuse(400, 'NOT_A_NOTE', 'Only a note of play can be corrected or marked.');
    if (o.items.some((i) => i.details.corrects === itemId)) refuse(409, 'NOTE_CORRECTED', 'A newer note corrects this one.');
    return item;
}

/** Correct a note: a new note naming the old one. The old one stands, as what was written then. */
export async function correctStudyNote(ctx: WorkspaceRequestContext, studyId: string, itemId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const data = CorrectionInput.parse(body);
        const old = noteToChange(o, itemId);
        const loc = old.details.evidence.kind === 'PLAY_NOTE' ? old.details.evidence.locator : null;
        await assertItemRoom(db, ctx, studyId, 1);
        const id = newNoteId();
        await EvidenceItemRepository.create(db, grant, ctx.workspaceId, studyId, { id, kind: 'PLAY_NOTE', sealed: sealed(noteDocument(data, id, loc!.sessionId, loc!.date, old.id), o.studyKey) });
        await EvidenceAskRepository.moveToCorrection(db, grant, ctx.workspaceId, studyId, old.id, id);
    });
}

// ─── Marks, decisions, experiments ──────────────────────────────────────────────────────────────────────────────────

/**
 * Mark what a note says: a move, its slots filled from the study's roles or new ones, the exact words it rests on. A
 * claim, made by the AUTHOR, OBSERVED (INTENT_UNKNOWN on an answer to a question about why), PENDING until they keep it.
 */
export async function markStudyNote(ctx: WorkspaceRequestContext, studyId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const data = MarkInput.parse(body);
        const move = gameMoveOf(gameCode(data.move));
        if (!move) refuse(400, 'MOVE_UNKNOWN', 'That is not a move this product knows.');
        for (const [key, filler] of Object.entries(data.slots)) {
            const slot = move.slots.find((s) => s.key === key);
            if (!slot) refuse(400, 'SLOT_UNKNOWN', 'That move has no such slot.', { slot: key });
            if (!(slot.accepts as readonly string[]).includes(filler.kind)) refuse(400, 'SLOT_KIND_NOT_ACCEPTED', 'That slot does not take that kind.', { slot: key, kind: filler.kind });
        }
        const takes = data.slots.takes;
        const gives = data.slots.gives;
        if (takes && gives && takes.kind === gives.kind && foldRoleName(takes.name) === foldRoleName(gives.name)) refuse(400, 'SAME_TAKES_AND_GIVES', 'A thing does not turn into itself.');
        const missing = move.slots.filter((s) => s.required && !(s.key in data.slots)).map((s) => s.key);
        if (missing.length > 0) refuse(400, 'SLOT_REQUIRED', 'Fill every slot the move needs.', { slots: missing });
        const note = noteToChange(o, data.itemId);
        const at = findInNote(data.quote, note.details.text);
        if (at === null) refuse(400, 'QUOTE_NOT_IN_NOTE', 'Those words are not in the note.');
        let number: Record<string, unknown> | undefined;
        if (data.number) {
            const platform = data.number.platform?.trim() || o.details.platform;
            const absent = [...(data.number.unit?.trim() ? [] : ['unit']), ...(data.number.samples && data.number.samples >= 1 ? [] : ['samples']), ...(platform ? [] : ['platform'])];
            if (absent.length > 0) refuse(400, 'NUMBER_INCOMPLETE', 'A figure needs its unit and how many times you saw it.', { missing: absent });
            number = { value: data.number.value, unit: data.number.unit!, samples: data.number.samples!, gameVersion: o.details.version, platform };
        }
        const ask = o.asks.find((a) => a.itemId === note.id) ?? null;
        const status: ClaimStatus = ask && playTemplate(ask.templateKey)?.intent ? 'INTENT_UNKNOWN' : 'OBSERVED';
        if (!claimShapeOk(status, [note.id])) refuse(400, 'NOT_A_NOTE', 'That cannot be marked.');
        if ((await EvidenceClaimRepository.count(db, ctx.workspaceId, studyId)) >= CLAIMS_PER_STUDY_MAX) throw new ConflictError('This study holds as many claims as it may.', { reason: 'STUDY_FULL', what: 'claims', max: CLAIMS_PER_STUDY_MAX });
        const words = note.details.text.slice(at.start, at.end);
        await EvidenceClaimRepository.create(db, grant, ctx.workspaceId, studyId, {
            code: gameCode(move.code),
            status,
            madeBy: 'AUTHOR',
            itemIds: [note.id],
            sealed: sealed(() => claimForStorage({ text: words, ...(number ? { number } : {}), quote: { itemId: note.id, ...at }, slots: data.slots, ownReading: status === 'INTENT_UNKNOWN' && data.ownReading }), o.studyKey),
        });
    });
}

export async function decideStudyClaim(ctx: WorkspaceRequestContext, studyId: string, claimId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, _grant, o) => {
        const { decision } = DecideInput.parse(body);
        if (!o.claims.some((c) => c.id === claimId)) throw new NotFoundError('Claim not found.');
        if (!(await EvidenceClaimRepository.decide(db, ctx.workspaceId, claimId, decision, new Date()))) refuse(409, 'CLAIM_DECIDED', 'This claim is decided already.');
    });
}

/**
 * "Do it three times and write what followed": three notes and one EXPERIMENT item over them, cited by the claim. Only
 * for a claim that says one thing leads to another and is not rejected (409 EXPERIMENT_NOT_OFFERED), and once a claim
 * (409 EXPERIMENT_DONE), so that what it cites stays within 17.1's claim shape (`CLAIM_CITES_MAX`).
 */
export async function recordStudyExperiment(ctx: WorkspaceRequestContext, studyId: string, claimId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const data = ExperimentInput.parse(body);
        const claim = o.claims.find((c) => c.id === claimId);
        if (!claim) throw new NotFoundError('Claim not found.');
        if (!saysACause(claim.code, claim.details.slots ?? {}) || claim.decision === 'REJECTED') refuse(409, 'EXPERIMENT_NOT_OFFERED', 'An experiment is for a mark that says one thing leads to another.');
        // One experiment a mark, as the page offers it: a claim's citations stay within what 17.1's claim shape holds.
        if (claim.cites.some((id) => o.items.find((i) => i.id === id)?.kind === 'EXPERIMENT')) refuse(409, 'EXPERIMENT_DONE', 'This mark is tested by an experiment already.');
        const noted = claim.details.quote ? o.items.find((i) => i.id === claim.details.quote!.itemId) : undefined;
        const sessionId = noted?.details.evidence.kind === 'PLAY_NOTE' ? noted.details.evidence.locator.sessionId : null;
        if (sessionId === null) refuse(409, 'EXPERIMENT_NOT_OFFERED', 'An experiment is for a mark on a note of play.');
        if (data.on !== undefined && data.on > latestOwnDay()) refuse(400, 'SESSION_DATE_AHEAD', 'The day of the tries is not ahead of today.');
        await assertItemRoom(db, ctx, studyId, EXPERIMENT_TRIES + 1);
        const date = data.on ?? today();
        // The room lists a study's pieces by time and then id. Three tries written in one go may share a millisecond, so
        // their ids are drawn first and given out in order: they stand in the order they were tried either way.
        const parts = data.tries.map(() => newNoteId()).sort();
        for (const [i, tried] of data.tries.entries()) {
            const id = parts[i]!;
            await EvidenceItemRepository.create(db, grant, ctx.workspaceId, studyId, { id, kind: 'PLAY_NOTE', sealed: sealed(noteDocument({ text: tried }, id, sessionId, date), o.studyKey) });
        }
        const experiment = await EvidenceItemRepository.create(db, grant, ctx.workspaceId, studyId, {
            kind: 'EXPERIMENT',
            sealed: sealed(() => itemForStorage({ evidence: { kind: 'EXPERIMENT', locator: { question: data.question, steps: data.steps, parts } }, text: '' }), o.studyKey),
        });
        await EvidenceClaimRepository.cite(db, grant, ctx.workspaceId, studyId, claimId, experiment.id);
    });
}

// ─── Published writing ──────────────────────────────────────────────────────────────────────────────────────────────

const words = (text: string): number => text.split(/\s+/).filter((w) => w !== '').length;

/**
 * What a guide, a review or an interview says: its address, the day it was read and the author's own words. Nothing is
 * fetched (D81): the item carries no page hash and reads "not checked by Inkquisitor". A quote of it is someone else's
 * words, at most PUBLISHED_QUOTE_WORDS_MAX words.
 */
export async function addStudyWebNote(ctx: WorkspaceRequestContext, studyId: string, input: StudyBody): Promise<StudyWorkbook> {
    // Offered, allowed and kept here, before the body is read: the same 404 or 403 whatever was sent.
    await assertMayWrite(ctx);
    const body = await bodyOf(input);
    return playWrite(ctx, studyId, async (db, grant, o) => {
        const data = WebNoteInput.parse(body);
        const address = data.address.trim();
        const parsed = URL.canParse(address) ? new URL(address) : null;
        if (!parsed || parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') refuse(400, 'ADDRESS_INVALID', 'An address begins with https:// and holds no name or password.');
        if (data.readOn > latestOwnDay()) refuse(400, 'SESSION_DATE_AHEAD', 'The day it was read is not ahead of today.');
        const quote = data.quote === undefined ? undefined : plainBlock(data.quote);
        if (quote !== undefined && quote !== '') {
            if (words(quote) > PUBLISHED_QUOTE_WORDS_MAX || quote.length > WEB_QUOTE_MAX_CHARS) refuse(400, 'QUOTE_TOO_LONG', `A quote of published writing is at most ${PUBLISHED_QUOTE_WORDS_MAX} words.`, { max: PUBLISHED_QUOTE_WORDS_MAX });
            if (quote.length < FOLDED_QUOTE_MIN_CHARS) refuse(400, 'QUOTE_TOO_SHORT', 'A quote needs a few more words.', { min: FOLDED_QUOTE_MIN_CHARS });
        }
        await assertItemRoom(db, ctx, studyId, 1);
        await EvidenceItemRepository.create(db, grant, ctx.workspaceId, studyId, {
            kind: 'WEB_PAGE',
            sealed: sealed(() => itemForStorage({ evidence: { kind: 'WEB_PAGE', locator: { address: parsed.href, date: data.readOn, ...(quote ? { quote } : {}), pageSha256: null } }, text: data.words }), o.studyKey),
        });
    });
}

// ─── The author's own copy ──────────────────────────────────────────────────────────────────────────────────────────

const STATUS_WORDS: Readonly<Record<ClaimStatus, string>> = { OBSERVED: 'seen', WORKED_OUT: 'worked out', INTENT_UNKNOWN: 'why: not known' };
const DECISION_WORDS: Readonly<Record<ClaimDecision, string>> = { PENDING: 'not decided', KEPT: 'kept', REJECTED: 'rejected' };

/** A line of Markdown that cannot become markup: every character Markdown reads is escaped. */
const md = (text: string): string => text.replace(/([\\`*_{}[\]()#+\-.!|<>~=&])/g, '\\$1');

/**
 * The author's notes and claims of one study, as Markdown, built in the request from the rows and stored nowhere.
 * `{ fileName, markdown }`; the file's name holds no word of the game.
 */
export async function downloadStudyNotes(ctx: WorkspaceRequestContext, studyId: string): Promise<{ fileName: string; markdown: string }> {
    assertStudiesOffered();
    await assertPermission(ctx, 'game.study');
    const w = await getStudyWorkbook(ctx, studyId);
    const out: string[] = [];
    out.push(`# ${md(w.study.title)}`, '', `Version ${md(w.study.version)}${w.study.platform ? `, ${md(w.study.platform)}` : ''}.`, '');
    out.push('These are your own notes of play. Evidence is not backed up: this file is your copy.', '');
    out.push('## Notes', '');
    const sessionNo = new Map(w.sessions.map((s) => [s.id, s.position + 1]));
    for (const n of w.notes) {
        if (n.kind === 'PLAY_NOTE') {
            out.push(`### ${n.question ? md(n.question) : 'A note'}`, '', `Sitting ${n.sessionId ? (sessionNo.get(n.sessionId) ?? '?') : '?'}, ${n.date}${n.correctedBy ? ' (corrected later)' : ''}${n.corrects ? ' (a correction)' : ''}`, '');
            for (const line of n.text.split('\n')) out.push(`> ${md(line)}`);
            if (n.marks.gameWords.length > 0) out.push('', `The game's own words: ${n.marks.gameWords.map((s) => `"${md(n.text.slice(s.start, s.end))}"`).join(', ')}`);
            if (n.marks.othersWords.length > 0) out.push('', `Someone else's words: ${n.marks.othersWords.map((s) => `"${md(n.text.slice(s.start, s.end))}"`).join(', ')}`);
            if (n.picture) out.push('', `A picture you keep yourself: ${md([n.picture.at, n.picture.file].filter((x) => x !== '').join(', '))}`);
            out.push('');
        } else if (n.kind === 'WEB_PAGE' && n.web) {
            out.push(`### Published writing, read on ${n.date}`, '', `${md(n.web.address)} (not checked by Inkquisitor)`, '');
            if (n.web.quote) out.push(`Someone else's words: "${md(n.web.quote)}"`, '');
            for (const line of n.text.split('\n')) out.push(`> ${md(line)}`);
            out.push('');
        } else if (n.kind === 'EXPERIMENT' && n.experiment) {
            out.push(`### An experiment: ${md(n.experiment.question)}`, '', ...n.experiment.steps.map((s, i) => `${i + 1}\\. ${md(s)}`), '');
        }
    }
    out.push('## What you marked', '');
    if (w.claims.length === 0) out.push('Nothing yet.', '');
    for (const c of w.claims) {
        out.push(`- ${md(c.text)} (${c.move ? md(c.move.toLowerCase().split('_').join(' ')) : md(c.code)}; ${STATUS_WORDS[c.status]}; ${DECISION_WORDS[c.decision]}${c.ownReading ? '; your own reading' : ''})`);
        for (const [slot, f] of Object.entries(c.slots)) out.push(`  - ${md(slot)}: ${md(f.name)} (${md(f.kind.toLowerCase())})`);
        if (c.number) out.push(`  - ${c.number.value} ${md(c.number.unit)}, seen ${c.number.samples} times, version ${md(c.number.gameVersion)}, ${md(c.number.platform)}`);
    }
    out.push('');
    await logEvent(ctx, { action: 'GAME_STUDY_NOTES_DOWNLOADED', entityType: 'EvidenceStudy', entityId: studyId, details: { noteCount: w.notes.length, claimCount: w.claims.length } });
    return { fileName: 'study-notes.md', markdown: out.join('\n') };
}

export { GAME_MOVE_GROUPS };
