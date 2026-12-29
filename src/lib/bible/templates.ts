/**
 * The bible's field templates: what fields an element of each kind has, and
 * which typed relations it may hold (Phase 1.1).
 *
 * One JSON file per kind under `./templates/` (a game's under `./templates/game/`, 12.4), original content written under
 * neutral craft labels (no published framework's names or beats; the banned
 * list is a test, `tests/unit/bible/templates.test.ts`). Every file is parsed
 * with `templateSchema` when this module loads, so an invalid template stops
 * the module rather than reaching a request.
 *
 * Client-safe: no server import, so the bible UI (Phase 1.2) reads the same
 * registry the usecases enforce.
 *
 *   templateOrNull(kind)              the kind's template, or null for a stored kind this version has none for (12.2)
 *   getTemplate(kind)                 the same, for a caller that has left such kinds out: it throws, naming the kind
 *   getFieldDef(kind, key)            one field, or undefined
 *   getRelationType(fromKind, key)    a relation an element of `fromKind` may
 *                                     START, or undefined; `related_to` is
 *                                     built in for every pair of kinds
 *   relationTypesFrom(kind)           every relation an element of `kind` may start
 *   relationTypesInto(kind, medium)   every relation that may END at `kind`,
 *                                     with the kind that starts it (read from
 *                                     this end with its inverse label)
 *   relationFieldDefs(fromKind, key)  a relation type's fields (Phase 3.3,
 *                                     D24), in order; `related_to` has its own
 *                                     small generic set
 *   getRelationFieldDef(fromKind, key, field)  one of them, or undefined
 *
 * A relation type is identified by the kind that declares it plus its key (two
 * kinds may each declare an `allied_with`). It is declared once, on the
 * earlier kind's template, and stored once (`BibleRelation`, from the
 * declaring kind's element to the target), then read from both ends.
 */
import { isShippedKind, kindsForMedium, SHIPPED_GAME_KINDS, SHIPPED_KINDS, STORED_KINDS, type BibleKind, type ProjectMedium, type ShippedKind } from './kinds';
import { BUILT_IN_RELATION_KEY, relationFieldsSchema, templateSchema, type BibleTemplate, type FieldDef, type RelationFieldDef, type RelationTypeDef } from './template-schema';

import character from './templates/character.json';
import custom from './templates/custom.json';
import faction from './templates/faction.json';
import mood from './templates/mood.json';
import object from './templates/object.json';
import plot from './templates/plot.json';
import plotBeat from './templates/plot_beat.json';
import pov from './templates/pov.json';
import premise from './templates/premise.json';
import research from './templates/research.json';
import setting from './templates/setting.json';
import style from './templates/style.json';
import texture from './templates/texture.json';
import theme from './templates/theme.json';
import timelineEvent from './templates/timeline_event.json';
import worldRule from './templates/world_rule.json';

import ability from './templates/game/ability.json';
import asset from './templates/game/asset.json';
import coreLoop from './templates/game/core_loop.json';
import encounter from './templates/game/encounter.json';
import enemy from './templates/game/enemy.json';
import item from './templates/game/item.json';
import level from './templates/game/level.json';
import mechanic from './templates/game/mechanic.json';
import quest from './templates/game/quest.json';
import resource from './templates/game/resource.json';
import system from './templates/game/system.json';

/** The raw template files, by shipped kind (exported for the template tests). */
export const RAW_TEMPLATES: Readonly<Record<ShippedKind, unknown>> = Object.freeze({
    PREMISE: premise,
    PLOT: plot,
    PLOT_BEAT: plotBeat,
    CHARACTER: character,
    SETTING: setting,
    THEME: theme,
    MOOD: mood,
    TEXTURE: texture,
    STYLE: style,
    POV: pov,
    WORLD_RULE: worldRule,
    TIMELINE_EVENT: timelineEvent,
    FACTION: faction,
    OBJECT: object,
    RESEARCH: research,
    CUSTOM: custom,
    CORE_LOOP: coreLoop,
    SYSTEM: system,
    MECHANIC: mechanic,
    RESOURCE: resource,
    ABILITY: ability,
    ITEM: item,
    ENEMY: enemy,
    LEVEL: level,
    ENCOUNTER: encounter,
    QUEST: quest,
    ASSET: asset,
});

