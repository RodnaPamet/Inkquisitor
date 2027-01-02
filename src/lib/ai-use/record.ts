/**
 * THE PER-BOOK AI-USE RECORD (Phase 7.4; roadmap 7.4 "an exportable per-book record drawn from AiCallLog and version
 * sources"). What the product did and did not write for one book, as a Markdown file an author can show a publisher.
 *
 * WHAT IT HOLDS: counts and dates only. The AI model calls made for the book, by feature, tier and outcome (from
 * `AiCallLog`, which itself holds no text); the bible's versions by where each came from (typed, an accepted interview
 * answer, an accepted research finding, the author's manuscript, an import), and how many entries of each kind carry
 * a version of each source; the manuscript's versions by how each was made (typed, restored, imported) and the live
 * scene count; the submission materials drafted and edited. WHAT IT NEVER HOLDS: a word of the book — no entry name,
 * summary, field, answer, scene, finding or material text. The book's TITLE is the one exception, and only when the
 * author asks for it on the download (owner decision 2026-12-10: an opt-in, off by default,
 * `AI_USE_RECORD_TITLE_DEFAULT`); otherwise the record names the book by its id.
 *
 * D3 IN THE RECORD: a scene version has three sources (`SceneVersionSource`: EDIT, RESTORE, IMPORT), none of them a
 * model; that is what the D3 guard (`tests/guards/scene-text-stays-off-the-model-path.test.ts`) holds. The record
 * states it over the book's own versions, and over no scenes says it is NOT ASSESSED (rule 6), never "none by AI".
 *
 * DETERMINISTIC: a function of the data alone. No clock is read: the period is the first and last dated row, and
 * every list is sorted by code. Two exports of an unchanged book are the same bytes.
 *
 * Pure and client-safe; the usecase (`src/app-layer/usecases/ai-use-record.ts`) reads the counts.
 */
import type { BookMaterialKind } from '@/lib/materials/vocabulary';
import { unknownKindsLine } from '@/lib/bible/unknown-kinds';

export const AI_USE_RECORD_FORMAT = 1;

/**
 * Whether the record names the book's title when the request does not say (owner decision 2026-12-10). A title is
 * author text (rule 4) and the record is made to be passed on, so the default is no, the book named by its id; the
 * author includes it by asking (`?title=true`, the Exports card's checkbox), and only then.
 */
export const AI_USE_RECORD_TITLE_DEFAULT = false;

/** The download's `title` query flag: absent is the default; `true` / `false` exactly; anything else is refused. */
export const AI_USE_RECORD_TITLE_FLAGS = ['true', 'false'] as const;

/** The book's materials in the record's words (the catalogue's titles, `materials.kinds.*.title`). */
export const MATERIAL_LABELS = {
    LOGLINE: 'Logline',
    SYNOPSIS: 'Synopsis',
    QUERY_LETTER: 'Query letter',
    BLURB: 'Back-cover blurb',
    COMPARABLE_TITLES: 'Comparable titles',
    SERIES_POTENTIAL: 'Series potential',
    STORE_DESCRIPTION: 'Store description',
    KEYWORDS: 'Keywords and categories',
} as const satisfies Record<BookMaterialKind, string>;

export const VERSION_SOURCES = ['MANUAL', 'INTERVIEW', 'RESEARCH', 'MANUSCRIPT', 'PATTERN', 'IMPORT'] as const;
export type VersionSource = (typeof VERSION_SOURCES)[number];
export const SCENE_VERSION_SOURCES = ['EDIT', 'RESTORE', 'IMPORT'] as const;
export type SceneSource = (typeof SCENE_VERSION_SOURCES)[number];

export interface DatedCount {
    count: number;
    first: Date | null;
    last: Date | null;
}

export interface AiUseRecordData {
    bookId: string;
    /** Only when the author asked for it on this download; null otherwise. */
    title: string | null;
    /** The days `AiCallLog` keeps a call (calls older than this have been deleted). */
    callLogRetentionDays: number;
    calls: Array<DatedCount & { purpose: string; tier: string; outcome: string; webSearches: number; webFetches: number }>;
    elementVersions: Array<DatedCount & { source: VersionSource }>;
    relationVersions: Array<DatedCount & { source: VersionSource }>;
    /** Per kind: its live entries and how many of them carry at least one version of each source. */
    kinds: Array<{ kind: string; label: string; entries: number; withSource: Partial<Record<VersionSource, number>> }>;
    /** 12.2: entries of a kind this version does not know, in no row of the table by kind; said when there are some. */
    unknownKindEntries?: number;
    liveScenes: number;
    sceneVersions: Array<DatedCount & { source: SceneSource }>;
    materials: Array<{ kind: string; label: string; drafts: number; edits: number; newestOrigin: 'DRAFT' | 'EDIT' | null; last: Date | null }>;
}

