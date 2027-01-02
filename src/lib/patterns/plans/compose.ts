/**
 * COMPOSING A RECOMBINATION PLAN (Phase 8.3; D55, D63, D64). A plan lays patterns over a book, in order, each joined to
 * the one before by CHAIN or OVERLAY (D63, decided 2027-01-02). Composition is a CONJUNCTION with unified role
 * variables, never an unfolding: the plan's roles, steps, ties and constraints are the patterns' own, renamed to plan
 * keys, plus the order CHAIN adds. What comes out is held as codes in the plan's own rows (8.3's schema), so the plan's
 * check reads no pattern and no catalogue text, and a plan still checks when its pattern stops mounting.
 *
 *   KEYS        a plan role is `p<n>:<role>`, a plan step `p<n>:<step>`, a frame `p<n>:<frame>` (n from 1, the pattern's
 *               place in the plan). An OVERLAY share gives a later pattern's role the earlier plan role's key.
 *   CHAIN       every MAXIMAL step of the earlier pattern comes before every MINIMAL step of the later one, in STORY
 *               order. Maximal and minimal are read from each pattern's own STORY order; a pattern ordered only by
 *               TELLING (an order constraint, none of them STORY) adds no CHAIN order, on either side (D64).
 *   OVERLAY     shares roles, as the author says (`shares`): one element plays roles in two patterns. Steps are never
 *               merged by composition; two steps are one event only when the author gives both the same beat.
 *   SATISFIABLE the canonical-instance test: each unified role class (SAME merges classes) is frozen to its own
 *               constant, the steps are ordered by a linear extension of each order's BEFORE graph, and every
 *               constraint is checked against that instance, negated ones included.
 *
 * Refusals come back every one at once, each with its witness, named by plan keys and pattern places only:
 *   PRECEDENCE_CYCLE         an order's BEFORE graph has a cycle (the cycle's steps, in order);
 *   ROLE_KIND_CONFLICT       a unified role is asked to be kinds that share none (its sources);
 *   DISTINCT_ROLES_UNIFIED   a DISTINCT names two roles a share made one;
 *   SAME_DISTINCT_CONFLICT   SAME joins two roles a DISTINCT keeps apart;
 *   NEGATION_CONTRADICTED    the canonical instance holds what a NOT forbids (8.5b's library patterns only: the
 *                            catalogue's are positive, 8.2).
 * And input problems (a 400 to the author): a plan too large, an operator missing or given to the first pattern, a
 * share that is not OVERLAY's or names what the plan does not hold.
 *
 * Client-safe: pure, the pattern vocabulary only. No clock, no random source, no engine call (the check runs the
 * engine over a book, `check.ts`; composition needs no book).
 */
import type { PatternConstraint, PatternDef, PatternInnerStep } from '../input-shape';
import type { StoredConstraint } from './check';
import { kindsSlotTakes } from '../slot-kinds';
import { ROLE_KINDS, isMoveCode, isTieCode, moveByCode, tieByCode, type OrderScale, type RoleKind } from '../vocabulary';

import { PLAN_PATTERNS_MAX, PLAN_ROLES_MAX, PLAN_STEPS_MAX } from './bounds';

/** Bounds of one plan (8.3): patterns, roles and steps (`./bounds.ts`). */
export { PLAN_PATTERNS_MAX, PLAN_ROLES_MAX, PLAN_STEPS_MAX };

export const PLAN_OPERATORS = ['CHAIN', 'OVERLAY'] as const;
export type PlanOperator = (typeof PLAN_OPERATORS)[number];

export interface PlanPatternInput {
    /** The pin (`key@contentHash`), carried through to every part for provenance. */
    readonly pin: string;
    /** How it joins the pattern before it; null for the first. */
    readonly operator: PlanOperator | null;
    readonly def: PatternDef;
}

/** An OVERLAY share: pattern `pattern`'s role `role` is played by plan role `planRole` (an earlier pattern's). */
export interface RoleShare {
    readonly pattern: number;
    readonly role: string;
    readonly planRole: string;
}

export interface RoleSource {
    readonly pattern: number;
    readonly role: string;
}

export interface PlanRole {
    readonly key: string;
    /** The kinds an element bound to it may be: every use's kinds, intersected (never empty in a composed plan). */
    readonly kinds: readonly RoleKind[];
    readonly sources: readonly RoleSource[];
}

