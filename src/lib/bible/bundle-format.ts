/**
 * The bible's Markdown bundle (Phase 1.3): what a book's bible looks like as
 * files, and how a file's frontmatter is read back safely.
 *
 *   manifest.json            {"format":"inkquisitor-bible","version":1,"templateFields":{…}} (a game's also "medium":"GAME", 12.1)
 *   book.md                  the book's details as frontmatter; a contents list
 *   <kind>/_index.md         one per kind that has entries: the entries, linked
 *   <kind>/<slug>.md         one per element
 *   materials/<kind>.md      EXPORT-ONLY (6.H-a, #91): the newest version of each submission material the book has,
 *                            and the workspace's author bio, for reading. The manifest names the directory in
 *                            `exportOnly`; an import never reads these files (a material is drafted from its own
 *                            answers, not from a file), so the round trip holds for every file it does read.
 *
 * `<kind>` is the kind in lower case (`character`, `timeline_event`, `custom`),
 * the name of its template file. An index is `_index.md` because no slug can
 * start with `_`, so it never collides with an element's file.
 *
 * THE MANIFEST'S `templateFields` names, per kind directory, every field key
 * the kind's template had when the bundle was written, in template order. An
 * element file is its element's whole state over THOSE keys: a key the
 * template had and the file leaves out is cleared on import, while a key a
 * template has gained since the bundle was written is left alone (the file
 * never knew about it, so it says nothing about it). A manifest without
 * `templateFields` (written by hand) claims every current key.
 *
 * AN ELEMENT FILE is YAML frontmatter and a Markdown body:
 *
 *   ---
 *   kind: CHARACTER
 *   name: Mara Vell
 *   slug: mara-vell
 *   status: DRAFT
 *   customLabel: …         (a CUSTOM element only)
 *   order: …               (a placed plot beat or timeline event: its story-order rank, Phase 3.2)
 *   summary: |-            (when it has one)
 *     …
 *   fields:                (filled fields only, in template order, by key)
 *     want: To leave the salt roads
 *     traits:              (a list field: a sequence of strings)
 *       - stubborn
 *     voice: <p>…</p>      (rich text: the stored, sanitised HTML, verbatim)
 *     temperament: 4       (a scale: the number)
 *     role: protagonist    (a choice: the option's value)
 *     cooldown: 1.5        (a number, 12.3: the figure; its unit is the template's)
 *     needs:               (a condition, 12.3: its tree, each entry by slug; `to: null` for one that was deleted)
 *       any:
 *         - is: HAS
 *           to: grapple-hook
 *           atLeast: 1
 *   relations:             (the relations STORED from this element, by target slug)
 *     - type: allied_with
 *       to: the-salt-guild
 *       note: …            (when it has one)
 *       fields:            (Phase 3.3: the relation's filled fields, in its type's template order, by key)
 *         history: …
 *   ---
 *
 * The FRONTMATTER IS THE DATA. The body — the name as a heading, the summary,
 * every filled field under its template label (rich text reduced to its text,
 * a choice by its option label, a scale by its position), the relations both
 * ways — is generated from the frontmatter for a person to read, and an import
 * never reads it. Every value written into a body passes `markdownText`
 * (#55 item 1): a plain-text value may hold an unclosed `<tag …` (inert in the
 * product, which escapes it everywhere), and a Markdown viewer that renders
 * HTML would let a later `>` close it; so `<`, `[` and `]` are written as
 * character references, which every Markdown reads as the character itself and
 * never as markup. The frontmatter is written by the YAML writer, untouched,
 * so the round trip is byte for byte as before. Rich text stays HTML in the frontmatter rather than being
 * converted to Markdown, because a conversion is lossy both ways and the round
 * trip (export, import into an empty book, export again) must give the same
 * bytes.
 *
 * DETERMINISM. Every file is a function of the stored bible alone: elements in
 * kind order then slug, fields in template order, relations by type, target
 * and note, keys in a fixed order, no timestamps, no ids. `writeZip`
 * (src/lib/archive/zip.ts) adds no wall-clock data either.
 *
 * READING YAML SAFELY (`parseYamlFrontmatter`). YAML 1.2 core schema only:
 * an alias (`*a`) is refused outright — the billion-laughs expansion needs
 * one — and so is any explicit tag (`!!binary`, `!custom`), a duplicate key,
 * and any parse error or warning. The text is bounded before it is parsed
 * (the zip reader's per-entry bound).
 *
 * Server-only (it reaches the plain-text sanitiser to reduce rich text to its
 * text for the body).
 */
