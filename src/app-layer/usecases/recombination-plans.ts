/**
 * RECOMBINATION PLANS (Phase 8.3; D55, D58, D63, D64): the author lays catalogue patterns over one book, joined by CHAIN
 * or OVERLAY, binds the plan's roles to elements and its steps to beats, and reads what the book already satisfies,
 * what conflicts and what is missing. NOTHING HERE WRITES THE BIBLE OR CALLS A MODEL (proposals are 8.4's).
 *
 *   the switch    PATTERNS (`patternsPageOffered`, D65): off, every call is a 404
 *   reading       `bible.view`, the book's scope (a collaborator's granted books only)
 *   changing      `patterns.plan` (OWNER, EDITOR, a co-author on its granted books), then in one transaction: the
 *                 writability seam FIRST (the book's lock, its scope, the sample book, the plan's book limit), the
 *                 `PATTERN_PLANS` feature, the plan's lock (`recombination-plan:<id>`), the elements it binds
 *                 FOR KEY SHARE, and only then the plan's own rows; audit last
 *   versions      every change names `expectedVersion` (409 VERSION_CONFLICT, `currentVersion`, nothing written)
 *   pins          a catalogue pattern pinned by `key@sha256:<hex>` of its structure (`cataloguePatternPin`): one the
 *                 catalogue now holds under another hash reads CHANGED and may be re-pinned; with no mounted catalogue
 *                 the pin reads NOT_ASSESSED (CATALOGUE_NOT_MOUNTABLE), never CHANGED, and the plan still checks from its
 *                 own rows
 *   keys          a plan role and step are `p<n>:<part>`: only the LAST pattern may be removed, so no key moves
 *   the check     computed on every read (`checkPlan`), never stored, at most `PATTERN_CHECKS_PER_PROCESS` at once
 *                 (429 PATTERN_CHECK_BUSY with Retry-After past it)
 */
import type { Prisma } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { logEvent } from '@/app-layer/events/audit';
import { PLAN_BEAT_SCENES_MAX, PLAN_RELATIONS_MAX, PLANS_PER_BOOK_MAX, RecombinationPlanRepository } from '@/app-layer/repositories/recombination-plan.repository';
import { AddPatternInput, BindRoleInput, CreatePlanInput, DeletePlanInput, PLAN_NOTES_MAX, PLAN_TITLE_MAX, RepinInput, SetStepInput, UpdatePlanInput } from '@/app-layer/schemas/recombination-plans';
import { requireNovel } from './bible-common';
import { assertFeature } from './entitlements';
import { runInWritableBook } from './book-writability';
import { deploymentPackRecordMode } from './interview-packs';
import { patternsPageOffered } from './patterns-offered';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, RateLimitedError, ValidationError } from '@/lib/errors/types';
import { plainBlock, plainLine } from '@/lib/bible/text';
import { catalogueMount, type CatalogueMount } from '@/lib/patterns/catalogue/mount';
import { patternDefOf, type CataloguePattern } from '@/lib/patterns/catalogue/patterns-file';
import { checkPlan, type PlanCheck, type StoredConstraint } from '@/lib/patterns/plans/check';
import { composePlan, planKey, storedConstraints, type ComposedPlan, type CompositionProblem, type CompositionRefusal, type PlanOperator, type RoleShare } from '@/lib/patterns/plans/compose';
import { cataloguePatternPin } from '@/lib/patterns/plans/pin';

/** Checks a process runs at once (8.3); past it the read is refused 429 PATTERN_CHECK_BUSY. */
export const PATTERN_CHECKS_PER_PROCESS = 2;
export const PATTERN_CHECK_RETRY_AFTER_SECONDS = 2;

let checksRunning = 0;

/** Where the plans read the catalogue from; a test points it at a fixture. */
export interface PlanDeps {
    readonly mount?: () => CatalogueMount;
}

export function mounted(deps: PlanDeps): CatalogueMount {
    return deps.mount?.() ?? catalogueMount({ mode: deploymentPackRecordMode() });
}

export function offered(): void {
    if (!patternsPageOffered()) throw new NotFoundError('Not found.');
}

function conflict(currentVersion: number, expected: number): never {
    throw new ConflictError('This plan was changed since you opened it.', { reason: 'VERSION_CONFLICT', currentVersion, expectedVersion: expected });
}

