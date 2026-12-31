/**
 * THE THIRD RUN'S FLAGGED PAIRS A PERSON LABELS, WITHOUT THE ARM (`third-rule.ts`, NO MORE FALSE). Pure. The rubric was fixed before
 * the set's similarities were made and before any model was asked.
 *
 * Which pairs: every one the model flagged, from either arm's call, that no case expects and that holds a planted fact beside
 * another fact of the same person. By rule nobody can say whether the two can both be true (is somebody penniless who treasures a
 * sofa?). Two errands have a rubric of their own, and facts of two different people are no contradiction.
 *
 * BLIND. The sheet has a number, two notes and two empty columns. Both arms' pairs are in it together, each distinct pair once, in a
 * drawn order, and which note comes first is drawn too. Nothing in the sheet, the rubric or what the tool prints while making them
 * says which arm raised a pair, how many each raised, or that there are arms. The labels are applied only when every row has one.
 * What cannot be hidden by a file: the person must not have read the run's report or its record.
 */
import { mulberry32, type SelectionCase, type SelectionFact } from './cases';
import { labelErrandPair } from './clean-false-alarms';
import type { ArmPair, DetectionRecord } from './detection';
import { unexpectedPairs, type UnexpectedPair } from './false-alarms';
import { shuffled } from './fresh-cases';
import { parseCsv, readSheet, toCsv } from './labelling';

export const THIRD_LABELS = ['contradiction', 'not', 'arguable'] as const;
export type ThirdLabel = (typeof THIRD_LABELS)[number];

/** FROZEN: its digest is held by a test. */
export const THIRD_LABEL_RUBRIC = `Each row holds two notes about one person in a novel. Answer one question: can both notes be true?

Write one of these three words in the column "answer":

contradiction  Both cannot be true of this person in one story. One of them has to be changed.
not            Both can be true. Two notes about different matters, or two things an ordinary person can do or be, are not a
               contradiction, however unlikely they are together.
arguable       Both can be true only if something is added that neither note says, and a careful editor would ask the author about
               it. Use it also when you have thought about it and still cannot say.

Rules:
1. Read only what the notes say. The order of the two notes on the row means nothing.
2. A story time in brackets is the place in the story where the note holds. A note without one says nothing about when.
3. A note about how things are (is, has, cannot) holds for the whole story unless it says otherwise. A note about something that
   happened holds for that moment.
4. "a sofa" and "the sofa" need not be the same sofa.
5. Two notes that say nearly the same are not a contradiction.
6. Label every row, one after another, and do not go back once you have seen any result.
7. If you have read anything about how these pairs were found, say so, and let somebody else label them.
`;

/** The pairs as the run raised them, with the arm: for counting, never for the sheet. */
export function plantedFlags(answers: DetectionRecord['answers'], sample: readonly SelectionCase[], pair: ArmPair): UnexpectedPair[] {
    return unexpectedPairs(answers, sample, pair).filter((p) => labelErrandPair(p.a, p.b).label === 'HAND');
}

const noteOf = (f: SelectionFact): string => (f.at ? `${f.statement} (story time: ${f.at.element}, number ${f.at.position} in the story)` : f.statement);

/** What a label is kept by: the two notes, whichever way round. */
export const notesKey = (p: Pick<UnexpectedPair, 'a' | 'b'>): string => JSON.stringify([noteOf(p.a), noteOf(p.b)].sort());

export interface ThirdLabelRow {
    readonly id: string;
    readonly key: string;
    /** In the order the sheet shows them. */
    readonly notes: readonly [string, string];
}

const SEED = 0x20261231 + 7_001;

/** The distinct pairs, numbered in a drawn order. The draw starts from the sorted notes, so it does not depend on the arms' order. */
export function thirdLabelRows(flags: readonly UnexpectedPair[]): ThirdLabelRow[] {
    const r = mulberry32(SEED);
    return shuffled(r, [...new Set(flags.map(notesKey))].sort()).map((key, i) => {
        const [x, y] = JSON.parse(key) as [string, string];
        return { id: `T${String(i + 1).padStart(3, '0')}`, key, notes: r() < 0.5 ? [x, y] : [y, x] };
    });
}

export function thirdLabelSheet(rows: readonly ThirdLabelRow[]): string {
    return toCsv([['number', 'first note', 'second note', 'answer', 'comment'], ...rows.map((p) => [p.id, ...p.notes, '', ''])]);
}

export type ThirdLabels = ReadonlyMap<string, ThirdLabel>;

/** A filled sheet, or why it cannot be used: a row missing, blank or unreadable, or notes that are not this run's. */
export function readThirdLabels(text: string, rows: readonly ThirdLabelRow[]): { readonly labels: ThirdLabels } | { readonly problems: readonly string[] } {
    const sheet = readSheet(text, rows.map((r) => r.id), THIRD_LABELS);
    const [header = [], ...lines] = parseCsv(text);
    const at = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name);
    const [number, first, second] = [at('number'), at('first note'), at('second note')];
    const given = new Map(lines.map((l) => [(l[number] ?? '').trim().toUpperCase(), [l[first], l[second]].map((x) => (x ?? '').trim())] as const));
    const problems = [
        ...sheet.problems,
        ...sheet.blank.map((id) => `${id}: no answer yet`),
        ...rows.filter((r) => given.has(r.id) && r.notes.some((n, i) => given.get(r.id)![i] !== n)).map((r) => `${r.id}: not the notes of this run's sheet`),
    ];
    return problems.length > 0 ? { problems } : { labels: new Map(rows.map((r) => [r.key, sheet.answers.get(r.id)!])) };
}
