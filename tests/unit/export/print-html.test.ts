/**
 * The print interior (Phase 6.2, D39): each trim size from the data file becomes the `@page` size exactly, the gutter
 * sits on the binding side and grows with the page count, the bundled font is inlined, and the author's text is
 * escaped — the document runs exactly two scripts (the configuration and Paged.js), both under its own CSP nonce.
 */
import { printCss, printHtml, estimatePages } from '@/lib/export/print-html';
import { escapeHtml } from '@/lib/export/xhtml';
import { gutterMm, mm, TRIM_SIZE_IDS, TRIM_SIZES, trimSizePoints } from '@/lib/export/trim-sizes';
import { makePayload, para, run } from '../../helpers/export-payload';

describe('trim sizes', () => {
    it('are exactly the five D39 names', () => {
        expect(TRIM_SIZE_IDS).toEqual(['5x8', '5.25x8', '5.5x8.5', '6x9', 'A5']);
        for (const [id, w, h] of [['6x9', 432, 648], ['5x8', 360, 576], ['5.25x8', 378, 576], ['5.5x8.5', 396, 612]] as const) {
            expect(trimSizePoints(TRIM_SIZES[id]).width).toBeCloseTo(w, 6);
            expect(trimSizePoints(TRIM_SIZES[id]).height).toBeCloseTo(h, 6);
        }
        const a5 = trimSizePoints(TRIM_SIZES.A5);
        expect(a5.width).toBeCloseTo(419.53, 1);
        expect(a5.height).toBeCloseTo(595.28, 1);
    });

    it('the gutter follows the page-count table and is never narrower than the outside margin', () => {
        const s = TRIM_SIZES['6x9'];
        expect(gutterMm(s, 100)).toBe(s.marginMm); // 0.375 in < 18 mm
        expect(gutterMm(s, 250)).toBeCloseTo(18, 5); // 0.5 in = 12.7 → the margin
        expect(gutterMm(s, 600)).toBe(19); // 0.75 in, to a tenth
        expect(gutterMm(s, 900)).toBeCloseTo(22.2, 5);
    });

    it('writes each size as its @page rule, the wider margin inside on both page sides', () => {
        const src = () => 'data:x';
        for (const id of TRIM_SIZE_IDS) {
            const size = TRIM_SIZES[id];
            const css = printCss(id, 'EB_GARAMOND', 300_000, src);
            expect(css).toContain(`size: ${mm(size.widthMm)} ${mm(size.heightMm)};`);
            const gutter = mm(gutterMm(size, estimatePages(300_000, id)));
            expect(css).toContain(`@page :left { margin-left: ${mm(size.marginMm)}; margin-right: ${gutter};`);
            expect(css).toContain(`@page :right { margin-left: ${gutter}; margin-right: ${mm(size.marginMm)};`);
        }
        expect(printCss('A5', 'LIBRE_BASKERVILLE', 1000, src)).toContain('size: 148mm 210mm;');
        expect(printCss('A5', 'LIBRE_BASKERVILLE', 1000, src)).toContain('font-family: "Libre Baskerville", serif');
    });

    it('puts the page number in the outer corner of the foot, and none on the front matter', () => {
        const css = printCss('6x9', 'EB_GARAMOND', 1000, () => 'data:x');
        const rule = (selector: string) => css.slice(css.indexOf(`@page ${selector} {`), css.indexOf('\n@page', css.indexOf(`@page ${selector} {`) + 1));
        expect(rule(':left')).toMatch(/@bottom-left \{ content: counter\(page\);/);
        expect(rule(':left')).not.toMatch(/@bottom-right/);
        expect(rule(':right')).toMatch(/@bottom-right \{ content: counter\(page\);/);
        expect(rule(':right')).not.toMatch(/@bottom-left/);
        expect(css).not.toMatch(/@bottom-center/);
        expect(rule('front')).toMatch(/@bottom-left \{ content: none; \} @bottom-right \{ content: none; \}/);
    });

    it('reads its sizes from the dated data file, every D39 size exactly once', async () => {
        const file = (await import('@/lib/export/trim-sizes.json')).default as { asOf: string; sizes: Array<{ id: string; widthMm: number }> };
        expect(file.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(file.sizes.map((s) => s.id).sort()).toEqual([...TRIM_SIZE_IDS].sort());
        for (const s of file.sizes) expect(TRIM_SIZES[s.id as keyof typeof TRIM_SIZES].widthMm).toBe(s.widthMm);
    });
});

describe('printHtml', () => {
    const hostile = makePayload({
        title: '</title><script>alert(1)</script>',
        byline: '<img src=x onerror=alert(2)>',
        parts: [{ title: 'Part <b>one</b>', chapters: [{ title: '"><script>x()</script>', scenes: [[para(run('<script>alert(3)</script> & <a href="https://evil.example">link</a>'))]] }] }],
    });

    it('escapes every piece of the author’s text', async () => {
        const { html: whole } = await printHtml(hostile, { trim: '6x9', font: 'EB_GARAMOND' });
        // The author's text is in the title and the body (the head's two scripts are the product's own).
        const html = whole.slice(0, whole.indexOf('<style>')) + whole.slice(whole.indexOf('<body>'));
        expect(html).not.toContain('<script>alert');
        expect(html).not.toContain('<img');
        expect(html).not.toMatch(/<a\b/);
        expect(html).toContain(escapeHtml('</title><script>alert(1)</script>'));
        expect(html).toContain(escapeHtml('<script>alert(3)</script> & '));
        expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
    });

    it('carries exactly two scripts, both under the document’s own nonce, and names no URL a renderer could fetch', async () => {
        const { html, nonce } = await printHtml(hostile, { trim: '5x8', font: 'LIBRE_BASKERVILLE' });
        const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
        expect(scripts).toHaveLength(2);
        for (const s of scripts) expect(s[1]).toBe(` nonce="${nonce}"`);
        expect(html).toContain(`script-src 'nonce-${nonce}'`);
        expect(html).toMatch(/default-src 'none'/);
        expect(html).not.toMatch(/(?:src|href)=["']?https?:/i);
        expect(html).not.toMatch(/url\(["']?https?:/i);
        // The font is inlined.
        expect(html).toMatch(/src:url\("data:font\/woff2;base64,[A-Za-z0-9+/]{100,}/);
        // Two documents never share a nonce.
        expect((await printHtml(hostile, { trim: '5x8', font: 'LIBRE_BASKERVILLE' })).nonce).not.toBe(nonce);
    });
});
