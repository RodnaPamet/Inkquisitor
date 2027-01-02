/**
 * WHAT A PLAN PROPOSES (Phase 8.4; D55, D62): structure made BY CODE from a plan's check, never by a model, and holding
 * codes and ids only. The author types every name and title; the choices code makes here (act, beat function, relation
 * type, thread kind, the kind of a new element) are pre-filled and editable (D55).
 *
 *   NEW_BEAT      a step no beat realizes: a PLOT_BEAT whose beat function comes from `move-beat-function`, whose act
 *                 comes from the step's place among the realized steps (the beat realizing the step before it, else the
 *                 one after it), placed after the beat realizing the nearest realized step before it and before the one
 *                 realizing the nearest after it (D25; `resolvePlanSlot`, read again at acceptance)
 *   NEW_ELEMENT   an unbound role: an element of the role's first kind (any of its kinds may be chosen)
 *
 * Every proposal names a STEP, whose id the version it writes names (D55): a beat's and a
 * thread's own step, and for an element or a relation the first step, by the plan's order, whose slots bind its role.
 *   NEW_RELATION  a tie gap: a relation of the type `tie-relation-type` maps it to, stored from the end the table names
 *   NEW_THREAD    a step of a move `move-thread` lists: a PROMISE, CLUE or OPEN_QUESTION thread
 *
 * A proposal's TARGET is the step, role or tie constraint it answers (its plan key), and its FINGERPRINT the target's
 * state when it was made (codes and ids, hashed): a rejected proposal is not made again while its target's fingerprint
 * is the same, so changing the step, role or tie (re-binding, a new beat, a re-pinned pattern) lets it come back.
 *
 * Pure and client-safe: the plan's rows, the check and the reviewed tables; no database, no catalogue text.
 */
import type { Gap, PlanCheck } from './check';
import { beatFunctionOf, canonicalJson, relationForTie, sha256Hex, TABLES, threadKindOf, unreviewedTables, type BuiltTableName, type ReviewedTables } from '../relations';
import { isMoveCode, isRoleKind, isTieCode, type RoleKind } from '../vocabulary';
import type { ThreadKind } from '@/lib/continuity/vocabulary';

export const PATTERN_PROPOSAL_KINDS = ['NEW_BEAT', 'NEW_ELEMENT', 'NEW_RELATION', 'NEW_THREAD'] as const;
export type PatternProposalKind = (typeof PATTERN_PROPOSAL_KINDS)[number];

/** At most this many proposals wait on a plan at once (8.4; `./bounds.ts`). */
export { PATTERN_PROPOSALS_PENDING_MAX } from './bounds';

/** The reviewed table each kind is made from (D62: production makes none from an unreviewed one). */
export const PROPOSAL_TABLES: Readonly<Record<PatternProposalKind, readonly BuiltTableName[]>> = {
    NEW_BEAT: ['move-beat-function'],
    NEW_ELEMENT: [],
    NEW_RELATION: ['tie-relation-type'],
    NEW_THREAD: ['move-thread'],
};

export interface PlanStepForProposals {
    readonly id: string;
    readonly key: string;
    readonly position: number;
    readonly move: string;
    readonly slots: Readonly<Record<string, string>>;
    readonly rank: number;
    readonly beatId: string | null;
    readonly beatLost: boolean;
    readonly skipped: boolean;
}

export interface PlanRoleForProposals {
    readonly id: string;
    readonly key: string;
    readonly kinds: readonly string[];
    readonly elementId: string | null;
    readonly elementLost: boolean;
}

export interface PlanForProposals {
    readonly steps: readonly PlanStepForProposals[];
    readonly roles: readonly PlanRoleForProposals[];
    /** Pattern place → pin. */
    readonly pins: Readonly<Record<number, string>>;
}

/** A placed beat the plan's steps name: its D25 rank and its act (a choice value, or none). */
export interface PlacedBeat {
    readonly id: string;
    readonly orderRank: string | null;
    readonly act: string | null;
}

export interface PlanSlot {
    /** The beat a new beat goes after, or null (the start of the order, or no realized step before it). */
    readonly after: string | null;
    /** The beat it goes before, or null. */
    readonly before: string | null;
    /** The act it starts with: the act of the beat before, else of the beat after; null when neither has one. */
    readonly act: string | null;
}

