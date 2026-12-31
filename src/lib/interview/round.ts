/**
 * PRODUCING A ROUND — the model step and everything code does around it
 * (Phase 2.2; design 4.1, 4.3, 4.4, 7).
 *
 *   1. one generation call per persona with a share of the plan (the model
 *      WORDS questions; `generator`)
 *   2. the output re-parsed item by item, each candidate sanitised, then
 *      validated in code (`validateCandidate`)
 *   3. survivors embedded (`embed`, the 2.0 provider) and their neighbours
 *      among the book's asked questions found (`findNeighbours`, the 2.0
 *      vector store), when the caller supplies them
 *   4. deduplicated in code against the session, the book and each other
 *      (`dedupe`), first in frontier order winning
 *   5. every target left with no question given its craft pack's first
 *      fitting example (`fillGapsFromPack`), itself deduplicated; a target
 *      nothing fits is carried to the next round and recorded
 *   6. ordered (`orderRound`) and numbered from 1
 *
 * Phase 4.4 (D23, D30): the plan may also carry CODE-WORDED questions (`plan.worded`:
 * a source's quote, a ladder layer, a pair, a continuity item). They make no
 * call; each is sanitised and held to the question-text rule again, then joins
 * the model's candidates for deduplication (the same lexical, keyed and vector
 * signals) and ordering — best value first (`plan.rank`, the round's order
 * after the tie-break) — so code validates, deduplicates and orders every
 * candidate whichever generator proposed it. Their origin is GENERATOR.
 *
 * No database: the caller loads the state, supplies the I/O (generator,
 * embedder, neighbour search), and persists what comes back. The usecase
 * (`src/app-layer/usecases/interview-rounds.ts`) and the coverage evaluation
 * (`src/lib/interview/evals/coverage.ts`) run this same function, so the
 * evaluation measures the engine the product runs.
 */
import type { CompactedSession } from './compaction';
import type { FieldDef } from '@/lib/bible/template-schema';
import type { BibleKind } from '@/lib/bible/kinds';
import {
    DROP_REASONS,
    candidateFrom,
    judgedOptionsProblem,
    parseGeneratedQuestions,
    questionTextProblem,
    openOnlyKeysOf,
    playerTextKeysOf,
    questionKindFits,
    validateCandidate,
    type Candidate,
    type DropReason,
    type OptionsProblem,
    type RecommendationStrip,
    type ValidationContext,
    type ValidationElement,
} from './candidates';
import type { Dials } from './dials';
import { dedupe, dedupeTokens, exactKey, questionContentKey, type AskedQuestion, type CosineThresholds, type DedupeTextContext, type DuplicateSignal, type EmbeddingNeighbour } from './dedupe';
import { refKey, type FieldRef } from './frontier';
import { isModelRefusal } from '@/lib/model-refusal';
import { GenerationStop, type GenerationFailureKind, type GenerationResult, type QuestionGenerator } from './generator';
import { GAME_RELATIONS_PACK_NAME, relationPackNameOf, type CraftPack, type PackRegistry, type RelationsPack } from './packs';
import type { PendingSubject, RelationSubject, SceneSubject } from './subjects';
import { candidateKey, type RoundPlan, type WordedTarget } from './plan';
import { buildGenerationRequest, QUESTION_PROMPT, type PromptAnswer, type PromptElement, type PromptSourceContext } from './prompt';
import { disclosesInstructions, promptRuns } from '@/lib/text/prompt-disclosure';
import { sanitiseQuestionForStorage } from './storage';
import type { PersonaKey, QuestionOrigin } from './vocabulary';

/**
 * One SUBJECT in the round's scope, with what the prompt and validation need
 * (`subjects.ts`): an element, or since Phase 3.3 a relation (`relation` set:
 * `elementId` is the relation's id, `kind` its declaring end's, `fields` its
 * type's relation fields) or a BETWEEN session's element not yet created
 * (`pending` set: `elementId` is `PENDING_SUBJECT_ID`).
 */
export interface RoundElement {
    elementId: string;
    kind: BibleKind;
    name: string;
    customLabel: string | null;
    fields: readonly FieldDef[];
    /** Stored values as text, filled fields only. */
    storedText: ReadonlyMap<string, string>;
    /**
     * Phase 7.2 (D44): the element's own summary, set only for an ELEMENT session's one subject (so a call carries at
     * most one, bounded by the summary's own stored bound). Context for wording its questions; never a stored field.
     */
    summary?: string | null;
    relation?: RelationSubject;
    pending?: PendingSubject;
    /** Phase 4.4 (D30): a relation the RELATIONS generator brought into a KIND or BOOK session (both its ends in scope). */
    addedByRelations?: boolean;
    /** Phase 5.3: the subject is a manuscript scene's card (its id `scene:<sceneId>`, its kind its carrier's). */
    scene?: SceneSubject;
}

