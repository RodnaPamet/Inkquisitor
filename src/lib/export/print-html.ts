/**
 * The PRINT INTERIOR as one HTML document for Paged.js (Phase 6.2, decision D39: "print-ready PDF interior via Paged.js
 * in headless Chromium with trim sizes for the common print-on-demand formats"). Server-only.
 *
 * The document is self-contained: the bundled book font inlined as `data:` URIs, the stylesheet and the Paged.js
 * polyfill inline. Nothing in it names a URL, so the renderer can refuse every request (`chromium-pdf.ts`). Its own
 * Content-Security-Policy allows exactly the two scripts it carries (by nonce: the configuration and the polyfill),
 * inline styles (Paged.js writes its own), and `data:` fonts — no connection, no frame, no form, no other script.
 * The author's text is escaped (`xhtml.ts`), so it is never markup, let alone script.
 *
 * LAYOUT (CSS Paged Media, which Paged.js implements): the trim size from the data file (`trim-sizes.ts`), mirrored
 * margins with the wider gutter on the binding side, a half-title page, the title page, each part on a right-hand
 * page of its own, each chapter opening on a right-hand page a third of the way down with no running head, running
 * heads elsewhere (the book's title on the left page, the chapter's on the right), page numbers in the outer corner
 * of the foot, justified text with first-line indents, scene breaks as a centred ornament.
 *
 * FALLBACK FONTS (6.H-b, D42): the characters the book font does not draw are planned onto the Noto serif families
 * (`fallback-fonts.ts`) and only the faces the book needs are inlined, each cut to exactly the characters it draws
 * (TrueType: Chromium subsets again when it writes the PDF). Right-to-left paragraphs and headings carry `dir="rtl"`.
 * The hyphen Chromium adds at a line break is the hyphen-minus (`hyphenate-character`), which both book fonts draw:
 * its default, U+2010, neither does, and it was drawn in another font. Paged.js's own hyphen where it splits a word
 * across pages (U+2011) is planned onto the fallback like any book character (`PAGED_HYPHEN`).
 */
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { ManuscriptPayload } from './book-model';
import { fallbackFaces, fallbackFontFaceCss, fontStack, planFonts, type EmbeddedFallbackFace, type EmbeddedFontsReport, type FontPlan } from './fallback-fonts';
import { fontFaceCss, fontFamilyName, readFontFile } from './fonts';
import type { BookFont } from './options';
import { gutterMm, mm, TRIM_SIZES, type TrimSizeId } from './trim-sizes';
import { dirAttr, escapeHtml, manuscriptSections, manuscriptText } from './xhtml';

/** The hyphen Paged.js inserts when it breaks a word at a page's end (neither book font draws it). */
export const PAGED_HYPHEN = '\u2011';

/** Words a page of text holds at 11 pt on a 6 × 9 in page, scaled by text area and type size for the others. */
const WORDS_PER_6X9_PAGE = 330;

/** About how many pages the interior runs to (the gutter depends on it; never fewer than one). */
export function estimatePages(words: number, trim: TrimSizeId): number {
    const size = TRIM_SIZES[trim];
    const area = (size.widthMm - 2 * size.marginMm) * (size.heightMm - 2 * size.marginMm);
    const ref = TRIM_SIZES['6x9'];
    const refArea = (ref.widthMm - 2 * ref.marginMm) * (ref.heightMm - 2 * ref.marginMm);
    const perPage = WORDS_PER_6X9_PAGE * (area / refArea) * (11 / size.fontPt) ** 2;
    return Math.max(1, Math.ceil(words / perPage));
}

/** What the interior embeds beside the book font: the plan and the cut faces (none for a Latin-only book). */
export interface PrintFallbacks {
    plan: FontPlan;
    faces: readonly EmbeddedFallbackFace[];
}

