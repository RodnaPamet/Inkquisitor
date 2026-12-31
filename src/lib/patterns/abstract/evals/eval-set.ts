/**
 * THE ABSTRACTION'S EVALUATION SET (Phase 8.1, ABSTRACT; rule 9, D11, D53, D91), loaded and checked when the module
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
import { patternRule, SLOT_KEYS, workInput, workProgram, WORK_KEY_PATTERN, type PatternConstraint, type PatternDef, type WorkDissection } from '@/lib/patterns/input-shape';
import { stringLineCitation } from '@/lib/patterns/line-citations';
import { MOVE_CODES, ROLE_KINDS, TIE_CODES, TIES, moveByCode, type MoveCode, type TieCode } from '@/lib/patterns/vocabulary';
import { compile, evaluate } from '@/lib/tensor-logic';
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
/** The set's size, fixed here alone (the Evals run is costed on it): 15 `pa-` cases and 6 adversarial ones. */
export const PATTERN_ABSTRACT_CASE_COUNT = 21;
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

// ─── Every seed states what its instances all show (the prompt's rules) ─────────────────────────────────────────────

/** The role bindings a pattern holds for over a case's whole work, as the seed's roles (each joined by `|`). */
function bindingsOf(def: PatternDef, work: ReturnType<typeof caseWorkInput>, roles: readonly string[]): ReadonlySet<string> | null {
    const ruled = patternRule(def, 'MATCH');
    if (!ruled.ok) return null;
    const compiled = compile(workProgram([ruled.rule]));
    if (!compiled.ok) return null;
    const head = evaluate(compiled.program, work, { mode: 'JOB' }).heads.find((h) => h.name === def.name);
    if (head === undefined || head.truncation !== null || head.unknown.length > 0) return null;
    const at = roles.map((r) => def.roles.indexOf(r));
    return new Set(head.tuples.map((t) => at.map((i) => t.keys[i]).join('|')));
}

/**
 * Where a seed departs from what the abstraction prompt asks of a pattern (`prompt.ts`, "What a pattern states"), over
 * its case's whole work: each NEIGHBOUR of the seed that holds for exactly the seed's role bindings and is not the same
 * pattern (`comparePatterns`) is a statement the seed should have made, or one it should not have, so a faithful model
 * would give the neighbour and miss the seed. The neighbours, each named in the breach:
 *   ORDER        a TELLING or STORY order between two of its steps that it does not state;
 *   INSIDE       a step or a frame inside one of its frames;
 *   TIE_AT       a tie it states with no step, given one;
 *   BIND         a slot it leaves out bound to one of its roles, or (an optional slot, or a frame's teller or listener,
 *                with a role to spare) to a role of its own; a required slot bound to a role of its own is the same
 *                pattern (the chase), so it is never one;
 *   SAME         two of its roles made one;
 *   TIE          a tie of any code between two of its roles;
 *   STEP         another step, of a move the work holds, one of whose slots one of its roles fills;
 *   DISTINCT     a DISTINCT it states, dropped (one that leaves out no instance the window shows is idle);
 *   MIXED        two of its roles, with no DISTINCT between them, played by one entity in some of its instances and by
 *                two in others: the prompt reads those as two patterns (D102), so the seed should state the DISTINCT,
 *                or make the two one role, and hold only where that does.
 * A DISTINCT it does not state is otherwise never one: the prompt states one only to leave out an instance.
 * Run by the set's unit test rather than at load: it evaluates some hundreds of neighbours, and the record gate loads the
 * set at every start.
 */
