/**
 * The freeform layer's sanitiser work is bounded BEFORE it is done (audit A-114, and its second round). The byte bound
 * is measured on what would be stored, after every leaf holding `<` or `&` has been through `sanitizePlainText`, which
 * is up to eleven full HTML parses (one encoding layer peeled a pass), each quadratic in its nesting depth. So a body
 * of many such leaves, of leaves encoded in layers, or of one deeply nested leaf cost seconds of CPU before it was
 * refused, or was stored after costing them. The work is COUNTED here (calls of the sanitiser, and the parser's own
 * calls with what each was handed), never timed.
 */
jest.mock('@/lib/security/sanitize', () => {
    const actual = jest.requireActual('@/lib/security/sanitize');
    return { ...actual, sanitizePlainText: jest.fn(actual.sanitizePlainText) };
});
// The HTML parser itself, counted: every parse `sanitizePlainText` makes is one call, with the string it parses.
jest.mock('sanitize-html', () => {
    const actual = jest.requireActual('sanitize-html');
    return Object.assign(
        jest.fn((...args: unknown[]) => actual(...args)),
        actual,
    );
});

import sanitizeHtml from 'sanitize-html';
import { plainTextSanitiseWork, sanitiseFreeformForStorage } from '@/lib/canvas/freeform';
import {
    FREEFORM_ESCAPE_UNITS,
    FREEFORM_MAX_BYTES,
    FREEFORM_MAX_SANITISE_WORK,
    FREEFORM_MAX_SANITISED_CHARS,
    FREEFORM_NESTING_UNITS_DIVISOR,
    FREEFORM_PARSE_FIXED_UNITS,
    FREEFORM_PARSER_TEXT_LT_UNITS,
    PLAIN_TEXT_PASSES_MAX,
} from '@/lib/canvas/limits';
import { ValidationError } from '@/lib/errors/types';
import { plainTextPassLeavesUnchanged, sanitizePlainText } from '@/lib/security/sanitize';

const sanitise = sanitizePlainText as jest.MockedFunction<typeof sanitizePlainText>;
const parser = sanitizeHtml as unknown as jest.Mock;

// The verdicts are counts and refusals; the timeout only has to outlast a loaded machine doing the work.
jest.setTimeout(120_000);

const record = (props: Record<string, unknown>) => ({ id: 'shape:a', typeName: 'shape', type: 'note', props });

function problemOf(input: unknown): string | undefined {
    try {
        sanitiseFreeformForStorage(input);
        return undefined;
    } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        return ((err as ValidationError).details as { problem: string }).problem;
    }
}

/** `<b>x` encoded `layers` times over: each pass of the sanitiser decodes one layer and parses what it made. */
function layered(layers: number, inner = '<b>x'): string {
    let s = inner;
    for (let i = 0; i < layers; i++) s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return s;
}

/**
 * The work the parser actually did, in the budget's units: each call's fixed cost, the larger of what it read and what
 * it wrote (a `>` in text is written back as `&gt;`, and the pass's decode walks what was written), and its nesting.
 */
function parseWorkDone(): number {
    let work = 0;
    const calls = parser.mock.calls as Array<[string]>;
    calls.forEach(([html], i) => {
        const written = String(parser.mock.results[i]?.value ?? '');
        const depth = (html.match(/</g) ?? []).length;
        work += FREEFORM_PARSE_FIXED_UNITS + Math.max(html.length, written.length) + Math.floor((depth * depth) / FREEFORM_NESTING_UNITS_DIVISOR);
    });
    return work;
}

/** The characters a leaf holds that the sanitiser writes back as entities (`limits.ts`, `FREEFORM_ESCAPE_UNITS`). */
const escapesOf = (s: string) => (s.match(/[<>&]/g) ?? []).length;
/** What each of them is charged a pass in a leaf parsed twice: once for each of the three kinds it holds. */
const twoPassEscapeUnits = (s: string) => FREEFORM_ESCAPE_UNITS * ['&', '<', '>'].filter((c) => s.includes(c)).length;
/** The `<` of a leaf with a `>` after it: each reaches the parser as a `<` (one with none is handed over as `&lt;`). */
const parserLtsOf = (s: string) => (s.slice(0, Math.max(0, s.lastIndexOf('>'))).match(/</g) ?? []).length;
/** A leaf parsed twice, as charged: both passes, each its fixed cost, length, rewrites and the `<` its parser reads. */
const twoPassWork = (s: string) =>
    2 * (FREEFORM_PARSE_FIXED_UNITS + s.length + twoPassEscapeUnits(s) * escapesOf(s) + FREEFORM_PARSER_TEXT_LT_UNITS * parserLtsOf(s));

