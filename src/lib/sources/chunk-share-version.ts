/**
 * The version of the pricing that computes a source chunk's share of its extraction request (A-43 and its review).
 *
 * A share (`SourceChunk.requestBytes` / `requestChars`, `chunkShareMeter` in `cost.ts`) is stored once, at upload, and
 * a dispatch prices the source from it. It is a derivative of CODE: the fence's markup around the heading block, how
 * the passage is laid out as blocks (`extractBlocks`), how 2.1's neutraliser rewrites the text and how the request's
 * body escapes it. A share stored under one version of that code is no measure under another, and the job checks each
 * chunk over its real blocks, so a stale, understated share would have the author confirm less than the job needs and
 * stop the source BUDGET on every resume. So every share names this version (`requestShareVersion`), and a dispatch
 * prices a chunk whose share names another from its text.
 *
 * `tests/unit/sources/chunk-share-version.test.ts` hashes the files that compute a share and fails when they change
 * while this stays put: bump it by one and record the new hash there. A bump costs one thing: the next dispatch of
 * each source still waiting prices its pending chunks from their text, outside its transaction, and STORES the new
 * shares under this version (`refreshStaleShares` in `source-library.ts`; a chunk the dispatch's own transaction still
 * had to price is stored after that transaction settles), so it is paid once a chunk, never again at a later dispatch,
 * a refused one included. Only a share missing or of an OLDER version is ever stored over: a share of a later version
 * is a later release's (a rollback, or two releases side by side during a deploy), which this one prices from text for
 * its own estimate at each dispatch and never writes over, so the two never flip-flop.
 */
export const CHUNK_SHARE_VERSION = 6;
