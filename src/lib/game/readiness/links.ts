/**
 * Where a game's checklist item, or one entry of it, is closed (12.9): a `GameReadinessLink` as a URL, through
 * `APP_ROUTES` alone. Client-safe.
 */
import { APP_ROUTES } from '@/lib/app-routes';
import type { GameReadinessLink } from './vocabulary';

/** The Continuity page's own section ids (`src/lib/readiness/links.ts` names the same two). */
const CONTINUITY_SECTION_IDS = { contradictions: 'continuity-contradictions', stale: 'continuity-stale' } as const;

export function gameReadinessHref(workspaceSlug: string, bookId: string, link: GameReadinessLink): string {
    switch (link.to) {
        case 'bible':
            return APP_ROUTES.book(workspaceSlug, bookId);
        case 'element':
            return APP_ROUTES.bibleElement(workspaceSlug, bookId, link.elementId);
        case 'structure':
            return APP_ROUTES.structure(workspaceSlug, bookId);
        case 'continuity':
            return `${APP_ROUTES.continuity(workspaceSlug, bookId)}#${CONTINUITY_SECTION_IDS[link.section]}`;
    }
}
