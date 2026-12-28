/**
 * ONE UNIT, DISSECTED OR REPLAYED (Phase 8.1; rules 2, 6 and 9, D70). Pure but for the dissector it is handed: it
 * imports nothing from the app layer and does not price a call (the worst-case functions are handed in), so the
 * grader's replay, the record gate and the red-team suite load neither the model layer nor the pricing.
 *
 * THE LIVE PATH (`dissectUnitWith`), over any `FactExtractor`:
 *   1. The unit is planned within the per-call budget (`planDissectPieces`, with the entity block's whole byte cap):
 *      pieces, then halved pieces, then a smaller block, else the whole unit refused CALL_OVER_BUDGET and nothing sent.
 *      The read text (up to `DISSECT_UNIT_TEXT_MAX_CHARS`, the cut named) is indexed once (`indexUnit`).
 *   2. The pieces are sent ONE AT A TIME, in order. For each: the entity block is chosen FRESH from the registry as it
 *      stands (so a piece is shown what an earlier piece declared), the call's blocks are built, and its worst case is
 *      held to the budget once more (a piece over it is NOT_SENT, CALL_OVER_BUDGET); then the caller's `beforeCall`
 *      (the usecase's model-call minute) and the abort signal are asked, and only then is the call made.
 *   3. An answer the call READ is judged (`validateDissectCall`) and its entities resolved by code against the
 *      registry (`resolveCallEntities`). A call the guard refused, the model declined, that repeated the prompt or that
 *      failed is passed over and its piece is not read; a declined one is never retried.
 *   4. A STOP (the kill switch, the ceiling, an unavailable model, an abort, the rate minute) ends the unit: nothing
 *      after it is sent, and each piece left is recorded NOT_SENT with the stop.
 *
 * THE RECORDS. Every planned piece leaves one `DissectCallRecord` (its offset and length in the read text, the
 * registry keys it was shown as E1, E2, …, the block's bytes, its outcome and the model's raw answer when READ). The
 * whole-unit refusal leaves one NOT_SENT record over the read text. `replayUnit` turns the records back into the same
 * result with no model: it judges each READ answer against the piece and block the record names, with the registry
 * threaded the same way, so a stored record graded later reaches exactly what the live run kept.
 *
 * THE UNIT'S STATE (`unitStateOf`): a unit of nothing but whitespace (the whole unit, never only its read part) is
 * READ, with nothing in it to miss; one whose every piece was read and nothing cut is READ; one with any read call is
 * CUT (it keeps what those calls kept); one with none read is REFUSED when every call was refused by the guard or
 * repeated the prompt, DECLINED when the model declined every call, nothing being left unsent or cut in either case,
 * and CUT otherwise. Its REASON is the first of `UNIT_REASONS` that applies. Zero kept is a READ of nothing, never more
 * than its coverage says (rule 6).
 *
 * Client-safe: no built-in, nothing logged. The items it returns carry the unit's own text (quotes and glosses).
 */
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { isModelRefusal } from '@/lib/model-refusal';
import type { ExtractResult, FactExtractor } from '@/lib/sources/extractor';
import type { UnitState } from '@/lib/tensor-logic';
import type { MoveCode, PatternDomain, RoleKind, TieCode } from '../vocabulary';
import {
    DISSECT_ALIASES_SHOWN_MAX,
    DISSECT_CALL_COST_BUDGET_MICRO_USD,
    DISSECT_ENTITY_BLOCK_MAX,
    DISSECT_ENTITY_BLOCK_MAX_BYTES,
    DISSECT_ITEM_KINDS,
    DISSECT_PIECE_MAX_CHARS,
    DISSECT_PIECE_MIN_CHARS,
    DISSECT_STOPS,
    DISSECT_UNIT_TEXT_MAX_CHARS,
    SHOWN_TAG_PREFIX,
    type CallOutcome,
    type DissectFlag,
    type DissectItemKind,
    type DissectRefusal,
    type DissectStop,
    type UnitReason,
} from './bounds';
import { planDissectPieces, readLengthOf, type DissectPlan } from './call-plan';
import { selectEntityBlock, type BlockEntity } from './entity-block';
import { resolveCallEntities, type EntityKeyMinter, type EntityLookup, type EntityRegistry } from './identity';
import { dissectBlocks } from './prompt';
import { refTag, validateDissectCall, type DissectRefusalCounts, type Span } from './validate';
import { indexUnit, type DissectUnitText, type PositionScheme, type UnitIndex } from './unit-text';

