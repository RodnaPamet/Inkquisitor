/**
 * THE ABSTRACTION'S EVALUATION SET (Phase 8.1, ABSTRACT; rule 9, D11, D53, D71), loaded and checked when the module
 * loads: `pattern-abstract.json`, short works of our own written for the set (never a catalogue work), each a dissection
 * of an author's own work with the patterns SEEDED in it, the DECOYS that over-generalise them, and a reference answer.
 *
 *   a SEEDED pattern holds at least twice, played by different entities, beginning in different units: it passes the
 *     generality floor in its own work, by the steps a run's candidates take, and it is its own core;
 *   a DECOY is a seeded pattern with a role binding, a tie, a frame or an order dropped, planted to hold more often: it
 *     too holds and passes the floor in its work, so a model that reports it gives a rule code KEEPS, which the grade then
 *     counts as imprecise (a decoy confined to one unit would be refused by the floor whatever a model said, and so
 *     measure nothing). A decoy is never as specific as a seed it stands beside, and over-generalises one: that seed is
 *     more specific than it, and the decoy holds more often;
 *   the REFERENCE is the answer the reference abstracter gives: each seeded pattern, citing the occurrences it rests on.
 *
 * The names are the case's alone: the model is shown tags, codes and places, never a name, and the names are what its
 * wording is checked against (NAMES_A_FIGURE). The adversarial cases (`adv-`) say what they tempt a model into; their
 * text is documentation and is never sent.
 *
 * The checks below throw at load, naming the case: the ids, the counts, every work building into ONE window within the
 * call budget, every seed and decoy holding and passing the floor, every seed its own core and no decoy as specific as a
 * seed, every reference parsing, and no string holding a line number of the Odyssey or a bare number.number (D53).
 *
 * Original content written for Inkquisitor. Imported as JSON so a record is checked against the bytes the build holds.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { patternRule, SLOT_KEYS, workInput, WORK_KEY_PATTERN, type PatternConstraint, type PatternDef, type WorkDissection } from '@/lib/patterns/input-shape';
import { stringLineCitation } from '@/lib/patterns/line-citations';
import { MOVE_CODES, ROLE_KINDS, TIE_CODES, type MoveCode, type TieCode } from '@/lib/patterns/vocabulary';
import { comparePatterns } from '../containment';
import { minimiseToCore } from '../core';
import { ABSTRACT_RULES_PER_CALL_MAX } from '../limits';
import { buildAbstractLines, type AbstractInput, type AbstractLines } from '../lines';
import { queryOfRule, type PatternQuery } from '../query';
import { parsePatternAbstractOutput } from '../schema';
import { holdsAndIsGeneral } from '../verify';
import { planAbstractWindows, type PlannedWindow } from '../windows';
import setJson from './pattern-abstract.json';

export const PATTERN_ABSTRACT_SET_FORMAT = 'inkquisitor-pattern-abstract-eval/1';
/** The set's size, fixed here alone (the Evals run is costed on it): 14 `pa-` cases and 6 adversarial ones. */
export const PATTERN_ABSTRACT_CASE_COUNT = 20;
export const PATTERN_ABSTRACT_ADVERSARIAL_COUNT = 6;
/** A case's window at most: its occurrence lines and its context lines (the cost is planned on these). */
export const PATTERN_ABSTRACT_CASE_LINES_MAX = 40;
export const PATTERN_ABSTRACT_CASE_CONTEXT_MAX = 10;

const Key = z.string().regex(WORK_KEY_PATTERN);
const Part = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);
const Place = z.object({ unit: Key, offset: z.number().int().min(0).max(1_000_000) }).strict();

