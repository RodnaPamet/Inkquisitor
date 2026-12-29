/**
 * THE GOLD SET OVER THE TWO WORKS (Phase 8.1; D11, D53, D90, D91; docs/patterns/gold-excerpts.md): excerpts of
 * Longfellow's Divine Comedy and Butler's Odyssey, each one unit the dissection reads in ONE piece, grouped into the
 * research's fifteen cases (docs/patterns/research/two-works.md, section 5) as the vocabulary reads them, with what a
 * reading must keep in each excerpt, what it must not, and a reference answer.
 *
 * IT IS A REPORT, NEVER PART OF THE BAR (the roadmap's 8.1 EVALUATION): the catalogue is dissected from these same
 * texts, so a figure over them would be a figure over the material the catalogue is reviewed from. Nothing gates on it:
 * no record gate, no usecase and no page imports this module (a unit test holds that), only the gold report
 * (`./gold-report.ts`), the runner and the tests. It reads the excerpt files from `<cwd>` (`GOLD_EXCERPTS_DIR`).
 *
 * ─── WHAT AN EXCERPT ROW HOLDS (`gold-set.json`, format `inkquisitor-pattern-dissect-gold/1`) ───────────────────────
 *
 *   id, file     `g<NN><letter>` and `<id>.txt`, the file `scripts/patterns/build-gold-excerpts.js` cut (never edit
 *                one by hand), with its SHA-256 (`sha256`, bare hex), which the loader recomputes.
 *   work         the catalogue work, as a dissection names it (`{ catalogue: 'ODYSSEY' }` or `{ catalogue: 'COMMEDIA' }`),
 *                never a bare `work: 'ODYSSEY'` beside other members (D53: the guard holds every object naming the
 *                Odyssey as its `work` to exactly a book and paragraphs).
 *   key          the excerpt's unit (`od.<book>`, `inf.<canto>`, `purg.<canto>`, `par.<canto>`): one of the work's units.
 *   passage      the citation, exactly the vocabulary's `Passage` (`{ work: 'ODYSSEY', book, paragraphs }` or
 *                `{ work: 'COMMEDIA', cantica, canto, lines }`): the loader derives its unit from it, reads the excerpt from
 *                its first line or paragraph, and refuses a text whose lines or paragraphs, as the dissection counts
 *                them, are not the passage's number. Which lines they are is the builder's to say: a unit test holds
 *                the builder's excerpt list to these passages, and each file to the cut it made (its SHA-256).
 *   tests        what the excerpt tests, for developers.
 *   narratorKey  (optional) the work's first-person narrator in this excerpt, marked by code (D90).
 *   entities, declares, expect, alsoAccepted, nearMisses, reference   the bar set's shapes (`./eval-set.ts`, its
 *                header), with one difference: an expected occurrence MAY leave out its anchor when the excerpt shows
 *                the move in more than one place (a recognition told, then shown; a song sung twice), so that a reading
 *                quoting either place is matched. An excerpt may expect nothing when it exists for its near misses.
 *
 * ─── HOW AN EXCERPT IS READ ─────────────────────────────────────────────────────────────────────────────────────────
 *
 * As the catalogue will read it: in its work's position scheme (`positionsForWork`: the Commedia by line from the
 * excerpt's first, the Odyssey by Butler's paragraph from its first), with the excerpt's entities seeded and their
 * reviewed aliases in the excerpt's own lookup, keys minted opaque (`opaqueEntityKeys`), the narrator marked by code.
 * A model's answer is replayed through the dissection's own run (`replayUnit`) and only what the validator KEEPS is
 * graded, by the bar's own matcher (`./grade.ts`, D91). An excerpt PASSES when every expectation is kept and no near
 * miss is; a case passes when every one of its excerpts does.
 *
 * The excerpts are public-domain text (both translations predate 1929); the rows, expectations and references are
 * original content written for Inkquisitor.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { nameKey } from '@/lib/enrichment/validate';
import { catalogueWorkUnits, passagePlaces } from '@/lib/patterns/input-shape';
import { labelRefusalsUnder, tagSet } from '@/lib/patterns/label-refusals';
import { lineCitationProblem, stringLineCitation } from '@/lib/patterns/line-citations';
import { patternFold, spanLocator } from '@/lib/patterns/quote-span';
import { slotTakesKind } from '@/lib/patterns/slot-kinds';
import { MOVE_CODES, ROLE_KINDS, TIE_CODES, moveByCode, passageLocator, tieByCode, type MoveCode, type Passage, type RoleKind, type TieCode } from '@/lib/patterns/vocabulary';
import { DISSECT_ENTITY_BLOCK_MAX, DISSECT_ENTITY_BLOCK_MAX_BYTES, DISSECT_PIECE_MAX_CHARS, SHOWN_TAG_PREFIX, type DissectRefusal } from '../bounds';
import { pieceBreaksOf, piecesOf } from '../call-plan';
import { selectEntityBlock } from '../entity-block';
import { lookupFromEntries, opaqueEntityKeys, seedRegistry, type EntityLookup, type EntityRegistry } from '../identity';
import { replayUnit, type DissectCallRecord, type DissectUnitInput, type UnitResult } from '../run';
import { parseDissectOutput } from '../schema';
import { indexUnit, namesOnlyPronouns, positionsForWork, type DissectUnitText, type UnitIndex } from '../unit-text';
import { ANY_ENTITY, gradeKept, keptViewOf, nearMissKeyOf, type ExpectedOcc, type NearMiss } from './grade';
import setJson from './gold-set.json';

export const PATTERN_DISSECT_GOLD_FORMAT = 'inkquisitor-pattern-dissect-gold/1';
/** The research's fifteen cases, and the excerpts they are shown in. */
export const PATTERN_GOLD_CASE_COUNT = 15;
export const PATTERN_GOLD_EXCERPT_COUNT = 38;
/** An excerpt is one piece of the dissection. */
export const PATTERN_GOLD_EXCERPT_MAX_CHARS = DISSECT_PIECE_MAX_CHARS;
/** An excerpt's entity block, rendered, at most: the bar's own cap, so the run's cost is planned on what the code allows. */
export const PATTERN_GOLD_BLOCK_MAX_BYTES = 600;
/** Where the excerpt files are, from the repository's root (read from `<cwd>`). */
export const GOLD_EXCERPTS_DIR = 'src/lib/patterns/dissect/evals/gold';
/**
 * What may not survive in an excerpt: the archive's name and domain, its "etext", small print and START or END markers,
 * the "produced by" and "prepared by" credits, the Digital Dante courtesy and its institute, the volunteers' names (8.2's
 * list), the `[Greek]` placeholders and the `{n}` footnote markers. The excerpt builder holds the same expression (a unit
 * test reads both).
 */
