'use strict';
/**
 * Cuts the GOLD REPORT's excerpts (Phase 8.1; D11, D53, D91; docs/patterns/gold-excerpts.md) from the two public-domain
 * translations the pattern catalogue is built from: Longfellow's Divine Comedy and Butler's Odyssey (1922 edition).
 *
 *     NODE_USE_ENV_PROXY=1 node scripts/patterns/build-gold-excerpts.js            # fetch both files once, then cut
 *     node scripts/patterns/build-gold-excerpts.js --from <directory>              # read 1004.txt and 1727.txt from disk
 *
 * (`NODE_USE_ENV_PROXY=1` lets Node's own fetch go through an HTTPS proxy named in the environment; without a proxy it
 * changes nothing.) The two files are fetched from the GITenberg mirrors at PINNED COMMITS (`SOURCES`), each read once,
 * bounded, with no redirect followed, and refused unless its SHA-256 is the pinned one: the bytes are verified BEFORE
 * any of them is used, whether fetched or read from disk.
 *
 * THE STRIP (docs/patterns/ROADMAP.md, 8.2 "TEXTS (D53)"), applied to the whole file, never only to the excerpts:
 *   - both files are CRLF: every line ending is made LF first, so the heading patterns match;
 *   - THE COMMEDIA (old format, no START line): cut through the small-print end line and before the closing line; keep
 *     only the cantos, each from its heading (`Inferno: Canto I` …) to the next, the last ending at the APPENDIX line,
 *     so the "prepared by" lines, CREDITS, CONTENTS, the volunteer's note, the sonnets, the essay and the TECHNICAL
 *     NOTES are dropped by construction; and drop the cantica header that closes the last canto of the Inferno and of
 *     the Purgatorio (the title, the translator line, the Digital Dante courtesy line and the next cantica's name),
 *     refused anywhere else; and drop a translator's footnote (from a line opening "* " to the canto's end) with the
 *     "*" that marks its place, which the file has once (Purgatorio 26, Arnaut's Provencal rendered in English, and
 *     not among 8.2's listed strips). A canto is its non-blank lines, each trimmed, one line a line;
 *   - THE ODYSSEY (modern format): cut between the START and END lines; keep only the books, each from its heading
 *     (`Book I` …) to the next, the last ending at the FOOTNOTES heading, so "Produced by" and both prefaces are
 *     dropped by construction; remove every `{n}` footnote marker; and remove Butler's editorial square brackets, keeping
 *     the words inside them (a `[Greek]` placeholder is left for the remnant check). A book is its paragraphs (blank-line separated,
 *     whitespace collapsed to one space), the book's argument line being ¶0;
 *   - the kept text is held to the REMNANTS: no word of the archive, its markers, its licence or its volunteers survives
 *     anywhere in it (8.2's list, matched case-insensitively), nor a `[Greek]` placeholder or a `{n}` marker.
 * Then the COUNTS are held: every canto's lines are `CANTO_LINES`' and every book's paragraphs (¶0 not counted)
 * `BUTLER_PARAGRAPHS`' (copied here, since a plain Node script cannot read `src/lib/patterns/vocabulary.ts`; a unit test
 * holds the copies equal to the vocabulary's). A text that strips or counts otherwise writes nothing and exits 1.
 *
 * THE EXCERPTS (`GOLD_EXCERPTS`): each a passage as the pattern work cites it, the Odyssey by book and Butler's
 * paragraphs (D53: never a line of the Greek), the Commedia by cantica, canto and line (Longfellow keeps the Italian's
 * lines). An Odyssey excerpt is its paragraphs joined by one blank line; a canto excerpt its lines joined by one line
 * break; neither ends in a line break. Each must be at most `EXCERPT_MAX_CHARS` (the dissection's one piece), hold no
 * remnant and no bare `number.number`. The loader (`src/lib/patterns/dissect/evals/gold-set.ts`) holds each committed
 * file to the D53 words rule as well, and to its SHA-256 in `gold-set.json`.
 *
 * Output: `src/lib/patterns/dissect/evals/gold/<id>.txt` (written only when every check passes; NEVER edit one by hand),
 * and on stdout the two sources' hashes and one line an excerpt (its id, passage, characters and SHA-256) for
 * `gold-set.json` and the provenance doc. It writes nothing else.
 *
 * The texts are in the public domain in the United States; nothing of the archive's header, footer, licence or name is
 * kept (docs/patterns/gold-excerpts.md). Plain Node, no dependency: `node:` built-ins and the global fetch. CommonJS, as scripts/check-lock.js and
 * scripts/sarif-gate.js are, so that the Jest suite requires these same functions (Jest refuses to require a `.mjs`).
 */
