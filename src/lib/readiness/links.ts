/**
 * Where a readiness item, or one entry of it, is closed (Phase 6.1, D38): a `ReadinessLink` as a URL, built from
 * `APP_ROUTES` (never a literal path). Client-safe.
 */
import { APP_ROUTES } from '@/lib/app-routes';
import { mapKindSlug } from '@/lib/canvas/map-kinds';
import { materialSlug } from '@/lib/materials/vocabulary';
import type { ReadinessLink } from './vocabulary';

/** The anchor of the book-details form on the Readiness page. */
export const BOOK_DETAILS_ANCHOR = 'readiness-book-details';

const CONTINUITY_SECTION_IDS = {
    contradictions: 'continuity-contradictions',
    draft: 'continuity-draft',
    threads: 'continuity-threads',
    stale: 'continuity-stale',
} as const;

export function readinessHref(workspaceSlug: string, bookId: string, link: ReadinessLink): string {
    switch (link.to) {
        case 'bookDetails':
            return `${APP_ROUTES.readiness(workspaceSlug, bookId)}#${BOOK_DETAILS_ANCHOR}`;
        case 'book':
            return APP_ROUTES.book(workspaceSlug, bookId);
        case 'element':
            return APP_ROUTES.bibleElement(workspaceSlug, bookId, link.elementId);
        case 'plotMap':
            return APP_ROUTES.storyMap(workspaceSlug, bookId, mapKindSlug('PLOT'));
        case 'manuscript':
            return APP_ROUTES.manuscript(workspaceSlug, bookId);
        case 'scene':
            return APP_ROUTES.scene(workspaceSlug, bookId, link.sceneId);
        case 'sceneCard':
            return APP_ROUTES.sceneCard(workspaceSlug, bookId, link.sceneId);
        case 'continuity':
            return `${APP_ROUTES.continuity(workspaceSlug, bookId)}#${CONTINUITY_SECTION_IDS[link.section]}`;
        case 'material':
            // The Materials page's card of that material (the author bio's card is on it too).
            return `${APP_ROUTES.materials(workspaceSlug, bookId)}#${link.material === 'AUTHOR_BIO' ? 'material-bio' : `material-${materialSlug(link.material)}`}`;
    }
}