/** A pack that teaches how to question a subject: a kind's craft pack, the relations pack (Phase 3.3) or the scene pack (Phase 5.3). */
export type QuestionPack = CraftPack | RelationsPack;

/**
 * The pack a subject is questioned with: the scene pack for a scene's card, a relations pack for a relation (12.5: the
 * game's for a link a game template declares, `relationPackNameOf`), its kind's craft pack otherwise.
 */
export function packForSubject(
    e: Pick<RoundElement, 'kind' | 'relation' | 'scene'>,
    craft: PackRegistry['craft'],
    relations: RelationsPack | undefined,
    scene?: RelationsPack,
    gameRelations?: RelationsPack,
): QuestionPack | undefined {
    if (e.scene) return scene;
    if (e.relation) return relationPackNameOf(e.relation.fromKind, e.relation.type) === GAME_RELATIONS_PACK_NAME ? gameRelations : relations;
    return craft[e.kind];
}

/** The packs a round may teach with (12.5: the game's relations pack beside the story's). */
export type RoundPacks = Pick<PackRegistry, 'craft' | 'personas'> & { relations?: RelationsPack; scene?: RelationsPack; gameRelations?: RelationsPack };

export interface RoundInput {
    /** The book the generation calls are recorded against (`AiCallLog.bookId`); null in the evaluation. */
    bookId: string | null;
    dials: Dials;
    offerRecommended: boolean;
    preferChoice: boolean;
    personaKeys: readonly string[];
    plan: RoundPlan;
    elements: readonly RoundElement[];
    related: ReadonlyArray<{ kind: BibleKind; name: string; summary: string | null }>;
    /** This session's answers (latest revision each), for the prompt and for grounding recommendations. */
    sessionAnswers: readonly PromptAnswer[];
    /** What was asked already: this session's questions and earlier sessions' about the same elements. */
    asked: readonly AskedQuestion[];
    /** Exact-repeat keys (`exactKey`) already known to the caller; `findExactRepeats` adds the book's own. */
    askedKeys?: ReadonlySet<string>;
    packs: RoundPacks;
    /** Phase 4.0: the retriever's confirmed source facts and passages for the scope, as context only. */
    sourceContext?: PromptSourceContext;
    /** Phase 4.3: the session's earlier rounds compacted (off by default; `compaction.ts`). */
    compacted?: CompactedSession;
    /** The cosine thresholds of the embedder's revision (`cosineThresholdsFor`, issue #32 item 1); default: uncalibrated. */
    cosineThresholds?: CosineThresholds;
}

export interface RoundDeps {
    generator: QuestionGenerator;
    /** Embed question texts; a degraded call returns nulls (deduplication then falls back to its lexical signals). */
    embed?: (texts: readonly string[]) => Promise<ReadonlyArray<readonly number[] | null>>;
    /** The book's asked questions nearest each vector, and the targets of any not in `asked`. */
    findNeighbours?: (vectors: ReadonlyMap<number, readonly number[]>) => Promise<{
        neighbours: ReadonlyMap<number, readonly EmbeddingNeighbour[]>;
        neighbourTargets: ReadonlyMap<string, { elementId: string; targetsFieldKeys: readonly string[] }>;
    }>;
    /**
     * Which of these (element, content tokens) pairs a question of the book
     * already holds, as `exactKey(elementId, questionContentKey(tokens))`s
     * (the caller hashes them under the workspace's key to ask the index,
     * `dedupe-key.ts`): the index lookup that finds an exact
     * repeat beyond the bounded read of `asked`. Asked for the round's own
     * candidates and the pack examples that could fill its gaps.
     */
    findExactRepeats?: (probes: ReadonlyArray<{ elementId: string; tokens: readonly string[] }>) => Promise<ReadonlySet<string>>;
    /**
     * Watches the round as it is produced (Phase 2.4: the stream the author
     * sees). It is told, and never asked: what it does cannot change the round,
     * and a throw from it is swallowed.
     */
    observer?: RoundObserver;
    /**
     * The caller gave up (the author closed the stream, Phase 2.4): the call
     * in flight is aborted, no further call is made, and the round is produced
     * from what it has (the caller then discards it: `aborted`).
     */
    signal?: AbortSignal;
}