// ─── Inputs and records ─────────────────────────────────────────────────────────────────────────────────────────────

/** One unit to dissect, and how its work reads it. */
export interface DissectUnitInput {
    readonly domain: PatternDomain;
    readonly unit: DissectUnitText;
    /** The unit's index in the work's units, from 0 (what a log line names, never the key). */
    readonly unitIndex: number;
    readonly positions: PositionScheme;
    readonly lookup: EntityLookup;
    readonly mint: EntityKeyMinter;
    /** The work's first-person narrator, marked by code (D70): a registry key, or none. Never the model's. */
    readonly narratorKey?: string | null;
    /** The book a call is filed under (`AiCallLog.bookId`), or null. */
    readonly bookId: string | null;
}

/** What one entity block's choice cut (the block's own report). */
export interface BlockReport {
    readonly candidates: number;
    readonly named: number;
    readonly cutByCount: boolean;
    readonly cutByBytes: boolean;
    readonly namedLeftOut: number;
}

/** One planned call, as stored: enough to judge its answer again with no model. */
export interface DissectCallRecord {
    /** The piece's offset into the unit's read text, and its length. */
    readonly offset: number;
    readonly length: number;
    /** The registry keys the block showed, in order: the first is E1. Empty when no block was shown. */
    readonly shown: readonly string[];
    /** The block's bytes as the request carried them. */
    readonly blockBytes: number;
    readonly outcome: CallOutcome;
    /** 2.1's error code for a call that failed, CALL_OVER_BUDGET for a piece never sent for its cost, or null. */
    readonly errorCode: string | null;
    /** The stop that ended the unit at this piece, when one did. */
    readonly stop?: DissectStop | null;
    /** The model's raw answer when the call was READ, else null. */
    readonly output: unknown | null;
    readonly tokensUsed: number;
    readonly costMicroUsd: number;
    readonly callIds: readonly string[];
    /** What the block's choice cut, when the live run chose it (a record built by hand leaves it out). */
    readonly block?: BlockReport | null;
}

/** One call, reported: codes, counts and offsets, never a word of the text. */
export interface CallReport {
    readonly offset: number;
    readonly length: number;
    readonly shown: number;
    readonly blockBytes: number;
    readonly block: BlockReport | null;
    readonly outcome: CallOutcome;
    readonly errorCode: string | null;
    readonly stop: DissectStop | null;
    readonly kept: Readonly<Record<DissectItemKind, number>>;
    readonly refusals: DissectRefusalCounts | null;
    readonly labelTerms: Readonly<Record<string, number>>;
    readonly citations: Readonly<Record<string, number>>;
    /** Kept ties whose `at` named no kept occurrence of the call, kept with `at` null (`tieLinksDropped`). */
    readonly tieLinksDropped: number;
    /** Entities minted, and of those the ones minted unresolved (their name met another's). */
    readonly created: number;
    readonly unresolved: number;
    readonly tokensUsed: number;
    readonly costMicroUsd: number;
}

/** One unit, reported: its state and reason, how much was read, each call, and the totals. */
export interface UnitReport {
    readonly unit: string;
    readonly index: number;
    readonly state: UnitState;
    readonly reason: UnitReason | null;
    readonly chars: number;
    readonly readChars: number;
    readonly textCut: boolean;
    readonly calls: readonly CallReport[];
    /** The largest block shown, and what any block's choice cut; null when no call carried a block's report. */
    readonly entityBlock: { readonly candidates: number; readonly named: number; readonly maxShown: number; readonly cutByCount: boolean; readonly cutByBytes: boolean; readonly namedLeftOut: number } | null;
    readonly kept: Readonly<Record<DissectItemKind, number>>;
    readonly refusals: Readonly<Record<DissectItemKind, Readonly<Partial<Record<DissectRefusal, number>>>>>;
    readonly tokensUsed: number;
    readonly costMicroUsd: number;
}

