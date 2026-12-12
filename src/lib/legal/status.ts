/**
 * WHETHER THE PUBLIC PAGES ARE STILL DRAFTS (Phase 7.4). The privacy policy, the terms, the sub-processor list and the
 * AI-use statement were written by the product's own team from the code and the owner's facts, and have not been
 * reviewed by counsel. While this is true every one of them says so at its top ("Draft — pending legal review"), and
 * the launch checklist's `public-pages` gate refuses (`LEGAL_PAGES_DRAFT`) whatever its record says.
 *
 * The OWNER sets it to false, in a reviewed pull request, once counsel has reviewed the four pages; nothing else
 * changes it, and no environment variable can (a launch must not turn on a claim the repository does not make).
 */
export const LEGAL_PAGES_DRAFT: boolean = true;

/** The dated version each page names (`Last updated`); bump it with every change to a page's words. */
export const LEGAL_PAGES_UPDATED = '2026-12-12';
