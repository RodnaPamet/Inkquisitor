/**
 * A story plan's proposals (Phase 8.4a; D55, D62) against the real database: the structure the plan's gaps ask for,
 * made by code; each kind accepted through the bible's own writers as a version of source PATTERN naming its step and
 * pin; a rejected proposal not made again until its target changes; the place a beat was proposed for read again
 * (D25); production holding back what an unreviewed table would make; the decision written once; and accepting under
 * concurrency answered by name, never a deadlock.
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, deleteElement } from '@/app-layer/usecases/bible-elements';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { addPattern, bindRole, createPlan, deletePlan, getPlan, setStep } from '@/app-layer/usecases/recombination-plans';
import { acceptPatternProposal, listProposals, proposeStructure, rejectPatternProposal } from '@/app-layer/usecases/pattern-proposals';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { PROPOSAL_MARKER, proposalPlanDeps } from '../helpers/pattern-proposals';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

const deps = proposalPlanDeps();
const OPEN = { strictTables: false } as const;

let ctx: WorkspaceRequestContext;
let reader: WorkspaceRequestContext;
let bookId: string;
let vera: string;
let ivo: string;
let b1: string;
let b2: string;
let b3: string;

beforeAll(async () => {
    const account = await createAccount({ workspaceName: 'Proposals' });
    ctx = workspaceCtx(account);
    const user = await createBareUser();
    await addMember(account.workspaceId, user.id, 'READER');
    reader = workspaceCtx({ userId: user.id, workspaceId: account.workspaceId, workspaceSlug: account.workspaceSlug }, 'READER');
    bookId = (await createBook(ctx, { title: 'The harbour' })).id;
    vera = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Vera' })).id;
    ivo = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ivo' })).id;
    b1 = (await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'Setting out', fields: [{ key: 'act', value: 'opening' }] })).id;
    b2 = (await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The fog', fields: [{ key: 'act', value: 'escalation' }] })).id;
    b3 = (await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'Coming home', fields: [{ key: 'act', value: 'crisis' }] })).id;
    await moveElementInOrder(ctx, bookId, b1, { baseVersion: 1, after: null, before: null });
    await moveElementInOrder(ctx, bookId, b2, { baseVersion: 1, after: b1, before: null });
    await moveElementInOrder(ctx, bookId, b3, { baseVersion: 1, after: b2, before: null });
});

afterAll(async () => {
    await prisma.$disconnect();
});

let guides = 0;

/** A plan with the warned-ward pattern laid over the book, a guide of its own and Ivo bound, the outer steps realized. */
async function warnedPlan(title: string, opts: { bind?: boolean; realize?: boolean } = {}) {
    const plan = await createPlan(ctx, bookId, { title });
    let { version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureWarnedWard' }, deps);
    // Each plan binds a guide of its own, so a relation one test accepts leaves the next plan's tie missing.
    const guide = guides++ === 0 ? vera : (await createElement(ctx, bookId, { kind: 'CHARACTER', name: `Guide ${guides}` })).id;
    if (opts.bind !== false) {
        ({ version } = await bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: 'p1:guide', elementId: guide }));
        ({ version } = await bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: 'p1:ward', elementId: ivo }));
    }
    if (opts.realize !== false) {
        ({ version } = await setStep(ctx, bookId, plan.id, { expectedVersion: version, stepKey: 'p1:led', beatId: b1 }));
        ({ version } = await setStep(ctx, bookId, plan.id, { expectedVersion: version, stepKey: 'p1:back', beatId: b3 }));
    }
    return { planId: plan.id, version, guide };
}

async function pendingOf(planId: string) {
    return (await listProposals(ctx, bookId, planId)).pending;
}

function one<T extends { kind: string }>(rows: readonly T[], kind: string): T {
    const found = rows.filter((r) => r.kind === kind);
    expect(found).toHaveLength(1);
    return found[0];
}