beforeEach(() => {
    sanitise.mockClear();
    parser.mockClear();
});

it('refuses a layer of more leaves needing a parse than the budget, after exactly the leaves it can afford', async () => {
    // 20,000 one-character `&` leaves: 80 KB of JSON, well inside the stored bound, so only the budget refuses it.
    const leaves = Array.from({ length: 20_000 }, () => '&');
    expect(Buffer.byteLength(JSON.stringify([record({ list: leaves })]), 'utf8')).toBeLessThan(FREEFORM_MAX_BYTES);
    expect(problemOf([record({ list: leaves })])).toBe('TOO_LARGE');
    expect(sanitise.mock.calls.length).toBe(Math.floor(FREEFORM_MAX_SANITISE_WORK / plainTextSanitiseWork('&')));
    // A plain `&` is parsed twice: its first pass changes nothing, so the second finds the fixed point.
    expect(parser.mock.calls.length).toBe(2 * sanitise.mock.calls.length);
});

it('charges a leaf encoded in layers for every pass it takes: many of them cost no more parse work than the budget', async () => {
    // 5,000 leaves nine layers deep (about 200 KB of JSON): each pass peels one layer, eleven parses a leaf.
    const leaves = Array.from({ length: 5_000 }, () => layered(9));
    expect(Buffer.byteLength(JSON.stringify([record({ list: leaves })]), 'utf8')).toBeLessThan(FREEFORM_MAX_BYTES);
    expect(problemOf([record({ list: leaves })])).toBe('TOO_LARGE');
    const parsed = sanitise.mock.calls.length;
    expect(parsed).toBe(Math.floor(FREEFORM_MAX_SANITISE_WORK / plainTextSanitiseWork(layered(9))));
    expect(parsed).toBeLessThan(leaves.length / 5);
    // The parser's own calls: never more passes than charged, and never more work than the budget allows.
    expect(parser.mock.calls.length).toBeLessThanOrEqual(PLAIN_TEXT_PASSES_MAX * parsed);
    expect(parser.mock.calls.length).toBeGreaterThan(2 * parsed);
    expect(parseWorkDone()).toBeLessThanOrEqual(FREEFORM_MAX_SANITISE_WORK);
});

it('charges what a pass writes as well as what it reads: leaves of `>` cost no more parse work than the budget', () => {
    // Thirteen leaves nine layers deep and then 40,000 `>` (about 520 KB of JSON): every pass writes each `>` back as
    // `&gt;`, four times what it read, so charged by their length alone they fit the budget twice over and cost four
    // to five times it (audit A-114, third round).
    const leaf = layered(9) + '>'.repeat(40_000);
    const leaves = Array.from({ length: 13 }, () => leaf);
    expect(Buffer.byteLength(JSON.stringify([record({ list: leaves })]), 'utf8')).toBeLessThan(FREEFORM_MAX_BYTES);
    expect(leaves.join('').length).toBeLessThan(FREEFORM_MAX_SANITISED_CHARS);
    expect(problemOf([record({ list: leaves })])).toBe('TOO_LARGE');
    expect(sanitise.mock.calls.length).toBe(Math.floor(FREEFORM_MAX_SANITISE_WORK / plainTextSanitiseWork(leaf)));
    // The parser wrote more than it read: the expansion is real, and counted.
    const written = parser.mock.results.map((r) => String(r.value).length);
    expect(Math.max(...written)).toBeGreaterThan(3 * leaf.length);
    expect(parseWorkDone()).toBeLessThanOrEqual(FREEFORM_MAX_SANITISE_WORK);
    // Its two-pass form is charged for the same writing: `>` alone is parsed twice, each pass writing four times.
    expect(plainTextSanitiseWork(`a${'>'.repeat(40_000)}`)).toBe(2 * (FREEFORM_PARSE_FIXED_UNITS + 40_001 + FREEFORM_ESCAPE_UNITS * 40_000));
});