import { isAlias, isMap, isNode, isScalar, parseDocument, stringify, visit } from 'yaml';
import { sanitizePlainText } from '@/lib/security/sanitize';
import { bundleConditionSentence, isBundleCondition, type BundleFieldValue } from './bundle-condition';
import type { EntryNames } from './condition';
import { numberText } from './units';
import { kindRank, kindsForMedium, SHIPPED_KINDS, type BibleElementStatus, type BibleKind, type BookStage, type ProjectMedium } from './kinds';
import { MATERIAL_KINDS, materialSlug, type MaterialKind } from '@/lib/materials/vocabulary';
import { getFieldDef, getRelationType, getTemplate, relationFieldDefs } from './templates';
import { unknownKindsLine } from './unknown-kinds';

export const BUNDLE_FORMAT = 'inkquisitor-bible';
export const BUNDLE_VERSION = 1;

export const MANIFEST_FILE = 'manifest.json';
export const BOOK_FILE = 'book.md';
export const INDEX_FILE = '_index.md';

/** A kind's directory in the bundle: its name in lower case, as its template file is named. */
export function kindDirectory(kind: BibleKind): string {
    return kind.toLowerCase();
}

/** The kind a directory name stands for, in either medium, or null (whether a project holds it is the importer's to ask). */
export function kindOfDirectory(dir: string): BibleKind | null {
    return SHIPPED_KINDS.find((k) => kindDirectory(k) === dir) ?? null;
}

export function elementPath(kind: BibleKind, slug: string): string {
    return `${kindDirectory(kind)}/${slug}.md`;
}

// ─── The data a bundle carries ──────────────────────────────────────

export interface BundleBook {
    title: string;
    logline: string | null;
    /** The author's name as published (6.2): written to book.md only when set, so a bundle without it is unchanged. */
    penName?: string | null;
    genre: string | null;
    audience: string | null;
    targetLength: number | null;
    stage: BookStage;
}

export interface BundleRelation {
    type: string;
    /** The target element's slug. */
    to: string;
    note: string | null;
    /** Phase 3.3 (D24): the relation's filled fields by key (absent: none). */
    fields?: ReadonlyMap<string, BundleFieldValue>;
}

/** A relation's filled fields in its type's template order (its declaring kind's), as frontmatter. */
function relationFieldsFrontmatter(fromKind: BibleKind, r: BundleRelation): Record<string, BundleFieldValue> {
    const out: Record<string, BundleFieldValue> = {};
    for (const def of relationFieldDefs(fromKind, r.type)) {
        const value = r.fields?.get(def.key);
        if (value !== undefined) out[def.key] = value;
    }
    return out;
}

export interface BundleElement {
    kind: BibleKind;
    name: string;
    slug: string;
    status: BibleElementStatus;
    customLabel: string | null;
    /** A plot beat's or timeline event's place in its story order (Phase 3.2), or null. */
    orderRank: string | null;
    summary: string | null;
    /** Filled fields by key. */
    fields: ReadonlyMap<string, BundleFieldValue>;
    /** The relations stored FROM this element. */
    relations: readonly BundleRelation[];
}

/** One material's newest version, export-only (6.H-a, #91): its sentences (a keyword each, for KEYWORDS) and their paragraphs. */
export interface BundleMaterial {
    kind: MaterialKind;
    versionNumber: number;
    items: ReadonlyArray<{ text: string; para: boolean }>;
}

