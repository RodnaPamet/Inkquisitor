/**
 * The freeform layer's words, read two ways. The share link lists sticky notes and loose text alone
 * (`freeformRecordText`, D46 answer 3); the research egress index reads every shape's name, label and text
 * (`freeformIndexTexts`, D9; A-30's residual), so a brief quoting a frame's title or an arrow's label is refused as
 * one quoting a sticky note is.
 */
import { freeformIndexTexts, freeformNoteTexts, freeformRecordText } from '@/lib/canvas/freeform-text';

const doc = (...paragraphs: string[][]) => ({
    type: 'doc',
    content: paragraphs.map((runs) => ({ type: 'paragraph', content: runs.map((text, i) => ({ type: 'text', text, ...(i % 2 === 1 ? { marks: [{ type: 'bold' }] } : {}) })) })),
});

const FRAME = { id: 'shape:f', typeName: 'shape', type: 'frame', props: { w: 400, h: 300, name: 'Smugglers tunnel beneath the abbey' } };
const ARROW = { id: 'shape:a', typeName: 'shape', type: 'arrow', props: { text: 'bribes the harbourmaster', labelColor: 'black', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } } };
const GEO = { id: 'shape:g', typeName: 'shape', type: 'geo', props: { geo: 'rectangle', richText: doc(['The vault ', 'opens', ' at dawn']) } };
const NOTE = { id: 'shape:n', typeName: 'shape', type: 'note', props: { richText: doc(['Remember the drum'], ['and the treaty']) } };
const LEGACY_NOTE = { id: 'shape:l', typeName: 'shape', type: 'note', props: { text: 'The falconer hides it' } };
const BINDING = { id: 'binding:b', typeName: 'binding', type: 'arrow', props: { terminal: 'start' } };

describe('freeformIndexTexts (the research egress index)', () => {
    it('reads a frame’s title, an arrow’s label and a geo shape’s label, besides a sticky note’s words', () => {
        expect(freeformIndexTexts(FRAME)).toEqual(['Smugglers tunnel beneath the abbey']);
        expect(freeformIndexTexts(ARROW)).toEqual(['bribes the harbourmaster']);
        // A bold run is not a break: the paragraph reads as one line, so a quotation across it is still whole.
        expect(freeformIndexTexts(GEO)).toEqual(['The vault opens at dawn']);
        expect(freeformIndexTexts(NOTE)).toEqual(['Remember the drum\nand the treaty']);
        expect(freeformIndexTexts(LEGACY_NOTE)).toEqual(['The falconer hides it']);
    });

    it('reads nothing of a binding, a shape with no text, or a record that is not one', () => {
        expect(freeformIndexTexts(BINDING)).toEqual([]);
        expect(freeformIndexTexts({ id: 'shape:d', typeName: 'shape', type: 'draw', props: { segments: [] } })).toEqual([]);
        expect(freeformIndexTexts({ id: 'shape:e', typeName: 'shape', type: 'frame', props: { name: '   ' } })).toEqual([]);
        expect(freeformIndexTexts({ id: 'shape:x', typeName: 'shape', type: 'note' })).toEqual([]);
    });
});

describe('freeformRecordText (the share link) is unchanged', () => {
    it('reads sticky notes and loose text alone: never a frame’s title or an arrow’s label', () => {
        expect(freeformRecordText(FRAME)).toBe('');
        expect(freeformRecordText(ARROW)).toBe('');
        expect(freeformRecordText(GEO)).toBe('');
        expect(freeformRecordText(NOTE)).toBe('Remember the drum\nand the treaty');
        expect(freeformNoteTexts([FRAME, ARROW, NOTE, LEGACY_NOTE], 10)).toEqual({ notes: ['Remember the drum\nand the treaty', 'The falconer hides it'], truncated: false });
    });
});
