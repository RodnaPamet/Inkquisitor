/**
 * THE PATTERN ENGINE (Phase 8.0, `docs/patterns/ROADMAP.md`): a deterministic logic engine whose specification is
 * Tensor Logic's — Pedro Domingos, *Tensor Logic: The Language of AI*, arXiv:2510.12269 — read as Boolean tensor
 * equations. `docs/tensor-logic.md` maps every mechanic below to the paper's own sentence, or marks it as ours.
 *
 *   H[i…] = step( Σ over the indices not in the head of Π the body atoms )
 *
 * A PROGRAM (`schema.ts`) is strict JSON: input relations of arity ≤ 2 named by stable keys, each CLOSED (the
 * author's own stated structure) or EXTRACTED (a dissection's, carrying its COVERAGE of units); rank relations for the
 * TELLING and STORY orders; frames; and rules whose heads (arity ≤ 4) the program names. `compile` checks it and
 * refuses by code; `evaluate` (synchronous) and `evaluateYielding` (giving the event loop back every
 * TL_YIELD_EVERY_WORK work units) answer every head with TRUE (a witness, and a support), FALSE, NOT_FOUND, UNKNOWN
 * (with reasons) or EMPTY_POPULATION (`results.ts`), under the job's caps or the request path's (`constants.ts`).
 *
 * THE WORK UNIT is one index probe or one emitted tuple, counted exactly (`engine.ts`'s header defines both). Ids are
 * int32, assigned by sorted key inside one evaluation only; every output is named by stable keys and sorted. There is
 * no clock, no random number, no parallel reduction and no transcendental function in any decision, and no import
 * but Zod: the module is client-safe, though no page loads it on first paint.
 *
 * `TENSOR_LOGIC_VERSION` is recorded on whatever stores a result; a test pins this module's import closure's hash
 * to it. The reference evaluator (the exhaustive einsum, the oracle) lives in `reference.ts` and is imported by tests
 * directly, never through here. The product's own wording never names this engine.
 */
export { compile, type CompileRefusal, type CompileResult, type RefusalCode } from './compile';
export type { CompiledProgram } from './compiled';
export {
    ProgramSchema,
    RuleSchema,
    BodyItemSchema,
    type Program,
    type Rule,
    type BodyItem,
    type InnerItem,
    type Term,
    type OrderName,
    type InputDecl,
    type RankDecl,
    type RelationStatus,
} from './schema';
export type { Coverage, EvaluationInput, RankData, RelationData, UnitState } from './load';
export { evaluate, evaluateYielding, furtherWitnesses, furtherWitnessesYielding, type EvaluateOptions, type FurtherWitnesses, type YieldingOptions, type YieldPhase } from './engine';
export {
    answer,
    holds,
    type Absent,
    type Answer,
    type Evaluation,
    type HeadResult,
    type InputReport,
    type Support,
    type TrueTuple,
    type TruncationReason,
    type UnknownReason,
    type UnknownReasonCode,
    type UnknownTuple,
    type Witness,
} from './results';
export * from './constants';
export { TENSOR_LOGIC_VERSION } from './version';
