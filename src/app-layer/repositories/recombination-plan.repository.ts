/**
 * RECOMBINATION PLANS (Phase 8.3; D55, D63): the plan's own rows, and the few rows of its book its check reads.
 *
 * Every read is bounded: a book's plans by `PLANS_PER_BOOK_MAX` (+1, so a cut is seen), a plan's rows by the plan's own
 * bounds (6 patterns, 24 roles, 60 steps, and its constraints, at most what those compose to), and the book's rows the
 * check needs are read BY THE IDS THE PLAN NAMES (its bound elements, the beats realizing its steps, the scenes those
 * beats link): the same statements at 50 beats as at 2,000, each bounded by the plan's bounds, never by the book's.
 * Every query filters by the workspace and the book, and runs inside `runInWorkspaceContext` (row-level security and
 * the book scope are the second line).
 */
import type { Prisma } from '@prisma/client';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { PLAN_PATTERNS_MAX, PLAN_ROLES_MAX, PLAN_STEPS_MAX } from '@/lib/patterns/plans/bounds';

/** A book holds at most this many plans (8.3). */
export const PLANS_PER_BOOK_MAX = 20;
/** A plan composes to at most this many constraints and ties (a generous multiple of its steps: every pattern holds at most 16 constraints and 6 ties, and a CHAIN adds at most the product of two patterns' steps). */
export const PLAN_CONSTRAINTS_MAX = PLAN_PATTERNS_MAX * (16 + 6) + (PLAN_PATTERNS_MAX - 1) * 8 * 8;
/** Scenes a realized beat may link that the check reads (a beat's first scene decides its telling order). */
export const PLAN_BEAT_SCENES_MAX = PLAN_STEPS_MAX * 50;
/** Relations among a plan's bound elements the check reads (a tie asks for one of a type between two of them). */
export const PLAN_RELATIONS_MAX = PLAN_ROLES_MAX * PLAN_ROLES_MAX * 4;

const PLAN_SELECT = { id: true, bookId: true, planTitle: true, planNotes: true, version: true, createdAt: true, updatedAt: true } as const;

export type PlanRow = Prisma.RecombinationPlanGetPayload<{ select: typeof PLAN_SELECT }>;