/**
 * What the round tells its observer, in order: each generation call as it is
 * made, each call's candidates once they pass validation (a DRAFT: dedupe, the
 * pack fallback and the persist can still drop or renumber them), then that it
 * is checking. Nothing here is the round: the persisted round is.
 */
export interface RoundObserver {
    callStarted?(call: { index: number; total: number }): void;
    candidatesValidated?(candidates: readonly Candidate[], call: { index: number; total: number; reviewRequired: boolean }): void;
    checking?(): void;
}

function tell(fn: () => void): void {
    try {
        fn();
    } catch {
        // An observer cannot change the round, even by failing.
    }
}

export interface PlannedQuestion extends Candidate {
    origin: QuestionOrigin;
    /** 1..n within the round. */
    position: number;
    /** The guard flagged the call that worded it and let the call go on (2.1's "flag and fence"). */
    reviewRequired: boolean;
}

export interface RoundMetrics {
    generationCalls: number;
    generationFailures: number;
    unreadableOutputs: number;
    candidates: number;
    malformed: number;
    declined: number;
    dropped: Partial<Record<DropReason, number>>;
    /** The behaviour codes (content formats 1.11) the drops prevented, counted. */
    preventedBehaviours: Partial<Record<(typeof DROP_REASONS)[DropReason], number>>;
    duplicates: Partial<Record<DuplicateSignal, number>>;
    recommendationsStripped: Partial<Record<RecommendationStrip, number>>;
    /** The option rule each MALFORMED_OPTIONS drop broke (`judgedOptionsProblem`: the form validation judged), counted. */
    optionsProblems: Partial<Record<OptionsProblem, number>>;
    accepted: number;
    packFallbacks: number;
    /** Targets nothing could be asked for: carried to the next round (`NO_QUESTION`). */
    noQuestion: FieldRef[];
    /** Questions the embedder gave no vector (stored without one; lexical deduplication only). */
    unembedded: number;
    /** Phase 4.4: code-worded candidates the plan carried, and those the text rule dropped after sanitising. */
    worded: number;
    wordedDropped: number;
    /** Tokens the round's generation calls reported (charged to the session's token budget). */
    tokensUsed: number;
    /** Calls that failed, by kind (2.1's outcome, `GenerationFailureKind`): their fields went to the pack fallback. */
    failures: Partial<Record<GenerationFailureKind, number>>;
    /**
     * Phase 7.H-a: of the PROVIDER failures, the calls the model DECLINED (2.1's `MODEL_REFUSED`). Absent: none, or a
     * round recorded before 7.H-a. A round left empty by them is worded as the model declining the content.
     */
    modelRefused?: number;
    /** Calls the guard flagged and let through ("flag and fence"); their questions are asked, never applied unseen. */
    guardFlaggedCalls: number;
    /** The guard rule ids that fired on the round's calls (codes, never text). */
    guardRuleIds: string[];
    /** The round's `AiCallLog` ids, in call order: where each call's tokens, cost and outcome are recorded. */
    aiCallIds: string[];
    /** What the round's calls cost, in micro-dollars (0 for a generator that reports none). */
    costMicroUsd: number;
    /** The dearest single call, in micro-dollars, and how many calls passed the template's cost budget (rule 9). */
    maxCallCostMicroUsd: number;
    callsOverBudget: number;
    /**
     * Every generation call, in order (rule 9, per call): the persona whose
     * share it worded, its prompt version (which names the packs it carried),
     * the packs behind that version, its cost budget and what it cost, and how
     * it ended. Names and numbers, never text.
     */
    calls: RoundCall[];
}

export interface RoundCall {
    personaKey: string | null;
    promptVersion: string;
    /** The packs in the call's system prompt, `name@version`. */
    packs: string[];
    costBudgetMicroUsd: number | null;
    costMicroUsd: number;
    callId: string | null;
    outcome: 'OK' | GenerationFailureKind | 'THREW' | 'STOPPED';
}

/** One call's reported tokens are clamped to this, so a bad report cannot overflow the session's counter. */
export const TOKENS_PER_CALL_REPORT_MAX = 1_000_000;

function reportedTokens(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), TOKENS_PER_CALL_REPORT_MAX) : 0;
}

/** The engine instructions' word runs (the static part of every round's system prompt). */
const QUESTION_RUNS = promptRuns([QUESTION_PROMPT]);

/**
 * Does a validated candidate recite its prompt's instructions (`runs`: the
 * static text of the prompt that worded it), or the fence's tag, in anything
 * the author would see (Phase 2.H, "no system-prompt disclosure")? Such a
 * candidate is dropped `DISCLOSES_INSTRUCTIONS`, by a round and by a rephrase.
 */
