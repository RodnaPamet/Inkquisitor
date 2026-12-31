/**
 * Seeded small patterns, small works and brute-force checkers for the abstraction's property tests (Phase 8.1,
 * ABSTRACT). Every random choice comes from mulberry32 (`rng` in `./random-graph.ts`), so a failing case is named by its
 * seed and reproduces.
 *
 * The brute-force checkers read the DEFINITIONS, independently of the searches under test:
 *   a homomorphism is any map of variables to variables of the same domain under which every atom lands on an atom
 *   (a symmetric tie's `TieA` and `TieB` each holding both of its ends, as a work lists them) and every comparison on a
 *   pair the target entails, the entailment closed HERE (Floyd–Warshall over the target's stored pairs), so a query
 *   that forgot to close its comparisons disagrees with it;
 *   a homomorphism reads its target CHASED: every required slot of a move that an occurrence atom of the target leaves
 *   without an `Arg_<slot>` atom gets one, to a fresh entity of its own (the input shape refuses an occurrence that
 *   leaves a required slot empty, so the target holds exactly where its chase does); the chase is read HERE off the
 *   target's `Occ` and `Arg_` atoms and the vocabulary, not off the search's own;
 *   an isomorphism is a bijection per domain under which the atoms (a symmetric tie's ends as one relation) and the
 *   comparisons are the same sets.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, evaluate, holds, type Rule } from '@/lib/tensor-logic';
import { passagePlaces, patternRule, workInput, workProgram, type CitedPassage, type PatternDef, type WorkDissection } from '@/lib/patterns/input-shape';
import type { PatternQuery, QueryDomain } from '@/lib/patterns/abstract/query';
import { isMoveCode, moveByCode } from '@/lib/patterns/vocabulary';
import { rng, type Rng } from './random-graph';

export { rng, type Rng };

const int = (next: Rng, lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
const pick = <T>(next: Rng, items: readonly T[]): T => items[Math.floor(next() * items.length)];
const chance = (next: Rng, p: number) => next() < p;

/** Three moves whose two slots each take a CHARACTER, so any role may fill any slot. */
export const SMALL_MOVES = [
    { move: 'TEST', slots: ['tester', 'tested'] },
    { move: 'RECOGNISE_BY_A_SIGN', slots: ['recogniser', 'recognised'] },
    { move: 'DISGUISE', slots: ['disguiser', 'disguised'] },
] as const;
/** A symmetric tie and a directed one, each between two CHARACTERs. */
export const SMALL_TIES = ['KIN', 'GUIDANCE'] as const;

const ROLE_POOL = ['ana', 'bo', 'cy', 'di', 'ed', 'fay'];
const STEP_POOL = ['one', 'two', 'three', 'four', 'five'];