/** A span of the unit's text, with the places its first and last characters stand at in the unit's scheme. */
export interface PlacedSpan extends Span {
    readonly opens: number;
    readonly closes: number;
}

/** What one unit kept, every entity named by its registry key; `call` is the call's index within the unit. */
export interface UnitItems {
    readonly occurrences: readonly { readonly call: number; readonly tag: string; readonly move: MoveCode; readonly args: Readonly<Record<string, string>>; readonly at: PlacedSpan; readonly gloss: string; readonly flags: readonly DissectFlag[] }[];
    /** `at` is the occurrence it is stated at, as `<call>:<O tag>`, or null. */
    readonly ties: readonly { readonly call: number; readonly tie: TieCode; readonly a: string; readonly b: string; readonly at: string | null; readonly span: PlacedSpan; readonly flags: readonly DissectFlag[] }[];
    readonly frames: readonly { readonly call: number; readonly teller: string; readonly listeners: readonly string[]; readonly opens: PlacedSpan | null; readonly closes: PlacedSpan | null; readonly flags: readonly DissectFlag[] }[];
    /** Each pair as `<call>:<O tag>`. */
    readonly storyOrder: readonly { readonly call: number; readonly before: string; readonly after: string; readonly span: PlacedSpan; readonly flags: readonly DissectFlag[] }[];
    /** The entities this unit's calls minted, where each was declared. */
    readonly entitiesDeclared: readonly { readonly key: string; readonly call: number; readonly name: string; readonly kind: RoleKind; readonly unresolved: boolean; readonly at: PlacedSpan }[];
}

export interface UnitResult {
    readonly unit: string;
    readonly index: number;
    readonly report: UnitReport;
    readonly items: UnitItems;
    /** The registry after this unit's calls. */
    readonly registry: EntityRegistry;
    readonly records: readonly DissectCallRecord[];
}

// ─── Outcomes and states ────────────────────────────────────────────────────────────────────────────────────────────

const STOPS: ReadonlySet<string> = new Set(DISSECT_STOPS);

/**
 * A call's result, read: READ; GUARD_REFUSED, MODEL_REFUSED (2.1's MODEL_REFUSED, never retried) or REPEATS_PROMPT,
 * each passing over the piece; FAILED for any other failure; or a STOP (the kill switch, the ceiling, an unavailable
 * model, an abort), which ends the unit. A stopped call is NOT_SENT unless it spent anything, which only a call cut
 * off mid-way does (FAILED, the stop recorded beside it).
 */
export function callOutcomeOf(r: ExtractResult): { readonly outcome: CallOutcome; readonly stop: DissectStop | null } {
    if (r.ok) return { outcome: 'READ', stop: null };
    switch (r.failure) {
        case 'KILL_SWITCH':
        case 'WORKSPACE_CEILING':
        case 'AI_UNAVAILABLE':
        case 'ABORTED': {
            const spent = r.tokensUsed > 0 || r.costMicroUsd > 0 || r.callIds.length > 0;
            return { outcome: spent ? 'FAILED' : 'NOT_SENT', stop: r.failure };
        }
        case 'GUARD_REFUSED':
            return { outcome: 'GUARD_REFUSED', stop: null };
        case 'PROMPT_INVALID':
            return { outcome: r.errorCode === 'REPEATS_PROMPT' ? 'REPEATS_PROMPT' : 'FAILED', stop: null };
        case 'PROVIDER_FAILURE':
            return { outcome: isModelRefusal(r.errorCode) ? 'MODEL_REFUSED' : 'FAILED', stop: null };
        case 'TIMEOUT':
        case 'INVALID_OUTPUT':
            return { outcome: 'FAILED', stop: null };
    }
}