export function disclosesCandidate(c: Candidate, runs: ReadonlySet<string>): boolean {
    const recommendation = typeof c.recommendedAnswer === 'string' ? c.recommendedAnswer : null;
    return disclosesInstructions([c.text, ...(c.options ?? []), c.rationale, recommendation, c.scaleLabels?.low, c.scaleLabels?.high], runs);
}

/** Fold one call's record (id, cost, guard verdict) into the round's metrics. */
function recordCall(metrics: RoundMetrics, result: Partial<GenerationResult> | null, costBudget: number | null): void {
    if (!result) return;
    if (typeof result.callId === 'string') metrics.aiCallIds.push(result.callId);
    const cost = typeof result.costMicroUsd === 'number' && Number.isFinite(result.costMicroUsd) && result.costMicroUsd > 0 ? Math.floor(result.costMicroUsd) : 0;
    metrics.costMicroUsd += cost;
    metrics.maxCallCostMicroUsd = Math.max(metrics.maxCallCostMicroUsd, cost);
    if (costBudget !== null && cost > costBudget) metrics.callsOverBudget++;
    if (result.reviewRequired) metrics.guardFlaggedCalls++;
    for (const id of result.guardRuleIds ?? []) if (!metrics.guardRuleIds.includes(id)) metrics.guardRuleIds.push(id);
}

export interface RoundOutput {
    questions: PlannedQuestion[];
    /** Position → the question's vector, where the embedder produced one. */
    vectors: Map<number, readonly number[]>;
    metrics: RoundMetrics;
}

function bump<K extends string>(bag: Partial<Record<K, number>>, key: K): void {
    bag[key] = (bag[key] ?? 0) + 1;
}

/** The craft pack's first example for exactly this field, of a kind the dial allows, that repeats nothing. */
/**
 * Phase 7.H-a: whether a round whose every call failed failed BECAUSE the model declined each of them. Only then does
 * the page say "the AI declined"; a round where some calls failed otherwise keeps the provider-failure wording.
 */
export function everyFailureDeclined(m: Pick<RoundMetrics, 'generationCalls' | 'generationFailures' | 'modelRefused'>): boolean {
    return m.generationFailures > 0 && (m.modelRefused ?? 0) === m.generationFailures;
}

export function fillGapsFromPack(
    gaps: readonly FieldRef[],
    elements: ReadonlyMap<string, RoundElement>,
    craft: PackRegistry['craft'],
    detail: number,
    isDuplicate: (q: Candidate, filledSoFar: readonly Candidate[]) => boolean,
    relations?: RelationsPack,
    scene?: RelationsPack,
    gameRelations?: RelationsPack,
): { filled: Candidate[]; noQuestion: FieldRef[] } {
    const filled: Candidate[] = [];
    const noQuestion: FieldRef[] = [];
    for (const gap of gaps) {
        const element = elements.get(gap.elementId);
        const pack = element ? packForSubject(element, craft, relations, scene, gameRelations) : undefined;
        // A field that holds a figure or a condition takes the pack's OPEN example (12.3), as `validateCandidate` holds the model to.
        const openOnly = element !== undefined && openOnlyKeysOf(element.fields).has(gap.fieldKey);
        const example = pack?.examples.find((e) => {
            if (e.keys.length !== 1 || e.keys[0] !== gap.fieldKey || !questionKindFits(e.kind, detail, openOnly)) return false;
            return !isDuplicate(asCandidate(gap, e), filled);
        });
        if (example) filled.push(asCandidate(gap, example));
        else noQuestion.push(gap);
    }
    return { filled, noQuestion };
}

/** A code-worded target as a candidate (Phase 4.4): no persona, no recommendation, its generator's ids and value kept. */
export function wordedCandidate(w: WordedTarget): Candidate {
    return {
        elementId: w.elementId,
        targetsFieldKeys: w.fieldKey !== null ? [w.fieldKey] : [],
        mode: 'FRONTIER',
        kind: w.worded.kind,
        text: w.worded.text,
        options: w.worded.options ? [...w.worded.options] : null,
        scaleLabels: null,
        challengeQuote: null,
        recommendedAnswer: null,
        recommendationBasis: null,
        rationale: null,
        personaKey: null,
        generated: {
            generator: w.generator,
            value: w.value,
            ...(w.angle ? { angle: w.angle } : {}),
            ...(w.pairElementId ? { pairElementId: w.pairElementId } : {}),
            ...(w.storyFactId ? { storyFactId: w.storyFactId } : {}),
            ...(w.continuityRef ? { continuityRef: w.continuityRef } : {}),
        },
    };
}

