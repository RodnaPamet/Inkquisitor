/**
 * A `condition`: what the player must have, have finished or have reached before a way opens (12.3, D74). Pure and
 * client-safe; the page, the write path and every reader use this one file.
 *
 *   { all: [...] }            every one of them
 *   { any: [...] }            at least one of them
 *   { is, id, atLeast }       an ATOM: HAS / DONE / REACHED an entry of this project, `atLeast` times
 *
 * BOUNDS. At most `CONDITION_DEPTH_MAX` levels (an atom is one, each "all of" / "any of" around it one more), at most
 * `CONDITION_ATOMS_MAX` atoms, lists of 1 to `CONDITION_LIST_MAX`. Two levels of list say everything: "either of these,
 * and all of those".
 *
 * THERE IS NO "NOT". A gate that closes again needs another tool, and a check of what can be reached (12.7) stays a loop
 * that only ever opens things.
 *
 * ATOMS HOLD IDS, never names: a rename moves no stored byte, and every reader words an atom with the name as it stands
 * (`conditionSentence`). An atom whose entry was deleted makes the condition BROKEN: it is worded as such, it is never
 * true and never open, and there is no function here that answers "met", so no reader can call it so. A restore keeps a
 * broken atom, and so does a save of a condition that already held it; no save adds one (`conditionReferenceRefusal`).
 *
 * `GONE_ID` is the id a broken atom takes when a bundle brings it in: a bundle holds slugs, and a deleted entry has none,
 * so its atom is written `to: null`. No entry can have this id, so the atom is broken wherever it is read.
 */
import { CONDITION_ATOM_KINDS, COUNTED_KINDS } from './condition-kinds';
import { CONDITION_WORDS } from '@/lib/game/wording';

export const CONDITION_IS = ['HAS', 'DONE', 'REACHED'] as const;
export type ConditionIs = (typeof CONDITION_IS)[number];

export interface ConditionAtom {
    is: ConditionIs;
    id: string;
    atLeast: number;
}
export type Condition = { all: Condition[] } | { any: Condition[] } | ConditionAtom;

export const CONDITION_DEPTH_MAX = 3;
export const CONDITION_ATOMS_MAX = 16;
export const CONDITION_LIST_MAX = 8;
/** The most of one thing an atom may ask for. */
export const CONDITION_AT_LEAST_MAX = 1_000_000;

/** A broken atom that came in from a bundle; shorter than any entry's id can be. */
export const GONE_ID = 'gone';

export type ConditionRefusal = 'CONDITION_SHAPE' | 'CONDITION_TOO_DEEP' | 'CONDITION_TOO_MANY' | 'CONDITION_KIND' | 'CONDITION_UNKNOWN_ELEMENT';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isAtom(c: Condition): c is ConditionAtom {
    return 'is' in c;
}

/** The list of an "all of" / "any of". */
export function conditionList(c: Exclude<Condition, ConditionAtom>): { join: 'all' | 'any'; items: Condition[] } {
    return 'all' in c ? { join: 'all', items: c.all } : { join: 'any', items: c.any };
}

type Parsed<A> = { ok: true; value: Tree<A> } | { ok: false; reason: ConditionRefusal };
export type Tree<A> = { all: Tree<A>[] } | { any: Tree<A>[] } | A;

const refuse = (reason: ConditionRefusal): { ok: false; reason: ConditionRefusal } => ({ ok: false, reason });

/**
 * Read a tree of lists over atoms, within the bounds, whatever an atom is (an id here, a slug in a bundle). The bounds are
 * asked before anything is descended into, so what is read never passes them however large the input is.
 */