function titleOf(raw: string): string {
    const t = plainLine(raw);
    if (t.length === 0) throw new ValidationError('A plan needs a title.', { reason: 'TITLE_EMPTY' });
    if (t.length > PLAN_TITLE_MAX) throw new ValidationError('The title is too long.', { reason: 'TOO_LONG', max: PLAN_TITLE_MAX });
    return t;
}

function notesOf(raw: string | null | undefined): string | null {
    if (raw === null || raw === undefined) return null;
    const t = plainBlock(raw);
    if (t.length > PLAN_NOTES_MAX) throw new ValidationError('The notes are too long.', { reason: 'TOO_LONG', max: PLAN_NOTES_MAX });
    return t.length === 0 ? null : t;
}

/** The plan, or the 404 every unseen plan gets. */
export async function requirePlan(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, planId: string) {
    const plan = await RecombinationPlanRepository.find(db, ctx.workspaceId, bookId, planId);
    if (!plan) throw new NotFoundError('Plan not found.');
    return plan;
}

// ─── Reading ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type PinState = { readonly state: 'CURRENT' } | { readonly state: 'CHANGED' } | { readonly state: 'GONE' } | { readonly state: 'NOT_ASSESSED'; readonly reason: 'CATALOGUE_NOT_MOUNTABLE' | 'CATALOGUE_NOT_PRESENT' };

export interface PlanSummaryView {
    readonly id: string;
    readonly title: string;
    readonly version: number;
    readonly createdAt: string;
}

export interface PlanView {
    readonly id: string;
    readonly bookId: string;
    readonly title: string;
    readonly notes: string | null;
    readonly version: number;
    readonly patterns: readonly { readonly position: number; readonly patternKey: string; readonly operator: PlanOperator | null; readonly pin: PinState; readonly label: string | null }[];
    readonly roles: readonly {
        readonly key: string;
        readonly kinds: readonly string[];
        readonly element: { readonly id: string; readonly name: string; readonly kind: string } | null;
        readonly elementLost: boolean;
        readonly sources: readonly { readonly position: number; readonly role: string; readonly label: string | null }[];
    }[];
    readonly steps: readonly {
        readonly key: string;
        readonly position: number;
        readonly move: string;
        readonly slots: Readonly<Record<string, string>>;
        readonly rank: number;
        readonly beat: { readonly id: string; readonly name: string } | null;
        readonly beatLost: boolean;
        readonly skipped: boolean;
        readonly label: string | null;
    }[];
    readonly constraints: readonly StoredConstraint[];
    readonly check: PlanCheck;
    /** Whether the viewer may change it (`patterns.plan`, the book writable, the plan feature): the page offers nothing else. */
    readonly canChange: boolean;
}

function pinState(mount: CatalogueMount, key: string, pin: string): PinState {
    if (mount.state === 'NOT_PRESENT') return { state: 'NOT_ASSESSED', reason: 'CATALOGUE_NOT_PRESENT' };
    if (mount.state === 'REFUSED') return { state: 'NOT_ASSESSED', reason: 'CATALOGUE_NOT_MOUNTABLE' };
    const p = mount.catalogue.patterns.find((x) => x.name === key);
    if (!p) return { state: 'GONE' };
    return cataloguePatternPin(p) === pin ? { state: 'CURRENT' } : { state: 'CHANGED' };
}

function storedToCheck(rows: Awaited<ReturnType<typeof RecombinationPlanRepository.constraints>>): StoredConstraint[] {
    return rows.map((r): StoredConstraint => {
        switch (r.kind) {
            case 'BEFORE':
                return { key: r.constraintKey, kind: 'BEFORE', a: r.a!, b: r.b!, order: r.orderScale === 'TELLING' ? 'TELLING' : 'STORY' };
            case 'DISTINCT':
            case 'SAME':
            case 'INSIDE':
                return { key: r.constraintKey, kind: r.kind, a: r.a!, b: r.b! };
            case 'TIE':
                return { key: r.constraintKey, kind: 'TIE', tie: r.tie!, a: r.a!, b: r.b! };
            case 'NOT': {
                const inner = (r.inner ?? {}) as { ties?: { tie: string; a: string; b: string }[]; steps?: number };
                return { key: r.constraintKey, kind: 'NOT', ties: inner.ties ?? [], steps: inner.steps ?? 0 };
            }
            default:
                return { key: r.constraintKey, kind: 'NOT_BETWEEN' };
        }
    });
}

