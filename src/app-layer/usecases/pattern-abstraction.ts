/**
 * ABSTRACTING PATTERNS FROM A WORK (Phase 8.1, ABSTRACT; rules 2, 3, 6, 9; D11, D58, D68): the usecase over the pure
 * core in `src/lib/patterns/abstract/`. It writes no row: every model call records its own `AiCallLog` row through the
 * wrapper (`callStructured(ctx, …)` in `model-calls.ts`), and the run's result is returned, never stored (8.1 stores
 * nothing; 8.2's catalogue and 8.4's recombination are what keep a pattern).
 *
 * BUILT DARK: no route, page or job reaches this module (`tests/guards/pattern-abstraction-reach.test.ts`); the release
 * is 8.H's (`PATTERNS_RELEASED`).
 *
 * `abstractPatterns`, in this order (each refusal before anything is sent):
 *   1. `workspace.manage`, outside every transaction (an interim key, the strictest there is; 8.5b names its own);
 *   2. the DEEP_TIER plan feature (D58: every call is a deep one), in a transaction of its own that writes nothing;
 *   3. no model call can be made at all: 503 AI_UNAVAILABLE naming the reason (`modelUnavailableReason`);
 *   4. no evaluation record this deployment accepts: 503 PATTERN_ABSTRACT_NOT_EVALUATED (D11);
 *   5. the lines: EMPTY_WORK is NOT_ASSESSED with nothing sent (rule 6); any other refusal a 400 naming it;
 *   6. the windows are planned and priced;
 *   7. a confirmed "at most" below the run's worst case: 409 ESTIMATE_CHANGED with the new figure;
 *   8. the run, whose `beforeCall` asks, before each window: the confirmed budget (BUDGET), the kill switch and the month's
 *      ceiling in a transaction of its own (KILL_SWITCH, WORKSPACE_CEILING), then the workspace's model-call minute,
 *      waited out for at most `MODEL_RATE_WAIT_MAX_MS` (MODEL_RATE_LIMITED, never an uncharged call).
 *
 * The dissection is the caller's (the occurrences an author accepted); the figure names are what each label and
 * definition is checked against, and are never sent.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { AiUnavailableError } from '@/lib/ai/errors';
import type { StructuredCallDeps } from '@/lib/ai/call-structured';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { ConflictError, ServiceUnavailableError, ValidationError } from '@/lib/errors/types';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { abstractionEstimate, type AbstractionEstimate } from '@/lib/patterns/abstract/cost';
import { buildAbstractLines, type AbstractLines } from '@/lib/patterns/abstract/lines';
import { defaultPatternAbstracter } from '@/lib/patterns/abstract/model-seam';
import { patternAbstractGate, type PatternAbstractGateVerdict } from '@/lib/patterns/abstract/record-gate';
import { notAssessedResult, runAbstraction, type AbstractionResult } from '@/lib/patterns/abstract/run';
import { planAbstractWindows, type WindowPlan } from '@/lib/patterns/abstract/windows';
import type { WorkDissection } from '@/lib/patterns/input-shape';
import { chargeModelCalls } from '@/lib/security/model-call-rate-limit';
import type { FactExtractor } from '@/lib/sources/extractor';
import { defaultSleep, waitForModelRate } from './bible-facts';
import { assertFeature } from './entitlements';
import { deploymentPackRecordMode } from './interview-packs';
import { modelBudgetState, modelUnavailableReason, type NightlyShare } from './model-calls';

export interface PatternAbstractionRequest {
    /** The work's dissection: the occurrences the author accepted, the caller's to choose. */
    readonly dissection: WorkDissection;
    /** Every name the work's figures go by: what a label and a definition are checked against. Never sent. */
    readonly figureNames: readonly string[];
    /** The "at most" the author confirmed, in µUSD: at least the run's worst case. */
    readonly confirmWorstCaseMicroUsd: number;
    readonly share?: NightlyShare | readonly NightlyShare[];
    readonly signal?: AbortSignal;
}

