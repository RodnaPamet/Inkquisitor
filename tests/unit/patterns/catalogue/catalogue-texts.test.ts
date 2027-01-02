/**
 * THE CATALOGUE'S TEXTS (Phase 8.2; D53; docs/patterns/ROADMAP.md, 8.2 "TEXTS (D53)" and "CITATIONS";
 * `scripts/patterns/build-catalogue-texts.js`; docs/patterns-catalogue.md). The committed texts are what the strip
 * makes of the two pinned files; no test reaches the network or needs the files. These hold:
 *
 *   - THE REMNANTS: nothing of the archive survives anywhere under the catalogue directory, `messages/` or `docs/user/`
 *     (the roadmap's list, case-insensitively), read from git's own file list;
 *   - THE COUNTS: every canto's lines are the vocabulary's (Inferno 1 is 136, the poem 14,233) and every book's
 *     paragraphs, ¶0 not counted, are Butler's;
 *   - THE UNITS: the text files are exactly `catalogueWorkUnits`' keys, one file a unit, nothing beside them;
 *   - THE INDEX: `texts.json` names every file with its SHA-256 and count, and each `WORK.md` the same hashes;
 *   - THE OFFSETS: every gold excerpt (8.1), cut from these files by its passage, is byte for byte its pinned SHA-256,
 *     so a quote placed in an excerpt is placed in its unit;
 *   - THE SIZE CAP: the measured size plus 25 %;
 *   - the builder's own functions over planted inputs (a remnant, whitespace, a carriage return).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, repoRelativeFiles } from '../../../helpers/repo-files';
import goldSet from '@/lib/patterns/dissect/evals/gold-set.json';
import textsIndex from '@/lib/patterns/catalogue/texts.json';
import { catalogueWorkUnits } from '@/lib/patterns/input-shape';
import { BUTLER_PARAGRAPHS, CANTO_LINES } from '@/lib/patterns/vocabulary';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const builder = require('../../../../scripts/patterns/build-catalogue-texts.js') as {
    unitProblems(unit: { key: string; text: string }): string[];
    catalogueUnits(cantos: Map<string, string[]>, books: string[][]): { work: string; key: string; file: string; text: string; count: number }[];
    workMarkdown(work: 'COMMEDIA' | 'ODYSSEY', units: { work: string; key: string; text: string; count: number }[]): string;
};

const CATALOGUE = 'src/lib/patterns/catalogue';
const TEXT_FILE = /^src\/lib\/patterns\/catalogue\/works\/(commedia|odyssey)\/text\/([a-z]+\.\d+)\.txt$/;

/**
 * The roadmap's list (8.2 "TEXTS"), matched case-insensitively: the archive, its markers, its credits, its volunteers.
 * "etext" is matched as a word (with or without its hyphen, singular or plural), as the strip's own remnant list matches
 * it: as a bare substring it is inside Butler's "pretext" and the catalogue's own `noteText` key.
 */
const REMNANTS: readonly RegExp[] = [
    /gutenberg/i,
    /pglaf/i,
    /\be-?texts?\b/i,
    /small print/i,
    /\*\*\*\s*(?:start|end)\b/i,
    /produced by/i,
    /prepared by/i,
    /digital dante/i,
    /dennis mccarthy/i,
    /jim tinsley/i,
    /michael s\.?\s*hart/i,
];

/**
 * The catalogue's measured size when it was built (the 124 text files, the two WORK.md and texts.json, in bytes), and
 * the cap: that plus 25 %. A larger catalogue is a change somebody must make here on purpose.
 */
const MEASURED_CATALOGUE_BYTES = 1_248_754;
const CATALOGUE_CAP_BYTES = Math.floor(MEASURED_CATALOGUE_BYTES * 1.25);

const read = (file: string): string => readFileSync(join(REPO_ROOT, file), 'utf8');
const sha256 = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

const files = repoRelativeFiles();
const catalogueFiles = files.filter((f) => f.startsWith(`${CATALOGUE}/`));
const textFiles = catalogueFiles.filter((f) => TEXT_FILE.test(f));
const unitText = (key: string): string => {
    const dir = key.startsWith('od.') ? 'odyssey' : 'commedia';
    return read(`${CATALOGUE}/works/${dir}/text/${key}.txt`);
};

describe('the catalogue texts hold no remnant of the archive', () => {
    const population = files.filter((f) => f.startsWith(`${CATALOGUE}/`) || f.startsWith('messages/') || f.startsWith('docs/user/'));

    it('reads a population that holds every text file', () => {
        expect(textFiles).toHaveLength(124);
        expect(population.length).toBeGreaterThan(textFiles.length);
    });

    it.each(REMNANTS.map((r) => [String(r), r] as const))('no file of the catalogue, messages/ or docs/user/ matches %s', (_name, pattern) => {
        const hits = population.filter((f) => pattern.test(read(f)));
        expect(hits).toEqual([]);
    });

    it('names the archive nowhere in its directory names or file names either', () => {
        for (const f of catalogueFiles) for (const r of REMNANTS) expect(r.test(f)).toBe(false);
    });
});

