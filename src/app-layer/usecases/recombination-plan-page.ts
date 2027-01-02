/**
 * THE PATTERNS TAB (Phase 8.3c; D55, D58, D63): what a book's plan pages read, built on the plan usecase
 * (`recombination-plans.ts`), which decides every rule. This module only reads: it names each code the check and the
 * composition give (a role, a step, a kind, a tie, a field, a relation type) by its label, so the page words it from
 * the catalogue, and it works out what the viewer may change exactly as the server would take it: `patterns.plan`, the
 * book writable on the plan (and not the sample), and the `PATTERN_PLANS` feature. Nothing here writes or calls a model.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BookRepository } from '@/app-layer/repositories/book.repository';
import { featureAllowed } from './entitlements';
import { bookIsWritable, readOnlyBookIds } from './book-writability';
import { deploymentPackRecordMode } from './interview-packs';
import { listBooks } from './books';
import { getPlan, listPlans, type PinState, type PlanDeps, type PlanSummaryView } from './recombination-plans';
import { patternsPageOffered } from './patterns-offered';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { NotFoundError } from '@/lib/errors/types';
import { BOOK_KINDS, STORED_KINDS, type BibleKind } from '@/lib/bible/kinds';
import { getFieldDef, getRelationType, templateOrNull } from '@/lib/bible/templates';
import { catalogueMount, type CatalogueMount } from '@/lib/patterns/catalogue/mount';
import { isMoveCode, isTieCode, moveByCode, tieByCode } from '@/lib/patterns/vocabulary';
import type { Conflict, ConstraintState, Gap, PlanVerdict, StoredConstraint } from '@/lib/patterns/plans/check';
import type { PlanOperator } from '@/lib/patterns/plans/compose';

const isBibleKind = (k: string): k is BibleKind => (STORED_KINDS as readonly string[]).includes(k);

/** What the viewer may do to a book's plans, as the server would take it. */
export interface PlanAccess {
    /** `patterns.plan`, the book writable on the plan (not the sample), and the plan feature. */
    readonly canChange: boolean;
    /** `patterns.plan` and the book not the sample: a plan may always be deleted (no feature is asked). */
    readonly canDelete: boolean;
    /** The viewer may plan and the book is writable, but the workspace's plan lacks the feature. */
    readonly featureMissing: boolean;
}

async function planAccess(ctx: WorkspaceRequestContext, bookId: string): Promise<PlanAccess> {
    if (!ctx.permissions.patterns.plan) return { canChange: false, canDelete: false, featureMissing: false };
    return runInWorkspaceContext(ctx, async (db) => {
        const sample = await BookRepository.isSample(db, ctx.workspaceId, bookId);
        const writable = !sample && (await bookIsWritable(db, ctx.workspaceId, bookId));
        const feature = writable ? await featureAllowed(db, ctx.workspaceId, 'PATTERN_PLANS') : false;
        return { canChange: writable && feature, canDelete: !sample, featureMissing: writable && !feature };
    });
}

// ─── The plan list ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface BookPatternsView {
    readonly plans: readonly PlanSummaryView[];
    readonly truncated: boolean;
    readonly access: PlanAccess;
    /** Room for another plan (the book's bound): the create control is offered only then. */
    readonly room: boolean;
}

export async function getBookPatternsPage(ctx: WorkspaceRequestContext, bookId: string): Promise<BookPatternsView> {
    const listed = await listPlans(ctx, bookId);
    const access = await planAccess(ctx, bookId);
    return { plans: listed.plans, truncated: listed.truncated, access, room: listed.canCreate };
}

// ─── One plan ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface PlanRoleRow {
    readonly key: string;
    readonly anchor: string;
    readonly label: string;
    readonly kinds: readonly BibleKind[];
    readonly kindLabels: readonly string[];
    readonly element: { readonly id: string; readonly name: string } | null;
    readonly elementLost: boolean;
}

export interface PlanStepRow {
    readonly key: string;
    readonly anchor: string;
    readonly position: number;
    readonly label: string;
    readonly move: string;
    readonly beat: { readonly id: string; readonly name: string } | null;
    readonly beatLost: boolean;
    readonly skipped: boolean;
}

export interface PlanPatternRow {
    readonly position: number;
    readonly key: string;
    readonly label: string | null;
    readonly operator: PlanOperator | null;
    readonly pin: PinState;
}

/** A row the page links to: a role or step on the page, or an element's own page. */
export type PlanLink = { readonly to: 'ROLE' | 'STEP'; readonly anchor: string; readonly label: string } | { readonly to: 'ELEMENT'; readonly id: string; readonly label: string };

export interface PlanFinding {
    readonly code: Gap['code'] | Conflict['code'];
    /** Values the catalogue's sentence for `code` names. */
    readonly words: Readonly<Record<string, string>>;
    /** Whether the row the finding names was deleted (a role's element, a step's beat). */
    readonly lost: boolean;
    readonly links: readonly PlanLink[];
}

