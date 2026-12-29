/**
 * REVIEWING SOURCE FACTS (Phase 4.0, D23 and D26). A fact waits for the
 * author; only a CONFIRMED one counts as answered (rule 5), and only through
 * the predicate → field table.
 *
 *   read       `bible.view`. A book's view holds its own library's facts and
 *              the facts of the series sources it opted into, each with its
 *              provenance (the source, the passage around the quote, its
 *              headings, BOOK or SERIES) and, for an inherited fact, the book's
 *              override. The series view holds the series library's facts.
 *              At most `FACTS_PER_VIEW_MAX` a page (keyset by chunk; a cut is
 *              said, `nextCursor`). The response OFFERS the shown facts that
 *              may be bulk-confirmed — pending and unflagged — with a signed
 *              token (`view-token.ts`).
 *   decide     `bible.edit`; confirm or reject one fact (a decision may be
 *              changed). A flagged fact (D14) is decided only here, one by one.
 *   bulk       `bible.edit`; confirm the facts named, which must ALL be among
 *              the ids the token says the view offered (409 FACTS_NOT_OFFERED
 *              otherwise, nothing written); a bad or old token is 409
 *              VIEW_EXPIRED. Each is confirmed only while it is still pending,
 *              unflagged and in the view; the rest are counted, never written.
 *   override   `bible.edit`; a book's own answer in place of a CONFIRMED fact
 *              it inherits from an opted-in series source (409
 *              OVERRIDE_NOT_INHERITED for any other). The series fact is not
 *              touched. Clearing it is the same key.
 *
 *   interview Phase 4.4 (D30, item 2): a source question answered in an
 *              interview decides its fact when its round closes — yes confirms,
 *              no rejects — exactly as `decide` does (`decideFactInTx`, the one
 *              writer of a fact's decision), recording the answer it came from
 *              (`decidedByAnswerId`). Only a fact still PENDING, unflagged and in
 *              the book's source set is decided this way: the interview never
 *              overrides a decision the author made, and a flagged fact (D14)
 *              is decided on the Facts page alone. A decision on the Facts page
 *              clears the answer's.
 *
 *   series    Phase 7.3 (D46 answer 12): a series fact is decided only by a
 *              full member (`workspace.shared`). A co-author's book view reads
 *              the series facts its book draws on, offers none of them, marks
 *              them not `decidable`, and its bulk confirm decides none
 *              (`decidableSourceIds`). From an interview, a series fact is
 *              decided on the authority of whoever ANSWERED, never the closer:
 *              a co-author may not answer a series source question, and an
 *              answer decides only while its author is a full member who edits.
 *
 * Nothing here writes the bible, and nothing calls a model.
 */
import type { StoryFactStatus } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { MembershipRepository } from '@/app-layer/repositories/membership.repository';
import { SourceChunkRepository, SourceLibraryRepository, SourceRepository, StoryFactOverrideRepository, StoryFactRepository, type StoryFactRow } from '@/app-layer/repositories/source.repository';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { nameKey } from '@/lib/enrichment/validate';
import { getFieldDef } from '@/lib/bible/templates';
import { getPermissionsForRole } from '@/lib/permissions';
import { kindsForMedium, mediumOf, type BibleKind } from '@/lib/bible/kinds';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { decodeHeadingPath, sanitiseOverrideForStorage, SourceTextNotStorableError } from '@/lib/sources/storage';
import { signViewToken, verifyViewToken, type FactsViewScope } from '@/lib/sources/view-token';
import { FACT_STATUSES, FACTS_PER_VIEW_MAX, fieldAnsweredBy, type FactStatus } from '@/lib/sources/vocabulary';
import { OverrideInput } from '@/app-layer/schemas/sources';
import { SOURCE_NO, SOURCE_YES } from '@/lib/interview/generators/wording';
import { readElementsUnderCap, requireBook, unknownKindEntries } from './bible-common';
import { assertSeriesWritable, assertSourceWritable, bookSourceSet, decidableSourceIds, LIBRARY_READ_MAX, mayChangeSeries, requireSource } from './source-common';
import { factCounts } from './source-library';
import { assertBookWritable, requireWritableBook } from './book-writability';

