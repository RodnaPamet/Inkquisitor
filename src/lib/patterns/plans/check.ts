/**
 * THE PLAN CHECK (Phase 8.3; D55, D62, D64): what the book already satisfies of a plan, what conflicts and what is
 * missing. Computed on every read and never stored. It is the engine's BOUND evaluation: the author's own acts bind
 * every role (to an element) and every step (to a beat), so each constraint is one rule whose body names constants,
 * and the engine checks each atom and searches nothing. The book is read as CLOSED relations (`bookInput`): the
 * author's own structure, so an absence over it is FALSE, unless the caller's read was cut (`truncated`), when no
 * absence is claimed and what would rest on one reads UNKNOWN.
 *
 *   STORY      a BEFORE in STORY order is checked against `BeatRank` (D25's one story order, D64). An order touching a
 *              beat not yet placed is UNKNOWN: "place the beat to check the order".
 *   TELLING    a BEFORE in TELLING order is checked against `SceneRank`, only when both beats have linked scenes;
 *              otherwise NOT_ASSESSED.
 *   INSIDE     a frame is a work's embedded telling; a book states none, so INSIDE is NOT_ASSESSED.
 *   IDENTITY   DISTINCT and SAME over the bound elements: two DISTINCT roles on one element is a conflict.
 *   TIES       a tie between two bound roles needs a relation of the type the reviewed `tie-relation-type` table maps
 *              it to, stored from the end the table names; with none, a gap. A pair the table does not join is
 *              NOT_ASSESSED.
 *   NOT        a NOT over ties is broken when the book's relations hold them; a NOT over steps, and NOT_BETWEEN, are
 *              NOT_ASSESSED (a book's beats carry no moves). 8.5b's library patterns only.
 *   GAPS       a role unbound; a step no beat realizes (and not skipped by the author); a tie with no relation; a bound
 *              role whose `role-fields` fields are empty on its element.
 *   VERDICT    a plan with no pattern is NOT_ASSESSED; one with nothing bound gives no verdict but still lists its
 *              unbound roles; otherwise CONFLICTS, INCOMPLETE (gaps, or anything UNKNOWN) or SATISFIED. A truncated
 *              read never reads SATISFIED, and claims no missing relation.
 *
 * Client-safe and pure: the engine, the input shape and the reviewed tables. Nothing here reads a database.
 */
import { compile, evaluate, holds, type Evaluation, type Rule } from '@/lib/tensor-logic';
import { BOOK_RANKS, BOOK_RELATIONS, bookInput, bookProgram, type BookStructure } from '../input-shape';
import { fieldsForRole, relationForTie, unreviewedTables, type BuiltTableName } from '../relations';
import { isRoleKind, isTieCode, type OrderScale, type RoleKind } from '../vocabulary';

/** A plan's stored constraint, as the check reads it (codes over plan keys). */
export type StoredConstraint =
    | { readonly key: string; readonly kind: 'BEFORE'; readonly a: string; readonly b: string; readonly order: OrderScale }
    | { readonly key: string; readonly kind: 'DISTINCT' | 'SAME'; readonly a: string; readonly b: string }
    | { readonly key: string; readonly kind: 'INSIDE'; readonly a: string; readonly b: string }
    | { readonly key: string; readonly kind: 'TIE'; readonly tie: string; readonly a: string; readonly b: string }
    | { readonly key: string; readonly kind: 'NOT'; readonly ties: readonly { readonly tie: string; readonly a: string; readonly b: string }[]; readonly steps: number }
    | { readonly key: string; readonly kind: 'NOT_BETWEEN' };

export interface PlanForCheck {
    readonly patterns: number;
    readonly roles: readonly { readonly key: string; readonly kinds: readonly RoleKind[]; readonly elementId: string | null; readonly elementLost: boolean }[];
    readonly steps: readonly { readonly key: string; readonly beatId: string | null; readonly beatLost: boolean; readonly skipped: boolean }[];
    readonly constraints: readonly StoredConstraint[];
}

