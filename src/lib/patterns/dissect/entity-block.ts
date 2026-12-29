/**
 * THE ENTITY BLOCK (Phase 8.1; rule 4, D90): which of a work's known entities one call is shown, chosen by RELEVANCE,
 * never by arrival, and the text the "work.entities" data block holds.
 *
 *   1. The candidates are every registry entity but the UNRESOLVED ones: an entity minted while its name collided is
 *      shown to nobody until a person has reviewed it (the one it collided with is shown).
 *   2. The NAMED group comes first: the candidates the unit names, by name or reviewed alias, and the work's narrator
 *      where the unit holds a first-person singular pronoun (`entityNamedAt`, D90). They are ordered by where the unit
 *      first names them, then by key.
 *   3. The rest follow, the most recently bound first (`lastSeen`), then by key.
 *   4. The block is the PREFIX of that order that fits both caps: at most `entries` lines, and at most `bytes` of the
 *      block's text as the request's body carries it (neutralised, JSON-escaped UTF-8, measured as the cost reads it:
 *      `jsonStringBytes(neutralizeAuthorText(text))`). The joined text is measured again at the end and a last line
 *      dropped while it is over, so the cap holds of the text sent, not only of a sum of its lines.
 *   5. The lines are tagged E1, E2, … in that order. What was cut is NAMED: by count, by bytes, and how many named
 *      entities it left out.
 *
 * A LINE is `E<n> | <KIND> | <name>`, then ` | also: ` and up to three reviewed aliases joined by "; ", then ` |
 * narrator` for the work's narrator. In a displayed name or alias a `|` is written `/`, a `;` in an alias `,`, and
 * every run of whitespace or C1 controls (a line break and NEL included) one space, so a name can never forge another
 * line or another field.
 * The block is author text and travels only as a fenced data block (rule 4).
 */
import { neutralizeAuthorText } from '@/lib/ai/prompt';
import type { RoleKind } from '../vocabulary';
import { DISSECT_ALIASES_SHOWN_MAX, SHOWN_TAG_PREFIX } from './bounds';
import { entityNamedAt, type EntityLookup, type EntityRegistry, type RegistryEntity } from './identity';
import type { UnitIndex } from './unit-text';

/** One entity as a block shows it. */
export interface BlockEntity {
    readonly tag: string;
    readonly key: string;
    readonly kind: RoleKind;
    readonly name: string;
    /** The reviewed aliases shown on its line (at most `DISSECT_ALIASES_SHOWN_MAX`). */
    readonly aliases: readonly string[];
    /** The work's first-person narrator, marked by code (D90). */
    readonly narrator: boolean;
}

/** A block chosen for one call, with what its caps cut. */
export interface EntityBlock {
    readonly entities: readonly BlockEntity[];
    /** The block's text: one line an entity, joined by line breaks; empty when it shows none. */
    readonly text: string;
    /** The text's bytes as the request's body carries it. */
    readonly bytes: number;
    /** Every entity that could have been shown (the unresolved never can). */
    readonly candidates: number;
    /** How many of those the unit names. */
    readonly named: number;
    readonly cutByCount: boolean;
    readonly cutByBytes: boolean;
    /** Named entities the caps left out. */
    readonly namedLeftOut: number;
}

/** A string's bytes inside a JSON document: its UTF-8 bytes with JSON's escaping, without the quotes (the cost's measure). */
export function jsonStringBytes(text: string): number {
    return Buffer.byteLength(JSON.stringify(text), 'utf8') - 2;
}

/** The bytes a block's text takes in the request's body: neutralised as the fence writes it, then JSON-escaped. */
export function blockTextBytes(text: string): number {
    return jsonStringBytes(neutralizeAuthorText(text));
}

/**
 * Every run of whitespace, and of the C1 controls (U+0080 to U+009F, NEL among them, which some readers take for a
 * line break and JavaScript's `\s` does not match), is one space in a displayed name.
 */
const LINE_LIKE_RUN = /[\s\u0080-\u009f]+/g;

function display(text: string, inAlias: boolean): string {
    const one = text.replace(LINE_LIKE_RUN, ' ').trim().replace(/\|/g, '/');
    return inAlias ? one.replace(/;/g, ',') : one;
}

/** One block line. */
export function entityBlockLine(e: BlockEntity): string {
    const aliases = e.aliases.map((a) => display(a, true)).filter((a) => a !== '');
    return `${e.tag} | ${e.kind} | ${display(e.name, false)}${aliases.length > 0 ? ` | also: ${aliases.join('; ')}` : ''}${e.narrator ? ' | narrator' : ''}`;
}

/** The block's text for a list of shown entities. */
export function entityBlockText(entities: readonly BlockEntity[]): string {
    return entities.map(entityBlockLine).join('\n');
}

const byKey = (a: RegistryEntity, b: RegistryEntity) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * Choose the block for one call over `unit` from the registry as it stands, within `caps`. `narratorKey` is the work's
 * first-person narrator as code marked it (D90), or null.
 */
export function selectEntityBlock(
    registry: EntityRegistry,
    unit: UnitIndex,
    lookup: EntityLookup,
    caps: { readonly entries: number; readonly bytes: number },
    narratorKey: string | null = null,
): EntityBlock {
    const candidates = registry.entities.filter((e) => e.unresolved === null);
    const named: { entity: RegistryEntity; at: number }[] = [];
    const rest: RegistryEntity[] = [];
    for (const entity of candidates) {
        const at = entityNamedAt(unit, entity, lookup, entity.key === narratorKey);
        if (at === null) rest.push(entity);
        else named.push({ entity, at });
    }
    named.sort((a, b) => a.at - b.at || byKey(a.entity, b.entity));
    rest.sort((a, b) => b.lastSeen - a.lastSeen || byKey(a, b));
    const order = [...named.map((n) => n.entity), ...rest];

    const shown: BlockEntity[] = [];
    let bytes = 0;
    let cutByCount = false;
    let cutByBytes = false;
    for (const entity of order) {
        if (shown.length >= caps.entries) {
            cutByCount = true;
            break;
        }
        const line: BlockEntity = Object.freeze({
            tag: `${SHOWN_TAG_PREFIX}${shown.length + 1}`,
            key: entity.key,
            kind: entity.kind,
            name: entity.name,
            aliases: Object.freeze(lookup.aliasesOf(entity.name).slice(0, DISSECT_ALIASES_SHOWN_MAX)),
            narrator: entity.key === narratorKey,
        });
        // A line after the first adds its line break, which the body carries as two bytes.
        const added = blockTextBytes(entityBlockLine(line)) + (shown.length > 0 ? 2 : 0);
        if (bytes + added > caps.bytes) {
            cutByBytes = true;
            break;
        }
        shown.push(line);
        bytes += added;
    }
    let text = entityBlockText(shown);
    let measured = blockTextBytes(text);
    while (shown.length > 0 && measured > caps.bytes) {
        shown.pop();
        cutByBytes = true;
        text = entityBlockText(shown);
        measured = blockTextBytes(text);
    }
    const shownKeys = new Set(shown.map((s) => s.key));
    return Object.freeze({
        entities: Object.freeze(shown),
        text,
        bytes: measured,
        candidates: candidates.length,
        named: named.length,
        cutByCount,
        cutByBytes,
        namedLeftOut: named.filter((n) => !shownKeys.has(n.entity.key)).length,
    });
}