export const RecombinationPlanRepository = {
    /** The book's plans, oldest first, one past the bound. */
    list(db: PrismaTx, workspaceId: string, bookId: string) {
        return db.recombinationPlan.findMany({ where: { workspaceId, bookId }, select: PLAN_SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: PLANS_PER_BOOK_MAX + 1 });
    },

    count(db: PrismaTx, workspaceId: string, bookId: string) {
        return db.recombinationPlan.count({ where: { workspaceId, bookId } });
    },

    find(db: PrismaTx, workspaceId: string, bookId: string, planId: string) {
        return db.recombinationPlan.findFirst({ where: { workspaceId, bookId, id: planId }, select: PLAN_SELECT });
    },

    /** The plan's advisory lock (`recombination-plan:<planId>`), taken after the book's locks and before any element's. */
    async lock(db: PrismaTx, planId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recombination-plan:${planId}`}))`;
    },

    /**
     * The plan's ROW, FOR UPDATE (8.4): taken by an acceptance before its first audit row. A step's or a role's row write
     * bumps the plan's version (trigger), and so does an element deletion's cascade; holding the row first makes that
     * cascade wait here, holding no audit lock, rather than hold the plan row while it waits for ours (40P01).
     */
    async lockRow(db: PrismaTx, workspaceId: string, planId: string): Promise<void> {
        await db.$queryRaw`SELECT "id" FROM "RecombinationPlan" WHERE "workspaceId" = ${workspaceId} AND "id" = ${planId} FOR UPDATE`;
    },

    /** The book's lock for making a plan, so two creations do not both pass the per-book bound. */
    async lockBookPlans(db: PrismaTx, bookId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recombination-plans:${bookId}`}))`;
    },

    create(db: PrismaTx, workspaceId: string, data: { bookId: string; planTitle: string; planNotes: string | null; createdById: string | null }) {
        return db.recombinationPlan.create({ data: { workspaceId, ...data, editedById: data.createdById }, select: PLAN_SELECT });
    },

    /** Its title or notes, moving the version by one. */
    update(db: PrismaTx, workspaceId: string, planId: string, data: { planTitle?: string; planNotes?: string | null }) {
        return db.recombinationPlan.update({ where: { id: planId, workspaceId }, data: { ...data, version: { increment: 1 } }, select: PLAN_SELECT });
    },

    /** Who changed the plan, and when (`updatedAt`): the idle clock's save (D44). Moves no version. */
    touch(db: PrismaTx, workspaceId: string, planId: string, editedById: string | null) {
        return db.recombinationPlan.updateMany({ where: { id: planId, workspaceId }, data: { editedById } });
    },

    delete(db: PrismaTx, workspaceId: string, planId: string) {
        return db.recombinationPlan.deleteMany({ where: { id: planId, workspaceId } });
    },

    /** The plan's version as it stands now (the triggers move it). */
    async version(db: PrismaTx, workspaceId: string, planId: string): Promise<number | null> {
        const row = await db.recombinationPlan.findFirst({ where: { id: planId, workspaceId }, select: { version: true } });
        return row?.version ?? null;
    },

    patterns(db: PrismaTx, workspaceId: string, planId: string) {
        return db.recombinationPlanPattern.findMany({ where: { workspaceId, planId }, select: { id: true, position: true, patternKey: true, pin: true, operator: true }, orderBy: { position: 'asc' }, take: PLAN_PATTERNS_MAX });
    },

    roles(db: PrismaTx, workspaceId: string, planId: string) {
        return db.recombinationRole.findMany({
            where: { workspaceId, planId },
            select: { id: true, roleKey: true, kinds: true, elementId: true, elementLost: true, sources: { select: { position: true, patternRole: true }, orderBy: [{ position: 'asc' }, { patternRole: 'asc' }], take: PLAN_PATTERNS_MAX * 4 } },
            orderBy: { createdAt: 'asc' },
            take: PLAN_ROLES_MAX,
        });
    },

    steps(db: PrismaTx, workspaceId: string, planId: string) {
        return db.recombinationStep.findMany({
            where: { workspaceId, planId },
            select: { id: true, stepKey: true, position: true, move: true, slots: true, rank: true, beatId: true, beatLost: true, skipped: true },
            orderBy: { rank: 'asc' },
            take: PLAN_STEPS_MAX,
        });
    },

    /** One step of a plan of the book, by id (8.4b: a step session names it), with its plan's id; null when none. */
    findStep(db: PrismaTx, workspaceId: string, bookId: string, stepId: string) {
        return db.recombinationStep.findFirst({
            where: { workspaceId, bookId, id: stepId },
            select: { id: true, planId: true, stepKey: true, rank: true, beatId: true, beatLost: true, skipped: true },
        });
    },

    constraints(db: PrismaTx, workspaceId: string, planId: string) {
        return db.recombinationConstraint.findMany({
            where: { workspaceId, planId },
            select: { constraintKey: true, kind: true, a: true, b: true, orderScale: true, tie: true, inner: true, origin: true },
            orderBy: { constraintKey: 'asc' },
            take: PLAN_CONSTRAINTS_MAX,
        });
    },

    insertPattern(db: PrismaTx, workspaceId: string, data: { bookId: string; planId: string; position: number; patternKey: string; pin: string; operator: string | null }) {
        return db.recombinationPlanPattern.create({ data: { workspaceId, ...data }, select: { id: true } });
    },

    deletePattern(db: PrismaTx, workspaceId: string, planId: string, position: number) {
        return db.recombinationPlanPattern.deleteMany({ where: { workspaceId, planId, position } });
    },

    /** A role, then its sources as rows of their own (a nested create cannot name the composite key's columns). */
    async insertRole(db: PrismaTx, workspaceId: string, data: { bookId: string; planId: string; roleKey: string; kinds: string[]; sources: { position: number; patternRole: string }[] }) {
        const role = await db.recombinationRole.create({
            data: { workspaceId, bookId: data.bookId, planId: data.planId, roleKey: data.roleKey, kinds: data.kinds },
            select: { id: true },
        });
        if (data.sources.length > 0) await db.recombinationRoleSource.createMany({ data: data.sources.map((s) => ({ workspaceId, bookId: data.bookId, roleId: role.id, ...s })) });
        return role;
    },

    /** A role's kinds and sources, rewritten in place (its binding kept when the element is still of one of its kinds). */
    async rewriteRole(db: PrismaTx, workspaceId: string, roleId: string, data: { bookId: string; kinds: string[]; sources: { position: number; patternRole: string }[]; unbind: boolean }) {
        if (data.unbind) await db.recombinationRole.updateMany({ where: { id: roleId, workspaceId }, data: { elementId: null } });
        await db.recombinationRole.updateMany({ where: { id: roleId, workspaceId }, data: { kinds: data.kinds } });
        await db.recombinationRoleSource.deleteMany({ where: { workspaceId, roleId } });
        await db.recombinationRoleSource.createMany({ data: data.sources.map((s) => ({ workspaceId, bookId: data.bookId, roleId, ...s })) });
    },

    deleteRoles(db: PrismaTx, workspaceId: string, planId: string, roleKeys: readonly string[]) {
        return db.recombinationRole.deleteMany({ where: { workspaceId, planId, roleKey: { in: [...roleKeys] } } });
    },

    insertStep(db: PrismaTx, workspaceId: string, data: { bookId: string; planId: string; stepKey: string; position: number; move: string; slots: Record<string, string>; rank: number }) {
        return db.recombinationStep.create({ data: { workspaceId, ...data }, select: { id: true } });
    },

    rewriteStep(db: PrismaTx, workspaceId: string, stepId: string, data: { move: string; slots: Record<string, string>; rank: number }) {
        return db.recombinationStep.updateMany({ where: { id: stepId, workspaceId }, data });
    },

    deleteSteps(db: PrismaTx, workspaceId: string, planId: string, stepKeys: readonly string[]) {
        return db.recombinationStep.deleteMany({ where: { workspaceId, planId, stepKey: { in: [...stepKeys] } } });
    },

    async replaceConstraints(
        db: PrismaTx,
        workspaceId: string,
        bookId: string,
        planId: string,
        rows: readonly { constraintKey: string; kind: string; a: string | null; b: string | null; orderScale: string | null; tie: string | null; inner: Prisma.InputJsonValue | null; origin: string | null }[],
    ) {
        await db.recombinationConstraint.deleteMany({ where: { workspaceId, planId } });
        if (rows.length === 0) return;
        await db.recombinationConstraint.createMany({ data: rows.map((r) => ({ workspaceId, bookId, planId, ...r, inner: r.inner ?? undefined })) });
    },

    bindRole(db: PrismaTx, workspaceId: string, planId: string, roleKey: string, elementId: string | null) {
        return db.recombinationRole.updateMany({ where: { workspaceId, planId, roleKey }, data: { elementId } });
    },

    setStep(db: PrismaTx, workspaceId: string, planId: string, stepKey: string, data: { beatId: string | null; skipped: boolean }) {
        return db.recombinationStep.updateMany({ where: { workspaceId, planId, stepKey }, data });
    },

    /**
     * The book's elements a plan names, by id: kind, D25 rank and name. At most the plan's roles and steps (one row each).
     * Takes the rows FOR KEY SHARE when asked, so a write that binds them waits on (and never races) their deletion.
     */
    async elements(db: PrismaTx, workspaceId: string, bookId: string, ids: readonly string[], opts: { keyShare?: boolean } = {}) {
        if (ids.length === 0) return [];
        if (opts.keyShare) {
            await db.$queryRaw`SELECT "id" FROM "BibleElement" WHERE "workspaceId" = ${workspaceId} AND "bookId" = ${bookId} AND "id" = ANY(${[...ids]}::text[]) ORDER BY "id" FOR KEY SHARE`;
        }
        return db.bibleElement.findMany({ where: { workspaceId, bookId, id: { in: [...ids] } }, select: { id: true, kind: true, name: true, orderRank: true }, take: ids.length });
    },

    /** Which template fields the named elements have filled (a field is stored only when it has a value). */
    filledFields(db: PrismaTx, workspaceId: string, elementIds: readonly string[]) {
        if (elementIds.length === 0) return Promise.resolve([]);
        return db.bibleField.findMany({ where: { workspaceId, elementId: { in: [...elementIds] } }, select: { elementId: true, key: true }, take: elementIds.length * 64 });
    },

    /** The book's relations between the named elements (both ends among them), one past a bound the plan's ties fix. */
    relationsAmong(db: PrismaTx, workspaceId: string, bookId: string, elementIds: readonly string[]) {
        if (elementIds.length < 2) return Promise.resolve([]);
        const ids = [...elementIds];
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId, fromElementId: { in: ids }, toElementId: { in: ids } },
            select: { id: true, type: true, fromElementId: true, toElementId: true },
            orderBy: { id: 'asc' },
            take: PLAN_RELATIONS_MAX + 1,
        });
    },

    /** The live scenes the named beats link, with their places (part, chapter, scene ranks), one past the bound. */
    beatScenes(db: PrismaTx, workspaceId: string, bookId: string, beatIds: readonly string[]) {
        if (beatIds.length === 0) return Promise.resolve([]);
        return db.sceneBeatLink.findMany({
            where: { workspaceId, bookId, beatElementId: { in: [...beatIds] }, scene: { deletedAt: null } },
            select: { beatElementId: true, sceneId: true, scene: { select: { rank: true, chapter: { select: { rank: true, part: { select: { rank: true } } } } } } },
            orderBy: [{ beatElementId: 'asc' }, { sceneId: 'asc' }],
            take: PLAN_BEAT_SCENES_MAX + 1,
        });
    },
};
