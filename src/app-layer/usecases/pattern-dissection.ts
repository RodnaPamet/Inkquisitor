/**
 * READING A WORK FOR ITS STORY PATTERNS (Phase 8.1; rules 3, 6 and 9, D11, D54, D67, D88, D90): one unit at a time
 * (`dissectUnit`) or a whole work (`dissectWork`), every call through 2.1's `callStructured` in the context's
 * workspace, held to its ceiling and its ledger.
 *
 * WHO MAY. `workspace.manage`, asked first and outside any transaction (the dissection opens none of its own; each call
 * is 2.1's). That is INTERIM: in 8.1 only the offline script and the Evals runner reach this module, each with a
 * throwaway OWNER workspace, and 8.5b replaces it with the feature's own key, its plan and its share of the month. A
 * guard holds that no route, page or job reaches it before then (`tests/guards/pattern-dissection-reach.test.ts`).
 *
 * BEFORE ANYTHING IS SENT, in this order, each refusal named in `details.reason`:
 *   1. the request's own shape (ValidationError): UNKNOWN_DOMAIN, UNKNOWN_WORK, WORK_UNITS_MISMATCH (a catalogue work's
 *      units must be its own, `catalogueWorkUnits`), BAD_UNIT_KEY (a key past the input shape's pattern, or past
 *      `UNIT_KEY_MAX` so the occurrence keys fit), DUPLICATE_UNIT, UNIT_NOT_IN_WORK, UNITS_OUT_OF_ORDER, BAD_SEED,
 *      NARRATOR_NOT_SEEDED (D90: the narrator is marked on a SEEDED registry entity, never on one the model declared,
 *      even in an earlier unit), BAD_GENERATOR and GENERATOR_MISMATCH (the deployment's own dissector is a model's);
 *   2. with the deployment's own dissector, no price model of the caller's beside it (a plain Error,
 *      DISSECT_MODEL_NEEDS_DISSECTOR: its calls are its tier's model's, so the budget is priced at that, rule 9), and
 *      whether a model call can be made at all (ServiceUnavailableError AI_UNAVAILABLE, naming 2.1's reason: the kill
 *      switch, no key, no declared retention mode);
 *   3. D11: the evaluation record gate the caller hands in (`deps.gate`) must mount for the domain
 *      (ServiceUnavailableError PATTERN_DISSECT_NOT_EVALUATED, naming the gate's reason). The gate is REQUIRED: no
 *      caller can forget it, and a candidate pins the record it mounted (D54).
 *
 * EACH CALL waits out the workspace's model-call minute first (`waitForModelRate`, D17: bounded, never an uncharged
 * call), and every planned piece is held to the per-call budget before it is sent (rule 9,
 * `src/lib/patterns/dissect/call-plan.ts`; the worst cases are priced here, since the dissection's pure modules price
 * nothing). A STOP ends the
 * run where it is: the kill switch, the ceiling, an unavailable model, an abort, or a model-call minute that would not
 * clear (MODEL_RATE_LIMITED). The unit it stopped in is reported, the units after it are not listed (the input shape
 * reads them as not read, so nothing there is reported absent, hazard 12), and the candidate names the stop.
 *
 * KEYS. A work's entity keys come from the work, never a parameter: an author's own work gets opaque keys (rule 4), a
 * public-domain catalogue work slugs a reviewer reads. Positions come from the work too (`positionsForWork`).
 *
 * LOGS carry the unit's INDEX, its state and reason, and counts and codes; never a unit key (an author's keys may be
 * derived from their titles), a name, a quote or a gloss.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import type { StructuredCallDeps } from '@/lib/ai/call-structured';
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { promptContentHash } from '@/lib/ai/prompt-hash';
import { ServiceUnavailableError, ValidationError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { CATALOGUE_WORKS, catalogueWorkUnits, WORK_KEY_PATTERN, type DissectedWork } from '@/lib/patterns/input-shape';
import { PATTERN_DOMAINS, type PatternDomain } from '@/lib/patterns/vocabulary';
import { assembleWork, type CandidateGenerator, type CandidateRecordPin, type DissectionCandidate } from '@/lib/patterns/dissect/assemble';
import { DISSECT_CALL_COST_BUDGET_MICRO_USD, UNIT_KEY_MAX, type DissectStop } from '@/lib/patterns/dissect/bounds';
import { dissectCallWorstCase, dissectPieceWorstCase } from '@/lib/patterns/dissect/cost';
import { emptyRegistry, nameSlugEntityKeys, NO_ENTITY_LOOKUP, opaqueEntityKeys, seedRegistry, type EntityKeyMinter, type EntityLookup, type EntityRegistry, type SeedEntity } from '@/lib/patterns/dissect/identity';
import { defaultDissector } from '@/lib/patterns/dissect/model-seam';
import { PATTERN_DISSECT_PROMPTS } from '@/lib/patterns/dissect/prompt';
import { dissectUnitWith, type DissectUnitInput, type UnitResult } from '@/lib/patterns/dissect/run';
import { dissectOutputSchemaFor } from '@/lib/patterns/dissect/schema';
import { positionsForWork, type DissectUnitText } from '@/lib/patterns/dissect/unit-text';
import type { FactExtractor } from '@/lib/sources/extractor';
import { chargeModelCalls } from '@/lib/security/model-call-rate-limit';
import { defaultSleep, waitForModelRate } from './bible-facts';
import { modelUnavailableReason } from './model-calls';

/** What the evaluation record gate said for a domain (D11): mounted, with the record it mounted (D54), or why not. */
export type DissectGateVerdict = { readonly mounted: true; readonly record: CandidateRecordPin } | { readonly mounted: false; readonly reason: string; readonly detail: string };

