/**
 * THE REVIEWED TABLES (Phase 8.0, D62): the named relations the pattern work treats as exact, each one file under
 * `./relations/`, written by us and reviewed by the owner.
 *
 * "Exact" is only as good as a named, reviewed relation (the review's C3, `docs/reasoning/REVIEW.md`): a pattern
 * step's beat function, a tie's relation type, which kinds may stand for one another and which fields a role needs
 * are decisions somebody made, so each is a table with its provenance and the owner's `reviewedAt` / `reviewedBy`,
 * never a rule hidden in code.
 *
 * THE POPULATION is closed, and is exactly `REVIEWED_TABLES`: the four of 8.0 (built now), aliases and figures (8.2),
 * move to thread (8.4, built now) and substitutions (8.6). A later subphase marks its own table built in its own pull request,
 * with its schema and its checks here. A file in `./relations/` outside the built population is refused by a test.
 *
 * LOADED AT MODULE LOAD, like the bible's templates: every built table is parsed with its strict schema and held to
 * the vocabulary (`./vocabulary.ts`) and the bible templates (`src/lib/bible/templates.ts`) by `reviewedTableProblems`;
 * one problem stops the module, never a request. The vocabulary's own structural rules (`vocabularyProblems`) are
 * checked here too, since every table is read against it.
 *
 * REVIEWED means the three review fields are set, `reviewedBy` is the owner (`LAUNCH_RECORD_OWNER`, D45), and
 * `reviewedHash` is the table's CONTENT HASH (`tableContentHash`: SHA-256 over the canonical JSON of its name, version,
 * provenance and rows; the `$comment` is not part of it). Some set without the others, or a reviewer who is not the
 * owner, is refused at load. A review is BOUND to what was reviewed, as D11's records and D54's verdicts are bound by
 * their content hashes: once a reviewed table is edited, its stored hash no longer matches and the table reads as
 * UNREVIEWED again (`stale`), at run time and in every consumer, until the owner reviews the new content. A commit
 * that edits a reviewed table therefore clears its review or carries the owner's new one; a unit test refuses a
 * committed stale review and names the hash a new review would record. Unreviewed is the committed state until the
 * owner reads a table. What an unreviewed table does is its consumer's decision under D62: production refuses to
 * mount the catalogue (8.2) or make proposals from a plan (8.4) while a table it uses is unreviewed; development and
 * test accept it, labelled. This module only says which is which (`tableReview`, `unreviewedTables`).
 *
 * Client-safe: it reads JSON, the vocabulary and the bible templates, nothing server-only. The content hash is computed
 * by a SHA-256 written here in plain code (`sha256Hex`), held to `node:crypto`'s by a test, so the module needs no
 * built-in.
 */
import { z } from 'zod';
import { IDENTIFIER_MAX, IDENTIFIER_PATTERN } from '@/lib/bible/kinds';
import { getFieldDef, getRelationType, relationAllowed } from '@/lib/bible/templates';
import { THREAD_KINDS, type ThreadKind } from '@/lib/continuity/vocabulary';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import aliasesRaw from './relations/aliases.json';
import figuresRaw from './relations/figures.json';
import moveBeatFunctionRaw from './relations/move-beat-function.json';
import moveThreadRaw from './relations/move-thread.json';
import roleFieldsRaw from './relations/role-fields.json';
import roleKindsRaw from './relations/role-kinds.json';
import tieRelationTypeRaw from './relations/tie-relation-type.json';
import {
    BUTLER_PARAGRAPHS,
    CANTO_LINES,
    CONSTRAINT_KINDS,
    isMoveCode,
    isRoleKind,
    isTieCode,
    MOVE_CODES,
    moveByCode,
    MOVES,
    passageLocator,
    ROLE_KINDS,
    TIES,
    type Cantica,
    type MoveCode,
    type Passage,
    type RoleKind,
    type TieCode,
} from './vocabulary';

// ─── The population ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface ReviewedTableEntry {
    readonly name: string;
    /** The file under `./relations/`. */
    readonly file: string;
    /** The subphase that brings the table. */
    readonly subphase: string;
    /** Committed and loaded by this module. A table not yet built has no file. */
    readonly built: boolean;
    readonly purpose: string;
}

/** Every reviewed table the pattern work will ever read (D62), in the order the roadmap lists them. */
export const REVIEWED_TABLES = [
    { name: 'role-kinds', file: 'role-kinds.json', subphase: '8.0', built: true, purpose: 'Which role kinds may stand for one another.' },
    { name: 'move-beat-function', file: 'move-beat-function.json', subphase: '8.0', built: true, purpose: "Each move's PLOT_BEAT beat_function." },
    { name: 'tie-relation-type', file: 'tie-relation-type.json', subphase: '8.0', built: true, purpose: "Each tie's bible relation type." },
    { name: 'role-fields', file: 'role-fields.json', subphase: '8.0', built: true, purpose: 'The template fields a role needs of a bound element.' },
    { name: 'aliases', file: 'aliases.json', subphase: '8.2', built: true, purpose: "The catalogue works' reviewed aliases of a name." },
    { name: 'figures', file: 'figures.json', subphase: '8.2', built: true, purpose: 'Which entities of the two works are one figure.' },
    { name: 'move-thread', file: 'move-thread.json', subphase: '8.4', built: true, purpose: "Each move's thread kind." },
    { name: 'substitutions', file: 'substitutions.json', subphase: '8.6', built: false, purpose: 'Graded substitution rows between moves.' },
] as const satisfies readonly ReviewedTableEntry[];

export type ReviewedTableName = (typeof REVIEWED_TABLES)[number]['name'];
export type BuiltTableName = Extract<(typeof REVIEWED_TABLES)[number], { built: true }>['name'];

/** The built tables, in population order. */
export const BUILT_TABLE_NAMES: readonly BuiltTableName[] = REVIEWED_TABLES.filter((t): t is Extract<(typeof REVIEWED_TABLES)[number], { built: true }> => t.built).map((t) => t.name);