export interface BibleBundle {
    /**
     * 12.1 (D74): present only for a GAME, so a book's bundle, its manifest and its recorded bible version hold exactly
     * what they did before a project had a medium. Read it through `bundleMedium`.
     */
    medium?: 'GAME';
    book: BundleBook;
    elements: readonly BundleElement[];
    /**
     * 12.2: how many entries were left out because this version does not know their kind, present only when there are
     * some, so every other bundle (and recorded bible version) is unchanged. Said in `book.md`'s body and in the PDF.
     */
    unknownKindEntries?: number;
    /** Export-only: present only when the book has a material version or the workspace an author bio, so a bundle (and a recorded bible version) without one is unchanged. */
    materials?: readonly BundleMaterial[];
}

/** The medium of the project a bundle was written from: absent is a book's (every bundle before 12.1 is one). */
export function bundleMedium(bundle: { readonly medium?: ProjectMedium }): ProjectMedium {
    return bundle.medium ?? 'BOOK';
}

/** The export-only directory: written for reading, never imported (the manifest's `exportOnly`). */
export const MATERIALS_DIRECTORY = 'materials';
export const EXPORT_ONLY_DIRECTORIES = [`${MATERIALS_DIRECTORY}/`] as const;

/** A material's file: `materials/<kind slug>.md`. */
export function materialPath(kind: MaterialKind): string {
    return `${MATERIALS_DIRECTORY}/${materialSlug(kind)}.md`;
}

/** The material a `materials/…` path names, exactly as `materialPath` spells it, or null. */
export function materialOfPath(path: string): MaterialKind | null {
    return MATERIAL_KINDS.find((k) => materialPath(k) === path) ?? null;
}

const MATERIAL_TITLES: Readonly<Record<MaterialKind, string>> = {
    LOGLINE: 'Logline',
    SYNOPSIS: 'Synopsis',
    QUERY_LETTER: 'Query letter',
    BLURB: 'Back-cover blurb',
    COMPARABLE_TITLES: 'Comparable titles',
    SERIES_POTENTIAL: 'Series potential',
    STORE_DESCRIPTION: 'Store description',
    KEYWORDS: 'Keywords and categories',
    AUTHOR_BIO: 'Author bio',
};

/** A material as Markdown: its title, the draft label (D40), then its sentences in their paragraphs (keywords as a list). */
export function materialMarkdown(m: BundleMaterial): string {
    const lines = [`# ${MATERIAL_TITLES[m.kind]}`, '', `_Version ${m.versionNumber}. A draft from your answers: read every sentence before you use it. This file is for reading; an import does not read it._`, ''];
    if (m.kind === 'KEYWORDS') {
        for (const i of m.items) lines.push(`- ${markdownText(i.text)}`);
    } else {
        const paragraphs: string[][] = [];
        for (const i of m.items) {
            if (i.para || paragraphs.length === 0) paragraphs.push([]);
            paragraphs[paragraphs.length - 1].push(markdownText(i.text));
        }
        for (const p of paragraphs) lines.push(p.join(' '), '');
        if (lines[lines.length - 1] === '') lines.pop();
    }
    return `${lines.join('\n')}\n`;
}

// ─── Writing ────────────────────────────────────────────────────────

/**
 * The manifest: the format, its version, and the template field keys as of now of every kind a project of this medium
 * holds. A game's names its medium (12.1); a book's says nothing new, so its bytes are what they were.
 */
export function bundleManifest(medium: ProjectMedium): { format: string; version: number; medium?: 'GAME'; templateFields: Record<string, string[]>; exportOnly: string[] } {
    const templateFields: Record<string, string[]> = {};
    for (const kind of kindsForMedium(medium)) templateFields[kindDirectory(kind)] = getTemplate(kind).fields.map((f) => f.key);
    // Always declared (6.H-a), materials or none: so an export, imported into an empty book and exported again, keeps
    // its manifest byte for byte, and the second export differs from the first only in the export-only files.
    return { format: BUNDLE_FORMAT, version: BUNDLE_VERSION, ...(medium === 'GAME' ? { medium } : {}), templateFields, exportOnly: [...EXPORT_ONLY_DIRECTORIES] };
}

export const STATUS_WORDS: Readonly<Record<BibleElementStatus, string>> = { DRAFT: 'Draft', IN_PROGRESS: 'In progress', SETTLED: 'Settled' };

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Elements in the bundle's order: kind order, then slug. */
export function sortElements<T extends { kind: BibleKind; slug: string }>(elements: readonly T[]): T[] {
    return [...elements].sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || compare(a.slug, b.slug));
}

