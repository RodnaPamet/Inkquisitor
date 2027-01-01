/**
 * THE PILOT REPORT OF THE NIGHTLY DEEP CHECK (reasoning roadmap I5.1, the corrected I0's prevalence; package KC2). Pure.
 *
 * COUNTS ONLY. In: a book's finished runs as they were stored (counts, codes, cost), the decisions on what those runs
 * proposed, and how many explanations were dismissed. Out: per book and pass, and per size band, how many nights a pass
 * took, what it cost, what the author did with what it proposed, how the calls of entries past one call were filled (by
 * meaning, or newest first and why), and how often something was CUT — the read's cap, an entry past one call, the
 * rules' group, the draft's own bound. A book is an ordinal: no id, name or word leaves here.
 *
 * A PASS is the run of nights from the first that worked on it to the one that completed it (OK, or NO_FACTS). A night
 * skipped (the book deleted, read-only, nobody to act as) or that found nothing new belongs to none, and is counted; one
 * STOPPED that way after a call was made is a night of its pass, its cost, calls and proposals included.
 * Rule 6: a figure over no pass, no decision or no fact is `null` ("not assessed"), never 0% or 100%.
 */
import { SELECTION_FILLS } from './vocabulary';

export interface ReportRun {
    bookKey: string;
    outcome: string | null;
    createdAt: Date;
    runId: string;
    factsRead: number;
    subjectsCovered: number;
    callsMade: number;
    costMicroUsd: number;
    metrics: unknown;
}

export interface ReportProposal {
    runId: string;
    status: string;
    count: number;
}

export interface ReportInput {
    runs: readonly ReportRun[];
    /** What the deep check raised (basis DEEP, and DRAFT for a draft mismatch it found), grouped by run and status. */
    proposals: readonly ReportProposal[];
    /** Dismissed explanations by book. */
    dismissals: ReadonlyMap<string, number>;
    /** More runs exist than were read. */
    truncated: boolean;
}

/** Live facts read, in bands: one call holds 100, the rules' group 400, the read 4,000. */
export const SIZE_BANDS = [
    { label: '1-100', max: 100 },
    { label: '101-400', max: 400 },
    { label: '401-1500', max: 1_500 },
    { label: '1501-4000', max: Number.POSITIVE_INFINITY },
] as const;
export type SizeBand = (typeof SIZE_BANDS)[number]['label'];

/** Outcomes that mean no work, on a night that made no call (the book or its last editor may also go in mid-night). */
const SKIPPED = new Set(['BOOK_DELETED', 'BOOK_READ_ONLY', 'NO_ACTOR', 'NOTHING_NEW']);
const COMPLETES = new Set(['OK', 'NO_FACTS']);

export interface PassReport {
    nights: number;
    finished: boolean;
    band: SizeBand | null;
    facts: number;
    entriesChecked: number;
    calls: number;
    costMicroUsd: number;
    witnessPairs: number;
    /** How the rest of each answered call of an entry past one call was filled, by code (`SELECTION_FILLS`; none before 1 January 2027). */
    fills: Record<string, number>;
    /** The nights that stopped without finishing, by outcome. */
    stops: Record<string, number>;
    /** Deep proposals by their status now. */
    proposals: Record<string, number>;
    cuts: {
        /** The book held more live facts than one night reads. */
        read: boolean;
        /** Facts of entries that did not fit one call, as planned over the pass's nights that made a call. */
        entryFacts: number;
        /** Facts past the rules' group for one entry (the most any night counted). */
        ruleFacts: number;
        /** Draft facts past one entry's bound (the most any night counted). */
        draftFacts: number;
    };
}

export interface BandReport {
    band: SizeBand;
    passes: number;
    finished: number;
    medianNights: number | null;
    medianCostMicroUsd: number | null;
    proposals: Record<string, number>;
    /** Of the proposals the author decided, the share not answered "not a contradiction"; null: none decided. */
    usefulShare: number | null;
    /** The share of the band's passes each cut touched. */
    cutShare: { read: number; entry: number; rules: number; draft: number };
}