export interface PatternAbstractionDeps {
    readonly abstracter?: FactExtractor;
    /** The model call's own deps (a test's fetch), when the default abstracter is used. */
    readonly callDeps?: Pick<StructuredCallDeps, 'fetch' | 'timeoutMs'>;
    readonly gate?: () => PatternAbstractGateVerdict;
    readonly recordMode?: PackRecordMode;
    readonly charge?: typeof chargeModelCalls;
    readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** The two checks every verb asks first: the key, then the plan's deep tier (D58). */
async function assertMayAbstract(ctx: WorkspaceRequestContext): Promise<void> {
    await assertPermission(ctx, 'workspace.manage');
    await runInWorkspaceContext(ctx, (db) => assertFeature(db, ctx, 'DEEP_TIER'));
}

const EMPTY_PLAN: WindowPlan = { windows: [], overBudget: [], notSent: [], linesTotal: 0 };

/** The lines, or null for a work with nothing to abstract; any other refusal is a 400 naming it. */
function linesOf(req: Pick<PatternAbstractionRequest, 'dissection' | 'figureNames'>): AbstractLines | null {
    const built = buildAbstractLines({ dissection: req.dissection, figureNames: req.figureNames });
    if (built.ok) return built.lines;
    if (built.reason === 'EMPTY_WORK') return null;
    throw new ValidationError('The work cannot be read for patterns.', { reason: built.reason, problems: built.problems });
}

/** What abstracting the work would cost (the figures an author confirms), and how much of it the windows cover. */
export async function estimatePatternAbstraction(ctx: WorkspaceRequestContext, req: Pick<PatternAbstractionRequest, 'dissection' | 'figureNames'>): Promise<AbstractionEstimate> {
    await assertMayAbstract(ctx);
    const lines = linesOf(req);
    return abstractionEstimate(lines === null ? EMPTY_PLAN : planAbstractWindows(lines));
}

/** Abstract the patterns a work holds (the header's order). */
export async function abstractPatterns(ctx: WorkspaceRequestContext, req: PatternAbstractionRequest, deps: PatternAbstractionDeps = {}): Promise<AbstractionResult> {
    await assertMayAbstract(ctx);
    const unavailable = modelUnavailableReason();
    if (unavailable) throw new AiUnavailableError(unavailable);
    const verdict = (deps.gate ?? (() => patternAbstractGate(deps.recordMode ?? deploymentPackRecordMode())))();
    if (!verdict.mounted) throw new ServiceUnavailableError('Pattern abstraction is not available in this deployment yet.', { reason: 'PATTERN_ABSTRACT_NOT_EVALUATED', gate: verdict.reason });

    const lines = linesOf(req);
    if (lines === null) return notAssessedResult();
    const plan = planAbstractWindows(lines);
    const estimate = abstractionEstimate(plan);
    if (!Number.isFinite(req.confirmWorstCaseMicroUsd) || req.confirmWorstCaseMicroUsd < estimate.worst) {
        throw new ConflictError('The estimate changed; confirm the new figure.', { reason: 'ESTIMATE_CHANGED', worstCaseMicroUsd: estimate.worst });
    }

    const charge = deps.charge ?? chargeModelCalls;
    const sleep = deps.sleep ?? defaultSleep;
    const abstracter = deps.abstracter ?? defaultPatternAbstracter(ctx, deps.callDeps ?? {}, req.share !== undefined ? { share: req.share } : {});
    return runAbstraction({ dissection: req.dissection, figureNames: req.figureNames }, lines, plan, {
        abstracter,
        signal: req.signal,
        beforeCall: async (window, spent) => {
            if (spent + window.worstMicroUsd > req.confirmWorstCaseMicroUsd) return 'BUDGET';
            const state = await runInWorkspaceContext(ctx, (db) => modelBudgetState(db, ctx, window.worstMicroUsd));
            if (state.killSwitch) return 'KILL_SWITCH';
            if (state.workspaceCeilingReached) return 'WORKSPACE_CEILING';
            if (!(await waitForModelRate(ctx, charge, sleep, req.signal))) return req.signal?.aborted ? 'ABORTED' : 'MODEL_RATE_LIMITED';
            return 'GO';
        },
    });
}
