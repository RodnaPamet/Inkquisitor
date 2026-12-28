/**
 * `compile`: a program's JSON to the compiled program both evaluators read, or its refusals by code (Phase 8.0,
 * COMPILE REFUSALS).
 *
 *   MALFORMED_PROGRAM       the JSON fails the strict schema, names two things alike, reads a REAL head in a body,
 *                           names one rank for both orders, or gives a NOT_BETWEEN a `between` that is not its own
 *                           fresh variable (ours: the spec's eight codes assume a well-formed program)
 *   UNKNOWN_RELATION        an atom, closure, order or frame names nothing declared
 *   ARITY_TOO_LARGE         an input past 2 columns, a derived head (an auxiliary one included) past 4
 *   RULE_TOO_LARGE          a rule past 16 atoms, positive or negated: a NOT's or NOT_BETWEEN's inner atoms counted one
 *                           by one, comparisons and closures not at all
 *   PROGRAM_TOO_LARGE       past 64 equations once every NOT has become its auxiliary rule
 *   DOMAIN_MISMATCH         a variable, a head column or an atom that cannot have one domain (an atom's arity too)
 *   UNSTRATIFIED_NEGATION   a negation (or a closure) over a head of its own recursive stratum
 *   UNSAFE_VARIABLE         a variable no positive atom binds (a closure binds its target once its source is bound)
 *   REAL_RECURSION_REFUSED  a REAL head in a recursive stratum
 *
 * A NOT is compiled to `not:<rule>:<item>(shared) ← guards, inner items` and one negated atom; a NOT_BETWEEN to
 * `not:<rule>:<item>(start, end, …) ← guards, inner items, BEFORE(start, between), BEFORE(between, end)`. The SHARED
 * variables are the inner variables the rest of the rule also names (a NOT_BETWEEN's start and end always); a shared
 * variable no inner atom binds is GUARDED by the first atom of the outer rule that names it (or, failing one, the first
 * closure reaching it, its source guarded in turn), so the auxiliary rule is safe and its head is the inner existence
 * restricted to bindings the outer rule can make. A guard that does not read the rule's own head, directly or through
 * the heads it depends on, is preferred, since a guard over its own recursion would make the negation unstratified
 * though nothing negated depends on it; only when every candidate is recursive is the first one taken (and the
 * negation refused). A guard holds for every binding the NOT is probed with, so its relation's absence is not the
 * auxiliary head's: it is marked `guard` and left out of the head's absence. Safety and stratification are checked on
 * the compiled program and reported against the original rule and item.
 *
 * A REAL head keeps a count as its value; read as an atom it would count one per row, not its value, so it is an output
 * only, and a rule reading it (an atom, a negation, a closure) is refused, `REAL_HEAD_READ`.
 */
import { ProgramSchema, type BodyItem, type InnerItem, type Program, type Term } from './schema';
import type { CItem, CompiledProgram, CRank, CRelation, CRule, CStratum, CTerm, CVar } from './compiled';
import { itemVars } from './compiled';
import { TL_HEAD_ARITY_MAX, TL_INPUT_ARITY_MAX, TL_PROGRAM_EQUATIONS_MAX, TL_RULE_ATOMS_MAX } from './constants';

export type RefusalCode =
    | 'MALFORMED_PROGRAM'
    | 'UNKNOWN_RELATION'
    | 'ARITY_TOO_LARGE'
    | 'RULE_TOO_LARGE'
    | 'PROGRAM_TOO_LARGE'
    | 'DOMAIN_MISMATCH'
    | 'UNSTRATIFIED_NEGATION'
    | 'UNSAFE_VARIABLE'
    | 'REAL_RECURSION_REFUSED';

export interface CompileRefusal {
    readonly code: RefusalCode;
    /** The source rule (index into `program.rules`), when the refusal is about one. */
    readonly rule: number | null;
    /** The body item within it (a NOT or NOT_BETWEEN for its auxiliary rule's refusals). */
    readonly item: number | null;
    /** Names and codes only. */
    readonly detail: string;
}

export type CompileResult =
    | { readonly ok: true; readonly program: CompiledProgram }
    | { readonly ok: false; readonly refusals: readonly CompileRefusal[] };

class Refused extends Error {
    constructor(readonly refusals: CompileRefusal[]) {
        super('refused');
    }
}

function refusal(code: RefusalCode, rule: number | null, item: number | null, detail: string): CompileRefusal {
    return { code, rule, item, detail };
}