/** Characters of the passage shown either side of a quote. */
export const PASSAGE_CONTEXT_CHARS = 240;

export interface FactView {
    id: string;
    subjectName: string;
    predicate: string;
    objectLiteral: string | null;
    statement: string;
    status: FactStatus;
    flags: string[];
    storyTimeFrom: string | null;
    storyTimeTo: string | null;
    /** The passage around the quote: before it, the quote itself (the chunk's exact span), after it. */
    passage: { before: string; quote: string; after: string };
    headingPath: string[];
    provenance: { sourceId: string; filename: string; version: number; scope: 'BOOK' | 'SERIES' };
    /** Book views only: the book's own answer in place of this inherited fact. */
    override: { text: string; updatedAt: string } | null;
    /** Book views only: the field this fact answers once confirmed (the predicate table), or null. */
    answers: { elementId: string; elementName: string; fieldKey: string } | null;
    /**
     * Whether this caller may decide it (D46 answer 12): a book library's fact, or a series fact for a full member. A
     * co-author reads a series fact and never decides it, so it is neither offered nor given the decision buttons.
     */
    decidable: boolean;
}

export interface FactsPage {
    facts: FactView[];
    counts: Record<FactStatus, number>;
    /** The shown facts a bulk confirm may name, and the token that says so. */
    offered: { ids: string[]; issuedAt: number; token: string };
    nextCursor: string | null;
    sources: Array<{ id: string; filename: string; scope: 'BOOK' | 'SERIES' }>;
    /** 12.2: the book's entries of a kind this version does not know: a fact about one is shown as answering nothing. 0 for the series. */
    unknownKindEntries: number;
}

export interface FactsQuery {
    status?: string | null;
    sourceId?: string | null;
    after?: string | null;
}

function parseQuery(q: FactsQuery): { status: StoryFactStatus | undefined; sourceId: string | null; after: { chunkId: string; position: number } | null } {
    const status = !q.status ? 'PENDING' : q.status === 'ALL' ? undefined : q.status;
    if (status !== undefined && !(FACT_STATUSES as readonly string[]).includes(status)) throw new ValidationError('Unknown status.', { reason: 'STATUS_INVALID' });
    let after: { chunkId: string; position: number } | null = null;
    if (q.after) {
        const m = /^([a-z0-9]{1,64}):(\d{1,6})$/.exec(q.after);
        if (!m) throw new ValidationError('Malformed cursor.', { reason: 'CURSOR_INVALID' });
        after = { chunkId: m[1], position: Number(m[2]) };
    }
    const sourceId = q.sourceId && /^[a-z0-9]{1,64}$/.test(q.sourceId) ? q.sourceId : null;
    return { status: status as StoryFactStatus | undefined, sourceId, after };
}

/** The passage around a span, cut at word boundaries. */
export function passageAround(text: string, start: number, end: number): FactView['passage'] {
    let from = Math.max(0, start - PASSAGE_CONTEXT_CHARS);
    let to = Math.min(text.length, end + PASSAGE_CONTEXT_CHARS);
    if (from > 0) {
        const space = text.indexOf(' ', from);
        from = space >= 0 && space < start ? space + 1 : from;
    }
    if (to < text.length) {
        const space = text.lastIndexOf(' ', to);
        to = space > end ? space : to;
    }
    return { before: `${from > 0 ? '…' : ''}${text.slice(from, start)}`, quote: text.slice(start, end), after: `${text.slice(end, to)}${to < text.length ? '…' : ''}` };
}

