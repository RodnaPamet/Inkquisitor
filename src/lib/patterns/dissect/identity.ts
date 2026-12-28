/**
 * WHO IS WHO ACROSS A WORK'S CALLS (Phase 8.1; rules 1 and 4, D70): the registry of a work's entities, and how each
 * call's entities are resolved against it BY CODE, never by the model's tag alone, and never merged on a name.
 *
 * THE REGISTRY holds every entity the work has: SEEDED ones (8.2's reviewed figures; an author's bible in 8.5b; a
 * case's entities in 8.1's evaluation) and DECLARED ones (minted for an entity a call declared that the block did not
 * show). Each carries its IDENTITY KEYS: `name:<name key>` for its name and for each reviewed alias of it, and
 * `figure:<id>` when the figures table names it (`identityKeysOf`), the name key being the bible's (`nameKey`: case,
 * look-alike letters, format characters and a leading article ignored).
 *
 * RESOLUTION (`resolveCallEntities`), for one call whose answer the validator has kept:
 *   - a shown tag `E<n>` is the shown entity's registry key;
 *   - a declared tag `N<n>`, in output order, is MINTED a key of its own. When its identity keys meet any entity's
 *     (an earlier call's or unit's, a seed, a shown entity, or an earlier `N` of this same call), it is minted
 *     UNRESOLVED, naming those it collides with, for a person to review: two different figures do share names (the
 *     Odyssey has two of one name), so a collision is never read as the same figure;
 *   - every entity the call bound or declared is marked seen, which is the recency the next call's block reads.
 *
 * KEYS. An author's own work gets OPAQUE keys (`opaqueEntityKeys`: `e1`, `e2`, …), since a key reaches witnesses,
 * reports and logs and must never carry a word of the author's (rule 4). Only a public-domain catalogue work's keys are
 * slugs of the name (`nameSlugEntityKeys`: `e.<slug>`), so that a reviewer reads them; which minter a work gets is the
 * usecase's choice from the work, never a parameter a caller passes. Every key matches the input shape's key pattern.
 *
 * Client-safe: pure. A refusal is a code (`DISSECT_SEED_*`), never a sentence.
 */
import { nameKey } from '@/lib/enrichment/validate';
import { isRoleKind, type RoleKind } from '../vocabulary';
import { WORK_KEY_PATTERN } from '../input-shape';
import type { UnitIndex } from './unit-text';

// ─── The reviewed tables' view ──────────────────────────────────────────────────────────────────────────────────────

/** What the reviewed alias and figure tables say of a name (8.2's `aliases.json` and `figures.json`). */
export interface EntityLookup {
    /** The other names a name is known by, reviewed. */
    aliasesOf(name: string): readonly string[];
    /** The figure a name is, when the figures table says so unambiguously. */
    figureOf(name: string): string | null;
}

/** No tables: 8.1's own runs, and every work 8.2 has not reviewed. */
export const NO_ENTITY_LOOKUP: EntityLookup = Object.freeze({ aliasesOf: () => [], figureOf: () => null });

/** One entry of a reviewed list: a name, the other names it is known by, and the figure it is. */
export interface LookupEntry {
    readonly name: string;
    readonly aliases?: readonly string[];
    readonly figure?: string | null;
}

/**
 * A lookup over a list of entries, matched by name key: a name or an alias of an entry has the entry's other names as
 * its aliases (two entries sharing a name give the union of theirs), and its figure only when every entry it names
 * agrees on one. Built for an evaluation case's entities and for 8.2's reviewed tables alike.
 */
export function lookupFromEntries(entries: readonly LookupEntry[]): EntityLookup {
    const byKey = new Map<string, LookupEntry[]>();
    for (const entry of entries) {
        for (const n of [entry.name, ...(entry.aliases ?? [])]) {
            const k = nameKey(n);
            if (k === '') continue;
            const list = byKey.get(k);
            if (list === undefined) byKey.set(k, [entry]);
            else if (!list.includes(entry)) list.push(entry);
        }
    }
    return Object.freeze({
        aliasesOf(name: string): readonly string[] {
            const k = nameKey(name);
            const out: string[] = [];
            const seen = new Set<string>([k]);
            for (const entry of byKey.get(k) ?? []) {
                for (const n of [entry.name, ...(entry.aliases ?? [])]) {
                    const nk = nameKey(n);
                    if (nk === '' || seen.has(nk)) continue;
                    seen.add(nk);
                    out.push(n);
                }
            }
            return out;
        },
        figureOf(name: string): string | null {
            const figures = new Set((byKey.get(nameKey(name)) ?? []).map((e) => e.figure ?? null));
            if (figures.size !== 1) return null;
            const [only] = figures;
            return only ?? null;
        },
    });
}

