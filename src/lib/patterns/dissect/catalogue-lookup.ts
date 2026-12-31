/**
 * THE CATALOGUE'S ENTITY LOOKUP (Phase 8.2; D62, D90, D111): what the reviewed alias and figure tables
 * (`src/lib/patterns/relations/aliases.json`, `figures.json`) say of a name in one catalogue work, as the `EntityLookup`
 * a reading of that work is given (`./identity.ts`).
 *
 * D111 (the owner, 2026-12-31: "review first, then run"): the catalogue reading uses the two tables ONLY once the owner
 * has reviewed both, the review standing for exactly the content committed (`tableReview`). While either is
 * unreviewed, or its review is of other content (stale), `catalogueEntityLookup` refuses with the reasons, and a model
 * reading of a catalogue work is refused (`scripts/patterns-dissect.ts`); a structural or stub run reads with no
 * table (`NO_ENTITY_LOOKUP`) and says so.
 *
 * One entry a name: an alias row of the work (or of BOTH) is one entry with its aliases, and carries the figure a
 * member of the figures table gives any of its names in this work; a figure member no alias row holds is an entry of
 * its own. So `figureOf` never reads two disagreeing entries for one name (an alias row without the figure beside a
 * member with it). Names are compared by the bible's `nameKey`, as the reading compares them.
 */
import { nameKey } from '@/lib/enrichment/validate';
import type { CatalogueWork } from '../input-shape';
import { TABLES, tableReview, type ReviewedTables } from '../relations';
import { lookupFromEntries, type EntityLookup, type LookupEntry, type SeedEntity } from './identity';

/** The work a catalogue work's tables rows are about: a cantica is the Commedia's. */
export function tableWorkOf(work: CatalogueWork): 'COMMEDIA' | 'ODYSSEY' {
    return work === 'ODYSSEY' ? 'ODYSSEY' : 'COMMEDIA';
}

/** The two tables a catalogue reading needs (D111). */
export const CATALOGUE_LOOKUP_TABLES = ['aliases', 'figures'] as const;

/** Why the two tables may not be used yet (empty when both are reviewed, over exactly the committed content). */
export function catalogueTablesRefusal(tables: ReviewedTables = TABLES): string[] {
    const out: string[] = [];
    for (const name of CATALOGUE_LOOKUP_TABLES) {
        const r = tableReview(name, tables);
        if (r.stale) out.push(`${name}: its review is of other content (stale); a new review records ${r.contentHash}`);
        else if (!r.reviewed) out.push(`${name}: not reviewed by the owner; a review records ${r.contentHash}`);
    }
    return out;
}

/** The lookup's entries for one work, whatever the review says (the lookup and its tests read them). */
export function catalogueLookupEntries(work: CatalogueWork, tables: ReviewedTables = TABLES): LookupEntry[] {
    const w = tableWorkOf(work);
    const figureByKey = new Map<string, string>();
    for (const row of tables.figures.rows) for (const m of row.members) if (m.translation === w) figureByKey.set(nameKey(m.name), row.figure);
    const covered = new Set<string>();
    const entries: LookupEntry[] = [];
    for (const row of tables.aliases.rows) {
        if (row.translation !== w && row.translation !== 'BOTH') continue;
        const names = [row.name, ...row.aliases];
        let figure: string | null = null;
        for (const n of names) {
            const k = nameKey(n);
            covered.add(k);
            figure ??= figureByKey.get(k) ?? null;
        }
        entries.push({ name: row.name, aliases: row.aliases, figure });
    }
    for (const row of tables.figures.rows) {
        for (const m of row.members) {
            if (m.translation !== w || covered.has(nameKey(m.name))) continue;
            covered.add(nameKey(m.name));
            entries.push({ name: m.name, aliases: [], figure: row.figure });
        }
    }
    return entries;
}

export type CatalogueLookup = { readonly ok: true; readonly lookup: EntityLookup } | { readonly ok: false; readonly reasons: readonly string[] };

/** The reviewed tables' lookup for one catalogue work, or why it may not be used yet (D111). */
export function catalogueEntityLookup(work: CatalogueWork, tables: ReviewedTables = TABLES): CatalogueLookup {
    const reasons = catalogueTablesRefusal(tables);
    if (reasons.length > 0) return { ok: false, reasons };
    return { ok: true, lookup: lookupFromEntries(catalogueLookupEntries(work, tables)) };
}

/**
 * A catalogue work's first-person narrator, marked by code (D90), never by the model. The Divine Comedy is told by its
 * pilgrim, so Dante is seeded (a CHARACTER, `e.dante`, the key the name-slug minter gives the name) and named the
 * work's narrator: a canto's "I" binds him. The Odyssey is told in the third person but for Books IX to XII, where
 * Ulysses tells his own wanderings; a narrator is one entity for a whole work, so the Odyssey is read with none, and
 * Ulysses is bound there by his name as everywhere else.
 */
export function catalogueNarrator(work: CatalogueWork): { readonly seed: readonly SeedEntity[] | undefined; readonly narratorKey: string | null } {
    if (tableWorkOf(work) === 'COMMEDIA') return { seed: [{ key: CATALOGUE_COMMEDIA_NARRATOR_KEY, kind: 'CHARACTER', name: 'Dante' }], narratorKey: CATALOGUE_COMMEDIA_NARRATOR_KEY };
    return { seed: undefined, narratorKey: null };
}

/** The Commedia's narrator's key. */
export const CATALOGUE_COMMEDIA_NARRATOR_KEY = 'e.dante';
