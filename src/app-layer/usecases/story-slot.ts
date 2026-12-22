/**
 * A BETWEEN slot (Phase 3.3; 3.H): the place between two neighbouring plot
 * beats of one act that "What happens between these?" asks about, and what
 * has become of it since. Kept apart from `interview-scope.ts` because the
 * acceptance that places a slot's beat (`enrichment-review.ts`) is on the
 * bible's write path, which must not reach a dial module
 * (`tests/guards/dials-stay-off-the-bible-write-path.test.ts`); the interview
 * scope's request schemas do.
 *
 *   resolveBetweenSlot   the slot at the start: two placed beats of one lane,
 *                        adjacent in it, the first before the second (400
 *                        SLOT_INVALID naming the problem otherwise);
 *   slotChangeOf         how it changed since (D25, "refuse and ask");
 *   slotLaneChoices      where a changed slot's beat may go instead;
 *   slotForReview        both, for a page that must load whatever the order's
 *                        size (#55 item 2: past ORDER_SCOPE_MAX only the slot's
 *                        information is left out, said, never the page);
 *   slotBeat             the beat the session's slot holds, if any (#53 item
 *                        1: one beat per slot, across rounds), and what it
 *                        already holds (the session goes on with it, D25);
 *   slotTakenBy          whether it holds one;
 *   slotSubjectNameNow   what its beat not yet created is named now (the
 *                        question dedupe rekey's name, #43 item 1).
 */
import type { BibleElementKind } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BibleElementRepository, BibleFieldRepository } from '@/app-layer/repositories/bible.repository';
import { EnrichmentProposalRepository } from '@/app-layer/repositories/enrichment.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import type { BibleKind } from '@/lib/bible/kinds';
import { compareRanks } from '@/lib/bible/story-order';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { decodeNewElementFields } from '@/lib/enrichment/storage';
import { pendingSubjectName } from '@/lib/interview/subjects';
import { logger } from '@/lib/observability/logger';
import { actsOf, readPlacedOrder } from './bible-order';

/** The kind a BETWEEN session's element not yet created takes: a plot beat (the plot board's slots). */
export const SLOT_KIND: BibleKind = 'PLOT_BEAT';

export interface BetweenSlot {
    kind: BibleKind;
    afterElementId: string;
    beforeElementId: string;
    /** The act lane the two share, or null when neither has one. */
    act: string | null;
}

function slotInvalid(problem: string): ValidationError {
    return new ValidationError('Those two beats do not have an empty place between them.', { reason: 'SLOT_INVALID', problem });
}

/** Resolve a BETWEEN slot: two placed beats of one lane, adjacent in it, the first before the second. */
export async function resolveBetweenSlot(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, afterId: string, beforeId: string): Promise<BetweenSlot> {
    if (afterId === beforeId) throw slotInvalid('SAME_ELEMENT');
    const ends = await BibleElementRepository.listByIds(db, ctx.workspaceId, bookId, [afterId, beforeId]);
    const after = ends.find((e) => e.id === afterId);
    const before = ends.find((e) => e.id === beforeId);
    if (!after || !before) throw new NotFoundError('Element not found.');
    if (after.kind !== SLOT_KIND || before.kind !== SLOT_KIND) throw slotInvalid('NOT_PLOT_BEATS');
    if (after.orderRank === null || before.orderRank === null) throw slotInvalid('NOT_PLACED');
    if (compareRanks(after.orderRank, before.orderRank) >= 0) throw slotInvalid('NOT_IN_ORDER');
    const acts = await actsOf(db, ctx, [afterId, beforeId]);
    const act = acts.get(afterId) ?? null;
    if (act !== (acts.get(beforeId) ?? null)) throw slotInvalid('DIFFERENT_LANES');
    // No beat of the same lane strictly between them.
    const ranked = await readPlacedOrder(db, ctx, bookId, SLOT_KIND as BibleElementKind);
    const inside = ranked.filter((r) => compareRanks(after.orderRank!, r.orderRank) < 0 && compareRanks(r.orderRank, before.orderRank!) < 0).map((r) => r.id);
    if (inside.length > 0) {
        const insideActs = await actsOf(db, ctx, inside);
        if (inside.some((id) => (insideActs.get(id) ?? null) === act)) throw slotInvalid('NOT_ADJACENT');
    }
    return { kind: SLOT_KIND, afterElementId: afterId, beforeElementId: beforeId, act };
}

