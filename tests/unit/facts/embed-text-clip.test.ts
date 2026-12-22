/**
 * A row's embedded text is cut at `EMBED_TEXT_MAX_CHARS` code units, never through a surrogate pair (audit A-70): a cut
 * through an emoji left a lone high surrogate, which JSON writes as an escape TEI's parser refuses, and the refusal
 * failed every task sharing the batch.
 */
import { clipEmbedText, EMBED_TEXT_MAX_CHARS } from '@/app-layer/usecases/fact-layer-dispatch';

describe('clipEmbedText', () => {
    it('leaves a text within the bound as it is', () => {
        const text = 'Wren 😀'.repeat(10);
        expect(clipEmbedText(text)).toBe(text);
    });

    it('cuts a long text at the bound', () => {
        const text = 'a'.repeat(EMBED_TEXT_MAX_CHARS + 50);
        expect(clipEmbedText(text)).toBe('a'.repeat(EMBED_TEXT_MAX_CHARS));
    });

    it('drops the high half of a pair the bound would split, so the text stays well-formed', () => {
        const text = `${'a'.repeat(EMBED_TEXT_MAX_CHARS - 1)}😀 and more`;
        expect(text.slice(0, EMBED_TEXT_MAX_CHARS).isWellFormed()).toBe(false);
        const clipped = clipEmbedText(text);
        expect(clipped).toBe('a'.repeat(EMBED_TEXT_MAX_CHARS - 1));
        expect(clipped.isWellFormed()).toBe(true);
    });

    it('keeps a whole pair that ends exactly at the bound', () => {
        const text = `${'a'.repeat(EMBED_TEXT_MAX_CHARS - 2)}😀 and more`;
        expect(clipEmbedText(text)).toBe(`${'a'.repeat(EMBED_TEXT_MAX_CHARS - 2)}😀`);
    });
});