export interface PilotReport {
    books: Array<{ book: number; passes: PassReport[]; skippedNights: number; dismissals: number }>;
    bands: BandReport[];
    totals: { books: number; passes: number; finished: number; costMicroUsd: number; fills: Record<string, number>; proposals: Record<string, number>; usefulShare: number | null; dismissals: number };
    truncated: boolean;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const median = (xs: readonly number[]): number | null => {
    if (xs.length === 0) return null;
    const s = [...xs].sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const add = (into: Record<string, number>, from: Readonly<Record<string, number>>) => {
    for (const [k, n] of Object.entries(from)) into[k] = (into[k] ?? 0) + n;
};
const bandOf = (facts: number): SizeBand | null => (facts <= 0 ? null : SIZE_BANDS.find((b) => facts <= b.max)!.label);

/**
 * Statuses that are no answer about the contradiction: still open, closed because another answer set one of its facts
 * aside, or a draft mismatch that settled by itself (the text or the entry changed before anybody answered). "Fix the
 * draft" IS an answer, that the contradiction is real: FIX_PENDING, and FIXED once the scene no longer says it.
 */
const UNDECIDED = new Set(['PENDING', 'SETTLED_WITH_ANOTHER', 'DRAFT_CHANGED', 'BIBLE_GONE']);
function usefulShare(proposals: Readonly<Record<string, number>>): number | null {
    const decided = Object.entries(proposals).filter(([s]) => !UNDECIDED.has(s));
    const total = decided.reduce((n, [, c]) => n + c, 0);
    return total === 0 ? null : decided.filter(([s]) => s !== 'REJECTED').reduce((n, [, c]) => n + c, 0) / total;
}

const emptyPass = (): PassReport => ({ nights: 0, finished: false, band: null, facts: 0, entriesChecked: 0, calls: 0, costMicroUsd: 0, witnessPairs: 0, fills: {}, stops: {}, proposals: {}, cuts: { read: false, entryFacts: 0, ruleFacts: 0, draftFacts: 0 } });

export function pilotReport(input: ReportInput): PilotReport {
    const byRun = new Map<string, Record<string, number>>();
    for (const p of input.proposals) add(byRun.get(p.runId) ?? byRun.set(p.runId, {}).get(p.runId)!, { [p.status]: p.count });
    const byBook = new Map<string, ReportRun[]>();
    for (const r of input.runs) (byBook.get(r.bookKey) ?? byBook.set(r.bookKey, []).get(r.bookKey)!).push(r);

    const books = [...byBook].map(([key, runs], i) => {
        const passes: PassReport[] = [];
        let skippedNights = 0;
        let pass: PassReport | null = null;
        for (const r of [...runs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.runId < b.runId ? -1 : 1))) {
            const outcome = r.outcome ?? 'UNKNOWN';
            if (SKIPPED.has(outcome) && r.callsMade === 0) {
                skippedNights++;
                continue;
            }
            const m = (typeof r.metrics === 'object' && r.metrics !== null ? r.metrics : {}) as Record<string, unknown> & { selection?: { witnessPairsShown?: unknown; fill?: unknown } };
            pass ??= emptyPass();
            pass.nights++;
            pass.facts = Math.max(pass.facts, r.factsRead);
            pass.entriesChecked += r.subjectsCovered;
            pass.calls += r.callsMade;
            pass.costMicroUsd += r.costMicroUsd;
            // The cut (and, in runs stored before 25 December 2026, the pairs) is the night's PLAN: one stopped before its
            // first call sent none of it, and the next night plans the same entry again.
            if (r.callsMade > 0) {
                pass.witnessPairs += num(m.selection?.witnessPairsShown);
                const fill = (typeof m.selection?.fill === 'object' && m.selection.fill !== null ? m.selection.fill : {}) as Record<string, unknown>;
                // Only the codes the check writes: whatever else a stored run holds never reaches the report.
                for (const code of SELECTION_FILLS) if (num(fill[code]) > 0) add(pass.fills, { [code]: num(fill[code]) });
                pass.cuts.entryFacts += num(m.subjectFactsCut);
            }
            pass.cuts.read ||= m.factsCut === true;
            pass.cuts.ruleFacts = Math.max(pass.cuts.ruleFacts, num(m.ruleGroupCut));
            pass.cuts.draftFacts = Math.max(pass.cuts.draftFacts, num(m.draftFactsCut));
            add(pass.proposals, byRun.get(r.runId) ?? {});
            if (COMPLETES.has(outcome)) {
                pass.finished = true;
                passes.push(pass);
                pass = null;
            } else add(pass.stops, { [outcome]: 1 });
        }
        if (pass) passes.push(pass);
        for (const p of passes) p.band = bandOf(p.facts);
        return { book: i + 1, passes, skippedNights, dismissals: input.dismissals.get(key) ?? 0 };
    });

    const passes = books.flatMap((b) => b.passes);
    const sumProposals = (ps: readonly PassReport[]) => ps.reduce<Record<string, number>>((into, p) => (add(into, p.proposals), into), {});
    const bands = SIZE_BANDS.flatMap(({ label }): BandReport[] => {
        const mine = passes.filter((p) => p.band === label);
        if (mine.length === 0) return [];
        const finished = mine.filter((p) => p.finished);
        const share = (hit: (p: PassReport) => boolean) => mine.filter(hit).length / mine.length;
        const proposals = sumProposals(mine);
        return [
            {
                band: label,
                passes: mine.length,
                finished: finished.length,
                medianNights: median(finished.map((p) => p.nights)),
                medianCostMicroUsd: median(finished.map((p) => p.costMicroUsd)),
                proposals,
                usefulShare: usefulShare(proposals),
                cutShare: { read: share((p) => p.cuts.read), entry: share((p) => p.cuts.entryFacts > 0), rules: share((p) => p.cuts.ruleFacts > 0), draft: share((p) => p.cuts.draftFacts > 0) },
            },
        ];
    });
    const proposals = sumProposals(passes);
    return {
        books,
        bands,
        totals: {
            books: books.length,
            passes: passes.length,
            finished: passes.filter((p) => p.finished).length,
            costMicroUsd: passes.reduce((n, p) => n + p.costMicroUsd, 0),
            fills: passes.reduce<Record<string, number>>((into, p) => (add(into, p.fills), into), {}),
            proposals,
            usefulShare: usefulShare(proposals),
            dismissals: books.reduce((n, b) => n + b.dismissals, 0),
        },
        truncated: input.truncated,
    };
}

const usd = (micro: number | null): string => (micro === null ? 'not assessed' : `$${(micro / 1_000_000).toFixed(4)}`);
const pct = (share: number | null): string => (share === null ? 'not assessed' : `${Math.round(share * 100)}%`);
const counts = (by: Readonly<Record<string, number>>): string => {
    const entries = Object.entries(by).sort(([a], [b]) => (a < b ? -1 : 1));
    return entries.length === 0 ? 'none' : entries.map(([k, n]) => `${k} ${n}`).join(', ');
};

/** The report as lines of plain text (the script prints them). */
export function pilotReportLines(r: PilotReport): string[] {
    if (r.totals.books === 0) return ['No book has a finished run: not assessed.'];
    return [
        `Books ${r.totals.books}; passes ${r.totals.passes}, finished ${r.totals.finished}; cost ${usd(r.totals.costMicroUsd)}.`,
        `Deep proposals: ${counts(r.totals.proposals)}. Useful, of those decided: ${pct(r.totals.usefulShare)}. Explanations dismissed: ${r.totals.dismissals}.`,
        `Calls of entries past one call, by how their rest was filled: ${counts(r.totals.fills)}.`,
        ...(r.truncated ? ['CUT: more runs exist than were read; the oldest are missing.'] : []),
        '',
        'By size (live facts read):',
        ...r.bands.map(
            (b) =>
                `  ${b.band}: passes ${b.passes} (finished ${b.finished}); median nights ${b.medianNights ?? 'not assessed'}, median cost ${usd(b.medianCostMicroUsd)}; proposals ${counts(b.proposals)}, useful ${pct(b.usefulShare)}; ` +
                `passes cut at the read ${pct(b.cutShare.read)}, an entry past one call ${pct(b.cutShare.entry)}, the rules' group ${pct(b.cutShare.rules)}, the draft's bound ${pct(b.cutShare.draft)}`,
        ),
        '',
        'By book and pass:',
        ...r.books.flatMap((b) => [
            `  Book ${b.book}: ${b.passes.length} passes, ${b.skippedNights} nights skipped or with nothing new, ${b.dismissals} explanations dismissed`,
            ...b.passes.map(
                (p, i) =>
                    `    pass ${i + 1}${p.finished ? '' : ' (under way)'}: ${p.nights} nights, ${p.facts} facts, ${p.entriesChecked} entries, ${p.calls} calls, ${usd(p.costMicroUsd)}, ${p.witnessPairs} witness pairs, rest filled ${counts(p.fills)}; ` +
                    `proposals ${counts(p.proposals)}; stops ${counts(p.stops)}; cut: read ${p.cuts.read ? 'yes' : 'no'}, entries ${p.cuts.entryFacts}, rules ${p.cuts.ruleFacts}, draft ${p.cuts.draftFacts}`,
            ),
        ]),
    ];
}
