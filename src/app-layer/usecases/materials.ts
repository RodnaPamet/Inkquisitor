/**
 * SUBMISSION AND LAUNCH MATERIALS (Phase 6.3, D40): a book's logline, synopsis, query letter, blurb, comparable
 * titles, series potential, store description and keywords, and the workspace's author bio — each a short
 * interview, then a draft assembled ONLY from the author's answers and the book's bible facts, every sentence
 * citing its sources, for the author to edit. This is the one place the product drafts text; it is not
 * manuscript prose (D3), and NOTHING here writes a scene, a chapter, a bible field or the book's logline (the
 * logline changes only through the book PATCH): its writes are the five material tables and the audit trail.
 *
 *   ANSWERS   append-only revisions under the material's lock (`material:<bookId>:<kind>`; the bio's under
 *             `author-bio:<workspaceId>`), sanitised and encrypted; an unchanged answer writes nothing.
 *   DRAFT     `bible.edit` (the bio: `authorBio.edit`). In this order, before anything is sent: the required
 *             questions answered (rule 5: a question the book answers — its logline, genre, audience — counts
 *             as answered and the book's field is the source) or 409 NOT_READY naming them; a call can be made
 *             (503 AI_UNAVAILABLE naming the reason); the material's D11 gate (503 MATERIAL_NOT_EVALUATED
 *             naming it); the blocks fitted inside the per-call budget (the facts halved until they fit, else
 *             409 CALL_OVER_BUDGET); the kill switch (503) and the month's ceiling (409 WORKSPACE_CEILING); the
 *             author's confirmation of the "at most" (409 ESTIMATE_CHANGED with the figure); the model-call
 *             minute (429). Then ONE call, outside every transaction; every sentence validated
 *             (`validateMaterialOutput`); none kept is 409 NOTHING_GROUNDED and stores nothing; else the next
 *             version, origin DRAFT, under the lock, audit last (ids, counts and codes only).
 *   EDIT      the author's items against the version they edited (409 VERSION_CONFLICT otherwise), by the
 *             stable sentence-id rule (`applyEdit`); an edit that changes nothing writes nothing.
 *   VARIANTS  named per-agent query letters: the agent's name and a personal line, each a variant of one
 *             version of the book's query letter (optimistic `version`, 409 VERSION_CONFLICT).
 */
import { isModelRefusal } from '@/lib/model-refusal';
import type { Prisma } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import {
    AuthorBioAnswerRepository,
    AuthorBioVersionRepository,
    MaterialAnswerRepository,
    MaterialLocks,
    MaterialSourceRepository,
    MaterialVersionRepository,
    QueryLetterVariantRepository,
    type VersionWrite,
} from '@/app-layer/repositories/materials.repository';
import { AiUnavailableError } from '@/lib/ai/errors';
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '@/lib/errors/types';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { materialWorstCase } from '@/lib/materials/cost';
import { applyEdit, draftIds } from '@/lib/materials/edit';
import { defaultMaterialDrafter, type MaterialDrafter } from '@/lib/materials/model-seam';
import { MATERIAL_COST_BUDGET_MICRO_USD, MATERIAL_PROMPT_VERSION, materialBlocks, taggedSources, type MaterialBookInput, type MaterialInput } from '@/lib/materials/prompt';
import { materialGate, type MaterialGateVerdict } from '@/lib/materials/record-gate';
import { decodeMaterialContent, sanitiseMaterialAnswerForStorage, sanitiseMaterialContentForStorage, sanitiseQueryVariantForStorage } from '@/lib/materials/storage';
import { checkStores, type StoreCheck } from '@/lib/materials/store-limits';
import { validateMaterialOutput } from '@/lib/materials/validate';
import {
    BOOK_MATERIAL_KINDS,
    MATERIAL_ANSWER_REVISIONS_MAX,
    MATERIAL_BIBLE_NAMES_MAX,
    MATERIAL_FACTS_MAX,
    MATERIAL_QUESTIONS,
    MATERIAL_TIERS,
    MATERIAL_VERSIONS_MAX,
    MATERIAL_VERSIONS_PAGE,
    QUERY_VARIANTS_MAX,
    questionOf,
    type BookMaterialKind,
    type MaterialBlocker,
    type MaterialItem,
    type MaterialKind,
    type MaterialRefusal,
} from '@/lib/materials/vocabulary';
import { chargeModelCalls } from '@/lib/security/model-call-rate-limit';
import { requireNovel } from './bible-common';
import { deploymentPackRecordMode } from './interview-packs';
import { modelBudgetState, modelUnavailableReason } from './model-calls';
import { assertFeature } from './entitlements';
import { UsageRepository } from '@/app-layer/repositories/billing.repository';
import { periodStartOf } from '@/lib/ai/call-record';
import { bookIsWritable, requireWritableNovel } from './book-writability';

export interface MaterialsDeps {
    drafter?: (ctx: WorkspaceRequestContext, kind: MaterialKind) => MaterialDrafter;
    recordMode?: PackRecordMode;
    gate?: (kind: MaterialKind) => MaterialGateVerdict;
    charge?: (workspaceId: string, calls: number) => void;
    /** A call's worst case (tests: a figure of their own). */
    worstCase?: (kind: MaterialKind, blocks: readonly AuthorDataBlock[]) => number;
}

// ─── Views ─────────────────────────────────────────────────────────

/** What one cited source is, for the reader: the question an answer answered, a fact, a book field. */
export type CitationView =
    | { type: 'ANSWER'; id: string; question: string; text: string; current: boolean }
    | { type: 'FACT'; id: string; text: string; live: boolean }
    | { type: 'BOOK'; id: string }
    | { type: 'MISSING'; id: string };

export interface VersionView {
    versionNumber: number;
    origin: 'DRAFT' | 'EDIT';
    baseVersion: number | null;
    items: MaterialItem[];
    /** The sources the items cite, keyed `<type>:<id>`. */
    citations: Record<string, CitationView>;
    costMicroUsd: number;
    refusals: Partial<Record<MaterialRefusal, number>>;
    createdAt: string;
}

