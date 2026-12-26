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
 * The most characters the bible's PDF lays out (audit A-58, second round): four million, about 650,000 words. Past it
 * the PDF is refused and the Markdown bundle, which holds far more, is the export (`src/lib/bible/bible-pdf.ts`). It
 * bounds the layout's time; the heap is the page bound's, below.
 */
export const BIBLE_PDF_MAX_LAID_OUT_CHARS = 4_000_000;

/**
 * The most pages the bible's PDF holds (audit A-58, third round): one thousand. PDFKit keeps every page until the
 * document ends, and what a render holds follows its PAGES, not its characters: measured (2026-12-22) at about 100 KB
 * of heap a page of one-character lines and 216 KB a page of dense prose, so a bible of short lines took 2 KB a
 * character where the character bound assumed 21 bytes, and 200 elements of them aborted a 896 MB heap well inside both
 * stored and character bounds. A thousand pages is at most about 216 MB at the peak, one render at a time beside the
 * web tier (`src/lib/bible/build-gate.ts`) and inside the exporter's 384 MB heap; dense prose reaches it near 3.9
 * million characters, so for prose it is about the character bound, and for short lines it is the bound that holds.
 */
export const BIBLE_PDF_MAX_PAGES = 1_000;