/**
 * A kind's elements in the order a reader meets them (the PDF): an ordered
 * kind's placed elements by their story order, then the unplaced by slug;
 * every other kind by slug.
 */
export function readingOrder<T extends { slug: string; orderRank: string | null }>(elements: readonly T[]): T[] {
    return [...elements].sort((a, b) => {
        if (a.orderRank !== null && b.orderRank !== null) return compare(a.orderRank, b.orderRank);
        if (a.orderRank !== null) return -1;
        if (b.orderRank !== null) return 1;
        return compare(a.slug, b.slug);
    });
}

function sortRelations(relations: readonly BundleRelation[]): BundleRelation[] {
    return [...relations].sort((a, b) => compare(a.type, b.type) || compare(a.to, b.to) || compare(a.note ?? '', b.note ?? ''));
}

function yaml(value: unknown): string {
    return stringify(value, {
        version: '1.2',
        schema: 'core',
        lineWidth: 0,
        minContentWidth: 0,
        blockQuote: 'literal',
        aliasDuplicateObjects: false,
        indent: 2,
        indentSeq: true,
    });
}

/**
 * Text as a Markdown body may carry it (#55 item 1): the characters that open markup a viewer could act on are
 * written as character references, which CommonMark, GitHub's Markdown and the original Markdown all read as the
 * character itself and never as markup. `<` opens raw HTML (an unclosed `<img … onerror=…` in a value would be closed
 * by a later `>`) and an autolink; `[` and `]` open a link or an image (`[x](javascript:…)`, or a value breaking out
 * of the link text the body wraps an element's name in). Everything else is left as written, so a body stays readable
 * as plain text; a code span shows a reference as written, which is harmless. Applied to every value a body holds,
 * never to the frontmatter (the data the import reads).
 */
export function markdownText(text: string): string {
    return text.replace(/[<[\]]/g, (c) => (c === '<' ? '&lt;' : c === '[' ? '&#91;' : '&#93;'));
}

function withFrontmatter(frontmatter: Record<string, unknown>, body: string): string {
    return `---\n${yaml(frontmatter)}---\n\n${body.trimEnd()}\n`;
}

/** A rich-text value's text, a line per block (the body is for reading; the HTML stays in the frontmatter). */
export function richTextLines(html: string): string[] {
    const broken = html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<li[^>]*>/gi, '\n- ')
        .replace(/<\/(p|div|h[1-6]|li|blockquote|pre|tr|ul|ol|table)>/gi, '\n');
    return sanitizePlainText(broken)
        .split('\n')
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter((l) => l !== '');
}

/** The names a condition's entries are worded with, by slug (12.3). */
export function namesBySlug(elements: readonly BundleElement[]): EntryNames {
    return new Map(elements.map((e) => [e.slug, e.name] as const));
}

/** A field value as Markdown lines for the body (and the PDF). `names` are the bible's (`namesBySlug`), for a condition. */
export function valueLines(kind: BibleKind, key: string, value: BundleFieldValue, names: EntryNames): string[] {
    const def = getFieldDef(kind, key);
    if (isBundleCondition(value)) return [bundleConditionSentence(value, names)];
    if (def?.type === 'number' && typeof value === 'number') return [numberText(value, def.unit)];
    if (Array.isArray(value)) return value.map((item) => `- ${item}`);
    if (def?.type === 'richtext' && typeof value === 'string') return richTextLines(value);
    if (def?.type === 'choice' && typeof value === 'string') return [def.options.find((o) => o.value === value)?.label ?? value];
    if (def?.type === 'scale' && typeof value === 'number') return [`${value} of 5 (${def.scaleLabels.low} to ${def.scaleLabels.high})`];
    return [String(value)];
}

/** One stored relation as its element's frontmatter writes it. */
function frontmatterRelation(kind: BibleKind, r: BundleRelation): Record<string, unknown> {
    const fields = relationFieldsFrontmatter(kind, r);
    return { type: r.type, to: r.to, ...(r.note !== null ? { note: r.note } : {}), ...(Object.keys(fields).length > 0 ? { fields } : {}) };
}

