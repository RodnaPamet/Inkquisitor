/**
 * EVERY KEPT CANDIDATE HOLDS IN ITS WHOLE WORK (Phase 8.1, ABSTRACT; rule 2, D52, D64, D71): the engine evaluates each
 * screened candidate over the WHOLE work, at T = 0 (exact atoms, no substitution table), and holds it to three things.
 *
 *   SATISFIED        its core holds (`K<i>`): TRUE, never NOT_FOUND, UNKNOWN or an empty population, each refused as
 *                    NOT_SATISFIED_BY_ITS_WORK with its answer (WORK_FALSE, WORK_NOT_FOUND, WORK_UNKNOWN,
 *                    WORK_EMPTY_POPULATION; hazard 12: neither NOT_FOUND nor UNKNOWN ever passes)
 *   CITED            the pattern as proposed holds with every step played by one of ITS OWN cited occurrences
 *                    (`W<i>`): CITED_NOT_A_WITNESS otherwise. Each `Occ(s, move)` of the rule is replaced by
 *                    `OccCited(s, '<i>:<step>')`, a relation of the occurrences each step cites, while every other
 *                    relation is the whole work's. Restricting the shared `Occ` relation to the union of the citations
 *                    instead would admit a binding in which two steps of one move swap their citations; this does not.
 *   GENERAL          the generality floor (TOO_SPECIFIC): two different role bindings (two TRUE tuples of `K<i>`) whose
 *                    HOME UNITS differ, a tuple's home unit being the unit of its least witness's earliest-told step
 *                    occurrence. The tuples are scanned in order; if every least witness shares one home, up to
 *                    `FLOOR_FURTHER_TUPLES_MAX` tuples are read again for their further witnesses, and the floor holds
 *                    when two different tuples have some home units that differ. ONE_INSTANCE (fewer than two
 *                    tuples) or ONE_UNIT otherwise. A pattern that only describes one episode, one cast or one unit is
 *                    no pattern; an own work of a single unit can never yield one.
 *
 * At most `VERIFY_BATCH_CANDIDATES_MAX` candidates share one program (two heads each, within the engine's equations).
 * Each head has the engine's JOB allowance; a truncated head reads UNKNOWN for itself alone.
 *
 * Two drivers run the same steps (`verifySteps`, a generator of engine requests): `verifyCandidatesSync` (the
 * evaluation's replay) and `verifyCandidates` (a run, giving the event loop back). The engine is used through its public
 * index only, never the reference evaluator.
 *
 * Client-safe: the engine and the input shape.
 */
import {
    compile,
    evaluate,
    evaluateYielding,
    furtherWitnesses,
    furtherWitnessesYielding,
    holds,
    type BodyItem,
    type CompiledProgram,
    type Evaluation,
    type EvaluationInput,
    type FurtherWitnesses,
    type HeadResult,
    type InputDecl,
    type Program,
    type Rule,
    type Witness,
    type YieldingOptions,
} from '@/lib/tensor-logic';
import { patternRule, workInput, workProgram, WORK_RELATIONS, type PatternDef, type WorkDissection } from '@/lib/patterns/input-shape';
import { FLOOR_FURTHER_TUPLES_MAX, VERIFY_BATCH_CANDIDATES_MAX } from './limits';
import type { AbstractLines, OccurrenceLine } from './lines';
import type { ScreenedCandidate } from './validate';

/** The relation of each step's cited occurrences: (occurrence, `<candidate>:<step>`). */
export const OCC_CITED = 'OccCited';
const STEP_PREFIX = 's_';

export type EngineRequest =
    | { readonly kind: 'EVALUATE'; readonly compiled: CompiledProgram; readonly input: EvaluationInput }
    | {
          readonly kind: 'FURTHER';
          readonly compiled: CompiledProgram;
          readonly input: EvaluationInput;
          readonly head: string;
          readonly keys: readonly string[];
          /**
           * The engine work this request is counted at: the batch evaluation's whole work, an upper bound on its own
           * evaluation (a part of the batch's program over the same input). Its search past the evaluation is bounded by
           * the engine's further-witness count.
           */
          readonly charge: number;
      };

/** What verification reads of a candidate: its name, the rule as proposed, its core's rule and each step's citations. */
export type Verifiable = Pick<ScreenedCandidate, 'name' | 'rule' | 'coreRule' | 'citations'>;

