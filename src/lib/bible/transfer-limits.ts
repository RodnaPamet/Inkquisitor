/**
 * The bible import's upload bounds (Phase 1.3), client-safe so the import
 * modal can refuse an over-large file before sending it. The server enforces
 * the same numbers (`src/app-layer/schemas/bible-transfer.ts`, the routes'
 * bounded body readers); the browser's check only saves a wasted upload.
 */

/** The largest bundle upload (the zip as sent): 20 MiB. */
export const BUNDLE_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

/** The most text a concept note may hold, once sanitised: 50,000 characters. */
export const CONCEPT_NOTE_MAX = 50_000;

/**
 * The largest concept-note FILE the modal will read (Phase 1.H, #27): the raw
 * text bound (four times the stored one) at up to four UTF-8 bytes a
 * character. Checked on `File.size` before the file is read, so a huge file
 * is refused without being loaded; the text's own bound is checked after.
 */
export const CONCEPT_NOTE_FILE_MAX_BYTES = CONCEPT_NOTE_MAX * 4 * 4;

/**
 * The most characters the bible's PDF lays out (audit A-58, second round): four million, about 650,000 words. PDFKit
 * keeps every page until the document ends, about 21 bytes of live heap a character laid out (85 MB at four million,
 * with garbage about 145 MB at its peak, measured), so one render at the bound fits beside the rest of the web tier
 * (one bible build at a time, `src/lib/bible/build-gate.ts`) and inside the exporter's 384 MB heap. Past it the PDF is
 * refused and the Markdown bundle, which holds far more, is the export (`src/lib/bible/bible-pdf.ts`).
 */
export const BIBLE_PDF_MAX_LAID_OUT_CHARS = 4_000_000;
