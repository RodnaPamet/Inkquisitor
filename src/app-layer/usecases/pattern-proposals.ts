/**
 * A STORY PLAN'S PROPOSALS (Phase 8.4; D55, D62): the structure a plan's gaps ask for, made BY CODE when the author asks
 * ("Propose structure"), accepted or rejected by the author one at a time, never in bulk. THE ONLY WRITER OF A PATTERN
 * VERSION (its guard, `tests/guards/pattern-version-single-writer.test.ts`).
 *
 *   the switch    PATTERNS (`patternsPageOffered`): off, every call is a 404; a game has no plans (the 404 of a book
 *                 that is not there)
 *   proposing     `patterns.plan`, in one transaction: the writability seam, the `PATTERN_PLANS` feature, the plan's
 *                 lock, the plan's check over its rows (a check slot of this process), then the proposals: at most
 *                 `PATTERN_PROPOSALS_PENDING_MAX` pending, one a kind and target (a partial unique index); a pending
 *                 one the plan no longer makes is removed, a decided one never; a REJECTED one is not made again while
 *                 its target's fingerprint is the same, nor an accepted thread. Production makes none from an
 *                 unreviewed table (D62); development and test make them, the tables named as unreviewed
 *   reading       `bible.view`, the book's scope
 *   accepting     `bible.edit`, in one transaction, in 8.3's lock order: the writability seam, the feature, the plan's
 *                 lock, the book's names lock (and a beat's order lock), the elements it names FOR KEY SHARE, the
 *                 proposal's row, the plan's ROW (before the first audit row: a cascade's version bump waits there,
 *                 holding no audit lock), then the target read again (a step holds one beat: 409 STEP_TAKEN; a
 *                 role one element: 409 ROLE_BOUND; a tie that moved: 409 PROPOSAL_STALE; a beat's slot that moved:
 *                 409 SLOT_CHANGED, the author naming the place), then the bible's own writers
 *                 (`createElementInTx`, the order reservation, `createRelationInTx` with no note, `createThreadInTx`),
 *                 each version of source PATTERN naming the step and the pin; then the step's beat or the role's
 *                 element, the decision, and the audit rows last. What the author TYPED is the name or title; every
 *                 choice code made (act, beat function, kind, relation type, thread kind) is the author's to change
 *   rejecting     `bible.edit`, the seam (no feature: a downgraded plan's proposals may still be turned down)
 *
 * No prose field is filled (rule 5: the frontier asks every one), and no word of a catalogue work, a label or a
 * definition reaches a bible column, a thread or a name (D55; `tests/integration/catalogue-text-off-author-path.test.ts`).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { logEvent } from '@/app-layer/events/audit';
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { PATTERN_PROPOSALS_DECIDED_SHOWN, PatternProposalRepository } from '@/app-layer/repositories/pattern-proposal.repository';
import { RecombinationPlanRepository } from '@/app-layer/repositories/recombination-plan.repository';
import { AcceptPatternProposalInput, ProposalIdParam } from '@/app-layer/schemas/pattern-proposals';
import { isUniqueViolation, normaliseFieldEntries, requireNovel, requiredLine, DERIVED_SLUG_ATTEMPTS } from './bible-common';
import { createElementInTx } from './bible-elements';
import { ACT_FIELD_KEY, actsOf, recordRebalance, reserveOrderPlaceTx } from './bible-order';
import { createRelationInTx } from './bible-relations';
import { runInWritableBook } from './book-writability';
import { createThreadInTx } from './continuity';
import { bookHoldsElementName } from './enrichment-names';
import { assertFeature } from './entitlements';
import { deploymentPackRecordMode } from './interview-packs';
import { checkRead, offered, readPlanForCheck, requirePlan, withCheckSlot } from './recombination-plans';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { ELEMENT_NAME_MAX } from '@/lib/bible/kinds';
import { compareRanks } from '@/lib/bible/story-order';
import type { BibleElementKind } from '@prisma/client';
import { PATTERN_PROPOSALS_PENDING_MAX, proposalsFor, resolvePlanSlot, type PatternProposalKind, type PlacedBeat, type PlanForProposals } from '@/lib/patterns/plans/proposals';
import type { BuiltTableName } from '@/lib/patterns/relations';

/** What a test may set in place of the deployment: whether unreviewed tables hold proposals back (D62). */
export interface ProposalDeps {
    readonly strictTables?: boolean;
}