export interface PatternDissectionDeps {
    /** D11: the domain's evaluation record gate, in the run's mode. REQUIRED, so no caller can leave it out. */
    readonly gate: (domain: PatternDomain) => DissectGateVerdict;
    /** A dissector to read with (a test's, the structural one); the deployment's model when left out. */
    readonly dissector?: FactExtractor;
    /** The deployment's dissector's call seam (a test's fetch). */
    readonly call?: Pick<StructuredCallDeps, 'fetch' | 'timeoutMs'>;
    readonly charge?: (workspaceId: string, calls: number) => void;
    readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    readonly signal?: AbortSignal;
    /**
     * The model the worst cases are priced at, for a handed-in dissector only (a test's, the structural one): the
     * deployment's dissector calls its tier's model, so it is priced at that, and a model given beside it is refused
     * (DISSECT_MODEL_NEEDS_DISSECTOR, rule 9). The tier's when left out.
     */
    readonly model?: string;
}

/** One unit of a work, to dissect from a registry as it stands. */
export interface DissectUnitRequest {
    readonly domain: PatternDomain;
    readonly work: DissectedWork;
    readonly unit: DissectUnitText;
    readonly unitIndex: number;
    readonly registry: EntityRegistry;
    readonly lookup?: EntityLookup;
    readonly narratorKey?: string | null;
    readonly bookId: string | null;
}

/** A whole work to dissect, unit by unit, into a candidate. */
export interface DissectWorkRequest {
    readonly domain: PatternDomain;
    readonly work: DissectedWork;
    /** The work's whole unit population, in order (a catalogue work's own, `catalogueWorkUnits`). */
    readonly workUnits: readonly string[];
    /** The units to read, in the work's order. */
    readonly units: readonly DissectUnitText[];
    readonly lookup?: EntityLookup;
    readonly seed?: readonly SeedEntity[];
    /** The work's first-person narrator (D90): a seed entity's key, or none. */
    readonly narratorKey?: string | null;
    readonly bookId: string | null;
    /** Who makes the candidate: the deployment's dissector is a model's (its Evals run id), a handed-in one says its own. */
    readonly generator: CandidateGenerator;
}

const invalid = (reason: string, extra: Record<string, unknown> = {}) => new ValidationError('The dissection request is not one this step reads.', { reason, ...extra });

function isDomain(value: unknown): value is PatternDomain {
    return typeof value === 'string' && (PATTERN_DOMAINS as readonly string[]).includes(value);
}

function isWork(value: unknown): value is DissectedWork {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    if (keys.length !== 1) return false;
    const record = value as Record<string, unknown>;
    if (keys[0] === 'own') return record.own === true;
    return keys[0] === 'catalogue' && typeof record.catalogue === 'string' && (CATALOGUE_WORKS as readonly string[]).includes(record.catalogue);
}

const goodUnitKey = (key: unknown): key is string => typeof key === 'string' && key.length <= UNIT_KEY_MAX && WORK_KEY_PATTERN.test(key);