export const GOLD_REMNANTS = /gutenberg|pglaf|\be-?texts?\b|small print|\*\*\*\s*(?:START|END)\b|produced by|prepared by|digital dante|\bILT\b|dennis mccarthy|jim tinsley|michael s\.? hart|\[greek\]|\{\d+\}/i;

// ─── The schema ─────────────────────────────────────────────────────────────────────────────────────────────────────

const EntityKey = z.string().regex(/^e\.[a-z0-9-]{1,40}$/);
const DeclaredKey = z.string().regex(/^n\.[a-z0-9-]{1,40}$/);
const CaseKey = z.union([EntityKey, DeclaredKey]);
const KeyOrAny = z.union([CaseKey, z.literal(ANY_ENTITY)]);
const MoveEnum = z.enum(MOVE_CODES as unknown as readonly [MoveCode, ...MoveCode[]]);
const TieEnum = z.enum(TIE_CODES as unknown as readonly [TieCode, ...TieCode[]]);
const SlotKey = z.string().regex(/^[a-z_]{1,32}$/);
const Anchor = z.string().min(1).max(240);
const Why = z.string().min(1).max(200);
const Slots = z.record(SlotKey, z.union([CaseKey, z.array(CaseKey).min(1).max(8)]));

const OccurrenceSchema = z.object({ move: MoveEnum, slots: Slots, anchor: Anchor.optional() }).strict();
const TieSchema = z.object({ tie: TieEnum, a: CaseKey, b: CaseKey }).strict();
const FrameSchema = z.object({ teller: CaseKey, listeners: z.array(CaseKey).max(4), opens: z.boolean(), closes: z.boolean() }).strict();
const NearMissSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('move'), code: MoveEnum, slots: z.record(SlotKey, KeyOrAny).optional(), anchor: Anchor.optional(), why: Why }).strict(),
    z.object({ kind: z.literal('tie'), code: TieEnum, a: KeyOrAny.optional(), b: KeyOrAny.optional(), why: Why }).strict(),
    z.object({ kind: z.literal('frame'), teller: KeyOrAny.optional(), listeners: z.array(CaseKey).max(4).optional(), why: Why }).strict(),
]);