/** What a unit's state rests on beyond its calls. */
export interface UnitFacts {
    /** The unit holds nothing but whitespace. */
    readonly empty: boolean;
    /** Its text was cut at `DISSECT_UNIT_TEXT_MAX_CHARS`. */
    readonly textCut: boolean;
    readonly stopped: boolean;
}

/** A unit's state and reason from its facts and its calls (the header's table). */
export function unitStateOf(facts: UnitFacts, calls: readonly Pick<CallReport, 'outcome' | 'errorCode'>[]): { readonly state: UnitState; readonly reason: UnitReason | null } {
    if (facts.empty) return { state: 'READ', reason: 'EMPTY_TEXT' };
    const any = (o: CallOutcome) => calls.some((c) => c.outcome === o);
    const overBudget = calls.some((c) => c.outcome === 'NOT_SENT' && c.errorCode === 'CALL_OVER_BUDGET');
    const reasons: readonly [UnitReason, boolean][] = [
        ['STOPPED', facts.stopped],
        ['CALL_OVER_BUDGET', overBudget],
        ['TEXT_CUT', facts.textCut],
        ['CALL_FAILED', any('FAILED')],
        ['GUARD_REFUSED', any('GUARD_REFUSED')],
        ['MODEL_REFUSED', any('MODEL_REFUSED')],
        ['REPEATS_PROMPT', any('REPEATS_PROMPT')],
    ];
    const reason = reasons.find(([, applies]) => applies)?.[0] ?? null;
    const read = calls.filter((c) => c.outcome === 'READ').length;
    if (calls.length > 0 && read === calls.length && reason === null) return { state: 'READ', reason };
    if (read > 0) return { state: 'CUT', reason };
    const whole = calls.length > 0 && !facts.stopped && !facts.textCut && !any('NOT_SENT');
    if (whole && calls.every((c) => c.outcome === 'GUARD_REFUSED' || c.outcome === 'REPEATS_PROMPT')) return { state: 'REFUSED', reason };
    if (whole && calls.every((c) => c.outcome === 'MODEL_REFUSED')) return { state: 'DECLINED', reason };
    return { state: 'CUT', reason };
}

// ─── One call, judged and resolved (shared by the live path and the replay) ─────────────────────────────────────────

const NOTHING_KEPT: Readonly<Record<DissectItemKind, number>> = Object.freeze({ entities: 0, occurrences: 0, ties: 0, frames: 0, storyOrder: 0 });

interface UnitAccumulator {
    registry: EntityRegistry;
    readonly calls: CallReport[];
    readonly occurrences: UnitItems['occurrences'][number][];
    readonly ties: UnitItems['ties'][number][];
    readonly frames: UnitItems['frames'][number][];
    readonly storyOrder: UnitItems['storyOrder'][number][];
    readonly entitiesDeclared: UnitItems['entitiesDeclared'][number][];
}

/** The block a record names, rebuilt from the registry: the same lines the live run showed. */
function shownFromRecord(registry: EntityRegistry, keys: readonly string[], lookup: EntityLookup, narratorKey: string | null): BlockEntity[] {
    const byKey = new Map(registry.entities.map((e) => [e.key, e] as const));
    return keys.map((key, i) => {
        const entity = byKey.get(key);
        if (entity === undefined) throw new Error('DISSECT_RECORD_UNKNOWN_ENTITY');
        return {
            tag: `${SHOWN_TAG_PREFIX}${i + 1}`,
            key,
            kind: entity.kind,
            name: entity.name,
            aliases: lookup.aliasesOf(entity.name).slice(0, DISSECT_ALIASES_SHOWN_MAX),
            narrator: key === narratorKey,
        };
    });
}

function placed(index: UnitIndex, span: Span): PlacedSpan {
    return { ...span, opens: index.positionAt(span.start), closes: index.positionAt(span.end - 1) };
}

