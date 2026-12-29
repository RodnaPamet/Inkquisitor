/**
 * What a request for a game's spec may ask (12.4), apart from the schema, so the Exports page's form does not bring the
 * templates and the schema with it. Client-safe and pure.
 */

/** `DATA_ONLY` leaves the design prose out (the default: the file lands in Git and others read it). */
export const SPEC_DETAILS = ['DATA_ONLY', 'WITH_DESIGN_TEXT'] as const;
export type SpecDetail = (typeof SPEC_DETAILS)[number];

/** A language code as the file writes it: `en`, `en-GB`, `pt-BR`. */
export const SPEC_LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
export const SPEC_LANGUAGE_MAX = 35;
