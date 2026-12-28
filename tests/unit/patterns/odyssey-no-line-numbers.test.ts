/**
 * NO LINE NUMBER OF THE ODYSSEY COMES BACK (D53). The owner's decision cites Butler's Odyssey by book and paragraph,
 * with no Greek line numbers in v1, and uses nothing of Perseus's CC BY-SA encoding of the Greek. Phase 8.0 first kept
 * a Greek line range on every Odyssey passage as a checking fact, and the hand-entered Odyssey dissection placed each
 * occurrence by its first Greek line. Both were removed; this test fails when a line range returns, in each way an
 * honest edit would bring one back:
 *   - the type: `OdysseyPassage` has exactly `work`, `book` and `paragraphs` (the checker holds it);
 *   - the data: every Odyssey passage of the vocabulary, and every one in a JSON file under `src/lib/patterns` or
 *     `tests/fixtures/patterns`, has exactly those members at run time, and no JSON key there speaks of the Greek;
 *   - the source: no object literal under `src/lib/patterns` that says `work: 'ODYSSEY'` holds any other member (read
 *     from the syntax tree, so formatting cannot move one and a comment cannot pass for one; a spread it cannot read
 *     fails it), and the vocabulary's `od` helper is never called with more than a book and two paragraphs;
 *   - the words: no file of the pattern work (everything under `src/lib/patterns`, `tests/fixtures/patterns` and
 *     `tests/unit/patterns`, this one apart, and the pattern wording counsel reviews wherever it lives, every file
 *     `isPatternReviewedPath` covers: the pattern messages, the help guide and its how-tos, each held the day it
 *     lands) names Murray, speaks of a Greek line, or writes a citation of the Odyssey by book and line in the form the
 *     research cites the poem (`Od. 12.165–200`) or a classical edition does (`Odyssey 12.165`, `Od. XII.165`,
 *     `Od. xii.165`, `Od. 12, 165`: a book in figures or in roman numerals of either case, a full stop, colon or comma,
 *     a line; or a dash or a slash and a line no book has, `Odyssey 12–165`, `Odyssey 12/165`, since `Od. 9–12` is a
 *     range of books; the numeral written straight after the name too, `OdXII.165`, `Odxii.165`, when some book or
 *     canto has it, so `Odil, 3 apples` is a name; each line read folded, so a full-width figure is a figure), which is
 *     how one came back in a reviewed table's reason: copied from
 *     `docs/patterns/research/two-works.md`, which cites the Greek lines first and Butler's paragraphs after;
 *   - the strings: every string value of the pattern JSON (the same population's), read once parsed (so an escape
 *     cannot hide one), and every string and template literal of the pattern work's TypeScript (`src/lib/patterns`:
 *     the vocabulary's definitions today, the generator's wording and the label refusals once built), read once
 *     cooked, is held to the same citation shape, and a bare `number.number` there ("as Circe warns
 *     (12.39–54)", the research's other form) is refused as one that may be a book and line of the Odyssey, unless it
 *     is a Commedia citation (`Inf.`, `Purg.` or `Par.`, or the cantica's name, before it), a stable key's own number
 *     (`od.12.14.song`, `inf.3`), a subphase or a range of them (`8.0`, `8.3–8.4`), or a number no book or canto has
 *     (`0.75`, `35.2`, a version `1.2.3`). A follow-on `canto.line` after a Commedia citation ("Purg. 5.28–30 and
 *     3.100–102") is refused too: read alone it is a book and line, so the fix is to write its cantica again;
 *   - the refusals: the input shape (ODYSSEY_CITED_BY_LINE) and the vocabulary's structural rules each refuse an
 *     Odyssey passage that carries a line range, by name.
 * The shapes the words and strings rules read are defined once, in `src/lib/patterns/line-citations.ts`, which the
 * dissection's validator reads too (its LINE_CITATION refusal of a gloss, D72, with shapes of its own this guard never
 * reads: a verse or line number, a colon pair, a roman book and line, the Commedia's forms). Those gloss shapes are a
 * heuristic that refuses in doubt. Most of its exemptions are narrow and conjunctive: a regnal number's shape (a count
 * word after the number AND a name word before a numeral of two letters or more; before a single-letter numeral, the
 * count word and no cantica's English name), a plural count noun or unit after "verse N" or "line N", a colon pair
 * whose first number is past every book and canto, a roman numeral past XXXIV or not well formed (also one written
 * straight after a work's or a cantica's name, "Odil", "Parc"), a cantica abbreviation in the spaced form only with
 * its full stop, and a contraction's full stop (never a quoted abbreviation, "'vv. 160"). Two are broad and are
 * accepted misses: a colon pair whose second part is one digit ("1:1", an opening line) and one that reads as a clock
 * time ("9:45"). Some innocent text is still refused (a decimal, a time written with a dot, a colon ratio or score
 * such as "30:28" or "1:100", a section number) and some real citations still pass (those two, a cantica's English
 * name with Arabic numbers), as that module's header lists. That module spells the refused words,
 * so the words rule leaves it out (`WORDS_RULE_EXEMPT`, its one exemption besides this file), and every other rule
 * still reads it. D72 also leaves the two record files out of the STRINGS rule alone, BY NAME: `evaluation-record.json`
 * and `gold-answers.json` under an `evals` directory of `src/lib/patterns` (`STRINGS_RULE_EXEMPT`), whether a
 * structural record or a model's (the guard reads no generator), since they hold raw answers; the words rule and the
 * data walk's member and key rules still read them.
 * The population comes from git (`tests/helpers/repo-files.ts`), each scan states how much it read so that reading
 * nothing cannot pass, and each detector is shown to catch what it is for. Like every structural guard here it is
 * written against the honest mistake (owner decision 14, 2026-12-23): a bare `book.line` in a TypeScript comment, or
 * a citation spelled out in words ("book twelve, line 165"), is the review's to catch, not this test's.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';
import { isPatternReviewedPath } from '@/lib/launch/repo-facts';
import { passagePlaces } from '@/lib/patterns/input-shape';
import { lineCitationProblem, stringLineCitation } from '@/lib/patterns/line-citations';
import { vocabularyProblems } from '@/lib/patterns/relations';
import { MOVES, TIES, type OdysseyPassage } from '@/lib/patterns/vocabulary';
import { repoFiles, repoRelative } from '../../helpers/repo-files';

/** True exactly when two types are the same (the checker, not the test run, holds this). */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** The members an Odyssey passage holds, and nothing else (D53). */
const ODYSSEY_MEMBERS: readonly string[] = ['book', 'paragraphs', 'work'];