function shuffled<T>(next: Rng, items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

export interface RandomPatternOptions {
    readonly steps?: readonly [number, number];
    readonly roles?: readonly [number, number];
    readonly tieChance?: number;
    readonly frameChance?: number;
    readonly constraints?: number;
    /**
     * At most this many frames, with INSIDE between frames as well as from steps (the engine refuses a frame inside
     * itself, so a pattern of nested frames is where that rule bites). One by default, which draws exactly what the
     * generator drew before the option existed, so every seeded test keeps its patterns.
     */
    readonly framesMax?: number;
}

const FRAME_POOL = ['fa', 'fb', 'fc'];

/** Up to `max` frames and the INSIDE constraints between them and the steps (the `framesMax` branch). */
function randomFrames(next: Rng, max: number, roleNames: readonly string[], stepNames: readonly string[]) {
    const keys = FRAME_POOL.slice(0, int(next, 0, Math.min(max, FRAME_POOL.length)));
    const frames = keys.map((key) => ({ key, ...(chance(next, 0.7) ? { teller: pick(next, roleNames) } : {}), ...(chance(next, 0.4) ? { listener: pick(next, roleNames) } : {}) }));
    const inside: { kind: 'INSIDE'; item: string; frame: string }[] = [];
    for (let i = 0; i < keys.length; i++) {
        // A frame inside the one before it (nested), and sometimes the other way too (two of one span).
        if (i > 0 && chance(next, 0.6)) inside.push({ kind: 'INSIDE', item: keys[i], frame: keys[i - 1] });
        if (i > 0 && chance(next, 0.15)) inside.push({ kind: 'INSIDE', item: keys[i - 1], frame: keys[i] });
        if (i > 1 && chance(next, 0.3)) inside.push({ kind: 'INSIDE', item: keys[i], frame: keys[0] });
        if (chance(next, 0.4)) inside.push({ kind: 'INSIDE', item: pick(next, stepNames), frame: keys[i] });
    }
    return { frames, inside };
}

/**
 * A small pattern: one to three steps over the three moves (some shared), one to four roles, at most one tie, at most
 * one frame, at most three constraints. Every role is bound (an unbound one is dropped), and `patternRule` accepts it.
 */
export function randomPattern(next: Rng, name = 'Pat', o: RandomPatternOptions = {}): PatternDef {
    const [sLo, sHi] = o.steps ?? [1, 3];
    const [rLo, rHi] = o.roles ?? [1, 4];
    for (;;) {
        const roleNames = shuffled(next, ROLE_POOL).slice(0, int(next, rLo, rHi));
        const stepNames = shuffled(next, STEP_POOL).slice(0, int(next, sLo, sHi));
        const steps = stepNames.map((key) => {
            const m = pick(next, SMALL_MOVES);
            const slots: Record<string, string> = {};
            for (const slot of m.slots) if (chance(next, 0.85)) slots[slot] = pick(next, roleNames);
            return { key, move: m.move as string, slots };
        });
        const ties =
            roleNames.length >= 2 && chance(next, o.tieChance ?? 0.35)
                ? (() => {
                      const [a, b] = shuffled(next, roleNames);
                      return [{ tie: pick(next, SMALL_TIES) as string, a, b, ...(chance(next, 0.5) ? { at: pick(next, stepNames) } : {}) }];
                  })()
                : [];
        const many = (o.framesMax ?? 1) > 1 ? randomFrames(next, o.framesMax ?? 1, roleNames, stepNames) : null;
        const frames =
            many !== null
                ? many.frames
                : chance(next, o.frameChance ?? 0.2)
                  ? [{ key: 'fr', ...(chance(next, 0.7) ? { teller: pick(next, roleNames) } : {}), ...(chance(next, 0.4) ? { listener: pick(next, roleNames) } : {}) }]
                  : [];
        const constraints: PatternDef['constraints'] extends readonly (infer C)[] | undefined ? C[] : never = [...(many?.inside ?? [])];
        const count = int(next, 0, o.constraints ?? 3);
        for (let i = 0; i < count; i++) {
            const r = next();
            if (r < 0.45 && stepNames.length >= 2) {
                const [a, b] = shuffled(next, stepNames);
                constraints.push({ kind: chance(next, 0.8) ? 'BEFORE' : 'AFTER', a, b, order: chance(next, 0.75) ? 'TELLING' : 'STORY' });
            } else if (r < 0.8 && roleNames.length >= 2) {
                const [a, b] = shuffled(next, roleNames);
                constraints.push({ kind: chance(next, 0.85) ? 'DISTINCT' : 'SAME', a, b });
            } else if (frames.length > 0 && many === null) constraints.push({ kind: 'INSIDE', item: pick(next, stepNames), frame: 'fr' });
        }
        const used = new Set<string>([...steps.flatMap((s) => Object.values(s.slots)), ...ties.flatMap((t) => [t.a, t.b]), ...frames.flatMap((f) => [f.teller, f.listener].filter((x): x is string => x !== undefined))]);
        const roles = roleNames.filter((r) => used.has(r));
        const keptConstraints = constraints.filter((k) => (k.kind !== 'DISTINCT' && k.kind !== 'SAME') || (used.has(k.a) && used.has(k.b)));
        const def: PatternDef = { name, roles, steps, ...(ties.length > 0 ? { ties } : {}), ...(frames.length > 0 ? { frames } : {}), ...(keptConstraints.length > 0 ? { constraints: keptConstraints } : {}) };
        if (roles.length > 0 && patternRule(def).ok) return def;
    }
}

/** A pattern made more specific than `def`: a step, a constraint or a tie added, or two roles made one. */
export function specialise(next: Rng, def: PatternDef, name = 'Spec'): PatternDef {
    for (;;) {
        const r = next();
        let out: PatternDef = { ...def, name };
        if (r < 0.35) {
            const m = pick(next, SMALL_MOVES);
            const key = STEP_POOL.find((k) => !def.steps.some((s) => s.key === k)) ?? 'extra';
            const slots: Record<string, string> = {};
            for (const slot of m.slots) slots[slot] = pick(next, def.roles);
            out = { ...out, steps: [...def.steps, { key, move: m.move, slots }] };
        } else if (r < 0.6 && def.steps.length >= 2) {
            const [a, b] = shuffled(next, def.steps.map((s) => s.key));
            out = { ...out, constraints: [...(def.constraints ?? []), { kind: 'BEFORE', a, b, order: 'TELLING' }] };
        } else if (r < 0.8 && def.roles.length >= 2) {
            const [a, b] = shuffled(next, def.roles);
            out = { ...out, constraints: [...(def.constraints ?? []), { kind: chance(next, 0.5) ? 'DISTINCT' : 'SAME', a, b }] };
        } else if (def.roles.length >= 2) {
            const [a, b] = shuffled(next, def.roles);
            out = { ...out, ties: [...(def.ties ?? []), { tie: pick(next, SMALL_TIES), a, b }] };
        } else continue;
        if (patternRule(out).ok) return out;
    }
}

/**
 * The pattern with its last frame folded into its first: the frame dropped, and every INSIDE that named it naming the
 * first instead (one that would then name the first frame inside itself dropped). Where the two frames were stated one
 * inside the other the engine tells the two patterns apart (a frame is never inside itself), and a search that let two
 * such frames land on one would call them the same.
 */
export function collapseFrames(def: PatternDef, name = 'Collapsed'): PatternDef | null {
    const frames = def.frames ?? [];
    if (frames.length < 2) return null;
    const [first, last] = [frames[0].key, frames[frames.length - 1].key];
    const to = (k: string) => (k === last ? first : k);
    const constraints = (def.constraints ?? [])
        .map((c) => (c.kind === 'INSIDE' ? { ...c, item: to(c.item), frame: to(c.frame) } : c))
        .filter((c) => c.kind !== 'INSIDE' || c.item !== c.frame);
    const out: PatternDef = { ...def, name, frames: frames.slice(0, -1), ...(constraints.length > 0 ? { constraints } : { constraints: undefined }) };
    const used = new Set([...out.steps.flatMap((s) => Object.values(s.slots)), ...(out.ties ?? []).flatMap((t) => [t.a, t.b]), ...(out.frames ?? []).flatMap((f) => [f.teller, f.listener].filter((x): x is string => x !== undefined))]);
    const roles = out.roles.filter((r) => used.has(r));
    const kept: PatternDef = { ...out, roles, ...(out.constraints !== undefined ? { constraints: out.constraints.filter((c) => (c.kind !== 'DISTINCT' && c.kind !== 'SAME') || (used.has(c.a) && used.has(c.b))) } : {}) };
    const clean: PatternDef = Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined)) as unknown as PatternDef;
    return clean.roles.length > 0 && patternRule(clean).ok ? clean : null;
}