const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

/** The two source files, each at a pinned commit, with the SHA-256 its bytes must have. */
const SOURCES = Object.freeze({
    COMMEDIA: Object.freeze({
        file: '1004.txt',
        url: 'https://raw.githubusercontent.com/GITenberg/Divine-Comedy-Longfellow-s-Translation-Complete_1004/b8c141a2936da33a2cce3e47fbd7827bc5297958/1004.txt',
        commit: 'b8c141a2936da33a2cce3e47fbd7827bc5297958',
        sha256: '1027a101aebb0902ce1a767267e5ee4090549042cc8ccce810762ec379b431ad',
    }),
    ODYSSEY: Object.freeze({
        file: '1727.txt',
        url: 'https://raw.githubusercontent.com/GITenberg/The-Odyssey--13-Rendered-into-English-prose-for-the-use-of-those-who-cannot-read-the-original_1727/e8bd1a3c58a5833f2a0deeb9aa9ed8e307511d53/1727.txt',
        commit: 'e8bd1a3c58a5833f2a0deeb9aa9ed8e307511d53',
        sha256: 'e8adbea2fc5284d1eeb338bc2fa2b937084608700f0058b69fe03feef23fb568',
    }),
});

/** A source is about 0.7 MB; a body past this is no copy of it, and is refused before it is held whole. */
const SOURCE_MAX_BYTES = 2_000_000;
/** One fetch's deadline. */
const FETCH_TIMEOUT_MS = 60_000;

/** An excerpt is one piece of the dissection (`DISSECT_PIECE_MAX_CHARS`). */
const EXCERPT_MAX_CHARS = 8_000;

/**
 * The lines of each canto and the paragraphs of each book, COPIED from `src/lib/patterns/vocabulary.ts`
 * (`CANTO_LINES`, `BUTLER_PARAGRAPHS`; ¶0 not counted), which this plain Node script cannot import. A unit test holds
 * them equal (tests/unit/patterns/dissect/evals/gold-excerpts.test.ts).
 */
const CANTO_LINE_COUNTS = Object.freeze({
    INFERNO: Object.freeze([136, 142, 136, 151, 142, 115, 130, 130, 133, 136, 115, 139, 151, 142, 124, 136, 136, 136, 133, 130, 139, 151, 148, 151, 151, 142, 136, 142, 139, 148, 145, 139, 157, 139]),
    PURGATORIO: Object.freeze([136, 133, 145, 139, 136, 151, 136, 139, 145, 139, 142, 136, 154, 151, 145, 145, 139, 145, 145, 151, 136, 154, 133, 154, 139, 148, 142, 148, 154, 145, 145, 160, 145]),
    PARADISO: Object.freeze([142, 148, 130, 142, 139, 142, 148, 148, 142, 148, 139, 145, 142, 139, 148, 154, 142, 136, 148, 148, 142, 154, 139, 154, 139, 142, 148, 139, 145, 148, 142, 151, 145]),
});
const BUTLER_PARAGRAPH_COUNTS = Object.freeze([32, 35, 38, 81, 37, 26, 29, 50, 44, 49, 54, 39, 38, 35, 48, 45, 63, 41, 39, 36, 42, 52, 29, 45]);

/**
 * What may not survive in any kept text: the archive's name and its domain, its "etext", its small print and START or
 * END markers, the "produced by" and "prepared by" credits, the Digital Dante courtesy and its institute, the
 * volunteers' names (8.2's list, docs/patterns/ROADMAP.md), the `[Greek]` placeholders and the `{n}` footnote markers.
 */
const REMNANTS = /gutenberg|pglaf|\be-?texts?\b|small print|\*\*\*\s*(?:START|END)\b|produced by|prepared by|digital dante|\bILT\b|dennis mccarthy|jim tinsley|michael s\.? hart|\[greek\]|\{\d+\}/i;

/** A bare `number.number` (a book and line may hide in one, D53). */
const DOTTED_NUMBER = /\d+\.\d+/;

// ─── The excerpts ───────────────────────────────────────────────────────────────────────────────────────────────────