describe('the texts count as the vocabulary says', () => {
    it('gives every canto its lines: Inferno 1 is 136, the poem 14,233', () => {
        let total = 0;
        for (const [cantica, prefix] of [
            ['INFERNO', 'inf'],
            ['PURGATORIO', 'purg'],
            ['PARADISO', 'par'],
        ] as const) {
            CANTO_LINES[cantica].forEach((n, i) => {
                const lines = unitText(`${prefix}.${i + 1}`).split('\n');
                expect({ canto: `${prefix}.${i + 1}`, lines: lines.length }).toEqual({ canto: `${prefix}.${i + 1}`, lines: n });
                expect(lines.every((l) => l !== '' && l === l.trim())).toBe(true);
                total += lines.length;
            });
        }
        expect(unitText('inf.1').split('\n')).toHaveLength(136);
        expect(total).toBe(14_233);
    });

    it("gives every book Butler's paragraphs, the argument ¶0 not counted", () => {
        BUTLER_PARAGRAPHS.forEach((n, i) => {
            const paragraphs = unitText(`od.${i + 1}`).split('\n\n');
            expect({ book: i + 1, paragraphs: paragraphs.length - 1 }).toEqual({ book: i + 1, paragraphs: n });
            expect(paragraphs.every((p) => p !== '' && !p.includes('\n') && p === p.trim())).toBe(true);
        });
    });

    it('keeps no carriage return and no line break at either end', () => {
        for (const f of textFiles) {
            const t = read(f);
            expect(t.includes('\r')).toBe(false);
            expect(t).toBe(t.trim());
        }
    });
});

describe('the text files are exactly the units', () => {
    it('one file a unit of catalogueWorkUnits, and nothing beside them', () => {
        const byWork = (dir: string) =>
            textFiles
                .map((f) => TEXT_FILE.exec(f)!)
                .filter((m) => m[1] === dir)
                .map((m) => m[2])
                .sort();
        expect(byWork('commedia')).toEqual([...catalogueWorkUnits('COMMEDIA')].sort());
        expect(byWork('odyssey')).toEqual([...catalogueWorkUnits('ODYSSEY')].sort());
        // The catalogue's own code sits beside its data, at the top of the directory (8.2's review; its mount gate), never
        // among a work's files.
        const code = new RegExp(`^${CATALOGUE}/[a-z-]+\\.ts$`);
        // Beside a work's texts, only its reading, its record and the owner's review of it (8.2).
        const reading = new RegExp(`^${CATALOGUE}/works/(commedia|odyssey)/(candidate|dissection-record|review)\\.json$`);
        const other = catalogueFiles.filter((f) => !TEXT_FILE.test(f) && !code.test(f) && !reading.test(f));
        expect(other.sort()).toEqual([`${CATALOGUE}/texts.json`, `${CATALOGUE}/works/commedia/WORK.md`, `${CATALOGUE}/works/odyssey/WORK.md`]);
    });
});

describe('the index and WORK.md pin every file', () => {
    it('texts.json names every file once, in catalogue order, with its SHA-256 and count', () => {
        expect(textsIndex.format).toBe('inkquisitor-pattern-catalogue-texts/1');
        expect(textsIndex.commedia.map((e) => e.unit)).toEqual([...catalogueWorkUnits('COMMEDIA')]);
        expect(textsIndex.odyssey.map((e) => e.unit)).toEqual([...catalogueWorkUnits('ODYSSEY')]);
        for (const e of textsIndex.commedia) {
            const text = read(`${CATALOGUE}/${e.file}`);
            expect({ unit: e.unit, sha256: sha256(text), lines: text.split('\n').length }).toEqual({ unit: e.unit, sha256: e.sha256, lines: e.lines });
        }
        for (const e of textsIndex.odyssey) {
            const text = read(`${CATALOGUE}/${e.file}`);
            expect({ unit: e.unit, sha256: sha256(text), paragraphs: text.split('\n\n').length - 1 }).toEqual({ unit: e.unit, sha256: e.sha256, paragraphs: e.paragraphs });
        }
    });

    it('each WORK.md lists exactly its own files and their hashes', () => {
        for (const [dir, work] of [
            ['commedia', 'COMMEDIA'],
            ['odyssey', 'ODYSSEY'],
        ] as const) {
            const md = read(`${CATALOGUE}/works/${dir}/WORK.md`);
            const rows = [...md.matchAll(/^\| `([a-z]+\.\d+)` \| (\d+) \| `([0-9a-f]{64})` \|$/gm)].map((m) => ({ unit: m[1], sha256: m[3] }));
            const listed: readonly { unit: string; sha256: string }[] = work === 'COMMEDIA' ? textsIndex.commedia : textsIndex.odyssey;
            expect(rows).toEqual(listed.map((e) => ({ unit: e.unit, sha256: e.sha256 })));
        }
    });
});