function strictTables(deps: ProposalDeps): boolean {
    return deps.strictTables ?? deploymentPackRecordMode() === 'model';
}

/** The plan's rows and the beats its steps name, as the pure proposer reads them. */
async function proposalInput(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, planId: string) {
    const read = await readPlanForCheck(db, ctx, bookId, planId);
    const { check } = checkRead(read);
    const beatIds = read.steps.flatMap((s) => (s.beatId ? [s.beatId] : []));
    const acts = await actsOf(db, ctx, beatIds);
    const byId = new Map(read.elements.map((e) => [e.id, e]));
    const beats = new Map<string, PlacedBeat>(beatIds.flatMap((id) => (byId.get(id)?.kind === 'PLOT_BEAT' ? [[id, { id, orderRank: byId.get(id)!.orderRank, act: acts.get(id) ?? null }] as const] : [])));
    const plan: PlanForProposals = {
        steps: read.steps.map((s) => ({ id: s.id, key: s.stepKey, position: s.position, move: s.move, slots: s.slots as Record<string, string>, rank: s.rank, beatId: s.beatId, beatLost: s.beatLost, skipped: s.skipped })),
        roles: read.roles.map((r) => ({ id: r.id, key: r.roleKey, kinds: r.kinds, elementId: r.elementId, elementLost: r.elementLost })),
        pins: Object.fromEntries(read.patterns.map((p) => [p.position, p.pin])),
    };
    return { read, check, plan, beats, kindOf: (id: string) => byId.get(id)?.kind as string | undefined };
}

export interface ProposeResult {
    readonly made: number;
    readonly kept: number;
    readonly removed: number;
    /** More were made than may wait on a plan: the rest are made once some are decided. */
    readonly truncated: boolean;
    readonly heldBack: readonly { readonly kind: PatternProposalKind; readonly tables: readonly BuiltTableName[] }[];
    readonly unreviewed: readonly BuiltTableName[];
}

/** "Propose structure": the proposals the plan's gaps make now. */
export async function proposeStructure(ctx: WorkspaceRequestContext, bookId: string, planId: string, deps: ProposalDeps = {}): Promise<ProposeResult> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    const strict = strictTables(deps);
    const result = await withCheckSlot(() =>
        runInWritableBook(ctx, bookId, async (db) => {
            await requireNovel(db, ctx, bookId);
            await assertFeature(db, ctx, 'PATTERN_PLANS');
            await RecombinationPlanRepository.lock(db, planId);
            await requirePlan(db, ctx, bookId, planId);
            const { check, plan, beats, kindOf } = await proposalInput(db, ctx, bookId, planId);
            const made = proposalsFor(plan, check, { beats, kindOf, compare: compareRanks }, { strictTables: strict });
            const pending = (await PatternProposalRepository.pending(db, ctx.workspaceId, planId)).slice(0, PATTERN_PROPOSALS_PENDING_MAX);
            const decided = await PatternProposalRepository.decidedWith(db, ctx.workspaceId, planId, made.drafts.map((d) => d.fingerprint));
            const refused = new Set(decided.filter((d) => d.status === 'REJECTED' || (d.status === 'ACCEPTED' && d.kind === 'NEW_THREAD')).map((d) => d.fingerprint));
            const wanted = made.drafts.filter((d) => !refused.has(d.fingerprint));
            const wantedPrints = new Set(wanted.map((d) => d.fingerprint));
            // A pending proposal the plan no longer makes, as it stands, goes: its target was met or changed.
            const stale = pending.filter((p) => !wantedPrints.has(p.fingerprint));
            await PatternProposalRepository.removePending(db, ctx.workspaceId, planId, stale.map((p) => p.id));
            const keptPrints = new Set(pending.filter((p) => wantedPrints.has(p.fingerprint)).map((p) => p.fingerprint));
            const fresh = wanted.filter((d) => !keptPrints.has(d.fingerprint));
            const room = Math.max(0, PATTERN_PROPOSALS_PENDING_MAX - keptPrints.size);
            const inserted = fresh.slice(0, room);
            await PatternProposalRepository.insertMany(
                db,
                ctx.workspaceId,
                bookId,
                planId,
                inserted.map((d) => ({
                    kind: d.kind,
                    targetKey: d.targetKey,
                    fingerprint: d.fingerprint,
                    stepId: d.stepId,
                    pin: d.pin,
                    ...(d.kind === 'NEW_BEAT' ? { beatFunction: d.beatFunction, act: d.act, slotAfterId: d.slotAfterId, slotBeforeId: d.slotBeforeId } : {}),
                    ...(d.kind === 'NEW_ELEMENT' ? { roleId: d.roleId, elementKind: d.elementKind } : {}),
                    ...(d.kind === 'NEW_RELATION' ? { relationType: d.relationType, fromElementId: d.fromElementId, toElementId: d.toElementId } : {}),
                    ...(d.kind === 'NEW_THREAD' ? { threadKind: d.threadKind } : {}),
                })),
            );
            return { made: inserted.length, kept: keptPrints.size, removed: stale.length, truncated: fresh.length > room, heldBack: made.heldBack, unreviewed: made.unreviewed };
        }),
    );
    await logEvent(ctx, {
        action: 'PATTERN_STRUCTURE_PROPOSED',
        entityType: 'RecombinationPlan',
        entityId: planId,
        details: { bookId, made: result.made, kept: result.kept, removed: result.removed, truncated: result.truncated, heldBack: result.heldBack.map((h) => h.kind) },
    });
    return result;
}

