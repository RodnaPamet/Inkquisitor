/**
 * The materials' author text as stored (Phase 6.3, D40): sanitised and bounded before every write (the
 * extension then encrypts it), and a stored version read back defensively.
 */
import { decodeMaterialContent, sanitiseMaterialAnswerForStorage, sanitiseMaterialContentForStorage, sanitiseQueryVariantForStorage } from '@/lib/materials/storage';
import { MATERIAL_ANSWER_MAX_CHARS, MATERIAL_ITEMS_MAX, QUERY_AGENT_NAME_MAX_CHARS, type MaterialItem } from '@/lib/materials/vocabulary';

describe('answers', () => {
    it('a list answer is one plain item a line, blank lines dropped; any other keeps its paragraphs', () => {
        expect(sanitiseMaterialAnswerForStorage('The Lantern Fair\r\n\n <b>Salt</b> and Iron \n', true)).toBe('The Lantern Fair\nSalt and Iron');
        const block = sanitiseMaterialAnswerForStorage('First <script>x()</script>paragraph.\n\nSecond one.', false);
        expect(block).not.toMatch(/script|<|>/);
        expect(block).toContain('Second one.');
        expect(sanitiseMaterialAnswerForStorage('w'.repeat(MATERIAL_ANSWER_MAX_CHARS + 50), false)).toHaveLength(MATERIAL_ANSWER_MAX_CHARS);
    });
});

describe('versions', () => {
    const items: MaterialItem[] = [
        { id: 's1', text: 'Wren <b>holds</b> the line.', sources: [{ type: 'ANSWER', id: 'ans1' }], author: false, para: true },
        { id: 's2', text: 'Mine.', sources: [{ type: 'FACT', id: 'f1' }], author: true, para: true },
    ];

    it('stores plain text, drops the first paragraph break, and strips an author item’s sources', () => {
        const stored = sanitiseMaterialContentForStorage('LOGLINE', items);
        expect(decodeMaterialContent('LOGLINE', stored)).toEqual([
            { id: 's1', text: 'Wren holds the line.', sources: [{ type: 'ANSWER', id: 'ans1' }], author: false, para: false },
            { id: 's2', text: 'Mine.', sources: [], author: true, para: true },
        ]);
    });

    it('refuses a bad id, a repeated id, an unknown source type and a hostile source id', () => {
        const hostile = [
            { id: '../x', text: 'a', sources: [], author: false, para: false },
            { id: 's1', text: 'b', sources: [{ type: 'ANSWER', id: 'ok' }, { type: 'URL', id: 'x' }, { type: 'FACT', id: '<script>' }, { type: 'BOOK', id: 'secret' }, { type: 'BOOK', id: 'title' }], author: false, para: false },
            { id: 's1', text: 'c', sources: [], author: false, para: false },
        ] as unknown as MaterialItem[];
        expect(decodeMaterialContent('LOGLINE', sanitiseMaterialContentForStorage('LOGLINE', hostile))).toEqual([
            { id: 's1', text: 'b', sources: [{ type: 'ANSWER', id: 'ok' }, { type: 'BOOK', id: 'title' }], author: false, para: false },
        ]);
    });

    it('holds at most the material’s items, and reads a malformed stored value as none', () => {
        const many = Array.from({ length: MATERIAL_ITEMS_MAX.LOGLINE + 3 }, (_, i) => ({ id: `s${i + 1}`, text: 'x', sources: [], author: true, para: false }));
        expect(decodeMaterialContent('LOGLINE', sanitiseMaterialContentForStorage('LOGLINE', many))).toHaveLength(MATERIAL_ITEMS_MAX.LOGLINE);
        expect(decodeMaterialContent('LOGLINE', 'not json')).toEqual([]);
        expect(decodeMaterialContent('LOGLINE', '{"items":7}')).toEqual([]);
    });
});

describe('query letter variants', () => {
    it('the agent name is one plain line, the personal line keeps paragraphs, both bounded', () => {
        const v = sanitiseQueryVariantForStorage({ agentName: `Ms <i>Ada</i>\nLark${'x'.repeat(200)}`, personalLine: 'I loved your talk.\n\nIt <script>y()</script>stayed.' });
        expect(v.agentName).not.toMatch(/[<>\n]/);
        expect(v.agentName.length).toBeLessThanOrEqual(QUERY_AGENT_NAME_MAX_CHARS);
        expect(v.personalLine).not.toMatch(/script|</);
        expect(v.personalLine).toContain('\n');
    });
});