export interface QuestionView {
    key: string;
    text: string;
    required: boolean;
    lines: boolean;
    /** Rule 5: the book holds this (its logline, genre or audience); the question is not asked. */
    answeredByBook: string | null;
    answer: { text: string; revision: number } | null;
}

export type DraftAvailability = { available: true; worstMicroUsd: number } | { available: false; reason: MaterialBlocker; missing?: string[] };

export interface MaterialCard {
    kind: MaterialKind;
    questions: QuestionView[];
    /** Every required question is answered (or answered by the book). */
    ready: boolean;
    latest: VersionView | null;
    versionCount: number;
    draft: DraftAvailability;
}

export interface QueryVariantView {
    id: string;
    agentName: string;
    personalLine: string;
    basedOnVersion: number;
    version: number;
    /** The query letter's items this variant is built on (that version's). */
    letter: MaterialItem[];
    /** A newer query letter version exists. */
    outdated: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface MaterialsPage {
    book: { title: string; logline: string | null; genre: string | null; audience: string | null };
    canEdit: boolean;
    materials: MaterialCard[];
    queryVariants: QueryVariantView[];
    /** The store validator over the newest store description and keywords (and the author's categories). */
    stores: StoreCheck[];
    /**
     * The workspace's author bio, shown on every book (reused, D40): its newest version. `shared`: the viewer may read
     * it (`workspace.shared`); false for a collaborator, who is shown neither the bio nor whether one exists (A-76).
     */
    bio: { latest: VersionView | null; canEdit: boolean; shared: boolean };
}

// ─── Reading ───────────────────────────────────────────────────────

interface AnswerSlot {
    id: string;
    questionKey: string;
    revision: number;
    text: string;
}

function bookFieldOf(book: MaterialBookInput, field: string | undefined): string | null {
    if (field !== 'logline' && field !== 'genre' && field !== 'audience') return null;
    const v = book[field];
    return v && v.trim() ? v : null;
}

/** The questions a draft still needs (rule 5: a field the book holds answers its question). */
function missingOf(kind: MaterialKind, answers: readonly AnswerSlot[], book: MaterialBookInput | null): string[] {
    const answered = new Set(answers.filter((a) => a.text.trim() !== '').map((a) => a.questionKey));
    return MATERIAL_QUESTIONS[kind].filter((q) => q.required && !answered.has(q.key) && !(book && bookFieldOf(book, q.answeredByBook))).map((q) => q.key);
}

function questionsView(kind: MaterialKind, answers: readonly AnswerSlot[], book: MaterialBookInput | null): QuestionView[] {
    const byKey = new Map(answers.map((a) => [a.questionKey, a] as const));
    return MATERIAL_QUESTIONS[kind].map((q) => {
        const a = byKey.get(q.key);
        return {
            key: q.key,
            text: q.text,
            required: q.required,
            lines: q.lines === true,
            answeredByBook: book && bookFieldOf(book, q.answeredByBook) ? (q.answeredByBook ?? null) : null,
            answer: a && a.text.trim() !== '' ? { text: a.text, revision: a.revision } : null,
        };
    });
}

/** The call's input: the answers given (a question the book answers sends the book's field, not the answer). */
function materialInput(kind: MaterialKind, answers: readonly AnswerSlot[], facts: ReadonlyArray<{ id: string; statement: string }>, book: MaterialBookInput | null): MaterialInput {
    const sent = answers.filter((a) => a.text.trim() !== '' && !(book && bookFieldOf(book, questionOf(kind, a.questionKey)?.answeredByBook)));
    return { kind, answers: sent.map((a) => ({ id: a.id, questionKey: a.questionKey, text: a.text })), facts: book ? facts : [], book };
}

/** The blocks inside the per-call budget: every fact shown, then halved until it fits; null when none does. */
function fitBlocks(input: MaterialInput, worst: (b: readonly AuthorDataBlock[]) => number): { blocks: AuthorDataBlock[]; sources: ReturnType<typeof taggedSources>; worstMicroUsd: number } | null {
    for (let n = input.facts.length; ; n = Math.floor(n / 2)) {
        const sources = taggedSources(input, n);
        const blocks = materialBlocks(input.kind, sources);
        const w = worst(blocks);
        if (w <= MATERIAL_COST_BUDGET_MICRO_USD[input.kind]) return { blocks, sources, worstMicroUsd: w };
        if (n === 0) return null;
    }
}

function worstOf(deps: MaterialsDeps, kind: MaterialKind): (b: readonly AuthorDataBlock[]) => number {
    return deps.worstCase ? (b) => deps.worstCase!(kind, b) : (b) => materialWorstCase(kind, b);
}

function gateOf(deps: MaterialsDeps, kind: MaterialKind): MaterialGateVerdict {
    return deps.gate ? deps.gate(kind) : materialGate(kind, deps.recordMode ?? deploymentPackRecordMode());
}

/** Whether a draft can be made now, and at most for how much (the page's figure); no call, no write. */
function availability(kind: MaterialKind, input: MaterialInput, missing: readonly string[], deps: MaterialsDeps): DraftAvailability {
    if (missing.length > 0) return { available: false, reason: 'NOT_READY', missing: [...missing] };
    if (modelUnavailableReason()) return { available: false, reason: 'AI_UNAVAILABLE' };
    if (!gateOf(deps, kind).mounted) return { available: false, reason: 'NOT_EVALUATED' };
    const fitted = fitBlocks(input, worstOf(deps, kind));
    return fitted ? { available: true, worstMicroUsd: fitted.worstMicroUsd } : { available: false, reason: 'CALL_OVER_BUDGET' };
}

function versionView(kind: MaterialKind, row: { versionNumber: number; origin: string; baseVersion: number | null; content: string; costMicroUsd: bigint; refusals: Prisma.JsonValue; createdAt: Date }, citations: Map<string, CitationView>): VersionView {
    const items = decodeMaterialContent(kind, row.content);
    const cited: Record<string, CitationView> = {};
    for (const item of items)
        for (const s of item.sources) {
            const key = `${s.type}:${s.id}`;
            cited[key] = citations.get(key) ?? (s.type === 'BOOK' ? { type: 'BOOK', id: s.id } : { type: 'MISSING', id: s.id });
        }
    const refusals = row.refusals && typeof row.refusals === 'object' && !Array.isArray(row.refusals) ? (row.refusals as Partial<Record<MaterialRefusal, number>>) : {};
    return {
        versionNumber: row.versionNumber,
        origin: row.origin === 'EDIT' ? 'EDIT' : 'DRAFT',
        baseVersion: row.baseVersion,
        items,
        citations: cited,
        costMicroUsd: Number(row.costMicroUsd),
        refusals,
        createdAt: row.createdAt.toISOString(),
    };
}

function citedIds(kind: MaterialKind, contents: readonly string[]): { answers: string[]; facts: string[] } {
    const answers = new Set<string>();
    const facts = new Set<string>();
    for (const c of contents)
        for (const item of decodeMaterialContent(kind, c))
            for (const s of item.sources) {
                if (s.type === 'ANSWER') answers.add(s.id);
                else if (s.type === 'FACT') facts.add(s.id);
            }
    return { answers: [...answers], facts: [...facts] };
}

/** The sources a book's versions cite, read once: each answer as it was, with whether it is still the answer. */
async function bookCitations(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, rows: ReadonlyArray<{ kind: string; content: string }>, current: ReadonlySet<string>): Promise<Map<string, CitationView>> {
    const answerIds = new Set<string>();
    const factIds = new Set<string>();
    for (const r of rows) {
        const ids = citedIds(r.kind as MaterialKind, [r.content]);
        ids.answers.forEach((id) => answerIds.add(id));
        ids.facts.forEach((id) => factIds.add(id));
    }
    const out = new Map<string, CitationView>();
    for (const a of await MaterialSourceRepository.answersByIds(db, ctx.workspaceId, bookId, [...answerIds])) {
        out.set(`ANSWER:${a.id}`, { type: 'ANSWER', id: a.id, question: questionOf(a.kind as MaterialKind, a.questionKey)?.text ?? a.questionKey, text: a.text, current: current.has(a.id) });
    }
    for (const f of await MaterialSourceRepository.factsByIds(db, ctx.workspaceId, bookId, [...factIds])) {
        out.set(`FACT:${f.id}`, { type: 'FACT', id: f.id, text: f.statement, live: f.supersededAt === null });
    }
    return out;
}

function bookInputOf(book: { title: string; logline: string | null; genre: string | null; audience: string | null }): MaterialBookInput {
    return { title: book.title, logline: book.logline ?? null, genre: book.genre ?? null, audience: book.audience ?? null };
}

async function readFacts(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string) {
    return (await MaterialSourceRepository.bibleFacts(db, ctx.workspaceId, bookId, MATERIAL_FACTS_MAX + 1)).slice(0, MATERIAL_FACTS_MAX);
}

function assertBookKind(kind: string): asserts kind is BookMaterialKind {
    if (!(BOOK_MATERIAL_KINDS as readonly string[]).includes(kind)) throw new NotFoundError('Material not found.');
}

function storeMeta(versions: ReadonlyMap<string, MaterialItem[]>, categories: string | null) {
    const description = versions.get('STORE_DESCRIPTION');
    const paragraphs: string[] = [];
    for (const item of description ?? []) {
        if (item.para || paragraphs.length === 0) paragraphs.push(item.text);
        else paragraphs[paragraphs.length - 1] += ` ${item.text}`;
    }
    return {
        description: paragraphs.length > 0 ? paragraphs.join('\n\n') : null,
        keywords: (versions.get('KEYWORDS') ?? []).map((i) => i.text),
        categories: (categories ?? '').split('\n').filter((c) => c.trim() !== ''),
    };
}

/** The Materials page (`bible.view`): every material's interview, newest version, draft availability; the variants; the stores; the bio. */
export async function getMaterialsPage(ctx: WorkspaceRequestContext, bookId: string, deps: MaterialsDeps = {}): Promise<MaterialsPage> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        const book = bookInputOf(await requireNovel(db, ctx, bookId));
        const answers = await MaterialAnswerRepository.latest(db, ctx.workspaceId, bookId);
        const latest = await MaterialVersionRepository.latestOfEach(db, ctx.workspaceId, bookId);
        const facts = await readFacts(db, ctx, bookId);
        const current = new Set(answers.map((a) => a.id));
        const citations = await bookCitations(db, ctx, bookId, latest, current);
        const latestByKind = new Map(latest.map((v) => [v.kind, v] as const));