/** A name's identity keys, sorted and without repeats: its name key, each reviewed alias's, and its figure's. */
export function identityKeysOf(name: string, lookup: EntityLookup): readonly string[] {
    const keys = new Set<string>();
    for (const n of [name, ...lookup.aliasesOf(name)]) {
        const k = nameKey(n);
        if (k !== '') keys.add(`name:${k}`);
    }
    const figure = lookup.figureOf(name);
    if (figure !== null && figure !== '') keys.add(`figure:${figure}`);
    return Object.freeze([...keys].sort());
}

// ─── The registry ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface RegistryEntity {
    readonly key: string;
    readonly kind: RoleKind;
    readonly name: string;
    readonly origin: 'SEEDED' | 'DECLARED';
    readonly identity: readonly string[];
    /** Set when the entity was minted while its identity met others': it is shown to nobody until reviewed. */
    readonly unresolved: { readonly collidesWith: readonly string[] } | null;
    /** The tick of the last call that bound or declared it (0: none yet). */
    readonly lastSeen: number;
}

export interface EntityRegistry {
    readonly entities: readonly RegistryEntity[];
    /** The last tick given out: one per call that bound or declared anything. */
    readonly seq: number;
    /** How many entities were minted (the opaque minter's ordinal). */
    readonly minted: number;
}

export function emptyRegistry(): EntityRegistry {
    return Object.freeze({ entities: Object.freeze([]), seq: 0, minted: 0 });
}

/** One entity a registry is seeded with. */
export interface SeedEntity {
    readonly key: string;
    readonly kind: RoleKind;
    readonly name: string;
}

/**
 * A registry holding exactly the seed, in its order. A key that is malformed or repeated, a kind that is not a role
 * kind and a name with no name key are refused (an Error whose message is the code), since a seed is the caller's own
 * data and a bad one is a programming error, not a case to report.
 */
export function seedRegistry(seed: readonly SeedEntity[], lookup: EntityLookup): EntityRegistry {
    const keys = new Set<string>();
    const entities = seed.map((s): RegistryEntity => {
        if (typeof s.key !== 'string' || !WORK_KEY_PATTERN.test(s.key)) throw new Error('DISSECT_SEED_BAD_KEY');
        if (keys.has(s.key)) throw new Error('DISSECT_SEED_DUPLICATE_KEY');
        keys.add(s.key);
        if (!isRoleKind(s.kind)) throw new Error('DISSECT_SEED_BAD_KIND');
        if (typeof s.name !== 'string' || nameKey(s.name) === '') throw new Error('DISSECT_SEED_BAD_NAME');
        return Object.freeze({ key: s.key, kind: s.kind, name: s.name, origin: 'SEEDED', identity: identityKeysOf(s.name, lookup), unresolved: null, lastSeen: 0 });
    });
    return Object.freeze({ entities: Object.freeze(entities), seq: 0, minted: 0 });
}

// ─── Minting keys ───────────────────────────────────────────────────────────────────────────────────────────────────

/** What a minter is told: the entity's name, its ordinal among the work's minted entities (from 1), and which keys are taken. */
export type EntityKeyMinter = (e: { readonly name: string; readonly ordinal: number; readonly taken: (key: string) => boolean }) => string;

/** An author's own work (rule 4): `e<n>` from the ordinal, the first one free. Never derived from the name. */
export const opaqueEntityKeys: EntityKeyMinter = ({ ordinal, taken }) => {
    let n = ordinal;
    while (taken(`e${n}`)) n += 1;
    return `e${n}`;
};

/** The slug's characters at most, so `e.<slug>-<n>` stays well inside the 128-character key pattern. */
const SLUG_MAX = 100;

/**
 * An ASCII slug of a name: accents dropped, a leading article dropped as the name key drops it, and every run of
 * characters outside a–z and 0–9 one hyphen. Empty for a name holding a letter of another script once its accents are
 * dropped (a Greek or a Cyrillic name), which no ASCII slug spells faithfully.
 */
function asciiSlug(name: string): string {
    const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    if (/[^\p{ASCII}]/u.test(plain.replace(/[^\p{L}]/gu, ''))) return '';
    return plain
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/^(?:the|a|an)-(?=.)/, '')
        .slice(0, SLUG_MAX)
        .replace(/-+$/g, '');
}

/**
 * A public-domain catalogue work only: `e.<slug of the name>`, then `-2`, `-3`, … while taken. A name no ASCII slug
 * spells (one in another script, or one of no letter or digit) is keyed by its ordinal, `e.<n>`, the first one free.
 */
