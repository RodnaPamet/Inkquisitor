/**
 * Builds the prose-check usefulness corpus (Phase 5.H-b, roadmap 5.H item 3, D36) from Project Gutenberg plain-text
 * files already on disk. It reads no network: fetch the eight ebooks named in `BOOKS` yourself (their numbers are the
 * Project Gutenberg ebook numbers), then
 *
 *     node scripts/prose-corpus/build-corpus.mjs <directory holding 11.txt, 35.txt, …>
 *
 * Each book is cut to the text between Project Gutenberg's START and END lines, then from its first chapter's first
 * words, unwrapped into paragraphs, its chapter headings and illustration captions dropped, "--" written as an em dash,
 * and taken whole paragraphs at a time to `WORDS_PER_BOOK` words. Nothing of Project Gutenberg's header, footer,
 * licence or name is kept: the texts are in the public domain in the United States, and the Project Gutenberg licence
 * binds only copies carrying its trademark (docs/prose-check-corpus.md).
 *
 * Output: tests/fixtures/prose-corpus/<id>.txt (paragraphs separated by a blank line; _underscores_ mark italics, as
 * in the source) — the manifest beside them (`corpus.json`) is written by hand and names each book's style sheet.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WORDS_PER_BOOK = 20_000;
/**
 * The HELD-OUT excerpt (5.H-b review): the next whole paragraphs after the main excerpt, to about this many words, in
 * `held-out/<id>.txt`. The retune and the rubric were written against the main excerpt only; usefulness is pinned on
 * this text, which neither saw (docs/prose-check-usefulness-rubric.md, "Held out").
 */
const HELD_OUT_WORDS = 12_000;

const BOOKS = [
    { id: 'hound', ebook: 2852, start: 'Mr. Sherlock Holmes, who was usually' },
    { id: 'pride', ebook: 1342, start: 'It is a truth universally' },
    { id: 'time-machine', ebook: 35, start: 'The Time Traveller (for so' },
    { id: 'dracula', ebook: 345, start: '_3 May. Bistritz._' },
    { id: 'treasure', ebook: 120, start: 'SQUIRE TRELAWNEY, Dr. Livesey' },
    { id: 'riders', ebook: 1300, start: 'A sharp clip-crop' },
    { id: 'call-wild', ebook: 215, start: 'Buck did not read the newspapers' },
    { id: 'alice', ebook: 11, start: 'Alice was beginning to get' },
];

const dir = process.argv[2];
if (!dir) {
    process.stderr.write('usage: node scripts/prose-corpus/build-corpus.mjs <directory of Project Gutenberg .txt files>\n');
    process.exit(2);
}

/** A heading, a caption or a scene break: not prose. */
function isHeading(p) {
    if (/^(chapter|book|part|volume)\b/i.test(p)) return true;
    if (/^\[(illustration|footnote)/i.test(p)) return true;
    if (/^[*\s.]+$/.test(p)) return true;
    // A short line with no lower-case letter (a title in capitals, a roman numeral).
    if (p.length <= 80 && !/\p{Ll}/u.test(p)) return true;
    // A chapter title in title case ("The Black Spot", "HARKER'S JOURNAL—_continued_"): short, capitalised, no closing stop.
    if (p.length <= 60 && /^[\p{Lu}\d_]/u.test(p) && !/[.!?:;,"')\]—]$/u.test(p)) return true;
    return false;
}

for (const book of BOOKS) {
    const raw = readFileSync(join(dir, `${book.ebook}.txt`), 'utf8').replace(/\r/g, '');
    const startMark = raw.search(/^\*\*\* ?START OF (THIS|THE) PROJECT GUTENBERG EBOOK.*$/m);
    const endMark = raw.search(/^\*\*\* ?END OF (THIS|THE) PROJECT GUTENBERG EBOOK/m);
    if (startMark < 0) throw new Error(`${book.id}: no START line`);
    // The text ends at the END line, or at the "End of (the) Project Gutenberg…" line some editions put before it.
    const endOfText = raw.search(/^End of (the )?Project Gutenberg/im);
    const ends = [endMark, endOfText].filter((i) => i > startMark);
    const body = raw.slice(raw.indexOf('\n', startMark) + 1, ends.length > 0 ? Math.min(...ends) : raw.length);
    const from = body.indexOf(book.start);
    if (from < 0) throw new Error(`${book.id}: start not found`);
    const paragraphs = body
        .slice(body.lastIndexOf('\n', from) + 1)
        .split(/\n\s*\n/)
        .map((p) => p.split('\n').map((l) => l.trim()).join(' ').replace(/\s+/g, ' ').trim())
        .filter((p) => p.length > 0 && !isHeading(p))
        .map((p) => p.replace(/--/g, '—'));
    const kept = [];
    const heldOut = [];
    let words = 0;
    let heldOutWords = 0;
    for (const p of paragraphs) {
        if (/gutenberg/i.test(p)) throw new Error(`${book.id}: the Project Gutenberg name survived the cut`);
        if (words < WORDS_PER_BOOK) {
            kept.push(p);
            words += p.split(/\s+/).length;
        } else {
            heldOut.push(p);
            heldOutWords += p.split(/\s+/).length;
            if (heldOutWords >= HELD_OUT_WORDS) break;
        }
    }
    writeFileSync(join('tests/fixtures/prose-corpus', `${book.id}.txt`), kept.join('\n\n') + '\n');
    mkdirSync(join('tests/fixtures/prose-corpus', 'held-out'), { recursive: true });
    writeFileSync(join('tests/fixtures/prose-corpus', 'held-out', `${book.id}.txt`), heldOut.join('\n\n') + '\n');
    process.stdout.write(`${book.id}: ${kept.length} paragraphs, ${words} words; held out ${heldOut.length} paragraphs, ${heldOutWords} words\n`);
}