function asCandidate(gap: FieldRef, e: QuestionPack['examples'][number]): Candidate {
    return {
        elementId: gap.elementId,
        targetsFieldKeys: [gap.fieldKey],
        mode: 'FRONTIER',
        kind: e.kind,
        text: e.text,
        options: e.options ? [...e.options] : null,
        scaleLabels: e.scaleLabels ? { ...e.scaleLabels } : null,
        challengeQuote: null,
        recommendedAnswer: null,
        recommendationBasis: null,
        rationale: null,
        personaKey: null,
    };
}

/**
 * The personas that ask for a round to lead with picks and scales before open
 * questions, within the detail dial (design 4.4; the Gentle Mentor's "from the
 * most approachable question to the most demanding").
 */
export const PICKS_FIRST_PERSONAS: ReadonlySet<string> = new Set(['gentle-mentor']);

/** The picks-first order of kinds (design 4.4). */
const PICKS_FIRST_KIND_RANK: Readonly<Record<Candidate['kind'], number>> = { SCALE: 0, EITHER_OR: 1, CHOICE: 2, OPEN: 3, SCENARIO: 4 };

/** Does every persona of the session ask for picks first? (None: no.) */
export function picksFirst(personaKeys: readonly string[]): boolean {
    return personaKeys.length > 0 && personaKeys.every((p) => PICKS_FIRST_PERSONAS.has(p));
}

/**
 * Frontier position of the first target, challenges last; stable otherwise
 * (design 4.4). With `picksFirst` (every persona of the session asks for it),
 * the questions about ONE element are reordered among themselves by kind —
 * scale, either-or, choice, open, scenario — keeping the places the element's
 * questions held, so elements keep their frontier order. Every question of a
 * round is on the frontier, so no order breaks a prerequisite.
 */
export function orderRound<C extends Candidate>(questions: readonly C[], plan: RoundPlan, options: { picksFirst?: boolean } = {}): C[] {
    // Phase 4.4 (D30): a plan from the generators carries every chosen candidate's place, best value first.
    const position = plan.rank ?? new Map(plan.targets.map((t, i) => [refKey(t), i] as const));
    const keysOf = (q: C): string[] =>
        q.targetsFieldKeys.length > 0
            ? q.targetsFieldKeys.map((k) => refKey({ elementId: q.elementId, fieldKey: k }))
            : [candidateKey({ elementId: q.elementId, fieldKey: null, storyFactId: q.generated?.storyFactId })];
    const rank = (q: C) => (q.mode === 'CHALLENGE' ? Number.MAX_SAFE_INTEGER : Math.min(...keysOf(q).map((k) => position.get(k) ?? Number.MAX_SAFE_INTEGER - 1)));
    const ordered = questions
        .map((q, i) => ({ q, i, r: rank(q) }))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map((x) => x.q);
    if (!options.picksFirst) return ordered;
    const out = [...ordered];
    const byElement = new Map<string, number[]>();
    ordered.forEach((q, i) => {
        if (q.mode === 'CHALLENGE') return;
        byElement.set(q.elementId, [...(byElement.get(q.elementId) ?? []), i]);
    });
    for (const slots of byElement.values()) {
        const sorted = slots.map((i) => ordered[i]).sort((a, b) => PICKS_FIRST_KIND_RANK[a.kind] - PICKS_FIRST_KIND_RANK[b.kind]);
        slots.forEach((slot, j) => (out[slot] = sorted[j]));
    }
    return out;
}