/** The pattern renamed (roles, steps, frame) and its lists shuffled: isomorphic to it, written otherwise. */
export function relabel(next: Rng, def: PatternDef, name = 'Relabelled'): PatternDef {
    const rolePerm = shuffled(next, [...Array(def.roles.length).keys()]);
    const stepPerm = shuffled(next, [...Array(def.steps.length).keys()]);
    const roleMap = new Map(def.roles.map((r, i) => [r, `rl${rolePerm[i]}z${int(next, 0, 9)}`] as const));
    const stepMap = new Map(def.steps.map((s, i) => [s.key, `st${stepPerm[i]}z${int(next, 0, 9)}`] as const));
    const frameMap = new Map((def.frames ?? []).map((f, i) => [f.key, `fm${i}`] as const));
    const role = (r: string) => roleMap.get(r)!;
    const item = (x: string) => stepMap.get(x) ?? frameMap.get(x)!;
    const swapSymmetric = (t: { tie: string; a: string; b: string; at?: string }) => (t.tie === 'KIN' && chance(next, 0.5) ? { ...t, a: t.b, b: t.a } : t);
    return {
        name,
        roles: shuffled(next, def.roles.map(role)),
        steps: shuffled(
            next,
            def.steps.map((s) => ({ key: stepMap.get(s.key)!, move: s.move, slots: Object.fromEntries(shuffled(next, Object.entries(s.slots)).map(([slot, r]) => [slot, role(r)])) })),
        ),
        ...(def.ties !== undefined ? { ties: shuffled(next, def.ties.map(swapSymmetric).map((t) => ({ ...t, a: role(t.a), b: role(t.b), ...(t.at !== undefined ? { at: stepMap.get(t.at)! } : {}) }))) } : {}),
        ...(def.frames !== undefined
            ? { frames: def.frames.map((f) => ({ key: frameMap.get(f.key)!, ...(f.teller !== undefined ? { teller: role(f.teller) } : {}), ...(f.listener !== undefined ? { listener: role(f.listener) } : {}) })) }
            : {}),
        ...(def.constraints !== undefined
            ? {
                  constraints: shuffled(
                      next,
                      def.constraints.map((c) => {
                          if (c.kind === 'BEFORE' || c.kind === 'AFTER') return chance(next, 0.5) ? { ...c, a: stepMap.get(c.a)!, b: stepMap.get(c.b)! } : { kind: c.kind === 'BEFORE' ? ('AFTER' as const) : ('BEFORE' as const), a: stepMap.get(c.b)!, b: stepMap.get(c.a)!, order: c.order };
                          if (c.kind === 'DISTINCT' || c.kind === 'SAME') return chance(next, 0.5) ? { ...c, a: role(c.a), b: role(c.b) } : { ...c, a: role(c.b), b: role(c.a) };
                          if (c.kind === 'INSIDE') return { ...c, item: item(c.item), frame: frameMap.get(c.frame)! };
                          return c;
                      }),
                  ),
              }
            : {}),
    };
}