export interface PlanConstraintRow {
    readonly key: string;
    readonly kind: StoredConstraint['kind'];
    readonly words: Readonly<Record<string, string>>;
    readonly order: 'STORY' | 'TELLING' | null;
    readonly result: ConstraintState | null;
}

export interface PlanCataloguePattern {
    readonly name: string;
    readonly label: string;
    readonly roles: readonly { readonly key: string; readonly label: string }[];
}

export interface PlanPageView {
    readonly id: string;
    readonly bookId: string;
    readonly title: string;
    readonly notes: string | null;
    readonly version: number;
    readonly verdict: PlanVerdict;
    readonly truncated: boolean;
    readonly unreviewed: readonly string[];
    readonly patterns: readonly PlanPatternRow[];
    readonly roles: readonly PlanRoleRow[];
    readonly steps: readonly PlanStepRow[];
    readonly gaps: readonly PlanFinding[];
    readonly conflicts: readonly PlanFinding[];
    readonly constraints: readonly PlanConstraintRow[];
    readonly access: PlanAccess;
    /** The patterns the catalogue offers to add (MOUNTED only); null when it does not mount here. */
    readonly catalogue: readonly PlanCataloguePattern[] | null;
}

/** An element, a role or a step's key as an HTML id (`p1:hero` → `plan-role-p1-hero`). */
export const anchorOf = (what: 'role' | 'step', key: string): string => `plan-${what}-${key.replace(/[^a-z0-9_]/gi, '-')}`;

function kindLabel(kind: string): string {
    return isBibleKind(kind) ? (templateOrNull(kind)?.label ?? kind) : kind;
}

function relationTypeLabel(type: string): string {
    for (const k of BOOK_KINDS) {
        const r = getRelationType(k, type);
        if (r) return r.label;
    }
    return type;
}

function mountOf(deps: PlanDeps): CatalogueMount {
    return deps.mount?.() ?? catalogueMount({ mode: deploymentPackRecordMode() });
}