        const materials: MaterialCard[] = BOOK_MATERIAL_KINDS.map((kind) => {
            const mine = answers.filter((a) => a.kind === kind);
            const missing = missingOf(kind, mine, book);
            const row = latestByKind.get(kind);
            return {
                kind,
                questions: questionsView(kind, mine, book),
                ready: missing.length === 0,
                latest: row ? versionView(kind, row, citations) : null,
                versionCount: row?.versionNumber ?? 0,
                draft: availability(kind, materialInput(kind, mine, facts, book), missing, deps),
            };
        });

        const variants = await QueryLetterVariantRepository.list(db, ctx.workspaceId, bookId, QUERY_VARIANTS_MAX);
        const queryVariants = await variantViews(db, ctx, bookId, variants, latestByKind.get('QUERY_LETTER')?.versionNumber ?? 0);

        const items = new Map(BOOK_MATERIAL_KINDS.map((k) => [k, latestByKind.has(k) ? decodeMaterialContent(k, latestByKind.get(k)!.content) : []] as const));
        const categories = answers.find((a) => a.kind === 'KEYWORDS' && a.questionKey === 'categories')?.text ?? null;

        // Phase 7.3 (D46): the workspace's bio is not shown to a collaborator (it reads one book's materials).
        const bioRow = ctx.permissions.workspace.shared ? await AuthorBioVersionRepository.latest(db, ctx.workspaceId) : null;
        const bioCitations = bioRow ? await bioCitationsOf(db, ctx, [bioRow.content], new Set((await AuthorBioAnswerRepository.latest(db, ctx.workspaceId)).map((a) => a.id))) : new Map<string, CitationView>();