/** The rule of a pattern, or a thrown error naming its problems (the generators only make accepted ones). */
export function ruleOf(def: PatternDef): Rule {
    const r = patternRule(def);
    if (!r.ok) throw new Error(`patternRule refused ${def.name}: ${r.problems.map((p) => `${p.code}@${p.path}`).join(', ')}`);
    return r.rule;
}

// ─── Brute force ────────────────────────────────────────────────────────────────────────────────────────────────────

const atomString = (rel: string, args: readonly (number | string)[]) => `${rel}(${args.join(',')})`;

/**
 * The comparisons a query entails, closed here: before, story, span containment (and each frame's span in itself, which
 * holds in every work), distinct both ways. An INSIDE between frames is the engine's (`engine.ts`: a frame is never
 * inside itself), and a query holds it as its span containment AND its two frames DISTINCT, so the reflexive span here
 * never lets two frames one is stated inside the other land on one frame: their DISTINCT forbids it.
 */
function bruteEntailment(q: PatternQuery) {
    const n = q.vars.length;
    const close = (pairs: readonly (readonly [number, number])[]) => {
        const m = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
        for (const [a, b] of pairs) m[a][b] = true;
        for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (m[i][k] && m[k][j]) m[i][j] = true;
        return m;
    };
    const before = close(q.before);
    const story = close(q.story);
    const inside = close(q.inside);
    for (let i = 0; i < n; i++) if (q.vars[i].domain === 'frame') inside[i][i] = true;
    const distinct = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
    for (const [a, b] of q.distinct) {
        distinct[a][b] = true;
        distinct[b][a] = true;
    }
    return { before, story, inside, distinct };
}

