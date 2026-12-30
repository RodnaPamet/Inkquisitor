/** What a page may know of the library (Phase 14.6): names and lists, and no code that asks the network. Pure and client-safe. */
export const LIBRARY_KINDS = ['SKY', 'SURFACE', 'MODEL'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];
export const LIBRARY_SIZES = ['1k', '2k', '4k'] as const;
export type LibrarySize = (typeof LIBRARY_SIZES)[number];
export const LIBRARY_WORD_MAX = 60;
export const LIBRARY_ID = /^[a-z0-9_]{1,80}$/;
