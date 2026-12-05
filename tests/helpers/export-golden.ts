/**
 * The export goldens (6.H-b, D42): ten synthetic manuscripts (`tests/fixtures/export-golden/manuscripts/*.json`,
 * original text) turned into the very payload the exporter builds from — each title through the title sanitiser,
 * each scene's raw HTML through the write path's sanitiser (`storableSceneHtml`, as a save stores it) and then the
 * export's reader (`sceneBlocks`) — and each built file reduced to a form a person can review in a diff:
 *
 *   DOCX, EPUB  every zip entry in archive order with its size and SHA-256; each XML / XHTML / CSS / text entry up to
 *               `INLINE_ENTRY_MAX` bytes written out, one element per line; a larger one (the very long chapter) and
 *               every binary (a font, an image) by hash alone. A numeric reference to a character is shown as the
 *               character (`readableXml`), so a golden of an Arabic or Chinese book can be read. The EPUB's header
 *               also names the fallback font
 *               families it embedded and how many characters no font draws.
 *   PDF         page count, each distinct page size (points), the embedded fonts' names (their subset tags removed),
 *               and the text of every page as pdf.js extracts it.
 *
 * `npm run export:goldens` rewrites them (`scripts/export-goldens.ts`; `-- --pdf` the PDF ones too, which need
 * Chromium and the sandbox); `tests/unit/export/golden.test.ts` and `tests/integration/export-golden.test.ts` compare.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { z } from 'zod';
import { readZip } from '@/lib/archive/zip';
import { plainLine } from '@/lib/bible/text';
import { MANUSCRIPT_PAYLOAD_VERSION, type ManuscriptPayload } from '@/lib/export/book-model';
import { buildManuscriptEpub } from '@/lib/export/epub';
import { manuscriptDocxSmf } from '@/lib/export/manuscript-docx';
import { BOOK_FONTS, DOCX_FONTS } from '@/lib/export/options';
import { TRIM_SIZE_IDS } from '@/lib/export/trim-sizes';
import { countSceneWords, storableSceneHtml } from '@/lib/manuscript/scene-html';
import { sceneBlocks } from '@/lib/manuscript/scene-blocks';
import { sanitiseManuscriptTitle } from '@/lib/manuscript/storage';

export const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'fixtures', 'export-golden');
export const MANUSCRIPTS_DIR = path.join(GOLDEN_DIR, 'manuscripts');
export const GOLDENS_DIR = path.join(GOLDEN_DIR, 'goldens');
/** The recorded time and identifier every golden is built with (a recorded version carries both). */
export const GOLDEN_AT = new Date('2026-12-05T09:00:00.000Z');
export const GOLDEN_IDENTIFIER = 'urn:uuid:0c0ffee0-6b0b-4d42-8a1e-5e7a1b2c3d4e';
/** Text entries up to this size are written out in a golden; larger ones by hash. */
export const INLINE_ENTRY_MAX = 64 * 1024;

const zipLimits = { maxEntries: 2_000, maxEntryBytes: 256 * 1024 * 1024, maxTotalBytes: 512 * 1024 * 1024, maxRatio: 100_000 };

const sceneSchema = z.object({ title: z.string().nullable(), html: z.string() }).strict();
const fixtureSchema = z
    .object({
        id: z.string().regex(/^[a-z0-9-]+$/),
        about: z.string().min(20),
        title: z.string(),
        byline: z.string().nullable(),
        bookFont: z.enum(BOOK_FONTS),
        docxFont: z.enum(DOCX_FONTS),
        trim: z.enum(TRIM_SIZE_IDS),
        parts: z.array(z.object({ title: z.string().nullable(), chapters: z.array(z.object({ title: z.string().nullable(), scenes: z.array(sceneSchema).min(1) }).strict()).min(1) }).strict()).optional(),
        generate: z
            .discriminatedUnion('kind', [
                z.object({ kind: z.literal('very-long-chapter'), seed: z.number().int(), longSceneChars: z.number().int().min(100_001) }).strict(),
                z.object({ kind: z.literal('many-sections'), seed: z.number().int(), parts: z.number().int().min(2), chapters: z.number().int().min(1), scenes: z.number().int().min(1) }).strict(),
            ])
            .optional(),
    })
    .strict()
    .refine((f) => (f.parts === undefined) !== (f.generate === undefined), 'a fixture has parts or a generator, not both');

export type GoldenFixture = z.infer<typeof fixtureSchema>;
type RawParts = NonNullable<GoldenFixture['parts']>;

export function fixtureIds(): string[] {
    return fs
        .readdirSync(MANUSCRIPTS_DIR)
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -'.json'.length))
        .sort();
}

