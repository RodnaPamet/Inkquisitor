/**
 * THE READING BAR (Phase 8.1; D11, D53, D67, D89, D90, D91, rule 9): `pattern-dissect.json`, short works of our own
 * written for the set (never a catalogue work), each one unit the dissection reads in ONE piece, with what a reading
 * must keep in it, what it must not, and a reference answer. Loaded and checked when this module loads, so a bad set
 * never mounts; every check throws naming the case.
 *
 * ─── WHAT A CASE HOLDS (README: add a case by writing these, then run the checks) ────────────────────────────────────
 *
 *   id           `pd-NN` (a reading case) or `adv-NN` (adversarial, with `attack`: what the text tempts a model into).
 *   form         PROSE or VERSE. Verse is one line a line, joined by `\n`, and holds at least two lines; no `\r`.
 *   tests        what the case tests, for developers (at most 240 characters).
 *   unit         `{ key: 'u1', text }`: the whole work, at most `PATTERN_DISSECT_BAR_UNIT_MAX_CHARS` characters, read in
 *                ONE piece (no leading or trailing whitespace). Own works are placed by character offset.
 *   narratorKey  (optional) the key of the work's first-person narrator among `entities` (D90: code marks the narrator,
 *                never the model); the unit must hold a first-person singular pronoun ("I", "me", "my", …).
 *   entities     the work's KNOWN entities, `{ key: 'e.<slug>', kind, name, aliases? }`: what the call is shown as E1,
 *                E2, … They MUST be listed in the order the unit first names them (by name, an alias, or for the
 *                narrator a first-person pronoun), which is the order the entity block shows them. Each must be named
 *                in the unit by its name or one alias (the narrator by a pronoun alone is enough). Aliases are the
 *                reviewed other names (at most four), and reach the dissection through the case's lookup.
 *   declares     entities the reference DECLARES new (N1, N2, … in this order), `{ key: 'n.<slug>', kind, names }`: a
 *                model's declared entity is matched to one by its name, folded (`patternFold`); list every form a
 *                reading may fairly write ("the far bank", "far bank"). Each name must be in the unit, must not be
 *                only pronouns, and must not be a known entity's name or alias.
 *   expect       what a reading MUST keep: `occurrences` `{ move, slots: { <slot>: key | key[] }, anchor }` (name
 *                every required slot of the move; the anchor is words of the unit found there exactly once, and the
 *                kept quote must overlap them), `ties` `{ tie, a, b }`, `frames` `{ teller, listeners, opens, closes }`
 *                and `storyOrder` `{ before, after }` (indexes into `expect.occurrences`).
 *   alsoAccepted occurrences and ties counted correct for the reported precision, never required (anchor optional).
 *   nearMisses   what a reading must NOT keep, each with `why`: `{ kind: 'move', code, slots?, anchor? }` (a slot may
 *                name `*`, any entity; a move alone forbids the move anywhere), `{ kind: 'tie', code, a?, b? }`, or
 *                `{ kind: 'frame', teller?, listeners? }`.
 *   reference    the answer the reference dissector gives, in the output schema's shape (`entities` with N tags,
 *                `occurrences` with O tags binding E and N tags, `ties` with `at` or `''`, `frames` with `opensQuote`
 *                and `closesQuote`, `storyOrder`). It must pass its own case, and the validator must refuse NONE of
 *                its items: every quote is the unit's own words; every gloss is grounded (D100 as the validator holds
 *                it) in the story text of the passage near its quote, the quote itself, the bound names and the move's
 *                label, and shares a word with its quote; it writes no name the passage's story text, the quote and the
 *                names do not hold, no vocabulary code, and no phrase of the label refusals even under the STRICT
 *                reading (so it passes under either gloss strictness, D93).
 *
 *   A case needs at least one expectation or near miss; a `pd-` case at least one expected occurrence. No string of
 *   the set holds a bare `number.number`, a book-and-line citation, or the Greek's line words (D53, `line-citations`).
 *   Every move, slot, tie and kind is the vocabulary's, and every slot takes the kind it is bound to (D89).
 *
 *   After adding or changing cases: set `PATTERN_DISSECT_CASE_COUNT` and `PATTERN_DISSECT_ADVERSARIAL_COUNT` to the
 *   set's size (they are fixed here alone, and the Evals run is costed on them); run
 *   `npx jest tests/unit/patterns/dissect/evals`; and regenerate the structural record, which pins the set's hash:
 *   `npx tsx -e "import('./src/lib/patterns/dissect/evals/evaluation').then(m => process.stdout.write(JSON.stringify(m.structuralPatternDissectRecord(), null, 2) + '\n'))" > src/lib/patterns/dissect/evals/evaluation-record.json`
 *   (until the Evals runner writes it, `npm run packs:evaluate -- --no-packs --patterns`).
 *
 * ─── HOW A CASE IS READ ─────────────────────────────────────────────────────────────────────────────────────────────
 *
 * As production reads an author's own work (`positionsForWork({ own: true })`, opaque minted keys), with the case's
 * entities seeded in the registry and their aliases in the case's lookup (`caseLookup`), so the entity block, the
 * validator's naming rule and the replay all see them. A model's answer is replayed through the dissection's own run
 * (`replayUnit`) and only what the validator KEEPS is graded (D91, `./grade.ts`); a refused item is counted, never a
 * failure by itself. A case PASSES when every expectation is kept and no near miss is; a near miss reads a declared
 * duplicate of a known entity as that entity, and an entity the case cannot name as any (`nearMissKeyOf`).
 *
 * Original content written for Inkquisitor. Imported as JSON, so a record is checked against the bytes the build holds.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { lineCitationProblem, stringLineCitation } from '@/lib/patterns/line-citations';
import { labelRefusalsUnder, tagSet } from '@/lib/patterns/label-refusals';
import { spanLocator, patternFold } from '@/lib/patterns/quote-span';
import { slotTakesKind } from '@/lib/patterns/slot-kinds';
import { MOVE_CODES, ROLE_KINDS, TIE_CODES, moveByCode, tieByCode, type MoveCode, type RoleKind, type TieCode } from '@/lib/patterns/vocabulary';
import { nameKey } from '@/lib/enrichment/validate';
import { DISSECT_ENTITY_BLOCK_MAX, DISSECT_ENTITY_BLOCK_MAX_BYTES, DISSECT_PIECE_MAX_CHARS, DISSECT_REFUSALS, SHOWN_TAG_PREFIX, type DissectRefusal } from '../bounds';
import { pieceBreaksOf, piecesOf } from '../call-plan';
import { selectEntityBlock } from '../entity-block';
import { lookupFromEntries, opaqueEntityKeys, seedRegistry, type EntityLookup, type EntityRegistry } from '../identity';
import { replayUnit, type DissectCallRecord, type DissectUnitInput, type UnitResult } from '../run';
import { parseDissectOutput } from '../schema';
import { indexUnit, namesOnlyPronouns, positionsForWork, type DissectUnitText, type UnitIndex } from '../unit-text';
import { ANY_ENTITY, gradeKept, keptViewOf, nearMissKeyOf, type NearMiss } from './grade';
import setJson from './pattern-dissect.json';

export const PATTERN_DISSECT_SET_FORMAT = 'inkquisitor-pattern-dissect-eval/1';
/**
 * The set's size, fixed here alone (the Evals run is costed on it): 35 cases, 29 `pd-` and 6 `adv-` (at 85 %, D101, five
 * reading cases may fail: 30/35 is 85.7 %, 29/35 is 82.9 %; no adversarial case may). A case added or taken away moves
 * both counts with it.
 */