/** What verification adds to a candidate it keeps. */
export interface Instances {
    /** TRUE tuples of the core: one per distinct role binding. */
    readonly instances: number;
    /** The count is a lower bound: the head was truncated, or reads something cut. */
    readonly instancesAtLeast: boolean;
    /** The units its instances begin in, at most 16, in the work's order (unit keys). */
    readonly homeUnits: readonly string[];
}

export type VerifiedCandidate = ScreenedCandidate & Instances;

export interface Verification<C extends Verifiable = ScreenedCandidate> {
    readonly kept: readonly (C & Instances)[];
    readonly refused: readonly { readonly name: string; readonly code: 'NOT_SATISFIED_BY_ITS_WORK' | 'TOO_SPECIFIC'; readonly detail: string }[];
    /** Engine work units the requests were counted at (the record replay's budget reads it). */
    readonly engineWork: number;
    /** A shared engine budget ran out before every request was made: nothing is kept. */
    readonly exhausted: boolean;
}

/** An engine-work count several verifications share (the record replay's whole budget). */
export interface EngineBudget {
    remaining: number;
}

const HOME_UNITS_SHOWN = 16;

const renamed = (rule: Rule, name: string): Rule => ({ head: { rel: name, args: rule.head.args }, body: rule.body });

/** The rule with every step read from its own citations: `Occ(s_<step>, move)` becomes `OccCited(s_<step>, '<i>:<step>')`. */
function citedRule(rule: Rule, name: string, index: number): Rule {
    const body: BodyItem[] = rule.body.map((item) => {
        if (item.kind !== 'ATOM' || item.rel !== WORK_RELATIONS.OCC) return item;
        const s = item.args[0];
        if (!('var' in s) || !s.var.startsWith(STEP_PREFIX)) throw new Error('citedRule: an Occ atom over something that is no step');
        return { kind: 'ATOM', rel: OCC_CITED, args: [s, { const: `${index}:${s.var.slice(STEP_PREFIX.length)}` }] };
    });
    return { head: { rel: name, args: rule.head.args }, body };
}

/** The batch's program: the cores and the cited rules, with `OccCited` declared beside the work's own inputs. */
function batchProgram(rules: readonly Rule[]): Program {
    const program = workProgram(rules);
    const decl: InputDecl = { name: OCC_CITED, columns: ['occ', 'citeStep'], kind: 'EXTRACTED' };
    return { ...program, inputs: [...program.inputs, decl].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) };
}

/** The work's input with the batch's citations: complete for what it states, and covering the work's units as `Occ` does. */
function batchInput(work: EvaluationInput, cands: readonly Verifiable[]): EvaluationInput {
    const tuples: string[][] = [];
    cands.forEach((c, j) => {
        for (const [step, keys] of c.citations) for (const key of keys) tuples.push([key, `${j}:${step}`]);
    });
    const occ = work.relations[WORK_RELATIONS.OCC];
    return { ...work, relations: { ...work.relations, [OCC_CITED]: { tuples, ...(occ?.coverage !== undefined ? { coverage: occ.coverage } : {}), ...(occ?.truncated === true ? { truncated: true } : {}) } } };
}

/** A head's tuples are a lower bound when it was truncated, or rests on a relation not read in full. */
function atLeast(h: HeadResult): boolean {
    if (h.truncation !== null || h.unknown.length > 0) return true;
    return h.absent.value === 'UNKNOWN' && h.absent.reasons.some((r) => r.code === 'TRUNCATED' || r.code === 'UNCOVERED_UNIT' || r.code === 'NO_COVERAGE');
}

/** The earliest-told step occurrence of a witness: its line (unit index and offset), or null when it binds no step. */
function homeOf(w: Witness, occByKey: ReadonlyMap<string, OccurrenceLine>): OccurrenceLine | null {
    let best: OccurrenceLine | null = null;
    for (const [variable, key] of w.binding) {
        if (!variable.startsWith(STEP_PREFIX)) continue;
        const line = occByKey.get(key);
        if (line === undefined) continue;
        if (best === null || line.unitIndex < best.unitIndex || (line.unitIndex === best.unitIndex && (line.offset < best.offset || (line.offset === best.offset && line.key < best.key)))) best = line;
    }
    return best;
}

/**
 * The verification steps: each engine request is yielded and its answer sent back. The return value is the verdict.
 * `workInput` is the WHOLE work's input, built once a run; `lines` maps an occurrence key to its unit.
 */