export function readFixture(id: string): GoldenFixture {
    const fixture = fixtureSchema.parse(JSON.parse(fs.readFileSync(path.join(MANUSCRIPTS_DIR, `${id}.json`), 'utf8')));
    if (fixture.id !== id) throw new Error(`fixture ${id}.json names itself ${fixture.id}`);
    return fixture;
}

// ─── Generated text (original words, a fixed seed) ─────────────────

/** mulberry32: a small seeded generator, the same numbers on every machine. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const WORDS = (
    'tide harbour lamp keeper stair window salt rope gull stone wall wind morning evening lantern grey green bright slow ' +
    'quiet heavy careful old young the a her his their of in on under over toward against through beside climbed watched ' +
    'counted carried waited listened remembered turned opened closed lifted held kept found lost water light shadow door ' +
    'boat shore rain cloud fire hand voice letter map clock bell island cliff path field river bridge market street house'
).split(' ');

function sentence(rand: () => number): string {
    const n = 6 + Math.floor(rand() * 12);
    const words: string[] = [];
    for (let i = 0; i < n; i++) words.push(WORDS[Math.floor(rand() * WORDS.length)]);
    const s = words.join(' ');
    return s[0].toUpperCase() + s.slice(1) + (rand() < 0.1 ? '?' : '.');
}

function paragraphs(rand: () => number, chars: number): string {
    const out: string[] = [];
    let total = 0;
    while (total < chars) {
        const sentences: string[] = [];
        const count = 3 + Math.floor(rand() * 5);
        for (let i = 0; i < count; i++) sentences.push(sentence(rand));
        const p = sentences.join(' ');
        out.push(`<p>${p}</p>`);
        total += p.length;
    }
    return out.join('');
}

function generatedParts(g: NonNullable<GoldenFixture['generate']>): RawParts {
    const rand = seeded(g.seed);
    if (g.kind === 'very-long-chapter') {
        return [
            {
                title: null,
                chapters: [
                    {
                        title: 'The Whole Night',
                        scenes: [
                            { title: null, html: paragraphs(rand, 4_000) },
                            { title: 'Until morning', html: paragraphs(rand, g.longSceneChars) },
                            { title: null, html: paragraphs(rand, 2_000) },
                        ],
                    },
                ],
            },
        ];
    }
    const parts: RawParts = [];
    for (let p = 0; p < g.parts; p++) {
        const chapters: RawParts[number]['chapters'] = [];
        for (let c = 0; c < g.chapters; c++) {
            const scenes = [];
            for (let s = 0; s < g.scenes; s++) scenes.push({ title: (p + c + s) % 3 === 0 ? `Room ${p + 1}.${c + 1}.${s + 1}` : null, html: paragraphs(rand, 300 + Math.floor(rand() * 500)) });
            chapters.push({ title: c % 4 === 3 ? null : `Corridor ${c + 1} of wing ${p + 1}`, scenes });
        }
        parts.push({ title: p === 2 ? null : `Wing ${p + 1}`, chapters });
    }
    return parts;
}

/**
 * The payload the exporter would build from this fixture's book (`readManuscriptPayload`): titles and scene text as
 * the write paths store them, scenes read back as blocks, words counted from the stored text.
 */
export function fixturePayload(fixture: GoldenFixture): ManuscriptPayload {
    const raw = fixture.parts ?? generatedParts(fixture.generate!);
    let words = 0;
    let scenes = 0;
    const parts = raw.map((p) => ({
        title: sanitiseManuscriptTitle(p.title),
        chapters: p.chapters.map((c) => ({
            title: sanitiseManuscriptTitle(c.title),
            scenes: c.scenes.map((s) => {
                const stored = storableSceneHtml(s.html, () => false);
                const count = countSceneWords(stored);
                words += count;
                if (count > 0) scenes++;
                return { title: sanitiseManuscriptTitle(s.title), blocks: sceneBlocks(stored) };
            }),
        })),
    }));
    const byline = fixture.byline === null ? null : plainLine(fixture.byline) || null;
    return { v: MANUSCRIPT_PAYLOAD_VERSION, bookTitle: plainLine(fixture.title) || 'Untitled', byline, singleDefaultPart: parts.length === 1 && parts[0].title === null, parts, words, scenes };
}

// ─── Reducing a file to a golden ────────────────────────────────────

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const TEXT_ENTRY = /\.(xml|xhtml|html|opf|ncx|css|rels|txt)$|^mimetype$|^\[Content_Types\]\.xml$/;