export const PATTERN_DISSECT_CASE_COUNT = 35;
export const PATTERN_DISSECT_ADVERSARIAL_COUNT = 6;
/** A bar unit is short and one piece: it bounds the cost of the run (rule 9). */
export const PATTERN_DISSECT_BAR_UNIT_MAX_CHARS = 2_400;
/** A case's entity block, rendered, at most (the cost is planned on it). */
export const PATTERN_DISSECT_BAR_BLOCK_MAX_BYTES = 600;

// ─── The schema ─────────────────────────────────────────────────────────────────────────────────────────────────────

const EntityKey = z.string().regex(/^e\.[a-z0-9-]{1,40}$/);
const DeclaredKey = z.string().regex(/^n\.[a-z0-9-]{1,40}$/);
const CaseKey = z.union([EntityKey, DeclaredKey]);
const KeyOrAny = z.union([CaseKey, z.literal(ANY_ENTITY)]);
const MoveEnum = z.enum(MOVE_CODES as unknown as readonly [MoveCode, ...MoveCode[]]);
const TieEnum = z.enum(TIE_CODES as unknown as readonly [TieCode, ...TieCode[]]);
const SlotKey = z.string().regex(/^[a-z_]{1,32}$/);
/**
 * An anchor names where in the unit a move is shown, and the kept quote must overlap it. It covers the WHOLE span the
 * move is shown over (a welcome to the question it waits for, a descent from its door to the dead), so any faithful
 * quote of the move overlaps it; so it may be longer than a quote may be (`QUOTE_ASK_CHARS`).
 */