/**
 * How a BETWEEN session's slot has changed since the session started (Phase
 * 3.H, issue #53 item 2, owner decision D25: "refuse and ask"), or null when
 * it still stands: both neighbours there, placed, in the slot's act, the first
 * before the second, with no beat of that act between them. Accepting the beat
 * proposed for a changed slot is refused (409 SLOT_CHANGED, naming this) until
 * the author chooses where it goes or accepts it unplaced.
 */
export type SlotChange = 'NEIGHBOUR_GONE' | 'NEIGHBOUR_UNPLACED' | 'NEIGHBOUR_MOVED' | 'GAP_FILLED';

export async function slotChangeOf(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    session: { slotAfterElementId: string | null; slotBeforeElementId: string | null; slotAct: string | null },
): Promise<SlotChange | null> {
    if (!session.slotAfterElementId || !session.slotBeforeElementId) return 'NEIGHBOUR_GONE';
    try {
        const slot = await resolveBetweenSlot(db, ctx, bookId, session.slotAfterElementId, session.slotBeforeElementId);
        return slot.act === (session.slotAct ?? null) ? null : 'NEIGHBOUR_MOVED';
    } catch (err) {
        if (err instanceof NotFoundError) return 'NEIGHBOUR_GONE';
        const problem = err instanceof ValidationError ? (err.details as { reason?: string; problem?: string } | undefined) : undefined;
        if (problem?.reason !== 'SLOT_INVALID') throw err;
        if (problem.problem === 'NOT_PLACED') return 'NEIGHBOUR_UNPLACED';
        if (problem.problem === 'NOT_ADJACENT') return 'GAP_FILLED';
        return 'NEIGHBOUR_MOVED';
    }
}

/** Beats a changed slot's beat may be placed among: the placed beats of the slot's act, in story order. */
export const SLOT_CHOICES_MAX = 100;

export async function slotLaneChoices(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    act: string | null,
): Promise<{ choices: Array<{ elementId: string; name: string }>; truncated: boolean }> {
    const ranked = await readPlacedOrder(db, ctx, bookId, SLOT_KIND as BibleElementKind);
    const acts = await actsOf(db, ctx, ranked.map((r) => r.id));
    const lane = ranked.filter((r) => (acts.get(r.id) ?? null) === act).sort((a, b) => compareRanks(a.orderRank, b.orderRank));
    const kept = lane.slice(0, SLOT_CHOICES_MAX);
    const names = new Map((await BibleElementRepository.listByIds(db, ctx.workspaceId, bookId, kept.map((r) => r.id))).map((e) => [e.id, e.name] as const));
    return { choices: kept.flatMap((r) => (names.has(r.id) ? [{ elementId: r.id, name: names.get(r.id)! }] : [])), truncated: lane.length > SLOT_CHOICES_MAX };
}

/**
 * Why a review could not check a slot (#55 item 2): the beat order is longer than a whole-order read may be
 * (`ORDER_SCOPE_MAX`, 409 ORDER_SCOPE_TOO_LARGE from `readPlacedOrder`). The page still loads; the slot is shown
 * unchecked, with no choices, and the beat can still be accepted unplaced or rejected.
 */
export type SlotUnavailable = 'ORDER_SCOPE_TOO_LARGE';

function isOrderScopeTooLarge(err: unknown): boolean {
    return err instanceof ConflictError && (err.details as { reason?: string } | undefined)?.reason === 'ORDER_SCOPE_TOO_LARGE';
}

/**
 * A pending slot beat's slot as a review shows it: how it changed (`slotChangeOf`) and, when it did, where its beat
 * may go (`slotLaneChoices`). Only the order's size is caught: a refusal raised after its query succeeded, so the
 * transaction is untouched and the rest of the page reads on. Any other error is thrown as before.
 */