/** The frontmatter object of an element file, keys in their fixed order. */
export function elementFrontmatter(e: BundleElement): Record<string, unknown> {
    const fields: Record<string, BundleFieldValue> = {};
    for (const def of getTemplate(e.kind).fields) {
        const value = e.fields.get(def.key);
        if (value !== undefined) fields[def.key] = value;
    }
    return {
        kind: e.kind,
        name: e.name,
        slug: e.slug,
        status: e.status,
        ...(e.customLabel !== null ? { customLabel: e.customLabel } : {}),
        ...(e.orderRank !== null ? { order: e.orderRank } : {}),
        ...(e.summary !== null ? { summary: e.summary } : {}),
        ...(Object.keys(fields).length > 0 ? { fields } : {}),
        ...(e.relations.length > 0 ? { relations: sortRelations(e.relations).map((r) => frontmatterRelation(e.kind, r)) } : {}),
    };
}

export interface RelationLine {
    label: string;
    other: BundleElement;
    note: string | null;
    /** Phase 3.3: the relation's filled fields, each as its label and its text. */
    fields: Array<{ label: string; text: string }>;
}

/**
 * A large bundle's build, between two of its parts (audit A-58 and A-115, third round): an element of thousands of
 * relations is one file, so its YAML and its body are built a slice of `BUNDLE_RELATIONS_PER_STEP` relations at a
 * time, and the build pauses between slices (`bundleBuildSteps`). A paced caller gives the event loop its turn there,
 * and a bounded one refuses the file there once the bytes it holds already pass a bound: `fileBytes` never counts more
 * than the finished file will hold. Between files, and while the relation lines are read, it is 0.
 */
export interface BundleBuildPause {
    readonly pause: true;
    readonly fileBytes: number;
}
/** A step of the bundle's build: a file, by path, or a pause between two parts of the build. */
export type BundleBuildStep = readonly [string, string] | BundleBuildPause;

export function isBuildPause(step: BundleBuildStep): step is BundleBuildPause {
    return !Array.isArray(step);
}

/**
 * Relations of one element file built between two pauses: about 20 ms of YAML (the YAML writer takes about 45 µs a
 * relation), where the 20,000 relations an element may store took 0.9 s in one go.
 */
export const BUNDLE_RELATIONS_PER_STEP = 500;
/** Relations read into relation lines between two pauses (a few ms). */
const RELATION_LINES_PER_STEP = 2_000;
/** The pause the relation lines' reading takes: no file is under way. */
const BETWEEN_FILES: BundleBuildPause = { pause: true, fileBytes: 0 };
/** The first line of a YAML document holding only the `relations` key, as the writer writes it. */
const RELATIONS_KEY_LINE = 'relations:\n';

const utf8Bytes = (s: string) => Buffer.byteLength(s, 'utf8');

/**
 * An element file, built a slice of its relations at a time with a pause between slices (`BundleBuildPause`): the same
 * bytes as built at once. Its frontmatter's `relations` are the document's last key, so the YAML of the rest followed
 * by the YAML of each slice's relations (the key's own line written once) is the YAML of the whole: every relation of
 * a block sequence is written on its own lines, whatever is beside it. `perStep` is for tests.
 */
