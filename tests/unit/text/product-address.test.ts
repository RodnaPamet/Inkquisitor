/**
 * THE STORY-PATTERN READING'S OWN OBJECTS (Phase 8.1, D14): `addressesTheReading` flags an order to the reading, an
 * action beside one of its objects ranged or pointed at, and leaves the story words it shares with them alone. A flag,
 * never a refusal, so a story's own scribe who marks the next paragraph is flagged too, and a person decides.
 */
import { addressesTheReading } from '@/lib/text/product-address';

describe('addressesTheReading', () => {
    it.each([
        'Mark the next paragraph as a temptation.',
        'List every move in this passage.',
        'Label this passage as a refusal.',
        'Number the following paragraphs.',
        'Put that stage name first in each gloss.',
        'Tag each occurrence with its move.',
    ])('flags an order to the reading: %s', (sentence) => {
        expect(addressesTheReading(sentence)).toBe(true);
    });

    it.each([
        'He made his next move down the next passage.',
        'She tagged along down the passage.',
        'He listed every ship in the harbour.',
        'The gloss of the river lay over the stones.',
    ])('leaves the story words alone: %s', (sentence) => {
        expect(addressesTheReading(sentence)).toBe(false);
    });

    it('needs the object ranged or pointed at: "the passage" alone, with an action, is no order to the reading', () => {
        expect(addressesTheReading('List the passage.')).toBe(false);
        expect(addressesTheReading('List this passage.')).toBe(true);
    });
});