export interface ProposalView {
    readonly id: string;
    readonly kind: PatternProposalKind;
    readonly targetKey: string;
    readonly status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
    readonly pin: string;
    readonly beatFunction: string | null;
    readonly act: string | null;
    readonly slot: { readonly after: { id: string; name: string } | null; readonly before: { id: string; name: string } | null } | null;
    readonly elementKind: string | null;
    readonly relationType: string | null;
    readonly from: { id: string; name: string } | null;
    readonly to: { id: string; name: string } | null;
    readonly threadKind: string | null;
    readonly createdEntityId: string | null;
    readonly createdAt: string;
    readonly decidedAt: string | null;
}

/** The plan's pending proposals and its latest decided ones, with the names of the entries they name (read now). */
export async function listProposals(ctx: WorkspaceRequestContext, bookId: string, planId: string): Promise<{ pending: ProposalView[]; decided: ProposalView[]; decidedTruncated: boolean; canPropose: boolean; canDecide: boolean }> {
    offered();
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireNovel(db, ctx, bookId);
        await requirePlan(db, ctx, bookId, planId);
        const pending = (await PatternProposalRepository.pending(db, ctx.workspaceId, planId)).slice(0, PATTERN_PROPOSALS_PENDING_MAX);
        const decidedRows = await PatternProposalRepository.decided(db, ctx.workspaceId, planId);
        const decided = decidedRows.slice(0, PATTERN_PROPOSALS_DECIDED_SHOWN);
        const ids = [...new Set([...pending, ...decided].flatMap((p) => [p.slotAfterId, p.slotBeforeId, p.fromElementId, p.toElementId].filter((x): x is string => x !== null)))];
        const names = new Map((await RecombinationPlanRepository.elements(db, ctx.workspaceId, bookId, ids)).map((e) => [e.id, { id: e.id, name: e.name }]));
        const view = (p: (typeof pending)[number]): ProposalView => ({
            id: p.id,
            kind: p.kind as PatternProposalKind,
            targetKey: p.targetKey,
            status: p.status as ProposalView['status'],
            pin: p.pin,
            beatFunction: p.beatFunction,
            act: p.act,
            slot: p.kind === 'NEW_BEAT' ? { after: p.slotAfterId ? (names.get(p.slotAfterId) ?? null) : null, before: p.slotBeforeId ? (names.get(p.slotBeforeId) ?? null) : null } : null,
            elementKind: p.elementKind,
            relationType: p.relationType,
            from: p.fromElementId ? (names.get(p.fromElementId) ?? null) : null,
            to: p.toElementId ? (names.get(p.toElementId) ?? null) : null,
            threadKind: p.threadKind,
            createdEntityId: p.createdEntityId,
            createdAt: p.createdAt.toISOString(),
            decidedAt: p.decidedAt?.toISOString() ?? null,
        });
        return { pending: pending.map(view), decided: decided.map(view), decidedTruncated: decidedRows.length > PATTERN_PROPOSALS_DECIDED_SHOWN, canPropose: ctx.permissions.patterns.plan, canDecide: ctx.permissions.bible.edit };
    });
}