/** A rule before numbering: items over variable names, with its source. */
interface DraftItem {
    readonly kind: 'ATOM' | 'NEG' | 'BEFORE' | 'AFTER' | 'DISTINCT' | 'SAME' | 'INSIDE' | 'CLOSURE';
    readonly rel?: string;
    readonly args?: readonly Term[];
    readonly a?: string;
    readonly b?: string;
    readonly order?: 'TELLING' | 'STORY';
    /** The source item it reports refusals against. */
    readonly at: number;
    /** A copy of an outer item guarding a NOT's shared variable (see the header). */
    readonly guard?: true;
}

interface DraftRule {
    readonly head: string;
    readonly headArgs: readonly string[];
    readonly real: boolean;
    readonly items: readonly DraftItem[];
    readonly source: { readonly rule: number; readonly item: number | null };
}

function varsOfDraft(item: DraftItem): string[] {
    const out: string[] = [];
    const add = (v: string | undefined) => {
        if (v !== undefined && !out.includes(v)) out.push(v);
    };
    if (item.kind === 'ATOM' || item.kind === 'NEG') {
        for (const t of item.args ?? []) if ('var' in t) add(t.var);
    } else {
        add(item.a);
        add(item.b);
    }
    return out;
}

function draftOf(item: InnerItem | Exclude<BodyItem, { kind: 'NOT' | 'NOT_BETWEEN' }>, at: number): DraftItem {
    switch (item.kind) {
        case 'ATOM':
            return { kind: 'ATOM', rel: item.rel, args: item.args, at };
        case 'BEFORE':
        case 'AFTER':
            return { kind: item.kind, a: item.a, b: item.b, order: item.order, at };
        case 'DISTINCT':
        case 'SAME':
            return { kind: item.kind, a: item.a, b: item.b, at };
        case 'INSIDE':
            return { kind: 'INSIDE', a: item.item, b: item.frame, at };
        case 'CLOSURE':
            return { kind: 'CLOSURE', rel: item.rel, a: item.from, b: item.to, at };
    }
}

/** The variables a draft binds positively (atoms; a closure's target once its source is bound), to a fixpoint. */
function positivelyBound(items: readonly DraftItem[]): Set<string> {
    const bound = new Set<string>();
    for (const it of items) if (it.kind === 'ATOM') for (const v of varsOfDraft(it)) bound.add(v);
    let grew = true;
    while (grew) {
        grew = false;
        for (const it of items) {
            if (it.kind === 'CLOSURE' && bound.has(it.a!) && !bound.has(it.b!)) {
                bound.add(it.b!);
                grew = true;
            }
        }
    }
    return bound;
}

/**
 * Expand every NOT and NOT_BETWEEN of a source rule into an outer draft and its auxiliary drafts. `reachesHead(rel)`:
 * whether `rel` is the rule's head or a head that depends on it (a guard over it would be recursive).
 */
function expandRule(rule: Program['rules'][number], index: number, reachesHead: (rel: string) => boolean): DraftRule[] {
    const outerItems: DraftItem[] = [];
    const auxRules: DraftRule[] = [];
    const negations: { at: number; item: Extract<BodyItem, { kind: 'NOT' | 'NOT_BETWEEN' }> }[] = [];
    rule.body.forEach((item, at) => {
        if (item.kind === 'NOT' || item.kind === 'NOT_BETWEEN') negations.push({ at, item });
        else outerItems.push(draftOf(item, at));
    });
    // The outer variables, in their order: first appearance among the items outside every negation.
    const outerOrder: string[] = [];
    for (const it of outerItems) for (const v of varsOfDraft(it)) if (!outerOrder.includes(v)) outerOrder.push(v);
    for (const v of rule.head.args) if (!outerOrder.includes(v)) outerOrder.push(v);

    const finalOuter: DraftItem[] = [];
    let k = 0;
    rule.body.forEach((item, at) => {
        if (item.kind !== 'NOT' && item.kind !== 'NOT_BETWEEN') {
            finalOuter.push(outerItems[k++]);
            return;
        }
        const inner = item.items.map((i) => draftOf(i, at));
        if (item.kind === 'NOT_BETWEEN') {
            inner.push({ kind: 'BEFORE', a: item.start, b: item.between, order: item.order, at });
            inner.push({ kind: 'BEFORE', a: item.between, b: item.end, order: item.order, at });
        }
        const innerVars = new Set<string>();
        for (const it of inner) for (const v of varsOfDraft(it)) innerVars.add(v);
        const shared = outerOrder.filter((v) => innerVars.has(v));
        if (item.kind === 'NOT_BETWEEN') {
            for (const v of [item.start, item.end]) if (!shared.includes(v)) shared.push(v);
            shared.sort((x, y) => outerIndexOf(outerOrder, x) - outerIndexOf(outerOrder, y));
        }
        // Guards: for a shared variable no inner atom binds, the first outer atom naming it; failing that, the first
        // outer closure reaching it, whose own source is then guarded in turn.
        const guards: DraftItem[] = [];
        const guarded = new Set<DraftItem>();
        const pending = shared.filter((v) => !positivelyBound(inner).has(v));
        while (pending.length > 0) {
            const v = pending.shift()!;
            if (positivelyBound([...guards, ...inner]).has(v)) continue;
            const candidates = [...outerItems.filter((o) => o.kind === 'ATOM' && varsOfDraft(o).includes(v)), ...outerItems.filter((o) => o.kind === 'CLOSURE' && o.b === v)];
            const guard = candidates.find((o) => !reachesHead(o.rel!)) ?? candidates[0];
            if (!guard || guarded.has(guard)) continue;
            guarded.add(guard);
            guards.push({ ...guard, at, guard: true });
            if (guard.kind === 'CLOSURE') pending.push(guard.a!);
        }
        const name = `not:${index}:${at}`;
        auxRules.push({ head: name, headArgs: shared, real: false, items: [...guards, ...inner], source: { rule: index, item: at } });
        finalOuter.push({ kind: 'NEG', rel: name, args: shared.map((v) => ({ var: v })), at });
    });
    return [{ head: rule.head.rel, headArgs: rule.head.args, real: rule.head.real === true, items: finalOuter, source: { rule: index, item: null } }, ...auxRules];
}