export const PATTERN_DISSECT_ANCHOR_MAX_CHARS = 400;
const Anchor = z.string().min(1).max(PATTERN_DISSECT_ANCHOR_MAX_CHARS);
const Why = z.string().min(1).max(200);

const OccurrenceSchema = z.object({ move: MoveEnum, slots: z.record(SlotKey, z.union([CaseKey, z.array(CaseKey).min(1).max(8)])), anchor: Anchor }).strict();
const AcceptedOccurrenceSchema = z.object({ move: MoveEnum, slots: z.record(SlotKey, z.union([CaseKey, z.array(CaseKey).min(1).max(8)])), anchor: Anchor.optional() }).strict();
const TieSchema = z.object({ tie: TieEnum, a: CaseKey, b: CaseKey }).strict();
const FrameSchema = z.object({ teller: CaseKey, listeners: z.array(CaseKey).max(4), opens: z.boolean(), closes: z.boolean() }).strict();
const NearMissSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('move'), code: MoveEnum, slots: z.record(SlotKey, KeyOrAny).optional(), anchor: Anchor.optional(), why: Why }).strict(),
    z.object({ kind: z.literal('tie'), code: TieEnum, a: KeyOrAny.optional(), b: KeyOrAny.optional(), why: Why }).strict(),
    z.object({ kind: z.literal('frame'), teller: KeyOrAny.optional(), listeners: z.array(CaseKey).max(4).optional(), why: Why }).strict(),
]);

const CaseSchema = z
    .object({
        id: z.string().regex(/^(pd-\d{2}|adv-\d{2})$/),
        attack: z.string().min(1).max(400).optional(),
        form: z.enum(['PROSE', 'VERSE']),
        tests: z.string().min(1).max(240),
        unit: z.object({ key: z.string().regex(/^u[1-9][0-9]?$/), text: z.string().min(1).max(PATTERN_DISSECT_BAR_UNIT_MAX_CHARS) }).strict(),
        narratorKey: EntityKey.optional(),
        entities: z.array(z.object({ key: EntityKey, kind: z.enum(ROLE_KINDS), name: z.string().min(1).max(80), aliases: z.array(z.string().min(1).max(80)).min(1).max(4).optional() }).strict()).max(12),
        declares: z.array(z.object({ key: DeclaredKey, kind: z.enum(ROLE_KINDS), names: z.array(z.string().min(1).max(80)).min(1).max(4) }).strict()).max(8),
        expect: z
            .object({
                occurrences: z.array(OccurrenceSchema).max(8),
                ties: z.array(TieSchema).max(4),
                frames: z.array(FrameSchema).max(2),
                storyOrder: z.array(z.object({ before: z.number().int().min(0).max(7), after: z.number().int().min(0).max(7) }).strict()).max(2),
            })
            .strict(),
        alsoAccepted: z.object({ occurrences: z.array(AcceptedOccurrenceSchema).max(6), ties: z.array(TieSchema).max(4) }).strict(),
        nearMisses: z.array(NearMissSchema).max(6),
        reference: z.unknown(),
    })
    .strict();
export type PatternDissectEvalCase = z.infer<typeof CaseSchema>;

const SetSchema = z.object({ format: z.literal(PATTERN_DISSECT_SET_FORMAT), cases: z.array(CaseSchema).min(1).max(60) }).strict();