export function parseConditionTree<A>(input: unknown, readAtom: (raw: Record<string, unknown>) => A | null): Parsed<A> {
    let atoms = 0;
    const read = (raw: unknown, level: number): Parsed<A> => {
        if (level > CONDITION_DEPTH_MAX) return refuse('CONDITION_TOO_DEEP');
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return refuse('CONDITION_SHAPE');
        const keys = Object.keys(raw);
        const join = keys.length === 1 && (keys[0] === 'all' || keys[0] === 'any') ? keys[0] : null;
        if (join === null) {
            const atom = readAtom(raw as Record<string, unknown>);
            if (atom === null) return refuse('CONDITION_SHAPE');
            atoms += 1;
            return atoms > CONDITION_ATOMS_MAX ? refuse('CONDITION_TOO_MANY') : { ok: true, value: atom };
        }
        const list = (raw as Record<string, unknown>)[join];
        if (!Array.isArray(list) || list.length === 0) return refuse('CONDITION_SHAPE');
        if (list.length > CONDITION_LIST_MAX) return refuse('CONDITION_TOO_MANY');
        const items: Tree<A>[] = [];
        for (const item of list) {
            const parsed = read(item, level + 1);
            if (!parsed.ok) return parsed;
            items.push(parsed.value);
        }
        return { ok: true, value: join === 'all' ? { all: items } : { any: items } };
    };
    return read(input, 1);
}

const isIs = (v: unknown): v is ConditionIs => (CONDITION_IS as readonly unknown[]).includes(v);
export const validAtLeast = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= CONDITION_AT_LEAST_MAX;

/** An atom's three members and no other, with the member that names the entry read by the caller. */
export function readAtomMembers(raw: Record<string, unknown>, names: string): { is: ConditionIs; ref: unknown; atLeast: number } | null {
    if (Object.keys(raw).length !== 3 || !isIs(raw.is) || !(names in raw) || !validAtLeast(raw.atLeast)) return null;
    return { is: raw.is, ref: raw[names], atLeast: raw.atLeast };
}

/** The condition this value is, within its bounds, or why it is none. Its members come back in canonical (sorted) order. */
export function parseCondition(input: unknown): { ok: true; value: Condition } | { ok: false; reason: ConditionRefusal } {
    return parseConditionTree<ConditionAtom>(input, (raw) => {
        const m = readAtomMembers(raw, 'id');
        return m !== null && typeof m.ref === 'string' && ID.test(m.ref) ? { atLeast: m.atLeast, id: m.ref, is: m.is } : null;
    });
}

export function isCondition(value: unknown): value is Condition {
    return parseCondition(value).ok;
}

/** Every atom, in the author's order. */
export function conditionAtoms(c: Condition): ConditionAtom[] {
    return isAtom(c) ? [c] : conditionList(c).items.flatMap(conditionAtoms);
}

/** Each atom replaced, the tree and its order kept. */
export function mapAtoms<A>(c: Condition, change: (atom: ConditionAtom) => A): Tree<A> {
    if (isAtom(c)) return change(c);
    const { join, items } = conditionList(c);
    const next = items.map((i) => mapAtoms(i, change));
    return join === 'all' ? { all: next } : { any: next };
}

/** The one text of a condition: members in sorted order, the author's order of the list kept. What is stored, and what two conditions are compared by. */
export function canonicalCondition(c: Condition): string {
    return JSON.stringify(mapAtoms(c, (a) => ({ atLeast: a.atLeast, id: a.id, is: a.is })));
}

const atomKey = (a: ConditionAtom): string => `${a.is}:${a.id}:${a.atLeast}`;

/**
 * Whether every atom names an entry it may: `kindOf` answers the kind of an entry of THIS project, and undefined for any
 * other id (another project's is an unknown id, said the same way). An entry that is gone is refused too, unless one of
 * `held` (the condition the field already has; for a restore or an import, the one brought back) holds that very atom.
 */
export function conditionReferenceRefusal(c: Condition, kindOf: (id: string) => string | undefined, held: readonly Condition[]): 'CONDITION_KIND' | 'CONDITION_UNKNOWN_ELEMENT' | null {
    const kept = new Set(held.flatMap(conditionAtoms).map(atomKey));
    for (const atom of conditionAtoms(c)) {
        const kind = kindOf(atom.id);
        if (kind === undefined) {
            if (!kept.has(atomKey(atom))) return 'CONDITION_UNKNOWN_ELEMENT';
            continue;
        }
        if (!CONDITION_ATOM_KINDS[atom.is].includes(kind)) return 'CONDITION_KIND';
        if (atom.atLeast > 1 && !COUNTED_KINDS.includes(kind)) return 'CONDITION_KIND';
    }
    return null;
}