async function readView(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    view: FactsViewScope,
    book: { id: string; medium: string } | null,
    sourceIds: { book: string[]; series: string[] },
    query: FactsQuery,
): Promise<FactsPage> {
    const q = parseQuery(query);
    const all = [...sourceIds.book, ...sourceIds.series];
    const scoped = q.sourceId ? all.filter((id) => id === q.sourceId) : all;
    const rows = await StoryFactRepository.listForView(db, ctx.workspaceId, { sourceIds: scoped, status: q.status, after: q.after, take: FACTS_PER_VIEW_MAX + 1 });
    const page = rows.slice(0, FACTS_PER_VIEW_MAX);
    const sources = await SourceRepository.listByIds(db, ctx.workspaceId, all);
    const sourceById = new Map(sources.map((s) => [s.id, s] as const));
    const chunks = await SourceChunkRepository.listByIds(db, ctx.workspaceId, [...new Set(page.map((f) => f.chunkId))]);
    const chunkById = new Map(chunks.map((c) => [c.id, c] as const));
    const overrides = view.kind === 'book' ? await StoryFactOverrideRepository.listForBook(db, ctx.workspaceId, view.bookId, page.filter((f) => sourceIds.series.includes(f.sourceId)).map((f) => f.id)) : [];
    const overrideBy = new Map(overrides.map((o) => [o.factId, o] as const));
    const answersOf = book ? await answerResolver(db, ctx, book) : () => null;
    const decidable = (sourceId: string) => sourceById.get(sourceId)?.library.scope !== 'SERIES' || mayChangeSeries(ctx);
    const facts: FactView[] = page.map((f) => {
        const source = sourceById.get(f.sourceId);
        const chunk = chunkById.get(f.chunkId);
        const o = overrideBy.get(f.id);
        return {
            id: f.id,
            subjectName: f.subjectName,
            predicate: f.predicate,
            objectLiteral: f.objectLiteral,
            statement: f.statement,
            status: f.status,
            flags: f.flags,
            storyTimeFrom: f.storyTimeFrom,
            storyTimeTo: f.storyTimeTo,
            passage: chunk ? passageAround(chunk.text, f.quoteStart, f.quoteEnd) : { before: '', quote: f.quote, after: '' },
            headingPath: decodeHeadingPath(chunk?.headingPath ?? null),
            provenance: { sourceId: f.sourceId, filename: source?.filename ?? '', version: source?.version ?? 1, scope: source?.library.scope ?? 'BOOK' },
            override: o ? { text: o.text, updatedAt: o.updatedAt.toISOString() } : null,
            answers: answersOf(f),
            decidable: decidable(f.sourceId),
        };
    });
    // Only a fact this caller may decide is offered for a bulk confirm (D46 answer 12: a co-author's view holds the
    // series facts its book draws on, and none of them).
    const offeredIds = page.filter((f) => f.status === 'PENDING' && f.flags.length === 0 && decidable(f.sourceId)).map((f) => f.id);
    const issuedAt = Date.now();
    const last = page[page.length - 1];
    return {
        facts,
        counts: await factCounts(db, ctx, scoped),
        offered: { ids: offeredIds, issuedAt, token: signViewToken({ workspaceId: ctx.workspaceId, userId: ctx.userId, view, offeredIds, issuedAt }) },
        nextCursor: rows.length > FACTS_PER_VIEW_MAX && last ? `${last.chunkId}:${last.position}` : null,
        sources: sources.map((s) => ({ id: s.id, filename: s.filename, scope: s.library.scope })),
        unknownKindEntries: book ? await unknownKindEntries(db, ctx.workspaceId, book) : 0,
    };
}

/**
 * Which field of which book element a fact answers once confirmed: its linked
 * subject, else the one element the book names so (`nameKey`); then the
 * predicate table, and the element's template must hold the field.
 */
export async function answerResolver(db: PrismaTx, ctx: WorkspaceRequestContext, book: { id: string; medium: string }): Promise<(f: Pick<StoryFactRow, 'subjectElementId' | 'subjectName' | 'predicate'>) => FactView['answers']> {
    const { rows: elements } = await readElementsUnderCap(db, ctx.workspaceId, book, { kinds: kindsForMedium(mediumOf(book.medium)), cap: 200, askOneMore: false });
    const byId = new Map(elements.map((e) => [e.id, e] as const));
    const byKey = new Map<string, (typeof elements)[number] | null>();
    for (const e of elements) {
        const key = nameKey(e.name);
        byKey.set(key, byKey.has(key) ? null : e);
    }
    return (f) => {
        const element = (f.subjectElementId ? byId.get(f.subjectElementId) : undefined) ?? byKey.get(nameKey(f.subjectName)) ?? null;
        if (!element) return null;
        const fieldKey = fieldAnsweredBy(element.kind, f.predicate);
        if (!fieldKey || !getFieldDef(element.kind as BibleKind, fieldKey)) return null;
        return { elementId: element.id, elementName: element.name, fieldKey };
    };
}

