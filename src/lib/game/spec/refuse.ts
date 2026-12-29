/**
 * WHAT STOPS A SPEC (12.4, D77), in two parts. Pure.
 *
 * `brokenConditions`: what the AUTHOR has to settle before a spec can be made. A condition that needs an entry which was
 * deleted cannot be written: as it stands it names nothing, and as `null` it would read as "no lock". A deleted entry takes
 * its links with it, so a link cannot break. Asked when the export is requested and again when it is built.
 *
 * `refuseGameSpec`: a fault of OURS, or of whoever wrote the file by hand. The schema first, then what a JSON Schema cannot
 * say. A fault is a code and a place (ids and field keys), never a word of the author's.
 */
import { brokenAtoms, CONDITION_ATOMS_MAX, CONDITION_DEPTH_MAX, conditionAtoms, conditionList, conditionReferenceRefusal, isAtom, type Condition } from '@/lib/bible/condition';
import type { FieldValue } from '@/lib/bible/field-values';
import { isGameKind } from '@/lib/bible/kinds';
import { getRelationType, getTemplate, relationFieldDefs } from '@/lib/bible/templates';
import { isConditionValue } from '@/lib/bible/value-shape';
import type { GameSnapshot } from '../snapshot';
import { textIdOf } from './build';
import { gameSpecSchema, isDesignText, isPlayerText, type GameSpec, type SpecFieldDef, type SpecSource, type SpecValue } from './schema';

/** Problems a refusal lists at most; past it the count says how many there are. */
export const SPEC_PROBLEMS_MAX = 50;

/** One condition of the game: whose it is, on which link when it is a link's, and in which field. */
export interface GameCondition {
    entryId: string;
    /** The link that holds it; null: the entry itself. */
    linkId: string | null;
    field: string;
    value: FieldValue;
}

export interface SpecProblem {
    code: 'BROKEN_CONDITION';
    entryId: string;
    linkId: string | null;
    field: string;
}

/** Every condition the game's entries and links hold, by the templates' fields. A link's belongs to the entry it starts from. */
export function snapshotConditions(snapshot: Pick<GameSnapshot, 'entries' | 'links'>): GameCondition[] {
    const of = (entryId: string, linkId: string | null, defs: readonly SpecFieldDef[], held: Readonly<Record<string, FieldValue>>): GameCondition[] =>
        defs.flatMap((def) => (def.type === 'condition' && held[def.key] !== undefined ? [{ entryId, linkId, field: def.key, value: held[def.key]! }] : []));
    const kinds = new Map(snapshot.entries.map((e) => [e.id, e.kind] as const));
    return [
        ...snapshot.entries.flatMap((e) => of(e.id, null, getTemplate(e.kind).fields, e.fields)),
        ...snapshot.links.flatMap((l) => (kinds.has(l.fromId) ? of(l.fromId, l.id, relationFieldDefs(kinds.get(l.fromId)!, l.type), l.fields) : [])),
    ];
}

/**
 * The conditions a spec cannot hold: one that names an entry not in `standing` (the game entries as they stand), and a
 * value that is no condition within the bounds, which no write path makes.
 */
export function brokenConditions(conditions: readonly GameCondition[], standing: ReadonlySet<string>): SpecProblem[] {
    return conditions
        .filter((c) => !isConditionValue(c.value) || brokenAtoms(c.value, standing).length > 0)
        .map(({ entryId, linkId, field }) => ({ code: 'BROKEN_CONDITION' as const, entryId, linkId, field }));
}

/** The same, over a recorded game. */
export function snapshotProblems(snapshot: Pick<GameSnapshot, 'entries' | 'links'>): SpecProblem[] {
    return brokenConditions(snapshotConditions(snapshot), new Set(snapshot.entries.filter((e) => isGameKind(e.kind)).map((e) => e.id)));
}

export const SPEC_FAULTS = [
    /** Not the schema's shape: an unknown member, version, kind, option or unit, or one that is missing. */
    'NOT_THE_SHAPE',
    'ID_TWICE',
    /** A link's end, or an atom, names an id that is in neither `rows` nor `refs`. */
    'UNKNOWN_ID',
    /** The link's type is not one its first end declares, it points at a kind the type does not, or its fields are another kind's. */
    'LINK_NOT_DECLARED',
    'CONDITION_TOO_DEEP',
    'CONDITION_TOO_MANY',
    /** An atom names an entry of a kind it may not (`DONE` a level, `HAS` a story entry), or asks for two of what is had once. */
    'CONDITION_KIND',
    /** Design prose in a file that says it holds none. */
    'DESIGN_TEXT_PRESENT',
    /** `WITH_DESIGN_TEXT`, and a design field is not there, empty or not. */
    'DESIGN_TEXT_MISSING',
    /** A text's id is not its own row's and field's. */
    'TEXT_ID_WRONG',
    /** `source.id` is not the row's or link's own id. */
    'SOURCE_WRONG',
    /** Rows, links, refs or tags out of order: the same game would then have two files. */
    'OUT_OF_ORDER',
    'LEFT_OUT_TWICE',
] as const;
export interface SpecFault {
    code: (typeof SPEC_FAULTS)[number];
    /** Where, as a path: `rows.<id>.<field>`. */
    at: string;
}