/** The files `./relations/` must hold: exactly the built tables'. */
export const BUILT_TABLE_FILES: readonly string[] = REVIEWED_TABLES.filter((t) => t.built).map((t) => t.file);

// ─── Schemas ────────────────────────────────────────────────────────────────────────────────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CONTENT_HASH = /^sha256:[0-9a-f]{64}$/;

const reason = z.string().min(1).max(400);
const roleKind = z.enum(ROLE_KINDS);
const moveCode = z.string().refine(isMoveCode, { message: 'not a move code of the vocabulary' }).transform((c) => c as MoveCode);
const tieCode = z.string().refine(isTieCode, { message: 'not a tie code of the vocabulary' }).transform((c) => c as TieCode);
const identifier = z.string().max(IDENTIFIER_MAX).regex(IDENTIFIER_PATTERN);

function tableFile<Name extends string, Row extends z.ZodType>(name: Name, row: Row) {
    return z
        .object({
            $comment: z.string().min(1),
            table: z.literal(name),
            version: z.literal(1),
            provenance: z.string().min(1).max(1000),
            reviewedAt: z.string().regex(ISO_DATE).nullable(),
            reviewedBy: z.string().min(1).max(120).nullable(),
            /** The content hash the owner reviewed (`tableContentHash`). */
            reviewedHash: z.string().regex(CONTENT_HASH).nullable(),
            rows: z.array(row).min(1),
        })
        .strict();
}

/**
 * A passage a table row cites, read loosely so a malformed one (a line range on an Odyssey passage, a member a passage
 * of its work does not have) is refused by name in `reviewedTableProblems` rather than by an unreadable parse error.
 */
const citedPassage = z
    .object({
        work: z.enum(['COMMEDIA', 'ODYSSEY']),
        cantica: z.string().optional(),
        canto: z.number().int().optional(),
        book: z.number().int().optional(),
        lines: z.array(z.number().int()).optional(),
        paragraphs: z.array(z.number().int()).optional(),
    })
    .strict();

/**
 * One example of a stand-in, as the works give it: a move, one of its slots, and a passage where the work gives that
 * part to an entity of the row's `kind`. The slot must accept `standsFor` and not `kind`, so the example is a part the
 * kind could not play without the row; an example whose slot already takes the kind shows no stand-in and is refused.
 */
const standInExample = z.object({ move: moveCode, slot: z.string().min(1).max(IDENTIFIER_MAX), passage: citedPassage }).strict();

export const roleKindsTableSchema = tableFile('role-kinds', z.object({ kind: roleKind, standsFor: roleKind, reason, shownBy: z.array(standInExample).min(1).max(4) }).strict());

export const moveBeatFunctionTableSchema = tableFile('move-beat-function', z.object({ move: moveCode, beatFunction: identifier, reason }).strict());

export const tieRelationTypeTableSchema = tableFile(
    'tie-relation-type',
    z.object({ tie: tieCode, endA: roleKind, endB: roleKind, relationType: identifier, from: z.enum(['A', 'B']), reason }).strict(),
);

export const moveThreadTableSchema = tableFile('move-thread', z.object({ move: moveCode, threadKind: z.enum(THREAD_KINDS), reason }).strict());

export const roleFieldsTableSchema = tableFile('role-fields', z.object({ kind: roleKind, fields: z.array(identifier).min(1).max(8), reason }).strict());

/** A name as a translation writes it: one line, no control character. */
const tableName = z
    .string()
    .min(1)
    .max(80)
    .regex(/^[^\u0000-\u001f\u007f]+$/u);

/**
 * The translation a row of the catalogue's own tables is about, by its work (`translation`, never `work`: an object
 * with an Odyssey `work` reads as a passage to the D53 scans).
 */
const catalogueWork = z.enum(['COMMEDIA', 'ODYSSEY']);

export const aliasesTableSchema = tableFile(
    'aliases',
    z.object({ translation: z.enum(['COMMEDIA', 'ODYSSEY', 'BOTH']), name: tableName, aliases: z.array(tableName).min(1).max(8), reason }).strict(),
);

export const figuresTableSchema = tableFile(
    'figures',
    z.object({ figure: identifier, members: z.array(z.object({ translation: catalogueWork, name: tableName }).strict()).min(2).max(4), reason }).strict(),
);

export type RoleKindsTable = z.infer<typeof roleKindsTableSchema>;
export type MoveBeatFunctionTable = z.infer<typeof moveBeatFunctionTableSchema>;
export type MoveThreadTable = z.infer<typeof moveThreadTableSchema>;
export type TieRelationTypeTable = z.infer<typeof tieRelationTypeTableSchema>;
export type RoleFieldsTable = z.infer<typeof roleFieldsTableSchema>;
export type AliasesTable = z.infer<typeof aliasesTableSchema>;
export type FiguresTable = z.infer<typeof figuresTableSchema>;

export interface ReviewedTables {
    readonly 'role-kinds': RoleKindsTable;
    readonly 'move-beat-function': MoveBeatFunctionTable;
    readonly 'tie-relation-type': TieRelationTypeTable;
    readonly 'role-fields': RoleFieldsTable;
    readonly aliases: AliasesTable;
    readonly figures: FiguresTable;
    readonly 'move-thread': MoveThreadTable;
}

/** The raw files, by table (exported for the tests, which plant broken copies). */
export const RAW_REVIEWED_TABLES: Readonly<Record<BuiltTableName, unknown>> = Object.freeze({
    'role-kinds': roleKindsRaw,
    'move-beat-function': moveBeatFunctionRaw,
    'tie-relation-type': tieRelationTypeRaw,
    'role-fields': roleFieldsRaw,
    aliases: aliasesRaw,
    figures: figuresRaw,
    'move-thread': moveThreadRaw,
});