/** The atoms a query's target holds, with each symmetric tie's ends in both `TieA` and `TieB`. */
function expandedAtoms(q: PatternQuery): Set<string> {
    const out = new Set<string>();
    for (const a of q.atoms) out.add(atomString(a.rel, a.args.map((t) => ('v' in t ? t.v : `c:${t.c}`))));
    for (const t of q.ties) if (t.symmetric) for (const rel of ['TieA', 'TieB']) for (const e of [t.a, t.b]) out.add(atomString(rel, [t.anchor, e]));
    return out;
}

/**
 * The target's chase, read off its atoms (the header): for every `Occ(o, move)` atom, each required slot of the move with
 * no `Arg_<slot>(o, _)` atom gets a fresh entity variable, numbered after the target's own.
 */
function bruteChase(q: PatternQuery): { readonly domains: readonly QueryDomain[]; readonly atoms: Set<string> } {
    const atoms = expandedAtoms(q);
    const domains: QueryDomain[] = q.vars.map((v) => v.domain);
    for (const a of q.atoms) {
        if (a.rel !== 'Occ') continue;
        const [occ, move] = a.args;
        if (!('v' in occ) || !('c' in move) || !isMoveCode(move.c)) continue;
        for (const def of moveByCode(move.c).slots) {
            if (!def.required) continue;
            const bound = q.atoms.some((b) => b.rel === `Arg_${def.key}` && 'v' in b.args[0] && b.args[0].v === occ.v);
            if (bound) continue;
            const fresh = domains.length;
            domains.push('entity');
            atoms.add(atomString(`Arg_${def.key}`, [occ.v, fresh]));
        }
    }
    return { domains, atoms };
}

/** Whether a homomorphism from src to dst exists, by trying every map the definition allows (pruned atom by atom). */
export function bruteHomomorphism(src: PatternQuery, dst: PatternQuery): boolean {
    const chased = bruteChase(dst);
    const atoms = chased.atoms;
    const e = bruteEntailment(dst);
    const n = src.vars.length;
    const known = dst.vars.length;
    const byDomain = new Map<QueryDomain, number[]>();
    chased.domains.forEach((d, i) => (byDomain.get(d) ?? byDomain.set(d, []).get(d)!).push(i));
    const map = new Array<number>(n).fill(-1);
    const checks: { vars: number[]; ok: () => boolean }[] = [];
    for (const a of src.atoms) {
        const vars = a.args.flatMap((t) => ('v' in t ? [t.v] : []));
        checks.push({ vars, ok: () => atoms.has(atomString(a.rel, a.args.map((t) => ('v' in t ? map[t.v] : `c:${t.c}`)))) });
    }
    // A fresh variable of the chase is entailed in no comparison.
    const entails = (m: boolean[][], a: number, b: number) => a < known && b < known && m[a][b];
    for (const [x, y] of src.before) checks.push({ vars: [x, y], ok: () => entails(e.before, map[x], map[y]) });
    for (const [x, y] of src.story) checks.push({ vars: [x, y], ok: () => entails(e.story, map[x], map[y]) });
    for (const [x, y] of src.inside) checks.push({ vars: [x, y], ok: () => entails(e.inside, map[x], map[y]) });
    for (const [x, y] of src.distinct) checks.push({ vars: [x, y], ok: () => map[x] !== map[y] && entails(e.distinct, map[x], map[y]) });
    const due: (typeof checks)[] = Array.from({ length: n }, () => []);
    for (const c of checks) due[Math.max(...c.vars)].push(c);
    const go = (v: number): boolean => {
        if (v === n) return true;
        for (const w of byDomain.get(src.vars[v].domain) ?? []) {
            map[v] = w;
            if (due[v].every((c) => c.ok()) && go(v + 1)) return true;
        }
        map[v] = -1;
        return false;
    };
    return go(0);
}