/**
 * A plan's rows and the book's rows its check reads, by the ids the plan names (the repository's header), in the
 * caller's transaction. The caller has asked the book (`requireNovel`).
 */
export async function readPlanForCheck(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, planId: string) {
    const plan = await requirePlan(db, ctx, bookId, planId);
    const [patterns, roles, steps, constraints] = [
        await RecombinationPlanRepository.patterns(db, ctx.workspaceId, planId),
        await RecombinationPlanRepository.roles(db, ctx.workspaceId, planId),
        await RecombinationPlanRepository.steps(db, ctx.workspaceId, planId),
        await RecombinationPlanRepository.constraints(db, ctx.workspaceId, planId),
    ];
    const bound = roles.flatMap((r) => (r.elementId ? [r.elementId] : []));
    const beats = steps.flatMap((s) => (s.beatId ? [s.beatId] : []));
    const elements = await RecombinationPlanRepository.elements(db, ctx.workspaceId, bookId, [...new Set([...bound, ...beats])]);
    const fields = await RecombinationPlanRepository.filledFields(db, ctx.workspaceId, bound);
    const relations = await RecombinationPlanRepository.relationsAmong(db, ctx.workspaceId, bookId, [...new Set(bound)]);
    const links = await RecombinationPlanRepository.beatScenes(db, ctx.workspaceId, bookId, [...new Set(beats)]);
    return { plan, patterns, roles, steps, constraints, elements, fields, relations, links };
}

export type PlanRead = Awaited<ReturnType<typeof readPlanForCheck>>;

/** The plan's check over what `readPlanForCheck` read: pure, and worked out now. */
export function checkRead(read: PlanRead): { check: PlanCheck; stored: StoredConstraint[] } {
    const { patterns, roles, steps, constraints, elements, fields, relations, links } = read;
    const filled = new Map<string, string[]>();
    for (const f of fields) filled.set(f.elementId, [...(filled.get(f.elementId) ?? []), f.key]);
    const stored = storedToCheck(constraints);
    const check = checkPlan(
        {
            patterns: patterns.length,
            roles: roles.map((r) => ({ key: r.roleKey, kinds: r.kinds as never, elementId: r.elementId, elementLost: r.elementLost })),
            steps: steps.map((s) => ({ key: s.stepKey, beatId: s.beatId, beatLost: s.beatLost, skipped: s.skipped })),
            constraints: stored,
        },
        {
            elements: elements.map((e) => ({ id: e.id, kind: e.kind, orderRank: e.orderRank, filled: filled.get(e.id) ?? [] })),
            relations: relations.slice(0, PLAN_RELATIONS_MAX).map((r) => ({ id: r.id, type: r.type, from: r.fromElementId, to: r.toElementId })),
            scenes: [...new Map(links.slice(0, PLAN_BEAT_SCENES_MAX).map((l) => [l.sceneId, { id: l.sceneId, place: [l.scene.chapter.part.rank, l.scene.chapter.rank, l.scene.rank] }])).values()],
            beatScenes: links.slice(0, PLAN_BEAT_SCENES_MAX).map((l) => ({ beat: l.beatElementId, scene: l.sceneId })),
            // A read cut at its bound claims no absence (the check's header).
            truncated: relations.length > PLAN_RELATIONS_MAX || links.length > PLAN_BEAT_SCENES_MAX,
        },
    );
    return { check, stored };
}

/** A check slot of this process (at most `PATTERN_CHECKS_PER_PROCESS`, 429 PATTERN_CHECK_BUSY past it), held while `run` runs. */
export async function withCheckSlot<T>(run: () => Promise<T>): Promise<T> {
    if (checksRunning >= PATTERN_CHECKS_PER_PROCESS) {
        throw new RateLimitedError('The plan check is busy. Try again in a moment.', { reason: 'PATTERN_CHECK_BUSY', retryAfterSeconds: PATTERN_CHECK_RETRY_AFTER_SECONDS });
    }
    checksRunning++;
    try {
        return await run();
    } finally {
        checksRunning--;
    }
}

/** The book's plans, oldest first. */
export async function listPlans(ctx: WorkspaceRequestContext, bookId: string): Promise<{ plans: PlanSummaryView[]; truncated: boolean; canCreate: boolean }> {
    offered();
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireNovel(db, ctx, bookId);
        const rows = await RecombinationPlanRepository.list(db, ctx.workspaceId, bookId);
        return {
            plans: rows.slice(0, PLANS_PER_BOOK_MAX).map((p) => ({ id: p.id, title: p.planTitle, version: p.version, createdAt: p.createdAt.toISOString() })),
            truncated: rows.length > PLANS_PER_BOOK_MAX,
            canCreate: ctx.permissions.patterns.plan && rows.length < PLANS_PER_BOOK_MAX,
        };
    });
}