/** Parse every built table with its schema; a table that does not parse is refused by name. */
export function parseReviewedTables(raw: Readonly<Record<BuiltTableName, unknown>>): { tables: ReviewedTables | null; problems: string[] } {
    const problems: string[] = [];
    const parse = <S extends z.ZodType>(name: BuiltTableName, schema: S): z.infer<S> | null => {
        const parsed = schema.safeParse(raw[name]);
        if (parsed.success) return parsed.data;
        for (const i of parsed.error.issues) problems.push(`${name}: ${i.path.join('.') || '(file)'}: ${i.message}`);
        return null;
    };
    const roleKinds = parse('role-kinds', roleKindsTableSchema);
    const moveBeatFunction = parse('move-beat-function', moveBeatFunctionTableSchema);
    const tieRelationType = parse('tie-relation-type', tieRelationTypeTableSchema);
    const roleFields = parse('role-fields', roleFieldsTableSchema);
    const aliases = parse('aliases', aliasesTableSchema);
    const figures = parse('figures', figuresTableSchema);
    const moveThread = parse('move-thread', moveThreadTableSchema);
    if (roleKinds === null || moveBeatFunction === null || tieRelationType === null || roleFields === null || aliases === null || figures === null || moveThread === null) return { tables: null, problems };
    return {
        tables: { 'role-kinds': roleKinds, 'move-beat-function': moveBeatFunction, 'tie-relation-type': tieRelationType, 'role-fields': roleFields, aliases, figures, 'move-thread': moveThread },
        problems,
    };
}

// ─── The rules every table is held to ───────────────────────────────────────────────────────────────────────────────

/**
 * A passage locator in a row's reason, in the form `passageLocator` writes one (`Purg. 3.100–102`, `Butler VII ¶20`),
 * read loosely as to spaces and the dash, so a reason's citation is held to a place the row is shown by (`citable`).
 */
const REASON_LOCATOR = /\b(?:Inf|Purg|Par)\.\s*\d+\.\d+(?:\s*[\u2013-]\s*\d+)?|\bButler\s+[IVXL]+\s*\u00b6\s*\d+(?:\s*[\u2013-]\s*\d+)?/g;

/**
 * Text in a reason that cites a place in either work, in any of the forms a writer might use: a cantica by its name or
 * its abbreviation, in any case, with a canto in figures or roman numerals and a line (`Purgatorio 5.28–30`,
 * `purg. 5.28`, `Purg 5:28`); Butler or a book with a paragraph (`Butler 7 ¶3`, `Butler vii ¶3`, `Book VII, paragraph
 * 3`); the Odyssey by book and line (the D53 guard's citation shape); any `¶` or "paragraph" with a number. Each must
 * lie inside a `REASON_LOCATOR` match, so a citation is written as `passageLocator` writes it, and only so is it
 * compared with the places the row may cite: a citation in another form is refused rather than read as no citation.
 */
const REASON_CITATION_LIKE =
    /\b(?:inf(?:erno)?|purg(?:atorio)?|par(?:adiso)?)\b\.?\s*(?:\d+|[ivxl]+)\s*[.:,]\s*\d+|\b(?:butler|book|bk)\b\.?\s*(?:book\s+)?(?:\d+|[ivxl]+)\b[\s,]*(?:\u00b6|para(?:graph)?s?\b\.?)\s*\d+|\bod(?:yssey)?\b\.?\s*(?:\d+|[ivxl]+)\s*[.:,]\s*\d+|\u00b6\s*\d+|\bparagraphs?\s+\d+/giu;

/** Every citation-like stretch of a reason that no `passageLocator`-form locator holds: each a citation written otherwise. */
function citationsInAnotherForm(reason: string): string[] {
    const locators = [...reason.matchAll(REASON_LOCATOR)].map((m) => [m.index, m.index + m[0].length] as const);
    return [...reason.matchAll(REASON_CITATION_LIKE)].filter((m) => !locators.some(([from, to]) => from <= m.index && m.index + m[0].length <= to)).map((m) => m[0]);
}

/** A locator compared by its place alone: spaces dropped, a hyphen read as the en dash `passageLocator` writes. */
function locatorKey(locator: string): string {
    return locator.replace(/\s+/g, '').replace(/-/g, '\u2013');
}

/** The beat functions PLOT_BEAT's template offers, read from the template itself. */
export function plotBeatFunctions(): readonly string[] {
    const def = getFieldDef('PLOT_BEAT', 'beat_function');
    if (def === undefined || def.type !== 'choice') throw new Error('PLOT_BEAT declares no beat_function choice');
    return def.options.map((o) => o.value);
}

interface ReviewFields {
    readonly reviewedAt: string | null;
    readonly reviewedBy: string | null;
    readonly reviewedHash: string | null;
}

function reviewProblems(name: string, table: ReviewFields, owner: string | null): string[] {
    const out: string[] = [];
    const set = [table.reviewedAt, table.reviewedBy, table.reviewedHash].filter((f) => f !== null).length;
    if (set !== 0 && set !== 3) out.push(`${name}: reviewedAt, reviewedBy and reviewedHash are set together, or none is`);
    if (table.reviewedBy !== null && table.reviewedBy !== owner) out.push(`${name}: reviewedBy must be the owner (${owner ?? 'not configured'})`);
    return out;
}

/**
 * Every rule the built tables are held to, as problems (empty when they hold):
 *   - review fields all three set or all null, and the reviewer the owner (whether the stored hash still matches the
 *     content is not a break but a review gone stale: `tableReview`, `staleReviews`);
 *   - role-kinds: two different role kinds a row, each pair once, and every example it is shown by (`shownBy`) a slot
 *     of its move that accepts `standsFor` and not `kind`, at a real place in the two works cited as D53 cites it
 *     (within its canto's lines or its book's paragraphs, `passageProblems`); and every passage its reason cites is one
 *     of those examples' or one their moves were written from, written as `passageLocator` writes it (a citation in any
 *     other form, `Purgatorio 5.28–30` or `Butler 7 ¶3`, is refused, `REASON_CITATION_LIKE`);
 *   - move-beat-function: exactly one row per move, each a beat function PLOT_BEAT's template offers;
 *   - tie-relation-type: exactly one row for every pair of kinds a tie's two ends accept, and none for any other pair;
 *     the relation type is one the kind at its `from` end may start towards the other end (a declared type of that
 *     kind's template, or the built-in related_to);
 *   - role-fields: exactly one row per role kind, every field one the kind's template declares, each once;
 *   - aliases (8.2, D111): every alias a name other than the row's own and other than each other, compared as
 *     `tableNameKey` folds them (case, accents and spacing), and a name or alias of a work in no other row of that work
 *     (a row of BOTH counts for each); its reason cites at least one passage, every citation written as
 *     `passageLocator` writes one, at a real place (`citedPassageProblems`), in its row's work;
 *   - move-thread (8.4): a move at most once (a move that opens no thread is not listed), each a thread kind;
 *   - figures (8.2): a figure once; at least two members, each name once in the table for its work and every member
 *     not the same name of the same work as another; its reason cites, as aliases' do, at least one passage of every
 *     work its members name and none of a work they do not.
 */
