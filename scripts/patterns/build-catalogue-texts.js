'use strict';
/**
 * Cuts the BUILT-IN CATALOGUE's texts (Phase 8.2; D53; docs/patterns/ROADMAP.md, 8.2 "TEXTS (D53)" and "CITATIONS";
 * docs/patterns-catalogue.md) from the two public-domain translations: Longfellow's Divine Comedy and Butler's Odyssey
 * in its 1922 second edition.
 *
 *     node scripts/patterns/build-catalogue-texts.js --from <directory>      # reads 1004.txt and 1727.txt from disk
 *
 * NO NETWORK. The two files are read from `--from` and refused unless their bytes have the pinned SHA-256
 * (`SOURCES` in ./build-gold-excerpts.js, which can fetch them: its `--from`-less run). They are stripped by THE SAME
 * FUNCTIONS the gold report's excerpts and the offline reading (`scripts/patterns-dissect.ts`) are cut with
 * (`stripCommedia`, `stripOdyssey`), held to every canto's lines and every book's paragraphs (`countProblems`) and to no
 * remnant of the archive (`remnantProblems`): one strip, never a copy of it.
 *
 * WHAT IT WRITES, under `src/lib/patterns/catalogue/`, and only when every check passes:
 *   - one file a unit, named for its unit key (`catalogueWorkUnits`, src/lib/patterns/input-shape.ts):
 *       works/commedia/text/inf.<n>.txt, purg.<n>.txt, par.<n>.txt   a canto: its lines joined by one line break
 *       works/odyssey/text/od.<n>.txt                                 a book: its paragraphs joined by one blank line,
 *                                                                     the argument ¶0
 *     neither ending in a line break: EXACTLY the unit text the offline reading sends (`cutUnits` in
 *     scripts/patterns-dissect.ts), so an occurrence's offsets into its unit are offsets into its file;
 *   - each work's `WORK.md`: the translator, the translation's first publication, and every text file's SHA-256;
 *   - `texts.json`: every file with its SHA-256 and its line count (a canto) or paragraph count, ¶0 not counted (a
 *     book). Generated: never edit it, or a text, by hand; run this again.
 * A work directory's text files that this build would not write are deleted, so the directory holds exactly the units.
 * Nothing names the archive: what it was and how it was cut is recorded in docs/patterns-catalogue.md, outside `src`.
 *
 * CommonJS `.js`, not `.mjs` (the roadmap's name): Jest refuses to require an `.mjs`, and the tests require these
 * functions, as they do build-gold-excerpts.js's. Plain Node, `node:` built-ins only.
 */
const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const texts = require('./build-gold-excerpts.js');

/** The cantica a canto's unit key is written with, in the order the poem tells them. */
const CANTICA_PREFIX = Object.freeze({ INFERNO: 'inf', PURGATORIO: 'purg', PARADISO: 'par' });

/** Each work: its directory, its translator, the translation's first publication (the WORK.md facts). */
const WORKS = Object.freeze({
    COMMEDIA: Object.freeze({
        dir: 'commedia',
        title: 'The Divine Comedy',
        author: 'Dante Alighieri',
        translator: 'Henry Wadsworth Longfellow',
        published: '1867',
        form: 'blank verse, line for line with the Italian: a canto is cited by cantica, canto and line',
    }),
    ODYSSEY: Object.freeze({
        dir: 'odyssey',
        title: 'The Odyssey',
        author: 'Homer',
        translator: 'Samuel Butler',
        published: '1900 (the text here is the second edition, 1922)',
        form: 'prose: a book is cited by book and paragraph, the book’s argument being ¶0',
    }),
});