/** One plan with its check, computed now. */
export async function getPlan(ctx: WorkspaceRequestContext, bookId: string, planId: string, deps: PlanDeps = {}): Promise<PlanView> {
    offered();
    await assertPermission(ctx, 'bible.view');
    return withCheckSlot(async () => {
        const mount = mounted(deps);
        const read = await runInWorkspaceContext(ctx, async (db) => {
            await requireNovel(db, ctx, bookId);
            return readPlanForCheck(db, ctx, bookId, planId);
        });
        const { plan, patterns, roles, steps, elements } = read;
        const { check, stored } = checkRead(read);
        const byId = new Map(elements.map((e) => [e.id, e]));
        const catalogue = mount.state === 'MOUNTED' ? mount.catalogue.patterns : [];
        const patternOf = (position: number): CataloguePattern | undefined => {
            const row = patterns.find((p) => p.position === position);
            const p = row ? catalogue.find((x) => x.name === row.patternKey) : undefined;
            return p && row && cataloguePatternPin(p) === row.pin ? p : undefined;
        };
        return {
            id: plan.id,
            bookId,
            title: plan.planTitle,
            notes: plan.planNotes,
            version: plan.version,
            patterns: patterns.map((p) => ({ position: p.position, patternKey: p.patternKey, operator: (p.operator as PlanOperator | null) ?? null, pin: pinState(mount, p.patternKey, p.pin), label: patternOf(p.position)?.label ?? null })),
            roles: roles.map((r) => {
                const e = r.elementId ? byId.get(r.elementId) : undefined;
                return {
                    key: r.roleKey,
                    kinds: r.kinds,
                    element: e ? { id: e.id, name: e.name, kind: e.kind } : null,
                    elementLost: r.elementLost,
                    sources: r.sources.map((s) => ({ position: s.position, role: s.patternRole, label: patternOf(s.position)?.roles.find((x) => x.key === s.patternRole)?.label ?? null })),
                };
            }),
            steps: steps.map((s) => {
                const e = s.beatId ? byId.get(s.beatId) : undefined;
                const stepPart = s.stepKey.slice(s.stepKey.indexOf(':') + 1);
                return {
                    key: s.stepKey,
                    position: s.position,
                    move: s.move,
                    slots: s.slots as Record<string, string>,
                    rank: s.rank,
                    beat: e ? { id: e.id, name: e.name } : null,
                    beatLost: s.beatLost,
                    skipped: s.skipped,
                    label: patternOf(s.position)?.steps.find((x) => x.key === stepPart)?.label ?? null,
                };
            }),
            constraints: stored,
            check,
            canChange: ctx.permissions.patterns.plan,
        };
    });
}

// ─── Changing ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The writable, planned book's transaction: seam first, then the feature, then the plan's lock and version. */
async function inPlan<T>(ctx: WorkspaceRequestContext, bookId: string, planId: string, expectedVersion: number | (() => number), body: (db: PrismaTx) => Promise<T>, options: { feature?: boolean } = {}): Promise<T> {
    return runInWritableBook(ctx, bookId, async (db) => {
        // A game has no story plans (D74), and a deleted book has none: either answers the 404 a book that is not there
        // gets, before anything else (never a version or catalogue refusal).
        await requireNovel(db, ctx, bookId);
        if (options.feature !== false) await assertFeature(db, ctx, 'PATTERN_PLANS');
        // A version that comes with no body (a DELETE) is read here, after the book: a gone book is the 404 it is.
        const expected = typeof expectedVersion === 'function' ? expectedVersion() : expectedVersion;
        await RecombinationPlanRepository.lock(db, planId);
        const plan = await requirePlan(db, ctx, bookId, planId);
        if (plan.version !== expected) conflict(plan.version, expected);
        const out = await body(db);
        // Last, after the plan's own rows: every change is the author's save (the idle clock, D44).
        if (options.feature !== false) await RecombinationPlanRepository.touch(db, ctx.workspaceId, planId, ctx.userId ?? null);
        return out;
    });
}