const od = (id, book, first, last = first) => Object.freeze({ id, passage: Object.freeze({ work: 'ODYSSEY', book, paragraphs: Object.freeze([first, last]) }) });
const cantoOf = (cantica) => (id, canto, first, last) => Object.freeze({ id, passage: Object.freeze({ work: 'COMMEDIA', cantica, canto, lines: Object.freeze([first, last]) }) });
const inf = cantoOf('INFERNO');
const purg = cantoOf('PURGATORIO');
const par = cantoOf('PARADISO');

/**
 * The gold report's excerpts, in its cases' order (docs/patterns/research/two-works.md, section 5, as the 8.0
 * vocabulary reads them). Where a range is wider than the research's, it is so that every figure the excerpt's
 * expectations bind is NAMED in it (D90's strict naming): Butler X ¶40 for Circe's name before the instruction of
 * ¶43–45; IX ¶14 and ¶19 for the Cyclops and the eating of the men; VIII ¶46–50 for Demodocus's name and the request;
 * XI ¶28–34 for the close and the resumption; XIV ¶10–13 for Eumaeus; Inf. 26.52 for Ulysses' name; Par. 17.13 for
 * "beloved tree", Cacciaguida's alias; Inf. 5.49 for "Master". The Sirens are Butler XII ¶14–16, the roadmap's range.
 */
const GOLD_EXCERPTS = Object.freeze([
    od('g01a', 11, 1, 2),
    od('g01b', 10, 40, 45),
    inf('g02a', 3, 1, 21),
    inf('g02b', 3, 82, 129),
    inf('g02c', 2, 25, 48),
    od('g03a', 11, 15, 16),
    purg('g03b', 2, 76, 123),
    purg('g03c', 21, 118, 136),
    od('g04a', 11, 48, 52),
    inf('g04b', 5, 1, 24),
    inf('g05a', 28, 112, 142),
    inf('g05b', 20, 1, 39),
    inf('g06a', 5, 49, 72),
    od('g06b', 11, 17, 22),
    inf('g06c', 4, 79, 102),
    od('g07a', 9, 14, 19),
    od('g07b', 7, 14, 16),
    inf('g08a', 33, 109, 150),
    inf('g08b', 33, 1, 21),
    od('g09a', 7, 12, 13),
    od('g09b', 6, 12, 13),
    od('g10a', 19, 25, 29),
    od('g10b', 17, 27, 30),
    purg('g11a', 23, 37, 60),
    inf('g11b', 6, 34, 57),
    od('g12a', 23, 17, 19),
    od('g12b', 24, 20, 22),
    od('g13a', 8, 46, 50),
    od('g13b', 9, 1, 2),
    od('g13c', 11, 28, 34),
    inf('g13d', 26, 52, 142),
    od('g13e', 14, 10, 13),
    od('g14a', 12, 14, 16),
    purg('g14b', 19, 1, 33),
    od('g14c', 8, 5, 7),
    od('g15a', 11, 6, 9),
    par('g15b', 17, 13, 69),
    od('g15c', 11, 38),
]);

// ─── Reading the sources ────────────────────────────────────────────────────────────────────────────────────────────

/** Every line ending made LF: both files are CRLF, and the heading patterns are written for LF. */
function normaliseNewlines(text) {
    return text.replace(/\r\n?/g, '\n');
}

const ROMAN = { I: 1, V: 5, X: 10, L: 50 };
/** A roman numeral of the headings' letters, read. */
function romanValue(numeral) {
    let total = 0;
    for (let i = 0; i < numeral.length; i++) {
        const value = ROMAN[numeral[i]];
        const next = ROMAN[numeral[i + 1]] ?? 0;
        total += value < next ? -value : value;
    }
    return total;
}

/** The index of the one line of `lines` equal to `text`, refused unless exactly one is. */
function onlyLine(lines, text, what) {
    const at = [];
    lines.forEach((l, i) => {
        if (l === text) at.push(i);
    });
    if (at.length !== 1) throw new Error(`${what}: expected exactly one line "${text}", found ${at.length}`);
    return at[0];
}

const SMALL_PRINT_END = '*END*THE SMALL PRINT! FOR PUBLIC DOMAIN ETEXTS*Ver.04.29.93*END*';
const COMMEDIA_CLOSE = 'End of the Project Gutenberg Etext of The Divine Comedy of Dante';
const COMMEDIA_APPENDIX = 'APPENDIX';
const CANTO_HEADING = /^(Inferno|Purgatorio|Paradiso): Canto ([IVXL]+)$/;
/** The cantica header that closes the Inferno's last canto and the Purgatorio's, in its order. */
const CANTICA_HEADER = ['The Divine Comedy', 'translated by Henry Wadsworth Longfellow', "(e-text courtesy ILT's Digital Dante Project)"];
const CANTICA_KEY = { Inferno: 'INFERNO', Purgatorio: 'PURGATORIO', Paradiso: 'PARADISO' };
const NEXT_CANTICA = { INFERNO: 'PURGATORIO', PURGATORIO: 'PARADISO' };