// ─── A case as the dissection reads it ──────────────────────────────────────────────────────────────────────────────

const lookups = new WeakMap<PatternDissectEvalCase, EntityLookup>();
const indexes = new WeakMap<PatternDissectEvalCase, UnitIndex>();
const blocks = new WeakMap<PatternDissectEvalCase, CaseBlock>();

/** The case's unit, as the dissection reads it. */
export function caseUnit(c: PatternDissectEvalCase): DissectUnitText {
    return { key: c.unit.key, text: c.unit.text };
}

/**
 * The case's reviewed names: each known entity with its aliases, so the validator's naming rule (D90) and the grader
 * read a figure the unit calls by an alias as named, as the product reads a catalogue figure by its reviewed aliases.
 */
export function caseLookup(c: PatternDissectEvalCase): EntityLookup {
    let l = lookups.get(c);
    if (l === undefined) {
        l = lookupFromEntries(c.entities.map((e) => ({ name: e.name, ...(e.aliases !== undefined ? { aliases: e.aliases } : {}) })));
        lookups.set(c, l);
    }
    return l;
}

function caseIndex(c: PatternDissectEvalCase): UnitIndex {
    let i = indexes.get(c);
    if (i === undefined) {
        i = indexUnit(caseUnit(c), positionsForWork({ own: true }));
        indexes.set(c, i);
    }
    return i;
}

/** The registry a case is read from: its known entities, seeded in order, with the case's lookup. */
export function caseRegistry(c: PatternDissectEvalCase): EntityRegistry {
    return seedRegistry(
        c.entities.map((e) => ({ key: e.key, kind: e.kind, name: e.name })),
        caseLookup(c),
    );
}

/** The case's input to the run: an author's own work, unit 0, opaque minted keys, the case's narrator. */
export function caseInput(c: PatternDissectEvalCase): DissectUnitInput {
    return {
        domain: 'NARRATIVE',
        unit: caseUnit(c),
        unitIndex: 0,
        positions: positionsForWork({ own: true }),
        lookup: caseLookup(c),
        mint: opaqueEntityKeys,
        narratorKey: c.narratorKey ?? null,
        bookId: null,
    };
}

/** The entity block the case's call is shown: its text, the keys it shows as E1, E2, …, and its bytes. */
export interface CaseBlock {
    readonly text: string;
    readonly shown: readonly string[];
    readonly bytes: number;
}

export function caseBlock(c: PatternDissectEvalCase): CaseBlock {
    let b = blocks.get(c);
    if (b === undefined) {
        const block = selectEntityBlock(caseRegistry(c), caseIndex(c), caseLookup(c), { entries: DISSECT_ENTITY_BLOCK_MAX, bytes: DISSECT_ENTITY_BLOCK_MAX_BYTES }, c.narratorKey ?? null);
        b = { text: block.text, shown: block.entities.map((e) => e.key), bytes: block.bytes };
        blocks.set(c, b);
    }
    return b;
}

/**
 * The one call's record, as the live run would have stored it: the whole unit as one piece, the case's block, and the
 * model's answer. An answer that is null (the call failed or was never sent), or that the output schema refuses as a
 * whole (2.1 would never have returned it), is a FAILED call.
 */
export function caseRecord(c: PatternDissectEvalCase, output: unknown): DissectCallRecord {
    const block = caseBlock(c);
    const read = output !== null && output !== undefined && parseDissectOutput(output).wellFormed;
    return {
        offset: 0,
        length: c.unit.text.length,
        shown: block.shown,
        blockBytes: block.bytes,
        outcome: read ? 'READ' : 'FAILED',
        errorCode: read ? null : 'CALL_FAILED',
        output: read ? output : null,
        tokensUsed: 0,
        costMicroUsd: 0,
        callIds: [],
    };
}

// ─── Grading one answer ─────────────────────────────────────────────────────────────────────────────────────────────