it('charges a leaf parsed twice that holds both `&` and `>` for both rewrites: interleaved, they cost no more than the budget', () => {
    // Thirteen leaves of 20,000 `&>` (about 520 KB of JSON, the character bound's worth): each is parsed twice, and
    // each pass writes every `&` and every `>` back, two rewrites of the value. Charged as one, they were stored at
    // twice the cost a unit of any other layer (audit A-114, third round's review): the budget refuses them now.
    const leaf = '&>'.repeat(20_000);
    const leaves = Array.from({ length: 13 }, () => leaf);
    expect(Buffer.byteLength(JSON.stringify([record({ list: leaves })]), 'utf8')).toBeLessThan(FREEFORM_MAX_BYTES);
    expect(leaves.join('').length).toBeLessThan(FREEFORM_MAX_SANITISED_CHARS);
    expect(plainTextSanitiseWork(leaf)).toBe(2 * (FREEFORM_PARSE_FIXED_UNITS + leaf.length + 2 * FREEFORM_ESCAPE_UNITS * leaf.length));
    expect(problemOf([record({ list: leaves })])).toBe('TOO_LARGE');
    expect(sanitise.mock.calls.length).toBe(Math.floor(FREEFORM_MAX_SANITISE_WORK / plainTextSanitiseWork(leaf)));
    expect(sanitise.mock.calls.length).toBeLessThan(leaves.length);
    // Parsed twice each, as charged.
    expect(parser.mock.calls.length).toBe(2 * sanitise.mock.calls.length);
    // `&` alone or `>` alone is one rewrite a pass, and charged as one.
    for (const single of ['&'.repeat(40_000), `a${'>'.repeat(40_000)}`]) {
        expect(plainTextSanitiseWork(single)).toBe(2 * (FREEFORM_PARSE_FIXED_UNITS + single.length + FREEFORM_ESCAPE_UNITS * escapesOf(single)));
    }
});

it('refuses one deeply nested leaf without parsing it (the parse is quadratic in its depth)', () => {
    // 174,000 nested tags: 522,000 characters, inside the character budget, about six seconds of one parse.
    const deep = '<b>'.repeat(174_000);
    expect(deep.length).toBeLessThan(FREEFORM_MAX_SANITISED_CHARS);
    expect(problemOf([record({ text: deep })])).toBe('TOO_LARGE');
    expect(sanitise).not.toHaveBeenCalled();
    expect(parser).not.toHaveBeenCalled();
});

it('refuses one leaf longer than the character budget without parsing it', () => {
    const long = '&lt;b&gt;x'.repeat(Math.ceil((FREEFORM_MAX_SANITISED_CHARS + 1) / 10));
    expect(problemOf([record({ text: long })])).toBe('TOO_LARGE');
    expect(sanitise).not.toHaveBeenCalled();
});

it('charges the budget across records, not per record', () => {
    const records = Array.from({ length: 100 }, (_, i) => ({ id: `shape:r${i}`, typeName: 'shape', type: 'note', props: { list: Array.from({ length: 60 }, () => '<i>') } }));
    expect(problemOf(records)).toBe('TOO_LARGE');
    expect(sanitise.mock.calls.length).toBe(Math.floor(FREEFORM_MAX_SANITISE_WORK / plainTextSanitiseWork('<i>')));
    expect(parseWorkDone()).toBeLessThanOrEqual(FREEFORM_MAX_SANITISE_WORK);
});