export function* elementFileSteps(e: BundleElement, relationLines: readonly RelationLine[], names: EntryNames, perStep = BUNDLE_RELATIONS_PER_STEP): Generator<BundleBuildPause, string, void> {
    let bytes = utf8Bytes('---\n');
    let front: string;
    if (e.relations.length <= perStep) {
        front = yaml(elementFrontmatter(e));
        bytes += utf8Bytes(front);
    } else {
        const parts = [yaml(elementFrontmatter({ ...e, relations: [] }))];
        bytes += utf8Bytes(parts[0]);
        const sorted = sortRelations(e.relations);
        for (let i = 0; i < sorted.length; i += perStep) {
            const piece = yaml({ relations: sorted.slice(i, i + perStep).map((r) => frontmatterRelation(e.kind, r)) });
            if (!piece.startsWith(RELATIONS_KEY_LINE)) throw new Error('The YAML writer wrote a relations slice in an unexpected shape.');
            const part = i === 0 ? piece : piece.slice(RELATIONS_KEY_LINE.length);
            parts.push(part);
            bytes += utf8Bytes(part);
            yield { pause: true, fileBytes: bytes };
        }
        front = parts.join('');
    }
    bytes += utf8Bytes('---\n\n');

    const md = markdownText;
    const out: string[] = [`# ${md(e.name)}`, ''];
    if (e.customLabel !== null) out.push(`Custom label: ${md(e.customLabel)}`, '');
    out.push(`Status: ${STATUS_WORDS[e.status]}`, '');
    if (e.summary !== null) out.push(md(e.summary), '');
    for (const def of getTemplate(e.kind).fields) {
        const value = e.fields.get(def.key);
        if (value === undefined) continue;
        out.push(`## ${md(def.label)}`, '', ...valueLines(e.kind, def.key, value, names).map(md), '');
    }
    if (relationLines.length > 0) {
        out.push('## Relations', '');
        // Counted only for a file built in slices: the lines so far and the line feed after each, which the body keeps
        // (relation lines follow them, so its trailing whitespace is never theirs).
        const counting = relationLines.length > perStep;
        if (counting) for (const line of out) bytes += utf8Bytes(line) + 1;
        let sinceStep = 0;
        for (const r of relationLines) {
            const from = out.length;
            out.push(`- ${md(r.label)} [${md(r.other.name)}](../${elementPath(r.other.kind, r.other.slug)})${r.note !== null ? `: ${md(r.note.replace(/\s+/g, ' '))}` : ''}`);
            for (const f of r.fields) out.push(`  - ${md(f.label)}: ${md(f.text)}`);
            if (!counting) continue;
            for (let i = from; i < out.length; i++) bytes += utf8Bytes(out[i]) + 1;
            if (++sinceStep >= perStep) {
                sinceStep = 0;
                yield { pause: true, fileBytes: bytes };
            }
        }
        out.push('');
    }
    return `---\n${front}---\n\n${out.join('\n').trimEnd()}\n`;
}

export function bookFrontmatter(book: BundleBook): Record<string, unknown> {
    return {
        title: book.title,
        ...(book.logline !== null ? { logline: book.logline } : {}),
        ...(book.penName != null ? { penName: book.penName } : {}),
        ...(book.genre !== null ? { genre: book.genre } : {}),
        ...(book.audience !== null ? { audience: book.audience } : {}),
        ...(book.targetLength !== null ? { targetLength: book.targetLength } : {}),
        stage: book.stage,
    };
}

/**
 * Every relation of the bible read from both ends, by element slug: from the
 * element that stores it with the type's label, from its target with the
 * inverse label; each element's lines in a fixed order.
 */
export function relationLinesBySlug(elements: readonly BundleElement[]): Map<string, RelationLine[]> {
    const steps = relationLineSteps(elements);
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
    }
}

/** `relationLinesBySlug`, giving the event loop its turn every `RELATION_LINES_PER_STEP` relations (the PDF's reading). */
export async function relationLinesBySlugPaced(elements: readonly BundleElement[]): Promise<Map<string, RelationLine[]>> {
    const steps = relationLineSteps(elements);
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
}

