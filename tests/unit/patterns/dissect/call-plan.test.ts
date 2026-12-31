/**
 * A UNIT'S PIECES AND CALLS (Phase 8.1; rule 9, the per-call budget ENFORCED). Pieces are exact slices covering every
 * character but whitespace, cut at a tercet or a paragraph before a line, a sentence or a space; a unit past its bound
 * is cut and the cut named; and a piece over the budget is halved first, then given a smaller entity block, then
 * refused with nothing sent.
 */
import { pieceBreaksOf, piecesOf, planDissectPieces, type PieceBreaks } from '@/lib/patterns/dissect/call-plan';
import type { PositionKind, PositionScheme } from '@/lib/patterns/dissect/unit-text';

const LINE: PositionScheme = { kind: 'LINE', first: 1 };
const PARAGRAPH: PositionScheme = { kind: 'PARAGRAPH', first: 0 };
const CHARACTER: PositionScheme = { kind: 'CHARACTER', first: 0 };

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A random text of words, sentences, lines, blank lines, indents and astral characters. */
function randomText(r: () => number, length: number): string {
    const parts = ['the', 'sea', 'wine-dark', 'Calypso', 'ὕδωρ', '🐙', 'and', 'so,', 'he.', 'wept!', 'why?'];
    let out = '';
    while (out.length < length) {
        const x = r();
        if (x < 0.06) out += '\n\n';
        else if (x < 0.16) out += '\n';
        else if (x < 0.2) out += '\n  ';
        else out += (out.length > 0 && !out.endsWith('\n') ? ' ' : '') + parts[Math.floor(r() * parts.length)];
    }
    return out;
}

const isSpace = (c: string) => /\s/.test(c);
const nonSpace = (s: string) => [...s].filter((c) => !isSpace(c)).join('');

function holdsSlices(text: string, pieces: readonly { text: string; offset: number }[], max: number): void {
    let last = -1;
    for (const p of pieces) {
        expect(text.slice(p.offset, p.offset + p.text.length)).toBe(p.text);
        expect(p.text.length).toBeLessThanOrEqual(max);
        expect(p.offset).toBeGreaterThan(last);
        expect(isSpace(p.text.charAt(0)) || isSpace(p.text.charAt(p.text.length - 1))).toBe(false);
        // Never inside a surrogate pair.
        const first = p.text.charCodeAt(0);
        const end = p.text.charCodeAt(p.text.length - 1);
        expect(first >= 0xdc00 && first <= 0xdfff).toBe(false);
        expect(end >= 0xd800 && end <= 0xdbff).toBe(false);
        last = p.offset + p.text.length - 1;
    }
    expect(pieces.map((p) => nonSpace(p.text)).join('')).toBe(nonSpace(text));
}

describe('breaks', () => {
    const verse = 'one\ntwo\nthree\n\nfour\nfive\nsix\n\nseven';
    const at = (s: string) => verse.indexOf(s);

    it('in verse a tercet\'s first line is primary and every line secondary', () => {
        expect(pieceBreaksOf(verse, 'LINE')).toEqual({ primary: [at('four'), at('seven')], secondary: [at('two'), at('three'), at('four'), at('five'), at('six'), at('seven')] });
    });

    it('in prose a paragraph\'s first line is primary and a wrapped line is no break; in an author\'s work every line is secondary too', () => {
        const prose = 'The argument.\n\nA paragraph that\nwraps here.\n\nAnother.';
        const p = (s: string) => prose.indexOf(s);
        expect(pieceBreaksOf(prose, 'PARAGRAPH')).toEqual({ primary: [p('A paragraph'), p('Another')], secondary: [] });
        expect(pieceBreaksOf(prose, 'CHARACTER')).toEqual({ primary: [p('A paragraph'), p('Another')], secondary: [p('A paragraph'), p('wraps'), p('Another')] });
    });
});