/**
 * Where a beat for `stepKey` goes among the beats realizing the plan's other steps (D25): after the beat of the nearest
 * step before it (by the plan's order, `rank`) that a PLACED beat realizes, before the beat of the nearest after it. A
 * pair that the story order holds the other way round is not a slot: the beat goes after the earlier one only.
 */
export function resolvePlanSlot(plan: Pick<PlanForProposals, 'steps'>, beats: ReadonlyMap<string, PlacedBeat>, stepKey: string, compare: (a: string, b: string) => number): PlanSlot {
    const steps = [...plan.steps].sort((a, b) => a.rank - b.rank);
    const at = steps.findIndex((s) => s.key === stepKey);
    const placed = (s: PlanStepForProposals) => (s.beatId && !s.skipped ? beats.get(s.beatId) : undefined);
    let prev: PlacedBeat | undefined;
    for (let i = at - 1; i >= 0 && !prev; i--) {
        const b = placed(steps[i]);
        if (b && b.orderRank !== null) prev = b;
    }
    let next: PlacedBeat | undefined;
    for (let i = at + 1; i < steps.length && !next; i++) {
        const b = placed(steps[i]);
        if (b && b.orderRank !== null) next = b;
    }
    if (prev && next && compare(prev.orderRank!, next.orderRank!) >= 0) next = undefined;
    return { after: prev?.id ?? null, before: next?.id ?? null, act: prev?.act ?? next?.act ?? null };
}

export type ProposalDraft =
    | { readonly kind: 'NEW_BEAT'; readonly targetKey: string; readonly stepId: string; readonly pin: string; readonly beatFunction: string; readonly act: string | null; readonly slotAfterId: string | null; readonly slotBeforeId: string | null }
    | { readonly kind: 'NEW_ELEMENT'; readonly targetKey: string; readonly stepId: string; readonly roleId: string; readonly pin: string; readonly elementKind: RoleKind }
    | { readonly kind: 'NEW_RELATION'; readonly targetKey: string; readonly stepId: string; readonly pin: string; readonly relationType: string; readonly fromElementId: string; readonly toElementId: string }
    | { readonly kind: 'NEW_THREAD'; readonly targetKey: string; readonly stepId: string; readonly pin: string; readonly threadKind: ThreadKind };

export type Fingerprinted<T> = T & { readonly fingerprint: string };

/** The fingerprint of a proposal's target: its kind, key and the target's state in codes and ids (SHA-256 hex). */
export function targetFingerprint(value: unknown): string {
    return sha256Hex(canonicalJson(value));
}

function stepState(s: PlanStepForProposals) {
    return { move: s.move, slots: s.slots, rank: s.rank, position: s.position, beatId: s.beatId, beatLost: s.beatLost, skipped: s.skipped };
}

export interface ProposalOptions {
    /** Refuse every kind made from an unreviewed table (production, D62); development and test make them, labelled. */
    readonly strictTables: boolean;
    readonly tables?: ReviewedTables;
}

export interface ProposalPlan {
    readonly drafts: readonly Fingerprinted<ProposalDraft>[];
    /** The kinds held back because a table they are made from is unreviewed (production only). */
    readonly heldBack: readonly { readonly kind: PatternProposalKind; readonly tables: readonly BuiltTableName[] }[];
    /** The tables read that the owner has not reviewed (shown, labelled). */
    readonly unreviewed: readonly BuiltTableName[];
}

/**
 * Every proposal the plan's gaps (and its thread moves) make now, in the plan's order: steps by rank, then roles, then
 * ties. A gap the check could not decide (a truncated read) proposes nothing: the check claims no absence then.
 */