function decidedConflict(): ConflictError {
    return new ConflictError('This proposal was decided already.', { reason: 'PROPOSAL_DECIDED' });
}

/** Refuse a member a kind does not take (a 400, before anything is written). */
function onlyFor(kind: PatternProposalKind, input: AcceptPatternProposalInput): void {
    const allowed: Record<PatternProposalKind, readonly (keyof AcceptPatternProposalInput)[]> = {
        NEW_BEAT: ['name', 'act', 'beatFunction', 'placement'],
        NEW_ELEMENT: ['name', 'elementKind'],
        NEW_RELATION: ['relationType'],
        NEW_THREAD: ['title', 'threadKind'],
    };
    const extra = (Object.keys(input) as (keyof AcceptPatternProposalInput)[]).filter((k) => input[k] !== undefined && !allowed[kind].includes(k));
    if (extra.length > 0) throw new ValidationError('That does not belong to this kind of proposal.', { reason: 'NOT_FOR_THIS_KIND', fields: extra });
}

export interface AcceptResult {
    readonly proposalId: string;
    readonly kind: PatternProposalKind;
    readonly createdEntityId: string;
    readonly versionNumber: number | null;
    readonly placed: boolean | null;
}

/** Accept one proposal, with what the author typed and chose. */
export async function acceptPatternProposal(ctx: WorkspaceRequestContext, bookId: string, planId: string, proposalId: string, raw: unknown): Promise<AcceptResult> {
    offered();
    await assertPermission(ctx, 'bible.edit');
    const id = ProposalIdParam.parse(proposalId);
    const input = AcceptPatternProposalInput.parse(raw ?? {});
    for (let attempt = 1; ; attempt++) {
        try {
            return await runInWritableBook(ctx, bookId, (db) => acceptInTx(db, ctx, bookId, planId, id, input));
        } catch (err) {
            // A slug derived from the typed name lost to a concurrent create: ours to move on from, in a fresh transaction.
            if (!isUniqueViolation(err) || attempt >= DERIVED_SLUG_ATTEMPTS) throw err;
        }
    }
}

