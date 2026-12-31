/**
 * THE PAIRS PEOPLE LABEL (reasoning roadmap: "two readers label the pairs the model proposed, and settle where they
 * differ"). Pure. The pairs of Evals run 50140881012: the 397 it proposed that no case expects, and the 40 the cases plant,
 * each distinct pair of statements once. `scripts/selection-labels.ts` writes the sheets and scores them.
 *
 * WHAT A READER'S SHEET HOLDS: a number, two notes, and two empty columns. Which arm proposed the pair, whether it was
 * planted, and what the coded rubric calls it (`false-alarms.ts`) are in the KEY alone. The numbers and the order within a
 * pair are drawn, and each reader's order is a draw of its own, so nothing about a row says where it came from. What the
 * notes themselves give away stays: planted pairs are worded unlike the filler, and a reader may notice.
 *
 * THE QUESTION is the reader's, not the rubric's: could both notes be true? `yes`, `no`, `depends`. They answer to
 * COMPATIBLE, REAL and ARGUABLE; a planted pair is meant to be a `no`.
 *
 * AGREEMENT is Cohen's kappa over the pairs both readers answered: how often they agree beyond what their own habits (how
 * often each says yes) would give by chance. It is undefined when both give one same answer throughout.
 *
 * THE KINDS SHEET is for one person who edits fiction: the twelve pairs of predicates the selector takes to bear on each
 * other (`PREDICATE_RELATION`), each kind of note in plain words.
 */
import type { FactPredicate } from '@/lib/sources/vocabulary';
import { PREDICATE_RELATION } from '../../history-select';
import { mulberry32 } from './cases';
import { DETECTION_ARMS, detectionSample, type DetectionArm, type DetectionRecord, type ShippedArm } from './detection';
import { labelPairs, unexpectedPairs, type FalseAlarmLabel } from './false-alarms';
import { shuffled } from './fresh-cases';

export const LABEL_ANSWERS = ['yes', 'no', 'depends'] as const;
export type LabelAnswer = (typeof LABEL_ANSWERS)[number];
/** What the rubric calls a pair a reader answers so. */
export const RUBRIC_OF: Readonly<Record<LabelAnswer, FalseAlarmLabel>> = { yes: 'COMPATIBLE', no: 'REAL', depends: 'ARGUABLE' };

export interface LabelKeyEntry {
    readonly id: string;
    /** In the order the sheets show them. */
    readonly notes: readonly [string, string];
    /** Planted by a case, which expects it. */
    readonly planted: boolean;
    /** The coded rubric's label; null for a planted pair, which it does not judge. */
    readonly rubric: FalseAlarmLabel | null;
    /** Every time the run proposed it unasked: the arm and the case. */
    readonly proposed: ReadonlyArray<{ readonly arm: DetectionArm; readonly caseId: string }>;
}

const [ID_SEED, ORDER_A_SEED, ORDER_B_SEED, KINDS_SEED] = [0x4b53_01, 0x4b53_02, 0x4b53_03, 0x4b53_04];

/** The distinct pairs, numbered in a drawn order, each with its notes in a drawn order. */
export function labelKey(answers: DetectionRecord['answers']): LabelKeyEntry[] {
    const pairs = new Map<string, Omit<LabelKeyEntry, 'id'> & { proposed: Array<{ arm: DetectionArm; caseId: string }> }>();
    const at = (a: string, b: string, planted: boolean, rubric: FalseAlarmLabel | null) => {
        const notes: [string, string] = a < b ? [a, b] : [b, a];
        const key = JSON.stringify(notes);
        const known = pairs.get(key) ?? { notes, planted, rubric, proposed: [] };
        if (known.planted !== planted || known.rubric !== rubric) throw new Error('one pair of notes, two labels');
        pairs.set(key, known);
        return known;
    };
    for (const p of labelPairs(unexpectedPairs(answers))) at(p.a.statement, p.b.statement, false, p.label).proposed.push({ arm: p.arm, caseId: p.caseId });
    for (const c of detectionSample()) {
        const said = new Map(c.facts.map((f) => [f.id, f.statement] as const));
        for (const e of c.expect) at(said.get(e.a)!, said.get(e.b)!, true, null);
    }
    const r = mulberry32(ID_SEED);
    // Sorted first, so the draw does not depend on the order the pairs were found in.
    const sorted = [...pairs.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, p]) => p);
    return shuffled(r, sorted).map((p, i) => ({ ...p, id: `P${String(i + 1).padStart(3, '0')}`, notes: r() < 0.5 ? p.notes : [p.notes[1], p.notes[0]] }));
}

export type Reader = 'A' | 'B';