/** Apply one record: judge a READ answer, resolve its entities, gather its items, and report the call. */
function applyRecord(state: UnitAccumulator, input: DissectUnitInput, index: UnitIndex, record: DissectCallRecord): void {
    const call = state.calls.length;
    const base = {
        offset: record.offset,
        length: record.length,
        shown: record.shown.length,
        blockBytes: record.blockBytes,
        block: record.block ?? null,
        outcome: record.outcome,
        errorCode: record.errorCode,
        stop: record.stop ?? null,
        tokensUsed: record.tokensUsed,
        costMicroUsd: record.costMicroUsd,
    };
    if (record.outcome !== 'READ') {
        state.calls.push({ ...base, kept: NOTHING_KEPT, refusals: null, labelTerms: {}, citations: {}, tieLinksDropped: 0, created: 0, unresolved: 0 });
        return;
    }
    const narratorKey = input.narratorKey ?? null;
    const shown = shownFromRecord(state.registry, record.shown, input.lookup, narratorKey);
    const piece = { text: index.text.slice(record.offset, record.offset + record.length), offset: record.offset };
    const v = validateDissectCall(record.output, { domain: input.domain, piece, unit: index, shown, lookup: input.lookup });
    const boundTags = [
        ...v.occurrences.flatMap((o) => o.slots.map((s) => refTag(s.ref))),
        ...v.ties.flatMap((t) => [refTag(t.a), refTag(t.b)]),
        ...v.frames.flatMap((f) => [refTag(f.teller), ...f.listeners.map(refTag)]),
    ];
    const { registry, resolved } = resolveCallEntities(state.registry, { shown, declared: v.entities, boundTags }, input.lookup, input.mint);
    state.registry = registry;
    const keyOf = (tag: string): string => {
        const key = resolved.refOf.get(tag);
        if (key === undefined) throw new Error('DISSECT_TAG_NOT_RESOLVED');
        return key;
    };
    const unresolved = new Set(resolved.unresolved);
    for (const e of v.entities) {
        const key = keyOf(e.tag);
        state.entitiesDeclared.push({ key, call, name: e.name, kind: e.kind, unresolved: unresolved.has(key), at: placed(index, e.at) });
    }
    for (const o of v.occurrences) {
        const args: Record<string, string> = {};
        for (const s of o.slots) args[s.slot] = keyOf(refTag(s.ref));
        state.occurrences.push({ call, tag: o.tag, move: o.move, args, at: placed(index, o.at), gloss: o.gloss, flags: o.flags });
    }
    for (const t of v.ties) state.ties.push({ call, tie: t.tie, a: keyOf(refTag(t.a)), b: keyOf(refTag(t.b)), at: t.at === null ? null : `${call}:${t.at}`, span: placed(index, t.span), flags: t.flags });
    for (const f of v.frames) {
        state.frames.push({
            call,
            teller: keyOf(refTag(f.teller)),
            listeners: f.listeners.map((l) => keyOf(refTag(l))),
            opens: f.opens === null ? null : placed(index, f.opens),
            closes: f.closes === null ? null : placed(index, f.closes),
            flags: f.flags,
        });
    }
    for (const p of v.storyOrder) state.storyOrder.push({ call, before: `${call}:${p.before}`, after: `${call}:${p.after}`, span: placed(index, p.span), flags: p.flags });
    state.calls.push({
        ...base,
        kept: { entities: v.entities.length, occurrences: v.occurrences.length, ties: v.ties.length, frames: v.frames.length, storyOrder: v.storyOrder.length },
        refusals: v.refusals,
        labelTerms: v.labelTerms,
        citations: v.citations,
        tieLinksDropped: v.tieLinksDropped,
        created: resolved.created.length,
        unresolved: resolved.unresolved.length,
    });
}

/** The read text of a unit, as the planner reads it, and whether it was cut. */
function readTextOf(input: DissectUnitInput): { readonly text: string; readonly textCut: boolean } {
    const readChars = readLengthOf(input.unit.text, DISSECT_UNIT_TEXT_MAX_CHARS, input.positions.kind);
    return { text: input.unit.text.slice(0, readChars), textCut: readChars < input.unit.text.length };
}