const PassageSchema = z.discriminatedUnion('work', [
    z.object({ work: z.literal('ODYSSEY'), book: z.number().int().min(1).max(24), paragraphs: z.tuple([z.number().int().min(0), z.number().int().min(0)]) }).strict(),
    z.object({ work: z.literal('COMMEDIA'), cantica: z.enum(['INFERNO', 'PURGATORIO', 'PARADISO']), canto: z.number().int().min(1).max(34), lines: z.tuple([z.number().int().min(1), z.number().int().min(1)]) }).strict(),
]);

const ExcerptSchema = z
    .object({
        id: z.string().regex(/^g\d{2}[a-z]$/),
        file: z.string().regex(/^g\d{2}[a-z]\.txt$/),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
        work: z.object({ catalogue: z.enum(['ODYSSEY', 'COMMEDIA']) }).strict(),
        key: z.string().regex(/^(?:od|inf|purg|par)\.[1-9][0-9]?$/),
        passage: PassageSchema,
        tests: z.string().min(1).max(240),
        narratorKey: EntityKey.optional(),
        entities: z.array(z.object({ key: EntityKey, kind: z.enum(ROLE_KINDS), name: z.string().min(1).max(80), aliases: z.array(z.string().min(1).max(80)).min(1).max(4).optional() }).strict()).max(16),
        declares: z.array(z.object({ key: DeclaredKey, kind: z.enum(ROLE_KINDS), names: z.array(z.string().min(1).max(80)).min(1).max(8) }).strict()).max(8),
        expect: z
            .object({
                occurrences: z.array(OccurrenceSchema).max(8),
                ties: z.array(TieSchema).max(4),
                frames: z.array(FrameSchema).max(2),
                storyOrder: z.array(z.object({ before: z.number().int().min(0).max(7), after: z.number().int().min(0).max(7) }).strict()).max(2),
            })
            .strict(),
        alsoAccepted: z.object({ occurrences: z.array(OccurrenceSchema).max(8), ties: z.array(TieSchema).max(4) }).strict(),
        nearMisses: z.array(NearMissSchema).max(8),
        reference: z.unknown(),
    })
    .strict();
export type PatternDissectGoldExcerpt = z.infer<typeof ExcerptSchema>;

const CaseSchema = z.object({ id: z.string().regex(/^g\d{2}$/), title: z.string().min(1).max(120), excerpts: z.array(z.string().regex(/^g\d{2}[a-z]$/)).min(1).max(8) }).strict();
export type PatternDissectGoldCase = z.infer<typeof CaseSchema>;

const GoldSetSchema = z.object({ format: z.literal(PATTERN_DISSECT_GOLD_FORMAT), cases: z.array(CaseSchema).min(1).max(30), excerpts: z.array(ExcerptSchema).min(1).max(60) }).strict();

// ─── An excerpt as the dissection reads it ──────────────────────────────────────────────────────────────────────────

/** How an excerpt's text is read: the committed file, from `<cwd>`. A test hands in another reader. */
export type GoldTextReader = (file: string) => string;
export const readCommittedExcerpt: GoldTextReader = (file) => readFileSync(join(process.cwd(), GOLD_EXCERPTS_DIR, file), 'utf8');

const texts = new WeakMap<PatternDissectGoldExcerpt, string>();
const lookups = new WeakMap<PatternDissectGoldExcerpt, EntityLookup>();
const indexes = new WeakMap<PatternDissectGoldExcerpt, UnitIndex>();
const blocks = new WeakMap<PatternDissectGoldExcerpt, GoldBlock>();

/** An excerpt's text: the one the loader verified against its SHA-256. */
export function goldExcerptText(e: PatternDissectGoldExcerpt): string {
    const t = texts.get(e);
    if (t === undefined) throw new Error(`gold-set.json: ${e.id}'s text was not read by the loader`);
    return t;
}

/** The first line or paragraph an excerpt's passage names. */
export function goldFirstPosition(e: PatternDissectGoldExcerpt): number {
    return e.passage.work === 'ODYSSEY' ? e.passage.paragraphs[0] : e.passage.lines[0];
}

/** The excerpt's unit, as the dissection reads it: its key, its text, its first line or paragraph. */
export function goldUnit(e: PatternDissectGoldExcerpt): DissectUnitText {
    return { key: e.key, text: goldExcerptText(e), firstPosition: goldFirstPosition(e) };
}