export const nameSlugEntityKeys: EntityKeyMinter = ({ name, ordinal, taken }) => {
    const slug = asciiSlug(name);
    if (slug === '') {
        let n = ordinal;
        while (taken(`e.${n}`)) n += 1;
        return `e.${n}`;
    }
    const base = `e.${slug}`;
    if (!taken(base)) return base;
    let n = 2;
    while (taken(`${base}-${n}`)) n += 1;
    return `${base}-${n}`;
};

// ─── Resolving one call ─────────────────────────────────────────────────────────────────────────────────────────────

/** An entity the call was shown: its tag and its registry key. */
export interface ShownRef {
    readonly tag: string;
    readonly key: string;
}

/** An entity the call declared and the validator kept: its tag, its stored name and its kind. */
export interface DeclaredRef {
    readonly tag: string;
    readonly name: string;
    readonly kind: RoleKind;
}

/** One call resolved: each tag's registry key, the keys minted, and which of those were minted unresolved. */
export interface ResolvedCall {
    readonly refOf: ReadonlyMap<string, string>;
    readonly created: readonly string[];
    readonly unresolved: readonly string[];
}

/**
 * Resolve one call's tags against the registry, minting its declared entities, and mark seen every entity it bound or
 * declared (`boundTags`: the tags, E or N, its kept items bind). Returns the new registry; the one given is unchanged.
 */
export function resolveCallEntities(
    registry: EntityRegistry,
    call: { readonly shown: readonly ShownRef[]; readonly declared: readonly DeclaredRef[]; readonly boundTags: readonly string[] },
    lookup: EntityLookup,
    mint: EntityKeyMinter,
): { registry: EntityRegistry; resolved: ResolvedCall } {
    const entities: RegistryEntity[] = [...registry.entities];
    const taken = new Set(entities.map((e) => e.key));
    const holders = new Map<string, string[]>();
    const hold = (identity: readonly string[], key: string) => {
        for (const id of identity) {
            const list = holders.get(id);
            if (list === undefined) holders.set(id, [key]);
            else if (!list.includes(key)) list.push(key);
        }
    };
    for (const e of entities) hold(e.identity, e.key);

    const refOf = new Map<string, string>();
    for (const s of call.shown) if (!refOf.has(s.tag)) refOf.set(s.tag, s.key);

    const created: string[] = [];
    const unresolved: string[] = [];
    let minted = registry.minted;
    for (const d of call.declared) {
        if (refOf.has(d.tag)) continue;
        const identity = identityKeysOf(d.name, lookup);
        const collides = [...new Set(identity.flatMap((id) => holders.get(id) ?? []))].sort();
        minted += 1;
        const key = mint({ name: d.name, ordinal: minted, taken: (k) => taken.has(k) });
        if (!WORK_KEY_PATTERN.test(key) || taken.has(key)) throw new Error('DISSECT_MINTED_KEY_INVALID');
        taken.add(key);
        entities.push(
            Object.freeze({
                key,
                kind: d.kind,
                name: d.name,
                origin: 'DECLARED' as const,
                identity,
                unresolved: collides.length > 0 ? Object.freeze({ collidesWith: Object.freeze(collides) }) : null,
                lastSeen: 0,
            }),
        );
        hold(identity, key);
        refOf.set(d.tag, key);
        created.push(key);
        if (collides.length > 0) unresolved.push(key);
    }

    const touched = new Set<string>(created);
    for (const tag of call.boundTags) {
        const key = refOf.get(tag);
        if (key !== undefined) touched.add(key);
    }
    let seq = registry.seq;
    if (touched.size > 0) {
        seq += 1;
        for (let i = 0; i < entities.length; i++) if (touched.has(entities[i].key)) entities[i] = Object.freeze({ ...entities[i], lastSeen: seq });
    }
    return {
        registry: Object.freeze({ entities: Object.freeze(entities), seq, minted }),
        resolved: Object.freeze({ refOf, created: Object.freeze(created), unresolved: Object.freeze(unresolved) }),
    };
}

// ─── Named in a unit (D70) ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * Where a unit first names an entity, by its name or any reviewed alias, as a word index, or null when it does not.
 * The work's first-person NARRATOR (D70: `narrator` true only for the entity code marked, never one the model chose)
 * is also named wherever the unit holds a first-person singular pronoun. The entity block's relevance order and the
 * validator's ENTITY_NOT_NAMED both read this one definition.
 */
export function entityNamedAt(unit: UnitIndex, entity: { readonly name: string }, lookup: EntityLookup, narrator = false): number | null {
    let best: number | null = null;
    for (const n of [entity.name, ...lookup.aliasesOf(entity.name)]) {
        const at = unit.firstAt(n);
        if (at !== null && (best === null || at < best)) best = at;
    }
    if (narrator && unit.firstPersonAt !== null && (best === null || unit.firstPersonAt < best)) best = unit.firstPersonAt;
    return best;
}
