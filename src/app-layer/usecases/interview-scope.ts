/**
 * What a canvas interview asks about (Phase 3.3), resolved when it starts and
 * frozen on the session. Not a public usecase module: it runs inside the
 * start's transaction, after `bible.edit` was asked.
 *
 *   SELECTION  ("Grill this", and an edge's "Question this relation"): the
 *              elements selected, and the relations in scope — those selected
 *              and every relation of the book BETWEEN two selected elements.
 *              Every id must be the book's (404 otherwise: another book's or
 *              workspace's element reads as missing); nothing at all is 400
 *              SCOPE_EMPTY (rule 6: a session over nothing would "complete"
 *              having asked nothing); more relations than a session holds is
 *              400 SCOPE_TOO_LARGE (select fewer), never a silent cut.
 *   BETWEEN    ("What happens between these?"): two neighbouring plot beats
 *              of one act lane, both placed in story order, the first before
 *              the second and no beat of that lane between them. The session
 *              asks about the beat that does not exist yet (`subjects.ts`);
 *              reconcile proposes it as a NEW_ELEMENT that fills the slot, and
 *              accepting it places it between them through the order move.
 *              Anything else is 400 SLOT_INVALID naming the problem.
 *   PLAN       (8.4b) a SELECTION over a story plan: the elements bound to
 *              its roles and the beats realizing its steps, as they are when
 *              it starts (then frozen, as every selection is). A plan with
 *              none is 400 SCOPE_EMPTY, more than a selection holds 400
 *              SCOPE_TOO_LARGE. Its slot's twin, the STEP session, is
 *              `resolveStepSlot` (`story-slot.ts`).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BibleElementRepository, BibleRelationRepository } from '@/app-layer/repositories/bible.repository';
import { SELECTION_ELEMENTS_MAX, SELECTION_RELATIONS_MAX } from '@/app-layer/schemas/interview';
import { RecombinationPlanRepository } from '@/app-layer/repositories/recombination-plan.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { SceneCardRepository } from '@/app-layer/repositories/scene-card.repository';
import { sceneCarrierOf } from '@/lib/manuscript/scene-card';
import { isInterviewableKind, type BibleKind } from '@/lib/bible/kinds';

/**
 * SCENE (Phase 5.3, "Grill me on this scene"): one manuscript scene of the book (404 otherwise: another book's or
 * workspace's scene reads as missing) whose CARD the session asks about. Its questions are filed under its carrier
 * element (`sceneCarrierOf`), so a scene that names no element at all — no point of view, setting, beat or link — is
 * 409 SCENE_HAS_NO_ELEMENT: link one first. Its prose is never a target (D3).
 */
export async function resolveSceneScope(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, sceneId: string): Promise<{ sceneId: string; carrierElementId: string }> {
    const scene = await SceneCardRepository.sceneForInterview(db, ctx.workspaceId, bookId, sceneId);
    if (!scene) throw new NotFoundError('Scene not found.');
    const carrierId = sceneCarrierOf(scene);
    const carrier = carrierId ? await BibleElementRepository.find(db, ctx.workspaceId, bookId, carrierId) : null;
    if (!carrier) throw new ConflictError('Link this scene to a character, a setting or a beat first.', { reason: 'SCENE_HAS_NO_ELEMENT' });
    return { sceneId: scene.id, carrierElementId: carrier.id };
}

// BETWEEN slots live in `story-slot.ts`, which the bible's write path may import (this module reaches the dials).
export { resolveBetweenSlot, resolveStepSlot, SLOT_KIND, type BetweenSlot, type StepSlot } from './story-slot';

export interface SelectionScope {
    elementIds: string[];
    relationIds: string[];
    /** The kinds of the elements selected (their craft packs). */
    kinds: BibleKind[];
    /** 12.5: each relation's declaring end and type, so the session pins the pack each is questioned with. */
    links: Array<{ fromKind: BibleKind; type: string }>;
}

/** 409: a kind this version has no craft pack for is never asked about (12.2). */
export function kindNotInterviewable(kind: string): ConflictError {
    return new ConflictError('This kind of entry cannot be asked about yet.', { reason: 'KIND_NOT_INTERVIEWABLE', kind });
}