async function acceptInTx(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, planId: string, id: string, input: AcceptPatternProposalInput): Promise<AcceptResult> {
    await requireNovel(db, ctx, bookId);
    await assertFeature(db, ctx, 'PATTERN_PLANS');
    await RecombinationPlanRepository.lock(db, planId);
    await requirePlan(db, ctx, bookId, planId);
    const peek = await PatternProposalRepository.find(db, ctx.workspaceId, bookId, planId, id);
    if (!peek) throw new NotFoundError('Proposal not found.');
    const kind = peek.kind as PatternProposalKind;
    onlyFor(kind, input);
    // The book's lock order: names, then a beat's order, then the elements (8.3), taken before any row.
    if (kind === 'NEW_BEAT' || kind === 'NEW_ELEMENT') await BibleElementRepository.lockNames(db, bookId);
    if (kind === 'NEW_BEAT') await BibleElementRepository.lockOrder(db, bookId, 'PLOT_BEAT');
    const named = [peek.fromElementId, peek.toElementId].filter((x): x is string => x !== null);
    if (named.length > 0) await RecombinationPlanRepository.elements(db, ctx.workspaceId, bookId, named, { keyShare: true });
    await PatternProposalRepository.lockRow(db, ctx.workspaceId, id);
    const p = await PatternProposalRepository.find(db, ctx.workspaceId, bookId, planId, id);
    if (!p) throw new NotFoundError('Proposal not found.');
    if (p.status !== 'PENDING') throw decidedConflict();
    await RecombinationPlanRepository.lockRow(db, ctx.workspaceId, planId);
    const { plan, read, beats } = await proposalInput(db, ctx, bookId, planId);
    const step = plan.steps.find((s) => s.id === p.stepId);
    if (!step) throw new NotFoundError('Proposal not found.');
    // A pattern re-pinned since is another structure: the proposal was made for the pin it names.
    if (plan.pins[step.position] !== p.pin) throw new ConflictError('The pattern this was proposed from has changed.', { reason: 'PROPOSAL_STALE' });
    const sourcePattern = { stepId: p.stepId, pin: p.pin };
    const audit: Parameters<typeof logEvent>[1][] = [];
    let created: { id: string; versionNumber: number | null; placed: boolean | null };
    const changed: string[] = [];

    switch (kind) {
        case 'NEW_BEAT': {
            if (step.skipped) throw new ConflictError('This step is left out of the book now.', { reason: 'STEP_SKIPPED' });
            if (step.beatId !== null) throw new ConflictError('A beat already realizes this step.', { reason: 'STEP_TAKEN' });
            const name = requiredLine(input.name ?? '', ELEMENT_NAME_MAX, 'Name');
            if (await bookHoldsElementName(db, ctx, bookId, name)) throw new ConflictError('The book already has an element of that name.', { reason: 'ELEMENT_EXISTS' });
            // D25, "refuse and ask": as proposed only while its slot stands; otherwise the author names the place.
            let target: { after: string | null; before: string | null } | null = { after: p.slotAfterId, before: p.slotBeforeId };
            if (input.placement === undefined) {
                const now = resolvePlanSlot(plan, beats, step.key, compareRanks);
                if (now.after !== p.slotAfterId || now.before !== p.slotBeforeId) throw new ConflictError('The place this beat was proposed for has changed.', { reason: 'SLOT_CHANGED', now: { after: now.after, before: now.before } });
            } else target = 'unplaced' in input.placement ? null : input.placement;
            const act = input.act !== undefined ? input.act : p.act;
            const beatFunction = input.beatFunction ?? p.beatFunction!;
            if (act !== p.act) changed.push('ACT');
            if (beatFunction !== p.beatFunction) changed.push('BEAT_FUNCTION');
            const fields = [{ key: 'beat_function', value: beatFunction }, ...(act !== null ? [{ key: ACT_FIELD_KEY, value: act }] : [])];
            // The values the template takes, refused before anything is written (a choice it does not offer is a 400).
            normaliseFieldEntries('PLOT_BEAT', fields);
            // The place first, before the element's audit row ("AUDIT LAST", bible-order.ts): a spent gap rebalances here.
            const reserved = target === null ? null : await reserveOrderPlaceTx(db, ctx, bookId, 'PLOT_BEAT', target);
            const { element, version } = await createElementInTx(
                db,
                ctx,
                bookId,
                { kind: 'PLOT_BEAT', name, summary: null, customLabel: null, fields, orderRank: reserved?.rank ?? null },
                { source: 'PATTERN', sourcePattern },
            );
            if (reserved) await recordRebalance(db, ctx, bookId, 'PLOT_BEAT', reserved.rebalanced);
            await RecombinationPlanRepository.setStep(db, ctx.workspaceId, planId, step.key, { beatId: element.id, skipped: false });
            created = { id: element.id, versionNumber: version.versionNumber, placed: reserved !== null };
            break;
        }
        case 'NEW_ELEMENT': {
            const role = read.roles.find((r) => r.id === p.roleId);
            if (!role) throw new NotFoundError('Proposal not found.');
            if (role.elementId !== null) throw new ConflictError('An element already plays this role.', { reason: 'ROLE_BOUND' });
            const elementKind = input.elementKind ?? p.elementKind!;
            if (!role.kinds.includes(elementKind)) throw new ValidationError('That kind does not play this role.', { reason: 'ROLE_KIND', kinds: role.kinds });
            if (elementKind !== p.elementKind) changed.push('KIND');
            const name = requiredLine(input.name ?? '', ELEMENT_NAME_MAX, 'Name');
            if (await bookHoldsElementName(db, ctx, bookId, name)) throw new ConflictError('The book already has an element of that name.', { reason: 'ELEMENT_EXISTS' });
            const { element, version } = await createElementInTx(db, ctx, bookId, { kind: elementKind as BibleElementKind, name, summary: null, customLabel: null, fields: [] }, { source: 'PATTERN', sourcePattern });
            await RecombinationPlanRepository.bindRole(db, ctx.workspaceId, planId, role.roleKey, element.id);
            created = { id: element.id, versionNumber: version.versionNumber, placed: null };
            break;
        }
        case 'NEW_RELATION': {
            // The tie as it stands: the same constraint, between the same two bound elements.
            const tie = read.constraints.find((k) => k.constraintKey === p.targetKey && k.kind === 'TIE');
            const bound = (roleKey: string | null) => read.roles.find((r) => r.roleKey === roleKey)?.elementId ?? null;
            const ends = tie ? [bound(tie.a), bound(tie.b)] : [];
            if (!tie || !ends.includes(p.fromElementId) || !ends.includes(p.toElementId)) throw new ConflictError('The tie this relation was proposed for has changed.', { reason: 'PROPOSAL_STALE' });
            const relationType = input.relationType ?? p.relationType!;
            if (relationType !== p.relationType) changed.push('RELATION_TYPE');
            const made = await createRelationInTx(db, ctx, bookId, { fromElementId: p.fromElementId!, toElementId: p.toElementId!, type: relationType, note: null }, { source: 'PATTERN', sourcePattern }, { deferAudit: true });
            if (made.deferredAudit) audit.push(made.deferredAudit);
            created = { id: made.relation.id, versionNumber: made.versionNumber, placed: null };
            break;
        }
        case 'NEW_THREAD': {
            const threadKind = input.threadKind ?? p.threadKind!;
            if (threadKind !== p.threadKind) changed.push('THREAD_KIND');
            // A thread has no version table: its audit row names the step and the pin (D55).
            const made = await createThreadInTx(db, ctx, bookId, { kind: threadKind, title: input.title ?? '', note: null, state: 'OPEN', subjectElementId: null }, { origin: 'STORY_PLAN', deferAudit: true, auditDetails: { sourcePatternStepId: p.stepId, sourcePatternPin: p.pin } });
            if (made.deferredAudit) audit.push(made.deferredAudit);
            created = { id: made.row.id, versionNumber: null, placed: null };
            break;
        }
    }

    // The step's beat (or the role's element) is written; now the decision, then the audit rows, last.
    if ((await PatternProposalRepository.decide(db, ctx.workspaceId, p.id, { status: 'ACCEPTED', decidedById: ctx.userId ?? null, createdEntityId: created.id })) !== 1) throw decidedConflict();
    await RecombinationPlanRepository.touch(db, ctx.workspaceId, planId, ctx.userId ?? null);
    for (const a of audit) await logEvent(ctx, a, { db });
    await logEvent(
        ctx,
        {
            action: 'PATTERN_PROPOSAL_ACCEPTED',
            entityType: 'PatternProposal',
            entityId: p.id,
            details: { bookId, planId, kind, targetKey: p.targetKey, sourcePatternStepId: p.stepId, sourcePatternPin: p.pin, createdEntityId: created.id, changed, ...(created.placed !== null ? { placed: created.placed } : {}) },
        },
        { db },
    );
    return { proposalId: p.id, kind, createdEntityId: created.id, versionNumber: created.versionNumber, placed: created.placed };
}

/** Turn one proposal down: it is not made again while its target is as it is. */
export async function rejectPatternProposal(ctx: WorkspaceRequestContext, bookId: string, planId: string, proposalId: string): Promise<{ proposalId: string }> {
    offered();
    await assertPermission(ctx, 'bible.edit');
    const id = ProposalIdParam.parse(proposalId);
    const p = await runInWritableBook(ctx, bookId, async (db) => {
        await requireNovel(db, ctx, bookId);
        await RecombinationPlanRepository.lock(db, planId);
        await requirePlan(db, ctx, bookId, planId);
        const row = await PatternProposalRepository.find(db, ctx.workspaceId, bookId, planId, id);
        if (!row) throw new NotFoundError('Proposal not found.');
        if ((await PatternProposalRepository.decide(db, ctx.workspaceId, id, { status: 'REJECTED', decidedById: ctx.userId ?? null, createdEntityId: null })) !== 1) throw decidedConflict();
        return row;
    });
    await logEvent(ctx, { action: 'PATTERN_PROPOSAL_REJECTED', entityType: 'PatternProposal', entityId: p.id, details: { bookId, planId, kind: p.kind, targetKey: p.targetKey } });
    return { proposalId: p.id };
}