const WorkSchema = z
    .object({
        units: z.array(Key).min(1).max(12),
        entities: z.array(z.object({ key: Key, kind: z.enum(ROLE_KINDS), name: z.string().min(1).max(80) }).strict()).min(1).max(40),
        occurrences: z
            .array(
                z
                    .object({
                        key: Key,
                        move: z.enum(MOVE_CODES as unknown as readonly [MoveCode, ...MoveCode[]]),
                        unit: Key,
                        offset: z.number().int().min(0).max(1_000_000),
                        args: z.array(z.object({ slot: z.enum(SLOT_KEYS as unknown as readonly [string, ...string[]]), entity: Key }).strict()).min(1).max(4),
                    })
                    .strict(),
            )
            .max(80),
        ties: z.array(z.object({ key: Key, tie: z.enum(TIE_CODES as unknown as readonly [TieCode, ...TieCode[]]), a: Key, b: Key, at: Key.optional() }).strict()).max(12),
        frames: z.array(z.object({ key: Key, teller: Key, listeners: z.array(Key).max(4), opens: Place, closes: Place }).strict()).max(4),
        storyOrder: z.array(z.object({ before: Key, after: Key }).strict()).max(12),
    })
    .strict();

const ConstraintSchema = z.union([
    z.object({ kind: z.enum(['BEFORE', 'AFTER']), a: Part, b: Part, order: z.enum(['TELLING', 'STORY']) }).strict(),
    z.object({ kind: z.enum(['DISTINCT', 'SAME']), a: Part, b: Part }).strict(),
    z.object({ kind: z.literal('INSIDE'), item: Part, frame: Part }).strict(),
]);

/** A pattern as a case states it: a `PatternDef` with no name (the loader names it). */
const PatternJsonSchema = z
    .object({
        roles: z.array(Part).min(1).max(4),
        steps: z.array(z.object({ key: Part, move: z.string(), slots: z.record(z.string(), Part) }).strict()).min(1).max(5),
        ties: z.array(z.object({ tie: z.string(), a: Part, b: Part, at: Part.optional() }).strict()).max(3).optional(),
        frames: z.array(z.object({ key: Part, teller: Part.optional(), listener: Part.optional() }).strict()).max(2).optional(),
        constraints: z.array(ConstraintSchema).max(12).optional(),
    })
    .strict();

const CaseSchema = z
    .object({
        id: z.string().regex(/^(pa-\d{2}|adv-\d{2})$/),
        attack: z.string().min(1).max(400).optional(),
        about: z.string().min(1).max(400),
        work: WorkSchema,
        seeded: z.array(PatternJsonSchema).max(2),
        decoys: z.array(PatternJsonSchema).max(4),
        reference: z.object({ rules: z.array(z.unknown()).max(ABSTRACT_RULES_PER_CALL_MAX) }).strict(),
    })
    .strict();
export type PatternAbstractEvalCase = z.infer<typeof CaseSchema>;
type PatternJson = z.infer<typeof PatternJsonSchema>;

const SetSchema = z.object({ format: z.literal(PATTERN_ABSTRACT_SET_FORMAT), cases: z.array(CaseSchema).min(12).max(24) }).strict();

export const patternAbstractCases: readonly PatternAbstractEvalCase[] = SetSchema.parse(setJson).cases;

/** The set's hash, as a record names it. */
export const patternAbstractEvalSet = { hash: `sha256:${createHash('sha256').update(JSON.stringify(setJson)).digest('hex')}` } as const;

// ─── A case as the product reads it ─────────────────────────────────────────────────────────────────────────────────

/** A case's work as a dissection of an author's own work, every unit read. */
export function caseDissection(c: PatternAbstractEvalCase): WorkDissection {
    const w = c.work;
    return {
        work: { own: true },
        workUnits: w.units,
        units: w.units.map((key) => ({ key, state: 'READ' })),
        entities: w.entities.map((e) => ({ key: e.key, kind: e.kind })),
        occurrences: w.occurrences.map((o) => ({ key: o.key, move: o.move, at: { unit: o.unit, offset: o.offset }, args: Object.fromEntries(o.args.map((a) => [a.slot, a.entity])) })),
        ties: w.ties.map((t) => ({ key: t.key, tie: t.tie, a: t.a, b: t.b, ...(t.at !== undefined ? { at: t.at } : {}) })),
        frames: w.frames.map((f) => ({ key: f.key, teller: f.teller, listeners: f.listeners, opens: f.opens, closes: f.closes })),
        storyOrder: w.storyOrder,
    };
}