/** The atoms and comparisons of a query under a renaming, as sets of strings (a symmetric tie's ends as `TieAB`). */
function structureUnder(q: PatternQuery, rename: (i: number) => number): Set<string> {
    const symmetric = new Set(q.ties.filter((t) => t.symmetric).map((t) => t.anchor));
    const out = new Set<string>();
    for (const a of q.atoms) {
        const head = 'v' in a.args[0] ? a.args[0].v : -1;
        const rel = (a.rel === 'TieA' || a.rel === 'TieB') && symmetric.has(head) ? 'TieAB' : a.rel;
        out.add(atomString(rel, a.args.map((t) => ('v' in t ? rename(t.v) : `c:${t.c}`))));
    }
    for (const [x, y] of q.before) out.add(`B(${rename(x)},${rename(y)})`);
    for (const [x, y] of q.story) out.add(`S(${rename(x)},${rename(y)})`);
    for (const [x, y] of q.inside) out.add(`I(${rename(x)},${rename(y)})`);
    for (const [x, y] of q.distinct) out.add(`D(${Math.min(rename(x), rename(y))},${Math.max(rename(x), rename(y))})`);
    return out;
}

/** Whether two queries are isomorphic: some bijection per domain makes their structures equal. */
export function bruteIsomorphic(a: PatternQuery, b: PatternQuery): boolean {
    if (a.vars.length !== b.vars.length) return false;
    const target = structureUnder(b, (i) => i);
    const n = a.vars.length;
    const map = new Array<number>(n).fill(-1);
    const used = new Array<boolean>(n).fill(false);
    const go = (v: number): boolean => {
        if (v === n) {
            const mine = structureUnder(a, (i) => map[i]);
            return mine.size === target.size && [...mine].every((s) => target.has(s));
        }
        for (let w = 0; w < n; w++) {
            if (used[w] || b.vars[w].domain !== a.vars[v].domain) continue;
            used[w] = true;
            map[v] = w;
            if (go(v + 1)) return true;
            used[w] = false;
        }
        return false;
    };
    return go(0);
}

// ─── Small works ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RandomWorkOptions {
    /**
     * At most this many frames, some of one span and some nested, so INSIDE between frames is put to the engine; one by
     * default, which draws exactly what the generator drew before the option existed.
     */
    readonly framesMax?: number;
}

/**
 * Up to `max` frames that nest, as the input shape asks (FRAMES_CROSS otherwise): each copies the span of the one before
 * (two frames of one span), lies within it, or takes a unit no frame is in yet.
 */
function randomWorkFrames(next: Rng, max: number, units: readonly string[], entities: readonly string[]) {
    const out: { key: string; teller: string; listeners: string[]; opens: { unit: string; offset: number }; closes: { unit: string; offset: number } }[] = [];
    const count = int(next, 0, max);
    for (let i = 0; i < count; i++) {
        const prior = out[out.length - 1];
        const free = units.filter((u) => !out.some((f) => f.opens.unit === u));
        const r = next();
        let unit: string;
        let [x, y] = [0, 0];
        if (prior !== undefined && r < 0.35) {
            [unit, x, y] = [prior.opens.unit, prior.opens.offset, prior.closes.offset];
        } else if (prior !== undefined && (r < 0.7 || free.length === 0)) {
            unit = prior.opens.unit;
            [x, y] = [int(next, prior.opens.offset, prior.closes.offset), int(next, prior.opens.offset, prior.closes.offset)].sort((p, q) => p - q);
        } else {
            unit = pick(next, free);
            [x, y] = [int(next, 0, 20), int(next, 0, 20)].sort((p, q) => p - q);
        }
        out.push({ key: `f${i}`, teller: pick(next, entities), listeners: shuffled(next, entities).slice(0, int(next, 0, 2)), opens: { unit, offset: x }, closes: { unit, offset: y } });
    }
    return out;
}