/**
 * The Commedia's cantos, stripped (the header's specification): a map from `INFERNO:3` to the canto's lines, each
 * trimmed, blank lines dropped. Throws naming what did not strip as specified.
 */
function stripCommedia(raw) {
    const lines = normaliseNewlines(raw).split('\n');
    const start = onlyLine(lines, SMALL_PRINT_END, 'the Commedia') + 1;
    const close = onlyLine(lines, COMMEDIA_CLOSE, 'the Commedia');
    const body = lines.slice(start, close);
    const appendix = onlyLine(body, COMMEDIA_APPENDIX, 'the Commedia');
    const headings = [];
    body.forEach((l, i) => {
        if (CANTO_HEADING.test(l)) headings.push(i);
    });
    if (headings.length === 0 || headings[headings.length - 1] > appendix) throw new Error('the Commedia: its cantos do not end at the APPENDIX line');
    const cantos = new Map();
    headings.forEach((h, k) => {
        const [, canticaName, numeral] = CANTO_HEADING.exec(body[h]);
        const cantica = CANTICA_KEY[canticaName];
        const canto = romanValue(numeral);
        const end = k + 1 < headings.length ? headings[k + 1] : appendix;
        let kept = body
            .slice(h + 1, end)
            .map((l) => l.trim())
            .filter((l) => l !== '');
        const last = cantica !== 'PARADISO' && canto === CANTO_LINE_COUNTS[cantica].length;
        if (last) {
            const trailer = [...CANTICA_HEADER, NEXT_CANTICA[cantica]];
            const tail = kept.slice(-trailer.length);
            if (tail.join('\n') !== trailer.join('\n')) throw new Error(`the Commedia: the last canto of the ${cantica} does not end with the cantica header`);
            kept = kept.slice(0, -trailer.length);
        }
        // A translator's footnote: from a line opening "* " to the canto's end, with the "*" that marks its place at the
        // end of the line it glosses. The file has one (Purg. 26, Arnaut's Provencal rendered in English).
        const note = kept.findIndex((l) => l.startsWith('* '));
        if (note >= 0) {
            const marked = kept.slice(0, note).filter((l) => l.endsWith('*'));
            if (marked.length !== 1) throw new Error(`the Commedia: ${cantica} canto ${canto} has a footnote with ${marked.length} marks`);
            kept = kept.slice(0, note).map((l) => (l.endsWith('*') ? l.slice(0, -1).trimEnd() : l));
        }
        for (const l of kept) {
            if (CANTICA_HEADER.includes(l)) throw new Error(`the Commedia: a cantica header line inside ${cantica} canto ${canto}`);
            if (l.includes('*')) throw new Error(`the Commedia: an asterisk left in ${cantica} canto ${canto}`);
        }
        const key = `${cantica}:${canto}`;
        if (cantos.has(key)) throw new Error(`the Commedia: two headings for ${key}`);
        cantos.set(key, kept);
    });
    return cantos;
}

const ODYSSEY_START = '*** START OF THIS PROJECT GUTENBERG EBOOK THE ODYSSEY ***';
const ODYSSEY_END = '*** END OF THIS PROJECT GUTENBERG EBOOK THE ODYSSEY ***';
const BOOK_HEADING = /^Book ([IVXL]+)$/;
const FOOTNOTE_MARKER = /\{\d+\}/g;
/**
 * Butler's square brackets: around words he supplied ("[do not]") and around lines he took for an interpolation
 * ("[in another man's ship, … will come true]"). They are his apparatus, not the story's words, and a bracket opened in
 * one paragraph and closed in another left a quote that runs across it unlocatable, so the brackets go and their words
 * stay. A `[Greek]` placeholder is no editorial bracket: it is left whole, so the remnant check still refuses it.
 */
const EDITORIAL_BRACKET = /\[(?!Greek\])|(?<!\[Greek)\]/g;

/**
 * The Odyssey's books, stripped (the header's specification): one array a book, of its paragraphs, ¶0 the book's
 * argument. Throws naming what did not strip as specified.
 */
