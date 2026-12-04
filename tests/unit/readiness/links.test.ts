/**
 * Where each readiness item and entry is closed (Phase 6.1, D38): a link descriptor as a URL, from `APP_ROUTES`.
 */
import { APP_ROUTES } from '@/lib/app-routes';
import { BOOK_DETAILS_ANCHOR, readinessHref } from '@/lib/readiness/links';
import type { ReadinessLink } from '@/lib/readiness/vocabulary';

describe('readinessHref', () => {
    it.each<[ReadinessLink, string]>([
        [{ to: 'bookDetails' }, `${APP_ROUTES.readiness('ws', 'b1')}#${BOOK_DETAILS_ANCHOR}`],
        [{ to: 'book' }, APP_ROUTES.book('ws', 'b1')],
        [{ to: 'element', elementId: 'e1' }, APP_ROUTES.bibleElement('ws', 'b1', 'e1')],
        [{ to: 'plotMap' }, APP_ROUTES.storyMap('ws', 'b1', 'plot')],
        [{ to: 'manuscript' }, APP_ROUTES.manuscript('ws', 'b1')],
        [{ to: 'scene', sceneId: 's1' }, APP_ROUTES.scene('ws', 'b1', 's1')],
        [{ to: 'sceneCard', sceneId: 's1' }, APP_ROUTES.sceneCard('ws', 'b1', 's1')],
        [{ to: 'continuity', section: 'threads' }, `${APP_ROUTES.continuity('ws', 'b1')}#continuity-threads`],
        [{ to: 'continuity', section: 'stale' }, `${APP_ROUTES.continuity('ws', 'b1')}#continuity-stale`],
    ])('%o', (link, href) => {
        expect(readinessHref('ws', 'b1', link)).toBe(href);
    });

    it('the readiness page lives under the book', () => {
        expect(APP_ROUTES.readiness('my ws', 'b/1')).toBe('/w/my%20ws/books/b%2F1/readiness');
    });
});
