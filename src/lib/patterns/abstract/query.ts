/**
 * A PATTERN RULE AS A NORMALISED TYPED CONJUNCTIVE QUERY (Phase 8.1, ABSTRACT): the form code reasons over to compare two
 * patterns (`containment.ts`), reduce one to its core (`core.ts`) and name it (`canonical.ts`).
 *
 * THESE SIT OUTSIDE THE ENGINE. The engine (`src/lib/tensor-logic/`) evaluates a rule over a work; nothing here
 * evaluates anything, and nothing here is imported by the engine, so the engine's import closure (and with it
 * `TENSOR_LOGIC_VERSION`) does not move. Comparing two rules by a homomorphism between their bodies is the classical
 * result for conjunctive queries (a query is contained in another when the other maps into it), applied here to the
 * shape `patternRule` writes; the mechanic is ours, not the engine's, and reads the engine's types only.
 *
 * A pattern holds in a work when its body has a satisfying binding, so the query is Boolean: its head's role variables
 * are names, not distinguished columns. A query is:
 *   vars      each variable's name and domain (occurrence, entity, tie, frame), sorted by name
 *   atoms     the body's atoms over those variables and the constants `patternRule` writes (a move in `Occ`, a tie's code
 *             in `Tie`), deduplicated and sorted
 *   before    the TELLING order constraints, TRANSITIVELY CLOSED (AFTER read as BEFORE the other way round)
 *   story     the STORY order constraints (`CLOSURE(StoryBefore, a, b)`), transitively closed
 *   inside    SPAN CONTAINMENT between an item (an occurrence or a frame) and a frame: the item's place, or the inner
 *             frame's span, within the frame's span, closed under item → frame → frame, a frame's span in itself left
 *             out (it always holds)
 *   distinct  DISTINCT pairs, (smaller index, larger index): those stated between roles, the two ends of every tie (a
 *             work refuses a tie from an entity to itself), and the two frames of every INSIDE stated between frames
 *             (the engine refuses a frame inside itself); SAME is merged away into the variable of least name
 *   units     the structure the search moves whole: a STEP (an occurrence variable, its `Occ` atom and its `Arg_<slot>`
 *             atoms), a TIE (`Tie`, `TieA`, `TieB` and at most one `TieAt`), a FRAME (`Frame` and at most one
 *             `FrameListener`); `steps`, `ties` and `frames` give each unit's parts.
 * A query is CONTRADICTORY when a closure holds a pair (x, x) or a DISTINCT relates a variable to itself: no work
 * satisfies it (two moves on one occurrence, two codes on one tie, or a tie whose two ends SAME made one, are
 * contradictory too: a work gives each occurrence one move, each tie one code and two different ends).
 * What `patternRule` never writes (a constant elsewhere, a negation, a STORY comparison, a direct `StoryBefore` atom, a
 * slot filled twice, more than one listener on a frame, a DISTINCT or SAME between anything but two roles) is refused
 * rather than read.
 *
 * Every entailment below holds over every work the input shape builds, so a homomorphism that uses them is sound:
 *   TELLING BEFORE is a strict order on the dense `Pos` ranks, and every occurrence has one;
 *   STORY is the transitive closure of an acyclic relation (the shape refuses a cycle);
 *   INSIDE is the engine's: an occurrence's place within a frame's span, inclusive at both ends, or ANOTHER frame's span
 *   within it (the engine answers INSIDE(f, f) false, `engine.ts`). So a stated INSIDE between frames is two facts: its
 *   span containment, held in `inside`, which composes and holds of every frame in itself, and its two frames DISTINCT,
 *   held in `distinct`. A span containment the closure derives between two frames carries no DISTINCT of its own: two
 *   frames of one span may be one frame where nothing states them apart (INSIDE(a, b) and INSIDE(b, c) admit a = c);
 *   DISTINCT holds what is stated, the ends of every tie, which a work never ties to themselves (`TIE_SELF`), and the
 *   frames of every stated INSIDE between frames;
 *   a SYMMETRIC tie (KIN, RIVALRY) lists each of its ends in both `TieA` and `TieB`, so a symmetric tie's ends may be
 *   matched in either order (`homomorphism.ts`, `canonical.ts`).
 *
 * Client-safe: pure functions over plain data.
 */