/** Plain words for the features (`AiCallLog.purpose`), by exact purpose or by prefix; an unknown purpose shows its code. */
const FEATURE_LABELS: ReadonlyArray<readonly [string, string]> = [
    ['interview.questions', 'Interview questions worded'],
    ['interview.rephrase', 'A question asked differently, on request'],
    ['interview.reconcile', 'Answers turned into proposed bible changes'],
    ['game.reconcile', "A game's answers turned into proposed bible changes"],
    ['interview.rounds-summary', 'A long interview summarised'],
    ['interview.question-order', 'Near-equal questions ordered'],
    ['patterns.dissect', 'Works read for story patterns'],
    ['patterns.abstract', 'Story patterns suggested from a reading'],
    ['research.', 'Research'],
    ['sources.extract-facts', 'Facts read from an uploaded source'],
    ['facts.bible-extract', 'Facts read from saved bible entries'],
    ['continuity.deep-check', 'Nightly continuity check'],
    ['manuscript.draft-read', 'Nightly reading of the draft against the bible'],
    ['interrogation.stress-test', 'Stress test'],
    ['interrogation.gap-rank', 'Gaps ranked'],
    ['materials.', 'Submission materials drafted'],
];

export function featureLabel(purpose: string): string {
    for (const [key, label] of FEATURE_LABELS) if (key.endsWith('.') ? purpose.startsWith(key) : purpose === key || purpose.startsWith(`${key}.`)) return label;
    return purpose;
}

const SOURCE_WORDS: Record<VersionSource, string> = {
    MANUAL: 'Typed by the author',
    INTERVIEW: 'From interview answers the author accepted',
    RESEARCH: 'From research findings the author accepted',
    MANUSCRIPT: "From the author's own manuscript, saved by the author",
    PATTERN: "From a story plan's proposal the author accepted, with the names the author typed",
    IMPORT: 'Imported from a file the author chose',
};
const SCENE_SOURCE_WORDS: Record<SceneSource, string> = {
    EDIT: 'Typed or pasted by the author',
    RESTORE: "Restored from one of the author's earlier versions",
    IMPORT: 'Imported from a file the author chose',
};

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '—');
const byCode = <T>(key: (t: T) => string) => (a: T, b: T) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
const sum = (xs: ReadonlyArray<{ count: number }>) => xs.reduce((n, x) => n + x.count, 0);

function span(rows: ReadonlyArray<{ first: Date | null; last: Date | null }>): { first: Date | null; last: Date | null } {
    let first: Date | null = null;
    let last: Date | null = null;
    for (const r of rows) {
        if (r.first && (!first || r.first < first)) first = r.first;
        if (r.last && (!last || r.last > last)) last = r.last;
    }
    return { first, last };
}

function table(head: string[], rows: string[][]): string[] {
    const cell = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
    return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)];
}

/** A title the author asked for, as one line of literal Markdown text: whitespace collapsed, markup escaped. */
function markdownText(s: string): string {
    return s.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}\[\]<>#|!~]/g, (c) => `\\${c}`);
}