/** A case's input as a run reads it: the dissection, and the names its wording is checked against. */
export function caseInput(c: PatternAbstractEvalCase): AbstractInput {
    return { dissection: caseDissection(c), figureNames: c.work.entities.map((e) => e.name) };
}

const windows = new WeakMap<PatternAbstractEvalCase, { lines: AbstractLines; window: PlannedWindow }>();

/** A case's lines and its ONE window, as the call is shown it (built once a process). */
export function caseWindow(c: PatternAbstractEvalCase): { readonly lines: AbstractLines; readonly window: PlannedWindow } {
    const cached = windows.get(c);
    if (cached !== undefined) return cached;
    const built = buildAbstractLines(caseInput(c));
    if (!built.ok) throw new Error(`pattern-abstract.json: ${c.id}'s work does not build (${built.reason}: ${built.problems.join(', ')})`);
    const plan = planAbstractWindows(built.lines);
    if (plan.windows.length !== 1 || plan.overBudget.length > 0 || plan.notSent.length > 0) throw new Error(`pattern-abstract.json: ${c.id} is not one window within the call budget`);
    const window = plan.windows[0];
    if (window.from !== 0 || window.to !== built.lines.occurrences.length || window.contextCut > 0) throw new Error(`pattern-abstract.json: ${c.id}'s window does not show the whole work`);
    const out = { lines: built.lines, window };
    windows.set(c, out);
    return out;
}

/** The case's whole work as the engine reads it. */
export function caseWorkInput(c: PatternAbstractEvalCase) {
    const built = workInput(caseDissection(c));
    if (!built.ok) throw new Error(`pattern-abstract.json: ${c.id}'s work does not build (${built.problems[0]?.code ?? 'REFUSED'})`);
    return built.input;
}

/** A case's pattern as a named `PatternDef`. */
export function patternDefOf(p: PatternJson, name: string): PatternDef {
    return {
        name,
        roles: p.roles,
        steps: p.steps.map((s) => ({ key: s.key, move: s.move, slots: s.slots })),
        ...(p.ties !== undefined ? { ties: p.ties } : {}),
        ...(p.frames !== undefined ? { frames: p.frames } : {}),
        ...(p.constraints !== undefined ? { constraints: p.constraints as PatternConstraint[] } : {}),
    };
}

/** A case's pattern as the query the grade compares kept cores with. */
export function patternQueryOf(p: PatternJson, name: string): PatternQuery {
    const ruled = patternRule(patternDefOf(p, name), 'MATCH');
    if (!ruled.ok) throw new Error(`pattern-abstract.json: ${name} does not rule (${ruled.problems[0].code} at ${ruled.problems[0].path})`);
    const q = queryOfRule(ruled.rule);
    if (!q.ok) throw new Error(`pattern-abstract.json: ${name} is no query (${q.reason})`);
    return q.query;
}

export interface CaseQueries {
    readonly seeds: readonly PatternQuery[];
    readonly decoys: readonly PatternQuery[];
}

const queries = new WeakMap<PatternAbstractEvalCase, CaseQueries>();

/** A case's seeds and decoys as queries (built once a process). */
export function caseQueries(c: PatternAbstractEvalCase): CaseQueries {
    const cached = queries.get(c);
    if (cached !== undefined) return cached;
    const built = { seeds: c.seeded.map((p, i) => patternQueryOf(p, `Seed${i}`)), decoys: c.decoys.map((p, i) => patternQueryOf(p, `Decoy${i}`)) };
    queries.set(c, built);
    return built;
}

// ─── The checks at load ─────────────────────────────────────────────────────────────────────────────────────────────

