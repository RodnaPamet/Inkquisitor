/**
 * Shapes for the bible's import and export (Phase 1.3): the Markdown
 * bundle's manifest and frontmatter, the bundle import's options and the
 * concept-note request. Every object is `.strict()`: an unknown key is
 * refused by name, never dropped.
 *
 * Like the 1.1 request shapes (`./bible.ts`) these bound the RAW input, up to
 * `RAW_INPUT_FACTOR` times what may be stored; the import usecase then
 * sanitises every value through the same paths as a manual save
 * (`requiredLine`, `optionalBlock`, `normaliseFieldValue`) and checks the
 * stored bounds on what is left.
 */
import { z } from 'zod';
import { looksLikeBundleCondition } from '@/lib/bible/bundle-condition';
import { ORDER_RANK_MAX } from '@/lib/bible/story-order';
import { RELATION_FIELDS_MAX } from '@/lib/bible/template-schema';
import { BIBLE_ELEMENT_STATUSES, SHIPPED_KINDS, BOOK_STAGES, IDENTIFIER_MAX, IDENTIFIER_PATTERN, PROJECT_MEDIUMS } from '@/lib/bible/kinds';
import { SLUG_MAX, SLUG_PATTERN } from '@/lib/bible/slug';
import { BUNDLE_FORMAT, EXPORT_ONLY_DIRECTORIES } from '@/lib/bible/bundle-format';
import { BIBLE_PDF_MAX_LAID_OUT_CHARS, BUNDLE_UPLOAD_MAX_BYTES, CONCEPT_NOTE_MAX } from '@/lib/bible/transfer-limits';
import { LIST_ITEMS_MAX, RAW_INPUT_FACTOR, rawListItemMax, rawStringMax } from '@/lib/bible/field-values';
import {
    BOOK_LABEL_MAX,
    BOOK_LOGLINE_MAX,
    BOOK_PEN_NAME_MAX,
    BOOK_TARGET_LENGTH_MAX,
    BOOK_TITLE_MAX,
    CUSTOM_LABEL_MAX,
    ELEMENT_NAME_MAX,
    ELEMENT_SUMMARY_MAX,
    FIELDS_PER_SAVE_MAX,
    RELATION_NOTE_MAX,
} from './bible';

const raw = (max: number) => z.string().max(max * RAW_INPUT_FACTOR);
const identifier = z.string().max(IDENTIFIER_MAX).regex(IDENTIFIER_PATTERN);
const slug = z.string().max(SLUG_MAX).regex(SLUG_PATTERN);

// ─── Bounds ─────────────────────────────────────────────────────────

export { BIBLE_PDF_MAX_LAID_OUT_CHARS, BUNDLE_UPLOAD_MAX_BYTES, CONCEPT_NOTE_MAX };

/** The most elements a bundle may carry, and an export may hold. */
export const BUNDLE_MAX_ELEMENTS = 2_000;
/**
 * The most relations a book's export may hold, and a bundle's element files may declare between them (the import
 * counts them across the files, `TOO_MANY_RELATIONS`). One element file may declare all of them: the export writes
 * every relation an element stores in that element's file, and nothing caps the relations one element holds, so a
 * cap per file narrower than this one refused the import of an export (audit A-116: a protagonist related to 201
 * others), where every export must import back.
 */
export const BUNDLE_MAX_RELATIONS = 20_000;
/** The zip reader's bounds for a bundle (src/lib/archive/zip.ts). */
export const BUNDLE_ZIP_LIMITS = {
    /** Every element, an index per kind, book.md, manifest.json, and room for directory entries. */
    maxEntries: BUNDLE_MAX_ELEMENTS + 2 * SHIPPED_KINDS.length + 2,
    /**
     * One file, inflated: 2 MiB. Also the longest the import holds the event
     * loop: it yields between files, and the densest YAML parses at about
     * 1.5 µs a character, so ~3 s (Phase 1.H, #27; it was 8 MiB, ~12 s).
     */
    maxEntryBytes: 2 * 1024 * 1024,
    /**
     * Every file, inflated: 24 MiB, an average of 12 KiB for each of the
     * 2,000 elements a bundle may carry (a full CHARACTER file of ordinary
     * prose is 3–6 KiB). The densest YAML that fits costs ~35 s of CPU,
     * spread file by file; it was 64 MiB, ~90 s (Phase 1.H, #27).
     */
    maxTotalBytes: 24 * 1024 * 1024,
    /** Inflated over compressed, for an entry past the exempt size. */
    maxRatio: 100,
} as const;
/**
 * The stored bytes of a book's bible an export reads at most (audit A-115), measured before one value is decrypted
 * (`BibleElementRepository.storedBytesOfBook`): every element's name, label, summary and fields, every relation's
 * note and fields. It bounds what an export holds decrypted in memory; it is NOT the bundle's size. The bundle's own
 * bound is `BUNDLE_ZIP_LIMITS.maxTotalBytes` of files, checked file by file as the files are built (and refused at the
 * file that passes it, before anything is zipped): a stored value is a base64 ciphertext, 4/3 of its text and an
 * envelope more, and the bundle writes prose twice (the frontmatter, and the body people read) and rich text once with
 * its markup and once without, so how many files a stored byte makes depends on what the bible is made of. A bible of
 * prose past about two thirds of this is refused by the files' own bound; one dense with markup between this bound
 * and about 4/3 of it would have made a bundle the import takes, and is refused here all the same: accepted, as the
 * price of a bound that holds before anything is read (the full export then says the bundle is not included, and
 * carries the whole bible as its tables).
 */