export interface BookForCheck {
    readonly elements: readonly { readonly id: string; readonly kind: string; readonly orderRank: string | null; readonly filled: readonly string[] }[];
    readonly relations: readonly { readonly id: string; readonly type: string; readonly from: string; readonly to: string }[];
    readonly scenes: readonly { readonly id: string; readonly place: readonly string[] }[];
    readonly beatScenes: readonly { readonly beat: string; readonly scene: string }[];
    readonly truncated: boolean;
}

export type Gap =
    | { readonly code: 'ROLE_UNBOUND'; readonly role: string; readonly elementLost: boolean }
    | { readonly code: 'STEP_UNREALIZED'; readonly step: string; readonly beatLost: boolean }
    | { readonly code: 'TIE_MISSING'; readonly constraint: string; readonly tie: string; readonly roles: readonly [string, string]; readonly elements: readonly [string, string]; readonly relationType: string }
    | { readonly code: 'ROLE_FIELDS_EMPTY'; readonly role: string; readonly element: string; readonly fields: readonly string[] };

export type Conflict =
    | { readonly code: 'OUT_OF_ORDER'; readonly constraint: string; readonly order: OrderScale; readonly steps: readonly [string, string]; readonly beats: readonly [string, string] }
    | { readonly code: 'DISTINCT_ON_ONE_ELEMENT'; readonly constraint: string; readonly roles: readonly [string, string]; readonly element: string }
    | { readonly code: 'SAME_ON_TWO_ELEMENTS'; readonly constraint: string; readonly roles: readonly [string, string]; readonly elements: readonly [string, string] }
    | { readonly code: 'NOT_BROKEN'; readonly constraint: string };

export type ConstraintState =
    | { readonly state: 'HOLDS' }
    | { readonly state: 'BROKEN' }
    | { readonly state: 'OPEN' }
    | { readonly state: 'UNKNOWN'; readonly reason: 'UNPLACED_BEAT' | 'TRUNCATED' }
    | { readonly state: 'NOT_ASSESSED'; readonly reason: 'NO_LINKED_SCENES' | 'FRAMES_NOT_IN_BOOKS' | 'STEPS_NOT_IN_BOOKS' | 'PAIR_NOT_IN_TABLE' };

export type PlanVerdict = 'NOT_ASSESSED' | 'NO_VERDICT' | 'CONFLICTS' | 'INCOMPLETE' | 'SATISFIED';

export interface PlanCheck {
    readonly verdict: PlanVerdict;
    readonly gaps: readonly Gap[];
    readonly conflicts: readonly Conflict[];
    readonly constraints: readonly { readonly key: string; readonly result: ConstraintState }[];
    /** The reviewed tables the check read that the owner has not reviewed (D62: shown, labelled). */
    readonly unreviewed: readonly BuiltTableName[];
    readonly truncated: boolean;
}

/** The engine's rule-variable names for the constants a rule mentions are its own; a head is one per constraint. */
const head = (i: number) => `C${i}`;
const atom = (rel: string, ...args: ({ var: string } | { const: string })[]) => ({ kind: 'ATOM' as const, rel, args });
const v = (name: string) => ({ var: name });
const c = (key: string) => ({ const: key });

const CHECK_TABLES: readonly BuiltTableName[] = ['tie-relation-type', 'role-fields'];