/**
 * Pairs of relation declarations a lookup by `(the two elements, type key)`
 * could not tell apart (Phase 1.H, #27): two kinds K1 and K2 that each declare
 * the key, where K1's declaration reaches K2 and K2's reaches K1. An element
 * of each could then be related "by that key" under either declaration, and a
 * symmetric lookup over the unordered pair (`findPair`, the
 * `BibleRelation_symmetric_pair_key` index) would take one for the other.
 * The schema's rule that a template targets no EARLIER kind already makes
 * this impossible; this check says so where the lookup depends on it, and
 * holds if that rule is ever relaxed.
 */
export function relationLookupCollisions(templates: Readonly<Record<ShippedKind, { relationTypes: ReadonlyArray<Pick<RelationTypeDef, 'key' | 'targetKinds'>> }>>): string[] {
    const out: string[] = [];
    for (const [i, k1] of SHIPPED_KINDS.entries()) {
        for (const k2 of SHIPPED_KINDS.slice(i + 1)) {
            for (const d1 of templates[k1].relationTypes) {
                const d2 = templates[k2].relationTypes.find((r) => r.key === d1.key);
                if (d2 && d1.targetKinds.includes(k2) && d2.targetKinds.includes(k1)) out.push(`${d1.key}: ${k1} and ${k2}`);
            }
        }
    }
    return out;
}

/** Parse every raw template, refusing one whose `kind` is not the slot it is filed under. */
export function loadTemplates(raw: Readonly<Record<ShippedKind, unknown>>): Readonly<Record<ShippedKind, BibleTemplate>> {
    const out = {} as Record<ShippedKind, BibleTemplate>;
    for (const kind of SHIPPED_KINDS) {
        const parsed = templateSchema.safeParse(raw[kind]);
        if (!parsed.success) {
            const where = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
            throw new Error(`bible template ${kind} is invalid: ${where}`);
        }
        if (parsed.data.kind !== kind) throw new Error(`bible template filed as ${kind} declares kind ${parsed.data.kind}`);
        const sorted = [...parsed.data.fields].sort((a, b) => a.order - b.order);
        const relationTypes = parsed.data.relationTypes.map((r) => ({ ...r, fields: [...r.fields].sort((a, b) => a.order - b.order) }));
        out[kind] = deepFreeze({ ...parsed.data, kind, fields: sorted, relationTypes });
    }
    const collisions = relationLookupCollisions(out);
    if (collisions.length > 0) throw new Error(`bible templates declare a relation key two kinds could each hold between the same two elements: ${collisions.join('; ')}`);
    return Object.freeze(out);
}

const TEMPLATES = loadTemplates(RAW_TEMPLATES);

/** The kind's template, or null for a stored kind that has not shipped: this version does not know it (12.2). */
export function templateOrNull(kind: BibleKind): BibleTemplate | null {
    return isShippedKind(kind) ? TEMPLATES[kind] : null;
}

/** The kind's template, for a caller whose read left the unknown kinds out; one that did not is told which kind it met. */
export function getTemplate(kind: BibleKind): BibleTemplate {
    const template = templateOrNull(kind);
    if (!template) throw new Error(`the bible kind ${kind} has no template in this version`);
    return template;
}

/** One field of the kind, or undefined: a key its template has not, or a kind this version does not know. */
export function getFieldDef(kind: BibleKind, key: string): FieldDef | undefined {
    return templateOrNull(kind)?.fields.find((f) => f.key === key);
}

/**
 * The built-in relation's fields (Phase 3.3, D24): a minimal generic set, as
 * `related_to` says nothing about what kind of link it is. Parsed with the
 * same schema as every declared type's, at load.
 */
const BUILT_IN_RELATION_FIELDS: readonly RelationFieldDef[] = relationFieldsSchema.parse([
    { key: 'nature', label: 'Nature of the link', help: 'What connects these two, in a sentence or two.', type: 'text', required: true, order: 1, dependsOn: [] },
    { key: 'significance', label: 'Why it matters', help: 'What this link does for the story, or would cost it if it were cut.', type: 'text', required: false, order: 2, dependsOn: [] },
]);