/** The names a reader words atoms with: an entry that stands has one, a deleted one has none. */
export type EntryNames = ReadonlyMap<string, string>;

/** The atoms whose entry is gone. A condition with one is BROKEN: never true, never open. */
export function brokenAtoms(c: Condition, names: Pick<EntryNames, 'has'>): ConditionAtom[] {
    return conditionAtoms(c).filter((a) => !names.has(a.id));
}

function atomSentence(atom: ConditionAtom, names: Pick<EntryNames, 'get'>): string {
    const name = names.get(atom.id);
    if (name === undefined) return CONDITION_WORDS.gone;
    if (atom.is === 'DONE') return CONDITION_WORDS.done(name);
    if (atom.is === 'REACHED') return CONDITION_WORDS.reached(name);
    return CONDITION_WORDS.has(name, atom.atLeast);
}

/**
 * The condition as one sentence, with the names as they stand: "Grapple Hook, or both Lamp and Rope". A list inside a list
 * says how it joins ("both", "all of", "either", "any of"), so the sentence reads one way only.
 */
export function conditionSentence(c: Condition, names: Pick<EntryNames, 'get'>): string {
    const say = (node: Condition, inner: boolean): string => {
        if (isAtom(node)) return atomSentence(node, names);
        const { join, items } = conditionList(node);
        if (items.length === 1) return say(items[0]!, inner);
        const parts = items.map((i) => say(i, true));
        const word = join === 'all' ? CONDITION_WORDS.and : CONDITION_WORDS.or;
        // A comma before the last word when a part is itself a list, so its own "and" is not read as this one's.
        const comma = items.some((i) => !isAtom(i));
        const joined = parts.length === 2 && !comma ? `${parts[0]} ${word} ${parts[1]}` : `${parts.slice(0, -1).join(', ')}${comma ? ',' : ''} ${word} ${parts.at(-1)}`;
        if (!inner) return joined;
        const two = parts.length === 2;
        const opening = join === 'all' ? (two ? CONDITION_WORDS.bothOf : CONDITION_WORDS.allOf) : two ? CONDITION_WORDS.eitherOf : CONDITION_WORDS.anyOf;
        return `${opening} ${joined}`;
    };
    return say(c, false);
}

/**
 * THE LINKS BESIDE A CONDITION. A link says "this helps"; the condition says how they combine. So every atom should have
 * its link to what it opens: `opens` (from the thing to what it opens), `opened_by` (from what is opened to the quest) or
 * `requires` (from a quest to the quest before it).
 */
export interface OpeningLink {
    type: string;
    fromElementId: string;
    toElementId: string;
}

/** The link types that say one entry opens another; everything else says nothing about a condition. */
export const OPENING_LINK_TYPES: readonly string[] = ['opens', 'opened_by', 'requires'];

/** The entries whose link says they open `openedId`. */
export function openersOf(openedId: string, links: readonly OpeningLink[]): Set<string> {
    const out = new Set<string>();
    for (const l of links) {
        if (l.type === 'opens' && l.toElementId === openedId) out.add(l.fromElementId);
        if ((l.type === 'opened_by' || l.type === 'requires') && l.fromElementId === openedId) out.add(l.toElementId);
    }
    return out;
}

/** The atoms with no link that says they open it: a note on the page, never a refusal (an import writes fields before links). */
export function unlinkedAtoms(c: Condition, openers: ReadonlySet<string>): ConditionAtom[] {
    return conditionAtoms(c).filter((a) => !openers.has(a.id));
}

/** Several things open it and nothing says how they combine: "not decided", never "open" and never "any of them". */
export function notDecided(c: Condition | null, openers: ReadonlySet<string>): boolean {
    return c === null && openers.size > 1;
}
