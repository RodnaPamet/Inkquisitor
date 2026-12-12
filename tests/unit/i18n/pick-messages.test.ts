/**
 * The catalogue cut a `<ClientMessages>` passes, and the merge that lays it over the enclosing layouts' (issue #120).
 */
import { mergeMessages, pickMessages, type MessageTree } from '@/lib/i18n/pick-messages';
import en from '../../../messages/en.json';

const catalogue: MessageTree = {
    common: { save: 'Save', ui: { close: 'Close' } },
    bible: { board: { title: 'Board' }, stage: { draft: 'Draft' }, errors: { x: 'X' } },
    legal: { privacy: { title: 'Privacy' } },
};

describe('pickMessages', () => {
    it('keeps the named subtrees and the objects above them, nothing else', () => {
        expect(pickMessages(catalogue, ['bible.board', 'common'])).toEqual({
            bible: { board: { title: 'Board' } },
            common: { save: 'Save', ui: { close: 'Close' } },
        });
    });

    it('combines two paths under one namespace', () => {
        expect(pickMessages(catalogue, ['bible.board', 'bible.stage'])).toEqual({ bible: { board: { title: 'Board' }, stage: { draft: 'Draft' } } });
    });

    it('leaves out a path the catalogue does not hold, and never changes the catalogue', () => {
        const before = JSON.stringify(catalogue);
        expect(pickMessages(catalogue, ['bible.nothing', 'nothing', 'bible.board.title.deeper'])).toEqual({});
        pickMessages(catalogue, ['bible.board', 'bible.stage']);
        expect(JSON.stringify(catalogue)).toBe(before);
    });

    it('cuts the real catalogue to a small fraction for a typical page', () => {
        const whole = JSON.stringify(en).length;
        const login = JSON.stringify(pickMessages(en as MessageTree, ['auth'])).length;
        expect(login).toBeLessThan(whole / 20);
    });
});

describe('mergeMessages', () => {
    it('lays a page’s cut over its layout’s, object by object', () => {
        const layout = pickMessages(catalogue, ['bible.board', 'common']);
        const page = pickMessages(catalogue, ['bible.stage']);
        expect(mergeMessages(layout, page)).toEqual({
            common: { save: 'Save', ui: { close: 'Close' } },
            bible: { board: { title: 'Board' }, stage: { draft: 'Draft' } },
        });
        // Neither input is changed.
        expect(layout).toEqual(pickMessages(catalogue, ['bible.board', 'common']));
        expect(page).toEqual({ bible: { stage: { draft: 'Draft' } } });
    });

    it('lets the page’s string win where both hold one', () => {
        expect(mergeMessages({ a: { b: 'old' } }, { a: { b: 'new' } })).toEqual({ a: { b: 'new' } });
    });
});