it('never parses a value it charges for two passes more than twice: the two-pass rule is the sanitiser’s own', () => {
    // A seeded sample of values from an alphabet that spells entities, near entities, tags, comments and declarations:
    // whatever `plainTextPassLeavesUnchanged` takes for its own fixed point must be one, parsed at most twice and
    // given back as it was (the final review's exports-1: `R&D`, `I <3 it` and `a <-> b` are among them now).
    let seed = 7;
    const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
    const alphabet = ['&', '&', '<', '<', '>', '>', ' ', ';', '#', 'x', '3', '1', 'a', 'A', 'l', 't', 'g', 'm', 'p', 'q', 'u', 'o', 's', 'Z', '!', '?', '/', '-', '"', "'", '=', 'é', '\n'];
    const pieces = ['&lt;', '&GT;', '&amp;', '&Amp', '&quot;', '&apos;', '&#39;', '&#x27;', '&#47;', '&#x2F;', '&#60;', '&#x3c;', '&nbsp;', '&a;', '<b>', '</', '<!--', '-->', '<?', '<!', '<3', '<->', '<![CDATA[', ']]>'];
    const sample: string[] = ['&', '& ', '&&&&', 'Tom & Jerry', 'a & b > c', '&;', '&1', 'R & D "quoted"', 'https://example.com/?a=1&=2', 'R&D', 'AT&T', 'Q&A', 'I <3 this scene', 'Ana <-> Ben', 'if a<b then c', 'x < y > z', '&lt', '&amp', '&#x3c', '<<<', '>>>', '</ >', '<3 >'];
    let twoPass = 0;
    while (sample.length < 3_000) {
        const s = Array.from({ length: 1 + Math.floor(random() * 24) }, () =>
            random() < 0.2 ? pieces[Math.floor(random() * pieces.length)] : alphabet[Math.floor(random() * alphabet.length)],
        ).join('');
        sample.push(s);
    }
    for (const s of sample) {
        if (!plainTextPassLeavesUnchanged(s)) {
            // A value that may form markup or decode is charged every pass the sanitiser can make.
            expect(plainTextSanitiseWork(s)).toBeGreaterThanOrEqual(PLAIN_TEXT_PASSES_MAX * (FREEFORM_PARSE_FIXED_UNITS + s.length));
            continue;
        }
        twoPass += 1;
        expect(plainTextSanitiseWork(s)).toBe(twoPassWork(s));
        parser.mockClear();
        expect(sanitizePlainText(s)).toBe(s);
        expect(parser.mock.calls.length).toBeLessThanOrEqual(2);
    }
    // The sample reaches both sides of the rule, the two-pass side with each kind of character in it.
    expect(twoPass).toBeGreaterThan(500);
    expect(sample.length - twoPass).toBeGreaterThan(500);
    // Every spelling the decoder decodes, and every `<` that opens markup with a `>` after it, takes every pass.
    for (const s of ['<b>x', 'a</p>b', '<!-- c -->', '<?x>', '<!doctype>', layered(3), '&amp;lt;i&amp;gt;', 'x&lt;y', 'x&GT;', '&Quot;', '&apos;', '&#39;', '&#X27;', '&#47;', '&#x2f;', '&#60;', '&#x3C;', '&AMP;']) {
        expect(plainTextPassLeavesUnchanged(s)).toBe(false);
        expect(plainTextSanitiseWork(s)).toBeGreaterThanOrEqual(PLAIN_TEXT_PASSES_MAX * (FREEFORM_PARSE_FIXED_UNITS + s.length));
    }
    // A `<` before a letter with no `>` after it is handed over as text, and a `<` before anything else is text.
    for (const s of ['if a<b then c', 'I <3 you', 'a <-> b', '<<<', '1 < 2 > 0', 'AT&T', 'R&D', 'Q&A', '&nbsp;']) expect(plainTextPassLeavesUnchanged(s)).toBe(true);
});