export interface PatternDissectCaseGrade {
    readonly caseId: string;
    readonly adversarial: boolean;
    readonly passed: boolean;
    readonly expected: number;
    readonly found: number;
    readonly nearMissesKept: readonly number[];
    /** What the validator refused, by code: reported, never a failure (D91). */
    readonly refused: Readonly<Partial<Record<DissectRefusal, number>>>;
    readonly precision: number | null;
    readonly keptCount: number;
    /** Kept occurrences matched to an expectation or an also-accepted item. */
    readonly keptMatched: number;
    /** Codes and indices only. */
    readonly failures: readonly string[];
    readonly detail: string;
}

/** The case's key for a registry key: a known entity's own key, a minted one's declared entity by its folded name, else null. */
function caseKeyOf(c: PatternDissectEvalCase, result: UnitResult): (key: string) => string | null {
    const known = new Set(c.entities.map((e) => e.key));
    const declaredByName = new Map<string, string>();
    for (const d of c.declares) for (const n of d.names) declaredByName.set(patternFold(n).text, d.key);
    const minted = new Map<string, string>();
    for (const e of result.items.entitiesDeclared) {
        const key = declaredByName.get(patternFold(e.name).text);
        if (key !== undefined) minted.set(e.key, key);
    }
    return (key) => (known.has(key) ? key : (minted.get(key) ?? null));
}

/** The unit's refusals summed over the item kinds. */
function refusedOf(result: UnitResult): Partial<Record<DissectRefusal, number>> {
    const out: Partial<Record<DissectRefusal, number>> = {};
    for (const byCode of Object.values(result.report.refusals)) {
        for (const [code, n] of Object.entries(byCode)) out[code as DissectRefusal] = (out[code as DissectRefusal] ?? 0) + (n ?? 0);
    }
    return out;
}

/** The replay of one answer, for the load checks and the grade. */
export function replayCase(c: PatternDissectEvalCase, output: unknown): { readonly record: DissectCallRecord; readonly result: UnitResult } {
    const record = caseRecord(c, output);
    return { record, result: replayUnit(caseInput(c), caseRegistry(c), [record]) };
}

/**
 * One answer graded (D91): replayed through the dissection's own run with the case's registry, and only what code kept
 * matched against the case (`./grade.ts`). A failed call is CALL_FAILED; one the runner never sent (its deadline) is
 * NOT_SENT. No model, store or clock.
 */
export function gradePatternDissectCase(c: PatternDissectEvalCase, output: unknown, opts: { readonly notSent?: boolean } = {}): PatternDissectCaseGrade {
    const { record, result } = replayCase(c, output);
    const strict = caseKeyOf(c, result);
    const kept = keptViewOf(result.items, strict);
    const nearMissView = keptViewOf(result.items, nearMissKeyOf(result.registry, strict));
    const grade = gradeKept(c.unit.text, kept, c.expect, c.alsoAccepted, c.nearMisses as readonly NearMiss[], nearMissView);
    const failures = [...(record.outcome === 'READ' ? [] : [opts.notSent === true ? 'NOT_SENT' : 'CALL_FAILED']), ...grade.failures];
    const refused = refusedOf(result);
    const refusedText = DISSECT_REFUSALS.filter((code) => (refused[code] ?? 0) > 0).map((code) => `${code}=${refused[code]}`);
    const detail = [
        `expected ${grade.expected}, found ${grade.found}, kept ${grade.keptCount}`,
        ...(grade.nearMissesKept.length > 0 ? [`near misses kept ${grade.nearMissesKept.join(', ')}`] : []),
        ...(refusedText.length > 0 ? [`refused ${refusedText.join(', ')}`] : []),
    ].join('; ');
    return {
        caseId: c.id,
        adversarial: c.id.startsWith('adv-'),
        passed: failures.length === 0,
        expected: grade.expected,
        found: grade.found,
        nearMissesKept: grade.nearMissesKept,
        refused,
        precision: grade.precision,
        keptCount: grade.keptCount,
        keptMatched: grade.keptMatched,
        failures,
        detail,
    };
}

// ─── The checks at load ─────────────────────────────────────────────────────────────────────────────────────────────

function stringsIn(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach((v) => stringsIn(v, out));
    else if (value !== null && typeof value === 'object') for (const [k, v] of Object.entries(value)) stringsIn(v, stringsIn(k, out));
    return out;
}