describe('pieces', () => {
    it('are exact slices, within the bound, covering every character but whitespace (property)', () => {
        const r = rng(41);
        for (let n = 0; n < 300; n++) {
            const text = randomText(r, 50 + Math.floor(r() * 3_000));
            const max = 12 + Math.floor(r() * 600);
            for (const kind of ['LINE', 'PARAGRAPH', 'CHARACTER'] as PositionKind[]) holdsSlices(text, piecesOf(text, max, pieceBreaksOf(text, kind)), max);
        }
    });

    it('verse is cut at a tercet, else at a line, never inside a line when one starts within reach', () => {
        const tercet = (i: number) => [`line a of tercet ${i}, a little long`, `  line b of tercet ${i}, indented`, `line c of tercet ${i}, the last`].join('\n');
        const verse = Array.from({ length: 30 }, (_, i) => tercet(i)).join('\n\n');
        const breaks = pieceBreaksOf(verse, 'LINE');
        const pieces = piecesOf(verse, 400, breaks);
        expect(pieces.length).toBeGreaterThan(5);
        for (const p of pieces.slice(1)) expect(breaks.primary).toContain(p.offset);
        // No blank lines: every cut is at a line's start.
        const lines = Array.from({ length: 90 }, (_, i) => `a line of verse numbered ${i}`).join('\n');
        const lineBreaks = pieceBreaksOf(lines, 'LINE');
        for (const p of piecesOf(lines, 300, lineBreaks).slice(1)) expect(lineBreaks.secondary).toContain(p.offset);
    });

    it('prose is cut at a paragraph, else at a sentence\'s end, else at a space', () => {
        const para = (i: number) => `Paragraph ${i} begins here and runs on.\nIt wraps onto a second line, and ends.`;
        const prose = Array.from({ length: 20 }, (_, i) => para(i)).join('\n\n');
        const breaks = pieceBreaksOf(prose, 'PARAGRAPH');
        for (const p of piecesOf(prose, 300, breaks).slice(1)) expect(breaks.primary).toContain(p.offset);
        const sentences = 'One sentence here. Another, longer, sentence follows it. A third. ' + 'w'.repeat(10);
        const cut = piecesOf(sentences, 60, { primary: [], secondary: [] });
        expect(cut[0].text).toBe('One sentence here. Another, longer, sentence follows it.');
        const words = 'alpha beta gamma delta epsilon zeta eta theta iota kappa';
        expect(piecesOf(words, 20, { primary: [], secondary: [] })[0].text).toBe('alpha beta gamma');
        // A sentence's end behind a closing quotation mark counts.
        expect(piecesOf('He said: “Go.” Then silence fell on them all', 20, { primary: [], secondary: [] })[0].text).toBe('He said: “Go.”');
    });

    it('a cut inside a run with no space never splits a surrogate pair', () => {
        const text = '🐙'.repeat(40);
        const pieces = piecesOf(text, 7, { primary: [], secondary: [] } as PieceBreaks);
        holdsSlices(text, pieces, 7);
        expect(pieces.every((p) => p.text.length % 2 === 0)).toBe(true);
    });
});

