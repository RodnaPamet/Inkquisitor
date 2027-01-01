/**
 * THE GAME'S RECONCILE AS A PROFILE of the one reconcile step (12.5): `runReconcileStep(input, reconciler, signal,
 * gameReconcileProfile())` sends the game's request, cut to its enforced budget, and reads the answer with the game's
 * schemas and rules. Pure: the usecase and the evaluation run exactly this.
 *
 * WHAT THE CALL WAS SHOWN is what a condition may name: the entries of the names block as cut (`fitGameReconcile`
 * answers the same cut when asked again), the round's own elements and the relation ends. Their links (`input.links`)
 * are what an atom must open its subject by, beside the links this output proposes.
 */
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { reconcileRequestFor, validateOutput, type ReconcileProfile, type ReconcileRoundInput } from '@/lib/enrichment/reconcile';
import { promptRuns } from '@/lib/text/prompt-disclosure';
import type { ValidationRules } from '@/lib/enrichment/validate';
import { fitGameReconcile, type FittedGameReconcile } from './cost';
import { GAME_RECONCILE_PROMPT, gameRequestShape } from './prompt';
import { GAME_OUTPUT_SCHEMAS, GAME_PROPOSABLE_KINDS } from './schema';

/** The prompt words a game's value may not recite (Phase 2.H's disclosure rule). */
export const GAME_RECONCILE_RUNS = promptRuns([GAME_RECONCILE_PROMPT]);

export interface GameProfileOptions {
    /** The worst case of a request's blocks (tests put a call over its budget). */
    worst?: (blocks: readonly AuthorDataBlock[]) => number;
    budgetMicroUsd?: number;
}

/** The game's request for this round, cut to its budget. */
export function fittedGameRequest(input: ReconcileRoundInput, options: GameProfileOptions = {}): FittedGameReconcile {
    const subjectIds = [
        ...input.elements.flatMap((e) => (e.relation ? [e.relation.fromElementId, e.relation.toElementId] : e.pending || e.scene ? [] : [e.elementId])),
        ...(input.relationEnds ?? []).map((e) => e.elementId),
    ];
    return fitGameReconcile((limit) => reconcileRequestFor(input, gameRequestShape(limit, input.links ?? [], subjectIds)), input.bookElements.length, options.worst, options.budgetMicroUsd);
}

/** The game's rules over what this round's call was shown (`namesShown` of the names block). */
export function gameRulesFor(input: ReconcileRoundInput, namesShown: number): ValidationRules {
    const entryKinds = new Map<string, string>();
    const entryNames = new Map<string, string>();
    for (const e of input.bookElements.slice(0, namesShown)) {
        if (e.elementId) {
            entryKinds.set(e.elementId, e.kind);
            entryNames.set(e.elementId, e.name);
        }
    }
    for (const e of input.elements) {
        if (!e.relation && !e.pending && !e.scene) {
            entryKinds.set(e.elementId, e.kind);
            entryNames.set(e.elementId, e.name);
        }
    }
    for (const e of input.relationEnds ?? []) {
        entryKinds.set(e.elementId, e.kind);
        entryNames.set(e.elementId, e.name);
    }
    return {
        typed: { entryKinds, entryNames, links: input.links ?? [] },
        proposableKinds: GAME_PROPOSABLE_KINDS,
        promptRuns: GAME_RECONCILE_RUNS,
    };
}

/** The game's reconcile, its budget enforced. */
export function gameReconcileProfile(options: GameProfileOptions = {}): ReconcileProfile {
    return Object.freeze({
        request: (input: ReconcileRoundInput) => {
            const fitted = fittedGameRequest(input, options);
            return fitted.ok ? { ok: true as const, request: fitted.request } : { ok: false as const, outcome: fitted.reason };
        },
        validate: (raw: unknown, input: ReconcileRoundInput) => {
            const fitted = fittedGameRequest(input, options);
            const shown = fitted.ok ? fitted.namesShown : 0;
            return validateOutput(raw, input, { schemas: GAME_OUTPUT_SCHEMAS, rules: gameRulesFor(input, shown) });
        },
    });
}