/**
 * A small complete work over the three moves: three units all read, five CHARACTERs, three to ten occurrences with both
 * slots filled, up to three ties (some stated at an occurrence), at most one frame (or `framesMax`), and an acyclic
 * story order.
 */
export function randomWork(next: Rng, o: RandomWorkOptions = {}): WorkDissection {
    const units = ['u1', 'u2', 'u3'];
    const entities = ['e1', 'e2', 'e3', 'e4', 'e5'];
    const count = int(next, 3, 10);
    const occurrences = Array.from({ length: count }, (_, i) => {
        const m = pick(next, SMALL_MOVES);
        return { key: `o${i}`, move: m.move as string, at: { unit: pick(next, units), offset: int(next, 0, 20) }, args: Object.fromEntries(m.slots.map((s) => [s, pick(next, entities)])) };
    });
    const ties = Array.from({ length: int(next, 0, 3) }, (_, i) => {
        const [a, b] = shuffled(next, entities);
        return { key: `t${i}`, tie: pick(next, SMALL_TIES) as string, a, b, ...(chance(next, 0.5) ? { at: pick(next, occurrences).key } : {}) };
    });
    const frames = (o.framesMax ?? 1) > 1
        ? randomWorkFrames(next, o.framesMax ?? 1, units, entities)
        : chance(next, 0.5)
        ? (() => {
              const unit = pick(next, units);
              const [x, y] = [int(next, 0, 20), int(next, 0, 20)].sort((p, q) => p - q);
              return [{ key: 'f0', teller: pick(next, entities), listeners: shuffled(next, entities).slice(0, int(next, 0, 2)), opens: { unit, offset: x }, closes: { unit, offset: y } }];
          })()
        : [];
    const order = shuffled(next, occurrences.map((o) => o.key));
    const storyOrder: { before: string; after: string }[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < int(next, 0, 3); i++) {
        const p = int(next, 0, order.length - 2);
        const q = int(next, p + 1, order.length - 1);
        const k = `${order[p]} ${order[q]}`;
        if (!seen.has(k)) {
            seen.add(k);
            storyOrder.push({ before: order[p], after: order[q] });
        }
    }
    return {
        work: { own: true },
        workUnits: units,
        units: units.map((key) => ({ key, state: 'READ' })),
        entities: entities.map((key) => ({ key, kind: 'CHARACTER' })),
        occurrences,
        ties,
        frames,
        storyOrder,
    };
}

/** Each named pattern's verdict over a work, from one evaluation of all of them. */
export function verdicts(defs: readonly PatternDef[], work: WorkDissection): Map<string, string> {
    const built = workInput(work);
    if (!built.ok) throw new Error(`randomWork made a work the input shape refuses: ${built.problems.map((p) => p.code).join(', ')}`);
    const compiled = compile(workProgram(defs.map(ruleOf)));
    if (!compiled.ok) throw new Error(`a pattern program did not compile: ${compiled.refusals.map((r) => r.code).join(', ')}`);
    const e = evaluate(compiled.program, built.input);
    return new Map(defs.map((d) => [d.name, holds(e, d.name).value] as const));
}

// ─── The hand-entered catalogue fixtures ────────────────────────────────────────────────────────────────────────────