export const BIBLE_EXPORT_MAX_STORED_BYTES = BUNDLE_ZIP_LIMITS.maxTotalBytes;
/**
 * The stored bytes of a bible whose PDF is built at most (audit A-58, second round): 4/3 of the characters the PDF lays
 * out at most (`BIBLE_PDF_MAX_LAID_OUT_CHARS`), since a stored value's ciphertext is 4/3 of its text and more. A bible
 * past it holds more text than its PDF may print, and is refused before one value is decrypted, on the web tier and
 * in the exporter (`BIBLE_TOO_LARGE`). One whose stored bytes are mostly markup, which the PDF does not print, is
 * refused though its PDF would fit; its bundle carries it.
 */
export const BIBLE_PDF_MAX_STORED_BYTES = Math.ceil((BIBLE_PDF_MAX_LAID_OUT_CHARS * 4) / 3);
/**
 * The stored bytes of a bible a download builds WITHOUT the process's one bible build (audit A-58, third round;
 * `src/lib/bible/build-gate.ts`): 256 KiB, about 40 elements with a full template each. The build gate bounds the heap
 * a large build holds, and it is first come, first served across workspaces, so one account looping downloads of a
 * slow bible kept every other workspace's downloads refused, a bible of a few entries the same as one of thousands. A
 * bible within this and `BIBLE_BUILD_UNGATED_MAX_RELATIONS` holds at most about 3 MB of heap as its bundle is built
 * (measured live, after a collection at every slice, 2026-12-22: 1 to 3 MB for 40 elements of 6,000 characters or
 * 2,000 elements, each with 2,000 relations), so it is built under its export slot alone (`stream-capacity.ts`, which
 * bounds how many run at once), measured by its read before anything is decrypted; one past it waits for the build.
 */
export const BIBLE_BUILD_UNGATED_MAX_STORED_BYTES = 256 * 1024;
/**
 * The relations a bible built without the bible build holds at most (audit A-58, third round): a relation with no
 * note or fields stores no bytes, yet each is a line at both ends and an entry in a frontmatter, so 2,000 elements and
 * the 20,000 relations a bundle may carry are a few hundred KiB stored and a build of many megabytes. Counted beside the
 * stored bytes, the same two times.
 */
export const BIBLE_BUILD_UNGATED_MAX_RELATIONS = 2_000;
/**
 * The inflated bytes of a STORED bundle re-zipped without the author bio under its export slot alone (the final
 * review's exports-2): 1 MiB. A viewer who may not read the bio is served a bundle built before A-57 without it, and
 * the strip holds the archive, its files and the new archive at once, about three times this at most, as an ungated
 * build holds its bundle; a larger one is stripped under the process's one bible build (`build-gate.ts`), or refused
 * 429 `STREAM_CAPACITY` while it is taken. A stored bundle holding no bio is served as it is, nothing inflated.
 */
export const BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES = 1024 * 1024;
/**
 * The pages a bible PDF built without the bible build holds at most (audit A-58, third round): twenty. Measured live,
 * after a collection at every page (2026-12-22, warm): a render holds about 6.7 MB before its first page of text (the
 * document and its two embedded fonts) and 7 to 9 MB at twenty pages, short lines, dense prose or bare entries alike
 * (10 to 12 MB at about 110 pages); the heap reads 20 to 55 MB higher between collections, garbage the next one frees.
 * Up to `MAX_EXPORT_STREAMS_GLOBAL` (eight) such builds run at once beside the one bible build, so about 70 MB. A PDF's
 * pages are not bounded by its stored bytes (a summary of one-character lines is a page every 47 lines, an entry with
 * nothing but a name about a thirteenth of one), so the render counts the pages its lines need before its layout and
 * sends a bible past this to the bible build unread (`laidOutAtLeast`); one whose wrapped prose passes it only in the
 * layout is laid out again under the bible build, at most these twenty pages laid out twice.
 */