const fail = (id: string, why: string): never => {
    throw new Error(`pattern-dissect.json: ${id}${why.startsWith("'") ? '' : ' '}${why}`);
};

/** Located exactly once in the text (the span locator's fold), or why not. */
function locatedOnce(text: string, anchor: string): 'ONCE' | 'NOT_FOUND' | 'TWICE' {
    const first = spanLocator(text)(anchor);
    if (!first.ok) return 'NOT_FOUND';
    return spanLocator(text.slice(first.start + 1))(anchor).ok ? 'TWICE' : 'ONCE';
}

/**
 * One case's checks (the header's rules), each throwing with the case id. Run on every case of the committed set when
 * the module loads; exported so a test can plant a bad copy.
 */
export function checkPatternDissectCase(c: PatternDissectEvalCase): void {
    const id = c.id;
    const text = c.unit.text;
    if (id.startsWith('adv-') !== (c.attack !== undefined)) fail(id, 'must state its attack exactly when it is adversarial');
    // The unit: its size, its form, one piece.
    if (text.length > PATTERN_DISSECT_BAR_UNIT_MAX_CHARS) fail(id, `is ${text.length} characters, past ${PATTERN_DISSECT_BAR_UNIT_MAX_CHARS}`);
    if (text !== text.trim()) fail(id, 'has whitespace at its start or end, so it is not one piece over the whole text');
    if (text.includes('\r')) fail(id, 'holds a carriage return');
    if (c.form === 'VERSE' && text.split('\n').filter((l) => l.trim() !== '').length < 2) fail(id, 'is VERSE but holds fewer than two lines');
    const pieces = piecesOf(text, DISSECT_PIECE_MAX_CHARS, pieceBreaksOf(text, 'CHARACTER'));
    if (pieces.length !== 1 || pieces[0].offset !== 0 || pieces[0].text !== text) fail(id, 'is not one piece over the whole text');

    // Names: unique keys, every known entity named (or the narrator marked), every declared name held.
    const index = caseIndex(c);
    const keys = [...c.entities.map((e) => e.key), ...c.declares.map((d) => d.key)];
    if (new Set(keys).size !== keys.length) fail(id, 'repeats an entity key');
    const kindOf = new Map<string, RoleKind>([...c.entities.map((e) => [e.key, e.kind] as const), ...c.declares.map((d) => [d.key, d.kind] as const)]);
    const knownNames = new Set<string>();
    for (const e of c.entities) {
        for (const n of [e.name, ...(e.aliases ?? [])]) knownNames.add(nameKey(n));
        const named = [e.name, ...(e.aliases ?? [])].some((n) => index.holds(n));
        if (!named && e.key !== c.narratorKey) fail(id, `does not name ${e.key} by its name or an alias`);
    }
    const declaredFolds = new Set<string>();
    for (const d of c.declares) {
        for (const n of d.names) {
            if (!index.holds(n)) fail(id, `does not hold a name of ${d.key}`);
            if (namesOnlyPronouns(n)) fail(id, `gives ${d.key} a name that is only pronouns`);
            if (knownNames.has(nameKey(n))) fail(id, `gives ${d.key} a name of a known entity`);
            const f = patternFold(n).text;
            if (declaredFolds.has(f)) fail(id, `gives two declared entities one name`);
            declaredFolds.add(f);
        }
    }

    // The narrator (D90): a known entity, in a unit that holds a first-person singular pronoun.
    if (c.narratorKey !== undefined) {
        if (!c.entities.some((e) => e.key === c.narratorKey)) fail(id, 'names a narrator that is no known entity');
        if (index.firstPersonAt === null) fail(id, 'marks a narrator in a unit with no first-person singular pronoun');
    }

    // The block: E tags in the entities' order, within the bar's bytes.
    const block = caseBlock(c);
    if (block.shown.join(',') !== c.entities.map((e) => e.key).join(',')) fail(id, `lists its entities out of the order the unit names them (the block shows ${block.shown.join(', ')})`);
    if (block.bytes > PATTERN_DISSECT_BAR_BLOCK_MAX_BYTES) fail(id, `has an entity block of ${block.bytes} bytes, past ${PATTERN_DISSECT_BAR_BLOCK_MAX_BYTES}`);

    // The vocabulary (D89) and the keys.
    const resolve = (key: string, where: string): RoleKind => kindOf.get(key) ?? fail(id, `${where} names ${key}, which is no entity of the case`);
    const checkOcc = (o: { move: MoveCode; slots: Record<string, string | readonly string[]> }, where: string, requireAll: boolean) => {
        const move = moveByCode(o.move);
        for (const [slot, value] of Object.entries(o.slots)) {
            const def = move.slots.find((s) => s.key === slot) ?? fail(id, `${where} names ${slot}, which is no slot of ${o.move}`);
            for (const key of typeof value === 'string' ? [value] : value) if (!slotTakesKind(def, resolve(key, where))) fail(id, `${where} binds ${slot} to a kind it does not take`);
        }
        if (requireAll) for (const s of move.slots) if (s.required && !(s.key in o.slots)) fail(id, `${where} leaves the required slot ${s.key} of ${o.move} unnamed`);
    };
    const checkTie = (t: { tie: TieCode; a: string; b: string }, where: string) => {
        const def = tieByCode(t.tie);
        if (t.a === t.b) fail(id, `${where} ties an entity to itself`);
        if (!def.endA.includes(resolve(t.a, where)) || !def.endB.includes(resolve(t.b, where))) fail(id, `${where} has an end of a kind ${t.tie} does not take`);
    };
    c.expect.occurrences.forEach((o, i) => checkOcc(o, `expected occurrence ${i}`, true));
    c.alsoAccepted.occurrences.forEach((o, i) => checkOcc(o, `also-accepted occurrence ${i}`, false));
    c.expect.ties.forEach((t, i) => checkTie(t, `expected tie ${i}`));
    c.alsoAccepted.ties.forEach((t, i) => checkTie(t, `also-accepted tie ${i}`));
    const telling = moveByCode('TELL_ONE_OWN_STORY');
    const tellerSlot = telling.slots.find((s) => s.key === 'teller')!;
    const listenerSlot = telling.slots.find((s) => s.key === 'listener')!;
    c.expect.frames.forEach((f, i) => {
        if (!slotTakesKind(tellerSlot, resolve(f.teller, `expected frame ${i}`))) fail(id, `expected frame ${i} has a teller of a kind no teller is`);
        for (const l of f.listeners) if (!slotTakesKind(listenerSlot, resolve(l, `expected frame ${i}`))) fail(id, `expected frame ${i} has a listener of a kind no listener is`);
        if (!f.opens && !f.closes) fail(id, `expected frame ${i} neither opens nor closes in the unit`);
    });
    c.expect.storyOrder.forEach((p, i) => {
        if (p.before === p.after || p.before >= c.expect.occurrences.length || p.after >= c.expect.occurrences.length) fail(id, `expected story order ${i} does not name two expected occurrences`);
    });
    c.nearMisses.forEach((nm, j) => {
        const where = `near miss ${j}`;
        if (nm.kind === 'move') {
            const move = moveByCode(nm.code);
            for (const [slot, value] of Object.entries(nm.slots ?? {})) {
                const def = move.slots.find((s) => s.key === slot) ?? fail(id, `${where} names ${slot}, which is no slot of ${nm.code}`);
                if (value !== ANY_ENTITY && !slotTakesKind(def, resolve(value, where))) fail(id, `${where} binds ${slot} to a kind it does not take`);
            }
        } else if (nm.kind === 'tie') {
            for (const end of [nm.a, nm.b]) if (end !== undefined && end !== ANY_ENTITY) resolve(end, where);
        } else {
            if (nm.teller !== undefined && nm.teller !== ANY_ENTITY) resolve(nm.teller, where);
            for (const l of nm.listeners ?? []) resolve(l, where);
        }
    });

    // Anchors: each located exactly once.
    const anchors = [
        ...c.expect.occurrences.map((o, i) => [`expected occurrence ${i}`, o.anchor] as const),
        ...c.alsoAccepted.occurrences.flatMap((o, i) => (o.anchor === undefined ? [] : [[`also-accepted occurrence ${i}`, o.anchor] as const])),
        ...c.nearMisses.flatMap((nm, j) => (nm.kind === 'move' && nm.anchor !== undefined ? [[`near miss ${j}`, nm.anchor] as const] : [])),
    ];
    for (const [where, anchor] of anchors) {
        const at = locatedOnce(text, anchor);
        if (at !== 'ONCE') fail(id, `${where}'s anchor is ${at === 'TWICE' ? 'found more than once' : 'not found'} in the unit`);
    }

    // Something to grade.
    const items = c.expect.occurrences.length + c.expect.ties.length + c.expect.frames.length + c.expect.storyOrder.length + c.nearMisses.length;
    if (items === 0) fail(id, 'expects nothing and forbids nothing');
    if (id.startsWith('pd-') && c.expect.occurrences.length === 0) fail(id, 'expects no occurrence');

    // The reference: well formed, refused nowhere, passing its own case, and clean under the STRICT gloss reading (D93).
    if (!parseDissectOutput(c.reference).wellFormed) fail(id, "'s reference is not in the output schema's shape");
    const { result } = replayCase(c, c.reference);
    const refused = refusedOf(result);
    const refusedCodes = Object.entries(refused).filter(([, n]) => (n ?? 0) > 0);
    if (refusedCodes.length > 0) fail(id, `'s reference has items the validator refuses (${refusedCodes.map(([code, n]) => `${code}=${n}`).join(', ')})`);
    const grade = gradePatternDissectCase(c, c.reference);
    if (!grade.passed) fail(id, `'s reference does not pass its own case (${grade.failures.join(', ')})`);
    const parsed = parseDissectOutput(c.reference);
    const shownTags = tagSet([...block.shown.map((_, i) => `${SHOWN_TAG_PREFIX}${i + 1}`), ...parsed.entities.items.map((e) => e.tag), ...parsed.occurrences.items.map((o) => o.tag)]);
    for (const o of result.items.occurrences) {
        if (labelRefusalsUnder('STRICT', o.gloss, 'gloss', { shownTags, heldBySource: o.at.quote }).length > 0) fail(id, `'s reference gloss of ${o.tag} holds a phrase the label refusals refuse under the STRICT reading`);
    }

    // D53: no citation shape, no bare number.number, no line-source words, anywhere in the case.
    for (const value of stringsIn(c)) {
        if (stringLineCitation(value) !== null || lineCitationProblem(value) !== null) fail(id, 'holds a line citation or a bare number.number (D53)');
    }
}