/** A book's facts (`bible.view`; the header). */
export async function listBookFacts(ctx: WorkspaceRequestContext, bookId: string, query: FactsQuery = {}): Promise<FactsPage> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        const book = await requireBook(db, ctx, bookId);
        const set = await bookSourceSet(db, ctx, bookId);
        return readView(db, ctx, { kind: 'book', bookId }, book, { book: set.bookSourceIds, series: set.seriesSourceIds }, query);
    });
}

/** The series library's facts (`series.view`: every member and a co-author, D46 answer 12). */
export async function listSeriesFacts(ctx: WorkspaceRequestContext, query: FactsQuery = {}): Promise<FactsPage> {
    await assertPermission(ctx, 'bible.view');
    await assertPermission(ctx, 'series.view');
    return runInWorkspaceContext(ctx, async (db) => {
        const series = await SourceLibraryRepository.findSeries(db, ctx.workspaceId);
        const ids = series ? (await SourceRepository.listForLibrary(db, ctx.workspaceId, series.id, LIBRARY_READ_MAX)).map((s) => s.id) : [];
        return readView(db, ctx, { kind: 'series' }, null, { book: [], series: ids }, query);
    });
}

async function requireFact(db: PrismaTx, ctx: WorkspaceRequestContext, factId: string): Promise<StoryFactRow> {
    if (!/^[a-z0-9]{1,64}$/.test(factId)) throw new NotFoundError('Fact not found.');
    const fact = await StoryFactRepository.find(db, ctx.workspaceId, factId);
    if (!fact) throw new NotFoundError('Fact not found.');
    // A deleted book's facts are not found (`requireSource`).
    await requireSource(db, ctx, fact.sourceId);
    return fact;
}

/** A fact decision's audit row, written by the caller once every row of its transaction is written (AUDIT LAST). */
type FactDecisionAudit = Parameters<typeof logEvent>[1];

/**
 * THE ONE WRITER OF A FACT'S DECISION (the Facts page's and, since 4.4, the interview's), in the caller's transaction.
 * `from` names the interview answer a decision came from and the person it is recorded as decided by (the closer for a
 * book fact; for a series fact the full member whose answer it is, D46 answer 12): such a decision is made only while
 * the fact is still PENDING and unflagged (write once from the interview). Answers the audit row to write when it
 * wrote, else null; the caller writes it LAST, after every other row of its transaction (3.H: the audit lock is held to
 * commit, so a row written after it can deadlock with a writer holding that row and waiting to append its own audit row).
 */
async function writeFactDecision(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    fact: Pick<StoryFactRow, 'id' | 'sourceId' | 'predicate' | 'flags'>,
    decision: 'CONFIRM' | 'REJECT',
    from: { answerId: string; decidedById: string } | null = null,
): Promise<FactDecisionAudit | null> {
    const status = decision === 'CONFIRM' ? 'CONFIRMED' : 'REJECTED';
    const decidedById = from?.decidedById ?? ctx.userId;
    const wrote = await StoryFactRepository.decide(db, ctx.workspaceId, fact.id, { status, decidedById, decidedAt: new Date(), decidedByAnswerId: from?.answerId ?? null, onlyPending: from !== null });
    if (!wrote) return null;
    return {
        action: 'STORY_FACT_DECIDED',
        entityType: 'StoryFact',
        entityId: fact.id,
        details: { sourceId: fact.sourceId, status, predicate: fact.predicate, flagged: fact.flags.length > 0, ...(from ? { fromAnswerId: from.answerId, decidedById } : {}) },
    };
}

/** One fact's decision and its audit row, in the caller's transaction (the Facts page's single decision). */
async function decideFactInTx(db: PrismaTx, ctx: WorkspaceRequestContext, fact: Pick<StoryFactRow, 'id' | 'sourceId' | 'predicate' | 'flags'>, decision: 'CONFIRM' | 'REJECT'): Promise<boolean> {
    const audit = await writeFactDecision(db, ctx, fact, decision);
    if (audit) await logEvent(ctx, audit, { db });
    return audit !== null;
}