/** `?expectedVersion=N` of a DELETE, a number, never text. */
function deleteVersionOf(param: unknown): () => number {
    return () => DeletePlanInput.parse({ expectedVersion: typeof param === 'string' && /^\d{1,10}$/.test(param) ? Number(param) : param }).expectedVersion;
}

export async function createPlan(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<{ id: string; version: number }> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    const parsed = CreatePlanInput.parse(input ?? {});
    const planTitle = titleOf(parsed.title);
    const planNotes = notesOf(parsed.notes);
    const created = await runInWritableBook(ctx, bookId, async (db) => {
        await requireNovel(db, ctx, bookId);
        await assertFeature(db, ctx, 'PATTERN_PLANS');
        await RecombinationPlanRepository.lockBookPlans(db, bookId);
        if ((await RecombinationPlanRepository.count(db, ctx.workspaceId, bookId)) >= PLANS_PER_BOOK_MAX) {
            throw new ConflictError('This book holds as many plans as it may.', { reason: 'PLANS_FULL', max: PLANS_PER_BOOK_MAX });
        }
        return RecombinationPlanRepository.create(db, ctx.workspaceId, { bookId, planTitle, planNotes, createdById: ctx.userId ?? null });
    });
    await logEvent(ctx, { action: 'RECOMBINATION_PLAN_CREATED', entityType: 'RecombinationPlan', entityId: created.id, details: { bookId } });
    return { id: created.id, version: created.version };
}

export async function updatePlan(ctx: WorkspaceRequestContext, bookId: string, planId: string, input: unknown): Promise<{ version: number }> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    const parsed = UpdatePlanInput.parse(input ?? {});
    const data: { planTitle?: string; planNotes?: string | null } = {};
    if (parsed.title !== undefined) data.planTitle = titleOf(parsed.title);
    if (parsed.notes !== undefined) data.planNotes = notesOf(parsed.notes);
    const row = await inPlan(ctx, bookId, planId, parsed.expectedVersion, (db) => RecombinationPlanRepository.update(db, ctx.workspaceId, planId, data));
    await logEvent(ctx, { action: 'RECOMBINATION_PLAN_UPDATED', entityType: 'RecombinationPlan', entityId: planId, details: { bookId, changed: [...(data.planTitle !== undefined ? ['TITLE'] : []), ...(parsed.notes !== undefined ? ['NOTES'] : [])] } });
    return { version: row.version };
}

export async function deletePlan(ctx: WorkspaceRequestContext, bookId: string, planId: string, expectedVersionParam: unknown): Promise<{ id: string }> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    // No feature is asked: a plan made on a plan that had the feature may always be deleted.
    await inPlan(ctx, bookId, planId, deleteVersionOf(expectedVersionParam), (db) => RecombinationPlanRepository.delete(db, ctx.workspaceId, planId), { feature: false });
    await logEvent(ctx, { action: 'RECOMBINATION_PLAN_DELETED', entityType: 'RecombinationPlan', entityId: planId, details: { bookId } });
    return { id: planId };
}

/** The shares a plan holds: every role source whose plan role is not its own pattern's key. */
function sharesOf(roles: Awaited<ReturnType<typeof RecombinationPlanRepository.roles>>): RoleShare[] {
    return roles.flatMap((r) => r.sources.filter((s) => planKey(s.position, s.patternRole) !== r.roleKey).map((s) => ({ pattern: s.position, role: s.patternRole, planRole: r.roleKey })));
}

function refused(problems: readonly CompositionProblem[], refusals: readonly CompositionRefusal[]): never {
    if (problems.length > 0) throw new ValidationError('The plan cannot be composed.', { reason: 'COMPOSITION_INVALID', problems });
    throw new ConflictError('The patterns cannot be combined this way.', { reason: refusals[0].code, refusals });
}

/** The catalogue's pattern by name, current in this process's mount; a pin names this pattern's structure. */
function catalogueOrRefuse(mount: CatalogueMount): readonly CataloguePattern[] {
    if (mount.state !== 'MOUNTED') throw new ConflictError('The story-pattern catalogue is not mounted here.', { reason: 'CATALOGUE_NOT_MOUNTABLE' });
    return mount.catalogue.patterns;
}

/**
 * Write a fresh composition into the plan's rows: roles and steps kept by key (a binding and a beat survive, a binding
 * dropped only when its element is no longer of the role's kinds), rows of parts that left deleted, the constraints
 * replaced. Nothing else of the plan moves.
 */
