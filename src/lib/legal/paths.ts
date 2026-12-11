/**
 * The public pages and their paths (Phase 7.4), alone so that a client component linking to one (the footer, the
 * Exports page's AI-use card) does not bundle the pages' section spec in `documents.ts`.
 */
export const LEGAL_PAGES = ['privacy', 'terms', 'aiUse', 'subProcessors'] as const;
export type LegalPage = (typeof LEGAL_PAGES)[number];

/** Each page's path (public, signed out). */
export const LEGAL_PATHS: Record<LegalPage, string> = {
    privacy: '/privacy',
    terms: '/terms',
    aiUse: '/ai-use',
    subProcessors: '/sub-processors',
};