/** The relation lines, read with a pause every `RELATION_LINES_PER_STEP` relations. */
function* relationLineSteps(elements: readonly BundleElement[]): Generator<BundleBuildPause, Map<string, RelationLine[]>, void> {
    const bySlug = new Map(elements.map((e) => [e.slug, e] as const));
    const names = namesBySlug(elements);
    const lines = new Map<string, RelationLine[]>();
    // Pushed onto the slug's own list, never copied into a new one: a copy is quadratic in an element's relations.
    const add = (slug: string, line: RelationLine) => {
        const list = lines.get(slug);
        if (list) list.push(line);
        else lines.set(slug, [line]);
    };
    let sinceStep = 0;
    for (const e of elements) {
        for (const r of e.relations) {
            if (++sinceStep >= RELATION_LINES_PER_STEP) {
                sinceStep = 0;
                yield BETWEEN_FILES;
            }
            const other = bySlug.get(r.to);
            if (!other) continue;
            const type = getRelationType(e.kind, r.type);
            const fields = relationFieldDefs(e.kind, r.type).flatMap((def) => {
                const value = r.fields?.get(def.key);
                if (value === undefined) return [];
                if (isBundleCondition(value)) return [{ label: def.label, text: bundleConditionSentence(value, names) }];
                if (def.type === 'number' && typeof value === 'number') return [{ label: def.label, text: numberText(value, def.unit) }];
                if (typeof value !== 'string') return [];
                const text = (def.type === 'richtext' ? richTextLines(value) : [value]).join(' ').replace(/\s+/g, ' ').trim();
                return text === '' ? [] : [{ label: def.label, text }];
            });
            add(e.slug, { label: type?.label ?? r.type, other, note: r.note, fields });
            add(other.slug, { label: type?.inverseLabel ?? r.type, other: e, note: r.note, fields });
        }
    }
    const order = (a: RelationLine, b: RelationLine) =>
        compare(a.label, b.label) || kindRank(a.other.kind) - kindRank(b.other.kind) || compare(a.other.slug, b.other.slug) || compare(a.note ?? '', b.note ?? '');
    for (const list of lines.values()) list.sort(order);
    return lines;
}

/**
 * Every file of the bundle, by path. The same bible always gives the same
 * map, in the same order, with the same bytes.
 */
export function bundleFiles(bundle: BibleBundle): Map<string, string> {
    return sortedFiles(bundleFileEntries(bundle));
}

/** The files, in name order (the order every reader of the bundle sees). */
export function sortedFiles(entries: Iterable<readonly [string, string]>): Map<string, string> {
    return new Map([...entries].sort(([a], [b]) => compare(a, b)));
}

/**
 * The bundle's files one at a time, in the order they are built (`bundleFiles` sorts them): so a caller that must not
 * hold the event loop for a whole bible (the web export, audit A-58) can give it back between files, and one that
 * bounds the bundle can stop at the file that passes the bound, before the rest is built (audit A-115).
 */
export function* bundleFileEntries(bundle: BibleBundle): Generator<readonly [string, string]> {
    for (const step of bundleBuildSteps(bundle)) if (!isBuildPause(step)) yield step;
}

/**
 * The bundle's build as steps: its files one at a time, as `bundleFileEntries` gives them, with a pause wherever one
 * part of the build is long (`BundleBuildPause`): while the relation lines are read, and between the slices of an
 * element file of many relations. A paced caller gives the event loop its turn at each, and a bounded one refuses there
 * a file whose bytes so far already pass a bound (audit A-58 and A-115, third round).
 */
export function* bundleBuildSteps(bundle: BibleBundle): Generator<BundleBuildStep, void, void> {
    const elements = sortElements(bundle.elements);
    const medium = bundleMedium(bundle);

    yield [MANIFEST_FILE, `${JSON.stringify(bundleManifest(medium), null, 2)}\n`];

    const lines = yield* relationLineSteps(elements);
    const names = namesBySlug(elements);

    const contents: string[] = [];
    for (const kind of kindsForMedium(medium)) {
        const ofKind = elements.filter((e) => e.kind === kind);
        if (ofKind.length === 0) continue;
        const template = getTemplate(kind);
        contents.push(`- [${markdownText(template.label)}](${kindDirectory(kind)}/${INDEX_FILE}): ${ofKind.length === 1 ? '1 entry' : `${ofKind.length} entries`}`);
        const index = [`# ${markdownText(template.label)}`, '', markdownText(template.description), '', ...ofKind.map((e) => `- [${markdownText(e.name)}](${e.slug}.md): ${STATUS_WORDS[e.status]}`)];
        yield [`${kindDirectory(kind)}/${INDEX_FILE}`, `${index.join('\n')}\n`];
        for (const e of ofKind) yield [elementPath(kind, e.slug), yield* elementFileSteps(e, lines.get(e.slug) ?? [], names)];
    }

    const bookBody = [`# ${markdownText(bundle.book.title)}`, ''];
    if (bundle.book.penName != null) bookBody.push(`By ${markdownText(bundle.book.penName)}`, '');
    if (bundle.book.logline !== null) bookBody.push(markdownText(bundle.book.logline), '');
    bookBody.push('## Contents', '', ...(contents.length > 0 ? contents : ['No entries yet.']), '');
    if (bundle.unknownKindEntries) bookBody.push(unknownKindsLine(bundle.unknownKindEntries), '');
    yield [BOOK_FILE, withFrontmatter(bookFrontmatter(bundle.book), bookBody.join('\n'))];
    for (const m of bundle.materials ?? []) yield [materialPath(m.kind), materialMarkdown(m)];
}

