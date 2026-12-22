/**
 * The query egress check (Phase 2.6, decision D9): a search query or a fetch
 * URL that quotes the book's stored text is refused; a topic, a single name,
 * or another page of a site the bible cites is not.
 */
import { domainToASCII } from 'node:url';
import { buildBookTextIndex, outgoingTextRefusal, revealedForm, SHINGLE_WORDS, toolUseRefusal } from '@/lib/research/query-egress';

const BOOK = buildBookTextIndex([
    'Wren Ashdown',
    'A royal falconer who keeps the queen’s gyrfalcons in the old stone mews.',
    'Sources: https://en.wikipedia.example/wiki/Falconry — consulted',
]);

describe('outgoingTextRefusal', () => {
    it.each([
        ['a topic in plain words', 'medieval falconry hawk training methods'],
        ['a single name the brief may give', 'Wren falconer'],
        ['common words in common with the book', 'who keeps the hawks in a medieval castle'],
        ['another page of a site the bible cites', 'https://en.wikipedia.example/wiki/Hawking_(hunting)'],
    ])('lets %s leave', (_label, text) => {
        expect(outgoingTextRefusal(text, BOOK)).toBeNull();
    });

    it.each([
        ['a run of the stored text', 'keeps the queen’s gyrfalcons in the old stone mews history'],
        ['the same words with other quotes, case and spacing', 'KEEPS THE QUEEN\'S   GYRFALCONS'],
        ['the stored text inside a URL path', 'https://example.org/search/queens-gyrfalcons-in-the-old-stone-mews'],
        ['the stored text in a URL query, percent-encoded', 'https://example.org/s?q=queen%E2%80%99s%20gyrfalcons%20in%20the%20old'],
    ])('refuses %s', (_label, text) => {
        expect(outgoingTextRefusal(text, BOOK)).toBe('QUOTES_BOOK_TEXT');
    });

    it.each([
        ['spelt in a subdomain', 'https://queens-gyrfalcons-in-the-old-stone-mews.example.org/'],
        ['spelt across subdomain labels', 'https://queens.gyrfalcons.in.the.old.example.org/index.html'],
        ['in a brief URL’s host with an innocent path', 'https://royal-falconer-who-keeps.example.net/about'],
    ])('refuses the stored text %s: a host is sent to the resolver and the site too', (_label, text) => {
        expect(outgoingTextRefusal(text, BOOK)).toBe('QUOTES_BOOK_TEXT');
        expect(toolUseRefusal({ tool: 'web_fetch', input: { url: text } }, BOOK)).toBe('QUOTES_BOOK_TEXT');
    });

    it.each([
        ['a stray malformed escape beside %20-spelt words', 'https://example.org/s?q=queen%E2%80%99s%20gyrfalcons%20in%20the%20old&x=%zz'],
        ['a lone truncated escape in a query', 'queen%27s%20gyrfalcons%20in%20the%20old%E2'],
        ['a double-encoded quotation', 'https://example.org/s?q=queens%2520gyrfalcons%2520in%2520the%2520old'],
    ])('refuses %s: one bad escape does not stop the rest being decoded', (_label, text) => {
        expect(outgoingTextRefusal(text, BOOK)).toBe('QUOTES_BOOK_TEXT');
    });

    it('refuses a secret whatever the book holds (2.1’s egress scanner)', () => {
        expect(outgoingTextRefusal(`falconry ${['AKIA', 'IOSFODNN7EXAMPLE'].join('')}`, BOOK)).toBe('CARRIES_SECRET');
    });

    it('refuses everything when the book was too large to index: it never vouches for text it did not read', () => {
        const huge = buildBookTextIndex(['x'.repeat(4_000_001)]);
        expect(huge.incomplete).toBe(true);
        expect(outgoingTextRefusal('medieval falconry', huge)).toBe('INDEX_INCOMPLETE');
    });

    it(`quotes are runs of ${SHINGLE_WORDS} words with at least two content words`, () => {
        const idx = buildBookTextIndex(['it is in the']);
        expect(outgoingTextRefusal('what it is in the end', idx)).toBeNull();
    });
});