/** Confirm or reject one fact (`bible.edit`). */
export async function decideFact(ctx: WorkspaceRequestContext, factId: string, decision: 'CONFIRM' | 'REJECT'): Promise<{ id: string; status: FactStatus }> {
    await assertPermission(ctx, 'bible.edit');
    if (decision !== 'CONFIRM' && decision !== 'REJECT') throw new ValidationError('Unknown decision.', { reason: 'DECISION_INVALID' });
    // A fact out of the caller's reach is the same 404 as an unknown one, asked BEFORE the book's writability (a 403
    // there would tell a collaborator the fact exists), in a read of its own so the write's transaction still opens
    // with the writability seam; then the 7.1 review (#97): a book library's fact is decided only while its book is
    // writable; and a series fact only by a full member (D46 answer 12). `requireFact` asks the scope again in the write.
    const sourceId = await runInWorkspaceContext(ctx, async (db) => {
        const peek = /^[a-z0-9]{1,64}$/.test(factId) ? await StoryFactRepository.find(db, ctx.workspaceId, factId) : null;
        if (!peek) throw new NotFoundError('Fact not found.');
        await requireSource(db, ctx, peek.sourceId);
        return peek.sourceId;
    });
    return runInWorkspaceContext(ctx, async (db) => {
        await assertSourceWritable(db, ctx, sourceId);
        await assertSeriesWritable(ctx, await requireSource(db, ctx, sourceId));
        const fact = await requireFact(db, ctx, factId);
        if (fact.supersededAt) throw new ConflictError('This fact has been replaced.', { reason: 'FACT_SUPERSEDED' });
        await decideFactInTx(db, ctx, fact, decision);
        return { id: fact.id, status: decision === 'CONFIRM' ? 'CONFIRMED' : 'REJECTED' };
    });
}

/**
 * Phase 4.4 (D30, item 2): the decisions a closing round's SOURCE questions make, in the round's close transaction
 * (the caller holds the session's lock and has asked `bible.edit`): each one whose latest answer is ANSWERED with the
 * yes option confirms its fact, with the no option rejects it, naming that answer. Only a fact still pending,
 * unflagged and in the book's source set is decided; the rest are counted. Codes and counts only.
 *
 * Phase 7.3 (D46 answer 12): a book fact is decided on the closer's authority, as before. A SERIES fact is decided on
 * the authority of the person whose answer decides it, whoever closes the round: only while that person is a full
 * member who may edit (their membership read as it stands now), and recorded as decided by them. A co-author's answer
 * (`requireAnswerable` refuses one now; an answer given before, or by somebody who has since become a collaborator or
 * left) decides nothing, and a full member's answer is not lost because a co-author closed the round.
 *
 * The rows are written here, in fact-id order; their audit rows are NOT: the caller writes them with `audit()` after
 * every other row of its transaction (AUDIT LAST). No fact or bible lock is taken: a decision is one conditional
 * update of the fact's own row, as on the Facts page.
 */