import { TL_RULE_ATOMS_MAX, type BodyItem, type Rule, type Term } from '@/lib/tensor-logic';
import { WORK_INPUT_COLUMNS, WORK_RELATIONS } from '@/lib/patterns/input-shape';
import { isTieCode, tieByCode } from '@/lib/patterns/vocabulary';

export type QueryDomain = 'occ' | 'entity' | 'tie' | 'frame';
export type QTerm = { readonly v: number } | { readonly c: string };

export interface QueryAtom {
    readonly rel: string;
    readonly args: readonly QTerm[];
}

export type QueryUnitKind = 'STEP' | 'TIE' | 'FRAME';

export interface QueryUnit {
    readonly kind: QueryUnitKind;
    /** The variable the unit is about: the occurrence, the tie or the frame. */
    readonly anchor: number;
    /** A step's move, a tie's code; null for a frame. */
    readonly code: string | null;
}

export interface QueryStep {
    readonly anchor: number;
    readonly move: string;
    /** Each filled slot and the variable filling it, sorted by slot key. */
    readonly slots: readonly (readonly [slot: string, filler: number])[];
}

export interface QueryTie {
    readonly anchor: number;
    readonly code: string;
    readonly symmetric: boolean;
    readonly a: number;
    readonly b: number;
    /** The step it is stated at, or null. */
    readonly at: number | null;
}

export interface QueryFrame {
    readonly anchor: number;
    readonly teller: number;
    readonly listener: number | null;
}

export type Pair = readonly [number, number];

export interface PatternQuery {
    readonly vars: readonly { readonly name: string; readonly domain: QueryDomain }[];
    readonly atoms: readonly QueryAtom[];
    readonly before: readonly Pair[];
    readonly story: readonly Pair[];
    readonly inside: readonly Pair[];
    readonly distinct: readonly Pair[];
    /** Steps (by anchor index), then ties, then frames: a unit index names one of these. */
    readonly units: readonly QueryUnit[];
    readonly steps: readonly QueryStep[];
    readonly ties: readonly QueryTie[];
    readonly frames: readonly QueryFrame[];
}

export type QueryRefusal = 'CONTRADICTORY' | 'CONSTANT_OUTSIDE_CODES' | 'UNSUPPORTED_ITEM';
export type QueryOfRule = { readonly ok: true; readonly query: PatternQuery } | { readonly ok: false; readonly reason: QueryRefusal };

const DOMAIN_OF_COLUMN: Readonly<Record<string, QueryDomain | undefined>> = { occ: 'occ', entity: 'entity', tie: 'tie', frame: 'frame' };
/** The columns that hold a code constant: `Occ`'s move and `Tie`'s code. */
const CODE_COLUMN: Readonly<Record<string, number>> = { [WORK_RELATIONS.OCC]: 1, [WORK_RELATIONS.TIE]: 1 };
/** Relations a pattern's body may name. `Unit`, `Kind` and a direct `StoryBefore` atom are never written by `patternRule`. */
const READ_RELATIONS = new Set(Object.keys(WORK_INPUT_COLUMNS).filter((r) => r !== WORK_RELATIONS.UNIT && r !== WORK_RELATIONS.KIND && r !== WORK_RELATIONS.STORY_BEFORE));