        return {
            book,
            // The 7.1 review (#97): a book read-only on the plan offers no edit.
            canEdit: ctx.permissions.bible.edit && (await bookIsWritable(db, ctx.workspaceId, bookId)),
            materials,
            queryVariants,
            stores: checkStores(storeMeta(items, categories)),
            bio: { latest: bioRow ? versionView('AUTHOR_BIO', bioRow, bioCitations) : null, canEdit: ctx.permissions.authorBio.edit, shared: ctx.permissions.workspace.shared },
        };
    });
}

async function variantViews(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, rows: Awaited<ReturnType<typeof QueryLetterVariantRepository.list>>, newest: number): Promise<QueryVariantView[]> {
    const numbers = [...new Set(rows.map((r) => r.basedOnVersion))];
    const versions = new Map((await MaterialVersionRepository.findNumbers(db, ctx.workspaceId, bookId, 'QUERY_LETTER', numbers)).map((v) => [v.versionNumber, decodeMaterialContent('QUERY_LETTER', v.content)] as const));
    return rows.map((r) => ({
        id: r.id,
        agentName: r.agentName,
        personalLine: r.personalLine,
        basedOnVersion: r.basedOnVersion,
        version: r.version,
        letter: versions.get(r.basedOnVersion) ?? [],
        outdated: r.basedOnVersion < newest,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
    }));
}

// ─── Answers ───────────────────────────────────────────────────────

function assertKnownKeys(kind: MaterialKind, input: { answers: ReadonlyArray<{ key: string }> }): void {
    const seen = new Set<string>();
    for (const a of input.answers) {
        if (!questionOf(kind, a.key)) throw new ValidationError('That question is not one of this material’s.', { reason: 'QUESTION_UNKNOWN', key: a.key });
        if (seen.has(a.key)) throw new ValidationError('A question is answered twice.', { reason: 'QUESTION_DUPLICATE', key: a.key });
        seen.add(a.key);
    }
}

/** Save a material's answers (`bible.edit`): each changed one as its next revision; an unchanged one writes nothing. */
export async function saveMaterialAnswers(ctx: WorkspaceRequestContext, bookId: string, kind: string, input: { answers: ReadonlyArray<{ key: string; text: string }> }): Promise<MaterialCard> {
    await assertPermission(ctx, 'bible.edit');
    assertBookKind(kind);
    assertKnownKeys(kind, input);
    await runInWorkspaceContext(ctx, async (db) => {
        await requireWritableNovel(db, ctx, bookId);
        await MaterialLocks.lockMaterial(db, bookId, kind);
        const latest = new Map((await MaterialAnswerRepository.latest(db, ctx.workspaceId, bookId, kind)).map((a) => [a.questionKey, a] as const));
        let saved = 0;
        for (const a of input.answers) {
            const text = sanitiseMaterialAnswerForStorage(a.text, questionOf(kind, a.key)!.lines === true);
            const was = latest.get(a.key);
            if ((was?.text ?? '') === text) continue;
            const revision = (was?.revision ?? 0) + 1;
            if (revision > MATERIAL_ANSWER_REVISIONS_MAX) throw new ConflictError('This answer has been revised as often as it can be.', { reason: 'ANSWER_REVISIONS_SPENT', key: a.key });
            await MaterialAnswerRepository.create(db, ctx.workspaceId, { bookId, kind, questionKey: a.key, revision, text, createdById: ctx.userId });
            saved++;
        }
        if (saved > 0) await logEvent(ctx, { action: 'MATERIAL_ANSWERED', entityType: 'Book', entityId: bookId, details: { kind, saved } }, { db });
    });
    return materialCard(ctx, bookId, kind);
}

/** One material's card, read again (after a write). */
async function materialCard(ctx: WorkspaceRequestContext, bookId: string, kind: BookMaterialKind, deps: MaterialsDeps = {}): Promise<MaterialCard> {
    return runInWorkspaceContext(ctx, async (db) => {
        const book = bookInputOf(await requireNovel(db, ctx, bookId));
        const answers = await MaterialAnswerRepository.latest(db, ctx.workspaceId, bookId, kind);
        const row = await MaterialVersionRepository.latest(db, ctx.workspaceId, bookId, kind);
        const facts = await readFacts(db, ctx, bookId);
        const citations = row ? await bookCitations(db, ctx, bookId, [row], new Set(answers.map((a) => a.id))) : new Map<string, CitationView>();
        const missing = missingOf(kind, answers, book);
        return {
            kind,
            questions: questionsView(kind, answers, book),
            ready: missing.length === 0,
            latest: row ? versionView(kind, row, citations) : null,
            versionCount: row?.versionNumber ?? 0,
            draft: availability(kind, materialInput(kind, answers, facts, book), missing, deps),
        };
    });
}

// ─── The draft (shared by a book's materials and the bio) ──────────

interface DraftTarget {
    kind: MaterialKind;
    bookId: string | null;
    /** Reads what the call is made from (in a workspace transaction). */
    read(db: PrismaTx): Promise<{ input: MaterialInput; missing: string[]; bibleNames?: string[] }>;
    lock(db: PrismaTx): Promise<void>;
    latestNumber(db: PrismaTx): Promise<number>;
    create(db: PrismaTx, data: VersionWrite): Promise<{ id: string }>;
}

function refuseFailure(failure: string, errorCode?: string): never {
    // Phase 7.H-a: the model declined to draft from this content: said so plainly (409 MODEL_REFUSED), nothing written.
    if (isModelRefusal(errorCode)) throw new ConflictError('The model declined to draft from this content.', { reason: 'MODEL_REFUSED' });
    if (failure === 'KILL_SWITCH') throw new AiUnavailableError('AI_DISABLED');
    if (failure === 'WORKSPACE_CEILING') throw new ConflictError('The monthly AI limit for this workspace has been reached.', { reason: 'WORKSPACE_CEILING' });
    if (failure === 'AI_UNAVAILABLE') throw new ServiceUnavailableError('AI features are not available right now.', { reason: 'AI_UNAVAILABLE' });
    if (failure === 'GUARD_REFUSED') throw new ConflictError('The draft could not be made from what you wrote.', { reason: 'GUARD_REFUSED' });
    throw new ServiceUnavailableError('The draft could not be made just now.', { reason: 'DRAFT_FAILED', failure });
}