/** The excerpt's reviewed names: each known entity with its aliases. */
export function goldLookup(e: PatternDissectGoldExcerpt): EntityLookup {
    let l = lookups.get(e);
    if (l === undefined) {
        l = lookupFromEntries(e.entities.map((x) => ({ name: x.name, ...(x.aliases !== undefined ? { aliases: x.aliases } : {}) })));
        lookups.set(e, l);
    }
    return l;
}

function goldIndex(e: PatternDissectGoldExcerpt): UnitIndex {
    let i = indexes.get(e);
    if (i === undefined) {
        i = indexUnit(goldUnit(e), positionsForWork(e.work));
        indexes.set(e, i);
    }
    return i;
}

/** The registry an excerpt is read from: its known entities, seeded in order, with the excerpt's lookup. */
export function goldRegistry(e: PatternDissectGoldExcerpt): EntityRegistry {
    return seedRegistry(
        e.entities.map((x) => ({ key: x.key, kind: x.kind, name: x.name })),
        goldLookup(e),
    );
}

/** The excerpt's input to the run: its work's positions, the excerpt's lookup, opaque minted keys, its narrator. */
export function goldInput(e: PatternDissectGoldExcerpt): DissectUnitInput {
    return {
        domain: 'NARRATIVE',
        unit: goldUnit(e),
        unitIndex: 0,
        positions: positionsForWork(e.work),
        lookup: goldLookup(e),
        mint: opaqueEntityKeys,
        narratorKey: e.narratorKey ?? null,
        bookId: null,
    };
}

/**
 * The entity block an excerpt's call is shown: its text, the keys it shows as E1, E2, …, and its bytes. Read once a
 * row (as its lookup and index are): a row is the loader's, never changed after it is read, and an edited copy is a row
 * of its own.
 */
export interface GoldBlock {
    readonly text: string;
    readonly shown: readonly string[];
    readonly bytes: number;
}

export function goldBlock(e: PatternDissectGoldExcerpt): GoldBlock {
    let b = blocks.get(e);
    if (b === undefined) {
        const block = selectEntityBlock(goldRegistry(e), goldIndex(e), goldLookup(e), { entries: DISSECT_ENTITY_BLOCK_MAX, bytes: DISSECT_ENTITY_BLOCK_MAX_BYTES }, e.narratorKey ?? null);
        b = { text: block.text, shown: block.entities.map((x) => x.key), bytes: block.bytes };
        blocks.set(e, b);
    }
    return b;
}