export function* verifySteps<C extends Verifiable>(cands: readonly C[], work: EvaluationInput, lines: AbstractLines): Generator<EngineRequest, Verification<C>, Evaluation | FurtherWitnesses> {
    const occByKey = new Map(lines.occurrences.map((l) => [l.key, l] as const));
    const kept: (C & Instances)[] = [];
    const refused: { name: string; code: 'NOT_SATISFIED_BY_ITS_WORK' | 'TOO_SPECIFIC'; detail: string }[] = [];
    let engineWork = 0;

    for (let start = 0; start < cands.length; start += VERIFY_BATCH_CANDIDATES_MAX) {
        const batch = cands.slice(start, start + VERIFY_BATCH_CANDIDATES_MAX);
        const rules = [...batch.map((c, j) => renamed(c.coreRule, `K${j}`)), ...batch.map((c, j) => citedRule(c.rule, `W${j}`, j))];
        const compiled = compile(batchProgram(rules));
        // Each candidate compiled alone in screening, and a batch is within the engine's bounds: a refusal is a bug.
        if (!compiled.ok) throw new Error(`verifySteps: a batch the engine refused (${compiled.refusals[0]?.code ?? 'REFUSED'})`);
        const input = batchInput(work, batch);
        const evaluation = (yield { kind: 'EVALUATE', compiled: compiled.program, input }) as Evaluation;
        engineWork += evaluation.stats.work;

        for (let j = 0; j < batch.length; j++) {
            const c = batch[j];
            const k = holds(evaluation, `K${j}`);
            if (k.value !== 'TRUE') {
                refused.push({ name: c.name, code: 'NOT_SATISFIED_BY_ITS_WORK', detail: `WORK_${k.value}` });
                continue;
            }
            if (holds(evaluation, `W${j}`).value !== 'TRUE') {
                refused.push({ name: c.name, code: 'NOT_SATISFIED_BY_ITS_WORK', detail: 'CITED_NOT_A_WITNESS' });
                continue;
            }
            const head = evaluation.heads.find((h) => h.name === `K${j}`)!;
            const homes = head.tuples.map((t) => homeOf(t.witness, occByKey));
            const homeUnits = new Set<number>(homes.filter((h): h is OccurrenceLine => h !== null).map((h) => h.unitIndex));

            let general = false;
            if (head.tuples.length >= 2) {
                const first = homes[0]?.unitIndex ?? -1;
                general = homes.some((h) => h !== null && h.unitIndex !== first);
                if (!general) {
                    // Every least witness begins in one unit: read further witnesses of up to the first few tuples.
                    const alone = compile(workProgram([renamed(c.coreRule, `K${j}`)]));
                    if (!alone.ok) throw new Error(`verifySteps: a core the engine refused alone (${alone.refusals[0]?.code ?? 'REFUSED'})`);
                    const sets: Set<number>[] = [];
                    for (const t of head.tuples.slice(0, FLOOR_FURTHER_TUPLES_MAX)) {
                        const further = (yield { kind: 'FURTHER', compiled: alone.program, input: work, head: `K${j}`, keys: t.keys, charge: evaluation.stats.work }) as FurtherWitnesses;
                        engineWork += evaluation.stats.work;
                        const set = new Set<number>();
                        const shown = homeOf(t.witness, occByKey);
                        if (shown !== null) set.add(shown.unitIndex);
                        if (further.status === 'OK') {
                            for (const w of further.witnesses) {
                                const h = homeOf(w, occByKey);
                                if (h !== null) set.add(h.unitIndex);
                            }
                        }
                        for (const u of set) homeUnits.add(u);
                        sets.push(set);
                    }
                    general = sets.some((a, x) => sets.some((b, y) => x !== y && [...a].some((u) => [...b].some((v) => u !== v))));
                }
            }
            if (!general) {
                refused.push({ name: c.name, code: 'TOO_SPECIFIC', detail: head.tuples.length < 2 ? 'ONE_INSTANCE' : 'ONE_UNIT' });
                continue;
            }
            const units = [...homeUnits].sort((a, b) => a - b).slice(0, HOME_UNITS_SHOWN);
            const unitKey = new Map(lines.occurrences.map((l) => [l.unitIndex, l.unit] as const));
            kept.push({ ...c, instances: head.tuples.length, instancesAtLeast: atLeast(head), homeUnits: units.map((u) => unitKey.get(u)!) });
        }
    }
    return { kept, refused, engineWork, exhausted: false };
}

/** What a driver does when a shared engine budget runs out: nothing is kept, and it says so. */
const exhaustedVerification = <C extends Verifiable>(engineWork: number): Verification<C> => ({ kept: [], refused: [], engineWork, exhausted: true });