export interface PlanStep {
    readonly key: string;
    readonly pattern: number;
    readonly step: string;
    readonly move: string;
    /** Slot → plan role key. */
    readonly slots: Readonly<Record<string, string>>;
    /** Its place in the plan: patterns in order, each pattern's steps in its own order. */
    readonly rank: number;
}

export interface PlanTie {
    readonly pattern: number;
    readonly tie: string;
    readonly a: string;
    readonly b: string;
    readonly at?: string;
}

/** A composed constraint, as codes over plan keys. BEFORE is kept as written and AFTER turned round into BEFORE. */
export type PlanConstraint =
    | { readonly kind: 'BEFORE'; readonly a: string; readonly b: string; readonly order: OrderScale; readonly origin: 'OWN' | 'CHAIN'; readonly pattern: number }
    | { readonly kind: 'DISTINCT' | 'SAME'; readonly a: string; readonly b: string; readonly origin: 'OWN'; readonly pattern: number }
    | { readonly kind: 'INSIDE'; readonly a: string; readonly b: string; readonly order: 'TELLING'; readonly origin: 'OWN'; readonly pattern: number }
    | { readonly kind: 'NOT'; readonly origin: 'OWN'; readonly pattern: number; readonly steps: readonly PlanInnerStep[]; readonly ties: readonly PlanInnerTie[] }
    | { readonly kind: 'NOT_BETWEEN'; readonly a: string; readonly b: string; readonly order: OrderScale; readonly origin: 'OWN'; readonly pattern: number; readonly step: PlanInnerStep };

export interface PlanInnerStep {
    readonly move: string;
    readonly slots: Readonly<Record<string, string>>;
}

export interface PlanInnerTie {
    readonly tie: string;
    readonly a: string;
    readonly b: string;
}

export interface ComposedPlan {
    readonly roles: readonly PlanRole[];
    readonly steps: readonly PlanStep[];
    readonly ties: readonly PlanTie[];
    readonly constraints: readonly PlanConstraint[];
    /** The joins that added no order because a side is ordered only by TELLING (D64): the later pattern's place. */
    readonly chainsWithoutStoryOrder: readonly number[];
}

export type CompositionRefusalCode = 'PRECEDENCE_CYCLE' | 'ROLE_KIND_CONFLICT' | 'DISTINCT_ROLES_UNIFIED' | 'SAME_DISTINCT_CONFLICT' | 'NEGATION_CONTRADICTED';

export interface CompositionRefusal {
    readonly code: CompositionRefusalCode;
    /** The steps it names, in order (a cycle's, a NOT's contradicting step). */
    readonly steps?: readonly string[];
    /** The plan roles it names. */
    readonly roles?: readonly string[];
    /** The pattern roles behind them. */
    readonly sources?: readonly RoleSource[];
    /** Which order, for a cycle. */
    readonly order?: OrderScale;
    /** The constraint's pattern, for a DISTINCT, SAME or NOT. */
    readonly pattern?: number;
}

export type CompositionProblemCode =
    | 'NO_PATTERNS'
    | 'TOO_MANY_PATTERNS'
    | 'TOO_MANY_ROLES'
    | 'TOO_MANY_STEPS'
    | 'OPERATOR_ON_FIRST'
    | 'OPERATOR_MISSING'
    | 'SHARE_NOT_OVERLAY'
    | 'SHARE_UNKNOWN_ROLE'
    | 'SHARE_UNKNOWN_PLAN_ROLE'
    | 'SHARE_REPEATED'
    | 'PATTERN_INVALID';

export interface CompositionProblem {
    readonly code: CompositionProblemCode;
    readonly pattern?: number;
    readonly role?: string;
    /** Counts, for a bound passed. */
    readonly count?: number;
    readonly max?: number;
}

export type CompositionResult =
    | { readonly ok: true; readonly plan: ComposedPlan }
    | { readonly ok: false; readonly problems: readonly CompositionProblem[]; readonly refusals: readonly CompositionRefusal[] };