export async function slotForReview(
    db: PrismaTx,
    ctx: WorkspaceRequestContext,
    bookId: string,
    session: { slotAfterElementId: string | null; slotBeforeElementId: string | null; slotAct: string | null },
): Promise<{ changed: SlotChange | null; choices: Array<{ elementId: string; name: string }>; truncated: boolean; unavailable: SlotUnavailable | null }> {
    let changed: SlotChange | null;
    try {
        changed = await slotChangeOf(db, ctx, bookId, session);
    } catch (err) {
        if (!isOrderScopeTooLarge(err)) throw err;
        return { changed: null, choices: [], truncated: false, unavailable: 'ORDER_SCOPE_TOO_LARGE' };
    }
    if (!changed) return { changed, choices: [], truncated: false, unavailable: null };
    // A change found without the whole order (a neighbour gone or unplaced) is kept when only the lane's read is refused.
    try {
        const lane = await slotLaneChoices(db, ctx, bookId, session.slotAct);
        return { changed, choices: lane.choices, truncated: lane.truncated, unavailable: null };
    } catch (err) {
        if (!isOrderScopeTooLarge(err)) throw err;
        return { changed, choices: [], truncated: false, unavailable: 'ORDER_SCOPE_TOO_LARGE' };
    }
}

/**
 * The beat a BETWEEN session's slot holds (Phase 3.H, issue #53 item 1;
 * decision D25 as the owner amended it, 2026-11-20): a beat proposed for it
 * and still PENDING, or accepted with its element still in the book; null when
 * it holds none. A slot holds ONE beat: reconcile refuses a second
 * (`SLOT_TAKEN`) rather than storing a duplicate the author would have to
 * reject. A rejected beat, or one whose element was deleted, frees the slot.
 *
 * The session GOES ON WITH ITS BEAT: later rounds ask about the beat's own
 * fields, the subject still the beat not yet created, so what it already
 * holds is `fields` — its proposal's first field values while it waits, and
 * once it is accepted its element's stored values ALONE (rule 5: never ask
 * what the bible, or the proposal waiting for the author, already answers;
 * #55 item 4: a field the author cleared on the element is asked again). `name` is
 * the element's once created, the proposal's before.
 */
export interface SlotBeat {
    proposalId: string;
    status: 'PENDING' | 'ACCEPTED' | 'EDITED_ACCEPTED';
    /** The element its acceptance created, while it is still in the book; null before. */
    createdElementId: string | null;
    name: string;
    fields: Map<string, FieldValue>;
    /**
     * Fields this session put on the beat's element (its proposal's first fields, its accepted field proposals) that
     * the element no longer holds, each with the answers that were USED UP putting it there: the ones its proposal
     * cites (#55 item 4). The author cleared the field, so those answers no longer touch it and it is asked again;
     * any answer those proposals did not cite (the one to the question asking it again, skipped, deferred or
     * answered, included) still touches it, as any answer does. Empty before the beat is accepted.
     */
    cleared: Map<string, Set<string>>;
}

/** Stored fields read for an accepted beat's element (a template declares a few dozen at most). */
const BEAT_FIELDS_MAX = 50;
/** Citations read for the proposals that put a cleared field on the beat (a proposal cites a round's answers at most). */
const BEAT_CITATIONS_MAX = 2_000;

/** The proposal holding the session's slot (accepted with its element still there, else pending) and that element. */
async function slotHolder(db: PrismaTx, workspaceId: string, session: { id: string; bookId: string }) {
    const holders = await EnrichmentProposalRepository.slotHolders(db, workspaceId, session.id, 20);
    const pending = holders.find((h) => h.status === 'PENDING');
    const created = holders.flatMap((h) => (h.createdElementId ? [h.createdElementId] : []));
    const live = created.length > 0 ? await BibleElementRepository.listByIds(db, workspaceId, session.bookId, created) : [];
    const accepted = holders.find((h) => h.createdElementId !== null && live.some((e) => e.id === h.createdElementId));
    const holder = accepted ?? pending;
    if (!holder) return null;
    return { holder, element: accepted ? live.find((e) => e.id === accepted.createdElementId)! : null };
}

/** The beat's name: the element's once created, the proposal's before. */
function beatNameOf(found: NonNullable<Awaited<ReturnType<typeof slotHolder>>>): string {
    return found.element?.name ?? found.holder.newName ?? '';
}

