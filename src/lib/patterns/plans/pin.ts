/**
 * A PATTERN'S PIN (Phase 8.3): `key@sha256:<hex>`, the catalogue pattern's name and the SHA-256 of its STRUCTURE as the
 * engine reads it (`patternDefOf`: roles, steps, ties, frames, constraints; its labels and definition left out, so a
 * change of wording does not read as a changed pattern). A plan pins a pattern when it is added, and a later mount whose
 * pattern under the same name has another hash reads "the pattern changed since you added it", offering Re-pin.
 *
 * Client-safe and pure.
 */
import { patternDefOf, type CataloguePattern } from '../catalogue/patterns-file';
import { canonicalJson, sha256Hex } from '../relations';

export const PIN_PATTERN = /^([A-Z][A-Za-z0-9]{0,47})@sha256:([0-9a-f]{64})$/;

export function cataloguePatternPin(p: CataloguePattern): string {
    return `${p.name}@sha256:${sha256Hex(canonicalJson(patternDefOf(p)))}`;
}

/** The name a pin is of, or null for a string that is not a pin. */
export function pinKey(pin: string): string | null {
    return PIN_PATTERN.exec(pin)?.[1] ?? null;
}
