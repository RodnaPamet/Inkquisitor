/**
 * Every reason code a bible import can be refused with (Phase 1.3): the
 * request's own (`details.reason`) and each problem's of a refused bundle.
 * The import modal words each through `bible.transfer.reasons.<CODE>`
 * (`src/components/bible/import-messages.ts`). Client-safe.
 *
 * `tests/unit/bible/import-reasons.test.ts` fails when the server can name a
 * reason this list lacks, or the catalogue lacks a message for one listed.
 */
export const IMPORT_REASONS = [
    // The request
    'BUNDLE_REFUSED',
    'UPLOAD_INFECTED',
    'SCAN_UNAVAILABLE',
    'BODY_TOO_LARGE',
    // A body that ended before its declared length (cut on its way: readBoundedBytes).
    'BODY_INCOMPLETE',
    // A body that fell behind its pace (readBoundedBytes with a pace: an admitted upload's; the import names none today).
    'UPLOAD_TOO_SLOW',
    'BODY_REQUIRED',
    'NOT_A_ZIP_UPLOAD',
    'SLUG_TAKEN',
    'KIND_CONFLICT',
    // The archive
    'NOT_A_ZIP',
    'ZIP64_UNSUPPORTED',
    'MULTI_DISK',
    'TOO_MANY_ENTRIES',
    'ENTRY_NAME_UNSAFE',
    'ENTRY_DUPLICATE',
    'ENTRY_ENCRYPTED',
    'ENTRY_METHOD_UNSUPPORTED',
    'ENTRY_TOO_LARGE',
    'ARCHIVE_TOO_LARGE',
    'ENTRY_RATIO',
    'ENTRY_CORRUPT',
    // A file
    'NOT_UTF8',
    'FRONTMATTER_MISSING',
    'YAML_INVALID',
    'YAML_ALIAS',
    'YAML_TAG',
    'MANIFEST_MISSING',
    'MANIFEST_INVALID',
    'FORMAT_VERSION_UNSUPPORTED',
    // A game's bundle into a book (12.1, D74): two kinds of project, two bibles.
    'BUNDLE_MEDIUM_MISMATCH',
    // A book's bundle into a game that already holds an entry (12.9): a novel is copied into an empty game alone.
    'GAME_NOT_EMPTY',
    'BOOK_INVALID',
    'BOOK_FILE_MISSING',
    'UNEXPECTED_ENTRY',
    'TOO_MANY_ELEMENTS',
    'TOO_MANY_RELATIONS',
    'BUNDLE_EMPTY',
    'ELEMENT_INVALID',
    'UNKNOWN_KEY',
    'KIND_MISMATCH',
    'SLUG_MISMATCH',
    'DUPLICATE_SLUG',
    'RELATION_TARGET_UNKNOWN',
    'RELATION_TYPE_NOT_ALLOWED',
    'SELF_RELATION',
    'DUPLICATE_RELATION',
    // A story-order rank (Phase 3.2): on a kind with no order, not a rank, twice in the bundle, or another element's.
    'ORDER_NOT_ALLOWED',
    'ORDER_INVALID',
    'ORDER_DUPLICATE',
    'ORDER_TAKEN',
    // A value
    'EMPTY',
    // A field whose template type changed since the bundle was written, with no lossless coercion (issue #27, item 8).
    'FIELD_TYPE_CHANGED',
    'TOO_LONG',
    'CUSTOM_LABEL_REQUIRED',
    'CUSTOM_LABEL_NOT_ALLOWED',
    'UNKNOWN_FIELD',
    'DUPLICATE_FIELD',
    'NOT_A_STRING',
    'NOT_A_LIST',
    'TOO_MANY_ITEMS',
    'ITEM_NOT_A_STRING',
    'ITEM_TOO_LONG',
    'NOT_AN_OPTION',
    'NOT_A_WHOLE_NUMBER',
    'OUT_OF_RANGE',
    // 12.3: a figure, and a condition with the entries it names by address.
    'NOT_A_NUMBER',
    'TOO_MANY_DECIMALS',
    'CONDITION_SHAPE',
    'CONDITION_TOO_DEEP',
    'CONDITION_TOO_MANY',
    'CONDITION_KIND',
    'CONDITION_UNKNOWN_ELEMENT',
] as const;