export function reviewedTableProblems(tables: ReviewedTables, owner: string | null = LAUNCH_RECORD_OWNER): string[] {
    const out: string[] = [];
    for (const name of BUILT_TABLE_NAMES) out.push(...reviewProblems(name, tables[name], owner));

    const pairs = new Set<string>();
    for (const r of tables['role-kinds'].rows) {
        if (r.kind === r.standsFor) out.push(`role-kinds: ${r.kind} standing for itself`);
        const key = `${r.kind}>${r.standsFor}`;
        if (pairs.has(key)) out.push(`role-kinds: a second row for ${r.kind} standing for ${r.standsFor}`);
        pairs.add(key);
        // The places the row's reason may cite: each passage it is shown by, and each its examples' moves were written from.
        const citable = new Set<string>();
        r.shownBy.forEach((e, i) => {
            const where = `role-kinds: ${r.kind} standing for ${r.standsFor}: shownBy ${i}`;
            const move = moveByCode(e.move);
            const slot = move.slots.find((x) => x.key === e.slot);
            if (slot === undefined) out.push(`${where}: ${e.move} has no slot ${e.slot}`);
            else if (slot.accepts.includes(r.kind)) out.push(`${where}: ${e.move}'s ${e.slot} already accepts ${r.kind}, so it shows no stand-in`);
            else if (!slot.accepts.includes(r.standsFor)) out.push(`${where}: ${e.move}'s ${e.slot} does not accept ${r.standsFor}`);
            const passage = citedPassageProblems(where, e.passage);
            out.push(...passage);
            if (passage.length === 0) citable.add(locatorKey(passageLocator(checkedPassage(e.passage))));
            for (const p of move.provenance) citable.add(locatorKey(passageLocator(p)));
        });
        for (const cited of r.reason.match(REASON_LOCATOR) ?? []) {
            if (!citable.has(locatorKey(cited))) out.push(`role-kinds: ${r.kind} standing for ${r.standsFor}: its reason cites ${cited}, which is neither a passage it is shown by nor one its moves were written from`);
        }
        for (const cited of citationsInAnotherForm(r.reason)) {
            out.push(`role-kinds: ${r.kind} standing for ${r.standsFor}: its reason cites ${cited}, which is not written as passageLocator writes a passage (Purg. 3.100–102, Butler X ¶43–45)`);
        }
    }

    const beatFunctions = plotBeatFunctions();
    const byMove = new Map<string, number>();
    for (const r of tables['move-beat-function'].rows) {
        byMove.set(r.move, (byMove.get(r.move) ?? 0) + 1);
        if (!beatFunctions.includes(r.beatFunction)) out.push(`move-beat-function: ${r.move}: ${r.beatFunction} is not a PLOT_BEAT beat function`);
    }
    for (const code of MOVE_CODES) {
        const n = byMove.get(code) ?? 0;
        if (n !== 1) out.push(`move-beat-function: ${code} has ${n} rows, not one`);
    }

    const expectedTiePairs = new Set<string>();
    for (const t of TIES) for (const a of t.endA) for (const b of t.endB) expectedTiePairs.add(`${t.code}:${a}:${b}`);
    const seenTiePairs = new Map<string, number>();
    for (const r of tables['tie-relation-type'].rows) {
        const key = `${r.tie}:${r.endA}:${r.endB}`;
        seenTiePairs.set(key, (seenTiePairs.get(key) ?? 0) + 1);
        if (!expectedTiePairs.has(key)) out.push(`tie-relation-type: ${r.tie} does not join ${r.endA} to ${r.endB}`);
        const start = r.from === 'A' ? r.endA : r.endB;
        const other = r.from === 'A' ? r.endB : r.endA;
        if (getRelationType(start, r.relationType) === undefined) out.push(`tie-relation-type: ${r.tie} ${r.endA}-${r.endB}: ${start} declares no relation ${r.relationType}`);
        else if (!relationAllowed(start, r.relationType, other)) out.push(`tie-relation-type: ${r.tie} ${r.endA}-${r.endB}: ${start}'s ${r.relationType} does not reach ${other}`);
    }
    for (const key of expectedTiePairs) {
        const n = seenTiePairs.get(key) ?? 0;
        if (n !== 1) out.push(`tie-relation-type: ${key} has ${n} rows, not one`);
    }

    const byKind = new Map<string, number>();
    for (const r of tables['role-fields'].rows) {
        byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + 1);
        if (new Set(r.fields).size !== r.fields.length) out.push(`role-fields: ${r.kind} names a field twice`);
        for (const f of r.fields) if (getFieldDef(r.kind, f) === undefined) out.push(`role-fields: ${r.kind} has no template field ${f}`);
    }
    for (const kind of ROLE_KINDS) {
        const n = byKind.get(kind) ?? 0;
        if (n !== 1) out.push(`role-fields: ${kind} has ${n} rows, not one`);
    }

    const threadMoves = new Map<string, number>();
    for (const r of tables['move-thread'].rows) threadMoves.set(r.move, (threadMoves.get(r.move) ?? 0) + 1);
    for (const [move, n] of threadMoves) if (n !== 1) out.push(`move-thread: ${move} has ${n} rows, not one`);

    out.push(...catalogueTableProblems(tables));
    return out;
}