function depthOf(c: Condition): number {
    return isAtom(c) ? 1 : 1 + Math.max(...conditionList(c).items.map(depthOf));
}

function isInOrder(values: readonly string[]): boolean {
    return values.every((v, i) => i === 0 || values[i - 1]! <= v);
}

/** Every fault of a spec, or none: then a reader may trust it. */
export function refuseGameSpec(value: unknown): SpecFault[] {
    const parsed = gameSpecSchema.safeParse(value);
    if (!parsed.success) return parsed.error.issues.map((i) => ({ code: 'NOT_THE_SHAPE', at: i.path.map(String).join('.') }));
    const spec: GameSpec = parsed.data;
    const faults: SpecFault[] = [];
    const fault = (code: SpecFault['code'], at: string) => faults.push({ code, at });

    const rows = new Map(spec.rows.map((r) => [r.id, r.kind] as const));
    const known = new Map([...spec.refs.map((r) => [r.id, r.kind] as const), ...rows]);
    for (const [list, ids] of [
        ['rows', spec.rows.map((r) => r.id)],
        ['links', spec.links.map((l) => l.id)],
        ['refs', spec.refs.map((r) => r.id)],
    ] as const) {
        if (!isInOrder(ids)) fault('OUT_OF_ORDER', list);
    }
    const seen = new Set<string>();
    for (const id of [...spec.rows, ...spec.links, ...spec.refs].map((x) => x.id)) {
        if (seen.has(id)) fault('ID_TWICE', id);
        seen.add(id);
    }
    const what = spec.leftOut.map((l) => l.what);
    if (new Set(what).size !== what.length) fault('LEFT_OUT_TWICE', 'leftOut');

    const fieldsOf = (at: string, owner: { id: string; source: SpecSource; fields: Record<string, SpecValue> }, defs: readonly SpecFieldDef[]) => {
        if (owner.source.id !== owner.id) fault('SOURCE_WRONG', at);
        for (const def of defs) {
            const value = owner.fields[def.key];
            const place = `${at}.${def.key}`;
            if (isDesignText(def)) {
                if (spec.detail === 'DATA_ONLY' && value !== undefined) fault('DESIGN_TEXT_PRESENT', place);
                if (spec.detail === 'WITH_DESIGN_TEXT' && value === undefined) fault('DESIGN_TEXT_MISSING', place);
            }
            if (value === null || value === undefined) continue;
            if (isPlayerText(def) && (value as { textId: string }).textId !== textIdOf(owner.id, def.key)) fault('TEXT_ID_WRONG', place);
            if (def.type === 'condition') {
                const c = value as Condition;
                if (depthOf(c) > CONDITION_DEPTH_MAX) fault('CONDITION_TOO_DEEP', place);
                if (conditionAtoms(c).length > CONDITION_ATOMS_MAX) fault('CONDITION_TOO_MANY', place);
                const gone = brokenAtoms(c, known);
                for (const atom of gone) fault('UNKNOWN_ID', `${place}.${atom.id}`);
                if (gone.length === 0 && conditionReferenceRefusal(c, (id) => known.get(id), []) !== null) fault('CONDITION_KIND', place);
            }
        }
    };

    for (const row of spec.rows) {
        const at = `rows.${row.id}`;
        if (!isInOrder(row.tags)) fault('OUT_OF_ORDER', `${at}.tags`);
        fieldsOf(at, row, getTemplate(row.kind).fields);
    }
    for (const link of spec.links) {
        const at = `links.${link.id}`;
        const toKind = known.get(link.to);
        if (!known.has(link.from)) fault('UNKNOWN_ID', `${at}.from`);
        if (toKind === undefined) fault('UNKNOWN_ID', `${at}.to`);
        const fromKind = known.get(link.from);
        if (fromKind === undefined) continue;
        const type = rows.has(link.from) ? getRelationType(fromKind, link.type) : undefined;
        const strangers = type ? Object.keys(link.fields).filter((k) => !type.fields.some((f) => f.key === k)) : [];
        const missing = type ? type.fields.filter((f) => !isDesignText(f) && !(f.key in link.fields)) : [];
        if (!type || strangers.length > 0 || missing.length > 0 || (toKind !== undefined && !type.targetKinds.includes(toKind))) {
            fault('LINK_NOT_DECLARED', at);
            continue;
        }
        fieldsOf(at, link, type.fields);
    }
    return faults;
}