export async function decideFactsFromRound(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    questions: ReadonlyArray<{ id: string; generator: string; storyFactId: string | null }>,
    latest: ReadonlyMap<string, { id: string; status: string; choice: string | null; answeredById: string | null }>,
): Promise<{ counts: { factsConfirmed: number; factsRejected: number; factsNotDecided: number }; audit: () => Promise<void> }> {
    const out = { factsConfirmed: 0, factsRejected: 0, factsNotDecided: 0 };
    const audits: FactDecisionAudit[] = [];
    const audit = async () => {
        for (const a of audits) await logEvent(ctx, a, { db });
    };
    const asked = questions.flatMap((q) => {
        const a = latest.get(q.id);
        if (q.generator !== 'SOURCES' || !q.storyFactId || !a || a.status !== 'ANSWERED') return [];
        const decision = a.choice === SOURCE_YES ? ('CONFIRM' as const) : a.choice === SOURCE_NO ? ('REJECT' as const) : null;
        return decision ? [{ factId: q.storyFactId, answerId: a.id, answeredById: a.answeredById, decision }] : [];
    });
    if (asked.length === 0) return { counts: out, audit };
    asked.sort((a, b) => (a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0));
    const set = await bookSourceSet(db, ctx, bookId);
    const own = new Set(set.bookSourceIds);
    const series = new Set(set.seriesSourceIds);
    const facts = new Map((await StoryFactRepository.listByIds(db, ctx.workspaceId, [...new Set(asked.map((x) => x.factId))])).map((f) => [f.id, f] as const));
    // D46 answer 12: who may decide the series facts asked, read once for every answerer of one.
    const seriesAnswerers = asked.flatMap((x) => {
        const fact = facts.get(x.factId);
        return fact && series.has(fact.sourceId) && x.answeredById ? [x.answeredById] : [];
    });
    const seriesDeciders = await seriesDecidersAmong(db, ctx, seriesAnswerers);
    for (const x of asked) {
        const fact = facts.get(x.factId);
        const decidedById = !fact ? null : own.has(fact.sourceId) ? ctx.userId : series.has(fact.sourceId) && x.answeredById && seriesDeciders.has(x.answeredById) ? x.answeredById : null;
        const wrote =
            fact && decidedById && fact.status === 'PENDING' && fact.flags.length === 0 && !fact.supersededAt ? await writeFactDecision(db, ctx, fact, x.decision, { answerId: x.answerId, decidedById }) : null;
        if (!wrote) out.factsNotDecided++;
        else {
            audits.push(wrote);
            if (x.decision === 'CONFIRM') out.factsConfirmed++;
            else out.factsRejected++;
        }
    }
    return { counts: out, audit };
}

/**
 * Of these people, the ones who may decide a series fact NOW (D46 answer 12): a full member (no collaborator kind) whose
 * role edits the bible and holds `workspace.shared`, the Facts page's rule (`decideFact`: `bible.edit` and
 * `assertSeriesWritable`). The caller's own authority is its context's, built from the database for this request;
 * anybody else's is their membership as it stands. Somebody with no membership here decides nothing.
 */
async function seriesDecidersAmong(db: PrismaTx, ctx: WorkspaceRequestContext, userIds: readonly string[]): Promise<Set<string>> {
    const ids = [...new Set(userIds)];
    const out = new Set<string>();
    if (ids.includes(ctx.userId) && mayChangeSeries(ctx) && ctx.permissions.bible.edit) out.add(ctx.userId);
    const others = ids.filter((id) => id !== ctx.userId);
    for (const m of await MembershipRepository.listForUsers(db, ctx.workspaceId, others)) {
        if (m.collaboratorKind !== null) continue;
        const permissions = getPermissionsForRole(m.role);
        if (permissions.workspace.shared && permissions.bible.edit) out.add(m.userId);
    }
    return out;
}

export interface BulkConfirmInput {
    view: FactsViewScope;
    offeredIds: string[];
    issuedAt: number;
    token: string;
    factIds: string[];
}