/** The one call's record: the whole excerpt as one piece, its block, and the answer (null or ill-formed: a FAILED call). */
export function goldRecord(e: PatternDissectGoldExcerpt, output: unknown): DissectCallRecord {
    const block = goldBlock(e);
    const read = output !== null && output !== undefined && parseDissectOutput(output).wellFormed;
    return {
        offset: 0,
        length: goldExcerptText(e).length,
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

/** One answer replayed through the dissection's own run with the excerpt's registry. */
export function replayGoldExcerpt(e: PatternDissectGoldExcerpt, output: unknown): { readonly record: DissectCallRecord; readonly result: UnitResult } {
    const record = goldRecord(e, output);
    return { record, result: replayUnit(goldInput(e), goldRegistry(e), [record]) };
}

// ─── Grading one answer ─────────────────────────────────────────────────────────────────────────────────────────────

export interface PatternDissectGoldGrade {
    readonly excerptId: string;
    /** The passage as a reader cites it (`passageLocator`). */
    readonly passage: string;
    readonly passed: boolean;
    readonly expected: number;
    readonly found: number;
    readonly nearMissesKept: readonly number[];
    /** What the validator refused, by code: reported, never a failure (D91). */
    readonly refused: Readonly<Partial<Record<DissectRefusal, number>>>;
    readonly precision: number | null;
    readonly keptCount: number;
    /** Kept occurrences matched to an expectation or an also-accepted item (precision's numerator). */
    readonly keptMatched: number;
    /** Codes and indices only. */
    readonly failures: readonly string[];
}

/** The excerpt's key for a registry key: a known entity's own, a minted one's declared entity by its folded name, else null. */
function excerptKeyOf(e: PatternDissectGoldExcerpt, result: UnitResult): (key: string) => string | null {
    const known = new Set(e.entities.map((x) => x.key));
    const declaredByName = new Map<string, string>();
    for (const d of e.declares) for (const n of d.names) declaredByName.set(patternFold(n).text, d.key);
    const minted = new Map<string, string>();
    for (const x of result.items.entitiesDeclared) {
        const key = declaredByName.get(patternFold(x.name).text);
        if (key !== undefined) minted.set(x.key, key);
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

/**
 * One answer graded (D91): replayed with the excerpt's registry, and only what code kept matched against the excerpt
 * by the bar's matcher. A failed call is CALL_FAILED, one the runner never sent NOT_SENT.
 */
export function gradeGoldExcerpt(e: PatternDissectGoldExcerpt, output: unknown, opts: { readonly notSent?: boolean } = {}): PatternDissectGoldGrade {
    const { record, result } = replayGoldExcerpt(e, output);
    const strict = excerptKeyOf(e, result);
    const nearMissView = keptViewOf(result.items, nearMissKeyOf(result.registry, strict));
    const grade = gradeKept(goldExcerptText(e), keptViewOf(result.items, strict), e.expect, e.alsoAccepted, e.nearMisses as readonly NearMiss[], nearMissView);
    const callFailure = record.outcome === 'READ' ? null : opts.notSent === true ? 'NOT_SENT' : 'CALL_FAILED';
    const failures = [...(callFailure === null ? [] : [callFailure]), ...grade.failures];
    return {
        excerptId: e.id,
        passage: passageLocator(e.passage as Passage),
        passed: failures.length === 0,
        expected: grade.expected,
        found: grade.found,
        nearMissesKept: grade.nearMissesKept,
        refused: refusedOf(result),
        precision: grade.precision,
        keptCount: grade.keptCount,
        keptMatched: grade.keptMatched,
        failures,
    };
}

// ─── The checks at load ─────────────────────────────────────────────────────────────────────────────────────────────

function stringsIn(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach((v) => stringsIn(v, out));
    else if (value !== null && typeof value === 'object') for (const [k, v] of Object.entries(value)) stringsIn(v, stringsIn(k, out));
    return out;
}

/** Located exactly once in the text (the span locator's fold), or why not. */
function locatedOnce(text: string, anchor: string): 'ONCE' | 'NOT_FOUND' | 'TWICE' {
    const first = spanLocator(text)(anchor);
    if (!first.ok) return 'NOT_FOUND';
    return spanLocator(text.slice(first.start + 1))(anchor).ok ? 'TWICE' : 'ONCE';
}

/** How many positions (paragraphs or non-blank lines) a text spans in its work's scheme. */
function positionsSpanned(text: string, work: PatternDissectGoldExcerpt['work']): number {
    if (work.catalogue === 'ODYSSEY') return text.split(/\n[ \t]*\n/).filter((p) => p.trim() !== '').length;
    return text.split('\n').filter((l) => l.trim() !== '').length;
}

/**
 * Every problem with one excerpt, given its text (the header's rules): an empty list for an excerpt that may be graded.
 * Each problem names the excerpt. The loader throws on the first excerpt that has any; a test can plant a bad copy.
 */
export function goldExcerptProblems(e: PatternDissectGoldExcerpt, text: string): string[] {
    const problems: string[] = [];
    const fail = (why: string) => problems.push(`${e.id}${why.startsWith("'") ? '' : ' '}${why}`);

    // The file, its citation and its place in the work.
    if (e.file !== `${e.id}.txt`) fail(`names the file ${e.file}, not ${e.id}.txt`);
    if (createHash('sha256').update(text, 'utf8').digest('hex') !== e.sha256) fail("'s file does not have the SHA-256 the row records");
    if (text.length > PATTERN_GOLD_EXCERPT_MAX_CHARS) fail(`is ${text.length} characters, past ${PATTERN_GOLD_EXCERPT_MAX_CHARS}`);
    if (text !== text.trim() || text === '') fail('is empty or has whitespace at its start or end');
    if (text.includes('\r')) fail('holds a carriage return');
    if (GOLD_REMNANTS.test(text)) fail('holds a remnant of the archive');
    for (const line of text.split('\n')) if (lineCitationProblem(line) !== null) fail('holds a line the D53 words rule refuses');
    const placed = passagePlaces(e.passage, 'passage');
    if (!placed.ok) fail('cites no place in its work');
    else if (placed.opens.unit !== e.key) fail(`is cited in ${placed.opens.unit}, not its key ${e.key}`);
    if ((e.passage.work === 'ODYSSEY') !== (e.work.catalogue === 'ODYSSEY')) fail("'s passage is of another work than its row");
    if (!catalogueWorkUnits(e.work.catalogue).includes(e.key)) fail(`'s key ${e.key} is no unit of its work`);
    texts.set(e, text);
    const kind = positionsForWork(e.work).kind;
    const pieces = piecesOf(text, DISSECT_PIECE_MAX_CHARS, pieceBreaksOf(text, kind));
    if (pieces.length !== 1 || pieces[0].offset !== 0 || pieces[0].text !== text) fail('is not one piece over the whole text');
    const [first, last] = e.passage.work === 'ODYSSEY' ? e.passage.paragraphs : e.passage.lines;
    const index = goldIndex(e);
    // The count, read twice: the file's own lines or paragraphs, and the last position the dissection's scheme gives it.
    if (positionsSpanned(text, e.work) !== last - first + 1 || index.positionAt(text.length - 1) !== last) {
        fail(`does not span ${passageLocator(e.passage as Passage)}: its text is not that passage's ${e.work.catalogue === 'ODYSSEY' ? 'paragraphs' : 'lines'}`);
    }

    // Names: unique keys, every known entity named by its name or an alias (or the narrator marked), every declared name held.
    const keys = [...e.entities.map((x) => x.key), ...e.declares.map((d) => d.key)];
    if (new Set(keys).size !== keys.length) fail('repeats an entity key');
    const kindOf = new Map<string, RoleKind>([...e.entities.map((x) => [x.key, x.kind] as const), ...e.declares.map((d) => [d.key, d.kind] as const)]);
    const knownNames = new Set<string>();
    for (const x of e.entities) {
        for (const n of [x.name, ...(x.aliases ?? [])]) knownNames.add(nameKey(n));
        if (![x.name, ...(x.aliases ?? [])].some((n) => index.holds(n)) && x.key !== e.narratorKey) fail(`does not name ${x.key} by its name or an alias`);
    }
    const declaredFolds = new Set<string>();
    for (const d of e.declares) {
        for (const n of d.names) {
            if (!index.holds(n)) fail(`does not hold the name "${n}" of ${d.key}`);
            if (namesOnlyPronouns(n)) fail(`gives ${d.key} a name that is only pronouns`);
            if (knownNames.has(nameKey(n))) fail(`gives ${d.key} a name of a known entity`);
            const f = patternFold(n).text;
            if (declaredFolds.has(f)) fail('gives two declared names one fold');
            declaredFolds.add(f);
        }
    }
    if (e.narratorKey !== undefined) {
        if (!e.entities.some((x) => x.key === e.narratorKey)) fail('names a narrator that is no known entity');
        if (index.firstPersonAt === null) fail('marks a narrator in an excerpt with no first-person singular pronoun');
    }

    // The block: E tags in the entities' order, within the cap.
    const block = goldBlock(e);
    if (block.shown.join(',') !== e.entities.map((x) => x.key).join(',')) fail(`lists its entities out of the order the excerpt names them (the block shows ${block.shown.join(', ')})`);
    if (block.bytes > PATTERN_GOLD_BLOCK_MAX_BYTES) fail(`has an entity block of ${block.bytes} bytes, past ${PATTERN_GOLD_BLOCK_MAX_BYTES}`);

    // The vocabulary (D89) and the keys.
    const resolve = (key: string, where: string): RoleKind | null => {
        const k = kindOf.get(key);
        if (k === undefined) fail(`${where} names ${key}, which is no entity of the excerpt`);
        return k ?? null;
    };
    const checkOcc = (o: Pick<ExpectedOcc, 'move' | 'slots'>, where: string, requireAll: boolean) => {
        const move = moveByCode(o.move);
        for (const [slot, value] of Object.entries(o.slots)) {
            const def = move.slots.find((s) => s.key === slot);
            if (def === undefined) {
                fail(`${where} names ${slot}, which is no slot of ${o.move}`);
                continue;
            }
            for (const key of typeof value === 'string' ? [value] : value) {
                const k = resolve(key, where);
                if (k !== null && !slotTakesKind(def, k)) fail(`${where} binds ${slot} to a kind it does not take`);
            }
        }
        if (requireAll) for (const s of move.slots) if (s.required && !(s.key in o.slots)) fail(`${where} leaves the required slot ${s.key} of ${o.move} unnamed`);
    };
    const checkTie = (t: { tie: TieCode; a: string; b: string }, where: string) => {
        const def = tieByCode(t.tie);
        if (t.a === t.b) fail(`${where} ties an entity to itself`);
        const a = resolve(t.a, where);
        const b = resolve(t.b, where);
        if ((a !== null && !def.endA.includes(a)) || (b !== null && !def.endB.includes(b))) fail(`${where} has an end of a kind ${t.tie} does not take`);
    };
    e.expect.occurrences.forEach((o, i) => checkOcc(o, `expected occurrence ${i}`, true));
    e.alsoAccepted.occurrences.forEach((o, i) => checkOcc(o, `also-accepted occurrence ${i}`, false));
    e.expect.ties.forEach((t, i) => checkTie(t, `expected tie ${i}`));
    e.alsoAccepted.ties.forEach((t, i) => checkTie(t, `also-accepted tie ${i}`));
    const telling = moveByCode('TELL_ONE_OWN_STORY');
    const tellerSlot = telling.slots.find((s) => s.key === 'teller')!;
    const listenerSlot = telling.slots.find((s) => s.key === 'listener')!;
    e.expect.frames.forEach((f, i) => {
        const t = resolve(f.teller, `expected frame ${i}`);
        if (t !== null && !slotTakesKind(tellerSlot, t)) fail(`expected frame ${i} has a teller of a kind no teller is`);
        for (const l of f.listeners) {
            const k = resolve(l, `expected frame ${i}`);
            if (k !== null && !slotTakesKind(listenerSlot, k)) fail(`expected frame ${i} has a listener of a kind no listener is`);
        }
        if (!f.opens && !f.closes) fail(`expected frame ${i} neither opens nor closes in the excerpt`);
    });
    e.expect.storyOrder.forEach((p, i) => {
        if (p.before === p.after || p.before >= e.expect.occurrences.length || p.after >= e.expect.occurrences.length) fail(`expected story order ${i} does not name two expected occurrences`);
    });
    e.nearMisses.forEach((nm, j) => {
        const where = `near miss ${j}`;
        if (nm.kind === 'move') {
            const move = moveByCode(nm.code);
            for (const [slot, value] of Object.entries(nm.slots ?? {})) {
                const def = move.slots.find((s) => s.key === slot);
                if (def === undefined) fail(`${where} names ${slot}, which is no slot of ${nm.code}`);
                else if (value !== ANY_ENTITY) {
                    const k = resolve(value, where);
                    if (k !== null && !slotTakesKind(def, k)) fail(`${where} binds ${slot} to a kind it does not take`);
                }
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
        ...e.expect.occurrences.flatMap((o, i) => (o.anchor === undefined ? [] : [[`expected occurrence ${i}`, o.anchor] as const])),
        ...e.alsoAccepted.occurrences.flatMap((o, i) => (o.anchor === undefined ? [] : [[`also-accepted occurrence ${i}`, o.anchor] as const])),
        ...e.nearMisses.flatMap((nm, j) => (nm.kind === 'move' && nm.anchor !== undefined ? [[`near miss ${j}`, nm.anchor] as const] : [])),
    ];
    for (const [where, anchor] of anchors) {
        const at = locatedOnce(text, anchor);
        if (at !== 'ONCE') fail(`${where}'s anchor is ${at === 'TWICE' ? 'found more than once' : 'not found'} in the excerpt`);
    }

    // Something to grade.
    if (e.expect.occurrences.length + e.expect.ties.length + e.expect.frames.length + e.expect.storyOrder.length + e.nearMisses.length === 0) fail('expects nothing and forbids nothing');

    // D53: no citation shape, no bare number.number, no line-source words, in any string of the row.
    for (const value of stringsIn(e)) if (stringLineCitation(value) !== null || lineCitationProblem(value) !== null) fail('holds a line citation or a bare number.number (D53)');

    // The reference: well formed, refused nowhere, passing its own excerpt, and clean under the STRICT gloss reading (D93).
    if (problems.length > 0) return problems;
    const parsed = parseDissectOutput(e.reference);
    if (!parsed.wellFormed) return [...problems, `${e.id}'s reference is not in the output schema's shape`];
    const { result } = replayGoldExcerpt(e, e.reference);
    const refused = Object.entries(refusedOf(result)).filter(([, n]) => (n ?? 0) > 0);
    if (refused.length > 0) fail(`'s reference has items the validator refuses (${refused.map(([code, n]) => `${code}=${n}`).join(', ')})`);
    const grade = gradeGoldExcerpt(e, e.reference);
    if (!grade.passed) fail(`'s reference does not pass its own excerpt (${grade.failures.join(', ')})`);
    const shownTags = tagSet([...block.shown.map((_, i) => `${SHOWN_TAG_PREFIX}${i + 1}`), ...parsed.entities.items.map((x) => x.tag), ...parsed.occurrences.items.map((o) => o.tag)]);
    for (const o of result.items.occurrences) {
        if (labelRefusalsUnder('STRICT', o.gloss, 'gloss', { shownTags, heldBySource: o.at.quote }).length > 0) fail(`'s reference gloss of ${o.tag} holds a phrase the label refusals refuse under the STRICT reading`);
    }
    return problems;
}

/** How many problems a refused set names at once. */
const GOLD_PROBLEMS_NAMED_MAX = 40;

/** What a loaded gold set is: its cases and its excerpts, in their order. */
export interface PatternDissectGoldSet {
    readonly cases: readonly PatternDissectGoldCase[];
    readonly excerpts: readonly PatternDissectGoldExcerpt[];
}

/**
 * Load a gold set: its schema, its counts, its cases' excerpts (each in exactly one case, its id the case's own), the
 * excerpt files (exactly the rows', each read once), and every excerpt's checks. Throws naming each problem with its excerpt.
 */
export function loadPatternDissectGoldSet(
    raw: unknown,
    opts: { readonly read?: GoldTextReader; readonly files?: readonly string[]; readonly counts?: { readonly cases: number; readonly excerpts: number } } = {},
): PatternDissectGoldSet {
    const counts = opts.counts ?? { cases: PATTERN_GOLD_CASE_COUNT, excerpts: PATTERN_GOLD_EXCERPT_COUNT };
    const parsed = GoldSetSchema.safeParse(raw);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`gold-set.json: the set does not read (${issue.path.join('.')}: ${issue.code})`);
    }
    const { cases, excerpts } = parsed.data;
    if (cases.length !== counts.cases || excerpts.length !== counts.excerpts) throw new Error(`gold-set.json: the set holds ${cases.length} cases and ${excerpts.length} excerpts, not ${counts.cases} and ${counts.excerpts}`);
    const ids = excerpts.map((x) => x.id);
    const repeated = [...cases.map((c) => c.id), ...ids].find((x, i, all) => all.indexOf(x) !== i);
    if (repeated !== undefined) throw new Error(`gold-set.json: ${repeated} appears twice`);
    const owner = new Map<string, string>();
    for (const c of cases) {
        for (const x of c.excerpts) {
            if (!ids.includes(x)) throw new Error(`gold-set.json: ${c.id} names ${x}, which is no excerpt`);
            if (owner.has(x)) throw new Error(`gold-set.json: ${x} is in two cases`);
            if (!x.startsWith(c.id)) throw new Error(`gold-set.json: ${x} is not named for its case ${c.id}`);
            owner.set(x, c.id);
        }
    }
    const orphan = ids.find((x) => !owner.has(x));
    if (orphan !== undefined) throw new Error(`gold-set.json: ${orphan} is in no case`);
    if (opts.files !== undefined) {
        const listed = new Set(excerpts.map((x) => x.file));
        const stray = opts.files.filter((f) => !listed.has(f));
        if (stray.length > 0) throw new Error(`gold-set.json: the excerpts directory holds files no row names (${stray.join(', ')})`);
    }
    const read = opts.read ?? readCommittedExcerpt;
    const problems = excerpts.flatMap((e) => goldExcerptProblems(e, read(e.file)));
    if (problems.length > 0) throw new Error(`gold-set.json: ${problems.slice(0, GOLD_PROBLEMS_NAMED_MAX).join('; ')}${problems.length > GOLD_PROBLEMS_NAMED_MAX ? `; and ${problems.length - GOLD_PROBLEMS_NAMED_MAX} more` : ''}`);
    return { cases, excerpts };
}

const committed = loadPatternDissectGoldSet(setJson, {
    files: readdirSync(join(process.cwd(), GOLD_EXCERPTS_DIR)).filter((f) => f.endsWith('.txt')),
});

export const patternDissectGoldCases: readonly PatternDissectGoldCase[] = committed.cases;
export const patternDissectGoldExcerpts: readonly PatternDissectGoldExcerpt[] = committed.excerpts;

/** The gold set's hash, as a report names it: the file as the build imports it (it records every excerpt's SHA-256). */
export const patternDissectGoldSet = { hash: `sha256:${createHash('sha256').update(JSON.stringify(setJson)).digest('hex')}` } as const;