/**
 * Why a string value of the pattern JSON or TypeScript brings a line of the Odyssey back, or null: the strings rule of
 * `src/lib/patterns/line-citations.ts`, the one definition the dissection's validator reads too (D72), worded here.
 */
function stringLineProblem(value: string): string | null {
    const found = stringLineCitation(value);
    if (found === null) return null;
    if (found.kind === 'ODYSSEY_LINE') return 'cites the Odyssey by book and line';
    return `holds a bare number.number (${found.number}), which may be a book and line of the Odyssey: write the cantica before a Commedia citation (Inf., Purg. or Par., or its name), or cite the Odyssey by Butler's paragraph`;
}

const THIS_FILE = repoRelative(__filename);

// ─── The detectors ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Every object in a JSON value that names the Odyssey as its work, every key that speaks of the Greek, and every string
 * value that cites the poem by line (`stringLineProblem`): the problems, how many passages and how many strings were read.
 */
function odysseyDataProblems(where: string, root: unknown, rules: { readonly strings: boolean } = { strings: true }): { problems: string[]; passages: number; strings: number } {
    const problems: string[] = [];
    let passages = 0;
    let strings = 0;
    const walk = (v: unknown, path: string) => {
        if (typeof v === 'string') {
            strings++;
            const why = rules.strings ? stringLineProblem(v) : null;
            if (why !== null) problems.push(`${where} ${path}: a string that ${why}`);
        } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
        else if (v !== null && typeof v === 'object') {
            const record = v as Record<string, unknown>;
            if (record.work === 'ODYSSEY') {
                passages++;
                const extra = Object.keys(record).filter((k) => !ODYSSEY_MEMBERS.includes(k));
                const missing = ODYSSEY_MEMBERS.filter((k) => !Object.prototype.hasOwnProperty.call(record, k));
                if (extra.length > 0 || missing.length > 0) problems.push(`${where} ${path}: an Odyssey passage with ${[...extra.map((k) => `a ${k} member`), ...missing.map((k) => `no ${k}`)].join(', ')}`);
            }
            for (const [k, x] of Object.entries(record)) {
                if (/greek|murray/i.test(k)) problems.push(`${where} ${path}.${k}: a key that speaks of the Greek`);
                walk(x, `${path}.${k}`);
            }
        }
    };
    walk(root, '$');
    return { problems, passages, strings };
}