describe('scripts written without spaces (A-34)', () => {
    const ZH = '丽莎在磨坊里藏了一封写给她哥哥的信，信里说出了谁放的火。';
    const JA = 'リサは水車小屋に兄への手紙を隠した。';
    const TH = 'ลิซ่าซ่อนจดหมายไว้ในโรงสีของพี่ชาย';
    const INDEX = buildBookTextIndex([ZH, JA, TH]);

    it.each([
        ['Chinese', `作者问：${ZH}这合理吗？`],
        ['Chinese, part of the sentence', '藏了一封写给她哥哥的信'],
        ['Japanese', `${JA}これは本当にあり得ますか`],
        ['Thai', `${TH} เป็นไปได้ไหม`],
    ])('refuses a quotation in %s', (_label, text) => {
        expect(outgoingTextRefusal(text, INDEX)).toBe('QUOTES_BOOK_TEXT');
        expect(toolUseRefusal({ tool: 'web_search', input: { query: text } }, INDEX)).toBe('QUOTES_BOOK_TEXT');
    });

    it.each([
        ['a name and a topic', '丽莎 磨坊 历史'],
        ['a question in its own words', '中世纪的磨坊是怎样运作的'],
        ['a Japanese topic', '水車小屋の歴史'],
    ])('lets %s leave', (_label, text) => {
        expect(outgoingTextRefusal(text, INDEX)).toBeNull();
    });
});

describe('what a text spells in disguise (issue #41 item 2)', () => {
    const ZOE = buildBookTextIndex(['Zoë keeps the gyrfalcons in the old stone mews.']);
    const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64');

    it.each([
        ['a punycode host', `https://${domainToASCII('zoë-keeps-the-gyrfalcons.example')}/`, ZOE],
        ['a camel-case path', 'https://example.org/GyrfalconsInTheOldStoneMews', BOOK],
        ['a camel-case query', 'royalFalconerWhoKeeps hawks', BOOK],
        // Short enough for the secret scanner to pass it: the decode is what catches it.
        ['a base64 run in a query', `falconry ${b64('gyrfalcons in the old')}`, BOOK],
        ['a URL-safe base64 run in a URL', `https://example.org/p/${b64('falconer who keeps the').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`, BOOK],
    ])('refuses the stored text in %s', (_label, text, index) => {
        expect(outgoingTextRefusal(text, index)).toBe('QUOTES_BOOK_TEXT');
    });

    it.each([
        ['a camel-cased product name', 'JavaScript falconry tutorials'],
        ['a hex commit id', 'falconry a1b2c3d4e5f6a7b8c9d0e1f2'],
        ['a base64 run that decodes to bytes, not text', `falconry ${Buffer.from([0xff, 0x00, 0x13, 0x88, 0xfe, 0x01, 0x02, 0x7f, 0x80, 0x90, 0xa0, 0xb0]).toString('base64')}`],
        ['a punycode host that spells a topic', `https://${domainToASCII('fauconnerie-médiévale.example')}/`],
    ])('lets %s leave', (_label, text) => {
        expect(outgoingTextRefusal(text, BOOK)).toBeNull();
    });

    it('a long base64 run is refused either way (the secret scanner sees its shape)', () => {
        expect(outgoingTextRefusal(`falconry ${b64('keeps the queen’s gyrfalcons in the old stone mews')}`, BOOK)).not.toBeNull();
    });

    it('reads beside the text as written, never instead of it', () => {
        expect(revealedForm('plain words')).toBe('plain words');
        expect(revealedForm('theOldStone')).toBe('the Old Stone');
    });
});

describe('toolUseRefusal (the tripwire)', () => {
    it('judges a search query and a fetch URL; refuses any other tool and an unreadable input', () => {
        expect(toolUseRefusal({ tool: 'web_search', input: { query: 'falconry history' } }, BOOK)).toBeNull();
        expect(toolUseRefusal({ tool: 'web_search', input: { query: 'queen’s gyrfalcons in the old stone mews' } }, BOOK)).toBe('QUOTES_BOOK_TEXT');
        expect(toolUseRefusal({ tool: 'web_fetch', input: { url: 'https://falconry.example.org/manning' } }, BOOK)).toBeNull();
        expect(toolUseRefusal({ tool: 'web_search', input: {} }, BOOK)).toBe('UNREADABLE_TOOL_INPUT');
        expect(toolUseRefusal({ tool: 'code_execution', input: { code: 'x' } }, BOOK)).toBe('TOOL_NOT_PERMITTED');
    });
});