async function draftInto(ctx: WorkspaceRequestContext, target: DraftTarget, input: { confirmWorstCaseMicroUsd?: number }, deps: MaterialsDeps): Promise<number> {
    const { kind } = target;
    // Phase 7.1 (D43 item 3): a deep-tier draft (the synopsis) is a paid plan's, refused before anything is read or sent.
    const deep = MATERIAL_TIERS[kind] === 'deep';
    if (deep) await runInWorkspaceContext(ctx, (db) => assertFeature(db, ctx, 'DEEP_TIER'));
    const read = await runInWorkspaceContext(ctx, (db) => target.read(db));
    if (read.missing.length > 0) throw new ConflictError('Answer the questions this draft needs first.', { reason: 'NOT_READY', missing: read.missing });
    const unavailable = modelUnavailableReason();
    if (unavailable) throw new AiUnavailableError(unavailable);
    if (!gateOf(deps, kind).mounted) throw new ServiceUnavailableError('This material cannot be drafted on this deployment yet.', { reason: 'MATERIAL_NOT_EVALUATED', material: kind });
    const fitted = fitBlocks(read.input, worstOf(deps, kind));
    if (!fitted) throw new ConflictError('This draft would cost more than one call may.', { reason: 'CALL_OVER_BUDGET' });
    const budget = await runInWorkspaceContext(ctx, (db) => modelBudgetState(db, ctx, fitted.worstMicroUsd));
    if (budget.killSwitch) throw new AiUnavailableError('AI_DISABLED');
    if (budget.workspaceCeilingReached) throw new ConflictError('The monthly AI limit for this workspace has been reached.', { reason: 'WORKSPACE_CEILING' });
    if (input.confirmWorstCaseMicroUsd === undefined || !Number.isFinite(input.confirmWorstCaseMicroUsd) || input.confirmWorstCaseMicroUsd < fitted.worstMicroUsd) {
        throw new ConflictError('The cost changed since it was shown; confirm the new amount.', { reason: 'ESTIMATE_CHANGED', worstCaseMicroUsd: fitted.worstMicroUsd });
    }
    // The model-call minute (429 MODEL_RATE_LIMITED): charged before the call, never after.
    (deps.charge ?? chargeModelCalls)(ctx.workspaceId, 1);

    // THE CALL (outside every transaction).
    const result = await (deps.drafter ?? ((c: WorkspaceRequestContext, k: MaterialKind) => defaultMaterialDrafter(c, k)))(ctx, kind).extract({ data: fitted.blocks, bookId: target.bookId });
    if (!result.ok) refuseFailure(result.failure, result.errorCode);
    const v = validateMaterialOutput(kind, result.output, fitted.sources, { bibleNames: read.bibleNames ?? [] });
    const refusals = Object.fromEntries(Object.entries(v.refusals).filter(([, n]) => (n ?? 0) > 0));
    if (v.items.length === 0) throw new ConflictError('No sentence of the draft could be traced to your answers.', { reason: 'NOTHING_GROUNDED', refusals, malformed: v.malformed });
    const items: MaterialItem[] = draftIds(v.items).map((i) => ({ id: i.id, text: i.text, sources: i.sources, author: false, para: i.para, ...(i.flagged ? { flagged: true } : {}) }));

    return runInWorkspaceContext(ctx, async (db) => {
        await target.lock(db);
        const versionNumber = (await target.latestNumber(db)) + 1;
        if (versionNumber > MATERIAL_VERSIONS_MAX) throw new ConflictError('This material has as many versions as it can hold.', { reason: 'VERSIONS_SPENT' });
        // Phase 7.1 (D43): a deep-tier draft is one deep session of the month.
        if (deep) await UsageRepository.addDeepSession(db, ctx.workspaceId, periodStartOf(new Date()));
        const row = await target.create(db, {
            versionNumber,
            origin: 'DRAFT',
            content: sanitiseMaterialContentForStorage(kind, items),
            baseVersion: null,
            promptVersion: MATERIAL_PROMPT_VERSION,
            costMicroUsd: result.costMicroUsd,
            refusals: { ...refusals, ...(v.malformed > 0 ? { MALFORMED: v.malformed } : {}) },
            createdById: ctx.userId,
        });
        // AUDIT LAST: ids, counts and codes.
        await logEvent(
            ctx,
            {
                action: 'MATERIAL_DRAFTED',
                entityType: target.bookId ? 'MaterialVersion' : 'AuthorBioVersion',
                entityId: row.id,
                details: { ...(target.bookId ? { bookId: target.bookId } : {}), kind, versionNumber, kept: items.length, refused: Object.values(refusals).reduce((n, x) => n + (x ?? 0), 0), flagged: items.filter((i) => i.flagged).length, promptVersion: MATERIAL_PROMPT_VERSION, ...(result.callIds[0] ? { aiCallId: result.callIds[0] } : {}) },
            },
            { db },
        );
        return versionNumber;
    });
}

function bookTarget(ctx: WorkspaceRequestContext, bookId: string, kind: BookMaterialKind): DraftTarget {
    return {
        kind,
        bookId,
        async read(db) {
            // The 7.1 review (#97): a read-only book drafts nothing (refused before the call is made).
            const book = bookInputOf(await requireWritableNovel(db, ctx, bookId));
            const answers = await MaterialAnswerRepository.latest(db, ctx.workspaceId, bookId, kind);
            const facts = await readFacts(db, ctx, bookId);
            // Comps: THIS book's element names are not invented titles (owner decision, 2026-12-04); never another book's.
            const bibleNames = kind === 'COMPARABLE_TITLES' ? await MaterialSourceRepository.elementNames(db, ctx.workspaceId, bookId, MATERIAL_BIBLE_NAMES_MAX) : [];
            return { input: materialInput(kind, answers, facts, book), missing: missingOf(kind, answers, book), bibleNames };
        },
        async lock(db) {
            await requireWritableNovel(db, ctx, bookId);
            await MaterialLocks.lockMaterial(db, bookId, kind);
        },
        async latestNumber(db) {
            return (await MaterialVersionRepository.latest(db, ctx.workspaceId, bookId, kind))?.versionNumber ?? 0;
        },
        create: (db, data) => MaterialVersionRepository.create(db, ctx.workspaceId, bookId, kind, data),
    };
}