async function writeComposition(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, planId: string, plan: ComposedPlan): Promise<void> {
    const roles = await RecombinationPlanRepository.roles(db, ctx.workspaceId, planId);
    const steps = await RecombinationPlanRepository.steps(db, ctx.workspaceId, planId);
    const bound = roles.flatMap((r) => (r.elementId ? [r.elementId] : []));
    const kindOf = new Map((await RecombinationPlanRepository.elements(db, ctx.workspaceId, bookId, bound, { keyShare: true })).map((e) => [e.id, e.kind as string]));
    const roleByKey = new Map(roles.map((r) => [r.roleKey, r]));
    const stepByKey = new Map(steps.map((s) => [s.stepKey, s]));
    await RecombinationPlanRepository.deleteRoles(db, ctx.workspaceId, planId, roles.filter((r) => !plan.roles.some((x) => x.key === r.roleKey)).map((r) => r.roleKey));
    await RecombinationPlanRepository.deleteSteps(db, ctx.workspaceId, planId, steps.filter((s) => !plan.steps.some((x) => x.key === s.stepKey)).map((s) => s.stepKey));
    for (const r of plan.roles) {
        const sources = r.sources.map((s) => ({ position: s.pattern, patternRole: s.role }));
        const kinds = [...r.kinds];
        const prior = roleByKey.get(r.key);
        if (!prior) await RecombinationPlanRepository.insertRole(db, ctx.workspaceId, { bookId, planId, roleKey: r.key, kinds, sources });
        else {
            const unbind = prior.elementId !== null && !(kinds as readonly string[]).includes(kindOf.get(prior.elementId) ?? '');
            await RecombinationPlanRepository.rewriteRole(db, ctx.workspaceId, prior.id, { bookId, kinds, sources, unbind });
        }
    }
    for (const s of plan.steps) {
        const prior = stepByKey.get(s.key);
        const data = { move: s.move, slots: { ...s.slots }, rank: s.rank };
        if (!prior) await RecombinationPlanRepository.insertStep(db, ctx.workspaceId, { bookId, planId, stepKey: s.key, position: s.pattern, ...data });
        else await RecombinationPlanRepository.rewriteStep(db, ctx.workspaceId, prior.id, data);
    }
    const rows = storedConstraints(plan).map((k) => {
        const origin = k.kind === 'BEFORE' ? (plan.constraints.find((c) => c.kind === 'BEFORE' && c.a === k.a && c.b === k.b && c.order === k.order)?.origin ?? 'OWN') : null;
        switch (k.kind) {
            case 'BEFORE':
                return { constraintKey: k.key, kind: 'BEFORE', a: k.a, b: k.b, orderScale: k.order, tie: null, inner: null, origin };
            case 'TIE':
                return { constraintKey: k.key, kind: 'TIE', a: k.a, b: k.b, orderScale: null, tie: k.tie, inner: null, origin: null };
            case 'NOT':
                return { constraintKey: k.key, kind: 'NOT', a: null, b: null, orderScale: null, tie: null, inner: { ties: k.ties, steps: k.steps } as Prisma.InputJsonValue, origin: null };
            case 'NOT_BETWEEN':
                return { constraintKey: k.key, kind: 'NOT_BETWEEN', a: null, b: null, orderScale: null, tie: null, inner: null, origin: null };
            default:
                return { constraintKey: k.key, kind: k.kind, a: k.a, b: k.b, orderScale: null, tie: null, inner: null, origin: null };
        }
    });
    await RecombinationPlanRepository.replaceConstraints(db, ctx.workspaceId, bookId, planId, rows);
}

/** Compose `pinned` (each by its mounted pattern), or refuse: a pattern changed since pinned is 409 PATTERN_CHANGED. */
function composeFrom(catalogue: readonly CataloguePattern[], pinned: readonly { position: number; patternKey: string; pin: string; operator: string | null }[], shares: readonly RoleShare[], repin?: number): ComposedPlan {
    const inputs = pinned.map((p) => {
        const def = catalogue.find((x) => x.name === p.patternKey);
        if (!def) throw new ConflictError('A pattern of this plan is no longer in the catalogue.', { reason: 'PATTERN_GONE', position: p.position });
        if (p.position !== repin && cataloguePatternPin(def) !== p.pin) throw new ConflictError('A pattern of this plan changed since it was added: re-pin it first.', { reason: 'PATTERN_CHANGED', position: p.position });
        return { pin: cataloguePatternPin(def), operator: (p.operator as PlanOperator | null) ?? null, def: patternDefOf(def) };
    });
    const r = composePlan(inputs, shares);
    if (!r.ok) refused(r.problems, r.refusals);
    return r.plan;
}