/** The record as Markdown. Deterministic (see the header). */
export function renderAiUseRecord(d: AiUseRecordData): string {
    const calls = [...d.calls].sort(byCode((c) => `${c.purpose}\u0000${c.tier}\u0000${c.outcome}`));
    const elementVersions = VERSION_SOURCES.map((s) => d.elementVersions.find((v) => v.source === s) ?? { source: s, count: 0, first: null, last: null });
    const relationVersions = VERSION_SOURCES.map((s) => d.relationVersions.find((v) => v.source === s) ?? { source: s, count: 0, first: null, last: null });
    const sceneVersions = SCENE_VERSION_SOURCES.map((s) => d.sceneVersions.find((v) => v.source === s) ?? { source: s, count: 0, first: null, last: null });
    const kinds = [...d.kinds].sort(byCode((k) => k.kind));
    const materials = [...d.materials].sort(byCode((m) => m.kind));
    const period = span([...calls, ...elementVersions, ...relationVersions, ...sceneVersions, ...materials.map((m) => ({ first: m.last, last: m.last }))]);

    const out: string[] = [];
    out.push('# AI-use record', '');
    out.push(`Book: ${d.title === null ? `reference ${d.bookId}` : `${markdownText(d.title)} (reference ${d.bookId})`}  `);
    out.push(`Activity covered: ${period.first ? `${day(period.first)} to ${day(period.last)}` : 'none recorded yet'} (dates in UTC)  `);
    out.push(`Record format: ${AI_USE_RECORD_FORMAT}`, '');
    out.push(
        'This record was made by Inkquisitor from its own ledgers. It counts what the product did for this book and where every saved change came from. It contains no text of the book.',
        '',
    );

    out.push('## The manuscript', '');
    const sceneTotal = sum(sceneVersions);
    if (sceneTotal === 0) {
        out.push('Not assessed: the book has no saved manuscript versions yet.', '');
    } else {
        out.push(`No version of any scene was written by an AI model. Every one of the ${sceneTotal} saved versions of this book's scenes was made by the author:`, '');
        out.push(...table(['How the version was made', 'Versions', 'First', 'Last'], sceneVersions.map((v) => [SCENE_SOURCE_WORDS[v.source], String(v.count), day(v.first), day(v.last)])));
        out.push('', `Scenes in the manuscript now: ${d.liveScenes}.`, '');
        out.push(
            "Inkquisitor has no way for a model's output to reach a scene's text: its build fails if any path would allow it. Margin suggestions come from fixed rules, never a model, and research findings reach a scene only as a note beside it.",
            '',
        );
    }

    out.push('## The book bible', '');
    const elementTotal = sum(elementVersions);
    const relationTotal = sum(relationVersions);
    if (elementTotal + relationTotal === 0) {
        out.push('Not assessed: the bible has no saved versions yet.', '');
    } else {
        out.push('Nothing reaches the bible until the author accepts it. Every saved version records where it came from:', '');
        out.push(
            ...table(
                ['Where the version came from', 'Entry versions', 'Relation versions', 'First', 'Last'],
                VERSION_SOURCES.map((s, i) => {
                    const both = span([elementVersions[i], relationVersions[i]]);
                    return [SOURCE_WORDS[s], String(elementVersions[i].count), String(relationVersions[i].count), day(both.first), day(both.last)];
                }),
            ),
        );
        out.push('');
        if (kinds.length > 0) {
            out.push('Entries in the bible now, by kind, and how many carry at least one version of each source:', '');
            out.push(
                ...table(
                    ['Kind', 'Entries', ...VERSION_SOURCES.map((s) => SOURCE_WORDS[s])],
                    kinds.map((k) => [k.label, String(k.entries), ...VERSION_SOURCES.map((s) => String(k.withSource[s] ?? 0))]),
                ),
            );
            out.push('');
        }
        if (d.unknownKindEntries) out.push(unknownKindsLine(d.unknownKindEntries), '');
    }

    out.push('## Submission materials', '');
    const drafted = materials.filter((m) => m.drafts + m.edits > 0);
    if (drafted.length === 0) {
        out.push('None drafted for this book.', '');
    } else {
        out.push("Each draft was made from the author's answers to a short interview, every sentence citing the answers it came from. Edits are the author's own.", '');
        out.push(
            ...table(
                ['Material', 'Drafts from answers', 'Edits by the author', 'Newest version', 'Newest on'],
                drafted.map((m) => [m.label, String(m.drafts), String(m.edits), m.newestOrigin === 'EDIT' ? 'edited by the author' : 'a draft from answers', day(m.last)]),
            ),
        );
        out.push('');
    }

    out.push('## AI model calls', '');
    if (calls.length === 0) {
        out.push(`None recorded for this book in the last ${d.callLogRetentionDays} days.`, '');
    } else {
        const ok = calls.filter((c) => c.outcome === 'OK' || c.outcome === 'REPAIRED');
        out.push(
            `${sum(calls)} calls were recorded for this book (${sum(ok)} answered). A call record holds the feature, the model tier, the outcome and the date, never text. Records are kept for ${d.callLogRetentionDays} days, so older calls are not counted.`,
            '',
        );
        out.push(
            ...table(
                ['Feature', 'Tier', 'Outcome', 'Calls', 'Web searches', 'Pages fetched', 'First', 'Last'],
                calls.map((c) => [featureLabel(c.purpose), c.tier.toLowerCase(), c.outcome.toLowerCase(), String(c.count), String(c.webSearches), String(c.webFetches), day(c.first), day(c.last)]),
            ),
        );
        out.push('');
    }

    out.push('## What the AI does in Inkquisitor', '');
    out.push(
        "It asks the author questions and words them; it turns the author's answers into proposed bible changes the author accepts or not; it reads saved entries and the draft for facts to point out contradictions; it researches questions the author writes, citing its sources; and it drafts submission materials from the author's answers. It never writes or rewrites the manuscript.",
        '',
    );
    return out.join('\n');
}