export async function slotBeat(db: PrismaTx, ctx: WorkspaceRequestContext, session: { id: string; bookId: string }): Promise<SlotBeat | null> {
    const found = await slotHolder(db, ctx.workspaceId, session);
    if (!found) return null;
    const { holder, element } = found;
    // Before acceptance the proposal's first fields are what the beat holds. Once its element exists, the element AS
    // IT STANDS is (issue #55 item 4): a field the author has cleared on it since is open again, so it is asked again,
    // rather than kept answered by the proposal the element was made from.
    const first = decodeNewElementFields(holder.proposedValue);
    const fields = element ? new Map<string, FieldValue>() : first;
    const cleared = new Map<string, Set<string>>();
    if (element) {
        for (const f of await BibleFieldRepository.listForElements(db, ctx.workspaceId, [element.id], BEAT_FIELDS_MAX)) fields.set(f.key, decodeFieldValue(f.value));
        // Which proposal put each field there: the beat's own (its first fields), or an accepted field proposal for it.
        const givenBy: Array<{ key: string; proposalId: string }> = [...first.keys()].map((key) => ({ key, proposalId: holder.id }));
        for (const p of await EnrichmentProposalRepository.acceptedSlotBeatFieldKeys(db, ctx.workspaceId, holder.id, BEAT_FIELDS_MAX)) {
            if (p.fieldKey) givenBy.push({ key: p.fieldKey, proposalId: p.id });
        }
        const gone = givenBy.filter((g) => !fields.has(g.key));
        if (gone.length > 0) {
            const proposalIds = [...new Set(gone.map((g) => g.proposalId))];
            const read = await EnrichmentProposalRepository.citationsOf(db, ctx.workspaceId, session.id, proposalIds, BEAT_CITATIONS_MAX + 1);
            const citations = read.slice(0, BEAT_CITATIONS_MAX);
            // A cut is named, never silent: an answer past it stays touching its field, so the field waits rather than
            // being asked again.
            if (read.length > BEAT_CITATIONS_MAX) {
                logger.warn('interview.slot_beat_citations_cut', { component: 'interview', sessionId: session.id, proposals: proposalIds.length, read: BEAT_CITATIONS_MAX });
            }
            for (const g of gone) {
                const used = cleared.get(g.key) ?? new Set<string>();
                for (const c of citations) if (c.proposalId === g.proposalId) used.add(c.answerId);
                cleared.set(g.key, used);
            }
        }
    }
    return {
        proposalId: holder.id,
        status: holder.status as SlotBeat['status'],
        createdElementId: element?.id ?? null,
        name: beatNameOf(found),
        fields,
        cleared,
    };
}

/**
 * The name a BETWEEN session's beat not yet created goes by NOW, as its interview names the subject
 * (`pendingSubject` in interview-state.ts, through `pendingSubjectName`); null when the session has no slot left to ask
 * about (not a BETWEEN session, or a neighbour gone). What the question dedupe rekey drops from a question about it
 * (#43 item 1), so the key it writes is the key a round probes by.
 */
export async function slotSubjectNameNow(
    db: PrismaTx,
    workspaceId: string,
    session: { id: string; bookId: string; scope: string; slotKind: string | null; slotAfterElementId: string | null; slotBeforeElementId: string | null },
): Promise<string | null> {
    if (session.scope !== 'BETWEEN' || !session.slotKind || !session.slotAfterElementId || !session.slotBeforeElementId) return null;
    const ends = await BibleElementRepository.listByIds(db, workspaceId, session.bookId, [session.slotAfterElementId, session.slotBeforeElementId]);
    const after = ends.find((e) => e.id === session.slotAfterElementId);
    const before = ends.find((e) => e.id === session.slotBeforeElementId);
    if (!after || !before) return null;
    const found = await slotHolder(db, workspaceId, session);
    return pendingSubjectName(found ? beatNameOf(found) : null, after.name, before.name);
}

/** Whether a BETWEEN session's slot already holds its beat (`slotBeat`). */
export async function slotTakenBy(db: PrismaTx, ctx: WorkspaceRequestContext, session: { id: string; bookId: string }): Promise<boolean> {
    return (await slotBeat(db, ctx, session)) !== null;
}
