/**
 * THE EDIT RULE (Phase 6.3, D40): an edited sentence becomes the author's own and drops its citation; an
 * untouched one keeps its id, its sources and whose it is; ids are stable, so a version diffs by them.
 */
import { applyEdit, draftIds, sameItemText } from '@/lib/materials/edit';
import { MATERIAL_ITEM_MAX_CHARS, MATERIAL_ITEMS_MAX, type MaterialItem } from '@/lib/materials/vocabulary';

const BASE: MaterialItem[] = [
    { id: 's1', text: 'Wren Holt must keep her village above water.', sources: [{ type: 'ANSWER', id: 'ans1' }], author: false, para: false },
    { id: 's2', text: 'The weir is failing.', sources: [{ type: 'FACT', id: 'fact1' }], author: false, para: false },
    { id: 's3', text: 'One winter decides it.', sources: [{ type: 'ANSWER', id: 'ans2' }], author: false, para: true },
];

describe('applyEdit', () => {
    it('keeps an untouched sentence whole — id, sources, whose it is — even with its whitespace changed', () => {
        const r = applyEdit('LOGLINE', BASE, [{ id: 's1', text: '  Wren Holt must keep   her village above water. ' }, { id: 's2', text: 'The weir is failing.' }, { id: 's3', text: 'One winter decides it.', para: true }]);
        expect(r).toMatchObject({ ok: true, unchanged: true, kept: 3, changed: 0, added: 0, removed: 0 });
        if (r.ok) expect(r.items).toEqual(BASE);
    });

    it('an edited sentence keeps its id, drops its citation and becomes the author’s own; the others keep theirs', () => {
        const r = applyEdit('LOGLINE', BASE, [{ id: 's1', text: 'Wren Holt must keep Holme above water.' }, { id: 's2', text: 'The weir is failing.' }, { id: 's3', text: 'One winter decides it.', para: true }]);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.items[0]).toEqual({ id: 's1', text: 'Wren Holt must keep Holme above water.', sources: [], author: true, para: false });
        expect(r.items.slice(1)).toEqual(BASE.slice(1));
        expect(r).toMatchObject({ unchanged: false, kept: 2, changed: 1 });
    });

    it('an added sentence is the author’s, with an id above every id the base holds; a removed one is counted', () => {
        const r = applyEdit('LOGLINE', BASE, [{ id: 's3', text: 'One winter decides it.' }, { text: 'She has no boat.' }, { text: 'Nor does anyone.', para: true }]);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.items.map((i) => [i.id, i.author, i.para])).toEqual([
            ['s3', false, false],
            ['s4', true, false],
            ['s5', true, true],
        ]);
        expect(r).toMatchObject({ added: 2, removed: 2, unchanged: false });
    });

    it('a change of order alone, or of a paragraph break alone, is a new version but not a changed sentence', () => {
        const reordered = applyEdit('LOGLINE', BASE, [BASE[1], BASE[0], BASE[2]]);
        expect(reordered).toMatchObject({ ok: true, unchanged: false, changed: 0, kept: 3 });
        const rebroken = applyEdit('LOGLINE', BASE, [BASE[0], { ...BASE[1], para: true }, BASE[2]]);
        expect(rebroken).toMatchObject({ ok: true, unchanged: false, changed: 0 });
        if (rebroken.ok) expect(rebroken.items[1].sources).toEqual(BASE[1].sources);
    });

    it('refuses an unknown id, an id twice, an empty or over-long item, too many items, and nothing at all', () => {
        expect(applyEdit('LOGLINE', BASE, [{ id: 's9', text: 'x' }])).toEqual({ ok: false, reason: 'ITEM_UNKNOWN', index: 0 });
        expect(applyEdit('LOGLINE', BASE, [BASE[0], BASE[0]])).toEqual({ ok: false, reason: 'ITEM_DUPLICATE', index: 1 });
        expect(applyEdit('LOGLINE', BASE, [{ id: 's1', text: '<b></b> ' }])).toEqual({ ok: false, reason: 'ITEM_INVALID', index: 0 });
        expect(applyEdit('LOGLINE', BASE, [{ text: 'x'.repeat(MATERIAL_ITEM_MAX_CHARS + 1) }])).toEqual({ ok: false, reason: 'ITEM_INVALID', index: 0 });
        expect(applyEdit('LOGLINE', BASE, Array.from({ length: MATERIAL_ITEMS_MAX.LOGLINE + 1 }, () => ({ text: 'x' })))).toEqual({ ok: false, reason: 'TOO_MANY_ITEMS' });
        expect(applyEdit('LOGLINE', BASE, [])).toEqual({ ok: false, reason: 'EDIT_EMPTY' });
    });

    it('sanitises the author’s text (markup is never stored)', () => {
        const r = applyEdit('LOGLINE', BASE, [{ id: 's1', text: 'Wren <script>alert(1)</script>holds the <b>line</b>.' }]);
        expect(r.ok && r.items[0].text).toBe('Wren holds the line.');
    });
});

describe('ids', () => {
    it('a draft numbers its items s1, s2, … and sameItemText ignores whitespace only', () => {
        expect(draftIds([{ a: 1 }, { a: 2 }]).map((x) => x.id)).toEqual(['s1', 's2']);
        expect(sameItemText('a  b', ' a b ')).toBe(true);
        expect(sameItemText('a b', 'a b.')).toBe(false);
    });
});