it('the plan proposes, by code, a beat, a thread, a relation and an element, codes and ids only', async () => {
    const { planId } = await warnedPlan('Every kind');
    const made = await proposeStructure(ctx, bookId, planId, OPEN);
    expect(made).toMatchObject({ made: 4, kept: 0, removed: 0, truncated: false });
    const pending = await pendingOf(planId);
    expect(one(pending, 'NEW_BEAT')).toMatchObject({ targetKey: 'p1:warned', act: 'opening', beatFunction: 'sets_up', slot: { after: { id: b1, name: 'Setting out' }, before: { id: b3, name: 'Coming home' } } });
    expect(one(pending, 'NEW_THREAD')).toMatchObject({ targetKey: 'p1:warned', threadKind: 'PROMISE' });
    expect(one(pending, 'NEW_RELATION')).toMatchObject({ relationType: 'mentor_of', from: { id: vera, name: 'Vera' }, to: { id: ivo, name: 'Ivo' } });
    expect(one(pending, 'NEW_ELEMENT')).toMatchObject({ targetKey: 'p1:home', elementKind: 'SETTING' });
    // Proposing again keeps what stands, and makes nothing twice.
    expect(await proposeStructure(ctx, bookId, planId, OPEN)).toMatchObject({ made: 0, kept: 4, removed: 0 });
    // A row is codes and ids: nothing of the pattern's wording is stored.
    const rows = await prisma.patternProposal.findMany({ where: { planId }, take: 10 });
    expect(JSON.stringify(rows)).not.toContain(PROPOSAL_MARKER);
    // A reader reads, and may not propose or decide.
    expect((await listProposals(reader, bookId, planId)).canDecide).toBe(false);
    await expect(proposeStructure(reader, bookId, planId, OPEN)).rejects.toMatchObject({ status: 403 });
    await expect(acceptPatternProposal(reader, bookId, planId, one(pending, 'NEW_BEAT').id, { name: 'No' })).rejects.toMatchObject({ status: 403 });
});