function stripOdyssey(raw) {
    const lines = normaliseNewlines(raw).split('\n');
    const start = onlyLine(lines, ODYSSEY_START, 'the Odyssey') + 1;
    const end = onlyLine(lines, ODYSSEY_END, 'the Odyssey');
    const body = lines.slice(start, end);
    const footnotes = body.findIndex((l) => l.trim() === 'FOOTNOTES');
    if (footnotes < 0) throw new Error('the Odyssey: no FOOTNOTES heading');
    const headings = [];
    body.forEach((l, i) => {
        if (BOOK_HEADING.test(l)) headings.push(i);
    });
    if (headings.length === 0 || headings[headings.length - 1] > footnotes) throw new Error('the Odyssey: its books do not end at the FOOTNOTES heading');
    const books = [];
    headings.forEach((h, k) => {
        const book = romanValue(BOOK_HEADING.exec(body[h])[1]);
        if (book !== k + 1) throw new Error(`the Odyssey: book ${book} where book ${k + 1} was due`);
        const stop = k + 1 < headings.length ? headings[k + 1] : footnotes;
        const paragraphs = body
            .slice(h + 1, stop)
            .join('\n')
            .split(/\n[ \t]*\n/)
            .map((p) => p.replace(FOOTNOTE_MARKER, '').replace(EDITORIAL_BRACKET, '').replace(/\s+/g, ' ').trim())
            .filter((p) => p !== '');
        books.push(paragraphs);
    });
    return books;
}

/**
 * What the counts say against the vocabulary's: every canto of `CANTO_LINE_COUNTS` and every book of
 * `BUTLER_PARAGRAPH_COUNTS` present with exactly its lines or paragraphs (¶0 not counted), and nothing else.
 */
function countProblems(cantos, books) {
    const problems = [];
    let expectedCantos = 0;
    for (const [cantica, counts] of Object.entries(CANTO_LINE_COUNTS)) {
        counts.forEach((n, i) => {
            expectedCantos++;
            const got = cantos.get(`${cantica}:${i + 1}`);
            if (got === undefined) problems.push(`${cantica} canto ${i + 1} is missing`);
            else if (got.length !== n) problems.push(`${cantica} canto ${i + 1} has ${got.length} lines, not ${n}`);
        });
    }
    if (cantos.size !== expectedCantos) problems.push(`the Commedia has ${cantos.size} cantos, not ${expectedCantos}`);
    if (books.length !== BUTLER_PARAGRAPH_COUNTS.length) problems.push(`the Odyssey has ${books.length} books, not ${BUTLER_PARAGRAPH_COUNTS.length}`);
    BUTLER_PARAGRAPH_COUNTS.forEach((n, i) => {
        const got = books[i];
        if (got !== undefined && got.length - 1 !== n) problems.push(`book ${i + 1} has ${got.length - 1} paragraphs after its argument, not ${n}`);
    });
    return problems;
}

/** The kept texts that still hold a remnant, named by unit. */
function remnantProblems(cantos, books) {
    const problems = [];
    for (const [key, lines] of cantos) if (lines.some((l) => REMNANTS.test(l))) problems.push(`${key} holds a remnant of the archive`);
    books.forEach((paragraphs, i) => {
        if (paragraphs.some((p) => REMNANTS.test(p))) problems.push(`book ${i + 1} holds a remnant of the archive`);
    });
    return problems;
}

/** One excerpt's text, cut from the stripped units (the header's joins). Throws when its passage is no place in the work. */
function cutExcerpt(entry, cantos, books) {
    const p = entry.passage;
    if (p.work === 'ODYSSEY') {
        const paragraphs = books[p.book - 1];
        const [first, last] = p.paragraphs;
        if (paragraphs === undefined || first < 0 || last < first || last >= paragraphs.length) throw new Error(`${entry.id}: no such paragraphs in book ${p.book}`);
        return paragraphs.slice(first, last + 1).join('\n\n');
    }
    const lines = cantos.get(`${p.cantica}:${p.canto}`);
    const [first, last] = p.lines;
    if (lines === undefined || first < 1 || last < first || last > lines.length) throw new Error(`${entry.id}: no such lines in ${p.cantica} canto ${p.canto}`);
    return lines.slice(first - 1, last).join('\n');
}

