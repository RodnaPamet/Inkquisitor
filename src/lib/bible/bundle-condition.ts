/**
 * A condition as the bible's bundle writes it (12.3, D74): the same tree, each atom naming its entry by SLUG,
 * `{ is, to, atLeast }`, as a relation's `to` does, since a bundle holds no id. An atom whose entry was deleted has no slug
 * and is written `to: null`: the export of a broken condition imports back broken, as it was, rather than refusing the
 * whole bundle or losing the condition.
 *
 * Reading back is in two steps, because a slug becomes an id only once every element of the bundle has one: the shape as
 * the file is checked, then `idsOfBundleCondition` when the ids stand.
 */
import { GONE_ID, conditionSentence, mapAtoms, parseConditionTree, readAtomMembers, type Condition, type ConditionIs, type ConditionRefusal, type EntryNames, type Tree } from './condition';
import type { FieldValue } from './field-values';
import { isConditionValue } from './value-shape';

export interface BundleAtom {
    is: ConditionIs;
    to: string | null;
    atLeast: number;
}
export type BundleCondition = Tree<BundleAtom>;

/**
 * A field's value as a bundle carries it: a condition by slug, everything else as stored. `bundleFieldValue` is the one
 * maker of it from a stored value. (The type also takes a stored `FieldValue`, which the product's own bundles are written
 * with; none of those holds a condition.)
 */
export type BundleFieldValue = FieldValue | BundleCondition;

/** The members only a condition has: what tells one from a list of text in a file. */
export function looksLikeBundleCondition(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value) && ('all' in value || 'any' in value || 'is' in value);
}

export function isBundleCondition(value: BundleFieldValue | null | undefined): value is BundleCondition {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read a file's condition within the bounds, or why it is none. */
export function parseBundleCondition(input: unknown): { ok: true; value: BundleCondition } | { ok: false; reason: ConditionRefusal } {
    return parseConditionTree<BundleAtom>(input, (raw) => {
        const m = readAtomMembers(raw, 'to');
        return m !== null && (m.ref === null || typeof m.ref === 'string') ? { is: m.is, to: m.ref, atLeast: m.atLeast } : null;
    });
}

/** The stored value as the bundle writes it; `slugOf` answers undefined for an entry that is gone. */
export function bundleFieldValue(value: FieldValue, slugOf: (id: string) => string | undefined): BundleFieldValue {
    if (!isConditionValue(value)) return value;
    return mapAtoms<BundleAtom>(value, (a) => ({ is: a.is, to: slugOf(a.id) ?? null, atLeast: a.atLeast }));
}

const isBundleAtom = (c: BundleCondition): c is BundleAtom => 'is' in c;

/** Every atom of the file's condition, in order. */
export function bundleAtoms(c: BundleCondition): BundleAtom[] {
    if (isBundleAtom(c)) return [c];
    return ('all' in c ? c.all : c.any).flatMap(bundleAtoms);
}

/** The file's condition with ids: `idOf` answers every slug (the importer has refused one that names nothing). */
export function idsOfBundleCondition(c: BundleCondition, idOf: (slug: string) => string | undefined): Condition {
    if (isBundleAtom(c)) return { atLeast: c.atLeast, id: (c.to === null ? undefined : idOf(c.to)) ?? GONE_ID, is: c.is };
    return 'all' in c ? { all: c.all.map((i) => idsOfBundleCondition(i, idOf)) } : { any: c.any.map((i) => idsOfBundleCondition(i, idOf)) };
}

/**
 * Whether the stored condition is the file's already. A broken atom's id is lost in the file, so the two are compared as a
 * bundle writes them: a bundle imported again over the same bible changes nothing.
 */
export function sameAsBundleCondition(stored: Condition, file: BundleCondition, slugOf: (id: string) => string | undefined): boolean {
    return JSON.stringify(bundleFieldValue(stored, slugOf)) === JSON.stringify(file);
}

/** The file's condition as the sentence, its entries named by slug (`names`: slug to name). */
export function bundleConditionSentence(c: BundleCondition, names: EntryNames): string {
    const bySlug = (node: BundleCondition): Condition => {
        // No slug is empty, so an entry that is gone finds no name.
        if (isBundleAtom(node)) return { atLeast: node.atLeast, id: node.to ?? '', is: node.is };
        return 'all' in node ? { all: node.all.map(bySlug) } : { any: node.any.map(bySlug) };
    };
    return conditionSentence(bySlug(c), names);
}