it('accepting writes through the bible, one version of source PATTERN naming the step and the pin, and a changed choice is stored as chosen', async () => {
    const { planId, guide } = await warnedPlan('Accept each');
    await proposeStructure(ctx, bookId, planId, OPEN);
    const pending = await pendingOf(planId);
    const steps = await prisma.recombinationStep.findMany({ where: { planId }, select: { id: true, stepKey: true }, take: 10 });
    const stepId = (key: string) => steps.find((s) => s.stepKey === key)!.id;
    const { pin } = await prisma.recombinationPlanPattern.findFirstOrThrow({ where: { planId }, select: { pin: true } });

    // A beat: the name typed, its beat function changed, placed between the realized steps.
    const beat = await acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_BEAT').id, { name: 'The warning', beatFunction: 'complicates' });
    const beatRow = await prisma.bibleElement.findUniqueOrThrow({ where: { id: beat.createdEntityId }, select: { kind: true, orderRank: true } });
    expect(beatRow.kind).toBe('PLOT_BEAT');
    const ranks = await prisma.bibleElement.findMany({ where: { id: { in: [b1, b3] } }, select: { id: true, orderRank: true } });
    const rank = (id: string) => ranks.find((r) => r.id === id)!.orderRank!;
    expect(beatRow.orderRank! > rank(b1) && beatRow.orderRank! < rank(b3)).toBe(true);
    const beatVersion = await prisma.bibleEntryVersion.findFirstOrThrow({ where: { elementId: beat.createdEntityId }, select: { source: true, sourcePatternStepId: true, sourcePatternPin: true, versionNumber: true } });
    expect(beatVersion).toEqual({ source: 'PATTERN', sourcePatternStepId: stepId('p1:warned'), sourcePatternPin: pin, versionNumber: 1 });
    const fields = await prisma.bibleField.findMany({ where: { elementId: beat.createdEntityId }, select: { key: true }, take: 10 });
    expect(fields.map((f) => f.key).sort()).toEqual(['act', 'beat_function']);
    const afterBeat = await getPlan(ctx, bookId, planId, deps);
    expect(afterBeat.steps.find((s) => s.key === 'p1:warned')!.beat?.id).toBe(beat.createdEntityId);
    const accepted = await prisma.auditLog.findFirstOrThrow({ where: { action: 'PATTERN_PROPOSAL_ACCEPTED', entityId: beat.proposalId }, select: { detailsJson: true } });
    expect(accepted.detailsJson).toMatchObject({ kind: 'NEW_BEAT', sourcePatternStepId: stepId('p1:warned'), sourcePatternPin: pin, changed: ['BEAT_FUNCTION'], placed: true });

    // An element: the name typed; the role is bound to it.
    const element = await acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_ELEMENT').id, { name: 'The harbour town' });
    expect((await prisma.bibleElement.findUniqueOrThrow({ where: { id: element.createdEntityId }, select: { kind: true } })).kind).toBe('SETTING');
    expect((await prisma.bibleEntryVersion.findFirstOrThrow({ where: { elementId: element.createdEntityId }, select: { source: true, sourcePatternStepId: true } })).sourcePatternStepId).toBe(stepId('p1:back'));
    expect((await getPlan(ctx, bookId, planId, deps)).roles.find((r) => r.key === 'p1:home')!.element?.id).toBe(element.createdEntityId);

    // A relation: no note, its version of source PATTERN.
    const relation = await acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_RELATION').id, {});
    const relRow = await prisma.bibleRelation.findUniqueOrThrow({ where: { id: relation.createdEntityId }, select: { type: true, fromElementId: true, toElementId: true, note: true } });
    expect(relRow).toEqual({ type: 'mentor_of', fromElementId: guide, toElementId: ivo, note: null });
    expect(await prisma.bibleRelationVersion.findFirstOrThrow({ where: { relationId: relation.createdEntityId }, select: { source: true, sourcePatternStepId: true, sourcePatternPin: true } })).toEqual({ source: 'PATTERN', sourcePatternStepId: stepId('p1:led'), sourcePatternPin: pin });

    // A thread: the title typed; it has no version, so its audit row names the step and the pin.
    const thread = await acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_THREAD').id, { title: 'Will he heed her?', threadKind: 'OPEN_QUESTION' });
    expect((await prisma.storyThread.findUniqueOrThrow({ where: { id: thread.createdEntityId }, select: { kind: true, state: true } }))).toEqual({ kind: 'OPEN_QUESTION', state: 'OPEN' });
    const threadAudit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'STORY_THREAD_CREATED', entityId: thread.createdEntityId }, select: { detailsJson: true } });
    expect(threadAudit.detailsJson).toMatchObject({ origin: 'STORY_PLAN', sourcePatternStepId: stepId('p1:warned'), sourcePatternPin: pin });

    // Nothing is left to propose; an accepted thread is not made again.
    expect(await proposeStructure(ctx, bookId, planId, OPEN)).toMatchObject({ made: 0, kept: 0 });
    const list = await listProposals(ctx, bookId, planId);
    expect(list.pending).toEqual([]);
    expect(list.decided.map((d) => d.status)).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
    // A decided proposal is decided: accepting it again is 409.
    await expect(acceptPatternProposal(ctx, bookId, planId, beat.proposalId, { name: 'Again' })).rejects.toMatchObject({ status: 409, details: { reason: 'PROPOSAL_DECIDED' } });

    // The versions outlive the plan: the step they name is gone, the fact that a pattern proposed them is not.
    await deletePlan(ctx, bookId, planId, String((await getPlan(ctx, bookId, planId, deps)).version));
    expect((await prisma.bibleEntryVersion.findFirstOrThrow({ where: { elementId: beat.createdEntityId }, select: { sourcePatternStepId: true } })).sourcePatternStepId).toBe(stepId('p1:warned'));
    expect(await prisma.patternProposal.count({ where: { planId } })).toBe(0);
});

