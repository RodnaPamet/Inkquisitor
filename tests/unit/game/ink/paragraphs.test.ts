/**
 * What a game's script records of a scene (12.9; owner, 2026-12-30): the paragraphs as before, and the id of a mention that
 * opens one with a colon after it. The export's other readers of a scene are left as they were: without the option a
 * mention is no run of its own, so a DOCX or an EPUB of a manuscript is the same, byte for byte.
 */
import { parseScriptPayload, serialiseScriptPayload } from '@/lib/export/snapshot';
import { scriptScene } from '@/lib/game/ink/paragraphs';
import type { GameScript } from '@/lib/game/ink/script';
import { sceneBlocks } from '@/lib/manuscript/scene-blocks';

const MARA = 'ckchr00000000000000000001';
const HTML = `<p><span data-mention="${MARA}">@Mara</span>: Open up.</p><p>Nobody came.</p>`;

describe('sceneBlocks', () => {
    it('without the option, a mention is its words in the paragraph’s one run, as it always was', () => {
        expect(sceneBlocks(HTML)[0].runs).toEqual([{ text: '@Mara: Open up.', bold: false, italic: false, underline: false, strike: false }]);
    });

    it('with it, a mention is a run of its own carrying its id', () => {
        expect(sceneBlocks(HTML, { mentions: true })[0].runs).toEqual([
            { text: '@Mara', bold: false, italic: false, underline: false, strike: false, mention: MARA },
            { text: ': Open up.', bold: false, italic: false, underline: false, strike: false },
        ]);
    });
});

describe('a recorded script', () => {
    const scene = scriptScene('ckscn00000000000000000001', ['ckbeat0000000000000000001'], HTML)!;
    const script = (scenes: GameScript['scenes']): GameScript => ({ v: 1, game: { v: 1, bookId: 'ckbook0000000000000000001', title: 'T', entries: [], links: [], unknown: 0 }, scenes });

    it('keeps the mention that opens a paragraph through its serialisation', () => {
        expect(scene).toEqual({ id: 'ckscn00000000000000000001', beatIds: ['ckbeat0000000000000000001'], paragraphs: ['@Mara: Open up.', 'Nobody came.'], openingMentions: [MARA, null] });
        expect(parseScriptPayload(serialiseScriptPayload(script([scene]))).scenes).toEqual([scene]);
    });

    it('reads a version recorded before, with no list, as having none; and refuses a list that is not one a paragraph', () => {
        const before = { id: 's', beatIds: [], paragraphs: ['A.'] };
        expect(parseScriptPayload(serialiseScriptPayload(script([before]))).scenes).toEqual([before]);
        expect(serialiseScriptPayload(script([before]))).not.toContain('openingMentions');
        for (const openingMentions of [[MARA, null, null], [7], 'x']) {
            const stored = JSON.stringify({ ...JSON.parse(serialiseScriptPayload(script([before]))), scenes: [{ ...before, openingMentions }] });
            expect(() => parseScriptPayload(stored)).toThrow();
        }
    });
});