export async function getPlanPage(ctx: WorkspaceRequestContext, bookId: string, planId: string, deps: PlanDeps = {}): Promise<PlanPageView> {
    const plan = await getPlan(ctx, bookId, planId, deps);
    const access = await planAccess(ctx, bookId);
    const mount = mountOf(deps);

    const roleByKey = new Map(plan.roles.map((r) => [r.key, r] as const));
    const stepByKey = new Map(plan.steps.map((s) => [s.key, s] as const));
    const names = new Map<string, { name: string; kind: string }>();
    for (const r of plan.roles) if (r.element) names.set(r.element.id, { name: r.element.name, kind: r.element.kind });
    for (const s of plan.steps) if (s.beat) names.set(s.beat.id, { name: s.beat.name, kind: 'PLOT_BEAT' });
    const roleLabel = (key: string): string => {
        const r = roleByKey.get(key);
        return r?.sources.find((s) => s.label !== null)?.label ?? key;
    };
    const stepLabel = (key: string): string => {
        const s = stepByKey.get(key);
        if (!s) return key;
        return s.label ?? (isMoveCode(s.move) ? moveByCode(s.move).label : s.move);
    };
    const elementName = (id: string): string => names.get(id)?.name ?? '';
    const roleLink = (key: string): PlanLink => ({ to: 'ROLE', anchor: anchorOf('role', key), label: roleLabel(key) });
    const stepLink = (key: string): PlanLink => ({ to: 'STEP', anchor: anchorOf('step', key), label: stepLabel(key) });
    const elementLink = (id: string): PlanLink => ({ to: 'ELEMENT', id, label: elementName(id) });
    const tieLabel = (code: string): string => (isTieCode(code) ? tieByCode(code).label : code);

    const gaps: PlanFinding[] = plan.check.gaps.map((g): PlanFinding => {
        switch (g.code) {
            case 'ROLE_UNBOUND':
                return { code: g.code, words: { role: roleLabel(g.role) }, lost: g.elementLost, links: [roleLink(g.role)] };
            case 'STEP_UNREALIZED':
                return { code: g.code, words: { step: stepLabel(g.step) }, lost: g.beatLost, links: [stepLink(g.step)] };
            case 'TIE_MISSING':
                return {
                    code: g.code,
                    words: { tie: tieLabel(g.tie), a: roleLabel(g.roles[0]), b: roleLabel(g.roles[1]), relation: relationTypeLabel(g.relationType) },
                    lost: false,
                    links: [elementLink(g.elements[0]), elementLink(g.elements[1])],
                };
            case 'ROLE_FIELDS_EMPTY': {
                const kind = names.get(g.element)?.kind ?? '';
                const fields = g.fields.map((f) => (isBibleKind(kind) ? (getFieldDef(kind, f)?.label ?? f) : f));
                return { code: g.code, words: { role: roleLabel(g.role), fields: fields.join(', ') }, lost: false, links: [roleLink(g.role), elementLink(g.element)] };
            }
        }
    });
    const conflicts: PlanFinding[] = plan.check.conflicts.map((c): PlanFinding => {
        switch (c.code) {
            case 'OUT_OF_ORDER':
                return { code: c.code, words: { a: stepLabel(c.steps[0]), b: stepLabel(c.steps[1]), order: c.order }, lost: false, links: [stepLink(c.steps[0]), stepLink(c.steps[1]), elementLink(c.beats[0]), elementLink(c.beats[1])] };
            case 'DISTINCT_ON_ONE_ELEMENT':
                return { code: c.code, words: { a: roleLabel(c.roles[0]), b: roleLabel(c.roles[1]) }, lost: false, links: [roleLink(c.roles[0]), roleLink(c.roles[1]), elementLink(c.element)] };
            case 'SAME_ON_TWO_ELEMENTS':
                return { code: c.code, words: { a: roleLabel(c.roles[0]), b: roleLabel(c.roles[1]) }, lost: false, links: [roleLink(c.roles[0]), roleLink(c.roles[1]), elementLink(c.elements[0]), elementLink(c.elements[1])] };
            case 'NOT_BROKEN':
                return { code: c.code, words: {}, lost: false, links: [] };
        }
    });
    const resultOf = new Map(plan.check.constraints.map((k) => [k.key, k.result] as const));
    const partLabel = (key: string): string => (roleByKey.has(key) ? roleLabel(key) : stepByKey.has(key) ? stepLabel(key) : key);
    const constraints: PlanConstraintRow[] = plan.constraints.map((k): PlanConstraintRow => {
        const result = resultOf.get(k.key) ?? null;
        switch (k.kind) {
            case 'BEFORE':
                return { key: k.key, kind: k.kind, words: { a: partLabel(k.a), b: partLabel(k.b) }, order: k.order, result };
            case 'DISTINCT':
            case 'SAME':
            case 'INSIDE':
                return { key: k.key, kind: k.kind, words: { a: partLabel(k.a), b: partLabel(k.b) }, order: null, result };
            case 'TIE':
                return { key: k.key, kind: k.kind, words: { tie: tieLabel(k.tie), a: partLabel(k.a), b: partLabel(k.b) }, order: null, result };
            default:
                return { key: k.key, kind: k.kind, words: {}, order: null, result };
        }
    });

    return {
        id: plan.id,
        bookId,
        title: plan.title,
        notes: plan.notes,
        version: plan.version,
        verdict: plan.check.verdict,
        truncated: plan.check.truncated,
        unreviewed: plan.check.unreviewed,
        patterns: plan.patterns.map((p) => ({ position: p.position, key: p.patternKey, label: p.label, operator: p.operator, pin: p.pin })),
        roles: plan.roles.map((r) => {
            const kinds = r.kinds.filter(isBibleKind);
            return { key: r.key, anchor: anchorOf('role', r.key), label: roleLabel(r.key), kinds, kindLabels: kinds.map(kindLabel), element: r.element ? { id: r.element.id, name: r.element.name } : null, elementLost: r.elementLost };
        }),
        steps: [...plan.steps]
            .sort((a, b) => a.rank - b.rank)
            .map((s) => ({ key: s.key, anchor: anchorOf('step', s.key), position: s.position, label: stepLabel(s.key), move: s.move, beat: s.beat, beatLost: s.beatLost, skipped: s.skipped })),
        gaps,
        conflicts,
        constraints,
        access,
        catalogue: mount.state === 'MOUNTED' ? mount.catalogue.patterns.map((p) => ({ name: p.name, label: p.label, roles: p.roles.map((r) => ({ key: r.key, label: r.label })) })) : null,
    };
}

// ─── "Use in a book", from the catalogue page ─────────────────────────────────────────────────────────────────────────

export interface PlannableBooksView {
    /** The books the viewer may make a plan in now: novels, not the sample, writable on the plan. */
    readonly books: readonly { readonly id: string; readonly title: string }[];
    /** The viewer may plan at all (`patterns.plan`) and the plan feature is held. */
    readonly canPlan: boolean;
    /** `books.create`: "Use in a new book" is offered. */
    readonly canCreateBook: boolean;
}

export async function getPlannableBooks(ctx: WorkspaceRequestContext): Promise<PlannableBooksView> {
    if (!patternsPageOffered()) throw new NotFoundError('Not found.');
    await assertPermission(ctx, 'patterns.view');
    if (!ctx.permissions.patterns.plan) return { books: [], canPlan: false, canCreateBook: false };
    const feature = await runInWorkspaceContext(ctx, (db) => featureAllowed(db, ctx.workspaceId, 'PATTERN_PLANS'));
    if (!feature) return { books: [], canPlan: false, canCreateBook: false };
    const { books } = await listBooks(ctx);
    const candidates = books.filter((b) => b.medium === 'BOOK' && !b.sample);
    const readOnly = await readOnlyBookIds(ctx);
    return { books: candidates.filter((b) => !readOnly.has(b.id)).map((b) => ({ id: b.id, title: b.title })), canPlan: true, canCreateBook: ctx.permissions.books.create };
}