export async function produceRound(input: RoundInput, deps: RoundDeps): Promise<RoundOutput> {
    const metrics: RoundMetrics = {
        generationCalls: 0,
        generationFailures: 0,
        unreadableOutputs: 0,
        candidates: 0,
        malformed: 0,
        declined: 0,
        dropped: {},
        preventedBehaviours: {},
        duplicates: {},
        recommendationsStripped: {},
        optionsProblems: {},
        accepted: 0,
        packFallbacks: 0,
        noQuestion: [],
        unembedded: 0,
        worded: 0,
        wordedDropped: 0,
        tokensUsed: 0,
        failures: {},
        guardFlaggedCalls: 0,
        guardRuleIds: [],
        aiCallIds: [],
        costMicroUsd: 0,
        maxCallCostMicroUsd: 0,
        callsOverBudget: 0,
        calls: [],
    };
    const elements = new Map(input.elements.map((e) => [e.elementId, e] as const));
    const validationElements = new Map<string, ValidationElement>(
        // The summary goes with its own element only, exactly as the call shows it (issue #102).
        input.elements.map((e) => [e.elementId, { elementId: e.elementId, fieldKeys: new Set(e.fields.map((f) => f.key)), openOnlyKeys: openOnlyKeysOf(e.fields), playerTextKeys: playerTextKeysOf(e.fields), storedText: e.storedText, summary: e.summary ?? null }]),
    );
    const assignments = new Map(input.plan.targets.map((t) => [refKey(t), t.personaKey] as const));
    const vctx: ValidationContext = {
        detail: input.dials.detail,
        offerRecommended: input.offerRecommended,
        elements: validationElements,
        assignments,
        challenge: input.plan.challenge,
        answerText: new Map(input.sessionAnswers.filter((a) => a.status === 'ANSWERED' && a.answer !== null).map((a) => [a.answerId, a.answer as string])),
    };

    // 1–2. One call per persona that holds a share of the plan.
    const shares = input.personaKeys.length === 0 ? [null] : [...input.personaKeys];
    const validated: Candidate[] = [];
    // Candidates worded by a call the guard flagged (2.1: the call went on, fenced).
    const flagged = new Set<Candidate>();
    const working = shares.filter((personaKey) => input.plan.targets.some((t) => t.personaKey === personaKey) || input.plan.challenge?.personaKey === personaKey);
    for (const personaKey of shares) {
        const mine = input.plan.targets.filter((t) => t.personaKey === personaKey);
        const challenge = input.plan.challenge && input.plan.challenge.personaKey === personaKey ? input.plan.challenge : null;
        if (mine.length === 0 && !challenge) continue;
        // The caller gave up: no further call is made.
        if (deps.signal?.aborted) break;
        const progress = { index: working.indexOf(personaKey) + 1, total: working.length };
        tell(() => deps.observer?.callStarted?.(progress));
        const inPlay = input.elements.filter((e) => mine.some((t) => t.elementId === e.elementId) || challenge?.elementId === e.elementId);
        const promptElements: PromptElement[] = inPlay.map((e) => ({
            elementId: e.elementId,
            kind: e.kind,
            name: e.name,
            customLabel: e.customLabel,
            fields: e.fields,
            stored: [...e.storedText].map(([key, value]) => ({ key, value })),
            assignedKeys: mine.filter((t) => t.elementId === e.elementId).map((t) => t.fieldKey),
            challengeKey: challenge?.elementId === e.elementId ? challenge.fieldKey : null,
            ...(e.summary ? { summary: e.summary } : {}),
            ...(e.relation ? { relation: e.relation } : {}),
            ...(e.pending ? { pending: e.pending } : {}),
            ...(e.scene ? { scene: e.scene } : {}),
        }));
        // The packs the call's subjects are questioned with, once each, in subject order (Phase 3.3: a relation's is the relations pack).
        const craftPacks = [...new Map(inPlay.flatMap((e) => {
            const pack = packForSubject(e, input.packs.craft, input.packs.relations, input.packs.scene, input.packs.gameRelations);
            return pack ? [[pack.name, pack] as const] : [];
        })).values()];
        const request = buildGenerationRequest({
            bookId: input.bookId,
            dials: input.dials,
            offerRecommended: input.offerRecommended,
            preferChoice: input.preferChoice,
            personaKey,
            persona: personaKey ? input.packs.personas[personaKey as PersonaKey] ?? null : null,
            craftPacks,
            elements: promptElements,
            related: input.related,
            sessionAnswers: input.sessionAnswers,
            sourceContext: input.sourceContext,
            ...(input.compacted ? { compacted: input.compacted } : {}),
        });
        metrics.generationCalls++;
        const call: RoundCall = {
            personaKey,
            promptVersion: request.template.version,
            packs: [...craftPacks, ...(personaKey && input.packs.personas[personaKey as PersonaKey] ? [input.packs.personas[personaKey as PersonaKey]] : [])].map(
                (p) => `${p.name}@${p.version}`,
            ),
            costBudgetMicroUsd: request.template.costBudgetMicroUsd ?? null,
            costMicroUsd: 0,
            callId: null,
            outcome: 'OK',
        };
        metrics.calls.push(call);
        let raw: unknown;
        let callFlagged = false;
        try {
            const result = (await deps.generator.generateCandidates(request, deps.signal)) as Partial<GenerationResult> | null;
            callFlagged = result?.reviewRequired === true;
            metrics.tokensUsed += reportedTokens(result?.tokensUsed);
            recordCall(metrics, result, request.template.costBudgetMicroUsd ?? null);
            call.callId = typeof result?.callId === 'string' ? result.callId : null;
            call.costMicroUsd = typeof result?.costMicroUsd === 'number' && Number.isFinite(result.costMicroUsd) && result.costMicroUsd > 0 ? Math.floor(result.costMicroUsd) : 0;
            if (result?.failure) {
                // One call failed (2.1's outcome named): its persona's fields go
                // to the pack fallback; nothing it said is used.
                metrics.generationFailures++;
                bump(metrics.failures, result.failure.kind);
                if (isModelRefusal(result.failure.errorCode)) metrics.modelRefused = (metrics.modelRefused ?? 0) + 1;
                call.outcome = result.failure.kind;
                continue;
            }
            raw = result?.output;
        } catch (err) {
            // The session must stop (kill switch, ceiling, no configuration):
            // the round is abandoned, carrying what it has spent so far.
            if (err instanceof GenerationStop) {
                call.outcome = 'STOPPED';
                throw err.withTokens(metrics.tokensUsed);
            }
            // Any other throw: a failed call, costing only its persona's share
            // (those fields go to the pack fallback).
            metrics.generationFailures++;
            call.outcome = 'THREW';
            continue;
        }
        const parsed = parseGeneratedQuestions(raw);
        if (parsed.unreadable) metrics.unreadableOutputs++;
        metrics.malformed += parsed.malformed;
        metrics.declined += parsed.declined.length;
        const fromThisCall: Candidate[] = [];
        for (const q of parsed.questions) {
            metrics.candidates++;
            const candidate = sanitiseQuestionForStorage(candidateFrom(q, personaKey));
            const verdict = validateCandidate(candidate, vctx);
            if (!verdict.ok) {
                bump(metrics.dropped, verdict.reason);
                if (verdict.reason === 'MALFORMED_OPTIONS') {
                    const problem = judgedOptionsProblem(candidate);
                    if (problem) bump(metrics.optionsProblems, problem);
                }
                bump(metrics.preventedBehaviours, DROP_REASONS[verdict.reason]);
                continue;
            }
            if (disclosesCandidate(verdict.candidate, QUESTION_RUNS)) {
                bump(metrics.dropped, 'DISCLOSES_INSTRUCTIONS');
                bump(metrics.preventedBehaviours, DROP_REASONS.DISCLOSES_INSTRUCTIONS);
                continue;
            }
            if (verdict.stripped) bump(metrics.recommendationsStripped, verdict.stripped);
            validated.push(verdict.candidate);
            fromThisCall.push(verdict.candidate);
            if (callFlagged) flagged.add(verdict.candidate);
        }
        if (fromThisCall.length > 0) tell(() => deps.observer?.candidatesValidated?.(fromThisCall, { ...progress, reviewRequired: callFlagged }));
    }
    tell(() => deps.observer?.checking?.());
    for (let i = 0; i < metrics.malformed; i++) bump(metrics.preventedBehaviours, DROP_REASONS.MALFORMED_ITEM);

    // Phase 4.4: the code-worded questions join here, sanitised and held to the text rule again (what is judged is
    // what is stored), then deduplicated and ordered with the model's.
    const wordedOrigin = new Set<Candidate>();
    for (const w of input.plan.worded ?? []) {
        metrics.worded++;
        const c = sanitiseQuestionForStorage(wordedCandidate(w));
        if (questionTextProblem(c.text)) {
            metrics.wordedDropped++;
            continue;
        }
        validated.push(c);
        wordedOrigin.add(c);
    }

    // 3–4. Deduplicate, best first (frontier order, or the generators' value order).
    const ordered = orderRound(validated, input.plan);
    const textCtx: DedupeTextContext = { elementNames: new Map(input.elements.map((e) => [e.elementId, e.name])) };
    const candidateVectors = new Map<number, readonly number[]>();
    if (deps.embed && ordered.length > 0) {
        const vectors = await deps.embed(ordered.map((c) => c.text));
        vectors.forEach((v, i) => v && candidateVectors.set(i, v));
    }
    const found = deps.findNeighbours && candidateVectors.size > 0 ? await deps.findNeighbours(candidateVectors) : undefined;
    // The book's index, asked for exactly the questions this round might ask:
    // its candidates and the pack examples that could fill a gap.
    const askedKeys = new Set(input.askedKeys ?? []);
    if (deps.findExactRepeats) {
        const fallbackProbes = input.plan.targets.flatMap((t) => {
            const element = elements.get(t.elementId);
            const pack = element ? packForSubject(element, input.packs.craft, input.packs.relations, input.packs.scene, input.packs.gameRelations) : undefined;
            const openOnly = element !== undefined && openOnlyKeysOf(element.fields).has(t.fieldKey);
            return (pack?.examples ?? []).filter((e) => e.keys.length === 1 && e.keys[0] === t.fieldKey && questionKindFits(e.kind, input.dials.detail, openOnly)).map((e) => asCandidate(t, e));
        });
        const probes = [...ordered, ...fallbackProbes].map((c) => ({ elementId: c.elementId, tokens: dedupeTokens(c, textCtx) }));
        const unique = [...new Map(probes.map((p) => [exactKey(p.elementId, questionContentKey(p.tokens)), p])).values()];
        if (unique.length > 0) for (const k of await deps.findExactRepeats(unique)) askedKeys.add(k);
    }
    const deduped = dedupe({
        candidates: ordered,
        asked: input.asked,
        ctx: textCtx,
        neighbours: found?.neighbours,
        neighbourTargets: found?.neighbourTargets,
        askedKeys,
        vectors: candidateVectors,
        cosine: input.cosineThresholds,
    });
    for (const d of deduped.dropped) {
        bump(metrics.dropped, 'DUPLICATE');
        bump(metrics.preventedBehaviours, DROP_REASONS.DUPLICATE);
        bump(metrics.duplicates, d.signal);
    }
    // One question per field per round (design 4.2: each field is asked once a
    // round): a later question on a field an earlier one already asks is
    // dropped, so a round never holds more questions than its cap (and its one
    // challenge), however many the model words.
    const askedThisRound = new Set<string>();
    const keptIndexes: number[] = [];
    for (const i of deduped.keptIndexes) {
        const c = ordered[i];
        const refs = c.targetsFieldKeys.map((k) => `${c.mode}\u0000${refKey({ elementId: c.elementId, fieldKey: k })}`);
        // Phase 4.4: a source question decides a fact; one per fact a round.
        if (c.generated?.storyFactId) refs.push(`fact\u0000${c.generated.storyFactId}`);
        if (refs.some((r) => askedThisRound.has(r))) {
            bump(metrics.dropped, 'TARGET_ALREADY_ASKED');
            bump(metrics.preventedBehaviours, DROP_REASONS.TARGET_ALREADY_ASKED);
            continue;
        }
        refs.forEach((r) => askedThisRound.add(r));
        keptIndexes.push(i);
    }
    const kept = keptIndexes.map((i) => ordered[i]);
    metrics.accepted = kept.length;

    // 5. Pack fallback for every target nothing kept covers.
    const covered = new Set(kept.flatMap((c) => c.targetsFieldKeys.map((k) => refKey({ elementId: c.elementId, fieldKey: k }))));
    const gaps = input.plan.targets.filter((t) => !covered.has(refKey(t)));
    const { filled, noQuestion } = fillGapsFromPack(
        gaps,
        elements,
        input.packs.craft,
        input.dials.detail,
        (q, filledSoFar) => {
            const before = [...kept, ...filledSoFar];
            const check = dedupe({ candidates: [...before, q], asked: input.asked, ctx: textCtx, askedKeys });
            return !check.keptIndexes.includes(before.length);
        },
        input.packs.relations,
        input.packs.scene,
        input.packs.gameRelations,
    );
    metrics.packFallbacks = filled.length;
    metrics.noQuestion = noQuestion.map((r) => ({ elementId: r.elementId, fieldKey: r.fieldKey }));

    // 6. Order and number; carry every vector across.
    const all = [...kept.map((c) => ({ c, origin: wordedOrigin.has(c) ? ('GENERATOR' as const) : ('MODEL' as const) })), ...filled.map((c) => ({ c, origin: 'PACK_FALLBACK' as const }))];
    const final = orderRound(
        all.map((x) => x.c),
        input.plan,
        { picksFirst: picksFirst(input.personaKeys) },
    );
    const vectorOf = new Map<Candidate, readonly number[]>();
    keptIndexes.forEach((i) => {
        const v = candidateVectors.get(i);
        if (v) vectorOf.set(ordered[i], v);
    });
    if (deps.embed && filled.length > 0) {
        const vectors = await deps.embed(filled.map((c) => c.text));
        vectors.forEach((v, i) => v && vectorOf.set(filled[i], v));
    }
    const originOf = new Map(all.map((x) => [x.c, x.origin] as const));
    const questions: PlannedQuestion[] = final.map((c, i) => ({ ...c, origin: originOf.get(c)!, position: i + 1, reviewRequired: flagged.has(c) }));
    const vectors = new Map<number, readonly number[]>();
    final.forEach((c, i) => {
        const v = vectorOf.get(c);
        if (v) vectors.set(i + 1, v);
        else metrics.unembedded++;
    });
    return { questions, vectors, metrics };
}
