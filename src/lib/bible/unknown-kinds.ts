/**
 * Entries of a kind this version has no template for (12.2, D74): written by a later release, or by this one before a
 * rollback, and read by a process that does not know their kind. Every reader leaves such an entry out AND says how
 * many it left out, in this one line; never a failed page, never silence.
 *
 * The page's own words are the catalogue's (`common.unknownKinds`, `<UnknownKindsNotice>`); this is the same line for
 * the files written outside a page (the bundle's `book.md`, the PDF). A unit test holds the two equal.
 *
 * Client-safe.
 */
export function unknownKindsLine(count: number): string {
    return `Entries of a kind this version does not know: ${count}`;
}