/** A string's SHA-256 over its UTF-8 bytes, in hex. */
function sha256Text(text) {
    return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

/**
 * Every unit of both works, in catalogue order (the Commedia's 100 cantos in the cantiche's order, then the Odyssey's
 * 24 books), from the stripped texts: `{ work, key, file, text, count }`. Throws on a canto or book the strip lacks.
 */
function catalogueUnits(cantos, books) {
    const units = [];
    for (const [cantica, prefix] of Object.entries(CANTICA_PREFIX)) {
        const n = texts.CANTO_LINE_COUNTS[cantica].length;
        for (let i = 1; i <= n; i++) {
            const lines = cantos.get(`${cantica}:${i}`);
            if (lines === undefined) throw new Error(`the strip holds no ${cantica} canto ${i}`);
            const key = `${prefix}.${i}`;
            units.push({ work: 'COMMEDIA', key, file: `works/${WORKS.COMMEDIA.dir}/text/${key}.txt`, text: lines.join('\n'), count: lines.length });
        }
    }
    books.forEach((paragraphs, i) => {
        const key = `od.${i + 1}`;
        units.push({ work: 'ODYSSEY', key, file: `works/${WORKS.ODYSSEY.dir}/text/${key}.txt`, text: paragraphs.join('\n\n'), count: paragraphs.length - 1 });
    });
    return units;
}

/** Why a unit's text may not be written, or nothing: empty, whitespace at an end, a remnant, a carriage return. */
function unitProblems(unit) {
    const problems = [];
    if (unit.text === '' || unit.text !== unit.text.trim()) problems.push(`${unit.key} is empty or has whitespace at its start or end`);
    if (texts.REMNANTS.test(unit.text)) problems.push(`${unit.key} holds a remnant of the archive`);
    if (unit.text.includes('\r')) problems.push(`${unit.key} holds a carriage return`);
    return problems;
}

/**
 * The `texts.json` document: every file, hashed, a work's in its own list. The sources' pins are NOT in it: they name
 * the archive's file, and are recorded in docs/patterns-catalogue.md.
 */
function textsIndex(units) {
    return {
        $comment:
            'Generated by scripts/patterns/build-catalogue-texts.js (Phase 8.2; D53): every catalogue text file, its SHA-256 over its UTF-8 bytes, and its count (a canto: its lines; a book: its paragraphs, the argument ¶0 not counted). Never edit this file or a text by hand; run the builder again. Where the texts come from: docs/patterns-catalogue.md.',
        format: 'inkquisitor-pattern-catalogue-texts/1',
        // Grouped by work, never a `work` member on an entry: an object naming the Odyssey as its `work` reads, to the
        // D53 guard, as a cited passage (tests/unit/patterns/odyssey-no-line-numbers.test.ts).
        commedia: units.filter((u) => u.work === 'COMMEDIA').map((u) => ({ unit: u.key, file: u.file, sha256: sha256Text(u.text), lines: u.count })),
        odyssey: units.filter((u) => u.work === 'ODYSSEY').map((u) => ({ unit: u.key, file: u.file, sha256: sha256Text(u.text), paragraphs: u.count })),
    };
}

/** One work's WORK.md: the translator, the translation's first publication, every text file's SHA-256. */
function workMarkdown(work, units) {
    const w = WORKS[work];
    const rows = units.filter((u) => u.work === work).map((u) => `| \`${u.key}\` | ${u.count} | \`${sha256Text(u.text)}\` |`);
    const what = work === 'COMMEDIA' ? 'lines' : 'paragraphs (¶0 not counted)';
    return [
        `# ${w.title}`,
        '',
        `${w.author}, in the translation of ${w.translator}, first published ${w.published}. The text is in the public domain, and it is outside the Licensed Work's grant (LICENSING.md).`,
        '',
        `The form: ${w.form}. One file a unit, under \`text/\`, named for its unit key.`,
        '',
        'Generated by `scripts/patterns/build-catalogue-texts.js`: never edit this file or a text by hand.',
        '',
        `| unit | ${what} | SHA-256 |`,
        '|---|---|---|',
        ...rows,
        '',
    ].join('\n');
}

/** Every unit cut from the two texts, and every problem the strip, the counts and the units have. */
function buildCatalogue(commediaText, odysseyText) {
    const cantos = texts.stripCommedia(commediaText);
    const books = texts.stripOdyssey(odysseyText);
    const problems = [...texts.countProblems(cantos, books), ...texts.remnantProblems(cantos, books)];
    if (problems.length > 0) return { units: [], problems };
    const units = catalogueUnits(cantos, books);
    for (const u of units) problems.push(...unitProblems(u));
    return { units, problems };
}

function argValue(args, name) {
    const i = args.indexOf(name);
    return i < 0 ? null : (args[i + 1] ?? null);
}

function main(args) {
    const from = argValue(args, '--from');
    if (from === null || from.startsWith('--')) throw new Error('--from <directory> is required: it holds 1004.txt and 1727.txt (this script reads no network)');
    const root = resolve(__dirname, '..', '..');
    const out = join(root, 'src', 'lib', 'patterns', 'catalogue');
    const commedia = texts.verifiedText(texts.SOURCES.COMMEDIA, readFileSync(join(from, texts.SOURCES.COMMEDIA.file)));
    const odyssey = texts.verifiedText(texts.SOURCES.ODYSSEY, readFileSync(join(from, texts.SOURCES.ODYSSEY.file)));
    const { units, problems } = buildCatalogue(commedia, odyssey);
    if (problems.length > 0) {
        process.stderr.write(`nothing written:\n${problems.map((p) => `  ${p}`).join('\n')}\n`);
        process.exit(1);
    }
    for (const [work, w] of Object.entries(WORKS)) {
        const dir = join(out, 'works', w.dir, 'text');
        mkdirSync(dir, { recursive: true });
        const keep = new Set(units.filter((u) => u.work === work).map((u) => `${u.key}.txt`));
        for (const name of readdirSync(dir)) if (!keep.has(name)) rmSync(join(dir, name));
        writeFileSync(join(out, 'works', w.dir, 'WORK.md'), workMarkdown(work, units));
    }
    for (const u of units) writeFileSync(join(out, u.file), u.text);
    writeFileSync(join(out, 'texts.json'), JSON.stringify(textsIndex(units), null, 2) + '\n');
    const total = (work) => units.filter((u) => u.work === work).reduce((n, u) => n + Buffer.byteLength(u.text, 'utf8'), 0);
    process.stdout.write(`wrote ${units.length} units: the Commedia ${total('COMMEDIA')} bytes, the Odyssey ${total('ODYSSEY')} bytes\n`);
}

module.exports = { CANTICA_PREFIX, WORKS, sha256Text, catalogueUnits, unitProblems, textsIndex, workMarkdown, buildCatalogue };

// Run only as a script: a test requires the functions above.
if (require.main === module) {
    try {
        main(process.argv.slice(2));
    } catch (err) {
        process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
        process.exit(1);
    }
}