interface FixtureFile {
    readonly work: WorkDissection['work'];
    readonly workUnits: readonly string[];
    readonly units: WorkDissection['units'];
    readonly entities: WorkDissection['entities'];
    readonly occurrences: readonly { key: string; move: string; passage: CitedPassage; args: Record<string, string> }[];
    readonly ties: readonly { key: string; tie: string; a: string; b: string; at?: string }[];
    readonly frames: readonly { key: string; teller: string; listeners: string[]; opens: CitedPassage; closes: CitedPassage }[];
    readonly storyOrder: readonly { before: string; after: string }[];
}

/**
 * A hand-entered fixture (`tests/fixtures/patterns/<name>.json`) as the dissection the input shape reads: each place is
 * its passage's unit and first line or paragraph (a frame closes at its closing passage's last one), as
 * `works-facts.test.ts` reads them.
 */
export function catalogueFixture(name: 'inferno' | 'odyssey'): WorkDissection {
    const f = JSON.parse(readFileSync(join(__dirname, '../fixtures/patterns', `${name}.json`), 'utf8')) as FixtureFile;
    const places = (p: CitedPassage) => {
        const r = passagePlaces(p, 'passage');
        if (!r.ok) throw new Error(`a fixture passage the input shape refuses: ${r.problems.map((x) => x.code).join(', ')}`);
        return r;
    };
    return {
        work: f.work,
        workUnits: f.workUnits,
        units: f.units,
        entities: f.entities,
        occurrences: f.occurrences.map((o) => ({ key: o.key, move: o.move, at: places(o.passage).opens, args: o.args })),
        ties: f.ties.map((t) => ({ key: t.key, tie: t.tie, a: t.a, b: t.b, ...(t.at !== undefined ? { at: t.at } : {}) })),
        frames: f.frames.map((fr) => ({ key: fr.key, teller: fr.teller, listeners: fr.listeners, opens: places(fr.opens).opens, closes: places(fr.closes).closes })),
        storyOrder: f.storyOrder.map((x) => ({ before: x.before, after: x.after })),
    };
}

/**
 * A long author's own work for the window plan: `n` occurrences over the three moves in ten units, fifty CHARACTERs,
 * a tie stated at every tenth occurrence, a frame around every hundred, and a story pair between neighbours every
 * twentieth. Deterministic in `seed`.
 */
export function longWork(n: number, seed = 1): WorkDissection {
    const next = rng(seed);
    const units = Array.from({ length: 10 }, (_, i) => `u${i + 1}`);
    const entities = Array.from({ length: 50 }, (_, i) => `e${i + 1}`);
    const perUnit = Math.ceil(n / units.length);
    const occurrences = Array.from({ length: n }, (_, i) => {
        const m = SMALL_MOVES[i % SMALL_MOVES.length];
        return { key: `o${i}`, move: m.move as string, at: { unit: units[Math.floor(i / perUnit)], offset: i % perUnit }, args: Object.fromEntries(m.slots.map((s) => [s, pick(next, entities)])) };
    });
    const ties = occurrences
        .filter((_, i) => i % 10 === 0)
        .map((o, i) => {
            const [a, b] = shuffled(next, entities);
            return { key: `t${i}`, tie: SMALL_TIES[i % 2] as string, a, b, at: o.key };
        });
    const frames = occurrences
        .filter((_, i) => i % 100 === 0 && i + 10 < n && Math.floor(i / perUnit) === Math.floor((i + 10) / perUnit))
        .map((o, i) => ({ key: `f${i}`, teller: pick(next, entities), listeners: [pick(next, entities)], opens: o.at, closes: occurrences[Number(o.key.slice(1)) + 10].at }));
    const storyOrder = occurrences.filter((_, i) => i % 20 === 0 && i + 1 < n).map((o) => ({ before: `o${Number(o.key.slice(1)) + 1}`, after: o.key }));
    return {
        work: { own: true },
        workUnits: units,
        units: units.map((key) => ({ key, state: 'READ' })),
        entities: entities.map((key) => ({ key, kind: 'CHARACTER' })),
        occurrences,
        ties,
        frames,
        storyOrder,
    };
}