/** Draft a book material (`bible.edit`; the header's order). Returns its card with the new version. */
export async function draftMaterial(ctx: WorkspaceRequestContext, bookId: string, kind: string, input: { confirmWorstCaseMicroUsd?: number }, deps: MaterialsDeps = {}): Promise<MaterialCard> {
    await assertPermission(ctx, 'bible.edit');
    assertBookKind(kind);
    await draftInto(ctx, bookTarget(ctx, bookId, kind), input, deps);
    return materialCard(ctx, bookId, kind, deps);
}

// ─── Edits ─────────────────────────────────────────────────────────

interface EditTarget {
    kind: MaterialKind;
    lock(db: PrismaTx): Promise<void>;
    latest(db: PrismaTx): Promise<{ versionNumber: number; content: string } | null>;
    create(db: PrismaTx, data: VersionWrite): Promise<{ id: string }>;
    entityType: string;
    details: Record<string, string>;
}

async function editInto(ctx: WorkspaceRequestContext, target: EditTarget, input: { baseVersion: number; items: ReadonlyArray<{ id?: string; text: string; para?: boolean }> }): Promise<void> {
    await runInWorkspaceContext(ctx, async (db) => {
        await target.lock(db);
        const latest = await target.latest(db);
        if (!latest) throw new ConflictError('There is no draft to edit yet.', { reason: 'NO_DRAFT' });
        if (latest.versionNumber !== input.baseVersion) throw new ConflictError('This material changed since you opened it.', { reason: 'VERSION_CONFLICT', currentVersion: latest.versionNumber });
        const edit = applyEdit(target.kind, decodeMaterialContent(target.kind, latest.content), input.items);
        if (!edit.ok) throw new ValidationError('The edit could not be saved.', { reason: edit.reason, ...(edit.index !== undefined ? { index: edit.index } : {}) });
        if (edit.unchanged) return;
        const versionNumber = latest.versionNumber + 1;
        if (versionNumber > MATERIAL_VERSIONS_MAX) throw new ConflictError('This material has as many versions as it can hold.', { reason: 'VERSIONS_SPENT' });
        const row = await target.create(db, {
            versionNumber,
            origin: 'EDIT',
            content: sanitiseMaterialContentForStorage(target.kind, edit.items),
            baseVersion: latest.versionNumber,
            promptVersion: null,
            costMicroUsd: 0,
            refusals: undefined,
            createdById: ctx.userId,
        });
        await logEvent(
            ctx,
            { action: 'MATERIAL_EDITED', entityType: target.entityType, entityId: row.id, details: { ...target.details, kind: target.kind, versionNumber, kept: edit.kept, changed: edit.changed, added: edit.added, removed: edit.removed } },
            { db },
        );
    });
}

/** Save the author's edit of a book material (`bible.edit`): the next version, by the sentence-id rule. */
export async function editMaterial(ctx: WorkspaceRequestContext, bookId: string, kind: string, input: { baseVersion: number; items: ReadonlyArray<{ id?: string; text: string; para?: boolean }> }): Promise<MaterialCard> {
    await assertPermission(ctx, 'bible.edit');
    assertBookKind(kind);
    await editInto(ctx, {
        kind,
        lock: async (db) => {
            await requireWritableNovel(db, ctx, bookId);
            await MaterialLocks.lockMaterial(db, bookId, kind);
        },
        latest: (db) => MaterialVersionRepository.latest(db, ctx.workspaceId, bookId, kind),
        create: (db, data) => MaterialVersionRepository.create(db, ctx.workspaceId, bookId, kind, data),
        entityType: 'MaterialVersion',
        details: { bookId },
    }, input);
    return materialCard(ctx, bookId, kind);
}

// ─── Versions ──────────────────────────────────────────────────────

export interface VersionsPage {
    versions: Array<{ versionNumber: number; origin: 'DRAFT' | 'EDIT'; baseVersion: number | null; costMicroUsd: number; createdAt: string }>;
    nextBefore: number | null;
}

function pageOf(rows: ReadonlyArray<{ versionNumber: number; origin: string; baseVersion: number | null; costMicroUsd: bigint; createdAt: Date }>): VersionsPage {
    const shown = rows.slice(0, MATERIAL_VERSIONS_PAGE);
    return {
        versions: shown.map((r) => ({ versionNumber: r.versionNumber, origin: r.origin === 'EDIT' ? 'EDIT' : 'DRAFT', baseVersion: r.baseVersion, costMicroUsd: Number(r.costMicroUsd), createdAt: r.createdAt.toISOString() })),
        nextBefore: rows.length > MATERIAL_VERSIONS_PAGE ? shown[shown.length - 1].versionNumber : null,
    };
}

/** A page of a book material's versions, newest first (`bible.view`). */
export async function listMaterialVersions(ctx: WorkspaceRequestContext, bookId: string, kind: string, query: { before?: number }): Promise<VersionsPage> {
    await assertPermission(ctx, 'bible.view');
    assertBookKind(kind);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireNovel(db, ctx, bookId);
        return pageOf(await MaterialVersionRepository.page(db, ctx.workspaceId, bookId, kind, query.before ?? null, MATERIAL_VERSIONS_PAGE + 1));
    });
}