it('charges a `<` that reaches the parser for the text it splits: leaves of them cost no more than the budget', () => {
    // `<3` 19,999 times and then a `>`: each `<` reaches the parser as a `<` and ends its text there, so the leaf costs
    // about three times a leaf of `&` its length (limits.ts, `FREEFORM_PARSER_TEXT_LT_UNITS`). Parsed twice, as charged.
    const leaf = `${'<3'.repeat(19_999)}>`;
    const leaves = Array.from({ length: 12 }, () => leaf);
    expect(leaves.join('').length).toBeLessThan(FREEFORM_MAX_SANITISED_CHARS);
    expect(plainTextPassLeavesUnchanged(leaf)).toBe(true);
    expect(plainTextSanitiseWork(leaf)).toBe(twoPassWork(leaf));
    expect(plainTextSanitiseWork(leaf)).toBeGreaterThan(2 * FREEFORM_PARSER_TEXT_LT_UNITS * 19_999);
    expect(problemOf([record({ list: leaves })])).toBe('TOO_LARGE');
    expect(sanitise.mock.calls.length).toBe(Math.floor(FREEFORM_MAX_SANITISE_WORK / plainTextSanitiseWork(leaf)));
    expect(parser.mock.calls.length).toBe(2 * sanitise.mock.calls.length);
    // The same `<` with no `>` after it is handed over as `&lt;` and splits nothing: charged its escape alone.
    const unclosed = '<3'.repeat(20_000);
    expect(plainTextSanitiseWork(unclosed)).toBe(2 * (FREEFORM_PARSE_FIXED_UNITS + unclosed.length + FREEFORM_ESCAPE_UNITS * 20_000));
});

it('stores a canvas of a thousand sticky notes saying `R&D`, `AT&T`, `Q&A` and `I <3`: a value one pass keeps is charged two', () => {
    // The final review's exports-1: charged every pass, a layer of such notes was refused from its 480th, and every save
    // and restore of the map with it. A thousand notes in tldraw's own record shape, 437 KB, inside the byte bound.
    const texts = ['Q&A with the R&D team', 'I <3 this scene', 'Meet at AT&T', 'Ana <-> Ben, see R&D', 'Tom & Jerry'];
    const notes = Array.from({ length: 1_000 }, (_, i) => ({
        id: `shape:n${i}`,
        typeName: 'shape',
        type: 'note',
        x: 10 * i,
        y: 5,
        rotation: 0,
        isLocked: false,
        opacity: 1,
        meta: {},
        parentId: 'page:page',
        index: `a${i}`,
        props: {
            color: 'yellow',
            size: 'm',
            font: 'draw',
            align: 'middle',
            verticalAlign: 'middle',
            growY: 0,
            url: '',
            scale: 1,
            labelColor: 'black',
            fontSizeAdjustment: 0,
            richText: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: texts[i % texts.length] }] }] },
        },
    }));
    expect(Buffer.byteLength(JSON.stringify(notes), 'utf8')).toBeLessThan(FREEFORM_MAX_BYTES);
    const stored = sanitiseFreeformForStorage(notes);
    expect(stored).not.toBeNull();
    const back = JSON.parse(stored!) as typeof notes;
    expect(back.map((n) => n.props.richText.content[0].content[0].text)).toEqual(notes.map((n) => n.props.richText.content[0].content[0].text));
    // Each was parsed twice, as charged, and the whole layer cost a fraction of the budget.
    expect(sanitise.mock.calls.length).toBe(1_000);
    expect(parser.mock.calls.length).toBeLessThanOrEqual(2_000);
    const charged = texts.reduce((sum, t) => sum + 200 * plainTextSanitiseWork(t), 0);
    expect(charged).toBeLessThan(FREEFORM_MAX_SANITISE_WORK / 2);
});

it('a real layer is untouched by the budget: plain leaves are never parsed, and leaves within it are cleaned', () => {
    const plain = Array.from({ length: 20_000 }, (_, i) => `note ${i}`);
    expect(problemOf([record({ list: plain })])).toBeUndefined();
    expect(sanitise).not.toHaveBeenCalled();
    const stored = sanitiseFreeformForStorage([record({ list: ['Tom & Jerry', 'a <b>bold</b> word'] })]);
    expect(JSON.parse(stored!)[0].props.list).toEqual(['Tom & Jerry', 'a bold word']);
    expect(sanitise.mock.calls.length).toBe(2);
    // Two hundred notes of a canvas, each with a link and an ampersand, are far inside it.
    const notes = Array.from({ length: 200 }, (_, i) => record({ text: `Call R&D at 3 <-> 4, see https://example.com/?a=${i}&b=2` }));
    expect(problemOf(notes.map((r, i) => ({ ...r, id: `shape:n${i}` })))).toBeUndefined();
});