/** The interior's stylesheet for a trim size and font (no author text in it). */
export function printCss(trim: TrimSizeId, font: BookFont, words: number, fontSrc: (file: string) => string, fallbacks: PrintFallbacks | null = null): string {
    const size = TRIM_SIZES[trim];
    const gutter = gutterMm(size, estimatePages(words, trim));
    const outside = size.marginMm;
    const stack = fallbacks ? fontStack(fontFamilyName(font), fallbacks.plan) : `"${fontFamilyName(font)}", serif`;
    const fallbackCss = fallbacks && fallbacks.faces.length > 0 ? `\n${fallbackFontFaceCss(fallbacks.faces, (f) => `data:font/ttf;base64,${Buffer.from(f.bytes).toString('base64')}`)}` : '';
    return `${fontFaceCss(font, (f) => fontSrc(f.file))}${fallbackCss}
@page {
  size: ${mm(size.widthMm)} ${mm(size.heightMm)};
  margin-top: ${mm(outside)};
  margin-bottom: ${mm(outside)};
}
@page :left { margin-left: ${mm(outside)}; margin-right: ${mm(gutter)};
  @top-center { content: string(booktitle); font-family: ${stack}; font-size: ${size.fontPt - 2}pt; font-variant: small-caps; letter-spacing: 0.05em; }
  @bottom-left { content: counter(page); font-family: ${stack}; font-size: ${size.fontPt - 1.5}pt; } }
@page :right { margin-left: ${mm(gutter)}; margin-right: ${mm(outside)};
  @top-center { content: string(chaptertitle); font-family: ${stack}; font-size: ${size.fontPt - 2}pt; font-variant: small-caps; letter-spacing: 0.05em; }
  @bottom-right { content: counter(page); font-family: ${stack}; font-size: ${size.fontPt - 1.5}pt; } }
@page front { @top-center { content: none; } @bottom-left { content: none; } @bottom-right { content: none; } }
@page opening { @top-center { content: none; } }
html { font-family: ${stack}; font-size: ${size.fontPt}pt; line-height: 1.35; }
body { margin: 0; hyphens: auto; hyphenate-character: "-"; }
.book-title { string-set: booktitle content(text); display: none; }
.front { page: front; break-after: page; text-align: center; }
.half-title { padding-top: 30%; font-size: 1.4em; }
.title-page { break-before: right; padding-top: 25%; }
.title-page .title { font-size: 2em; margin: 0 0 1.5em; }
.title-page .byline { font-size: 1.2em; }
.part { page: front; break-before: right; break-after: page; text-align: center; padding-top: 35%; }
.part h1 { font-weight: 400; font-size: 1.6em; margin: 0; }
.chapter { break-before: right; }
.chapter h2 { page: opening; string-set: chaptertitle content(text); font-weight: 400; font-size: 1.4em; text-align: center; margin: 30% 0 2.5em; }
p { margin: 0; text-indent: 1.2em; text-align: justify; orphans: 2; widows: 2; }
p.first, p.item, blockquote p { text-indent: 0; }
blockquote { margin: 0.6em 1.2em; }
p.scene-break { text-align: center; text-indent: 0; margin: 0.8em 0; }
`;
}

const requireHere = createRequire(__filename);
let pagedSource: string | null = null;

/** The Paged.js polyfill's source (MIT, credited in NOTICE), read once. */
function pagedPolyfill(): string {
    // The package's exports map names no file under dist/; its CommonJS entry is lib/index.cjs, beside dist/.
    if (pagedSource === null) pagedSource = fs.readFileSync(path.join(path.dirname(requireHere.resolve('pagedjs')), '..', 'dist', 'paged.polyfill.min.js'), 'utf8');
    return pagedSource;
}

export interface PrintHtml {
    html: string;
    nonce: string;
    /** What the interior embedded beside the book font. */
    fonts: EmbeddedFontsReport;
}

export interface PrintHtmlOptions {
    trim: TrimSizeId;
    font: BookFont;
}

/** The interior document (escaped author text, inline fonts, stylesheet and polyfill). */
export async function printHtml(m: ManuscriptPayload, opts: PrintHtmlOptions): Promise<PrintHtml> {
    const nonce = randomBytes(18).toString('base64');
    // U+2011: the non-breaking hyphen Paged.js writes where it splits a hyphenated word across two pages.
    const plan = planFonts(manuscriptText(m) + PAGED_HYPHEN, opts.font);
    const faces = await fallbackFaces(plan, 'truetype');
    const css = printCss(opts.trim, opts.font, m.words, (file) => `data:font/woff2;base64,${readFontFile(opts.font, file).toString('base64')}`, { plan, faces });
    const title = escapeHtml(m.bookTitle);
    const byline = m.byline ? escapeHtml(m.byline) : '';
    const body = manuscriptSections(m)
        .map((s) =>
            s.kind === 'part'
                ? `<section class="part"><h1${dirAttr(s.title)}>${escapeHtml(s.title)}</h1></section>`
                : `<section class="chapter"><h2${dirAttr(s.title)}>${escapeHtml(s.title)}</h2>\n${s.body}</section>`,
        )
        .join('\n');
    const csp = "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'";
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${title}</title>
<style>${css}</style>
<script nonce="${nonce}">window.PagedConfig = { auto: true, after: function (flow) { window.__inkquisitorPaged = { pages: flow && flow.total ? flow.total : document.querySelectorAll('.pagedjs_page').length }; } };</script>
<script nonce="${nonce}">${pagedPolyfill().replace(/<\/script/gi, '<\\/script')}</script>
</head>
<body>
<p class="book-title">${title}</p>
<section class="front half-title"><p${dirAttr(m.bookTitle)}>${title}</p></section>
<section class="front title-page"><p class="title"${dirAttr(m.bookTitle)}>${title}</p>${byline ? `<p class="byline"${dirAttr(m.byline ?? '')}>${byline}</p>` : ''}</section>
${body}
</body>
</html>`;
    return { html, nonce, fonts: { fallbacks: plan.families.map((f) => f.id), uncovered: plan.uncovered } };
}