/** Every Odyssey object literal in a TypeScript source with a member beyond `ODYSSEY_MEMBERS`, and every `od(...)` call of more than three arguments. */
function odysseySourceProblems(file: string, text: string): { problems: string[]; literals: number; odCalls: number } {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const problems: string[] = [];
    let literals = 0;
    let odCalls = 0;
    const at = (n: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
    const nameOf = (n: ts.PropertyName): string | null => (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isNumericLiteral(n) ? n.text : null);
    const memberName = (p: ts.ObjectLiteralElementLike): string | null => (ts.isSpreadAssignment(p) ? null : nameOf(p.name));
    const saysOdyssey = (p: ts.ObjectLiteralElementLike) =>
        ts.isPropertyAssignment(p) && nameOf(p.name) === 'work' && (ts.isStringLiteral(p.initializer) || ts.isNoSubstitutionTemplateLiteral(p.initializer)) && p.initializer.text === 'ODYSSEY';
    const visit = (node: ts.Node) => {
        if (ts.isObjectLiteralExpression(node) && node.properties.some(saysOdyssey)) {
            literals++;
            for (const p of node.properties) {
                const name = memberName(p);
                if (name === null) problems.push(`${at(p)}: an Odyssey passage with a member that cannot be read`);
                else if (!ODYSSEY_MEMBERS.includes(name)) problems.push(`${at(p)}: an Odyssey passage with a ${name} member`);
            }
        }
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'od') {
            odCalls++;
            if (node.arguments.length > 3) problems.push(`${at(node)}: od(…) with ${node.arguments.length} arguments, not a book and at most two paragraphs`);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return { problems, literals, odCalls };
}

/**
 * Every string and template literal of a TypeScript source, read once cooked (so an escape cannot hide a citation),
 * held to `stringLineProblem`: the problems and how many literals were read. A comment is not a string and is the
 * word scan's (`refusedWordsIn`); an import's module specifier is no wording and is not read.
 */
function odysseyStringLiteralProblems(file: string, text: string): { problems: string[]; strings: number } {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const problems: string[] = [];
    let strings = 0;
    const at = (n: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
    const visit = (node: ts.Node) => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) return;
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
            strings++;
            const why = stringLineProblem(node.text);
            if (why !== null) problems.push(`${at(node)}: a string that ${why}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return { problems, strings };
}

function refusedWordsIn(file: string, text: string): string[] {
    return text
        .split('\n')
        .map((line, i) => [i + 1, line] as const)
        .filter(([, line]) => lineCitationProblem(line) !== null)
        .map(([n, line]) => `${file}:${n}: ${line.trim().slice(0, 120)}`);
}

// ─── The population ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The trees of the pattern work, by repository path. */
const PATTERN_TREES: readonly string[] = ['src/lib/patterns/', 'tests/fixtures/patterns/', 'tests/unit/patterns/'];

/**
 * The files the WORDS rule leaves out, each with why; every scan but that one still reads them. This file is left out of
 * every scan, since it plants each refused shape to show its detector catches it.
 */
const WORDS_RULE_EXEMPT: Readonly<Record<string, string>> = {
    'src/lib/patterns/line-citations.ts': 'THE definition of the refused shapes and words, read by this guard and by the dissection validator: it must spell them.',
};

/**
 * D72 (the owner's decision of 2026-12-28): a model's evaluation records and gold answers, `evaluation-record.json` and
 * `gold-answers.json` under an `evals` directory anywhere under `src/lib/patterns`, are left out of the STRINGS rule
 * only. They hold a model's raw answers, which may write a bare decimal; the words rule still reads them, so does the
 * data walk's rule on an Odyssey passage's members and on a key that speaks of the Greek, and the dissection validator
 * refuses any gloss that cites a book and a line (LINE_CITATION) before it is kept.
 */
const STRINGS_RULE_EXEMPT = /^src\/lib\/patterns\/(?:[^/]+\/)*evals\/(?:evaluation-record|gold-answers)\.json$/;
const stringsRuleReads = (path: string): boolean => !STRINGS_RULE_EXEMPT.test(path);

/**
 * Of the repository's paths, the ones each scan reads: the word scan reads every file of the pattern work (its trees,
 * this file apart, and every file the pattern wording covers, `isPatternReviewedPath`, wherever it lives), but the ones
 * `WORDS_RULE_EXEMPT` names; the data walk reads that population's JSON, which is where the reviewed tables, the
 * fixtures and the pattern messages live, and holds its strings to the strings rule unless D72 exempts the file
 * (`stringsRuleReads`); the literal walk reads its TypeScript under `src/lib/patterns`. A file the wording covers is
 * held the day it lands, with no edit here.
 */
function scanPopulation(paths: readonly string[]): { words: string[]; json: string[]; typescript: string[] } {
    const files = paths.filter((p) => p !== THIS_FILE && (PATTERN_TREES.some((t) => p.startsWith(t)) || isPatternReviewedPath(p)));
    return {
        words: files.filter((p) => !Object.prototype.hasOwnProperty.call(WORDS_RULE_EXEMPT, p)),
        json: files.filter((p) => p.endsWith('.json')),
        typescript: files.filter((p) => p.startsWith('src/lib/patterns/') && p.endsWith('.ts')),
    };
}

const PATTERN_SOURCES = repoFiles({ under: 'src/lib/patterns' });
const POPULATION = scanPopulation(repoFiles().map(repoRelative));
/** The repository's root: this file is three directories below it. */
const ROOT = join(__dirname, '..', '..', '..');
const readRepo = (relative: string) => readFileSync(join(ROOT, relative), 'utf8');
const read = (f: string) => readFileSync(f, 'utf8');

describe('an Odyssey passage is its book and Butler paragraphs, and nothing of the Greek comes back (D53)', () => {
    it('the type has exactly work, book and paragraphs', () => {
        const exact: Equal<keyof OdysseyPassage, 'work' | 'book' | 'paragraphs'> = true;
        expect(exact).toBe(true);
    });

    it("every Odyssey passage of the vocabulary's moves and ties has exactly those members at run time", () => {
        const odyssey = [...MOVES, ...TIES].flatMap((d) => d.provenance.map((p) => [d.code, p] as const)).filter(([, p]) => p.work === 'ODYSSEY');
        expect(odyssey.length).toBeGreaterThan(40);
        expect(odyssey.filter(([, p]) => Object.keys(p).sort().join() !== ODYSSEY_MEMBERS.join()).map(([code]) => code)).toEqual([]);
    });

    it('every Odyssey passage in the pattern JSON (the reviewed tables, the hand-entered fixtures) has exactly those members, no key speaks of the Greek, and no string cites the poem by line', () => {
        const json = POPULATION.json;
        expect(json).toEqual(expect.arrayContaining(['tests/fixtures/patterns/odyssey.json', 'tests/fixtures/patterns/inferno.json', 'src/lib/patterns/relations/role-kinds.json']));
        let passages = 0;
        let strings = 0;
        const problems: string[] = [];
        for (const f of json) {
            const r = odysseyDataProblems(f, JSON.parse(readRepo(f)), { strings: stringsRuleReads(f) });
            passages += r.passages;
            strings += r.strings;
            problems.push(...r.problems);
        }
        expect(problems).toEqual([]);
        // The Odyssey fixture's six occurrences, one tie and one frame's two ends: a scan that read none would pass on nothing.
        expect(passages).toBeGreaterThanOrEqual(9);
        // Every reason of every reviewed table, and every key and comment of the fixtures, is a string the scan read.
        expect(strings).toBeGreaterThan(200);
    });

    it("no Odyssey object literal under src/lib/patterns holds any other member, and od(...) takes a book and at most two paragraphs", () => {
        const sources = PATTERN_SOURCES.filter((f) => f.endsWith('.ts'));
        expect(sources.map(repoRelative)).toContain('src/lib/patterns/vocabulary.ts');
        let literals = 0;
        let odCalls = 0;
        const problems: string[] = [];
        for (const f of sources) {
            const r = odysseySourceProblems(repoRelative(f), read(f));
            literals += r.literals;
            odCalls += r.odCalls;
            problems.push(...r.problems);
        }
        expect(problems).toEqual([]);
        // The `od` helper's own literal, and every Odyssey passage the vocabulary cites through it.
        expect(literals).toBeGreaterThanOrEqual(1);
        expect(odCalls).toBe([...MOVES, ...TIES].flatMap((d) => d.provenance).filter((p) => p.work === 'ODYSSEY').length);
    });

    it('no string or template literal of the pattern work\'s TypeScript cites the poem by line, or holds a bare number.number that may be one', () => {
        const sources = POPULATION.typescript;
        expect(sources).toEqual(expect.arrayContaining(['src/lib/patterns/vocabulary.ts', 'src/lib/patterns/relations.ts', 'src/lib/patterns/input-shape.ts', 'src/lib/patterns/line-citations.ts']));
        let strings = 0;
        const problems: string[] = [];
        for (const f of sources) {
            const r = odysseyStringLiteralProblems(f, readRepo(f));
            strings += r.strings;
            problems.push(...r.problems);
        }
        expect(problems).toEqual([]);
        // Every label and definition of the vocabulary is a literal the walk read: a walk that read none would pass on nothing.
        expect(strings).toBeGreaterThan(2 * ([...MOVES, ...TIES].length));
    });

    it('no file of the pattern work names Murray or speaks of a Greek line', () => {
        const files = POPULATION.words;
        expect(files.length).toBeGreaterThan(10);
        expect(files).toEqual(expect.arrayContaining(['src/lib/patterns/vocabulary.ts', 'tests/fixtures/patterns/odyssey.json', 'tests/unit/patterns/works-facts.test.ts']));
        expect(files.flatMap((f) => refusedWordsIn(f, readRepo(f)))).toEqual([]);
    });

    it('the scans read every file of the pattern work: its trees, and the pattern wording counsel reviews wherever it lives', () => {
        const planted = [
            'src/lib/patterns/vocabulary.ts',
            'src/lib/patterns/relations/role-kinds.json',
            'tests/fixtures/patterns/odyssey.json',
            'tests/unit/patterns/works-facts.test.ts',
            THIS_FILE,
            // The pattern wording outside those trees, as 8.2 and 8.H will write it: held the day it lands.
            'messages/patterns/en.json',
            'docs/user/patterns.md',
            'docs/user/how-to/patterns-recombine.md',
            'src/lib/patterns/catalogue/patterns.json',
            // The shapes' one definition: out of the words rule alone (WORDS_RULE_EXEMPT).
            'src/lib/patterns/line-citations.ts',
            // Not the pattern work's.
            'messages/en.json',
            'docs/user/the-bible.md',
            'docs/user/how-to/start-an-interview.md',
            'docs/patterns/research/two-works.md',
        ];
        expect(scanPopulation(planted)).toEqual({
            words: [
                'src/lib/patterns/vocabulary.ts',
                'src/lib/patterns/relations/role-kinds.json',
                'tests/fixtures/patterns/odyssey.json',
                'tests/unit/patterns/works-facts.test.ts',
                'messages/patterns/en.json',
                'docs/user/patterns.md',
                'docs/user/how-to/patterns-recombine.md',
                'src/lib/patterns/catalogue/patterns.json',
            ],
            json: ['src/lib/patterns/relations/role-kinds.json', 'tests/fixtures/patterns/odyssey.json', 'messages/patterns/en.json', 'src/lib/patterns/catalogue/patterns.json'],
            typescript: ['src/lib/patterns/vocabulary.ts', 'src/lib/patterns/line-citations.ts'],
        });
        // And what the repository holds today is read: every file of the trees and every reviewed-path file git lists,
        // each exemption from the words rule apart.
        const listed = repoFiles().map(repoRelative);
        const expected = listed.filter((p) => p !== THIS_FILE && !Object.prototype.hasOwnProperty.call(WORDS_RULE_EXEMPT, p) && (PATTERN_TREES.some((t) => p.startsWith(t)) || isPatternReviewedPath(p)));
        expect(POPULATION.words).toEqual(expected);
        // Each exemption names a file the repository holds, and the literal walk still reads it.
        for (const exempt of Object.keys(WORDS_RULE_EXEMPT)) {
            expect(listed).toContain(exempt);
            expect(POPULATION.typescript).toContain(exempt);
        }
        expect(listed.filter((p) => isPatternReviewedPath(p)).every((p) => POPULATION.words.includes(p))).toBe(true);
    });

    it('the input shape and the vocabulary each refuse an Odyssey passage that carries a line range, by name', () => {
        const old = { work: 'ODYSSEY', book: 11, lines: [23, 50], paragraphs: [2, 2] };
        expect(passagePlaces(old, 'passage')).toEqual({ ok: false, problems: [{ code: 'ODYSSEY_CITED_BY_LINE', path: 'passage.lines' }] });
        const move = { code: 'CALL_UP', label: 'call up', definition: 'A figure calls the dead up.', slots: [{ key: 'caller', accepts: ['CHARACTER'], required: true }], provenance: [old] };
        expect(vocabularyProblems({ moves: [move], ties: [], constraints: [] })).toEqual(['move CALL_UP: an Odyssey passage is cited by book and paragraph, never by line']);
        // Without the line range both take it.
        const cited = { work: 'ODYSSEY', book: 11, paragraphs: [2, 2] };
        expect(passagePlaces(cited, 'passage')).toEqual({ ok: true, opens: { unit: 'od.11', offset: 2 }, closes: { unit: 'od.11', offset: 2 } });
        expect(vocabularyProblems({ moves: [{ ...move, provenance: [cited] }], ties: [], constraints: [] })).toEqual([]);
    });
});

describe('the exemptions are exactly what they say (D72)', () => {
    it('only evaluation-record.json and gold-answers.json under an evals directory of src/lib/patterns leave the strings rule', () => {
        const left = [
            'src/lib/patterns/dissect/evals/evaluation-record.json',
            'src/lib/patterns/abstract/evals/evaluation-record.json',
            'src/lib/patterns/dissect/evals/gold-answers.json',
            'src/lib/patterns/evals/evaluation-record.json',
            'src/lib/patterns/a/b/evals/gold-answers.json',
        ];
        const kept = [
            // Another file of an evals directory: the set itself, written by hand.
            'src/lib/patterns/dissect/evals/pattern-dissect.json',
            'src/lib/patterns/dissect/evals/gold-set.json',
            // A record outside an evals directory, or outside src/lib/patterns.
            'src/lib/patterns/dissect/evaluation-record.json',
            'tests/fixtures/patterns/evals/evaluation-record.json',
            'src/lib/interview/packs/craft/character/evals/evaluation-record.json',
            // Names that only look like one.
            'src/lib/patterns/dissect/evals/evaluation-record.json.bak',
            'src/lib/patterns/dissect/evals/my-evaluation-record.json',
            'src/lib/patterns/dissect/notevals/evaluation-record.json',
            'src/lib/patterns/dissect/evals/gold-answers.ts',
        ];
        expect(left.map(stringsRuleReads)).toEqual(left.map(() => false));
        expect(kept.map(stringsRuleReads)).toEqual(kept.map(() => true));
    });

    it('an exempt record is still held by the words rule and by the data walk\'s member and key rules; its strings alone go unread', () => {
        const record = {
            ranAt: '2026-12-28T10:15:30.123Z',
            answers: [{ caseId: 'pd-01', output: { occurrences: [{ gloss: 'Ulysses waits at 12.39 on the shore' }] } }],
            passage: { work: 'ODYSSEY', book: 12, lines: [39, 54], paragraphs: [4, 4] },
            greekLines: [],
        };
        const exempt = odysseyDataProblems('src/lib/patterns/dissect/evals/evaluation-record.json', record, { strings: false });
        expect(exempt.problems).toEqual([
            'src/lib/patterns/dissect/evals/evaluation-record.json $.passage: an Odyssey passage with a lines member',
            'src/lib/patterns/dissect/evals/evaluation-record.json $.greekLines: a key that speaks of the Greek',
        ]);
        // The same record anywhere else: its strings are read as well, the millisecond time among them.
        const held = odysseyDataProblems('src/lib/patterns/dissect/evals/pattern-dissect.json', record, { strings: true });
        expect(held.problems.filter((p) => p.includes('a string that'))).toHaveLength(2);
        expect(held.problems.some((p) => p.includes('$.ranAt: a string that holds a bare number.number (30.123)'))).toBe(true);
        // A time in whole seconds is no bare number.number (D72: every record writes its time so).
        expect(stringLineProblem('2026-12-28T10:15:30Z')).toBeNull();
        // The words rule reads the exempt record's text as any other file's.
        expect(scanPopulation(['src/lib/patterns/dissect/evals/evaluation-record.json']).words).toEqual(['src/lib/patterns/dissect/evals/evaluation-record.json']);
    });

    it('the words rule leaves out exactly the shapes\' own definition, and nothing else of the pattern work', () => {
        expect(Object.keys(WORDS_RULE_EXEMPT)).toEqual(['src/lib/patterns/line-citations.ts']);
        for (const why of Object.values(WORDS_RULE_EXEMPT)) expect(why.length).toBeGreaterThan(40);
        // It does spell the refused words, which is why: read by the words rule, it would be refused.
        expect(refusedWordsIn('src/lib/patterns/line-citations.ts', readRepo('src/lib/patterns/line-citations.ts')).length).toBeGreaterThan(0);
    });
});

describe('each detector catches what it is for', () => {
    it('the data walk finds a line range, a missing paragraph range and a key that speaks of the Greek, at any depth', () => {
        const planted = {
            occurrences: [{ key: 'od.11.23.call', passage: { work: 'ODYSSEY', book: 11, lines: [23, 50], paragraphs: [2, 2] } }],
            frames: [{ opens: { work: 'ODYSSEY', book: 9 } }],
            notes: { greekLine: 12 },
            inferno: { work: 'COMMEDIA', cantica: 'INFERNO', canto: 1, lines: [1, 3] },
        };
        expect(odysseyDataProblems('planted.json', planted)).toEqual({
            passages: 2,
            strings: 5,
            problems: ['planted.json $.occurrences[0].passage: an Odyssey passage with a lines member', 'planted.json $.frames[0].opens: an Odyssey passage with no paragraphs', 'planted.json $.notes.greekLine: a key that speaks of the Greek'],
        });
    });

    it('the source walk finds a line member however it is written, a spread it cannot read, and an od(...) call of the old arity', () => {
        const planted = [
            "const a = { work: 'ODYSSEY', book: 5, lines: [262, 277], paragraphs: [21, 21] };",
            "const b = { 'work': `ODYSSEY`, book, 'lines': range, paragraphs };",
            "const c = { ...base, work: 'ODYSSEY' };",
            "const d = { work: 'COMMEDIA', cantica: 'INFERNO', canto: 3, lines: [1, 21] };",
            '// { work: "ODYSSEY", lines: [1, 2] } in a comment is not code',
            'const e = [od(5, 262, 277, 21), od(5, 21), od(10, 43, 45)];',
        ].join('\n');
        expect(odysseySourceProblems('planted.ts', planted)).toEqual({
            literals: 3,
            odCalls: 3,
            problems: [
                'planted.ts:1: an Odyssey passage with a lines member',
                'planted.ts:2: an Odyssey passage with a lines member',
                'planted.ts:3: an Odyssey passage with a member that cannot be read',
                'planted.ts:6: od(…) with 4 arguments, not a book and at most two paragraphs',
            ],
        });
    });

    it('the word scan finds the editor and a Greek line in any spelling, and passes the Butler citation', () => {
        expect(refusedWordsIn('a.ts', "the line range (as Murray's text is numbered)\nfine: Butler XI ¶2\nthe Greek line range\ngreek_lines: []\nGreekLines")).toEqual([
            "a.ts:1: the line range (as Murray's text is numbered)",
            'a.ts:3: the Greek line range',
            'a.ts:4: greek_lines: []',
            'a.ts:5: GreekLines',
        ]);
    });

    it('the word scan finds a citation of the Odyssey by book and line, as the research writes one and as an editor might, and passes what is not one', () => {
        const planted = [
            '"reason": "a pair of singers holds the traveller back (Od. 12.165-200)"',
            'in Od. 7.142–152 and Od. 7.155-166',
            'Odyssey 12.165',
            'Od.12.165',
            'Od. XII.165',
            'Od. xii.165',
            'Od. xii. 165',
            'Od. 12, 165',
            'Odyssey XII, 165',
            'Od.xi.23',
            'Odyssey xi.23–50',
            // A numeral written straight after the name is the book, of either case (the whole-word rule lets a name through).
            'OdXII.165',
            'Odxii.165',
            // A dash or a slash before a line no book has, and a figure written full width (read folded).
            'Odyssey 12/165',
            'Odyssey 12–165',
            'Od. 12-165',
            'Od. １２.１６５',
            'Od. 11: the consultation, cited Butler XI ¶2',
            'Odil, 3 apples is a name that begins with the letters',
            'Od. 9–12 is a frame',
            'Odyssey 10–12 and 24 hold the frame and the end',
            'the key od.12.14.song names a book and a paragraph',
            'Inf. 3.1-21 and Purg. 19.16–24',
            'Odysseus 12.4 is no citation of the poem',
        ].join('\n');
        expect(refusedWordsIn('a.ts', planted).map((h) => h.slice(0, h.indexOf(':', 5) + 1))).toEqual(['a.ts:1:', 'a.ts:2:', 'a.ts:3:', 'a.ts:4:', 'a.ts:5:', 'a.ts:6:', 'a.ts:7:', 'a.ts:8:', 'a.ts:9:', 'a.ts:10:', 'a.ts:11:', 'a.ts:12:', 'a.ts:13:', 'a.ts:14:', 'a.ts:15:', 'a.ts:16:', 'a.ts:17:']);
    });

    it('the string scan reads every JSON string once parsed: a book-and-line citation, a bare number.number, and an escaped one are refused; a Commedia citation and a key pass', () => {
        const planted = JSON.parse(
            JSON.stringify({
                rows: [
                    { reason: 'a pair of singers (Od. 12.165-200)' },
                    { reason: 'as the enchantress warns (12.39–54)' },
                    { reason: 'fine: Butler XII ¶14–16, Purg. 19.16–24, Inf. 8.13-30 and Par. 31.58–69, for 8.3 and 8.4 to decide (Phase 8.0)' },
                    { reason: 'a one-digit book and line with its range is still a line (9.5–12)' },
                    { key: 'od.12.14.song', unit: 'inf.26', at: 'inf.5.121.francesca' },
                ],
            }).replace('12.39', '12\\u002e39'),
        ) as unknown;
        const ambiguous = (n: string) =>
            `holds a bare number.number (${n}), which may be a book and line of the Odyssey: write the cantica before a Commedia citation (Inf., Purg. or Par., or its name), or cite the Odyssey by Butler's paragraph`;
        expect(odysseyDataProblems('planted.json', planted)).toEqual({
            passages: 0,
            strings: 7,
            problems: [
                'planted.json $.rows[0].reason: a string that cites the Odyssey by book and line',
                `planted.json $.rows[1].reason: a string that ${ambiguous('12.39')}`,
                `planted.json $.rows[3].reason: a string that ${ambiguous('9.5')}`,
            ],
        });
    });

    it('the literal walk reads every string and template literal of a TypeScript source once cooked, and leaves comments and module specifiers to the word scan', () => {
        const planted = [
            "import { x } from './12.39';",
            "const a = 'as Circe warns (12.39–54)';",
            "const b = `Odyssey (12.165) and ${x}, and Od. xii.165`;",
            "const c = 'as the Sirens sing (12\\u002e165)';",
            "const d = 'fine: Inf. 26.90–142, Butler XII ¶14–16, for 8.3';",
            '// a bare 12.39 in a comment is the word scan\'s, not a string',
            "const e = { definition: 'a key, od.12.14.song, and Purgatorio 19.16–24 are no line of the poem' };",
        ].join('\n');
        const ambiguous = (n: string) =>
            `holds a bare number.number (${n}), which may be a book and line of the Odyssey: write the cantica before a Commedia citation (Inf., Purg. or Par., or its name), or cite the Odyssey by Butler's paragraph`;
        expect(odysseyStringLiteralProblems('planted.ts', planted)).toEqual({
            strings: 6,
            problems: [
                `planted.ts:2: a string that ${ambiguous('12.39')}`,
                // A template's head and its tail are each read: the bare number in one, the citation in the other.
                `planted.ts:3: a string that ${ambiguous('12.165')}`,
                'planted.ts:3: a string that cites the Odyssey by book and line',
                `planted.ts:4: a string that ${ambiguous('12.165')}`,
            ],
        });
    });

    it('the string scan passes what is plainly no book and line: a Commedia citation however its cantica is written, a subphase or a range of them, and a number no book or canto has', () => {
        const passes = [
            'Inferno 26.90–142',
            'Purgatorio 19.16-24 and Paradiso 33.145',
            'Inf.  26.90 and Inf.26.90',
            'built in 8.0, read by 8.3 and 8.4',
            'since 8.0–8.2, and in 8.3-8.4',
            'a grade of 0.75',
            'pgvector 0.8.7, version 1.2.3',
            'canto 35.2 is no canto, and nor is 100.4',
        ];
        expect(passes.map((v) => [v, stringLineProblem(v)])).toEqual(passes.map((v) => [v, null]));
    });

    it('the string scan refuses, as ambiguous, what may be a book and line: a follow-on citation without its cantica, a range across phases, and a bare number in range', () => {
        const refused: [string, string][] = [
            // Read alone, the second citation is Odyssey 3.100–102; the fix is to write its cantica again.
            ['Purg. 5.28–30 and 3.100–102', '3.100'],
            ['Inferno 26.90–142, and the Sirens at 12.165', '12.165'],
            ['a range across phases, 7.4–8.0', '7.4'],
            ['a subphase number followed by a line range, 8.1–12', '8.1'],
            ['Node 24.1', '24.1'],
            ['phase 8.10', '8.10'],
            ['the inferno 26.90 in lower case', '26.90'],
        ];
        expect(refused.map(([v]) => [v, stringLineProblem(v)])).toEqual(
            refused.map(([v, n]) => [v, `holds a bare number.number (${n}), which may be a book and line of the Odyssey: write the cantica before a Commedia citation (Inf., Purg. or Par., or its name), or cite the Odyssey by Butler's paragraph`]),
        );
    });
});