/** One version of a book material, with what it cites (`bible.view`). */
export async function getMaterialVersion(ctx: WorkspaceRequestContext, bookId: string, kind: string, versionNumber: number): Promise<VersionView> {
    await assertPermission(ctx, 'bible.view');
    assertBookKind(kind);
    if (!Number.isInteger(versionNumber) || versionNumber < 1) throw new NotFoundError('Version not found.');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireNovel(db, ctx, bookId);
        const row = await MaterialVersionRepository.find(db, ctx.workspaceId, bookId, kind, versionNumber);
        if (!row) throw new NotFoundError('Version not found.');
        const current = new Set((await MaterialAnswerRepository.latest(db, ctx.workspaceId, bookId, kind)).map((a) => a.id));
        return versionView(kind, row, await bookCitations(db, ctx, bookId, [row], current));
    });
}

// ─── Per-agent query letters ───────────────────────────────────────

/** A named query letter for one agent (`bible.edit`), a variant of the query letter's newest version. */
export async function createQueryVariant(ctx: WorkspaceRequestContext, bookId: string, input: { agentName: string; personalLine: string }): Promise<QueryVariantView> {
    await assertPermission(ctx, 'bible.edit');
    const clean = sanitiseQueryVariantForStorage(input);
    if (clean.agentName === '') throw new ValidationError('Name the agent.', { reason: 'AGENT_NAME_REQUIRED' });
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableNovel(db, ctx, bookId);
        await MaterialLocks.lockMaterial(db, bookId, 'QUERY_LETTER');
        const letter = await MaterialVersionRepository.latest(db, ctx.workspaceId, bookId, 'QUERY_LETTER');
        if (!letter) throw new ConflictError('Draft the query letter first.', { reason: 'NO_QUERY_LETTER' });
        if ((await QueryLetterVariantRepository.count(db, ctx.workspaceId, bookId)) >= QUERY_VARIANTS_MAX) throw new ConflictError('This book holds as many query letters as it can.', { reason: 'VARIANTS_FULL', max: QUERY_VARIANTS_MAX });
        const row = await QueryLetterVariantRepository.create(db, ctx.workspaceId, bookId, { ...clean, basedOnVersion: letter.versionNumber, createdById: ctx.userId });
        await logEvent(ctx, { action: 'QUERY_VARIANT_CREATED', entityType: 'QueryLetterVariant', entityId: row.id, details: { bookId, basedOnVersion: letter.versionNumber } }, { db });
        return (await variantViews(db, ctx, bookId, [row], letter.versionNumber))[0];
    });
}

/** Edit a per-agent query letter (`bible.edit`) at the version the author saw; `rebase` moves it onto the newest letter. */
export async function updateQueryVariant(ctx: WorkspaceRequestContext, bookId: string, variantId: string, input: { expectedVersion: number; agentName: string; personalLine: string; rebase?: boolean }): Promise<QueryVariantView> {
    await assertPermission(ctx, 'bible.edit');
    const clean = sanitiseQueryVariantForStorage(input);
    if (clean.agentName === '') throw new ValidationError('Name the agent.', { reason: 'AGENT_NAME_REQUIRED' });
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableNovel(db, ctx, bookId);
        await MaterialLocks.lockMaterial(db, bookId, 'QUERY_LETTER');
        const was = await QueryLetterVariantRepository.find(db, ctx.workspaceId, bookId, variantId);
        if (!was) throw new NotFoundError('Query letter not found.');
        const letter = await MaterialVersionRepository.latest(db, ctx.workspaceId, bookId, 'QUERY_LETTER');
        const basedOnVersion = input.rebase && letter ? letter.versionNumber : was.basedOnVersion;
        if (!(await QueryLetterVariantRepository.update(db, ctx.workspaceId, bookId, variantId, input.expectedVersion, { ...clean, basedOnVersion }))) {
            throw new ConflictError('This query letter changed since you opened it.', { reason: 'VERSION_CONFLICT', currentVersion: was.version });
        }
        await logEvent(ctx, { action: 'QUERY_VARIANT_UPDATED', entityType: 'QueryLetterVariant', entityId: variantId, details: { bookId, basedOnVersion, rebased: basedOnVersion !== was.basedOnVersion } }, { db });
        const row = await QueryLetterVariantRepository.find(db, ctx.workspaceId, bookId, variantId);
        return (await variantViews(db, ctx, bookId, [row!], letter?.versionNumber ?? 0))[0];
    });
}

/** Delete a per-agent query letter (`bible.edit`). */
export async function deleteQueryVariant(ctx: WorkspaceRequestContext, bookId: string, variantId: string): Promise<{ deleted: true }> {
    await assertPermission(ctx, 'bible.edit');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableNovel(db, ctx, bookId);
        await MaterialLocks.lockMaterial(db, bookId, 'QUERY_LETTER');
        if (!(await QueryLetterVariantRepository.remove(db, ctx.workspaceId, bookId, variantId))) throw new NotFoundError('Query letter not found.');
        await logEvent(ctx, { action: 'QUERY_VARIANT_DELETED', entityType: 'QueryLetterVariant', entityId: variantId, details: { bookId } }, { db });
        return { deleted: true as const };
    });
}

// ─── The author bio (the workspace's, reused across books) ─────────

export interface AuthorBioPage {
    questions: QuestionView[];
    ready: boolean;
    latest: VersionView | null;
    versionCount: number;
    draft: DraftAvailability;
    canEdit: boolean;
}

async function bioCitationsOf(db: PrismaTx, ctx: WorkspaceRequestContext, contents: readonly string[], current: ReadonlySet<string>): Promise<Map<string, CitationView>> {
    const ids = citedIds('AUTHOR_BIO', contents);
    const out = new Map<string, CitationView>();
    for (const a of await MaterialSourceRepository.bioAnswersByIds(db, ctx.workspaceId, ids.answers)) {
        out.set(`ANSWER:${a.id}`, { type: 'ANSWER', id: a.id, question: questionOf('AUTHOR_BIO', a.questionKey)?.text ?? a.questionKey, text: a.text, current: current.has(a.id) });
    }
    return out;
}