export const BIBLE_PDF_UNGATED_MAX_PAGES = 20;
/** Refusals listed in one answer, at most; past it the report says it was cut. */
export const BUNDLE_MAX_PROBLEMS = 100;

// ─── The bundle's files ─────────────────────────────────────────────

/** The most field keys `templateFields` may list for one kind (a template has a few dozen at most). */
const TEMPLATE_FIELDS_PER_KIND_MAX = 200;

export const BundleManifest = z
    .object({
        format: z.literal(BUNDLE_FORMAT),
        version: z.number().int(),
        /** 12.1 (D74): the medium of the project it was written from; absent is a book's, as every bundle before it was. */
        medium: z.enum(PROJECT_MEDIUMS).optional(),
        /**
         * Per kind directory, the template field keys the bundle's writer
         * knew: an element file clears only these when it leaves one out.
         * Absent (a hand-written manifest): every current template key.
         */
        templateFields: z
            .partialRecord(z.enum(SHIPPED_KINDS.map((k) => k.toLowerCase()) as [string, ...string[]]), z.array(identifier).max(TEMPLATE_FIELDS_PER_KIND_MAX))
            .optional(),
        /** 6.H-a (#91): the directories written for reading only (`materials/`); an import never reads them. */
        exportOnly: z.array(z.enum(EXPORT_ONLY_DIRECTORIES)).max(EXPORT_ONLY_DIRECTORIES.length).optional(),
    })
    .strict();
export type BundleManifest = z.infer<typeof BundleManifest>;

export const BundleBookFrontmatter = z
    .object({
        title: raw(BOOK_TITLE_MAX).min(1),
        logline: raw(BOOK_LOGLINE_MAX).optional(),
        penName: raw(BOOK_PEN_NAME_MAX).optional(),
        genre: raw(BOOK_LABEL_MAX).optional(),
        audience: raw(BOOK_LABEL_MAX).optional(),
        targetLength: z.number().int().min(1).max(BOOK_TARGET_LENGTH_MAX).optional(),
        stage: z.enum(BOOK_STAGES),
    })
    .strict();
export type BundleBookFrontmatter = z.infer<typeof BundleBookFrontmatter>;

/** A value as a file gives it. A map that looks like a condition (12.3) goes to the importer, which refuses a bad one by name. */
const BundleFieldValue = z.union([
    z.string().max(rawStringMax()),
    z.number(),
    z.array(z.string().max(rawListItemMax())).max(LIST_ITEMS_MAX),
    z.custom<Record<string, unknown>>(looksLikeBundleCondition),
]);

export const BundleRelationEntry = z
    .object({
        type: identifier,
        to: slug,
        note: raw(RELATION_NOTE_MAX).optional(),
        /** Phase 3.3 (D24): the relation's fields by key, checked against its type's template by the importer. */
        fields: z
            .record(identifier, BundleFieldValue)
            .refine((f) => Object.keys(f).length <= RELATION_FIELDS_MAX, { message: 'Too many relation fields.' })
            .optional(),
    })
    .strict();

export const BundleElementFrontmatter = z
    .object({
        kind: z.enum(SHIPPED_KINDS),
        name: raw(ELEMENT_NAME_MAX).min(1),
        slug,
        status: z.enum(BIBLE_ELEMENT_STATUSES),
        customLabel: raw(CUSTOM_LABEL_MAX).optional(),
        /** A plot beat's or timeline event's place in its story order (Phase 3.2): its rank, checked by the importer. */
        order: z.string().max(ORDER_RANK_MAX).optional(),
        summary: raw(ELEMENT_SUMMARY_MAX).optional(),
        fields: z
            .record(identifier, BundleFieldValue)
            .refine((f) => Object.keys(f).length <= FIELDS_PER_SAVE_MAX, { message: 'Too many fields.' })
            .optional(),
        relations: z.array(BundleRelationEntry).max(BUNDLE_MAX_RELATIONS).optional(),
    })
    .strict();
export type BundleElementFrontmatter = z.infer<typeof BundleElementFrontmatter>;

// ─── Requests ───────────────────────────────────────────────────────

/** The bundle import's options, from the query string: `?bookDetails=apply` also applies book.md to the book. */
export const BundleImportOptions = z
    .object({
        bookDetails: z.enum(['apply', 'keep']).default('keep'),
    })
    .strict();
export type BundleImportOptions = z.infer<typeof BundleImportOptions>;

export const ConceptNoteInput = z
    .object({
        /** The element's name; derived from the note's first line when absent. */
        name: raw(ELEMENT_NAME_MAX).nullish(),
        /** The element's slug, refused when taken; when absent, the first free slug derived from the name (a note never updates an element). */
        slug: slug.optional(),
        text: raw(CONCEPT_NOTE_MAX).min(1),
    })
    .strict();
export type ConceptNoteInput = z.infer<typeof ConceptNoteInput>;