export function seedConventionBreaches(c: PatternAbstractEvalCase): string[] {
    const work = caseWorkInput(c);
    const moves = [...new Set(c.work.occurrences.map((o) => o.move))];
    const breaches: string[] = [];
    c.seeded.forEach((seed, si) => {
        const seedDef = patternDefOf(seed, `Seed${si}`);
        const base = bindingsOf(seedDef, work, seed.roles);
        if (base === null) throw new Error(`pattern-abstract.json: ${c.id}'s seed ${si} does not evaluate`);
        const seedQuery = caseQueries(c).seeds[si];
        const cons = seed.constraints ?? [];
        const roomForARole = seed.roles.length < 4;
        const check = (what: string, p: PatternJson) => {
            const def = patternDefOf(p, 'Neighbour');
            const held = bindingsOf(def, work, seed.roles);
            if (held === null || held.size !== base.size || [...held].some((k) => !base.has(k))) return;
            const ruled = patternRule(def, 'MATCH');
            const q = ruled.ok ? queryOfRule(ruled.rule) : null;
            if (q === null || !q.ok) return;
            const outcome = comparePatterns(q.query, seedQuery);
            if (outcome !== 'RECOVERED') breaches.push(`${c.id} seed ${si}: ${what} (${outcome})`);
        };
        const withConstraint = (k: PatternConstraint): PatternJson => ({ ...seed, constraints: [...cons, k] as PatternJson['constraints'] });
        for (const a of seed.steps) {
            for (const b of seed.steps) {
                if (a === b) continue;
                for (const order of ['TELLING', 'STORY'] as const) check(`ORDER ${order} ${a.key} before ${b.key}`, withConstraint({ kind: 'BEFORE', a: a.key, b: b.key, order }));
            }
        }
        for (const f of seed.frames ?? []) {
            for (const item of [...seed.steps.map((x) => x.key), ...(seed.frames ?? []).filter((g) => g !== f).map((g) => g.key)]) {
                check(`INSIDE ${item} in ${f.key}`, withConstraint({ kind: 'INSIDE', item, frame: f.key }));
            }
            for (const part of ['teller', 'listener'] as const) {
                if (f[part] !== undefined) continue;
                const fill = (role: string, roles: string[]): PatternJson => ({ ...seed, roles, frames: (seed.frames ?? []).map((g) => (g === f ? { ...g, [part]: role } : g)) });
                for (const r of seed.roles) check(`BIND ${f.key}.${part} to ${r}`, fill(r, [...seed.roles]));
                if (roomForARole) check(`BIND ${f.key}.${part} to a role of its own`, fill('own_role', [...seed.roles, 'own_role']));
            }
        }
        (seed.ties ?? []).forEach((t, j) => {
            if (t.at !== undefined) return;
            for (const st of seed.steps) check(`TIE_AT tie ${j} at ${st.key}`, { ...seed, ties: (seed.ties ?? []).map((u, k) => (k === j ? { ...u, at: st.key } : u)) });
        });
        seed.steps.forEach((st, i) => {
            for (const def of moveByCode(st.move as MoveCode).slots) {
                if (st.slots[def.key] !== undefined) continue;
                const bind = (role: string, roles: string[]): PatternJson => ({ ...seed, roles, steps: seed.steps.map((x, k) => (k === i ? { ...x, slots: { ...x.slots, [def.key]: role } } : x)) });
                for (const r of seed.roles) check(`BIND ${st.key}.${def.key} to ${r}`, bind(r, [...seed.roles]));
                if (!def.required && roomForARole) check(`BIND ${st.key}.${def.key} to a role of its own`, bind('own_role', [...seed.roles, 'own_role']));
            }
        });
        for (let x = 0; x < seed.roles.length; x++) {
            for (let y = x + 1; y < seed.roles.length; y++) {
                const [a, b] = [seed.roles[x], seed.roles[y]];
                check(`SAME ${a} ${b}`, withConstraint({ kind: 'SAME', a, b }));
                for (const tie of TIES) for (const [ea, eb] of [[a, b], [b, a]]) check(`TIE ${tie.code} ${ea} ${eb}`, { ...seed, ties: [...(seed.ties ?? []), { tie: tie.code, a: ea, b: eb }] });
            }
        }
        for (const move of moves) {
            for (const def of moveByCode(move).slots) for (const r of seed.roles) check(`STEP ${move}.${def.key} by ${r}`, { ...seed, steps: [...seed.steps, { key: 'neighbour_step', move, slots: { [def.key]: r } }] });
        }
        cons.forEach((k, j) => {
            if (k.kind === 'DISTINCT') check(`DISTINCT ${k.a} ${k.b} dropped`, { ...seed, constraints: cons.filter((_, m) => m !== j) });
        });
        const apart = (a: string, b: string) => cons.some((k) => (k.kind === 'DISTINCT' || k.kind === 'SAME') && ((k.a === a && k.b === b) || (k.a === b && k.b === a)));
        const tuples = [...base].map((t) => t.split('|'));
        for (let x = 0; x < seed.roles.length; x++) {
            for (let y = x + 1; y < seed.roles.length; y++) {
                if (apart(seed.roles[x], seed.roles[y])) continue;
                const one = tuples.some((t) => t[x] === t[y]);
                const two = tuples.some((t) => t[x] !== t[y]);
                if (one && two) breaches.push(`${c.id} seed ${si}: MIXED ${seed.roles[x]} ${seed.roles[y]}`);
            }
        }
    });
    return breaches;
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