/** Why one excerpt's text may not be written, or nothing. */
function excerptProblems(id, text) {
    const problems = [];
    if (text.length > EXCERPT_MAX_CHARS) problems.push(`${id} is ${text.length} characters, past ${EXCERPT_MAX_CHARS}`);
    if (text !== text.trim() || text === '') problems.push(`${id} is empty or has whitespace at its start or end`);
    if (REMNANTS.test(text)) problems.push(`${id} holds a remnant of the archive`);
    if (DOTTED_NUMBER.test(text)) problems.push(`${id} holds a bare number.number`);
    return problems;
}

/** A buffer's SHA-256, in hex. */
function sha256(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

/** A source's bytes verified against its pin, then read as text (both files are pure ASCII). */
function verifiedText(source, bytes) {
    const got = sha256(bytes);
    if (got !== source.sha256) throw new Error(`${source.file}: SHA-256 ${got}, not the pinned ${source.sha256}`);
    return bytes.toString('utf8');
}

/** One source fetched once: no redirect, bounded, with a deadline. */
async function fetchSource(source) {
    const response = await fetch(source.url, { redirect: 'error', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`${source.file}: the mirror answered ${response.status}`);
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > SOURCE_MAX_BYTES) throw new Error(`${source.file}: ${declared} bytes declared, past ${SOURCE_MAX_BYTES}`);
    const chunks = [];
    let total = 0;
    for await (const chunk of response.body) {
        total += chunk.length;
        if (total > SOURCE_MAX_BYTES) throw new Error(`${source.file}: past ${SOURCE_MAX_BYTES} bytes`);
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

/** Every excerpt cut from the two texts, and every problem the strip, the counts and the excerpts have. */
function buildExcerpts(commediaText, odysseyText) {
    const cantos = stripCommedia(commediaText);
    const books = stripOdyssey(odysseyText);
    const problems = [...countProblems(cantos, books), ...remnantProblems(cantos, books)];
    const excerpts = [];
    if (problems.length === 0) {
        for (const entry of GOLD_EXCERPTS) {
            const text = cutExcerpt(entry, cantos, books);
            problems.push(...excerptProblems(entry.id, text));
            excerpts.push({ id: entry.id, passage: entry.passage, text });
        }
    }
    return { excerpts, problems };
}

function argValue(args, name) {
    const i = args.indexOf(name);
    return i < 0 ? null : (args[i + 1] ?? null);
}

async function main(args) {
    // The repository is two directories above scripts/patterns.
    const root = resolve(__dirname, '..', '..');
    const from = argValue(args, '--from');
    const out = join(root, 'src', 'lib', 'patterns', 'dissect', 'evals', 'gold');
    const bytes = {};
    for (const [work, source] of Object.entries(SOURCES)) {
        bytes[work] = from === null ? await fetchSource(source) : readFileSync(join(from, source.file));
    }
    const commedia = verifiedText(SOURCES.COMMEDIA, bytes.COMMEDIA);
    const odyssey = verifiedText(SOURCES.ODYSSEY, bytes.ODYSSEY);
    const { excerpts, problems } = buildExcerpts(commedia, odyssey);
    if (problems.length > 0) {
        process.stderr.write(`nothing written:\n${problems.map((p) => `  ${p}`).join('\n')}\n`);
        process.exit(1);
    }
    mkdirSync(out, { recursive: true });
    for (const [work, source] of Object.entries(SOURCES)) process.stdout.write(`${work} ${source.file} ${source.commit} sha256 ${source.sha256}\n`);
    for (const e of excerpts) {
        writeFileSync(join(out, `${e.id}.txt`), e.text);
        const p = e.passage;
        const where = p.work === 'ODYSSEY' ? `od.${p.book} paragraphs ${p.paragraphs.join('-')}` : `${p.cantica} ${p.canto} lines ${p.lines.join('-')}`;
        process.stdout.write(`${e.id}\t${where}\t${e.text.length}\t${sha256(Buffer.from(e.text, 'utf8'))}\n`);
    }
}

module.exports = {
    SOURCES,
    SOURCE_MAX_BYTES,
    EXCERPT_MAX_CHARS,
    CANTO_LINE_COUNTS,
    BUTLER_PARAGRAPH_COUNTS,
    REMNANTS,
    GOLD_EXCERPTS,
    normaliseNewlines,
    romanValue,
    stripCommedia,
    stripOdyssey,
    countProblems,
    remnantProblems,
    cutExcerpt,
    excerptProblems,
    sha256,
    verifiedText,
    buildExcerpts,
};

// Run only as a script: a test requires the functions above.
if (require.main === module) {
    main(process.argv.slice(2)).catch((err) => {
        process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
        process.exit(1);
    });
}