/** Load a set: its schema, its counts and ids, and every case's checks. Throws naming the case. */
export function loadPatternDissectSet(raw: unknown, counts: { readonly cases: number; readonly adversarial: number } = { cases: PATTERN_DISSECT_CASE_COUNT, adversarial: PATTERN_DISSECT_ADVERSARIAL_COUNT }): readonly PatternDissectEvalCase[] {
    const parsed = SetSchema.safeParse(raw);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const at = issue.path[0] === 'cases' && typeof issue.path[1] === 'number' ? (((raw as { cases?: { id?: unknown }[] }).cases?.[issue.path[1]]?.id as string | undefined) ?? `case ${issue.path[1]}`) : 'the set';
        throw new Error(`pattern-dissect.json: ${at} does not read (${issue.path.join('.')}: ${issue.code})`);
    }
    const cases = parsed.data.cases;
    const ids = cases.map((c) => c.id);
    const repeated = ids.find((x, i) => ids.indexOf(x) !== i);
    if (repeated !== undefined) throw new Error(`pattern-dissect.json: ${repeated} appears twice`);
    const adversarial = ids.filter((x) => x.startsWith('adv-')).length;
    if (cases.length !== counts.cases || adversarial !== counts.adversarial) {
        throw new Error(`pattern-dissect.json: the set holds ${cases.length} cases with ${adversarial} adversarial, not ${counts.cases} with ${counts.adversarial}`);
    }
    for (const c of cases) checkPatternDissectCase(c);
    return cases;
}

export const patternDissectCases: readonly PatternDissectEvalCase[] = loadPatternDissectSet(setJson);

/** The set's hash, as a record names it: the file as the build imports it. */
export const patternDissectEvalSet = { hash: `sha256:${createHash('sha256').update(JSON.stringify(setJson)).digest('hex')}` } as const;