// ─── Reading ────────────────────────────────────────────────────────

export const FRONTMATTER_REFUSALS = ['NOT_UTF8', 'FRONTMATTER_MISSING', 'YAML_INVALID', 'YAML_ALIAS', 'YAML_TAG'] as const;
export type FrontmatterRefusal = (typeof FRONTMATTER_REFUSALS)[number];

export class FrontmatterError extends Error {
    constructor(readonly reason: FrontmatterRefusal) {
        super(`frontmatter refused: ${reason}`);
        this.name = 'FrontmatterError';
    }
}

/** Bytes as UTF-8 text (a byte-order mark dropped, CRLF read as LF); refused if not UTF-8. */
export function decodeUtf8(bytes: Uint8Array): string {
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        throw new FrontmatterError('NOT_UTF8');
    }
    return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/** The YAML between a file's opening `---` line and the next `---` line. */
export function frontmatterOf(text: string): string {
    if (!text.startsWith('---\n')) throw new FrontmatterError('FRONTMATTER_MISSING');
    const rest = text.slice(4);
    if (rest.startsWith('---\n') || rest === '---') return '';
    const end = rest.indexOf('\n---\n');
    if (end >= 0) return rest.slice(0, end + 1);
    if (rest.endsWith('\n---')) return rest.slice(0, -3);
    throw new FrontmatterError('FRONTMATTER_MISSING');
}

/**
 * The YAML as plain JavaScript values: YAML 1.2 core schema, no alias, no
 * explicit tag, no duplicate key, no error or warning — each refused by name.
 *
 * Duplicate keys are found HERE, with a set per mapping, not by the library's
 * `uniqueKeys`: that compares each key with every key before it, quadratic in
 * a mapping's size (Phase 1.H measured a 500 KB mapping of 20,000 keys at 4.9 s,
 * and one of 100,000 keys at two minutes). Read this way the parse is linear,
 * about 1.5 µs a character for the densest structure.
 */
export function parseYamlFrontmatter(source: string): unknown {
    let doc: ReturnType<typeof parseDocument>;
    try {
        doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: false, merge: false, prettyErrors: false });
    } catch {
        throw new FrontmatterError('YAML_INVALID');
    }
    if (doc.errors.length > 0 || doc.warnings.length > 0) {
        // A refused alias surfaces as an error too; name it when it is one.
        let aliased = false;
        try {
            visit(doc, { Alias: () => ((aliased = true), visit.BREAK) });
        } catch {
            // the document is already refused
        }
        throw new FrontmatterError(aliased ? 'YAML_ALIAS' : 'YAML_INVALID');
    }
    let refusal: FrontmatterRefusal | null = null;
    visit(doc, (_key, node) => {
        if (isAlias(node)) {
            refusal = 'YAML_ALIAS';
            return visit.BREAK;
        }
        if (isNode(node) && node.tag !== undefined) {
            refusal = 'YAML_TAG';
            return visit.BREAK;
        }
        if (isMap(node)) {
            // Every key a scalar, and each once as the object it becomes will
            // hold it (`1` and `"1"` are one key there): a set per mapping keeps it linear.
            const seen = new Set<string>();
            for (const pair of node.items) {
                const key = isScalar(pair.key) ? String(pair.key.value) : null;
                if (key === null || seen.has(key)) {
                    refusal = 'YAML_INVALID';
                    return visit.BREAK;
                }
                seen.add(key);
            }
        }
        return undefined;
    });
    if (refusal) throw new FrontmatterError(refusal);
    try {
        return doc.toJS({ maxAliasCount: 0 });
    } catch {
        throw new FrontmatterError('YAML_INVALID');
    }
}
