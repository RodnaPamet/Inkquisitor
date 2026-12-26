/**
 * The sheets two readers label and the one a fiction editor reads (reasoning roadmap), and what scores them: the committed
 * files are what the script makes, a sheet gives nothing away, a sheet comes back from any spreadsheet, and the agreement
 * is Cohen's.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import { DetectionRecordSchema, detectionSample } from '@/lib/continuity/evals/selection/detection';
import { unexpectedPairs } from '@/lib/continuity/evals/selection/false-alarms';
import { agreementOf, compareWithRubric, kindsKey, kindsSheet, labelKey, parseCsv, readerSheet, readSheet, settledAnswers, toCsv, type LabelAnswer } from '@/lib/continuity/evals/selection/labelling';
import { PREDICATE_RELATION } from '@/lib/continuity/history-select';

const SHEETS = 'docs/reasoning/labelling';
const KEY = 'tests/fixtures/selection-detection/labelling-key.json';
const read = (file: string) => fs.readFileSync(path.resolve(file), 'utf8');
const record = DetectionRecordSchema.parse(JSON.parse(read('tests/fixtures/selection-detection/run-50140881012.json')));
const key = labelKey(record.answers);
const ids = key.map((k) => k.id);
const rows = (reader: 'A' | 'B') => parseCsv(readerSheet(key, reader)).slice(1);

const script = (...args: string[]) =>
    spawnSync(process.execPath, [path.resolve('node_modules/tsx/dist/cli.mjs'), 'scripts/selection-labels.ts', ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'test', SKIP_ENV_VALIDATION: '1', LOG_LEVEL: 'silent' } as unknown as NodeJS.ProcessEnv });

describe('the pairs', () => {
    it('are every pair the run proposed unasked and every planted one, each pair of notes once', () => {
        const unexpected = unexpectedPairs(record.answers);
        const planted = detectionSample().flatMap((c) => c.expect);
        expect([unexpected.length, planted.length]).toEqual([397, 40]);
        expect(key.reduce((n, k) => n + k.proposed.length, 0)).toBe(397);
        const pair = (a: string, b: string) => [a, b].sort().join('|');
        const inKey = key.map((k) => pair(...k.notes));
        expect(new Set(inKey).size).toBe(inKey.length);
        for (const p of unexpected) expect(inKey).toContain(pair(p.a.statement, p.b.statement));
        for (const c of detectionSample()) for (const e of c.expect) expect(inKey).toContain(pair(...([e.a, e.b].map((id) => c.facts.find((f) => f.id === id)!.statement) as [string, string])));
        expect([key.length, key.filter((k) => k.planted).length, key.filter((k) => k.rubric === 'REAL').length, key.filter((k) => k.rubric === 'ARGUABLE').length]).toEqual([135, 38, 16, 81]);
    });

    it('are numbered in an order that does not say which are planted', () => {
        const planted = key.flatMap((k, i) => (k.planted ? [i] : []));
        // Thirds of the numbering, 38 in all: a sheet made list after list would hold them in one.
        const thirds = [0, 1, 2].map((t) => planted.filter((i) => Math.floor(i / 45) === t).length);
        for (const n of thirds) expect(n).toBeGreaterThanOrEqual(7);
    });
});

describe('the sheets', () => {
    it('hold the same pairs in two different orders, with the answers empty', () => {
        const [a, b] = [rows('A'), rows('B')];
        expect(a.map((r) => r[0]).sort()).toEqual([...ids].sort());
        expect([...a].sort()).toEqual([...b].sort());
        expect(a.filter((r, i) => r[0] === b[i][0]).length).toBeLessThan(10);
        expect(a.every((r) => r.length === 5 && r[3] === '' && r[4] === '')).toBe(true);
    });

    it('say nothing of the arm, the case, the rubric, the seeding or a kind’s code; nor do the pages sent with them', () => {
        const caseIds = new Set(detectionSample().map((c) => c.id));
        const told = /newest|typed|arm\b|planted|seeded|rubric|arguable|compatible|unexpected|expected|false alarm|holdout|fresh-|\bREAL\b|labelling-key|fixtures|EVENT|KNOWLEDGE|LOCATION/;
        const files = fs.readdirSync(path.resolve(SHEETS)).sort();
        expect(files).toEqual(['instructions-kinds.md', 'instructions-pairs.md', 'kinds-of-note.csv', 'pairs-reader-a.csv', 'pairs-reader-b.csv']);
        for (const f of files) {
            const text = read(`${SHEETS}/${f}`);
            expect([f, told.exec(text)?.[0] ?? null]).toEqual([f, null]);
            for (const id of caseIds) expect(text.includes(id)).toBe(false);
        }
    });

    it('come with a page that says the computer’s answers are kept elsewhere, and shows no pair of the sheet', () => {
        const page = read(`${SHEETS}/instructions-pairs.md`);
        expect(page).toContain("A computer's own answers are kept somewhere else on purpose");
        expect(page).toContain(`with ${key.length} rows`);
        for (const k of key) for (const n of k.notes) expect(page).not.toContain(n);
        for (const w of ['yes', 'no', 'depends']) for (const f of ['pairs', 'kinds']) expect(read(`${SHEETS}/instructions-${f}.md`)).toContain(`| \`${w}\` |`);
    });

    it('name the selector’s twelve pairs of kinds in plain words, each once', () => {
        const live = [...PREDICATE_RELATION].flatMap(([a, xs]) => [...xs].filter((b) => b !== a).map((b) => [a, b].sort().join('|')));
        expect(kindsKey().map((k) => [...k.kinds].sort().join('|')).sort()).toEqual([...new Set(live)].sort());
        const sheet = parseCsv(kindsSheet()).slice(1);
        expect(sheet).toHaveLength(12);
        expect(sheet.every((r) => r[1] !== r[2] && /^[a-z][a-z' ]+$/.test(r[1]) && /^[a-z][a-z' ]+$/.test(r[2]))).toBe(true);
    });
});

describe('a sheet that comes back', () => {
    const three = ['P001', 'P002', 'P003'];
    it('is read whatever the separator, line ends, order, columns and capitals', () => {
        for (const sep of [',', ';', '\t']) {
            const text = `\uFEFF${[['Number', 'comment', 'Answer'], ['p003', '"well; now, ""this"""', ' Depends. '], ['P001', '', 'YES'], ['P002', '"two\r\nlines"', 'no'], ['', '', '']].map((r) => r.join(sep)).join('\r\n')}`;
            expect([...readSheet(text, three).answers].sort()).toEqual([['P001', 'yes'], ['P002', 'no'], ['P003', 'depends']]);
        }
    });

    it('keeps a comment, quotes and separators whole through a write and a read', () => {
        const table = [['number', 'answer'], ['a "b", c;\td', 'line\nline']];
        expect(parseCsv(toCsv(table))).toEqual(table);
    });

    it('names what cannot be used, counts what is blank, and gives back a row the person added', () => {
        const text = toCsv([['number', 'note', 'answer'], ['P001', '', 'maybe'], ['P002', '', ''], ['P002', '', 'yes'], ['P900', '', 'no'], ['', 'looks and age', 'yes']]);
        expect(readSheet(text, three)).toEqual({ answers: new Map(), blank: ['P002'], problems: ['P001: "maybe" is not yes, no or depends', 'P002: there twice', 'P900: not a number of this sheet', 'P003: missing'], added: ['looks and age / yes'] });
        expect(readSheet('one,two\nP001,yes\n', three).problems[0]).toMatch(/column names/);
    });
});

describe('the agreement', () => {
    const say = (xs: string) => new Map([...xs].map((x, i) => [`P${i}`, ({ y: 'yes', n: 'no', d: 'depends' } as const)[x as 'y' | 'n' | 'd'] as LabelAnswer]));

    it('is Cohen’s kappa: 0.4 for the textbook table, 1 when they agree, below 0 when they cross', () => {
        // 50 pairs: both yes 20, both no 15, A yes and B no 5, A no and B yes 10. Observed 0.7, by chance 0.5.
        const [a, b] = [say('y'.repeat(25) + 'n'.repeat(25)), say('y'.repeat(20) + 'n'.repeat(5) + 'y'.repeat(10) + 'n'.repeat(15))];
        const r = agreementOf(a, b);
        expect([r.pairs, r.agreed, r.disagreements.length, Number(r.kappa!.toFixed(10))]).toEqual([50, 35, 15, 0.4]);
        expect(r.table).toMatchObject({ yes: { yes: 20, no: 5, depends: 0 }, no: { yes: 10, no: 15, depends: 0 } });
        expect([agreementOf(say('ynd'), say('ynd')).kappa, agreementOf(say('yn'), say('ny')).kappa]).toEqual([1, -1]);
    });

    it('is not a number over no pair, or over one same answer throughout; a pair one reader left is not counted', () => {
        expect([agreementOf(new Map(), new Map()).kappa, agreementOf(say('yyy'), say('yyy')).kappa]).toEqual([null, null]);
        expect(agreementOf(say('ynd'), say('yn'))).toMatchObject({ pairs: 2, agreed: 2, disagreements: [] });
    });

    it('settles by the two of them, never by one alone', () => {
        const s = settledAnswers(say('ynd'), say('yyy'), new Map([['P1', 'depends']]));
        expect([[...s.answers], s.unsettled]).toEqual([[['P0', 'yes'], ['P1', 'depends']], ['P2']]);
        expect(settledAnswers(say('y'), new Map(), new Map()).unsettled).toEqual(['P0']);
    });

    it('sets the settled answers beside the rubric, by distinct pair and by how often each arm raised it', () => {
        const all = new Map(key.map((k) => [k.id, (k.planted || k.rubric === 'REAL' ? 'no' : 'depends') as LabelAnswer]));
        const r = compareWithRubric(key, all);
        expect([r.settled, r.matching, r.planted.no, r.byRubric.REAL, r.byRubric.ARGUABLE]).toEqual([97, 97, 38, { yes: 0, no: 16, depends: 0 }, { yes: 0, no: 0, depends: 81 }]);
        const total = Object.values(r.byArm).reduce((n, c) => n + c.no + c.depends, 0);
        expect(total).toBe(397);
        const none = compareWithRubric(key, new Map());
        expect([none.settled, none.byArm.TYPED.unsettled + none.byArm.NEWEST_FIRST.unsettled]).toEqual([0, 397]);
    });
});

describe('the script', () => {
    it('finds the committed sheets and key as it would write them, the key away from the sheets', () => {
        const r = script('check');
        expect([r.status, r.stderr]).toEqual([0, '']);
        expect(path.dirname(KEY)).not.toBe(SHEETS);
        expect(JSON.parse(read(KEY))).toMatchObject({ readersMustNotOpenThis: true });
    }, 60_000);

    it('scores two filled sheets, writes the pairs to settle, and takes them back settled', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-labels-'));
        const at = (f: string) => path.join(dir, f);
        try {
            const fill = (reader: 'A' | 'B', odd: ReadonlySet<string>) => toCsv([['number', 'first note', 'second note', 'answer', 'comment'], ...rows(reader).map((r) => [r[0], r[1], r[2], key.find((k) => k.id === r[0])!.rubric === 'ARGUABLE' ? (odd.has(r[0]) ? 'yes' : 'depends') : 'no', ''])]);
            const odd = new Set(key.filter((k) => k.rubric === 'ARGUABLE').slice(0, 3).map((k) => k.id));
            fs.writeFileSync(at('a.csv'), fill('A', new Set()));
            fs.writeFileSync(at('b.csv'), fill('B', odd));
            const first = script('score', '--a', at('a.csv'), '--b', at('b.csv'), '--out', at('settle.csv'));
            expect([first.status, first.stderr]).toEqual([0, '']);
            expect(first.stdout).toContain('Both readers answered 135 of 135 pairs and gave the same answer to 132.');
            expect(first.stdout).toMatch(/Cohen's kappa: 0\.9\d, over 135 pairs\./);
            expect(first.stdout).toContain('To settle between them: 3 (');
            const settle = parseCsv(fs.readFileSync(at('settle.csv'), 'utf8'));
            expect(settle.map((r) => r.slice(3, 6))).toEqual([['reader A', 'reader B', 'answer'], ...Array.from({ length: 3 }, () => ['depends', 'yes', ''])]);
            fs.writeFileSync(at('settle.csv'), toCsv(settle.map((r, i) => (i === 0 ? r : [...r.slice(0, 5), 'yes', '']))));
            const second = script('score', '--a', at('a.csv'), '--b', at('b.csv'), '--settled', at('settle.csv'));
            expect(second.stdout).toContain('Beside the coded rubric, 135 settled pairs:');
            expect(second.stdout).toContain('the rubric says ARGUABLE: yes 3, no 0, depends 78');
            expect(second.stdout).toContain('94 of 97');

            fs.writeFileSync(at('bad.csv'), 'number,answer\nP001,perhaps\n');
            const bad = script('score', '--a', at('bad.csv'), '--b', at('b.csv'));
            expect([bad.status, bad.stdout]).toEqual([1, '']);
            expect(bad.stderr).toContain('P001: "perhaps" is not yes, no or depends');

            const kinds = parseCsv(kindsSheet());
            fs.writeFileSync(at('kinds.csv'), toCsv([...kinds.map((r, i) => (i === 0 ? r : [...r.slice(0, 3), i === 1 ? 'no' : 'yes', '', ''])), ['', 'looks', 'age', '', '', '']]));
            const k = script('kinds', '--sheet', at('kinds.csv'));
            expect([k.status, k.stderr]).toEqual([0, '']);
            expect(k.stdout).toContain(`no: ${kindsKey()[0].kinds.join(' and ')}\n`);
            expect(k.stdout).toContain("missing, in the editor's words: looks / age");
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 120_000);
});