/**
 * Refuse a session about an entry, or a link with an end, of a kind that has no craft pack (12.2), before anything is
 * written. Asked by id, so an entry of a kind this version does not know at all is refused by the same name rather than
 * as an entry the book does not hold; an id the book does not hold is left to the caller's own 404.
 */
export async function assertInterviewable(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, elementIds: readonly string[], relationIds: readonly string[] = []): Promise<void> {
    const kinds = [...(await BibleElementRepository.kindsOf(db, ctx.workspaceId, bookId, elementIds)).values(), ...(await BibleRelationRepository.endKindsOf(db, ctx.workspaceId, bookId, relationIds))];
    const refused = kinds.find((k) => !isInterviewableKind(k));
    if (refused !== undefined) throw kindNotInterviewable(refused);
}

/** Resolve a selection: every id the book's, the relations between the elements added, nothing empty or too large. */
export async function resolveSelection(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, input: { elementIds?: readonly string[]; relationIds?: readonly string[] }): Promise<SelectionScope> {
    const elementIds = [...new Set(input.elementIds ?? [])];
    const chosenRelations = [...new Set(input.relationIds ?? [])];
    if (elementIds.length === 0 && chosenRelations.length === 0) {
        throw new ValidationError('Select at least one element or relation to ask about.', { reason: 'SCOPE_EMPTY' });
    }
    await assertInterviewable(db, ctx, bookId, elementIds, chosenRelations);
    const elements = await BibleElementRepository.listByIds(db, ctx.workspaceId, bookId, elementIds);
    if (elements.length !== elementIds.length) throw new NotFoundError('Element not found.');
    const relations = await BibleRelationRepository.listByIdsWithEnds(db, ctx.workspaceId, bookId, chosenRelations);
    if (relations.length !== chosenRelations.length) throw new NotFoundError('Relation not found.');
    const between = await BibleRelationRepository.listBetween(db, ctx.workspaceId, bookId, elementIds, SELECTION_RELATIONS_MAX + 1);
    const relationIds = [...new Set([...chosenRelations, ...between.map((r) => r.id)])];
    if (relationIds.length > SELECTION_RELATIONS_MAX) {
        throw new ValidationError('That selection holds more relations than one interview can ask about.', { reason: 'SCOPE_TOO_LARGE', max: SELECTION_RELATIONS_MAX });
    }
    // Element order: the order `listByIds` reads them in (kind, then name), so a session's subjects are stable.
    const kindOf = new Map(elements.map((e) => [e.id, e.kind as BibleKind] as const));
    const links = [
        ...relations.map((r) => ({ fromKind: r.from.kind as BibleKind, type: r.type })),
        ...between.flatMap((r) => (kindOf.has(r.fromElementId) ? [{ fromKind: kindOf.get(r.fromElementId)!, type: r.type }] : [])),
    ];
    return { elementIds: elements.map((e) => e.id), relationIds, kinds: [...new Set(elements.map((e) => e.kind as BibleKind))], links };
}


/**
 * A PLAN session's selection (8.4b): the elements bound to the plan's roles (not lost) and the beats realizing its
 * steps (not lost, not left out), then the selection's own rules (`resolveSelection`: every id the book's, the
 * relations between them added). A plan the book does not hold is a 404.
 */
export async function resolvePlanSelection(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, planId: string): Promise<SelectionScope> {
    const plan = await RecombinationPlanRepository.find(db, ctx.workspaceId, bookId, planId);
    if (!plan) throw new NotFoundError('Plan not found.');
    const roles = await RecombinationPlanRepository.roles(db, ctx.workspaceId, planId);
    const steps = await RecombinationPlanRepository.steps(db, ctx.workspaceId, planId);
    const ids = [
        ...new Set([
            ...roles.flatMap((r) => (r.elementId && !r.elementLost ? [r.elementId] : [])),
            ...steps.flatMap((st) => (st.beatId && !st.beatLost && !st.skipped ? [st.beatId] : [])),
        ]),
    ];
    if (ids.length === 0) throw new ValidationError('This story plan has no bound role or realized step to ask about yet.', { reason: 'SCOPE_EMPTY' });
    if (ids.length > SELECTION_ELEMENTS_MAX) throw new ValidationError('That story plan names more elements than one interview can ask about.', { reason: 'SCOPE_TOO_LARGE', max: SELECTION_ELEMENTS_MAX });
    return resolveSelection(db, ctx, bookId, { elementIds: ids });
}