const cell = (text: string): string => (/[",;\n\r\t]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
export const toCsv = (rows: ReadonlyArray<readonly string[]>): string => rows.map((r) => `${r.map(cell).join(',')}\n`).join('');

/** One reader's blank sheet, in that reader's own order. */
export function readerSheet(key: readonly LabelKeyEntry[], reader: Reader): string {
    const order = shuffled(mulberry32(reader === 'A' ? ORDER_A_SEED : ORDER_B_SEED), key);
    return toCsv([['number', 'first note', 'second note', 'answer', 'comment'], ...order.map((p) => [p.id, ...p.notes, '', ''])]);
}

/** Each kind of note in plain words, for a person who has never seen a predicate. */
const KIND_IN_WORDS: Readonly<Partial<Record<FactPredicate, string>>> = {
    EVENT: 'something the character does or that happens to them',
    KNOWLEDGE: 'what the character knows or does not know',
    ABILITY: 'what the character can or cannot do',
    POSSESSION: 'what the character owns or has given up',
    LOCATION: 'where the character is or lives',
    BACKSTORY: 'something from the character\'s past',
    RELATIONSHIP: 'what the character is to somebody else',
    MEMBERSHIP: 'a group the character belongs to',
    AGE: 'how old the character is',
    OCCUPATION: 'what the character does for a living',
};

export interface KindsKeyEntry {
    readonly id: string;
    readonly kinds: readonly [string, string];
}

/** The twelve pairs of the live relation, in a drawn order. */
export function kindsKey(): KindsKeyEntry[] {
    const pairs = [...PREDICATE_RELATION].flatMap(([a, related]) => [...related].filter((b) => a < b).map((b) => [a, b] as const)).sort((x, y) => (x.join() < y.join() ? -1 : 1));
    const r = mulberry32(KINDS_SEED);
    return shuffled(r, pairs).map(([a, b], i) => ({ id: `K${String(i + 1).padStart(2, '0')}`, kinds: r() < 0.5 ? [a, b] : [b, a] }));
}

export function kindsSheet(key: readonly KindsKeyEntry[] = kindsKey()): string {
    const words = (kind: string): string => {
        const w = KIND_IN_WORDS[kind as FactPredicate];
        if (!w) throw new Error(`no plain words for ${kind}`);
        return w;
    };
    return toCsv([['number', 'one kind of note', 'the other kind of note', 'answer', 'an example of such a clash', 'comment'], ...key.map((k) => [k.id, words(k.kinds[0]), words(k.kinds[1]), '', '', ''])]);
}

export interface FilledSheet<A extends string = LabelAnswer> {
    readonly answers: ReadonlyMap<string, A>;
    /** Rows with no answer yet. */
    readonly blank: readonly string[];
    /** Rows that cannot be used, and why. */
    readonly problems: readonly string[];
    /** Rows a person wrote themselves, with no number (the kinds sheet asks for the kinds that are missing). */
    readonly added: readonly string[];
}

/** RFC 4180, with the separator a spreadsheet saved it by: a comma, or the semicolon or tab of other language settings. */
export function parseCsv(text: string): string[][] {
    const body = text.replace(/^\uFEFF/, '');
    const header = body.split(/\r?\n/, 1)[0];
    const separator = [',', ';', '\t'].reduce((best, s) => (header.split(s).length > header.split(best).length ? s : best));
    const rows: string[][] = [];
    let [row, text1, quoted] = [[] as string[], '', false];
    const endRow = () => {
        row.push(text1);
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        [row, text1] = [[], ''];
    };
    for (let i = 0; i < body.length; i++) {
        const c = body[i];
        if (quoted) {
            if (c !== '"') text1 += c;
            else if (body[i + 1] === '"') text1 += body[++i];
            else quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === separator) {
            row.push(text1);
            text1 = '';
        } else if (c === '\n') endRow();
        else if (c !== '\r') text1 += c;
    }
    if (text1 !== '' || row.length > 0) endRow();
    return rows;
}

/** A filled sheet read by its `number` and `answer` columns, wherever they stand and in whatever order the rows are. */
export function readSheet(text: string, ids: readonly string[]): FilledSheet;
/** The same for a sheet with answers of its own (`third-labels.ts`). */
export function readSheet<A extends string>(text: string, ids: readonly string[], allowed: readonly A[]): FilledSheet<A>;
export function readSheet(text: string, ids: readonly string[], allowed: readonly string[] = LABEL_ANSWERS): FilledSheet<string> {
    const [header = [], ...rows] = parseCsv(text);
    const names = header.map((h) => h.trim().toLowerCase());
    const [number, answer] = [names.indexOf('number'), names.indexOf('answer')];
    if (number < 0 || answer < 0) return { answers: new Map(), blank: [], added: [], problems: ['the first row must keep the column names "number" and "answer"'] };
    const known = new Set(ids);
    const answers = new Map<string, string>();
    const seen = new Set<string>();
    const blank: string[] = [];
    const problems: string[] = [];
    const added: string[] = [];
    for (const r of rows) {
        const id = (r[number] ?? '').trim().toUpperCase();
        const said = (r[answer] ?? '').trim().toLowerCase().replace(/[.!?]+$/, '');
        if (id === '') added.push(r.map((c) => c.trim()).filter((c) => c !== '').join(' / '));
        else if (!known.has(id)) problems.push(`${id}: not a number of this sheet`);
        else if (seen.has(id)) problems.push(`${id}: there twice`);
        else if (said === '') blank.push(id);
        else if (allowed.includes(said)) answers.set(id, said);
        else problems.push(`${id}: "${said}" is not ${allowed.slice(0, -1).join(', ')} or ${allowed.at(-1)}`);
        if (id !== '') seen.add(id);
    }
    for (const id of ids) if (!seen.has(id)) problems.push(`${id}: missing`);
    return { answers, blank, problems, added };
}

export interface Agreement {
    /** Pairs both readers answered. */
    readonly pairs: number;
    readonly agreed: number;
    /** Null: no pair, or one same answer from both throughout. */
    readonly kappa: number | null;
    /** Reader A's answer, then reader B's, and how many pairs had both. */
    readonly table: Readonly<Record<LabelAnswer, Readonly<Record<LabelAnswer, number>>>>;
    /** The pairs to settle, in number order. */
    readonly disagreements: readonly string[];
}

export function agreementOf(a: ReadonlyMap<string, LabelAnswer>, b: ReadonlyMap<string, LabelAnswer>): Agreement {
    const both = [...a.keys()].filter((id) => b.has(id)).sort();
    const n = both.length;
    const count = (x: LabelAnswer, y: LabelAnswer) => both.filter((id) => a.get(id) === x && b.get(id) === y).length;
    const table = Object.fromEntries(LABEL_ANSWERS.map((x) => [x, Object.fromEntries(LABEL_ANSWERS.map((y) => [y, count(x, y)]))])) as Record<LabelAnswer, Record<LabelAnswer, number>>;
    const disagreements = both.filter((id) => a.get(id) !== b.get(id));
    const agreed = n - disagreements.length;
    const share = (m: ReadonlyMap<string, LabelAnswer>, x: LabelAnswer) => both.filter((id) => m.get(id) === x).length / n;
    const chance = n === 0 ? 1 : LABEL_ANSWERS.reduce((s, x) => s + share(a, x) * share(b, x), 0);
    return { pairs: n, agreed, kappa: chance >= 1 ? null : (agreed / n - chance) / (1 - chance), table, disagreements };
}

export interface Settled {
    /** What both readers said, and for the rest what the two of them settled on. */
    readonly answers: ReadonlyMap<string, LabelAnswer>;
    readonly unsettled: readonly string[];
}

export function settledAnswers(a: ReadonlyMap<string, LabelAnswer>, b: ReadonlyMap<string, LabelAnswer>, settled: ReadonlyMap<string, LabelAnswer>): Settled {
    const answers = new Map<string, LabelAnswer>();
    const unsettled: string[] = [];
    for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
        const answer = a.get(id) === b.get(id) ? a.get(id) : settled.get(id);
        if (answer) answers.set(id, answer);
        else unsettled.push(id);
    }
    return { answers, unsettled };
}

export type AnswerCounts = Readonly<Record<LabelAnswer, number>>;
const countAnswers = (xs: ReadonlyArray<LabelAnswer | undefined>): AnswerCounts => Object.fromEntries(LABEL_ANSWERS.map((x) => [x, xs.filter((y) => y === x).length])) as Record<LabelAnswer, number>;

export interface RubricComparison {
    /** Distinct pairs the rubric labels, how the readers answered them, and how many of the settled ones match it. */
    readonly byRubric: Readonly<Partial<Record<FalseAlarmLabel, AnswerCounts>>>;
    readonly matching: number;
    readonly settled: number;
    /** The pairs the cases plant: each is meant to be a `no`. */
    readonly planted: AnswerCounts;
    /** Every unexpected pair as the run proposed it, by arm: a `yes` is a clear false alarm. */
    readonly byArm: Readonly<Record<ShippedArm, AnswerCounts & { readonly unsettled: number }>>;
}

export function compareWithRubric(key: readonly LabelKeyEntry[], answers: ReadonlyMap<string, LabelAnswer>): RubricComparison {
    const judged = key.filter((p) => p.rubric !== null);
    const settled = judged.filter((p) => answers.has(p.id));
    const byRubric: Partial<Record<FalseAlarmLabel, AnswerCounts>> = {};
    for (const label of new Set(judged.map((p) => p.rubric!))) byRubric[label] = countAnswers(judged.filter((p) => p.rubric === label).map((p) => answers.get(p.id)));
    const byArm = Object.fromEntries(
        DETECTION_ARMS.map((arm) => {
            const times = key.flatMap((p) => p.proposed.filter((x) => x.arm === arm).map(() => answers.get(p.id)));
            return [arm, { ...countAnswers(times), unsettled: times.filter((x) => x === undefined).length }];
        }),
    ) as Record<ShippedArm, AnswerCounts & { unsettled: number }>;
    return {
        byRubric,
        matching: settled.filter((p) => RUBRIC_OF[answers.get(p.id)!] === p.rubric).length,
        settled: settled.length,
        planted: countAnswers(key.filter((p) => p.planted).map((p) => answers.get(p.id))),
        byArm,
    };
}
