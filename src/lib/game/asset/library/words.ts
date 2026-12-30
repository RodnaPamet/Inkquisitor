/** What a page may know of the library (Phase 14.6): names and lists, and no code that asks the network. Pure and client-safe. */
export const LIBRARY_KINDS = ['SKY', 'SURFACE', 'MODEL'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];
export const LIBRARY_SIZES = ['1k', '2k', '4k'] as const;
export type LibrarySize = (typeof LIBRARY_SIZES)[number];
export const LIBRARY_WORD_MAX = 60;
/**
 * An id of theirs: letters, digits and underscores, and nothing a path or an address is made with. CAPITALS TOO: many of their
 * models are called so (`ArmChair_01`, `Barrel_01`; their list of models as it was read on 2026-12-30), and an id that took
 * small letters alone left every one of them out of every search without a word.
 */
export const LIBRARY_ID = /^[A-Za-z0-9_]{1,80}$/;