function cmp(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

const isSymmetricCode = (code: string): boolean => isTieCode(code) && tieByCode(code).symmetric;

// ─── Assembly (names in, indices out) ───────────────────────────────────────────────────────────────────────────────

/** A query's parts by variable name, before indexing: what `queryOfRule` reads a rule into and `removeUnit` cuts. */
export interface NamedQuery {
    readonly domains: ReadonlyMap<string, QueryDomain>;
    /** Each atom's relation and arguments: a variable's name, or a constant. */
    readonly atoms: readonly { readonly rel: string; readonly args: readonly ({ readonly v: string } | { readonly c: string })[] }[];
    readonly before: readonly (readonly [string, string])[];
    readonly story: readonly (readonly [string, string])[];
    readonly inside: readonly (readonly [string, string])[];
    readonly distinct: readonly (readonly [string, string])[];
}

const termKey = (t: QTerm): string => ('v' in t ? `v${t.v}` : `c${t.c}`);
const atomKey = (a: QueryAtom): string => `${a.rel}(${a.args.map(termKey).join(',')})`;

function sortPairs(pairs: Iterable<Pair>): Pair[] {
    const seen = new Set<string>();
    const out: Pair[] = [];
    for (const p of pairs) {
        const k = `${p[0]},${p[1]}`;
        if (!seen.has(k)) {
            seen.add(k);
            out.push(p);
        }
    }
    return out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

/**
 * The indexed query of a named one: variables sorted by name (only those an atom names), atoms deduplicated and sorted,
 * comparisons over those variables (closed already: `assemble` only restricts), the units read off the atoms. The named
 * query must be well formed (`queryOfRule` checks it); `assemble` does not check it again.
 */
export function assemble(named: NamedQuery): PatternQuery {
    const used = new Set<string>();
    for (const a of named.atoms) for (const t of a.args) if ('v' in t) used.add(t.v);
    const names = [...used].sort(cmp);
    const index = new Map(names.map((n, i) => [n, i] as const));
    const vars = names.map((name) => ({ name, domain: named.domains.get(name)! }));
    const atomsByKey = new Map<string, QueryAtom>();
    for (const a of named.atoms) {
        const atom: QueryAtom = { rel: a.rel, args: a.args.map((t) => ('v' in t ? { v: index.get(t.v)! } : { c: t.c })) };
        atomsByKey.set(atomKey(atom), atom);
    }
    const atoms = [...atomsByKey.values()].sort((x, y) => cmp(x.rel, y.rel) || cmp(atomKey(x), atomKey(y)));
    const pairsOf = (pairs: readonly (readonly [string, string])[], unordered = false): Pair[] =>
        sortPairs(
            pairs
                .filter(([a, b]) => index.has(a) && index.has(b))
                .map(([a, b]) => {
                    const x = index.get(a)!;
                    const y = index.get(b)!;
                    return unordered && y < x ? ([y, x] as const) : ([x, y] as const);
                }),
        );

    const vOf = (t: QTerm | undefined): number => (t !== undefined && 'v' in t ? t.v : -1);
    const cOf = (t: QTerm | undefined): string => (t !== undefined && 'c' in t ? t.c : '');
    const steps: QueryStep[] = [];
    const ties: QueryTie[] = [];
    const frames: QueryFrame[] = [];
    const slotsOf = new Map<number, [string, number][]>();
    const tieParts = new Map<number, { a: number; b: number; at: number | null }>();
    const listenerOf = new Map<number, number>();
    for (const a of atoms) {
        const head = vOf(a.args[0]);
        if (a.rel.startsWith('Arg_')) {
            const list = slotsOf.get(head) ?? [];
            list.push([a.rel.slice(4), vOf(a.args[1])]);
            slotsOf.set(head, list);
        } else if (a.rel === WORK_RELATIONS.TIE_A || a.rel === WORK_RELATIONS.TIE_B || a.rel === WORK_RELATIONS.TIE_AT) {
            const parts = tieParts.get(head) ?? { a: -1, b: -1, at: null };
            if (a.rel === WORK_RELATIONS.TIE_A) parts.a = vOf(a.args[1]);
            else if (a.rel === WORK_RELATIONS.TIE_B) parts.b = vOf(a.args[1]);
            else parts.at = vOf(a.args[1]);
            tieParts.set(head, parts);
        } else if (a.rel === WORK_RELATIONS.FRAME_LISTENER) listenerOf.set(head, vOf(a.args[1]));
    }
    for (const a of atoms) {
        const head = vOf(a.args[0]);
        if (a.rel === WORK_RELATIONS.OCC) steps.push({ anchor: head, move: cOf(a.args[1]), slots: (slotsOf.get(head) ?? []).sort((x, y) => cmp(x[0], y[0])) });
        else if (a.rel === WORK_RELATIONS.TIE) {
            const parts = tieParts.get(head)!;
            const code = cOf(a.args[1]);
            ties.push({ anchor: head, code, symmetric: isSymmetricCode(code), a: parts.a, b: parts.b, at: parts.at });
        } else if (a.rel === WORK_RELATIONS.FRAME) frames.push({ anchor: head, teller: vOf(a.args[1]), listener: listenerOf.get(head) ?? null });
    }
    const byAnchor = <T extends { anchor: number }>(list: T[]) => list.sort((x, y) => x.anchor - y.anchor);
    byAnchor(steps);
    byAnchor(ties);
    byAnchor(frames);
    const units: QueryUnit[] = [
        ...steps.map((s) => ({ kind: 'STEP' as const, anchor: s.anchor, code: s.move })),
        ...ties.map((t) => ({ kind: 'TIE' as const, anchor: t.anchor, code: t.code })),
        ...frames.map((f) => ({ kind: 'FRAME' as const, anchor: f.anchor, code: null })),
    ];
    return {
        vars,
        atoms,
        before: pairsOf(named.before),
        story: pairsOf(named.story),
        inside: pairsOf(named.inside),
        distinct: pairsOf(named.distinct, true),
        units,
        steps,
        ties,
        frames,
    };
}

/** The named form of an indexed query, so a unit can be cut by name and the result assembled again. */
export function namedOf(q: PatternQuery): NamedQuery {
    const name = (i: number) => q.vars[i].name;
    const pairs = (list: readonly Pair[]) => list.map(([a, b]) => [name(a), name(b)] as const);
    return {
        domains: new Map(q.vars.map((v) => [v.name, v.domain] as const)),
        atoms: q.atoms.map((a) => ({ rel: a.rel, args: a.args.map((t) => ('v' in t ? { v: name(t.v) } : { c: t.c })) })),
        before: pairs(q.before),
        story: pairs(q.story),
        inside: pairs(q.inside),
        distinct: pairs(q.distinct),
    };
}

// ─── Closures ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The transitive closure of a relation over names (Floyd–Warshall over at most a rule's variables). */
function transitiveClosure(pairs: readonly (readonly [string, string])[]): [string, string][] {
    const nodes = [...new Set(pairs.flat())].sort(cmp);
    const at = new Map(nodes.map((n, i) => [n, i] as const));
    const n = nodes.length;
    const m = new Uint8Array(n * n);
    for (const [a, b] of pairs) m[at.get(a)! * n + at.get(b)!] = 1;
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (m[i * n + k] === 1) for (let j = 0; j < n; j++) if (m[k * n + j] === 1) m[i * n + j] = 1;
    const out: [string, string][] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (m[i * n + j] === 1) out.push([nodes[i], nodes[j]]);
    return out;
}

/**
 * Span containment closed under item → frame → frame, reflexive pairs dropped. Every pair's second member is a frame, so
 * the plain transitive closure composes exactly item → frame → frame; a pair (f, f) says only what holds of every frame
 * (its span is inside itself), so it is no contradiction and is left out. That an INSIDE between frames also asks two
 * frames is the DISTINCT pair `queryOfRule` adds beside it, never a property of the closure.
 */
function insideClosure(pairs: readonly (readonly [string, string])[]): [string, string][] {
    return transitiveClosure(pairs).filter(([a, b]) => a !== b);
}

/**
 * Whether a query's span containments between frames can be written as a pattern: every such pair follows, through the
 * closure, from pairs whose frames are DISTINCT, which are what a stated INSIDE between frames gives. A pair that only
 * a removed frame carried (INSIDE(a, b) and INSIDE(b, c), with b removed, leaves a in c with no DISTINCT) states that
 * span containment alone, which no pattern can say.
 */
export function frameSpansOf(q: Pick<PatternQuery, 'vars' | 'inside' | 'distinct'>): { readonly stated: Pair[]; readonly derived: Pair[] } {
    const isFrame = (i: number) => q.vars[i]?.domain === 'frame';
    const apart = new Set(q.distinct.filter(([a, b]) => isFrame(a) && isFrame(b)).map(([a, b]) => `${a},${b}`));
    const stated: Pair[] = [];
    const derived: Pair[] = [];
    for (const [a, b] of q.inside) {
        if (!isFrame(a)) continue;
        (apart.has(`${Math.min(a, b)},${Math.max(a, b)}`) ? stated : derived).push([a, b]);
    }
    return { stated, derived };
}

/**
 * The span containments between frames that a pattern can state: the closure of those whose frames are DISTINCT
 * (`frameSpansOf`), every other one dropped. Dropping a constraint only makes a query more general, so `removeUnit`
 * may apply it: minimisation keeps a removal only when the original maps into the result, which still makes the two
 * equivalent; and a core needs nothing it drops (a homomorphism maps a frame chain onto a chain of DISTINCT frames).
 */
function writableFrameSpans(q: PatternQuery): PatternQuery {
    const { stated, derived } = frameSpansOf(q);
    if (derived.length === 0) return q;
    const reach = new Set(insideClosure(stated.map(([a, b]) => [String(a), String(b)] as const)).map(([a, b]) => `${a},${b}`));
    const keep = (p: Pair) => q.vars[p[0]].domain !== 'frame' || reach.has(`${p[0]},${p[1]}`);
    const inside = q.inside.filter(keep);
    return inside.length === q.inside.length ? q : { ...q, inside };
}

/** Whether every span containment between frames of a query follows from INSIDE pairs a pattern can state. */
export function frameSpansWritable(q: PatternQuery): boolean {
    return writableFrameSpans(q) === q;
}

// ─── A rule as a query ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A pattern rule (`patternRule`'s, or any rule of the same shape) as a query, or why not: UNSUPPORTED_ITEM for what
 * `patternRule` never writes, CONSTANT_OUTSIDE_CODES for a constant anywhere but a move or a tie code, CONTRADICTORY for a
 * body no work satisfies. The refusals are asked in that order, so a rule that is both is refused for its shape.
 */
export function queryOfRule(rule: Rule): QueryOfRule {
    const domains = new Map<string, QueryDomain>();
    let unsupported = false;
    let constantOutside = false;
    const domainOf = (name: string, domain: QueryDomain) => {
        const prior = domains.get(name);
        if (prior !== undefined && prior !== domain) unsupported = true;
        domains.set(name, domain);
    };
    const atoms: { rel: string; args: ({ v: string } | { c: string })[] }[] = [];
    const comparisons: { kind: 'BEFORE' | 'STORY' | 'INSIDE' | 'DISTINCT' | 'SAME'; a: string; b: string }[] = [];

    const readAtom = (rel: string, args: readonly Term[]) => {
        const columns = WORK_INPUT_COLUMNS[rel];
        if (!READ_RELATIONS.has(rel) || columns === undefined || columns.length !== args.length) {
            unsupported = true;
            return;
        }
        const out: ({ v: string } | { c: string })[] = [];
        args.forEach((t, i) => {
            if ('const' in t) {
                if (CODE_COLUMN[rel] !== i) constantOutside = true;
                out.push({ c: t.const });
                return;
            }
            const domain = DOMAIN_OF_COLUMN[columns[i]];
            if (domain === undefined) {
                unsupported = true; // a variable over moves or tie codes
                return;
            }
            domainOf(t.var, domain);
            out.push({ v: t.var });
        });
        atoms.push({ rel, args: out });
    };

    for (const item of rule.body as readonly BodyItem[]) {
        switch (item.kind) {
            case 'ATOM':
                readAtom(item.rel, item.args);
                break;
            case 'BEFORE':
            case 'AFTER':
                if (item.order !== 'TELLING') unsupported = true;
                else comparisons.push(item.kind === 'BEFORE' ? { kind: 'BEFORE', a: item.a, b: item.b } : { kind: 'BEFORE', a: item.b, b: item.a });
                break;
            case 'CLOSURE':
                if (item.rel !== WORK_RELATIONS.STORY_BEFORE) unsupported = true;
                else comparisons.push({ kind: 'STORY', a: item.from, b: item.to });
                break;
            case 'DISTINCT':
            case 'SAME':
                comparisons.push({ kind: item.kind, a: item.a, b: item.b });
                break;
            case 'INSIDE':
                comparisons.push({ kind: 'INSIDE', a: item.item, b: item.frame });
                break;
            default:
                unsupported = true; // NOT and NOT_BETWEEN: a findings query's, never a pattern's
        }
    }
    if (atoms.length > TL_RULE_ATOMS_MAX) unsupported = true;
    // Every compared variable is bound by an atom, and each comparison is over its own domains.
    for (const k of comparisons) {
        const da = domains.get(k.a);
        const db = domains.get(k.b);
        if (da === undefined || db === undefined) unsupported = true;
        else if ((k.kind === 'BEFORE' || k.kind === 'STORY') && (da !== 'occ' || db !== 'occ')) unsupported = true;
        // `patternRule` writes DISTINCT and SAME between roles alone (and a tie's ends); between steps, ties or frames
        // they are a shape it never writes, and an INSIDE between frames carries its own DISTINCT (below).
        else if ((k.kind === 'DISTINCT' || k.kind === 'SAME') && (da !== 'entity' || db !== 'entity')) unsupported = true;
        else if (k.kind === 'INSIDE' && ((da !== 'occ' && da !== 'frame') || db !== 'frame')) unsupported = true;
    }
    if (unsupported) return { ok: false, reason: 'UNSUPPORTED_ITEM' };
    if (constantOutside) return { ok: false, reason: 'CONSTANT_OUTSIDE_CODES' };

    // ---- SAME: union-find into the least name.
    const parent = new Map<string, string>();
    const find = (x: string): string => {
        let r = x;
        while (parent.has(r)) r = parent.get(r)!;
        return r;
    };
    for (const k of comparisons) {
        if (k.kind !== 'SAME') continue;
        const [ra, rb] = [find(k.a), find(k.b)];
        if (ra === rb) continue;
        if (ra < rb) parent.set(rb, ra);
        else parent.set(ra, rb);
    }
    const rep = (x: string) => find(x);
    const merged = atoms.map((a) => ({ rel: a.rel, args: a.args.map((t) => ('v' in t ? { v: rep(t.v) } : t)) }));

    // ---- The shape: each occurrence variable one move, each slot one filler; each tie one code and one of each end;
    //      each frame one teller and at most one listener; every occurrence variable a step.
    const moves = new Map<string, Set<string>>();
    const fillers = new Map<string, Map<string, Set<string>>>();
    const tieCodes = new Map<string, Set<string>>();
    const tieEnds = new Map<string, { a: Set<string>; b: Set<string>; at: Set<string> }>();
    const tellers = new Map<string, Set<string>>();
    const listeners = new Map<string, Set<string>>();
    const occVars = new Set<string>();
    const setOf = <K, V>(map: Map<K, Set<V>>, key: K): Set<V> => map.get(key) ?? map.set(key, new Set()).get(key)!;
    for (const a of merged) {
        const head = 'v' in a.args[0] ? a.args[0].v : '';
        const second = a.args[1];
        const v1 = second !== undefined && 'v' in second ? second.v : '';
        const c1 = second !== undefined && 'c' in second ? second.c : '';
        if (a.rel === WORK_RELATIONS.OCC) setOf(moves, head).add(c1);
        else if (a.rel.startsWith('Arg_')) {
            const slots = fillers.get(head) ?? fillers.set(head, new Map()).get(head)!;
            setOf(slots, a.rel).add(v1);
        } else if (a.rel === WORK_RELATIONS.TIE) setOf(tieCodes, head).add(c1);
        else if (a.rel === WORK_RELATIONS.TIE_A || a.rel === WORK_RELATIONS.TIE_B || a.rel === WORK_RELATIONS.TIE_AT) {
            const ends = tieEnds.get(head) ?? tieEnds.set(head, { a: new Set(), b: new Set(), at: new Set() }).get(head)!;
            (a.rel === WORK_RELATIONS.TIE_A ? ends.a : a.rel === WORK_RELATIONS.TIE_B ? ends.b : ends.at).add(v1);
        } else if (a.rel === WORK_RELATIONS.FRAME) setOf(tellers, head).add(v1);
        else if (a.rel === WORK_RELATIONS.FRAME_LISTENER) setOf(listeners, head).add(v1);
    }
    for (const [name, domain] of domains) if (domain === 'occ') occVars.add(rep(name));
    let contradictory = false;
    for (const o of occVars) {
        const m = moves.get(o);
        if (m === undefined) return { ok: false, reason: 'UNSUPPORTED_ITEM' }; // an occurrence with no move is no step
        if (m.size > 1) contradictory = true; // an occurrence has one move
    }
    for (const slots of fillers.values()) for (const f of slots.values()) if (f.size > 1) return { ok: false, reason: 'UNSUPPORTED_ITEM' };
    for (const [t, codes] of tieCodes) {
        const ends = tieEnds.get(t);
        if (codes.size > 1) contradictory = true; // a tie has one code
        if (ends === undefined || ends.a.size !== 1 || ends.b.size !== 1 || ends.at.size > 1) return { ok: false, reason: 'UNSUPPORTED_ITEM' };
    }
    for (const t of tieEnds.keys()) if (!tieCodes.has(t)) return { ok: false, reason: 'UNSUPPORTED_ITEM' };
    for (const [f, ts] of tellers) if (ts.size !== 1 || (listeners.get(f)?.size ?? 0) > 1) return { ok: false, reason: 'UNSUPPORTED_ITEM' };
    for (const f of listeners.keys()) if (!tellers.has(f)) return { ok: false, reason: 'UNSUPPORTED_ITEM' };
    for (const [name, domain] of domains) if (domain === 'frame' && !tellers.has(rep(name))) return { ok: false, reason: 'UNSUPPORTED_ITEM' };
    for (const [name, domain] of domains) if (domain === 'tie' && !tieCodes.has(rep(name))) return { ok: false, reason: 'UNSUPPORTED_ITEM' };

    // ---- Comparisons over the merged variables, closed; a closed pair (x, x) is a contradiction.
    const of = (kind: string) => comparisons.filter((k) => k.kind === kind).map((k) => [rep(k.a), rep(k.b)] as const);
    const before = transitiveClosure(of('BEFORE'));
    const story = transitiveClosure(of('STORY'));
    const insideStated = of('INSIDE');
    const inside = insideClosure(insideStated);
    // A tie's two ends are two entities in every work (the input shape refuses `TIE_SELF`), so they are DISTINCT here;
    // a tie whose ends SAME made one variable is then a DISTINCT (x, x), a contradiction.
    const tieEndPairs = [...tieEnds.values()].map((e) => [[...e.a][0], [...e.b][0]] as const);
    // The engine refuses INSIDE(f, f) for a frame f, so the two frames of a stated INSIDE between frames are DISTINCT;
    // one stated from a frame to itself is a DISTINCT (f, f), a contradiction.
    const frameApart = insideStated.filter(([a]) => domains.get(a) === 'frame');
    const distinct = [...of('DISTINCT'), ...tieEndPairs, ...frameApart];
    if (contradictory || before.some(([a, b]) => a === b) || story.some(([a, b]) => a === b) || distinct.some(([a, b]) => a === b)) return { ok: false, reason: 'CONTRADICTORY' };

    const mergedDomains = new Map<string, QueryDomain>();
    for (const [name, domain] of domains) mergedDomains.set(rep(name), domain);
    return { ok: true, query: assemble({ domains: mergedDomains, atoms: merged, before, story, inside, distinct }) };
}

// ─── Entailment and removal ─────────────────────────────────────────────────────────────────────────────────────────

export type EntailedKind = 'BEFORE' | 'STORY' | 'INSIDE' | 'DISTINCT';

/**
 * Whether the query entails `kind(a, b)` over every work: a lookup in the closed relations, DISTINCT read in either
 * order, and INSIDE as the engine reads it: an occurrence in a frame's span, or a frame in ANOTHER frame's span, so an
 * INSIDE between frames is entailed only with its span containment and its two frames DISTINCT (never INSIDE(f, f)).
 */
export function entailed(q: PatternQuery, kind: EntailedKind, a: number, b: number): boolean {
    const has = (list: readonly Pair[], x: number, y: number) => list.some(([p, r]) => p === x && r === y);
    switch (kind) {
        case 'BEFORE':
            return has(q.before, a, b);
        case 'STORY':
            return has(q.story, a, b);
        case 'INSIDE':
            return has(q.inside, a, b) && (q.vars[a]?.domain !== 'frame' || entailed(q, 'DISTINCT', a, b));
        case 'DISTINCT':
            return a !== b && has(q.distinct, Math.min(a, b), Math.max(a, b));
    }
}

/**
 * The query without one unit: the unit's atoms, and for a step every tie's `at` that names it, dropped; then every
 * variable no atom names, with its comparisons, dropped. The comparisons were closed, so their restriction to the
 * remaining variables still holds every order the removed variables carried between the others; a span containment
 * between two frames that only a removed frame stated is dropped too (`writableFrameSpans`), so the result can always
 * be written as a pattern.
 */
export function removeUnit(q: PatternQuery, unitIndex: number): PatternQuery {
    const unit = q.units[unitIndex];
    if (unit === undefined) throw new RangeError('removeUnit: no such unit');
    const named = namedOf(q);
    const anchor = q.vars[unit.anchor].name;
    const firstIs = (a: NamedQuery['atoms'][number]) => 'v' in a.args[0] && a.args[0].v === anchor;
    const atoms = named.atoms.filter((a) => {
        if (firstIs(a)) return false;
        if (unit.kind === 'STEP' && a.rel === WORK_RELATIONS.TIE_AT && 'v' in a.args[1] && a.args[1].v === anchor) return false;
        return true;
    });
    return writableFrameSpans(assemble({ ...named, atoms }));
}