export async function addPattern(ctx: WorkspaceRequestContext, bookId: string, planId: string, input: unknown, deps: PlanDeps = {}): Promise<{ version: number }> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    const parsed = AddPatternInput.parse(input ?? {});
    const mount = mounted(deps);
    const { position, pattern } = await inPlan(ctx, bookId, planId, parsed.expectedVersion, async (db) => {
        const catalogue = catalogueOrRefuse(mount);
        const pattern = catalogue.find((p) => p.name === parsed.patternKey);
        if (!pattern) throw new NotFoundError('Pattern not found.');
        const pinned = await RecombinationPlanRepository.patterns(db, ctx.workspaceId, planId);
        const roles = await RecombinationPlanRepository.roles(db, ctx.workspaceId, planId);
        const at = pinned.length + 1;
        const operator = parsed.operator ?? null;
        const shares = [...sharesOf(roles), ...(parsed.shares ?? []).map((s) => ({ pattern: at, role: s.role, planRole: s.planRole }))];
        const plan = composeFrom(catalogue, [...pinned, { position: at, patternKey: pattern.name, pin: cataloguePatternPin(pattern), operator }], shares);
        await RecombinationPlanRepository.insertPattern(db, ctx.workspaceId, { bookId, planId, position: at, patternKey: pattern.name, pin: cataloguePatternPin(pattern), operator });
        await writeComposition(db, ctx, bookId, planId, plan);
        return { position: at, pattern };
    });
    await logEvent(ctx, { action: 'RECOMBINATION_PATTERN_ADDED', entityType: 'RecombinationPlan', entityId: planId, details: { bookId, position, patternKey: pattern.name, operator: parsed.operator ?? null, shares: (parsed.shares ?? []).length } });
    return { version: await currentVersion(ctx, planId) };
}

export async function removeLastPattern(ctx: WorkspaceRequestContext, bookId: string, planId: string, expectedVersionParam: unknown, deps: PlanDeps = {}): Promise<{ version: number }> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    const mount = mounted(deps);
    const position = await inPlan(ctx, bookId, planId, deleteVersionOf(expectedVersionParam), async (db) => {
        const pinned = await RecombinationPlanRepository.patterns(db, ctx.workspaceId, planId);
        if (pinned.length === 0) throw new ConflictError('This plan has no pattern to remove.', { reason: 'NO_PATTERN' });
        const last = pinned[pinned.length - 1].position;
        const rest = pinned.slice(0, -1);
        await RecombinationPlanRepository.deletePattern(db, ctx.workspaceId, planId, last);
        if (rest.length === 0) {
            await writeComposition(db, ctx, bookId, planId, { roles: [], steps: [], ties: [], constraints: [], chainsWithoutStoryOrder: [] });
            return last;
        }
        const roles = await RecombinationPlanRepository.roles(db, ctx.workspaceId, planId);
        const plan = composeFrom(catalogueOrRefuse(mount), rest, sharesOf(roles).filter((s) => s.pattern !== last));
        await writeComposition(db, ctx, bookId, planId, plan);
        return last;
    });
    await logEvent(ctx, { action: 'RECOMBINATION_PATTERN_REMOVED', entityType: 'RecombinationPlan', entityId: planId, details: { bookId, position } });
    return { version: await currentVersion(ctx, planId) };
}