/**
 * A name as the alias and figure tables compare it: NFKD with the combining marks dropped, lower case, every run of
 * what is not a letter or a digit one space, trimmed. The tables are checked here, client-safe, so this is a fold of
 * their own; a reading compares names by the bible's `nameKey` (`src/lib/patterns/dissect/catalogue-lookup.ts`).
 */
export function tableNameKey(name: string): string {
    return name
        .normalize('NFKD')
        .replace(/\p{M}+/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

const CANTICA_OF_ABBREVIATION: Readonly<Record<string, Cantica>> = { Inf: 'INFERNO', Purg: 'PURGATORIO', Par: 'PARADISO' };
const ROMAN_VALUE: Readonly<Record<string, number>> = { I: 1, V: 5, X: 10, L: 50 };

function romanToNumber(numeral: string): number {
    let total = 0;
    for (let i = 0; i < numeral.length; i++) {
        const v = ROMAN_VALUE[numeral[i]];
        const next = ROMAN_VALUE[numeral[i + 1]] ?? 0;
        total += v < next ? -v : v;
    }
    return total;
}

/** The passage a `REASON_LOCATOR` match names, read back into the shape `citedPassageProblems` judges. */
export function locatorPassage(locator: string): PassageShape {
    const range = (from: string, to: string | undefined): number[] => [Number(from), Number(to ?? from)];
    const commedia = /^(Inf|Purg|Par)\.\s*(\d+)\.(\d+)(?:\s*[\u2013-]\s*(\d+))?$/.exec(locator);
    if (commedia !== null) return { work: 'COMMEDIA', cantica: CANTICA_OF_ABBREVIATION[commedia[1]], canto: Number(commedia[2]), lines: range(commedia[3], commedia[4]) };
    const odyssey = /^Butler\s+([IVXL]+)\s*\u00b6\s*(\d+)(?:\s*[\u2013-]\s*(\d+))?$/.exec(locator);
    if (odyssey !== null) return { work: 'ODYSSEY', book: romanToNumber(odyssey[1]), paragraphs: range(odyssey[2], odyssey[3]) };
    throw new Error(`not a passage locator: ${locator}`);
}

/** The works a reason's citations name, and its citation problems (none, another form, a place the work does not have). */
function reasonCitations(where: string, reason: string): { readonly works: ReadonlySet<string>; readonly problems: string[] } {
    const problems: string[] = [];
    const works = new Set<string>();
    const cited = reason.match(REASON_LOCATOR) ?? [];
    if (cited.length === 0) problems.push(`${where}: its reason cites no passage (cite one as passageLocator writes it: Inf. 26.56, Butler XI ¶48)`);
    for (const c of cited) {
        const passage = locatorPassage(c);
        const wrong = citedPassageProblems(`${where}: ${c}`, passage);
        problems.push(...wrong);
        if (wrong.length === 0) works.add(passage.work);
    }
    for (const c of citationsInAnotherForm(reason)) problems.push(`${where}: its reason cites ${c}, which is not written as passageLocator writes a passage (Purg. 3.100–102, Butler X ¶43–45)`);
    return { works, problems };
}

/** The alias and figure tables' rules (`reviewedTableProblems`'s last two bullets). */
function catalogueTableProblems(tables: Pick<ReviewedTables, 'aliases' | 'figures'>): string[] {
    const out: string[] = [];
    const owners = new Map<string, number>();
    tables.aliases.rows.forEach((r, i) => {
        const where = `aliases: ${r.translation} ${r.name}`;
        const names = [r.name, ...r.aliases].map(tableNameKey);
        if (names.some((k) => k === '')) out.push(`${where}: a name with no letter or digit`);
        const self = names[0];
        for (const [j, a] of r.aliases.entries()) {
            if (names[j + 1] === self) out.push(`${where}: the alias ${a} is the row's own name`);
            else if (names.slice(1, j + 1).includes(names[j + 1])) out.push(`${where}: the alias ${a} is listed twice`);
        }
        for (const work of r.translation === 'BOTH' ? ['COMMEDIA', 'ODYSSEY'] : [r.translation]) {
            for (const k of new Set(names)) {
                const key = `${work}:${k}`;
                const prior = owners.get(key);
                if (prior !== undefined && prior !== i) out.push(`${where}: ${k} is also in another row of ${work}`);
                owners.set(key, i);
            }
        }
        const { works, problems } = reasonCitations(where, r.reason);
        out.push(...problems);
        for (const w of works) if (r.translation !== 'BOTH' && w !== r.translation) out.push(`${where}: its reason cites the ${w === 'COMMEDIA' ? 'Commedia' : 'Odyssey'}, which the row is not about`);
        if (r.translation === 'BOTH') for (const w of ['COMMEDIA', 'ODYSSEY']) if (problems.length === 0 && !works.has(w)) out.push(`${where}: a row of both works cites no passage of the ${w === 'COMMEDIA' ? 'Commedia' : 'Odyssey'}`);
    });

    const figures = new Set<string>();
    const members = new Set<string>();
    for (const r of tables.figures.rows) {
        const where = `figures: ${r.figure}`;
        if (figures.has(r.figure)) out.push(`${where}: a second row for the figure`);
        figures.add(r.figure);
        const seen = new Set<string>();
        for (const m of r.members) {
            const k = tableNameKey(m.name);
            if (k === '') out.push(`${where}: a member with no letter or digit`);
            const key = `${m.translation}:${k}`;
            if (seen.has(key)) out.push(`${where}: ${m.translation} ${m.name} is a member twice`);
            else if (members.has(key)) out.push(`${where}: ${m.translation} ${m.name} is a member of another figure`);
            seen.add(key);
            members.add(key);
        }
        const memberWorks = new Set(r.members.map((m) => m.translation));
        const { works, problems } = reasonCitations(where, r.reason);
        out.push(...problems);
        for (const w of works) if (!memberWorks.has(w as 'COMMEDIA' | 'ODYSSEY')) out.push(`${where}: its reason cites the ${w === 'COMMEDIA' ? 'Commedia' : 'Odyssey'}, which no member is of`);
        if (problems.length === 0) for (const w of memberWorks) if (!works.has(w)) out.push(`${where}: its reason cites no passage of the ${w === 'COMMEDIA' ? 'Commedia' : 'Odyssey'}, where a member is named`);
    }
    return out;
}

// ─── The vocabulary's structural rules ──────────────────────────────────────────────────────────────────────────────

interface PassageShape {
    readonly work: string;
    readonly cantica?: string;
    readonly canto?: number;
    readonly book?: number;
    /** A Commedia passage's line range. An Odyssey passage that carries one is refused (D53). */
    readonly lines?: readonly number[];
    /** An Odyssey passage's Butler paragraph range. */
    readonly paragraphs?: readonly number[];
}

/** The shape the structural check reads (looser than the types, so a test can plant what the types refuse). */
export interface VocabularyShape {
    readonly moves: ReadonlyArray<{
        readonly code: string;
        readonly label: string;
        readonly definition: string;
        readonly slots: ReadonlyArray<{ readonly key: string; readonly accepts: readonly string[]; readonly required: boolean }>;
        readonly provenance: readonly PassageShape[];
    }>;
    readonly ties: ReadonlyArray<{
        readonly code: string;
        readonly label: string;
        readonly definition: string;
        readonly endA: readonly string[];
        readonly endB: readonly string[];
        readonly provenance: readonly PassageShape[];
    }>;
    readonly constraints: ReadonlyArray<{ readonly code: string; readonly definition: string }>;
}

const CODE_PATTERN = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

function isRange(r: readonly number[] | undefined): r is readonly [number, number] {
    return r !== undefined && r.length === 2 && Number.isInteger(r[0]) && Number.isInteger(r[1]) && r[0] >= 0 && r[0] <= r[1];
}

/** The members each work's passage holds (an Odyssey passage's line range is refused by `passageProblems`, by name). */
const PASSAGE_MEMBERS: Readonly<Record<'COMMEDIA' | 'ODYSSEY', readonly string[]>> = {
    COMMEDIA: ['work', 'cantica', 'canto', 'lines'],
    ODYSSEY: ['work', 'book', 'paragraphs', 'lines'],
};

/** A passage a table row cites: no member its work's passage does not have, and a real place (`passageProblems`). */
function citedPassageProblems(owner: string, p: PassageShape): string[] {
    const members = p.work === 'COMMEDIA' || p.work === 'ODYSSEY' ? PASSAGE_MEMBERS[p.work] : null;
    const extra = members === null ? [] : Object.keys(p).filter((k) => !members.includes(k));
    const label = p.work === 'COMMEDIA' ? 'a Commedia' : 'an Odyssey';
    return [...extra.map((k) => `${owner}: ${label} passage with a ${k} member`), ...passageProblems(owner, p)];
}

/** A passage `passageProblems` found no fault with, in the vocabulary's own type, so `passageLocator` can name it. */
function checkedPassage(p: PassageShape): Passage {
    const range = (r: readonly number[] | undefined): readonly [number, number] => {
        if (!isRange(r)) throw new Error('checkedPassage: a passage with a fault');
        return [r[0], r[1]];
    };
    if (p.work === 'COMMEDIA' && p.cantica !== undefined && Object.prototype.hasOwnProperty.call(CANTO_LINES, p.cantica) && p.canto !== undefined) {
        return { work: 'COMMEDIA', cantica: p.cantica as Cantica, canto: p.canto, lines: range(p.lines) };
    }
    if (p.work === 'ODYSSEY' && p.book !== undefined) return { work: 'ODYSSEY', book: p.book, paragraphs: range(p.paragraphs) };
    throw new Error('checkedPassage: a passage with a fault');
}

/**
 * Why a passage is no real place in the two works, as problems (empty when it is one): its work, its cantica and canto
 * or its book, and its range, held to the works' own counts (`CANTO_LINES`, `BUTLER_PARAGRAPHS`), so a line or a
 * paragraph past its canto's or its book's end is refused as surely as a canto the cantica does not have.
 */
function passageProblems(owner: string, p: PassageShape): string[] {
    if (p.work === 'COMMEDIA') {
        const cantos = p.cantica !== undefined && Object.prototype.hasOwnProperty.call(CANTO_LINES, p.cantica) ? CANTO_LINES[p.cantica as Cantica] : undefined;
        if (cantos === undefined) return [`${owner}: a Commedia passage names no cantica`];
        if (p.canto === undefined || !Number.isInteger(p.canto) || p.canto < 1 || p.canto > cantos.length) return [`${owner}: ${p.cantica} has no canto ${p.canto}`];
        if (!isRange(p.lines) || p.lines[0] < 1) return [`${owner}: a Commedia passage needs a line range`];
        const last = cantos[p.canto - 1];
        if (p.lines[1] > last) return [`${owner}: ${p.cantica} ${p.canto} has ${last} lines, not ${p.lines[1]}`];
        return [];
    }
    if (p.work === 'ODYSSEY') {
        if (p.book === undefined || !Number.isInteger(p.book) || p.book < 1 || p.book > BUTLER_PARAGRAPHS.length) return [`${owner}: the Odyssey has no book ${p.book}`];
        // D53: the Odyssey is cited by book and Butler paragraph alone. A line range is refused, never read or kept.
        if (Object.prototype.hasOwnProperty.call(p, 'lines')) return [`${owner}: an Odyssey passage is cited by book and paragraph, never by line`];
        if (!isRange(p.paragraphs)) return [`${owner}: an Odyssey passage needs a paragraph range`];
        const last = BUTLER_PARAGRAPHS[p.book - 1];
        if (p.paragraphs[1] > last) return [`${owner}: book ${p.book} has ${last} paragraphs in Butler, not ${p.paragraphs[1]}`];
        return [];
    }
    return [`${owner}: a passage of an unknown work ${p.work}`];
}

/**
 * The vocabulary's structural rules, as problems (empty when they hold): codes upper snake and unique across moves,
 * ties and constraints; every label and definition non-empty; a move has one to four slots with unique lower-snake
 * keys, at least one required, each accepting at least one role kind and only role kinds; a tie's two ends accept only
 * role kinds; every move and tie has provenance, each passage a real place in one of the two works, by their own line
 * and paragraph counts (`passageProblems`).
 */
export function vocabularyProblems(v: VocabularyShape): string[] {
    const out: string[] = [];
    const codes = new Set<string>();
    const code = (kind: string, c: string) => {
        if (!CODE_PATTERN.test(c)) out.push(`${kind} ${c}: a code is upper snake case`);
        if (codes.has(c)) out.push(`${kind} ${c}: a duplicate code`);
        codes.add(c);
    };
    const words = (owner: string, label: string, definition: string) => {
        if (label.trim() === '') out.push(`${owner}: an empty label`);
        if (definition.trim() === '') out.push(`${owner}: an empty definition`);
    };
    for (const m of v.moves) {
        code('move', m.code);
        words(`move ${m.code}`, m.label, m.definition);
        if (m.slots.length < 1 || m.slots.length > 4) out.push(`move ${m.code}: ${m.slots.length} slots, not one to four`);
        if (!m.slots.some((s) => s.required)) out.push(`move ${m.code}: no required slot`);
        const keys = new Set<string>();
        for (const s of m.slots) {
            if (!IDENTIFIER_PATTERN.test(s.key) || s.key.length > IDENTIFIER_MAX) out.push(`move ${m.code}: slot ${s.key} is not a lower-snake key`);
            if (keys.has(s.key)) out.push(`move ${m.code}: slot ${s.key} twice`);
            keys.add(s.key);
            if (s.accepts.length === 0) out.push(`move ${m.code}: slot ${s.key} accepts no role kind`);
            for (const k of s.accepts) if (!isRoleKind(k)) out.push(`move ${m.code}: slot ${s.key} accepts ${k}, not a role kind`);
            if (new Set(s.accepts).size !== s.accepts.length) out.push(`move ${m.code}: slot ${s.key} names a kind twice`);
        }
        if (m.provenance.length === 0) out.push(`move ${m.code}: no provenance`);
        for (const p of m.provenance) out.push(...passageProblems(`move ${m.code}`, p));
    }
    for (const t of v.ties) {
        code('tie', t.code);
        words(`tie ${t.code}`, t.label, t.definition);
        for (const [end, kinds] of [
            ['A', t.endA],
            ['B', t.endB],
        ] as const) {
            if (kinds.length === 0) out.push(`tie ${t.code}: end ${end} accepts no role kind`);
            for (const k of kinds) if (!isRoleKind(k)) out.push(`tie ${t.code}: end ${end} accepts ${k}, not a role kind`);
        }
        if (t.provenance.length === 0) out.push(`tie ${t.code}: no provenance`);
        for (const p of t.provenance) out.push(...passageProblems(`tie ${t.code}`, p));
    }
    for (const c of v.constraints) {
        code('constraint', c.code);
        if (c.definition.trim() === '') out.push(`constraint ${c.code}: an empty definition`);
    }
    return out;
}

/** The vocabulary as committed, in the shape the structural check reads. */
export const VOCABULARY: VocabularyShape = { moves: MOVES, ties: TIES, constraints: CONSTRAINT_KINDS };

// ─── The content hash a review binds ────────────────────────────────────────────────────────────────────────────────

/** Deterministic JSON: object keys sorted at every level, arrays kept in order (a reordered row is a changed table). */
export function canonicalJson(value: unknown): string {
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    if (typeof value === 'object') {
        const record = value as Record<string, unknown>;
        const keys = Object.keys(record)
            .filter((k) => record[k] !== undefined)
            .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(',')}}`;
    }
    throw new Error(`canonicalJson: a ${typeof value} is not JSON`);
}

const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** SHA-256 (FIPS 180-4) of a string's UTF-8 bytes, as lower-case hex. Plain code, so the module stays client-safe. */
export function sha256Hex(text: string): string {
    const bytes = new TextEncoder().encode(text);
    const blocks = Math.ceil((bytes.length + 9) / 64);
    const padded = new Uint8Array(blocks * 64);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    const bits = bytes.length * 8;
    view.setUint32(padded.length - 8, Math.floor(bits / 4294967296));
    view.setUint32(padded.length - 4, bits >>> 0);
    const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const w = new Uint32Array(64);
    for (let block = 0; block < blocks; block++) {
        for (let i = 0; i < 16; i++) w[i] = view.getUint32(block * 64 + i * 4);
        for (let i = 16; i < 64; i++) {
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }
        let [a, b, c, d, e, f, g, hh] = h;
        for (let i = 0; i < 64; i++) {
            const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) >>> 0;
            const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
            hh = g;
            g = f;
            f = e;
            e = (d + t1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (t1 + t2) >>> 0;
        }
        h[0] = (h[0] + a) >>> 0;
        h[1] = (h[1] + b) >>> 0;
        h[2] = (h[2] + c) >>> 0;
        h[3] = (h[3] + d) >>> 0;
        h[4] = (h[4] + e) >>> 0;
        h[5] = (h[5] + f) >>> 0;
        h[6] = (h[6] + g) >>> 0;
        h[7] = (h[7] + hh) >>> 0;
    }
    return [...h].map((x) => x.toString(16).padStart(8, '0')).join('');
}

/**
 * The content a review is of: `sha256:` over the canonical JSON of the table's name, version, provenance and rows.
 * The `$comment` and the review fields themselves are not part of it, so recording a review never moves the hash.
 */
export function tableContentHash(table: { readonly table: string; readonly version: number; readonly provenance: string; readonly rows: readonly unknown[] }): string {
    return `sha256:${sha256Hex(canonicalJson({ table: table.table, version: table.version, provenance: table.provenance, rows: table.rows }))}`;
}

// ─── Load ───────────────────────────────────────────────────────────────────────────────────────────────────────────

function load(): ReviewedTables {
    const vocabulary = vocabularyProblems(VOCABULARY);
    if (vocabulary.length > 0) throw new Error(`the pattern vocabulary is invalid: ${vocabulary.join('; ')}`);
    const { tables, problems } = parseReviewedTables(RAW_REVIEWED_TABLES);
    if (tables === null) throw new Error(`a reviewed table does not parse: ${problems.join('; ')}`);
    const rules = reviewedTableProblems(tables);
    if (rules.length > 0) throw new Error(`the reviewed tables break their rules: ${rules.join('; ')}`);
    return tables;
}

/** The built tables as committed, parsed and checked at load. */
export const TABLES: ReviewedTables = load();

// ─── Reading them ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface TableReview {
    readonly table: BuiltTableName;
    /** The owner reviewed exactly this content: every field set, and the stored hash is the content's. */
    readonly reviewed: boolean;
    /** The owner reviewed the table, and it has been edited since: its review no longer stands. */
    readonly stale: boolean;
    readonly reviewedAt: string | null;
    readonly reviewedBy: string | null;
    readonly reviewedHash: string | null;
    /** The hash a review of the table as it stands would record. */
    readonly contentHash: string;
}

/**
 * Whether a built table is reviewed: every review field set (the load has already held them together and the reviewer
 * to the owner) and the stored hash the content's own. A review of other content is stale and reads as unreviewed.
 */
export function tableReview(name: BuiltTableName, tables: ReviewedTables = TABLES): TableReview {
    const t = tables[name];
    const contentHash = tableContentHash(t);
    const recorded = t.reviewedAt !== null && t.reviewedBy !== null && t.reviewedHash !== null;
    const matches = t.reviewedHash === contentHash;
    return { table: name, reviewed: recorded && matches, stale: recorded && !matches, reviewedAt: t.reviewedAt, reviewedBy: t.reviewedBy, reviewedHash: t.reviewedHash, contentHash };
}

/** The built tables still waiting for the owner's review (never reviewed, or edited since), in population order. */
export function unreviewedTables(tables: ReviewedTables = TABLES): BuiltTableName[] {
    return BUILT_TABLE_NAMES.filter((name) => !tableReview(name, tables).reviewed);
}

/** The built tables whose recorded review is of other content, with the hash a new review would record. */
export function staleReviews(tables: ReviewedTables = TABLES): { readonly table: BuiltTableName; readonly reviewedHash: string | null; readonly contentHash: string }[] {
    return BUILT_TABLE_NAMES.map((name) => tableReview(name, tables))
        .filter((r) => r.stale)
        .map((r) => ({ table: r.table, reviewedHash: r.reviewedHash, contentHash: r.contentHash }));
}

/** May an element of `kind` fill a slot that accepts `accepts`: the slot names the kind, or the kind may stand for one it names. */
export function kindMayFill(kind: RoleKind, accepts: readonly RoleKind[], tables: ReviewedTables = TABLES): boolean {
    if (accepts.includes(kind)) return true;
    return tables['role-kinds'].rows.some((r) => r.kind === kind && accepts.includes(r.standsFor));
}

/** The beat function a beat proposed for a step of `move` starts with (D55; the author may change it). */
export function beatFunctionOf(move: MoveCode, tables: ReviewedTables = TABLES): string {
    const row = tables['move-beat-function'].rows.find((r) => r.move === move);
    if (row === undefined) throw new Error(`no beat function for ${move}`);
    return row.beatFunction;
}

/** The thread a step of `move` proposes (8.4, D55; the author may change its kind), or undefined for a move that opens none. */
export function threadKindOf(move: MoveCode, tables: ReviewedTables = TABLES): ThreadKind | undefined {
    return tables['move-thread'].rows.find((r) => r.move === move)?.threadKind;
}

export interface TieRelation {
    readonly relationType: string;
    /** The end the stored relation starts from. */
    readonly from: 'A' | 'B';
}

/**
 * The relation type a tie between an element of `endA`'s kind and one of `endB`'s is proposed as, or undefined for a
 * pair the tie does not join. Undefined also for a pair reached only through a role-kinds stand-in
 * (`tiePairsOnlyByStandIn`): what such a binding proposes is 8.3's and 8.4's decision, not this table's.
 */
export function relationForTie(tie: TieCode, endA: RoleKind, endB: RoleKind, tables: ReviewedTables = TABLES): TieRelation | undefined {
    const row = tables['tie-relation-type'].rows.find((r) => r.tie === tie && r.endA === endA && r.endB === endB);
    return row === undefined ? undefined : { relationType: row.relationType, from: row.from };
}

/**
 * The pairs of kinds a tie's two ends can be bound to only through a role-kinds stand-in (`kindMayFill` admits each
 * end, the tie's own ends do not), each of which therefore has no tie-relation-type row. The two tables are each
 * checked alone; this names where they meet, so 8.3 and 8.4 decide what such a binding proposes rather than finding
 * an undefined. In tie order, then end A's and end B's kind in role-kind order.
 */
export function tiePairsOnlyByStandIn(tables: ReviewedTables = TABLES): { readonly tie: TieCode; readonly endA: RoleKind; readonly endB: RoleKind }[] {
    const out: { tie: TieCode; endA: RoleKind; endB: RoleKind }[] = [];
    for (const t of TIES) {
        for (const a of ROLE_KINDS) {
            for (const b of ROLE_KINDS) {
                if (t.endA.includes(a) && t.endB.includes(b)) continue;
                if (kindMayFill(a, t.endA, tables) && kindMayFill(b, t.endB, tables)) out.push({ tie: t.code, endA: a, endB: b });
            }
        }
    }
    return out;
}

/** The template fields a role of `kind` needs of the element bound to it (8.4 asks only the empty ones). */
export function fieldsForRole(kind: RoleKind, tables: ReviewedTables = TABLES): readonly string[] {
    const row = tables['role-fields'].rows.find((r) => r.kind === kind);
    if (row === undefined) throw new Error(`no role fields for ${kind}`);
    return row.fields;
}