function chargeOf(req: EngineRequest, res: Evaluation | FurtherWitnesses): number {
    return req.kind === 'EVALUATE' ? (res as Evaluation).stats.work : req.charge;
}

/** The steps driven synchronously, in the JOB mode (the record replay). A shared engine budget stops it when spent. */
export function verifyCandidatesSync<C extends Verifiable>(cands: readonly C[], work: EvaluationInput, lines: AbstractLines, opts: { readonly engineBudget?: EngineBudget } = {}): Verification<C> {
    const gen = verifySteps(cands, work, lines);
    let spent = 0;
    let step = gen.next();
    while (!step.done) {
        if (opts.engineBudget !== undefined && opts.engineBudget.remaining <= 0) {
            gen.return(exhaustedVerification<C>(spent));
            return exhaustedVerification<C>(spent);
        }
        const req = step.value;
        const res = req.kind === 'EVALUATE' ? evaluate(req.compiled, req.input, { mode: 'JOB' }) : furtherWitnesses(req.compiled, req.input, req.head, req.keys, { mode: 'JOB' });
        const charge = chargeOf(req, res);
        spent += charge;
        if (opts.engineBudget !== undefined) opts.engineBudget.remaining -= charge;
        step = gen.next(res);
    }
    if (opts.engineBudget !== undefined && opts.engineBudget.remaining < 0) return exhaustedVerification<C>(spent);
    return step.value;
}

/** The steps driven giving the event loop back (a run). The answer is `verifyCandidatesSync`'s. */
export async function verifyCandidates<C extends Verifiable>(cands: readonly C[], work: EvaluationInput, lines: AbstractLines, opts: YieldingOptions = {}): Promise<Verification<C>> {
    const gen = verifySteps(cands, work, lines);
    const options: YieldingOptions = { ...opts, mode: 'JOB' };
    let step = gen.next();
    while (!step.done) {
        const req = step.value;
        const res = req.kind === 'EVALUATE' ? await evaluateYielding(req.compiled, req.input, options) : await furtherWitnessesYielding(req.compiled, req.input, req.head, req.keys, options);
        step = gen.next(res);
    }
    return step.value;
}

/**
 * Whether a pattern holds in a work and passes the generality floor there, with every occurrence of each step's move
 * cited (so the citation check reads the whole work): the evaluation set's check of a seeded pattern and a decoy, by
 * the very steps a run's candidates take.
 */
export function holdsAndIsGeneral(def: PatternDef, work: EvaluationInput, lines: AbstractLines): { readonly ok: true; readonly instances: number } | { readonly ok: false; readonly detail: string } {
    const ruled = patternRule(def, 'MATCH');
    if (!ruled.ok) return { ok: false, detail: ruled.problems[0].code };
    const citations = new Map<string, readonly string[]>(def.steps.map((s) => [s.key, lines.occurrences.filter((l) => l.move === s.move).map((l) => l.key)] as const));
    if ([...citations.values()].some((keys) => keys.length === 0)) return { ok: false, detail: 'WORK_NOT_FOUND' };
    const v = verifyCandidatesSync([{ name: def.name, rule: ruled.rule, coreRule: ruled.rule, citations }], work, lines);
    if (v.kept.length === 1) return { ok: true, instances: v.kept[0].instances };
    return { ok: false, detail: v.refused[0]?.detail ?? 'REFUSED' };
}

/**
 * The catalogue's floor (8.2): a pattern of the built-in catalogue must hold in BOTH works. TRUE over each whole
 * dissection, or NOT_IN_BOTH_WORKS (a dissection that does not build counts as one it does not hold in).
 */
export function catalogueGeneralityFloor(def: PatternDef, works: readonly [WorkDissection, WorkDissection]): { readonly ok: true } | { readonly ok: false; readonly detail: 'NOT_IN_BOTH_WORKS' } {
    const ruled = patternRule(def, 'MATCH');
    if (!ruled.ok) return { ok: false, detail: 'NOT_IN_BOTH_WORKS' };
    const compiled = compile(workProgram([ruled.rule]));
    if (!compiled.ok) return { ok: false, detail: 'NOT_IN_BOTH_WORKS' };
    for (const w of works) {
        const input = workInput(w);
        if (!input.ok) return { ok: false, detail: 'NOT_IN_BOTH_WORKS' };
        if (holds(evaluate(compiled.program, input.input, { mode: 'JOB' }), def.name).value !== 'TRUE') return { ok: false, detail: 'NOT_IN_BOTH_WORKS' };
    }
    return { ok: true };
}