/** The author bio (`bible.view`: every member reads it; only `authorBio.edit` changes it). */
export async function getAuthorBio(ctx: WorkspaceRequestContext, deps: MaterialsDeps = {}): Promise<AuthorBioPage> {
    await assertPermission(ctx, 'bible.view');
    // Phase 7.3 (D46): the bio is the workspace's, not a book's: a collaborator does not read it.
    await assertPermission(ctx, 'workspace.shared');
    return runInWorkspaceContext(ctx, async (db) => {
        const answers = await AuthorBioAnswerRepository.latest(db, ctx.workspaceId);
        const row = await AuthorBioVersionRepository.latest(db, ctx.workspaceId);
        const missing = missingOf('AUTHOR_BIO', answers, null);
        const citations = row ? await bioCitationsOf(db, ctx, [row.content], new Set(answers.map((a) => a.id))) : new Map<string, CitationView>();
        return {
            questions: questionsView('AUTHOR_BIO', answers, null),
            ready: missing.length === 0,
            latest: row ? versionView('AUTHOR_BIO', row, citations) : null,
            versionCount: row?.versionNumber ?? 0,
            draft: availability('AUTHOR_BIO', materialInput('AUTHOR_BIO', answers, [], null), missing, deps),
            canEdit: ctx.permissions.authorBio.edit,
        };
    });
}

/** Save the bio's answers (`authorBio.edit`). */
export async function saveAuthorBioAnswers(ctx: WorkspaceRequestContext, input: { answers: ReadonlyArray<{ key: string; text: string }> }): Promise<AuthorBioPage> {
    await assertPermission(ctx, 'authorBio.edit');
    assertKnownKeys('AUTHOR_BIO', input);
    await runInWorkspaceContext(ctx, async (db) => {
        await MaterialLocks.lockAuthorBio(db, ctx.workspaceId);
        const latest = new Map((await AuthorBioAnswerRepository.latest(db, ctx.workspaceId)).map((a) => [a.questionKey, a] as const));
        let saved = 0;
        for (const a of input.answers) {
            const text = sanitiseMaterialAnswerForStorage(a.text, questionOf('AUTHOR_BIO', a.key)!.lines === true);
            const was = latest.get(a.key);
            if ((was?.text ?? '') === text) continue;
            const revision = (was?.revision ?? 0) + 1;
            if (revision > MATERIAL_ANSWER_REVISIONS_MAX) throw new ConflictError('This answer has been revised as often as it can be.', { reason: 'ANSWER_REVISIONS_SPENT', key: a.key });
            await AuthorBioAnswerRepository.create(db, ctx.workspaceId, { questionKey: a.key, revision, text, createdById: ctx.userId });
            saved++;
        }
        if (saved > 0) await logEvent(ctx, { action: 'AUTHOR_BIO_ANSWERED', entityType: 'Workspace', entityId: ctx.workspaceId, details: { saved } }, { db });
    });
    return getAuthorBio(ctx);
}

/** Draft the bio (`authorBio.edit`): the book materials' draft, over the bio's answers alone (no book, no facts). */
export async function draftAuthorBio(ctx: WorkspaceRequestContext, input: { confirmWorstCaseMicroUsd?: number }, deps: MaterialsDeps = {}): Promise<AuthorBioPage> {
    await assertPermission(ctx, 'authorBio.edit');
    await draftInto(
        ctx,
        {
            kind: 'AUTHOR_BIO',
            bookId: null,
            async read(db) {
                const answers = await AuthorBioAnswerRepository.latest(db, ctx.workspaceId);
                return { input: materialInput('AUTHOR_BIO', answers, [], null), missing: missingOf('AUTHOR_BIO', answers, null) };
            },
            lock: (db) => MaterialLocks.lockAuthorBio(db, ctx.workspaceId),
            async latestNumber(db) {
                return (await AuthorBioVersionRepository.latest(db, ctx.workspaceId))?.versionNumber ?? 0;
            },
            create: (db, data) => AuthorBioVersionRepository.create(db, ctx.workspaceId, data),
        },
        input,
        deps,
    );
    return getAuthorBio(ctx, deps);
}

/** Save the author's edit of the bio (`authorBio.edit`). */
export async function editAuthorBio(ctx: WorkspaceRequestContext, input: { baseVersion: number; items: ReadonlyArray<{ id?: string; text: string; para?: boolean }> }): Promise<AuthorBioPage> {
    await assertPermission(ctx, 'authorBio.edit');
    await editInto(ctx, {
        kind: 'AUTHOR_BIO',
        lock: (db) => MaterialLocks.lockAuthorBio(db, ctx.workspaceId),
        latest: (db) => AuthorBioVersionRepository.latest(db, ctx.workspaceId),
        create: (db, data) => AuthorBioVersionRepository.create(db, ctx.workspaceId, data),
        entityType: 'AuthorBioVersion',
        details: {},
    }, input);
    return getAuthorBio(ctx);
}

/** A page of the bio's versions (`bible.view`). */
export async function listAuthorBioVersions(ctx: WorkspaceRequestContext, query: { before?: number }): Promise<VersionsPage> {
    await assertPermission(ctx, 'bible.view');
    await assertPermission(ctx, 'workspace.shared');
    return runInWorkspaceContext(ctx, async (db) => pageOf(await AuthorBioVersionRepository.page(db, ctx.workspaceId, query.before ?? null, MATERIAL_VERSIONS_PAGE + 1)));
}

/** One version of the bio (`bible.view`). */
export async function getAuthorBioVersion(ctx: WorkspaceRequestContext, versionNumber: number): Promise<VersionView> {
    await assertPermission(ctx, 'bible.view');
    await assertPermission(ctx, 'workspace.shared');
    if (!Number.isInteger(versionNumber) || versionNumber < 1) throw new NotFoundError('Version not found.');
    return runInWorkspaceContext(ctx, async (db) => {
        const row = await AuthorBioVersionRepository.find(db, ctx.workspaceId, versionNumber);
        if (!row) throw new NotFoundError('Version not found.');
        const current = new Set((await AuthorBioAnswerRepository.latest(db, ctx.workspaceId)).map((a) => a.id));
        return versionView('AUTHOR_BIO', row, await bioCitationsOf(db, ctx, [row.content], current));
    });
}