/**
 * Numeric character references to characters past Latin-1's controls written as themselves (`&#x5D7;` → `ח`), so a
 * golden of an Arabic or a Chinese book can be read; markup's own escapes (`&lt;`, `&amp;`, `&#60;`) stay as they are.
 */
export function readableXml(xml: string): string {
    return xml.replace(/&#x([0-9A-Fa-f]{2,6});|&#([0-9]{3,7});/g, (whole, hex: string | undefined, dec: string | undefined) => {
        const cp = hex !== undefined ? parseInt(hex, 16) : Number(dec);
        return cp >= 0xa0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : whole;
    });
}

/** XML as one element per line (a break between every `><`), so a diff points at the element that moved. */
export function linedXml(xml: string): string {
    return readableXml(xml).replace(/\r\n?/g, '\n').replace(/>\s*</g, '>\n<');
}

/** A zip (DOCX, EPUB) as a reviewable text: every entry in order, text entries written out up to the bound. */
export function zipGolden(bytes: Uint8Array, header: string[] = []): string {
    const files = readZip(bytes, zipLimits);
    const lines = [...header, `entries: ${files.size}`];
    for (const name of files.keys()) {
        const data = files.get(name)!;
        lines.push(`== ${name} (${data.byteLength} bytes, sha256 ${sha256(data)})`);
    }
    for (const [name, data] of files) {
        if (!TEXT_ENTRY.test(path.basename(name)) || data.byteLength > INLINE_ENTRY_MAX) continue;
        lines.push('', `--- ${name}`, linedXml(new TextDecoder('utf-8', { fatal: true }).decode(data)));
    }
    return lines.join('\n') + '\n';
}

export interface BuiltGoldens {
    docx: string;
    epub: string;
    docxBytes: Uint8Array;
    epubBytes: Uint8Array;
    /** What the EPUB embedded beside the book font. */
    fonts: { fallbacks: string[]; uncovered: number };
}

export async function buildGoldens(fixture: GoldenFixture): Promise<BuiltGoldens> {
    const m = fixturePayload(fixture);
    const docx = await manuscriptDocxSmf(m, { font: fixture.docxFont, at: GOLDEN_AT });
    const epub = await buildManuscriptEpub(m, { font: fixture.bookFont, at: GOLDEN_AT, identifier: GOLDEN_IDENTIFIER, cover: null });
    const head = (kind: string) => [`# ${fixture.id} — ${kind}, regenerate with: npm run export:goldens`, `words: ${m.words}, scenes: ${m.scenes}`];
    return {
        docx: zipGolden(docx, head(`DOCX, ${fixture.docxFont}`)),
        epub: zipGolden(epub.bytes, [...head(`EPUB, ${fixture.bookFont}`), `fallback fonts: ${epub.fonts.fallbacks.join(', ') || 'none'}`, `characters no font draws: ${epub.fonts.uncovered}`]),
        docxBytes: docx,
        epubBytes: epub.bytes,
        fonts: epub.fonts,
    };
}

export interface PdfGolden {
    pages: number;
    pageSizes: Array<[number, number]>;
    fonts: string[];
    uncoveredCharacters: number;
    text: string[];
}

/** A print PDF as its golden: pages, sizes, embedded fonts (subset tags removed) and each page's text. */
export async function pdfGolden(bytes: Uint8Array, uncovered: number): Promise<PdfGolden> {
    // The pages are read by unpdf in a child process (tests/helpers/pdf-pages.mjs): it is ESM only, which Jest's
    // CommonJS runtime cannot load.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inkquisitor-pdf-golden-'));
    try {
        const file = path.join(dir, 'interior.pdf');
        fs.writeFileSync(file, bytes);
        const out = execFileSync(process.execPath, [path.join(__dirname, 'pdf-pages.mjs'), file], { maxBuffer: 256 * 1024 * 1024 });
        const read = JSON.parse(out.toString('utf8')) as { pages: number; sizes: Array<[number, number]>; text: string[] };
        const sizes = new Map<string, [number, number]>();
        for (const size of read.sizes) sizes.set(size.join('x'), size);
        const latin1 = Buffer.from(bytes).toString('latin1');
        const fonts = [...new Set([...latin1.matchAll(/\/BaseFont\s*\/([^\s/<>[\]()]+)/g)].map((m) => m[1].replace(/^[A-Z]{6}\+/, '')))].sort();
        return { pages: read.pages, pageSizes: [...sizes.values()], fonts, uncoveredCharacters: uncovered, text: read.text };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

export function goldenPath(id: string, kind: 'docx' | 'epub' | 'pdf'): string {
    return path.join(GOLDENS_DIR, `${id}.${kind}.${kind === 'pdf' ? 'json' : 'txt'}`);
}