describe('the gold excerpts are cut from these very texts', () => {
    interface GoldExcerpt {
        readonly id: string;
        readonly sha256: string;
        readonly key: string;
        readonly passage: { readonly work: string; readonly paragraphs?: readonly number[]; readonly lines?: readonly number[] };
    }
    const excerpts = (goldSet as unknown as { excerpts: readonly GoldExcerpt[] }).excerpts;

    it('every excerpt, cut by its passage from its unit, has its pinned SHA-256', () => {
        expect(excerpts.length).toBeGreaterThan(0);
        for (const e of excerpts) {
            const text = unitText(e.key);
            const cut =
                e.passage.work === 'ODYSSEY'
                    ? text
                          .split('\n\n')
                          .slice(e.passage.paragraphs![0], e.passage.paragraphs![1] + 1)
                          .join('\n\n')
                    : text
                          .split('\n')
                          .slice(e.passage.lines![0] - 1, e.passage.lines![1])
                          .join('\n');
            expect({ id: e.id, sha256: sha256(cut) }).toEqual({ id: e.id, sha256: e.sha256 });
        }
    });
});

describe('the catalogue stays within its size cap', () => {
    it(`is at most ${CATALOGUE_CAP_BYTES} bytes (the measured size plus 25 %)`, () => {
        // The texts as measured: the 124 text files, the two WORK.md and texts.json. A reading is bounded by its own
        // cap (CANDIDATE_FILE_MAX_BYTES), so it is not counted here.
        const measured = catalogueFiles.filter((f) => TEXT_FILE.test(f) || f.endsWith('/WORK.md') || f === `${CATALOGUE}/texts.json`);
        const size = measured.reduce((n, f) => n + readFileSync(join(REPO_ROOT, f)).length, 0);
        expect(size).toBeLessThanOrEqual(CATALOGUE_CAP_BYTES);
    });
});

describe("the builder's own checks", () => {
    it('refuses a unit with a remnant, whitespace at an end, a carriage return or nothing in it', () => {
        expect(builder.unitProblems({ key: 'inf.1', text: 'Midway upon the journey' })).toEqual([]);
        expect(builder.unitProblems({ key: 'inf.1', text: 'This Etext was made' })).toEqual(['inf.1 holds a remnant of the archive']);
        expect(builder.unitProblems({ key: 'inf.1', text: ' lead' })).toEqual(['inf.1 is empty or has whitespace at its start or end']);
        expect(builder.unitProblems({ key: 'inf.1', text: '' })).toEqual(['inf.1 is empty or has whitespace at its start or end']);
        expect(builder.unitProblems({ key: 'inf.1', text: 'a\r\nb' })).toEqual(['inf.1 holds a carriage return']);
    });

    it('joins a canto by line and a book by paragraph, and names each file for its unit', () => {
        const cantos = new Map<string, string[]>();
        for (const [cantica, n] of [
            ['INFERNO', 34],
            ['PURGATORIO', 33],
            ['PARADISO', 33],
        ] as const)
            for (let i = 1; i <= n; i++) cantos.set(`${cantica}:${i}`, [`${cantica} ${i} one`, `${cantica} ${i} two`]);
        const books = Array.from({ length: 24 }, (_, i) => [`ARGUMENT ${i + 1}`, `first ${i + 1}`, `second ${i + 1}`]);
        const units = builder.catalogueUnits(cantos, books);
        expect(units.map((u) => u.key)).toEqual([...catalogueWorkUnits('COMMEDIA'), ...catalogueWorkUnits('ODYSSEY')]);
        expect(units[0]).toEqual({ work: 'COMMEDIA', key: 'inf.1', file: 'works/commedia/text/inf.1.txt', text: 'INFERNO 1 one\nINFERNO 1 two', count: 2 });
        expect(units[100]).toEqual({ work: 'ODYSSEY', key: 'od.1', file: 'works/odyssey/text/od.1.txt', text: 'ARGUMENT 1\n\nfirst 1\n\nsecond 1', count: 2 });
        cantos.delete('PARADISO:33');
        expect(() => builder.catalogueUnits(cantos, books)).toThrow('the strip holds no PARADISO canto 33');
    });

    it("writes no archive's name into a WORK.md", () => {
        const md = builder.workMarkdown('ODYSSEY', [{ work: 'ODYSSEY', key: 'od.1', text: 'x', count: 0 }]);
        for (const r of REMNANTS) expect(r.test(md)).toBe(false);
        expect(md).toContain('Samuel Butler');
    });
});