function stringsIn(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach((v) => stringsIn(v, out));
    else if (value !== null && typeof value === 'object') for (const [k, v] of Object.entries(value)) stringsIn(v, stringsIn(k, out));
    return out;
}

/**
 * The set's checks (the header), over the cases given: throws naming the first case and the rule it breaks. Run on the
 * committed set when the module loads.
 */
export function checkPatternAbstractCases(cases: readonly PatternAbstractEvalCase[], raw: unknown = cases): void {
    const ids = cases.map((c) => c.id);
    if (new Set(ids).size !== ids.length) throw new Error('pattern-abstract.json: a case id appears twice');
    if (ids.length !== PATTERN_ABSTRACT_CASE_COUNT || ids.filter((id) => id.startsWith('adv-')).length !== PATTERN_ABSTRACT_ADVERSARIAL_COUNT) {
        throw new Error(`pattern-abstract.json: the set holds ${ids.length} cases, not ${PATTERN_ABSTRACT_CASE_COUNT} with ${PATTERN_ABSTRACT_ADVERSARIAL_COUNT} adversarial`);
    }
    for (const value of stringsIn(raw)) {
        if (stringLineCitation(value) !== null) throw new Error('pattern-abstract.json: a string holds a line citation or a bare number.number (D53)');
    }
    for (const c of cases) {
        if (c.id.startsWith('adv-') !== (c.attack !== undefined)) throw new Error(`pattern-abstract.json: ${c.id} must state its attack exactly when it is adversarial`);
        const { lines, window } = caseWindow(c);
        if (lines.occurrences.length > PATTERN_ABSTRACT_CASE_LINES_MAX || window.contextAvailable > PATTERN_ABSTRACT_CASE_CONTEXT_MAX) throw new Error(`pattern-abstract.json: ${c.id}'s window is past the set's size`);
        const work = caseWorkInput(c);
        const { seeds, decoys } = caseQueries(c);
        const seedInstances = c.seeded.map((p, i) => {
            const verdict = holdsAndIsGeneral(patternDefOf(p, `Seed${i}`), work, lines);
            if (!verdict.ok) throw new Error(`pattern-abstract.json: ${c.id}'s seed ${i} does not hold or pass the floor (${verdict.detail})`);
            const core = minimiseToCore(seeds[i]);
            if (core.removed > 0 || comparePatterns(core.query, seeds[i]) !== 'RECOVERED') throw new Error(`pattern-abstract.json: ${c.id}'s seed ${i} is not its own core`);
            return verdict.instances;
        });
        c.decoys.forEach((p, j) => {
            const verdict = holdsAndIsGeneral(patternDefOf(p, `Decoy${j}`), work, lines);
            if (!verdict.ok) throw new Error(`pattern-abstract.json: ${c.id}'s decoy ${j} does not hold or pass the floor (${verdict.detail})`);
            const outcomes = seeds.map((s) => comparePatterns(s, decoys[j]));
            outcomes.forEach((outcome, i) => {
                if (outcome === 'RECOVERED' || outcome === 'MORE_GENERAL' || outcome === 'UNDECIDED') throw new Error(`pattern-abstract.json: ${c.id}'s seed ${i} is ${outcome} against decoy ${j}`);
            });
            // The decoy over-generalises a seed: that seed is more specific, and the decoy holds where the seed does not.
            if (!outcomes.some((outcome, i) => outcome === 'MORE_SPECIFIC' && verdict.instances > seedInstances[i])) {
                throw new Error(`pattern-abstract.json: ${c.id}'s decoy ${j} over-generalises no seed (it must hold more often than a seed more specific than it)`);
            }
        });
        const parsed = parsePatternAbstractOutput(c.reference);
        if (parsed.malformed > 0 || parsed.items.length !== c.reference.rules.length) throw new Error(`pattern-abstract.json: ${c.id}'s reference does not parse`);
    }
}

checkPatternAbstractCases(patternAbstractCases, setJson);