/** Confirm facts the view offered (`bible.edit`; the header). */
export async function bulkConfirmFacts(ctx: WorkspaceRequestContext, input: BulkConfirmInput): Promise<{ confirmed: number; skipped: number }> {
    await assertPermission(ctx, 'bible.edit');
    // Phase 7.3 (D46): the series library is the workspace's, never a collaborator's.
    if (input.view.kind !== 'book') await assertPermission(ctx, 'workspace.shared');
    if (input.factIds.length === 0) throw new ValidationError('Name the facts to confirm.', { reason: 'NOTHING_NAMED' });
    const verdict = verifyViewToken({ workspaceId: ctx.workspaceId, userId: ctx.userId, view: input.view, offeredIds: input.offeredIds, issuedAt: input.issuedAt }, input.token);
    if (verdict !== 'OK') throw new ConflictError('Reload the facts and confirm again.', { reason: 'VIEW_EXPIRED' });
    const offered = new Set(input.offeredIds);
    const unseen = input.factIds.filter((id) => !offered.has(id));
    if (unseen.length > 0) throw new ConflictError('Only facts shown on the page can be confirmed together.', { reason: 'FACTS_NOT_OFFERED', count: unseen.length });
    const ids = [...new Set(input.factIds)];
    return runInWorkspaceContext(ctx, async (db) => {
        // The view as it stands now: a fact whose source left the view (removed, opted out) is not confirmed.
        let visible: Set<string>;
        if (input.view.kind === 'book') {
            await requireWritableBook(db, ctx, input.view.bookId);
            // D46 answer 12: the series facts a co-author's book draws on are read in its view and never confirmed by it.
            visible = new Set(decidableSourceIds(ctx, await bookSourceSet(db, ctx, input.view.bookId)));
        } else {
            const series = await SourceLibraryRepository.findSeries(db, ctx.workspaceId);
            visible = new Set(series ? (await SourceRepository.listForLibrary(db, ctx.workspaceId, series.id, LIBRARY_READ_MAX)).map((s) => s.id) : []);
        }
        const facts = await StoryFactRepository.listByIds(db, ctx.workspaceId, ids);
        const eligible = facts.filter((f) => visible.has(f.sourceId)).map((f) => f.id);
        const confirmed = await StoryFactRepository.confirmPending(db, ctx.workspaceId, eligible, { decidedById: ctx.userId, decidedAt: new Date() });
        await logEvent(ctx, { action: 'STORY_FACTS_BULK_CONFIRMED', entityType: 'StoryFact', entityId: input.view.kind === 'book' ? input.view.bookId : 'series', details: { named: ids.length, confirmed } }, { db });
        return { confirmed, skipped: ids.length - confirmed };
    });
}

async function requireInherited(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, factId: string): Promise<StoryFactRow> {
    await requireBook(db, ctx, bookId);
    const fact = await requireFact(db, ctx, factId);
    const set = await bookSourceSet(db, ctx, bookId);
    if (!set.seriesSourceIds.includes(fact.sourceId) || fact.status !== 'CONFIRMED') {
        throw new ConflictError('Only a confirmed fact this book inherits from the series can be overridden.', { reason: 'OVERRIDE_NOT_INHERITED' });
    }
    return fact;
}

/** The book's own answer in place of an inherited fact (`bible.edit`). */
export async function setFactOverride(ctx: WorkspaceRequestContext, bookId: string, factId: string, input: unknown): Promise<{ factId: string }> {
    await assertPermission(ctx, 'bible.edit');
    // A missing or deleted book is a 404 before the body is judged.
    await runInWorkspaceContext(ctx, (db) => requireWritableBook(db, ctx, bookId));
    const parsed = OverrideInput.safeParse(input);
    if (!parsed.success) throw new ValidationError('Write the book’s own answer.', { reason: 'OVERRIDE_INVALID' });
    let text: string;
    try {
        text = sanitiseOverrideForStorage(parsed.data.text);
    } catch (err) {
        if (err instanceof SourceTextNotStorableError) throw new ValidationError('Write the book’s own answer in words.', { reason: 'OVERRIDE_EMPTY' });
        throw err;
    }
    return runInWorkspaceContext(ctx, async (db) => {
        await assertBookWritable(db, ctx, bookId);
        const fact = await requireInherited(db, ctx, bookId, factId);
        await StoryFactOverrideRepository.upsert(db, ctx.workspaceId, { bookId, factId: fact.id, text, createdById: ctx.userId });
        await logEvent(ctx, { action: 'STORY_FACT_OVERRIDE_SET', entityType: 'StoryFact', entityId: fact.id, details: { bookId, sourceId: fact.sourceId } }, { db });
        return { factId: fact.id };
    });
}

/** Clear a book's override (`bible.edit`): the inherited fact counts again. */
export async function clearFactOverride(ctx: WorkspaceRequestContext, bookId: string, factId: string): Promise<{ cleared: boolean }> {
    await assertPermission(ctx, 'bible.edit');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        const fact = await requireFact(db, ctx, factId);
        const n = await StoryFactOverrideRepository.remove(db, ctx.workspaceId, bookId, fact.id);
        if (n > 0) await logEvent(ctx, { action: 'STORY_FACT_OVERRIDE_CLEARED', entityType: 'StoryFact', entityId: fact.id, details: { bookId } }, { db });
        return { cleared: n > 0 };
    });
}