/** The plan checked against the book. Pure; a malformed book (a shape the input refuses) throws. */
export function checkPlan(plan: PlanForCheck, book: BookForCheck): PlanCheck {
    const unreviewed = unreviewedTables().filter((t) => CHECK_TABLES.includes(t));
    const truncated = book.truncated;
    if (plan.patterns === 0) return { verdict: 'NOT_ASSESSED', gaps: [], conflicts: [], constraints: [], unreviewed, truncated };

    const elementById = new Map(book.elements.map((e) => [e.id, e]));
    const roleByKey = new Map(plan.roles.map((r) => [r.key, r]));
    const stepByKey = new Map(plan.steps.map((s) => [s.key, s]));
    // Bindings and beats that name nothing in the read (gone, or past its cut) are treated as unbound.
    const boundTo = (role: string): string | null => {
        const r = roleByKey.get(role);
        return r?.elementId && elementById.has(r.elementId) ? r.elementId : null;
    };
    const beatOf = (step: string): string | null => {
        const s = stepByKey.get(step);
        if (!s || s.skipped || !s.beatId) return null;
        const e = elementById.get(s.beatId);
        return e && e.kind === 'PLOT_BEAT' ? s.beatId : null;
    };

    const gaps: Gap[] = [];
    const conflicts: Conflict[] = [];
    for (const r of plan.roles) if (boundTo(r.key) === null) gaps.push({ code: 'ROLE_UNBOUND', role: r.key, elementLost: r.elementLost });
    for (const s of plan.steps) if (!s.skipped && beatOf(s.key) === null) gaps.push({ code: 'STEP_UNREALIZED', step: s.key, beatLost: s.beatLost });

    const anythingBound = plan.roles.some((r) => boundTo(r.key) !== null) || plan.steps.some((s) => beatOf(s.key) !== null);

    // ── The book, with the author's bindings and realizations, as the engine's CLOSED input ──
    const structure: BookStructure = {
        elements: book.elements.map((e) => ({ key: e.id, kind: e.kind, orderRank: e.kind === 'PLOT_BEAT' || e.kind === 'TIMELINE_EVENT' ? e.orderRank : null })),
        relations: book.relations.map((r) => ({ key: r.id, type: r.type, a: r.from, b: r.to })),
        scenes: book.scenes.map((s) => ({ key: s.id, place: s.place })),
        beatScenes: book.beatScenes,
        bindings: plan.roles.filter((r) => boundTo(r.key) !== null).map((r) => ({ role: r.key, element: boundTo(r.key)! })),
        realized: plan.steps.filter((s) => beatOf(s.key) !== null).map((s) => ({ step: s.key, beat: beatOf(s.key)! })),
        ...(truncated ? { truncated: true } : {}),
    };
    const built = bookInput(structure);
    if (!built.ok) throw new Error(`plan check: the book's structure is refused (${built.problems.map((p) => `${p.code}@${p.path}`).join(', ')})`);

    const placed = new Set(book.elements.filter((e) => e.kind === 'PLOT_BEAT' && e.orderRank !== null).map((e) => e.id));
    const withScenes = new Set(book.beatScenes.map((l) => l.beat));

    // ── One rule per constraint the author's acts bind ──
    const results = new Map<string, ConstraintState>();
    const rules: Rule[] = [];
    const ruleOf = new Map<string, number>();
    const addRule = (key: string, body: Rule['body']) => {
        ruleOf.set(key, rules.length);
        rules.push({ head: { rel: head(rules.length), args: [] }, body });
    };
    const tieRelations = new Map<string, { relationType: string; elements: [string, string] }>();
    /** The atoms a tie between two bound elements holds by: a relation of its mapped type, from the end the table names. */
    const tieBody = (tie: string, ea: string, eb: string, j: number): { relationType: string; atoms: Rule['body'] } | null => {
        const [ka, kb] = [elementById.get(ea)!.kind, elementById.get(eb)!.kind];
        const mapped = isTieCode(tie) && isRoleKind(ka) && isRoleKind(kb) ? relationForTie(tie, ka, kb) : undefined;
        if (mapped === undefined) return null;
        const [from, to] = mapped.from === 'A' ? [ea, eb] : [eb, ea];
        const r = `r${j}`;
        return { relationType: mapped.relationType, atoms: [atom(BOOK_RELATIONS.REL, v(r), c(mapped.relationType)), atom(BOOK_RELATIONS.REL_A, v(r), c(from)), atom(BOOK_RELATIONS.REL_B, v(r), c(to))] };
    };

    for (const k of plan.constraints) {
        switch (k.kind) {
            case 'BEFORE': {
                const [x, y] = [beatOf(k.a), beatOf(k.b)];
                if (x === null || y === null) results.set(k.key, { state: 'OPEN' });
                else if (k.order === 'STORY' && (!placed.has(x) || !placed.has(y))) results.set(k.key, { state: 'UNKNOWN', reason: 'UNPLACED_BEAT' });
                else if (k.order === 'TELLING' && (!withScenes.has(x) || !withScenes.has(y))) results.set(k.key, { state: 'NOT_ASSESSED', reason: 'NO_LINKED_SCENES' });
                else addRule(k.key, [atom(BOOK_RELATIONS.REALIZE, c(k.a), v('x')), atom(BOOK_RELATIONS.REALIZE, c(k.b), v('y')), { kind: 'BEFORE', a: 'x', b: 'y', order: k.order }]);
                break;
            }
            case 'DISTINCT':
            case 'SAME': {
                if (boundTo(k.a) === null || boundTo(k.b) === null) results.set(k.key, { state: 'OPEN' });
                else addRule(k.key, [atom(BOOK_RELATIONS.BIND, c(k.a), v('x')), atom(BOOK_RELATIONS.BIND, c(k.b), v('y')), { kind: k.kind, a: 'x', b: 'y' }]);
                break;
            }
            case 'INSIDE':
                results.set(k.key, { state: 'NOT_ASSESSED', reason: 'FRAMES_NOT_IN_BOOKS' });
                break;
            case 'TIE': {
                const [ea, eb] = [boundTo(k.a), boundTo(k.b)];
                if (ea === null || eb === null) {
                    results.set(k.key, { state: 'OPEN' });
                    break;
                }
                const body = tieBody(k.tie, ea, eb, 0);
                if (body === null) {
                    results.set(k.key, { state: 'NOT_ASSESSED', reason: 'PAIR_NOT_IN_TABLE' });
                    break;
                }
                tieRelations.set(k.key, { relationType: body.relationType, elements: [ea, eb] });
                addRule(k.key, body.atoms);
                break;
            }
            case 'NOT': {
                if (k.steps > 0) {
                    results.set(k.key, { state: 'NOT_ASSESSED', reason: 'STEPS_NOT_IN_BOOKS' });
                    break;
                }
                const ends = k.ties.map((t) => [t.tie, boundTo(t.a), boundTo(t.b)] as const);
                if (ends.some(([, a, b]) => a === null || b === null)) {
                    results.set(k.key, { state: 'OPEN' });
                    break;
                }
                const bodies = ends.map(([tie, a, b], j) => tieBody(tie, a!, b!, j));
                if (bodies.some((b) => b === null)) {
                    results.set(k.key, { state: 'NOT_ASSESSED', reason: 'PAIR_NOT_IN_TABLE' });
                    break;
                }
                // Broken when the book holds every tie it forbids: a positive rule, read as "the NOT fails".
                addRule(
                    k.key,
                    bodies.flatMap((b) => b!.atoms),
                );
                break;
            }
            case 'NOT_BETWEEN':
                results.set(k.key, { state: 'NOT_ASSESSED', reason: 'STEPS_NOT_IN_BOOKS' });
                break;
        }
    }

    let evaluation: Evaluation | null = null;
    if (rules.length > 0) {
        const compiled = compile(bookProgram(rules));
        if (!compiled.ok) throw new Error(`plan check: its rules do not compile (${compiled.refusals.map((r) => r.code).join(', ')})`);
        evaluation = evaluate(compiled.program, built.input, { mode: 'REQUEST' });
    }

    const found = (key: string): 'TRUE' | 'FALSE' | 'UNKNOWN' => {
        const a = holds(evaluation!, head(ruleOf.get(key)!));
        return a.value === 'TRUE' ? 'TRUE' : a.value === 'UNKNOWN' ? 'UNKNOWN' : 'FALSE';
    };

    for (const k of plan.constraints) {
        if (!ruleOf.has(k.key)) continue;
        const f = found(k.key);
        if (f === 'UNKNOWN') {
            results.set(k.key, { state: 'UNKNOWN', reason: 'TRUNCATED' });
            continue;
        }
        switch (k.kind) {
            case 'BEFORE':
                results.set(k.key, { state: f === 'TRUE' ? 'HOLDS' : 'BROKEN' });
                if (f === 'FALSE') conflicts.push({ code: 'OUT_OF_ORDER', constraint: k.key, order: k.order, steps: [k.a, k.b], beats: [beatOf(k.a)!, beatOf(k.b)!] });
                break;
            case 'DISTINCT':
                results.set(k.key, { state: f === 'TRUE' ? 'HOLDS' : 'BROKEN' });
                if (f === 'FALSE') conflicts.push({ code: 'DISTINCT_ON_ONE_ELEMENT', constraint: k.key, roles: [k.a, k.b], element: boundTo(k.a)! });
                break;
            case 'SAME':
                results.set(k.key, { state: f === 'TRUE' ? 'HOLDS' : 'BROKEN' });
                if (f === 'FALSE') conflicts.push({ code: 'SAME_ON_TWO_ELEMENTS', constraint: k.key, roles: [k.a, k.b], elements: [boundTo(k.a)!, boundTo(k.b)!] });
                break;
            case 'TIE': {
                const t = tieRelations.get(k.key)!;
                // A missing relation is an absence: over a truncated read it is UNKNOWN, never a gap.
                if (f === 'TRUE') results.set(k.key, { state: 'HOLDS' });
                else if (truncated) results.set(k.key, { state: 'UNKNOWN', reason: 'TRUNCATED' });
                else {
                    results.set(k.key, { state: 'OPEN' });
                    gaps.push({ code: 'TIE_MISSING', constraint: k.key, tie: k.tie, roles: [k.a, k.b], elements: t.elements, relationType: t.relationType });
                }
                break;
            }
            case 'NOT': {
                if (f === 'TRUE') {
                    results.set(k.key, { state: 'BROKEN' });
                    conflicts.push({ code: 'NOT_BROKEN', constraint: k.key });
                } else results.set(k.key, truncated ? { state: 'UNKNOWN', reason: 'TRUNCATED' } : { state: 'HOLDS' });
                break;
            }
            default:
                break;
        }
    }

    // A bound role whose element is missing fields its kind needs (D62's role-fields table).
    for (const r of plan.roles) {
        const e = boundTo(r.key);
        if (e === null) continue;
        const element = elementById.get(e)!;
        if (!isRoleKind(element.kind)) continue;
        const missing = fieldsForRole(element.kind).filter((f) => !element.filled.includes(f));
        if (missing.length > 0) gaps.push({ code: 'ROLE_FIELDS_EMPTY', role: r.key, element: e, fields: missing });
    }

    const constraints = plan.constraints.map((k) => ({ key: k.key, result: results.get(k.key) ?? { state: 'OPEN' as const } }));
    const unknown = constraints.some((k) => k.result.state === 'UNKNOWN');
    const verdict: PlanVerdict = !anythingBound ? 'NO_VERDICT' : conflicts.length > 0 ? 'CONFLICTS' : gaps.length > 0 || unknown || truncated ? 'INCOMPLETE' : 'SATISFIED';
    return { verdict, gaps, conflicts, constraints, unreviewed, truncated };
}

/** Which rank a STORY / TELLING order reads (for the page's words). */
export const ORDER_RANK: Readonly<Record<OrderScale, string>> = { STORY: BOOK_RANKS.BEAT_RANK, TELLING: BOOK_RANKS.SCENE_RANK };