/** The built-in relation: any element to any other, read the same both ways. */
export const BUILT_IN_RELATION: RelationTypeDef = deepFreeze({
    key: BUILT_IN_RELATION_KEY,
    label: 'related to',
    inverseLabel: 'related to',
    targetKinds: [...STORED_KINDS],
    fields: [...BUILT_IN_RELATION_FIELDS],
});

/** A relation an element of `fromKind` may start, by key; undefined when the kind declares none by that key (or is one this version does not know). */
export function getRelationType(fromKind: BibleKind, key: string): RelationTypeDef | undefined {
    if (key === BUILT_IN_RELATION_KEY) return BUILT_IN_RELATION;
    return templateOrNull(fromKind)?.relationTypes.find((r) => r.key === key);
}

/** May an element of `fromKind` start a `key` relation to an element of `toKind`? */
export function relationAllowed(fromKind: BibleKind, key: string, toKind: BibleKind): boolean {
    return getRelationType(fromKind, key)?.targetKinds.includes(toKind) ?? false;
}

/** A relation reads the same from both ends (label equals inverse label). */
export function isSymmetric(type: RelationTypeDef): boolean {
    return type.label === type.inverseLabel;
}

/** A relation type's fields (D24), in order: empty for a type the kind does not declare. */
export function relationFieldDefs(fromKind: BibleKind, key: string): readonly RelationFieldDef[] {
    return getRelationType(fromKind, key)?.fields ?? [];
}

/** One field of a relation type, or undefined. */
export function getRelationFieldDef(fromKind: BibleKind, key: string, fieldKey: string): RelationFieldDef | undefined {
    return relationFieldDefs(fromKind, key).find((f) => f.key === fieldKey);
}

/**
 * The relation field keys one medium's relations pack covers (Phase 3.3; by medium since 12.1), each once, in kind
 * order then declaration order. BOOK: every key a story template's relations declare, and the built-in relation's,
 * exactly as before a project had a medium (the book's pack and its real-model record are pinned to that list). GAME:
 * the keys the game templates declare; a game's relations of the story kinds are the book pack's.
 */
export function relationFieldKeysFor(medium: ProjectMedium): { keys: string[]; required: string[] } {
    const keys: string[] = [];
    const required: string[] = [];
    const declaring: readonly ShippedKind[] = medium === 'BOOK' ? kindsForMedium('BOOK') : SHIPPED_GAME_KINDS;
    const types = [...declaring.flatMap((k) => TEMPLATES[k].relationTypes), ...(medium === 'BOOK' ? [BUILT_IN_RELATION] : [])];
    for (const t of types) {
        for (const f of t.fields) {
            if (!keys.includes(f.key)) keys.push(f.key);
            if (f.required && !required.includes(f.key)) required.push(f.key);
        }
    }
    return { keys, required };
}

export function relationTypesFrom(kind: BibleKind): readonly RelationTypeDef[] {
    return [...getTemplate(kind).relationTypes, BUILT_IN_RELATION];
}

export interface IncomingRelationType {
    fromKind: BibleKind;
    type: RelationTypeDef;
}

/**
 * The relations that may end at `kind` in a project of this medium. A BOOK's unless said otherwise: a game's kinds link to
 * the story's from their own side (12.4), so a character is the end of links no book can hold.
 */
export function relationTypesInto(kind: BibleKind, medium: ProjectMedium = 'BOOK'): readonly IncomingRelationType[] {
    return kindsForMedium(medium).flatMap((fromKind) =>
        TEMPLATES[fromKind].relationTypes.filter((r) => r.targetKinds.includes(kind)).map((type) => ({ fromKind, type })),
    );
}

function deepFreeze<T>(value: T): T {
    if (value && typeof value === 'object') {
        for (const v of Object.values(value)) deepFreeze(v);
        Object.freeze(value);
    }
    return value;
}

export type { BibleTemplate, FieldDef, RelationFieldDef, RelationTypeDef } from './template-schema';