function outerIndexOf(order: readonly string[], v: string): number {
    const i = order.indexOf(v);
    return i < 0 ? order.length : i;
}

/** The atoms of a rule, positive and negated: a NOT's or NOT_BETWEEN's inner atoms one by one, no comparison or closure. */
function atomCount(rule: Program['rules'][number]): number {
    let n = 0;
    for (const item of rule.body) {
        if (item.kind === 'ATOM') n++;
        else if (item.kind === 'NOT' || item.kind === 'NOT_BETWEEN') n += item.items.filter((i) => i.kind === 'ATOM').length;
    }
    return n;
}

/**
 * For each head name, the heads that depend on it (itself included): `dependents.get(h).has(g)` when g's rules read h,
 * directly or through other heads. Read from the source rules (atoms, closures and NOT inner atoms), before any NOT
 * is expanded, so a guard can be chosen that does not read its own rule's head.
 */
function headDependents(program: Program): Map<string, Set<string>> {
    const heads = new Set(program.rules.map((r) => r.head.rel));
    const readers = new Map<string, Set<string>>([...heads].map((h) => [h, new Set<string>()]));
    for (const rule of program.rules) {
        const read = (rel: string) => {
            if (heads.has(rel)) readers.get(rel)!.add(rule.head.rel);
        };
        for (const item of rule.body) {
            if (item.kind === 'ATOM' || item.kind === 'CLOSURE') read(item.rel);
            else if (item.kind === 'NOT' || item.kind === 'NOT_BETWEEN') for (const i of item.items) if (i.kind === 'ATOM') read(i.rel);
        }
    }
    const dependents = new Map<string, Set<string>>();
    for (const h of heads) {
        const seen = new Set<string>([h]);
        const queue = [h];
        while (queue.length > 0) {
            for (const g of readers.get(queue.shift()!)!) {
                if (seen.has(g)) continue;
                seen.add(g);
                queue.push(g);
            }
        }
        dependents.set(h, seen);
    }
    return dependents;
}

/** A union-find over domain slots: a derived head's column, a rule's variable; each class may carry one domain. */
class DomainUnion {
    private readonly parent: number[] = [];
    private readonly label: number[] = [];
    add(label = -1): number {
        this.parent.push(this.parent.length);
        this.label.push(label);
        return this.parent.length - 1;
    }
    find(x: number): number {
        while (this.parent[x] !== x) {
            this.parent[x] = this.parent[this.parent[x]];
            x = this.parent[x];
        }
        return x;
    }
    /** False when the two classes carry different domains. */
    union(x: number, y: number): boolean {
        const a = this.find(x);
        const b = this.find(y);
        if (a === b) return true;
        const la = this.label[a];
        const lb = this.label[b];
        if (la >= 0 && lb >= 0 && la !== lb) return false;
        this.parent[b] = a;
        this.label[a] = la >= 0 ? la : lb;
        return true;
    }
    /** False when the class already carries another domain. */
    fix(x: number, domain: number): boolean {
        const a = this.find(x);
        if (this.label[a] >= 0) return this.label[a] === domain;
        this.label[a] = domain;
        return true;
    }
    domainOf(x: number): number {
        return this.label[this.find(x)];
    }
}

export function compile(json: unknown): CompileResult {
    const parsed = ProgramSchema.safeParse(json);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return { ok: false, refusals: [refusal('MALFORMED_PROGRAM', null, null, `SCHEMA:${(issue?.path ?? []).join('.')}`)] };
    }
    try {
        return { ok: true, program: compileParsed(parsed.data) };
    } catch (e) {
        if (e instanceof Refused) return { ok: false, refusals: e.refusals };
        throw e;
    }
}