function finish(input: DissectUnitInput, state: UnitAccumulator, facts: UnitFacts & { readonly readChars: number }, records: readonly DissectCallRecord[]): UnitResult {
    const { state: unitState, reason } = unitStateOf(facts, state.calls);
    const kept = { ...NOTHING_KEPT } as Record<DissectItemKind, number>;
    const refusals: Record<DissectItemKind, Partial<Record<DissectRefusal, number>>> = { entities: {}, occurrences: {}, ties: {}, frames: {}, storyOrder: {} };
    let tokensUsed = 0;
    let costMicroUsd = 0;
    for (const c of state.calls) {
        tokensUsed += c.tokensUsed;
        costMicroUsd += c.costMicroUsd;
        for (const kind of DISSECT_ITEM_KINDS) {
            kept[kind] += c.kept[kind];
            for (const [code, n] of Object.entries(c.refusals?.[kind] ?? {})) refusals[kind][code as DissectRefusal] = (refusals[kind][code as DissectRefusal] ?? 0) + (n ?? 0);
        }
    }
    const blocks = state.calls.flatMap((c) => (c.block === null ? [] : [{ ...c.block, shown: c.shown }]));
    const entityBlock =
        blocks.length === 0
            ? null
            : {
                  candidates: Math.max(...blocks.map((b) => b.candidates)),
                  named: Math.max(...blocks.map((b) => b.named)),
                  maxShown: Math.max(...blocks.map((b) => b.shown)),
                  cutByCount: blocks.some((b) => b.cutByCount),
                  cutByBytes: blocks.some((b) => b.cutByBytes),
                  namedLeftOut: Math.max(...blocks.map((b) => b.namedLeftOut)),
              };
    const report: UnitReport = {
        unit: input.unit.key,
        index: input.unitIndex,
        state: unitState,
        reason,
        chars: input.unit.text.length,
        readChars: facts.readChars,
        textCut: facts.textCut,
        calls: state.calls,
        entityBlock,
        kept,
        refusals,
        tokensUsed,
        costMicroUsd,
    };
    return {
        unit: input.unit.key,
        index: input.unitIndex,
        report,
        items: { occurrences: state.occurrences, ties: state.ties, frames: state.frames, storyOrder: state.storyOrder, entitiesDeclared: state.entitiesDeclared },
        registry: state.registry,
        records,
    };
}

function freshState(registry: EntityRegistry): UnitAccumulator {
    return { registry, calls: [], occurrences: [], ties: [], frames: [], storyOrder: [], entitiesDeclared: [] };
}

// ─── The live path ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface DissectUnitOptions {
    /** A piece's worst case with a block of at most so many bytes (`dissectPieceWorstCase`, handed in). */
    readonly worstForPiece: (pieceText: string, blockBytes: number) => number;
    /** A call's worst case over its exact blocks (`dissectCallWorstCase`, handed in). */
    readonly worstForBlocks: (blocks: readonly AuthorDataBlock[]) => number;
    readonly budgetMicroUsd?: number;
    /** Asked before each call is sent, after its blocks are built: a stop it names ends the unit (the rate minute). */
    readonly beforeCall?: () => Promise<DissectStop | null>;
    readonly signal?: AbortSignal;
}