/** The plan key of a pattern's part (role, step or frame), `n` from 1. */
export function planKey(pattern: number, part: string): string {
    return `p${pattern}:${part}`;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The kinds a role of `def` may be, from every slot it fills and every tie end it is. */
function roleKindsOf(def: PatternDef): Map<string, Set<RoleKind>> {
    const out = new Map<string, Set<RoleKind>>();
    const narrow = (role: string, admitted: readonly RoleKind[]) => {
        const prior = out.get(role);
        out.set(role, new Set(prior === undefined ? admitted : admitted.filter((k) => prior.has(k))));
    };
    for (const s of def.steps) {
        if (!isMoveCode(s.move)) continue;
        for (const slot of moveByCode(s.move).slots) {
            const role = s.slots[slot.key];
            if (role !== undefined) narrow(role, kindsSlotTakes(slot));
        }
    }
    for (const t of def.ties ?? []) {
        if (!isTieCode(t.tie)) continue;
        const d = tieByCode(t.tie);
        narrow(t.a, d.endA);
        narrow(t.b, d.endB);
    }
    for (const r of def.roles) if (!out.has(r)) out.set(r, new Set(ROLE_KINDS));
    return out;
}

/** Which order a pattern's steps are ordered in: STORY when any of its order constraints is STORY, TELLING when all are. */
function patternOrdering(def: PatternDef): 'STORY' | 'TELLING_ONLY' | 'NONE' {
    const orders = (def.constraints ?? []).filter((c): c is Extract<PatternConstraint, { kind: 'BEFORE' | 'AFTER' }> => c.kind === 'BEFORE' || c.kind === 'AFTER').map((c) => c.order);
    if (orders.length === 0) return 'NONE';
    return orders.includes('STORY') ? 'STORY' : 'TELLING_ONLY';
}

/** A step of `def` is maximal (minimal) in its pattern's STORY order when no STORY constraint puts a step after (before) it. */
function extremes(def: PatternDef): { maximal: string[]; minimal: string[] } {
    const stepKeys = def.steps.map((s) => s.key);
    const later = new Set<string>();
    const earlier = new Set<string>();
    for (const c of def.constraints ?? []) {
        if ((c.kind !== 'BEFORE' && c.kind !== 'AFTER') || c.order !== 'STORY') continue;
        const [first, second] = c.kind === 'BEFORE' ? [c.a, c.b] : [c.b, c.a];
        if (!stepKeys.includes(first) || !stepKeys.includes(second)) continue;
        later.add(first); // `first` has a step after it: not maximal
        earlier.add(second); // `second` has a step before it: not minimal
    }
    return { maximal: stepKeys.filter((k) => !later.has(k)), minimal: stepKeys.filter((k) => !earlier.has(k)) };
}

/** A union-find over plan role keys. */
class Classes {
    private readonly parent = new Map<string, string>();
    find(x: string): string {
        let p = this.parent.get(x) ?? x;
        while (p !== (this.parent.get(p) ?? p)) p = this.parent.get(p) ?? p;
        return p;
    }
    join(a: string, b: string): void {
        const ra = this.find(a);
        const rb = this.find(b);
        if (ra === rb) return;
        // The smaller key leads, so the class's constant is the same whatever order the joins came in.
        if (cmp(ra, rb) <= 0) this.parent.set(rb, ra);
        else this.parent.set(ra, rb);
    }
}

/** A cycle in `edges` over `nodes` (the first found, in node order), or null. */
function findCycle(nodes: readonly string[], edges: ReadonlyMap<string, readonly string[]>): string[] | null {
    const state = new Map<string, 1 | 2>();
    const stack: string[] = [];
    const visit = (n: string): string[] | null => {
        state.set(n, 1);
        stack.push(n);
        for (const m of edges.get(n) ?? []) {
            const s = state.get(m);
            if (s === 1) return stack.slice(stack.indexOf(m));
            if (s === undefined) {
                const found = visit(m);
                if (found) return found;
            }
        }
        stack.pop();
        state.set(n, 2);
        return null;
    };
    for (const n of nodes) {
        if (state.has(n)) continue;
        const found = visit(n);
        if (found) return found;
    }
    return null;
}

/** A linear extension of an acyclic BEFORE graph: Kahn's order, ties broken by the steps' own ranks. */
export function linearExtension(steps: readonly PlanStep[], edges: ReadonlyMap<string, readonly string[]>): Map<string, number> {
    const indeg = new Map(steps.map((s) => [s.key, 0]));
    for (const targets of edges.values()) for (const t of targets) indeg.set(t, (indeg.get(t) ?? 0) + 1);
    const rankOf = new Map(steps.map((s) => [s.key, s.rank]));
    const ready = steps.filter((s) => indeg.get(s.key) === 0).map((s) => s.key);
    const out = new Map<string, number>();
    while (ready.length > 0) {
        ready.sort((a, b) => (rankOf.get(a) ?? 0) - (rankOf.get(b) ?? 0));
        const n = ready.shift()!;
        out.set(n, out.size);
        for (const m of edges.get(n) ?? []) {
            const d = (indeg.get(m) ?? 0) - 1;
            indeg.set(m, d);
            if (d === 0) ready.push(m);
        }
    }
    return out;
}

/** The BEFORE graph of one order over plan steps. */
export function orderEdges(constraints: readonly PlanConstraint[], order: OrderScale, stepKeys: ReadonlySet<string>): Map<string, string[]> {
    const edges = new Map<string, string[]>();
    for (const c of constraints) {
        if (c.kind !== 'BEFORE' || c.order !== order || !stepKeys.has(c.a) || !stepKeys.has(c.b)) continue;
        const list = edges.get(c.a) ?? [];
        if (!list.includes(c.b)) list.push(c.b);
        edges.set(c.a, list);
    }
    return edges;
}

/**
 * Compose a plan from its pinned patterns, in order, with the author's OVERLAY shares. Every problem and every refusal
 * is reported at once; nothing is composed from a plan that has either.
 */
export function composePlan(patterns: readonly PlanPatternInput[], shares: readonly RoleShare[] = []): CompositionResult {
    const problems: CompositionProblem[] = [];
    if (patterns.length === 0) problems.push({ code: 'NO_PATTERNS' });
    if (patterns.length > PLAN_PATTERNS_MAX) problems.push({ code: 'TOO_MANY_PATTERNS', count: patterns.length, max: PLAN_PATTERNS_MAX });
    patterns.forEach((p, i) => {
        const n = i + 1;
        if (i === 0 && p.operator !== null) problems.push({ code: 'OPERATOR_ON_FIRST', pattern: n });
        if (i > 0 && p.operator === null) problems.push({ code: 'OPERATOR_MISSING', pattern: n });
        if (p.def.roles.length === 0 || p.def.steps.length === 0 || p.def.steps.some((s) => !isMoveCode(s.move))) problems.push({ code: 'PATTERN_INVALID', pattern: n });
    });

    // ── Roles: a key per pattern role, unless an OVERLAY share names an earlier plan role. ──
    const roleKeyOf = new Map<string, string>(); // `${n}\u0000${role}` → plan key
    const planRoleKeys = new Set<string>();
    const sharesOf = new Map<string, RoleShare>();
    for (const s of shares) {
        const at = `${s.pattern}\u0000${s.role}`;
        if (sharesOf.has(at)) problems.push({ code: 'SHARE_REPEATED', pattern: s.pattern, role: s.role });
        sharesOf.set(at, s);
    }
    patterns.forEach((p, i) => {
        const n = i + 1;
        for (const role of p.def.roles) {
            const share = sharesOf.get(`${n}\u0000${role}`);
            if (share === undefined) {
                const key = planKey(n, role);
                roleKeyOf.set(`${n}\u0000${role}`, key);
                planRoleKeys.add(key);
                continue;
            }
            if (p.operator !== 'OVERLAY') problems.push({ code: 'SHARE_NOT_OVERLAY', pattern: n, role });
            else if (!planRoleKeys.has(share.planRole)) problems.push({ code: 'SHARE_UNKNOWN_PLAN_ROLE', pattern: n, role });
            roleKeyOf.set(`${n}\u0000${role}`, share.planRole);
        }
    });
    for (const s of shares) {
        const p = patterns[s.pattern - 1];
        if (p === undefined || !p.def.roles.includes(s.role)) problems.push({ code: 'SHARE_UNKNOWN_ROLE', pattern: s.pattern, role: s.role });
    }
    if (planRoleKeys.size > PLAN_ROLES_MAX) problems.push({ code: 'TOO_MANY_ROLES', count: planRoleKeys.size, max: PLAN_ROLES_MAX });
    const stepCount = patterns.reduce((sum, p) => sum + p.def.steps.length, 0);
    if (stepCount > PLAN_STEPS_MAX) problems.push({ code: 'TOO_MANY_STEPS', count: stepCount, max: PLAN_STEPS_MAX });
    if (problems.length > 0) return { ok: false, problems, refusals: [] };

    const roleOf = (n: number, role: string) => roleKeyOf.get(`${n}\u0000${role}`) ?? planKey(n, role);

    // ── Kinds and sources of each plan role ──
    const kinds = new Map<string, Set<RoleKind>>();
    const sources = new Map<string, RoleSource[]>();
    patterns.forEach((p, i) => {
        const n = i + 1;
        const own = roleKindsOf(p.def);
        for (const role of p.def.roles) {
            const key = roleOf(n, role);
            const admitted = own.get(role) ?? new Set(ROLE_KINDS);
            const prior = kinds.get(key);
            kinds.set(key, prior === undefined ? new Set(admitted) : new Set([...prior].filter((k) => admitted.has(k))));
            sources.set(key, [...(sources.get(key) ?? []), { pattern: n, role }]);
        }
    });
    const roles: PlanRole[] = [...planRoleKeys].map((key) => ({ key, kinds: ROLE_KINDS.filter((k) => kinds.get(key)!.has(k)), sources: sources.get(key)! }));

    // ── Steps, ties, constraints ──
    const steps: PlanStep[] = [];
    const ties: PlanTie[] = [];
    const constraints: PlanConstraint[] = [];
    const chainsWithoutStoryOrder: number[] = [];
    const partOf = (n: number, key: string, def: PatternDef): string => (def.roles.includes(key) ? roleOf(n, key) : planKey(n, key));
    const inner = (n: number, s: PatternInnerStep): PlanInnerStep => ({ move: s.move, slots: Object.fromEntries(Object.entries(s.slots).map(([slot, role]) => [slot, roleOf(n, role)])) });
    patterns.forEach((p, i) => {
        const n = i + 1;
        for (const s of p.def.steps) {
            steps.push({ key: planKey(n, s.key), pattern: n, step: s.key, move: s.move, slots: Object.fromEntries(Object.entries(s.slots).map(([slot, role]) => [slot, roleOf(n, role)])), rank: steps.length });
        }
        for (const t of p.def.ties ?? []) ties.push({ pattern: n, tie: t.tie, a: roleOf(n, t.a), b: roleOf(n, t.b), ...(t.at === undefined ? {} : { at: planKey(n, t.at) }) });
        for (const c of p.def.constraints ?? []) {
            switch (c.kind) {
                case 'BEFORE':
                    constraints.push({ kind: 'BEFORE', a: planKey(n, c.a), b: planKey(n, c.b), order: c.order, origin: 'OWN', pattern: n });
                    break;
                case 'AFTER':
                    constraints.push({ kind: 'BEFORE', a: planKey(n, c.b), b: planKey(n, c.a), order: c.order, origin: 'OWN', pattern: n });
                    break;
                case 'DISTINCT':
                case 'SAME':
                    constraints.push({ kind: c.kind, a: roleOf(n, c.a), b: roleOf(n, c.b), origin: 'OWN', pattern: n });
                    break;
                case 'INSIDE':
                    constraints.push({ kind: 'INSIDE', a: partOf(n, c.item, p.def), b: planKey(n, c.frame), order: 'TELLING', origin: 'OWN', pattern: n });
                    break;
                case 'NOT':
                    constraints.push({
                        kind: 'NOT',
                        origin: 'OWN',
                        pattern: n,
                        steps: (c.steps ?? []).map((s) => inner(n, s)),
                        ties: (c.ties ?? []).map((t) => ({ tie: t.tie, a: roleOf(n, t.a), b: roleOf(n, t.b) })),
                    });
                    break;
                case 'NOT_BETWEEN':
                    constraints.push({ kind: 'NOT_BETWEEN', a: planKey(n, c.start), b: planKey(n, c.end), order: c.order, origin: 'OWN', pattern: n, step: inner(n, c.step) });
                    break;
            }
        }
        if (i > 0 && p.operator === 'CHAIN') {
            const before = patterns[i - 1].def;
            if (patternOrdering(before) === 'TELLING_ONLY' || patternOrdering(p.def) === 'TELLING_ONLY') chainsWithoutStoryOrder.push(n);
            else for (const a of extremes(before).maximal) for (const b of extremes(p.def).minimal) constraints.push({ kind: 'BEFORE', a: planKey(n - 1, a), b: planKey(n, b), order: 'STORY', origin: 'CHAIN', pattern: n });
        }
    });

    // ── Refusals ──
    const refusals: CompositionRefusal[] = [];
    for (const r of roles) if (r.kinds.length === 0) refusals.push({ code: 'ROLE_KIND_CONFLICT', roles: [r.key], sources: r.sources });

    const stepKeys = new Set(steps.map((s) => s.key));
    const graphs = new Map<OrderScale, Map<string, string[]>>();
    for (const order of ['STORY', 'TELLING'] as const) {
        const edges = orderEdges(constraints, order, stepKeys);
        graphs.set(order, edges);
        const cycle = findCycle(
            steps.map((s) => s.key),
            edges,
        );
        if (cycle) refusals.push({ code: 'PRECEDENCE_CYCLE', order, steps: cycle });
    }

    const classes = new Classes();
    for (const c of constraints) if (c.kind === 'SAME') classes.join(c.a, c.b);
    for (const c of constraints) {
        if (c.kind !== 'DISTINCT') continue;
        if (c.a === c.b) refusals.push({ code: 'DISTINCT_ROLES_UNIFIED', roles: [c.a], sources: sources.get(c.a), pattern: c.pattern });
        else if (classes.find(c.a) === classes.find(c.b)) refusals.push({ code: 'SAME_DISTINCT_CONFLICT', roles: [c.a, c.b].sort(cmp), pattern: c.pattern });
    }

    // The canonical instance, once nothing above refuses: classes as constants, steps by a linear extension.
    if (refusals.length === 0) {
        const cls = (role: string) => classes.find(role);
        const sameStep = (inner: PlanInnerStep, s: PlanStep) =>
            s.move === inner.move && Object.entries(inner.slots).every(([slot, role]) => s.slots[slot] !== undefined && cls(s.slots[slot]) === cls(role));
        const sameTie = (inner: PlanInnerTie, t: PlanTie) => t.tie === inner.tie && cls(t.a) === cls(inner.a) && cls(t.b) === cls(inner.b);
        for (const c of constraints) {
            if (c.kind === 'NOT') {
                const stepHit = c.steps.length > 0 && c.steps.every((x) => steps.some((s) => sameStep(x, s)));
                const tieHit = c.ties.length > 0 && c.ties.every((x) => ties.some((t) => sameTie(x, t)));
                const hit = (c.steps.length === 0 || stepHit) && (c.ties.length === 0 || tieHit) && (c.steps.length > 0 || c.ties.length > 0);
                if (hit) refusals.push({ code: 'NEGATION_CONTRADICTED', pattern: c.pattern, steps: steps.filter((s) => c.steps.some((x) => sameStep(x, s))).map((s) => s.key) });
            } else if (c.kind === 'NOT_BETWEEN') {
                const at = linearExtension(steps, graphs.get(c.order)!);
                const lo = at.get(c.a);
                const hi = at.get(c.b);
                if (lo === undefined || hi === undefined) continue;
                const between = steps.filter((s) => sameStep(c.step, s) && at.get(s.key)! > Math.min(lo, hi) && at.get(s.key)! < Math.max(lo, hi));
                if (between.length > 0) refusals.push({ code: 'NEGATION_CONTRADICTED', pattern: c.pattern, steps: between.map((s) => s.key) });
            }
        }
    }
    if (refusals.length > 0) return { ok: false, problems: [], refusals };
    return { ok: true, plan: { roles, steps, ties, constraints, chainsWithoutStoryOrder } };
}

/**
 * A composed plan's constraints as the rows the plan stores (`RecombinationConstraint`), keyed `k<n>` in order, its
 * ties first: codes over plan keys, with every order tagged. The check reads these rows and nothing of a pattern.
 */
export function storedConstraints(plan: ComposedPlan): StoredConstraint[] {
    const out: StoredConstraint[] = [];
    const key = () => `k${out.length + 1}`;
    for (const t of plan.ties) out.push({ key: key(), kind: 'TIE', tie: t.tie, a: t.a, b: t.b });
    for (const c of plan.constraints) {
        switch (c.kind) {
            case 'BEFORE':
                out.push({ key: key(), kind: 'BEFORE', a: c.a, b: c.b, order: c.order });
                break;
            case 'DISTINCT':
            case 'SAME':
            case 'INSIDE':
                out.push({ key: key(), kind: c.kind, a: c.a, b: c.b });
                break;
            case 'NOT':
                out.push({ key: key(), kind: 'NOT', ties: c.ties.map((t) => ({ tie: t.tie, a: t.a, b: t.b })), steps: c.steps.length });
                break;
            case 'NOT_BETWEEN':
                out.push({ key: key(), kind: 'NOT_BETWEEN' });
                break;
        }
    }
    return out;
}