function compileParsed(program: Program): CompiledProgram {
    const refusals: CompileRefusal[] = [];
    const stop = () => {
        if (refusals.length > 0) throw new Refused(refusals);
    };

    // ---- Names and declarations.
    const domainNames: string[] = [];
    const domainId = (name: string): number => {
        let i = domainNames.indexOf(name);
        if (i < 0) {
            domainNames.push(name);
            i = domainNames.length - 1;
        }
        return i;
    };
    const declared = new Set<string>();
    const declare = (name: string, what: string) => {
        if (declared.has(name)) refusals.push(refusal('MALFORMED_PROGRAM', null, null, `DUPLICATE_${what}:${name}`));
        declared.add(name);
    };
    for (const input of program.inputs) {
        declare(input.name, 'INPUT');
        if (input.columns.length > TL_INPUT_ARITY_MAX) refusals.push(refusal('ARITY_TOO_LARGE', null, null, `INPUT:${input.name}`));
        input.columns.forEach(domainId);
    }
    const rankDecls = program.ranks ?? [];
    for (const rank of rankDecls) {
        declare(rank.name, 'RANK');
        domainId(rank.domain);
    }
    const rankIndex = new Map(rankDecls.map((r, i) => [r.name, i]));
    const orderRank: Record<'TELLING' | 'STORY', number> = { TELLING: -1, STORY: -1 };
    for (const order of ['TELLING', 'STORY'] as const) {
        const name = program.orders?.[order];
        if (name === undefined) continue;
        const r = rankIndex.get(name);
        if (r === undefined) refusals.push(refusal('UNKNOWN_RELATION', null, null, `ORDER:${order}:${name}`));
        else orderRank[order] = r;
    }
    // One rank for both orders would let a TELLING constraint be checked against story order: the two stay apart (D64).
    if (orderRank.TELLING >= 0 && orderRank.TELLING === orderRank.STORY) {
        refusals.push(refusal('MALFORMED_PROGRAM', null, null, `ORDERS_SHARE_A_RANK:${rankDecls[orderRank.TELLING].name}`));
    }
    let frames: { start: number; end: number; order: 'TELLING' | 'STORY' } | null = null;
    if (program.frames) {
        const start = rankIndex.get(program.frames.start);
        const end = rankIndex.get(program.frames.end);
        if (start === undefined) refusals.push(refusal('UNKNOWN_RELATION', null, null, `FRAME_START:${program.frames.start}`));
        if (end === undefined) refusals.push(refusal('UNKNOWN_RELATION', null, null, `FRAME_END:${program.frames.end}`));
        if (start !== undefined && end !== undefined) {
            if (rankDecls[start].domain !== rankDecls[end].domain) refusals.push(refusal('DOMAIN_MISMATCH', null, null, 'FRAME_SPAN'));
            frames = { start, end, order: program.frames.order };
            const point = orderRank[program.frames.order];
            if (point < 0) refusals.push(refusal('UNKNOWN_RELATION', null, null, `FRAME_ORDER:${program.frames.order}`));
            else if (rankDecls[point].domain === rankDecls[start].domain) refusals.push(refusal('MALFORMED_PROGRAM', null, null, 'FRAME_DOMAIN_IS_POINT_DOMAIN'));
        }
    }
    if (program.rules.length > TL_PROGRAM_EQUATIONS_MAX) refusals.push(refusal('PROGRAM_TOO_LARGE', null, null, `RULES:${program.rules.length}`));
    program.rules.forEach((rule, r) => {
        if (atomCount(rule) > TL_RULE_ATOMS_MAX) refusals.push(refusal('RULE_TOO_LARGE', r, null, `ATOMS:${atomCount(rule)}`));
        if (rule.head.args.length > TL_HEAD_ARITY_MAX) refusals.push(refusal('ARITY_TOO_LARGE', r, null, `HEAD:${rule.head.rel}`));
        if (declared.has(rule.head.rel)) refusals.push(refusal('MALFORMED_PROGRAM', r, null, `HEAD_REDEFINES_INPUT:${rule.head.rel}`));
        // A NOT_BETWEEN's `between` is its own variable: named outside the item it would be a shared (bound) variable,
        // and as its start or end "strictly between" would never hold, so the item would mean something it does not say.
        const outside = new Set<string>(rule.head.args);
        rule.body.forEach((item, at) => {
            if (item.kind !== 'NOT' && item.kind !== 'NOT_BETWEEN') for (const v of varsOfDraft(draftOf(item, at))) outside.add(v);
        });
        rule.body.forEach((item, at) => {
            if (item.kind !== 'NOT_BETWEEN') return;
            if (item.between === item.start || item.between === item.end || outside.has(item.between)) {
                refusals.push(refusal('MALFORMED_PROGRAM', r, at, `NOT_BETWEEN_NOT_FRESH:${item.between}`));
            }
        });
    });
    stop();

    // ---- Expansion (every NOT becomes an auxiliary rule) and the relation table.
    const dependents = headDependents(program);
    const drafts: DraftRule[] = program.rules.flatMap((rule, r) => expandRule(rule, r, (rel) => dependents.get(rel)?.has(rule.head.rel) === true));
    if (drafts.length > TL_PROGRAM_EQUATIONS_MAX) refusals.push(refusal('PROGRAM_TOO_LARGE', null, null, `EQUATIONS:${drafts.length}`));
    interface RelDraft {
        name: string;
        derived: boolean;
        arity: number;
        domains: number[];
        status: 'CLOSED' | 'EXTRACTED' | null;
        aux: boolean;
        real: boolean;
        rules: number[];
    }
    const rels: RelDraft[] = program.inputs.map((input) => ({
        name: input.name,
        derived: false,
        arity: input.columns.length,
        domains: input.columns.map(domainId),
        status: input.kind,
        aux: false,
        real: false,
        rules: [],
    }));
    const relIndex = new Map(rels.map((r, i) => [r.name, i]));
    drafts.forEach((d, i) => {
        let id = relIndex.get(d.head);
        if (id === undefined) {
            id = rels.length;
            rels.push({ name: d.head, derived: true, arity: d.headArgs.length, domains: [], status: null, aux: d.head.startsWith('not:'), real: d.real, rules: [] });
            relIndex.set(d.head, id);
        }
        const rel = rels[id];
        if (rel.arity !== d.headArgs.length) refusals.push(refusal('DOMAIN_MISMATCH', d.source.rule, d.source.item, `HEAD_ARITY:${d.head}`));
        if (rel.real !== d.real) refusals.push(refusal('MALFORMED_PROGRAM', d.source.rule, d.source.item, `HEAD_REAL_DISAGREES:${d.head}`));
        if (d.headArgs.length > TL_HEAD_ARITY_MAX) refusals.push(refusal('ARITY_TOO_LARGE', d.source.rule, d.source.item, `HEAD:${d.head}`));
        rel.rules.push(i);
    });
    stop();

    // ---- Relations named, arities, orders, frames (UNKNOWN_RELATION, DOMAIN_MISMATCH by arity).
    for (const d of drafts) {
        for (const it of d.items) {
            if (it.kind === 'ATOM' || it.kind === 'NEG' || it.kind === 'CLOSURE') {
                const id = relIndex.get(it.rel!);
                if (id === undefined) {
                    refusals.push(refusal('UNKNOWN_RELATION', d.source.rule, it.at, `RELATION:${it.rel}`));
                    continue;
                }
                const want = it.kind === 'CLOSURE' ? 2 : (it.args?.length ?? 0);
                if (rels[id].arity !== want) refusals.push(refusal('DOMAIN_MISMATCH', d.source.rule, it.at, `ARITY:${it.rel}`));
            }
            if ((it.kind === 'BEFORE' || it.kind === 'AFTER') && orderRank[it.order!] < 0) {
                refusals.push(refusal('UNKNOWN_RELATION', d.source.rule, it.at, `ORDER:${it.order}`));
            }
            if (it.kind === 'INSIDE' && frames === null) refusals.push(refusal('UNKNOWN_RELATION', d.source.rule, it.at, 'FRAMES'));
        }
    }
    stop();

    // ---- Safety on the compiled drafts.
    for (const d of drafts) {
        const bound = positivelyBound(d.items);
        const need = new Set<string>(d.headArgs);
        for (const it of d.items) for (const v of varsOfDraft(it)) need.add(v);
        for (const v of need) {
            if (bound.has(v)) continue;
            const where = d.items.find((it) => varsOfDraft(it).includes(v))?.at ?? null;
            refusals.push(refusal('UNSAFE_VARIABLE', d.source.rule, d.source.item ?? where, `VARIABLE:${v}`));
        }
    }
    stop();

    // ---- Number the variables, items and heads; infer domains.
    const unionFind = new DomainUnion();
    const columnSlot: number[][] = rels.map((rel) => rel.domains.length > 0 || !rel.derived
        ? rel.domains.map((dom) => unionFind.add(dom))
        : Array.from({ length: rel.arity }, () => unionFind.add()));
    const numbered = drafts.map((d, ruleIndex) => {
        const names: string[] = [];
        const slot: number[] = [];
        const varOf = (name: string): number => {
            let i = names.indexOf(name);
            if (i < 0) {
                names.push(name);
                slot.push(unionFind.add());
                i = names.length - 1;
            }
            return i;
        };
        for (const it of d.items) for (const v of varsOfDraft(it)) varOf(v);
        for (const v of d.headArgs) varOf(v);
        const term = (t: Term): CTerm => ('var' in t ? { v: varOf(t.var) } : { c: t.const });
        const items: CItem[] = d.items.map((it): CItem => {
            switch (it.kind) {
                case 'ATOM':
                    return { t: 'ATOM', rel: relIndex.get(it.rel!)!, args: it.args!.map(term), recursive: false, ...(it.guard ? { guard: true as const } : {}) };
                case 'NEG':
                    return { t: 'NEG', rel: relIndex.get(it.rel!)!, args: it.args!.map(term) };
                case 'BEFORE':
                case 'AFTER':
                    return { t: 'ORDER', after: it.kind === 'AFTER', a: varOf(it.a!), b: varOf(it.b!), rank: orderRank[it.order!], order: it.order! };
                case 'DISTINCT':
                case 'SAME':
                    return { t: 'ID', same: it.kind === 'SAME', a: varOf(it.a!), b: varOf(it.b!) };
                case 'INSIDE':
                    return { t: 'INSIDE', item: varOf(it.a!), frame: varOf(it.b!), itemIsFrame: false, pointRank: orderRank[frames!.order], startRank: frames!.start, endRank: frames!.end };
                case 'CLOSURE':
                    return { t: 'CLOSURE', rel: relIndex.get(it.rel!)!, from: varOf(it.a!), to: varOf(it.b!), ...(it.guard ? { guard: true as const } : {}) };
            }
        });
        const headId = relIndex.get(d.head)!;
        const mismatch = (at: number | null, what: string) => refusals.push(refusal('DOMAIN_MISMATCH', d.source.rule, d.source.item ?? at, what));
        d.items.forEach((it, k) => {
            const item = items[k];
            if (item.t === 'ATOM' || item.t === 'NEG') {
                item.args.forEach((a, col) => {
                    if ('v' in a && !unionFind.union(columnSlot[item.rel][col], slot[a.v])) mismatch(it.at, `COLUMN:${rels[item.rel].name}:${col}`);
                });
            } else if (item.t === 'ORDER') {
                const dom = rankDecls[item.rank] ? domainId(rankDecls[item.rank].domain) : -1;
                if (!unionFind.fix(slot[item.a], dom) || !unionFind.fix(slot[item.b], dom)) mismatch(it.at, `ORDER:${item.order}`);
            } else if (item.t === 'ID') {
                if (!unionFind.union(slot[item.a], slot[item.b])) mismatch(it.at, d.items[k].kind);
            } else if (item.t === 'INSIDE') {
                if (!unionFind.fix(slot[item.frame], domainId(rankDecls[frames!.start].domain))) mismatch(it.at, 'INSIDE_FRAME');
            } else if (item.t === 'CLOSURE') {
                const [c0, c1] = columnSlot[item.rel];
                if (!unionFind.union(c0, c1)) mismatch(it.at, `CLOSURE_COLUMNS:${rels[item.rel].name}`);
                if (!unionFind.union(c0, slot[item.from]) || !unionFind.union(c0, slot[item.to])) mismatch(it.at, `CLOSURE:${rels[item.rel].name}`);
            }
        });
        d.headArgs.forEach((v, col) => {
            if (!unionFind.union(columnSlot[headId][col], slot[varOf(v)])) mismatch(null, `HEAD_COLUMN:${d.head}:${col}`);
        });
        return { d, ruleIndex, names, slot, items, headId };
    });
    stop();

    // Resolve every domain; INSIDE's item reads a point or a frame by its domain.
    const relations0 = rels.map((rel, id) => ({ ...rel, domains: columnSlot[id].map((s) => unionFind.domainOf(s)) }));
    for (const rel of relations0) {
        if (rel.derived && rel.domains.some((x) => x < 0)) refusals.push(refusal('DOMAIN_MISMATCH', null, null, `UNGROUNDED_HEAD:${rel.name}`));
    }
    const pointDomain = frames && orderRank[frames.order] >= 0 ? domainId(rankDecls[orderRank[frames.order]].domain) : -1;
    const frameDomain = frames ? domainId(rankDecls[frames.start].domain) : -1;
    const rules0 = numbered.map(({ d, ruleIndex, names, slot, items, headId }) => {
        const vars: CVar[] = names.map((name, i) => ({ name, domain: unionFind.domainOf(slot[i]) }));
        vars.forEach((v) => {
            if (v.domain < 0) refusals.push(refusal('DOMAIN_MISMATCH', d.source.rule, d.source.item, `UNGROUNDED:${v.name}`));
        });
        const fixed = items.map((item, k): CItem => {
            if (item.t !== 'INSIDE') return item;
            const dom = vars[item.item]?.domain;
            if (dom === frameDomain) return { ...item, itemIsFrame: true };
            if (dom !== pointDomain) refusals.push(refusal('DOMAIN_MISMATCH', d.source.rule, d.source.item ?? d.items[k].at, 'INSIDE_ITEM'));
            return item;
        });
        const headArgs = d.headArgs.map((v) => names.indexOf(v));
        return { index: ruleIndex, head: headId, headArgs, vars, items: fixed, itemSources: d.items.map((it) => it.at), source: d.source };
    });
    stop();

    // ---- Strata: strongly connected components of the head dependency graph, in a deterministic topological order.
    const nRel = relations0.length;
    const edges: { to: number; kind: 'ATOM' | 'NEG' | 'CLOSURE'; rule: number; at: number | null }[][] = Array.from({ length: nRel }, () => []);
    rules0.forEach((rule, i) => {
        rule.items.forEach((item, k) => {
            if ((item.t === 'ATOM' || item.t === 'NEG' || item.t === 'CLOSURE') && relations0[item.rel].derived) {
                edges[rule.head].push({ to: item.rel, kind: item.t, rule: i, at: drafts[i].items[k].at });
            }
        });
    });
    const sccOf = stronglyConnected(nRel, edges.map((es) => es.map((e) => e.to)));
    const sccCount = Math.max(-1, ...sccOf) + 1;
    const sccMembers: number[][] = Array.from({ length: sccCount }, () => []);
    sccOf.forEach((s, rel) => {
        if (s >= 0 && relations0[rel].derived) sccMembers[s].push(rel);
    });
    const recursiveScc = sccMembers.map((members) => members.length > 1 || members.some((m) => edges[m].some((e) => e.to === m)));
    for (let rel = 0; rel < nRel; rel++) {
        if (!relations0[rel].derived) continue;
        for (const e of edges[rel]) {
            if (sccOf[e.to] !== sccOf[rel]) continue;
            const src = drafts[e.rule].source;
            if (e.kind === 'NEG') refusals.push(refusal('UNSTRATIFIED_NEGATION', src.rule, src.item ?? e.at, `NEGATION:${relations0[e.to].name}`));
            if (e.kind === 'CLOSURE') refusals.push(refusal('MALFORMED_PROGRAM', src.rule, src.item ?? e.at, `CLOSURE_IN_CYCLE:${relations0[e.to].name}`));
        }
        if (relations0[rel].real && recursiveScc[sccOf[rel]]) {
            const firstRule = relations0[rel].rules[0];
            refusals.push(refusal('REAL_RECURSION_REFUSED', drafts[firstRule].source.rule, drafts[firstRule].source.item, `HEAD:${relations0[rel].name}`));
        }
    }
    // A REAL head read in another head's body (its own recursion is REAL_RECURSION_REFUSED above). A guard copies an
    // outer item, whose own refusal names it.
    rules0.forEach((rule, i) => {
        rule.items.forEach((item, k) => {
            if (item.t !== 'ATOM' && item.t !== 'NEG' && item.t !== 'CLOSURE') return;
            if (!relations0[item.rel].real || sccOf[item.rel] === sccOf[rule.head] || ('guard' in item && item.guard)) return;
            const src = drafts[i].source;
            refusals.push(refusal('MALFORMED_PROGRAM', src.rule, src.item ?? drafts[i].items[k].at, `REAL_HEAD_READ:${relations0[item.rel].name}`));
        });
    });
    stop();
    // Topological order of the components: dependencies first; among the ready, the one whose first head appears first.
    const firstAppearance = (s: number) => Math.min(...sccMembers[s].map((m) => relations0[m].rules[0]));
    const depsOf = sccMembers.map((members, s) => new Set(members.flatMap((m) => edges[m].map((e) => sccOf[e.to])).filter((t) => t !== s)));
    const placed = new Set<number>();
    const order: number[] = [];
    const live = sccMembers.map((m, s) => s).filter((s) => sccMembers[s].length > 0);
    while (order.length < live.length) {
        const ready = live.filter((s) => !placed.has(s) && [...depsOf[s]].every((t) => placed.has(t)));
        ready.sort((x, y) => firstAppearance(x) - firstAppearance(y));
        const next = ready[0];
        if (next === undefined) throw new Error('tensor-logic: the stratum graph is not acyclic');
        placed.add(next);
        order.push(next);
    }
    const stratumOf = new Map(order.map((s, i) => [s, i]));
    const strata: CStratum[] = order.map((s) => ({
        heads: [...sccMembers[s]].sort((a, b) => relations0[a].rules[0] - relations0[b].rules[0]),
        rules: sccMembers[s].flatMap((m) => relations0[m].rules).sort((a, b) => a - b),
        recursive: recursiveScc[s],
    }));

    const rules: CRule[] = rules0.map((rule) => {
        const scc = sccOf[rule.head];
        const items = rule.items.map((item): CItem => (item.t === 'ATOM' && relations0[item.rel].derived && sccOf[item.rel] === scc && recursiveScc[scc] ? { ...item, recursive: true } : item));
        const { acyclic, joinTree } = gyo(items);
        return { ...rule, items, acyclic, joinTree, recursive: items.some((it) => it.t === 'ATOM' && it.recursive) };
    });
    const relations: CRelation[] = relations0.map((rel, id) => ({
        id,
        name: rel.name,
        derived: rel.derived,
        arity: rel.arity,
        domains: rel.domains,
        status: rel.status,
        aux: rel.aux,
        real: rel.real,
        stratum: rel.derived ? stratumOf.get(sccOf[id])! : -1,
        recursive: rel.derived ? recursiveScc[sccOf[id]] : false,
        rules: rel.rules,
    }));
    const ranks: CRank[] = rankDecls.map((r, id) => ({ id, name: r.name, domain: domainId(r.domain), status: r.kind }));
    const userHeads = relations.filter((r) => r.derived && !r.aux).map((r) => r.id).sort((a, b) => cmpString(relations[a].name, relations[b].name));
    return { source: program, relations, ranks, domains: domainNames, rules, strata, userHeads };
}