export async function repinPattern(ctx: WorkspaceRequestContext, bookId: string, planId: string, input: unknown, deps: PlanDeps = {}): Promise<{ version: number }> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    const parsed = RepinInput.parse(input ?? {});
    const mount = mounted(deps);
    const pin = await inPlan(ctx, bookId, planId, parsed.expectedVersion, async (db) => {
        const catalogue = catalogueOrRefuse(mount);
        const pinned = await RecombinationPlanRepository.patterns(db, ctx.workspaceId, planId);
        const row = pinned.find((p) => p.position === parsed.position);
        if (!row) throw new NotFoundError('Pattern not found.');
        const def = catalogue.find((x) => x.name === row.patternKey);
        if (!def) throw new ConflictError('This pattern is no longer in the catalogue.', { reason: 'PATTERN_GONE', position: row.position });
        const next = cataloguePatternPin(def);
        if (next === row.pin) throw new ConflictError('This pattern has not changed.', { reason: 'PATTERN_NOT_CHANGED' });
        const roles = await RecombinationPlanRepository.roles(db, ctx.workspaceId, planId);
        const plan = composeFrom(catalogue, pinned, sharesOf(roles), parsed.position);
        // The pin is written once: the row is replaced.
        await RecombinationPlanRepository.deletePattern(db, ctx.workspaceId, planId, row.position);
        await RecombinationPlanRepository.insertPattern(db, ctx.workspaceId, { bookId, planId, position: row.position, patternKey: row.patternKey, pin: next, operator: row.operator });
        await writeComposition(db, ctx, bookId, planId, plan);
        return next;
    });
    await logEvent(ctx, { action: 'RECOMBINATION_PATTERN_REPINNED', entityType: 'RecombinationPlan', entityId: planId, details: { bookId, position: parsed.position, pin } });
    return { version: await currentVersion(ctx, planId) };
}

export async function bindRole(ctx: WorkspaceRequestContext, bookId: string, planId: string, input: unknown): Promise<{ version: number }> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    const parsed = BindRoleInput.parse(input ?? {});
    await inPlan(ctx, bookId, planId, parsed.expectedVersion, async (db) => {
        const roles = await RecombinationPlanRepository.roles(db, ctx.workspaceId, planId);
        const role = roles.find((r) => r.roleKey === parsed.roleKey);
        if (!role) throw new NotFoundError('Role not found.');
        if (parsed.elementId !== null) {
            // The element first, FOR KEY SHARE: its deletion waits for this binding, or this binding for its deletion.
            const [element] = await RecombinationPlanRepository.elements(db, ctx.workspaceId, bookId, [parsed.elementId], { keyShare: true });
            if (!element) throw new NotFoundError('Element not found.');
            if (!role.kinds.includes(element.kind)) throw new ValidationError('That element is not of a kind this role takes.', { reason: 'ROLE_KIND', kinds: role.kinds });
        }
        await RecombinationPlanRepository.bindRole(db, ctx.workspaceId, planId, parsed.roleKey, parsed.elementId);
    });
    await logEvent(ctx, { action: 'RECOMBINATION_ROLE_BOUND', entityType: 'RecombinationPlan', entityId: planId, details: { bookId, roleKey: parsed.roleKey, elementId: parsed.elementId } });
    return { version: await currentVersion(ctx, planId) };
}

export async function setStep(ctx: WorkspaceRequestContext, bookId: string, planId: string, input: unknown): Promise<{ version: number }> {
    offered();
    await assertPermission(ctx, 'patterns.plan');
    const parsed = SetStepInput.parse(input ?? {});
    const skipped = parsed.skipped ?? false;
    if (skipped && parsed.beatId !== null) throw new ValidationError('A skipped step is realized by no beat.', { reason: 'SKIPPED_WITH_BEAT' });
    await inPlan(ctx, bookId, planId, parsed.expectedVersion, async (db) => {
        const steps = await RecombinationPlanRepository.steps(db, ctx.workspaceId, planId);
        if (!steps.some((s) => s.stepKey === parsed.stepKey)) throw new NotFoundError('Step not found.');
        if (parsed.beatId !== null) {
            const [beat] = await RecombinationPlanRepository.elements(db, ctx.workspaceId, bookId, [parsed.beatId], { keyShare: true });
            if (!beat) throw new NotFoundError('Beat not found.');
            if (beat.kind !== 'PLOT_BEAT') throw new ValidationError('A step is realized by a beat.', { reason: 'NOT_A_BEAT' });
        }
        await RecombinationPlanRepository.setStep(db, ctx.workspaceId, planId, parsed.stepKey, { beatId: parsed.beatId, skipped });
    });
    await logEvent(ctx, { action: 'RECOMBINATION_STEP_SET', entityType: 'RecombinationPlan', entityId: planId, details: { bookId, stepKey: parsed.stepKey, beatId: parsed.beatId, skipped } });
    return { version: await currentVersion(ctx, planId) };
}

async function currentVersion(ctx: WorkspaceRequestContext, planId: string): Promise<number> {
    const v = await runInWorkspaceContext(ctx, (db) => RecombinationPlanRepository.version(db, ctx.workspaceId, planId));
    if (v === null) throw new NotFoundError('Plan not found.');
    return v;
}