/** A work's minter (rule 4): opaque keys for an author's own work, name slugs for a public-domain catalogue work. */
function minterOf(work: DissectedWork): EntityKeyMinter {
    return 'own' in work ? opaqueEntityKeys : nameSlugEntityKeys;
}

/** Steps 2 and 3 of the header, before anything is sent: availability (the deployment's dissector only), then the gate. */
function preflight(domain: PatternDomain, deps: PatternDissectionDeps): CandidateRecordPin {
    // Rule 9: the per-call budget is priced at the model the call is made with. The deployment's dissector always calls
    // its tier's model (2.1's `resolveCall`), so a price model beside it would price calls at the wrong rates.
    if (deps.model !== undefined && deps.dissector === undefined) throw new Error('DISSECT_MODEL_NEEDS_DISSECTOR');
    if (deps.dissector === undefined) {
        const unavailable = modelUnavailableReason();
        if (unavailable !== null) throw new ServiceUnavailableError('No model call can be made in this deployment.', { reason: 'AI_UNAVAILABLE', unavailable });
    }
    const verdict = deps.gate(domain);
    if (!verdict.mounted) throw new ServiceUnavailableError('Reading a work for story patterns is not available in this deployment yet.', { reason: 'PATTERN_DISSECT_NOT_EVALUATED', gate: verdict.reason, detail: verdict.detail });
    return verdict.record;
}

/** One unit through the pure run, with the usecase's pricing, model-call minute and abort signal. */
async function runUnit(ctx: WorkspaceRequestContext, dissector: FactExtractor, input: DissectUnitInput, registry: EntityRegistry, deps: PatternDissectionDeps): Promise<{ result: UnitResult; stopped: DissectStop | null }> {
    const charge = deps.charge ?? chargeModelCalls;
    const sleep = deps.sleep ?? defaultSleep;
    const out = await dissectUnitWith(dissector, input, registry, {
        worstForPiece: (pieceText, blockBytes) => dissectPieceWorstCase(input.domain, pieceText, blockBytes, deps.model),
        worstForBlocks: (blocks: readonly AuthorDataBlock[]) => dissectCallWorstCase(input.domain, blocks, deps.model),
        budgetMicroUsd: DISSECT_CALL_COST_BUDGET_MICRO_USD,
        signal: deps.signal,
        beforeCall: async () => ((await waitForModelRate(ctx, charge, sleep, deps.signal)) ? null : deps.signal?.aborted ? 'ABORTED' : 'MODEL_RATE_LIMITED'),
    });
    const r = out.result.report;
    logger.info('patterns.dissect.unit', { component: 'patterns', unit: r.index, state: r.state, reason: r.reason, calls: r.calls.length, kept: r.kept, refusals: r.refusals });
    if (out.stopped !== null) logger.info('patterns.dissect.stopped', { component: 'patterns', reason: out.stopped, unit: r.index });
    return out;
}

/** One unit, from the registry as it stands: the header's checks, then its calls. */
export async function dissectUnit(ctx: WorkspaceRequestContext, request: DissectUnitRequest, deps: PatternDissectionDeps): Promise<{ readonly result: UnitResult; readonly stopped: DissectStop | null }> {
    await assertPermission(ctx, 'workspace.manage');
    if (!isDomain(request.domain)) throw invalid('UNKNOWN_DOMAIN');
    if (!isWork(request.work)) throw invalid('UNKNOWN_WORK');
    if (!goodUnitKey(request.unit.key)) throw invalid('BAD_UNIT_KEY');
    const narratorKey = request.narratorKey ?? null;
    if (narratorKey !== null && !request.registry.entities.some((e) => e.key === narratorKey && e.origin === 'SEEDED')) throw invalid('NARRATOR_NOT_SEEDED');
    preflight(request.domain, deps);
    const dissector = deps.dissector ?? defaultDissector(ctx, request.domain, deps.call);
    const input: DissectUnitInput = {
        domain: request.domain,
        unit: request.unit,
        unitIndex: request.unitIndex,
        positions: positionsForWork(request.work),
        lookup: request.lookup ?? NO_ENTITY_LOOKUP,
        mint: minterOf(request.work),
        narratorKey,
        bookId: request.bookId,
    };
    return runUnit(ctx, dissector, input, request.registry, deps);
}