it('a member a kind does not take is a 400, and the name is the author\'s to type', async () => {
    const { planId } = await warnedPlan('Refusals');
    await proposeStructure(ctx, bookId, planId, OPEN);
    const pending = await pendingOf(planId);
    await expect(acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_RELATION').id, { name: 'A name' })).rejects.toMatchObject({ status: 400, details: { reason: 'NOT_FOR_THIS_KIND' } });
    await expect(acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_BEAT').id, {})).rejects.toMatchObject({ status: 400 });
    await expect(acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_BEAT').id, { name: 'Vera' })).rejects.toMatchObject({ status: 409, details: { reason: 'ELEMENT_EXISTS' } });
    await expect(acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_ELEMENT').id, { name: 'A port', elementKind: 'CHARACTER' })).rejects.toMatchObject({ status: 400, details: { reason: 'ROLE_KIND' } });
    await expect(acceptPatternProposal(ctx, bookId, planId, one(pending, 'NEW_BEAT').id, { name: 'A beat', beatFunction: 'nothing_of_the_kind' })).rejects.toMatchObject({ status: 400 });
    expect(await pendingOf(planId)).toHaveLength(4);
});

it('a rejected proposal is not made again until its target changes', async () => {
    const { planId } = await warnedPlan('Rejections');
    await proposeStructure(ctx, bookId, planId, OPEN);
    const element = one(await pendingOf(planId), 'NEW_ELEMENT');
    await rejectPatternProposal(ctx, bookId, planId, element.id);
    expect(await proposeStructure(ctx, bookId, planId, OPEN)).toMatchObject({ made: 0, kept: 3 });
    expect((await pendingOf(planId)).some((p) => p.kind === 'NEW_ELEMENT')).toBe(false);
    // The role bound, then its element deleted: the role is lost, a new target, proposed again.
    const town = await createElement(ctx, bookId, { kind: 'SETTING', name: 'Port Lune' });
    await bindRole(ctx, bookId, planId, { expectedVersion: (await getPlan(ctx, bookId, planId, deps)).version, roleKey: 'p1:home', elementId: town.id });
    await deleteElement(ctx, bookId, town.id);
    expect(await proposeStructure(ctx, bookId, planId, OPEN)).toMatchObject({ made: 1 });
    expect(one(await pendingOf(planId), 'NEW_ELEMENT').id).not.toBe(element.id);
    // Rejecting twice is 409; a rejection asks no feature, only the book's edit.
    const beat = one(await pendingOf(planId), 'NEW_BEAT');
    await rejectPatternProposal(ctx, bookId, planId, beat.id);
    await expect(rejectPatternProposal(ctx, bookId, planId, beat.id)).rejects.toMatchObject({ status: 409, details: { reason: 'PROPOSAL_DECIDED' } });
});

it('a pending proposal whose target was met is removed when the plan proposes again', async () => {
    const { planId } = await warnedPlan('Met');
    await proposeStructure(ctx, bookId, planId, OPEN);
    await setStep(ctx, bookId, planId, { expectedVersion: (await getPlan(ctx, bookId, planId, deps)).version, stepKey: 'p1:warned', beatId: b2 });
    const again = await proposeStructure(ctx, bookId, planId, OPEN);
    expect(again.removed).toBe(1);
    expect((await pendingOf(planId)).some((p) => p.kind === 'NEW_BEAT')).toBe(false);
});

it('a beat is placed as proposed only while its place stands (D25); otherwise the author names it', async () => {
    const { planId } = await warnedPlan('Slot');
    await proposeStructure(ctx, bookId, planId, OPEN);
    const beat = one(await pendingOf(planId), 'NEW_BEAT');
    // The step before it is realized by another beat now: the place it was proposed for is gone.
    await setStep(ctx, bookId, planId, { expectedVersion: (await getPlan(ctx, bookId, planId, deps)).version, stepKey: 'p1:led', beatId: b2 });
    await expect(acceptPatternProposal(ctx, bookId, planId, beat.id, { name: 'A warning in the fog' })).rejects.toMatchObject({ status: 409, details: { reason: 'SLOT_CHANGED', now: { after: b2, before: b3 } } });
    const placed = await acceptPatternProposal(ctx, bookId, planId, beat.id, { name: 'A warning in the fog', placement: { unplaced: true } });
    expect(placed.placed).toBe(false);
    expect((await prisma.bibleElement.findUniqueOrThrow({ where: { id: placed.createdEntityId }, select: { orderRank: true } })).orderRank).toBeNull();
});

it('production makes nothing from an unreviewed table (D62), and says which', async () => {
    const { planId } = await warnedPlan('Strict');
    const made = await proposeStructure(ctx, bookId, planId, { strictTables: true });
    expect(made.heldBack.map((h) => h.kind).sort()).toEqual(['NEW_BEAT', 'NEW_RELATION', 'NEW_THREAD']);
    expect((await pendingOf(planId)).map((p) => p.kind)).toEqual(['NEW_ELEMENT']);
});

it('a decision is written once, by trigger, for every role', async () => {
    const { planId } = await warnedPlan('Once');
    await proposeStructure(ctx, bookId, planId, OPEN);
    const element = one(await pendingOf(planId), 'NEW_ELEMENT');
    await rejectPatternProposal(ctx, bookId, planId, element.id);
    await expect(prisma.$executeRawUnsafe(`UPDATE "PatternProposal" SET "status" = 'ACCEPTED' WHERE "id" = $1`, element.id)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`UPDATE "PatternProposal" SET "elementKind" = 'CHARACTER' WHERE "id" = $1`, element.id)).rejects.toThrow();
    const pending = one(await pendingOf(planId), 'NEW_BEAT');
    await expect(prisma.$executeRawUnsafe(`UPDATE "PatternProposal" SET "act" = 'crisis' WHERE "id" = $1`, pending.id)).rejects.toThrow();
});

function reasonOf(r: PromiseSettledResult<unknown>): string {
    if (r.status === 'fulfilled') return 'OK';
    const err = r.reason as { details?: { reason?: string }; code?: string; message?: string };
    return err.details?.reason ?? err.code ?? String(err.message);
}

it('under concurrency one accept wins and the other is refused by name, with no deadlock', async () => {
    const { planId } = await warnedPlan('Race');
    await proposeStructure(ctx, bookId, planId, OPEN);
    const pending = await pendingOf(planId);
    // Two accepts of one beat.
    const beat = one(pending, 'NEW_BEAT');
    const twice = await Promise.allSettled([acceptPatternProposal(ctx, bookId, planId, beat.id, { name: 'Race one' }), acceptPatternProposal(ctx, bookId, planId, beat.id, { name: 'Race two' })]);
    expect(twice.map(reasonOf).sort()).toEqual(['OK', 'PROPOSAL_DECIDED']);

    // An accept against a step set by hand at the same moment.
    const other = await warnedPlan('Race by hand');
    await proposeStructure(ctx, bookId, other.planId, OPEN);
    const otherBeat = one(await pendingOf(other.planId), 'NEW_BEAT');
    const version = (await getPlan(ctx, bookId, other.planId, deps)).version;
    const againstHand = await Promise.allSettled([acceptPatternProposal(ctx, bookId, other.planId, otherBeat.id, { name: 'By the plan' }), setStep(ctx, bookId, other.planId, { expectedVersion: version, stepKey: 'p1:warned', beatId: b2 })]);
    const reasons = againstHand.map(reasonOf);
    expect(reasons.filter((r) => r === 'OK')).toHaveLength(1);
    expect(reasons.some((r) => r === 'STEP_TAKEN' || r === 'VERSION_CONFLICT')).toBe(true);

    // A relation accepted while one of its ends is deleted.
    const third = await warnedPlan('Race a deletion', { realize: false });
    await proposeStructure(ctx, bookId, third.planId, OPEN);
    const rel = one(await pendingOf(third.planId), 'NEW_RELATION');
    const againstDelete = await Promise.allSettled([acceptPatternProposal(ctx, bookId, third.planId, rel.id, {}), deleteElement(ctx, bookId, third.guide)]);
    const deleteReasons = againstDelete.map(reasonOf);
    expect(deleteReasons).not.toContain('40P01');
    expect(deleteReasons.join(' ')).not.toMatch(/deadlock/i);
    expect(deleteReasons[1]).toBe('OK');
    expect(['OK', 'PROPOSAL_STALE']).toContain(deleteReasons[0]);
});