/** One unit, dissected live over `dissector` (the header's steps), starting from `registry`. */
export async function dissectUnitWith(dissector: FactExtractor, input: DissectUnitInput, registry: EntityRegistry, opts: DissectUnitOptions): Promise<{ readonly result: UnitResult; readonly stopped: DissectStop | null }> {
    const budget = opts.budgetMicroUsd ?? DISSECT_CALL_COST_BUDGET_MICRO_USD;
    const plan: DissectPlan = planDissectPieces({
        text: input.unit.text,
        positions: input.positions,
        budgetMicroUsd: budget,
        maxChars: DISSECT_PIECE_MAX_CHARS,
        minChars: DISSECT_PIECE_MIN_CHARS,
        textMax: DISSECT_UNIT_TEXT_MAX_CHARS,
        blockBytesMax: DISSECT_ENTITY_BLOCK_MAX_BYTES,
        worst: opts.worstForPiece,
    });
    const { text, textCut } = readTextOf(input);
    const state = freshState(registry);
    const records: DissectCallRecord[] = [];
    const index = indexUnit({ ...input.unit, text }, input.positions);
    const record = (r: DissectCallRecord) => {
        records.push(r);
        applyRecord(state, input, index, r);
    };
    if (!plan.ok && plan.reason === 'EMPTY_TEXT') return { result: finish(input, state, { empty: true, textCut, stopped: false, readChars: text.length }, records), stopped: null };
    if (!plan.ok) {
        record({ offset: 0, length: text.length, shown: [], blockBytes: 0, outcome: 'NOT_SENT', errorCode: 'CALL_OVER_BUDGET', stop: null, output: null, tokensUsed: 0, costMicroUsd: 0, callIds: [], block: null });
        return { result: finish(input, state, { empty: false, textCut, stopped: false, readChars: text.length }, records), stopped: null };
    }
    let stopped: DissectStop | null = null;
    const notSent = (offset: number, length: number, errorCode: string, stop: DissectStop | null) =>
        record({ offset, length, shown: [], blockBytes: 0, outcome: 'NOT_SENT', errorCode, stop, output: null, tokensUsed: 0, costMicroUsd: 0, callIds: [], block: null });
    for (const piece of plan.pieces) {
        if (stopped !== null) {
            notSent(piece.offset, piece.text.length, stopped, null);
            continue;
        }
        const block = selectEntityBlock(state.registry, index, input.lookup, { entries: DISSECT_ENTITY_BLOCK_MAX, bytes: piece.blockBytes }, input.narratorKey ?? null);
        const blocks = dissectBlocks({ pieceText: piece.text, entities: block.text });
        if (opts.worstForBlocks(blocks) > budget) {
            notSent(piece.offset, piece.text.length, 'CALL_OVER_BUDGET', null);
            continue;
        }
        if (opts.signal?.aborted) {
            stopped = 'ABORTED';
            notSent(piece.offset, piece.text.length, stopped, stopped);
            continue;
        }
        const before = opts.beforeCall === undefined ? null : await opts.beforeCall();
        if (before !== null) {
            stopped = before;
            notSent(piece.offset, piece.text.length, stopped, stopped);
            continue;
        }
        const r = await dissector.extract({ data: blocks, bookId: input.bookId }, opts.signal);
        const { outcome, stop } = callOutcomeOf(r);
        if (stop !== null) stopped = stop;
        record({
            offset: piece.offset,
            length: piece.text.length,
            shown: block.entities.map((e) => e.key),
            blockBytes: block.bytes,
            outcome,
            errorCode: r.ok ? null : stop ?? r.errorCode,
            stop,
            output: r.ok ? r.output : null,
            tokensUsed: r.tokensUsed,
            costMicroUsd: r.costMicroUsd,
            callIds: r.callIds,
            block: { candidates: block.candidates, named: block.named, cutByCount: block.cutByCount, cutByBytes: block.cutByBytes, namedLeftOut: block.namedLeftOut },
        });
    }
    return { result: finish(input, state, { empty: false, textCut, stopped: stopped !== null, readChars: text.length }, records), stopped };
}

// ─── The replay ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The grader's path: the unit's stored records turned back into its result, with no model and no pricing. Each READ
 * answer is judged against the piece and the block its record names (the block's keys used as stored, in order), and
 * the registry is threaded through the records as the live run threaded it, so the replay of a live run's records is
 * that run's result. A unit whose records name a stop is STOPPED.
 */
export function replayUnit(input: DissectUnitInput, registry: EntityRegistry, records: readonly DissectCallRecord[]): UnitResult {
    const { text, textCut } = readTextOf(input);
    const state = freshState(registry);
    const index = indexUnit({ ...input.unit, text }, input.positions);
    for (const r of records) applyRecord(state, input, index, r);
    const stopped = records.some((r) => r.stop !== undefined && r.stop !== null && STOPS.has(r.stop));
    return finish(input, state, { empty: input.unit.text.trim() === '', textCut, stopped, readChars: text.length }, records);
}