export function proposalsFor(
    plan: PlanForProposals,
    check: PlanCheck,
    book: { readonly beats: ReadonlyMap<string, PlacedBeat>; readonly kindOf: (elementId: string) => string | undefined; readonly compare: (a: string, b: string) => number },
    options: ProposalOptions,
): ProposalPlan {
    const { beats, kindOf, compare } = book;
    const tables = options.tables ?? TABLES;
    const unreviewed = unreviewedTables(tables);
    const blocked = (kind: PatternProposalKind) => options.strictTables && PROPOSAL_TABLES[kind].some((t) => unreviewed.includes(t));
    const heldBack = PATTERN_PROPOSAL_KINDS.filter(blocked).map((kind) => ({ kind, tables: PROPOSAL_TABLES[kind].filter((t) => unreviewed.includes(t)) }));
    const read = [...new Set(PATTERN_PROPOSAL_KINDS.flatMap((k) => PROPOSAL_TABLES[k]))].filter((t) => unreviewed.includes(t));
    const drafts: Fingerprinted<ProposalDraft>[] = [];
    const pinOf = (position: number) => plan.pins[position];
    const gaps = check.gaps;
    const steps = [...plan.steps].sort((a, b) => a.rank - b.rank);
    const unrealized = new Set(gaps.filter((g): g is Extract<Gap, { code: 'STEP_UNREALIZED' }> => g.code === 'STEP_UNREALIZED').map((g) => g.step));

    for (const s of steps) {
        const pin = pinOf(s.position);
        if (!pin || !isMoveCode(s.move)) continue;
        if (unrealized.has(s.key) && !blocked('NEW_BEAT')) {
            const slot = resolvePlanSlot(plan, beats, s.key, compare);
            drafts.push({
                kind: 'NEW_BEAT',
                targetKey: s.key,
                stepId: s.id,
                pin,
                beatFunction: beatFunctionOf(s.move, tables),
                act: slot.act,
                slotAfterId: slot.after,
                slotBeforeId: slot.before,
                fingerprint: targetFingerprint({ kind: 'NEW_BEAT', key: s.key, step: stepState(s) }),
            });
        }
        const threadKind = s.skipped ? undefined : threadKindOf(s.move, tables);
        if (threadKind && !blocked('NEW_THREAD')) {
            drafts.push({ kind: 'NEW_THREAD', targetKey: s.key, stepId: s.id, pin, threadKind, fingerprint: targetFingerprint({ kind: 'NEW_THREAD', key: s.key, move: s.move, slots: s.slots, position: s.position }) });
        }
    }
    // The step a role's element or a tie's relation names: the first, by the plan's order, whose slots bind the role.
    const stepNaming = (...roleKeys: string[]) => steps.find((s) => roleKeys.some((k) => Object.values(s.slots).includes(k)));
    for (const g of gaps) {
        if (g.code !== 'ROLE_UNBOUND' || blocked('NEW_ELEMENT')) continue;
        const r = plan.roles.find((x) => x.key === g.role);
        const kind = r?.kinds.find(isRoleKind);
        const step = r ? stepNaming(r.key) : undefined;
        const pin = step ? pinOf(step.position) : undefined;
        if (!r || !kind || !step || !pin) continue;
        drafts.push({ kind: 'NEW_ELEMENT', targetKey: r.key, stepId: step.id, roleId: r.id, pin, elementKind: kind, fingerprint: targetFingerprint({ kind: 'NEW_ELEMENT', key: r.key, kinds: r.kinds, elementId: r.elementId, elementLost: r.elementLost }) });
    }
    for (const g of gaps) {
        if (g.code !== 'TIE_MISSING' || blocked('NEW_RELATION') || !isTieCode(g.tie)) continue;
        const step = stepNaming(g.roles[0], g.roles[1]);
        const pin = step ? pinOf(step.position) : undefined;
        if (!step || !pin) continue;
        const [ea, eb] = g.elements;
        const mapped = tieRelationFor(g.tie, kindOf(ea) ?? '', kindOf(eb) ?? '', tables);
        if (!mapped) continue;
        const [fromElementId, toElementId] = mapped.from === 'A' ? [ea, eb] : [eb, ea];
        drafts.push({
            kind: 'NEW_RELATION',
            targetKey: g.constraint,
            stepId: step.id,
            pin,
            relationType: mapped.relationType,
            fromElementId,
            toElementId,
            fingerprint: targetFingerprint({ kind: 'NEW_RELATION', key: g.constraint, tie: g.tie, roles: g.roles, elements: g.elements }),
        });
    }
    return { drafts, heldBack, unreviewed: read };
}

/** The relation type a tie between two kinds is proposed as (re-exported for the acceptance's re-check). */
export function tieRelationFor(tie: string, a: string, b: string, tables: ReviewedTables = TABLES) {
    return isTieCode(tie) && isRoleKind(a) && isRoleKind(b) ? relationForTie(tie, a, b, tables) : undefined;
}