export function cmpString(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** Tarjan's strongly connected components, numbered in discovery order; -1 never appears (every node gets one). */
function stronglyConnected(n: number, succ: readonly number[][]): number[] {
    const index = new Array<number>(n).fill(-1);
    const low = new Array<number>(n).fill(0);
    const onStack = new Array<boolean>(n).fill(false);
    const comp = new Array<number>(n).fill(-1);
    const stack: number[] = [];
    let counter = 0;
    let compCount = 0;
    const visit = (v: number) => {
        // Iterative to keep a deep program off the call stack.
        const work: { v: number; i: number }[] = [{ v, i: 0 }];
        index[v] = low[v] = counter++;
        stack.push(v);
        onStack[v] = true;
        while (work.length > 0) {
            const top = work[work.length - 1];
            const edges = succ[top.v];
            if (top.i < edges.length) {
                const w = edges[top.i++];
                if (index[w] < 0) {
                    index[w] = low[w] = counter++;
                    stack.push(w);
                    onStack[w] = true;
                    work.push({ v: w, i: 0 });
                } else if (onStack[w]) {
                    low[top.v] = Math.min(low[top.v], index[w]);
                }
                continue;
            }
            work.pop();
            if (work.length > 0) low[work[work.length - 1].v] = Math.min(low[work[work.length - 1].v], low[top.v]);
            if (low[top.v] === index[top.v]) {
                let w: number;
                do {
                    w = stack.pop()!;
                    onStack[w] = false;
                    comp[w] = compCount;
                } while (w !== top.v);
                compCount++;
            }
        }
    };
    for (let v = 0; v < n; v++) if (index[v] < 0) visit(v);
    return comp;
}

/**
 * GYO reduction over a rule's positive atoms (as hyperedges over their variables; a closure is a generator, not an
 * edge): ears (a
 * variable in one edge only) are removed, then an edge contained in another (the lowest-numbered first, its container
 * the lowest-numbered such) is removed with that container as its parent. Acyclic iff one edge is left.
 */
function gyo(items: readonly CItem[]): { acyclic: boolean; joinTree: { item: number; parent: number }[] } {
    const edges = new Map<number, Set<number>>();
    items.forEach((item, i) => {
        if (item.t === 'ATOM') edges.set(i, new Set(itemVars(item)));
    });
    const joinTree: { item: number; parent: number }[] = [];
    let changed = true;
    while (changed && edges.size > 1) {
        changed = false;
        const count = new Map<number, number>();
        for (const vs of edges.values()) for (const v of vs) count.set(v, (count.get(v) ?? 0) + 1);
        for (const vs of edges.values()) {
            for (const v of [...vs]) {
                if (count.get(v) === 1) {
                    vs.delete(v);
                    changed = true;
                }
            }
        }
        const keys = [...edges.keys()].sort((a, b) => a - b);
        outer: for (const e of keys) {
            const ev = edges.get(e)!;
            for (const f of keys) {
                if (f === e) continue;
                const fv = edges.get(f)!;
                if ([...ev].every((v) => fv.has(v))) {
                    joinTree.push({ item: e, parent: f });
                    edges.delete(e);
                    changed = true;
                    break outer;
                }
            }
        }
    }
    return { acyclic: edges.size <= 1, joinTree };
}