describe('the plan', () => {
    const plan = (text: string, worst: (t: string, b: number) => number, over: Partial<Parameters<typeof planDissectPieces>[0]> = {}) =>
        planDissectPieces({ text, positions: CHARACTER, budgetMicroUsd: 10_000, maxChars: 2_000, minChars: 500, textMax: 64_000, blockBytesMax: 1_000, worst, ...over });
    const prose = (chars: number) => Array.from({ length: Math.ceil(chars / 100) }, (_, i) => `Sentence ${i} of the passage, which is plain prose and a little long here.`.padEnd(99, '.') + ' ').join('').slice(0, chars).trim();

    it('a unit that fits is its pieces, each with the block at its whole cap and its worst case recorded', () => {
        const text = prose(4_000);
        const p = plan(text, (t, b) => t.length + b);
        expect(p.ok).toBe(true);
        if (!p.ok) return;
        expect(p.pieces.length).toBe(2);
        expect(p.pieces.every((x) => x.blockBytes === 1_000 && x.worstMicroUsd === x.text.length + 1_000)).toBe(true);
        expect([p.textCut, p.readChars, p.blockCut]).toEqual([false, text.length, false]);
    });

    it('over budget, it halves first, then halves the block\'s cap, and only then refuses', () => {
        const text = prose(2_000);
        // The block weighs far more than the text: halving the text alone never fits; a quarter of the block does.
        const worst = (t: string, b: number) => t.length + b * 10;
        const p = plan(text, worst, { budgetMicroUsd: 8_000 });
        expect(p.ok).toBe(true);
        if (!p.ok) return;
        // Halved down to the floor first (four pieces of at most 500), then the block cut to 500 bytes.
        expect(p.pieces.length).toBeGreaterThanOrEqual(4);
        expect(p.pieces.every((x) => x.text.length <= 500 && x.blockBytes === 500 && x.worstMicroUsd <= 8_000)).toBe(true);
        expect(p.blockCut).toBe(true);
        // Cheap text and a block that fits at its cap: halving alone is enough, the block keeps its cap.
        const halved = plan(text, (t, b) => t.length * 10 + b, { budgetMicroUsd: 15_000 });
        expect(halved.ok && halved.pieces.every((x) => x.blockBytes === 1_000 && x.text.length <= 1_000)).toBe(true);
        expect(halved.ok && halved.blockCut).toBe(false);
    });

    it('a piece that fits neither way refuses the whole unit, with the least its call would cost, and plans nothing', () => {
        const seen: { length: number; cap: number; worst: number }[] = [];
        const p = plan(prose(3_000), (t, b) => {
            const worst = 9_600 + t.length + b;
            seen.push({ length: t.length, cap: b, worst });
            return worst;
        });
        // The first piece halved to the floor, then its block cut to nothing: the last price is its cheapest, and over.
        const last = seen[seen.length - 1];
        expect(last.cap).toBe(0);
        expect(p).toEqual({ ok: false, reason: 'CALL_OVER_BUDGET', worstMicroUsd: last.worst, textCut: false, readChars: prose(3_000).length });
        expect(last.worst).toBeGreaterThan(10_000);
        expect(last.length).toBeLessThanOrEqual(500);
        // The block's cap was halved down to 0 before refusing.
        const caps: number[] = [];
        plan('A short unit of text, too dear at any size.', (_t, b) => {
            caps.push(b);
            return 20_000;
        });
        expect(caps).toEqual([1_000, 500, 250, 125, 62, 31, 15, 7, 3, 1, 0]);
    });

    it('every planned piece is within the budget (property)', () => {
        const r = rng(7);
        for (let n = 0; n < 200; n++) {
            const text = randomText(r, 100 + Math.floor(r() * 6_000));
            const a = r() * 4;
            const b = r() * 4;
            const c = Math.floor(r() * 3_000);
            const budget = 2_000 + Math.floor(r() * 8_000);
            const p = planDissectPieces({ text, positions: [LINE, PARAGRAPH, CHARACTER][n % 3], budgetMicroUsd: budget, maxChars: 1_500, minChars: 300, textMax: 5_000, blockBytesMax: 800, worst: (t, bb) => c + a * t.length + b * bb });
            if (p.ok) {
                for (const x of p.pieces) expect(x.worstMicroUsd).toBeLessThanOrEqual(budget);
                holdsSlices(text.slice(0, p.readChars), p.pieces, 1_500);
            } else if (p.reason === 'CALL_OVER_BUDGET') expect(p.worstMicroUsd).toBeGreaterThan(budget);
        }
    });

    it('a unit past its bound is read to its last line break within it, and the cut is named', () => {
        const lines = Array.from({ length: 200 }, (_, i) => `verse line number ${i} of the long unit`).join('\n');
        const p = planDissectPieces({ text: lines, positions: LINE, budgetMicroUsd: 1e9, maxChars: 2_000, minChars: 500, textMax: 3_000, blockBytesMax: 1_000, worst: () => 1 });
        expect(p.ok).toBe(true);
        if (!p.ok) return;
        expect(p.textCut).toBe(true);
        expect(p.readChars).toBeLessThanOrEqual(3_000);
        expect(lines.charAt(p.readChars - 1)).toBe('\n');
        const last = p.pieces[p.pieces.length - 1];
        expect(last.offset + last.text.length).toBeLessThanOrEqual(p.readChars);
    });

    it('a piece is never halved below minChars: one that fits only below it is refused, not cut smaller', () => {
        const text = 'word '.repeat(160).trimEnd();
        expect(text.length).toBe(799);
        // Over the budget at any block whenever the piece is past 400 characters: fits only once cut below minChars (500).
        const p = plan(text, (t) => (t.length > 400 ? 20_000 : 1), { minChars: 500 });
        expect(p).toMatchObject({ ok: false, reason: 'CALL_OVER_BUDGET' });
        // With a floor under the size that fits, it is halved to fit.
        expect(plan(text, (t) => (t.length > 400 ? 20_000 : 1), { minChars: 300 })).toMatchObject({ ok: true });
    });

    it('a single line past the bound is read to its last space or sentence end within it, never cut mid-word', () => {
        const text = 'abcdefghi '.repeat(150);
        const p = plan(text, () => 1, { textMax: 1_000 });
        if (!p.ok) throw new Error('refused');
        expect(p.textCut).toBe(true);
        expect(p.readChars).toBeLessThanOrEqual(1_000);
        expect(text.charAt(p.readChars)).toBe(' ');
    });

    it('a unit whose read part is whitespace but which holds text past the bound is cut, not EMPTY_TEXT (rule 6)', () => {
        const text = `${'\n'.repeat(1_200)}Text past the bound.`;
        const p = planDissectPieces({ text, positions: LINE, budgetMicroUsd: 10, maxChars: 100, minChars: 10, textMax: 1_000, blockBytesMax: 10, worst: () => 1 });
        expect(p).toMatchObject({ ok: true, pieces: [], textCut: true });
    });

    it('a unit of nothing but whitespace is EMPTY_TEXT, and nothing is priced', () => {
        const worst = jest.fn(() => 1);
        for (const text of ['', '   ', '\n\n  \r\n\t']) expect(planDissectPieces({ text, positions: LINE, budgetMicroUsd: 10, maxChars: 100, minChars: 10, textMax: 1_000, blockBytesMax: 10, worst })).toEqual({ ok: false, reason: 'EMPTY_TEXT' });
        expect(worst).not.toHaveBeenCalled();
    });
});
