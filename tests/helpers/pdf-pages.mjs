/**
 * Reads a PDF's pages for the print goldens (6.H-b): its page count, each page's size and each page's text, as JSON
 * on stdout. A plain Node module run as a child process (`pdfGolden` in export-golden.ts), because unpdf is ESM only
 * and Jest's CommonJS runtime cannot load it; the golden script and the tests read a PDF the same way.
 *
 *   node tests/helpers/pdf-pages.mjs <file.pdf>
 */
import { readFileSync } from 'node:fs';
import { getDocumentProxy } from 'unpdf';

const doc = await getDocumentProxy(new Uint8Array(readFileSync(process.argv[2])));
const text = [];
const sizes = [];
for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const [x0, y0, x1, y1] = page.view;
    sizes.push([Math.round((x1 - x0) * 100) / 100, Math.round((y1 - y0) * 100) / 100]);
    const content = await page.getTextContent();
    let s = '';
    for (const item of content.items) {
        if (!('str' in item)) continue;
        s += item.str;
        if (item.hasEOL) s += '\n';
    }
    text.push(s.replace(/[ \t]+\n/g, '\n').trimEnd());
}
const pages = doc.numPages;
await doc.cleanup();
process.stdout.write(JSON.stringify({ pages, sizes, text }));