/** The request's own shape (the header's step 1), and the registry it seeds. */
function checkWorkRequest(request: DissectWorkRequest, defaultDissectorUsed: boolean, lookup: EntityLookup): EntityRegistry {
    if (!isDomain(request.domain)) throw invalid('UNKNOWN_DOMAIN');
    if (!isWork(request.work)) throw invalid('UNKNOWN_WORK');
    if (!request.workUnits.every(goodUnitKey) || !request.units.every((u) => goodUnitKey(u.key))) throw invalid('BAD_UNIT_KEY');
    if ('catalogue' in request.work) {
        const real = catalogueWorkUnits(request.work.catalogue);
        if (request.workUnits.length !== real.length || request.workUnits.some((u, i) => u !== real[i])) throw invalid('WORK_UNITS_MISMATCH');
    }
    const order = new Map<string, number>();
    request.workUnits.forEach((u, i) => {
        if (order.has(u)) throw invalid('DUPLICATE_UNIT');
        order.set(u, i);
    });
    const seen = new Set<string>();
    let last = -1;
    for (const u of request.units) {
        if (seen.has(u.key)) throw invalid('DUPLICATE_UNIT');
        seen.add(u.key);
        const at = order.get(u.key);
        if (at === undefined) throw invalid('UNIT_NOT_IN_WORK');
        if (at < last) throw invalid('UNITS_OUT_OF_ORDER');
        last = at;
    }
    const g = request.generator;
    if (typeof g !== 'object' || g === null || (g.kind !== 'model' && g.kind !== 'structural') || typeof g.id !== 'string' || g.id.length === 0 || g.id.length > 128) throw invalid('BAD_GENERATOR');
    if (defaultDissectorUsed && g.kind !== 'model') throw invalid('GENERATOR_MISMATCH');
    let registry: EntityRegistry;
    try {
        registry = request.seed === undefined ? emptyRegistry() : seedRegistry(request.seed, lookup);
    } catch (err) {
        throw invalid('BAD_SEED', { seed: err instanceof Error ? err.message : 'DISSECT_SEED_INVALID' });
    }
    const narratorKey = request.narratorKey ?? null;
    if (narratorKey !== null && !registry.entities.some((e) => e.key === narratorKey && e.origin === 'SEEDED')) throw invalid('NARRATOR_NOT_SEEDED');
    return registry;
}

/**
 * A whole work, unit by unit, into its candidate: the header's checks, then each unit's calls with ONE registry
 * threaded across the work, so an entity a unit declared is shown to the units after it. A stop ends the run at its
 * unit; the candidate is assembled from the units read, and names the stop.
 */
export async function dissectWork(ctx: WorkspaceRequestContext, request: DissectWorkRequest, deps: PatternDissectionDeps): Promise<{ readonly candidate: DissectionCandidate; readonly stopped: DissectStop | null }> {
    await assertPermission(ctx, 'workspace.manage');
    const lookup = request.lookup ?? NO_ENTITY_LOOKUP;
    let registry = checkWorkRequest(request, deps.dissector === undefined, lookup);
    const record = preflight(request.domain, deps);
    const dissector = deps.dissector ?? defaultDissector(ctx, request.domain, deps.call);
    const positions = positionsForWork(request.work);
    const mint = minterOf(request.work);
    const order = new Map(request.workUnits.map((u, i) => [u, i] as const));
    const results: UnitResult[] = [];
    let stopped: { reason: DissectStop; unit: string } | null = null;
    for (const unit of request.units) {
        const input: DissectUnitInput = { domain: request.domain, unit, unitIndex: order.get(unit.key)!, positions, lookup, mint, narratorKey: request.narratorKey ?? null, bookId: request.bookId };
        const out = await runUnit(ctx, dissector, input, registry, deps);
        results.push(out.result);
        registry = out.result.registry;
        if (out.stopped !== null) {
            stopped = { reason: out.stopped, unit: unit.key };
            break;
        }
    }
    const template = PATTERN_DISSECT_PROMPTS[request.domain];
    const assembled = assembleWork({
        domain: request.domain,
        work: request.work,
        workUnits: request.workUnits,
        units: results,
        registry,
        stopped,
        prompt: { id: template.id, version: template.version, contentHash: promptContentHash(template, dissectOutputSchemaFor(request.domain)) },
        record,
        generator: request.generator,
    });
    if (!assembled.ok) {
        logger.error('patterns.dissect.assembly_refused', { component: 'patterns', problems: assembled.problems.map((p) => p.code) });
        throw new Error('DISSECT_ASSEMBLY_REFUSED');
    }
    return { candidate: assembled.candidate, stopped: stopped?.reason ?? null };
}
