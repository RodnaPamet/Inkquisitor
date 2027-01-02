/**
 * The full export's archive layout (Phase 5.H-a, D36): every file it holds, where, and the README's sentence for it.
 * ONE table, read by the writer (`usecases/workspace-export.ts`) and the README, so a file the archive holds is always
 * described and a description never names a file that is not there (`tests/unit/export/archive-layout.test.ts`).
 *
 * FORMAT VERSION 2. A book's folder is `books/<NNN>/`, its place in the export alone (A-63: an AE-2 archive encrypts
 * each entry's data and never its name, so a name is readable without the passphrase and must say nothing of the book;
 * the encrypted manifest and README name each folder's book). JSON Lines files (`.jsonl`) hold one row a line, every
 * column of it (dates as ISO strings, money in micro-US-dollars as a decimal string, a version's snapshot as JSON).
 * Version 1 named a folder `books/<NNN>-<slug of the title>/` and lacked the files A-64 added.
 */
import type { BookExportTable } from '@/app-layer/repositories/export.repository';
import { SOURCE_TEXT_MAX_CHARS } from '@/lib/research/sources';

export const EXPORT_FORMAT = 'inkquisitor-export';
export const EXPORT_FORMAT_VERSION = 2;

export interface BookTableFile {
    table: BookExportTable;
    /** Path inside the book's folder. */
    path: string;
    /** Rows a page (a scene version can be a whole scene). */
    page: number;
    describe: string;
}

export const BOOK_TABLE_FILES: readonly BookTableFile[] = [
    { table: 'bibleVersions', path: 'history/bible-versions.jsonl', page: 100, describe: 'Every saved version of every bible entry, oldest first by id: its snapshot (the entry as it stood), where it came from (your edit, an interview answer, research, an import, the manuscript) and the answers it names. Each entry’s newest version is its current state.' },
    { table: 'relationVersions', path: 'history/relation-versions.jsonl', page: 100, describe: 'Every saved version of every relation’s fields.' },
    { table: 'sceneVersions', path: 'history/scene-versions.jsonl', page: 25, describe: 'Every kept version of every scene’s text (as the editor’s HTML), including scenes you have since deleted.' },
    { table: 'sceneNoteVersions', path: 'history/scene-note-versions.jsonl', page: 100, describe: 'Every version of every scene’s note, with the research findings an accepted note names.' },
    { table: 'sceneCardVersions', path: 'history/scene-card-versions.jsonl', page: 100, describe: 'Every version of every scene card (goal, conflict, outcome, what changed).' },
    { table: 'mapSnapshots', path: 'history/map-snapshots.jsonl', page: 50, describe: 'Every saved state of the relationship map, plot board and timeline (the canvas rows and your sticky notes).' },
    { table: 'interviewSessions', path: 'interviews/sessions.jsonl', page: 200, describe: 'Every interview session: its scope, settings, status and why it stopped.' },
    { table: 'interviewRounds', path: 'interviews/rounds.jsonl', page: 200, describe: 'Every round of every session.' },
    { table: 'questions', path: 'interviews/questions.jsonl', page: 200, describe: 'Every question you were asked, with the field it was about.' },
    { table: 'answers', path: 'interviews/answers.jsonl', page: 200, describe: 'Every answer you gave, every revision of it, and the ones you skipped or left for later.' },
    { table: 'enrichmentProposals', path: 'decisions/enrichment-proposals.jsonl', page: 200, describe: 'Every change an interview proposed to your bible, the answers it cites, and your decision on it.' },
    { table: 'facts', path: 'decisions/facts.jsonl', page: 200, describe: 'Every fact recorded about the book — from your bible, your uploaded sources and your draft — with your decision on each source fact.' },
    { table: 'factProposals', path: 'decisions/fact-proposals.jsonl', page: 200, describe: 'Every contradiction, stale fact and draft-against-bible mismatch raised, and how you decided it.' },
    { table: 'factOverrides', path: 'decisions/fact-overrides.jsonl', page: 200, describe: 'Your own answer for this book wherever you overrode a fact it takes from the series library.' },
    { table: 'threads', path: 'decisions/threads.jsonl', page: 200, describe: 'The book’s promises, clues and open questions, their states, and why one was dropped on purpose.' },
    { table: 'threadProposals', path: 'decisions/thread-proposals.jsonl', page: 200, describe: 'Every promise, clue or open question Inkquisitor proposed from your bible, with the words it quoted, and your decision on it.' },
    { table: 'threadSceneLinks', path: 'decisions/thread-scene-links.jsonl', page: 200, describe: 'The scenes proposed as planting or paying off a thread, and your decision on each.' },
    { table: 'researchBriefs', path: 'research/briefs.jsonl', page: 200, describe: 'Your research briefs: question, purpose, scope, the URLs to read and depth.' },
    {
        table: 'researchSources',
        path: 'research/sources.jsonl',
        page: 100,
        // What the attach stores (`sanitiseSourceForStorage`): never the file, only the text read from it, cut at the bound.
        describe: `The files you attached to a brief: each file’s name, type and size, and the text Inkquisitor read from it (for a PDF, Word or EPUB file, the text extracted from it; for a long file, only its opening, up to ${SOURCE_TEXT_MAX_CHARS.toLocaleString('en-GB')} characters). The file itself is never stored.`,
    },
    { table: 'researchRuns', path: 'research/runs.jsonl', page: 200, describe: 'Every research run of a brief: its depth, its budget, what it spent and how it ended.' },
    { table: 'researchQueries', path: 'research/queries.jsonl', page: 200, describe: 'Every web search and page address a research run sent, as its result page lists them, and any it was refused.' },
    { table: 'researchFindings', path: 'research/findings.jsonl', page: 200, describe: 'Every finding a research run made: its claim and summary. What each rests on is in research/citations.jsonl.' },
    { table: 'researchCitations', path: 'research/citations.jsonl', page: 200, describe: 'What each finding rests on: the page’s address and title, or the file you attached, and the words quoted from it, found word for word.' },
    { table: 'researchProposals', path: 'decisions/research-proposals.jsonl', page: 200, describe: 'Every change research proposed (to the bible or a scene’s note), the findings it cites, and your decision on it.' },
    { table: 'sources', path: 'sources/sources.jsonl', page: 200, describe: 'The files in the book’s source library: name, format, version and when you uploaded them (a file is kept only as the text chunks below).' },
    { table: 'sourceChunks', path: 'sources/chunks.jsonl', page: 100, describe: 'The text of your uploaded sources, as the chunks Inkquisitor keeps (the file itself is never stored).' },
    { table: 'stressTests', path: 'interviews/stress-tests.jsonl', page: 100, describe: 'Every stress test of the book and what it covered.' },
    { table: 'stressWeakPoints', path: 'interviews/stress-weak-points.jsonl', page: 200, describe: 'Every weak point those stress tests found: its label, the questions it asks and what it cites.' },
    { table: 'gapHunts', path: 'interviews/gap-hunts.jsonl', page: 100, describe: 'The book’s gap hunts (the newest it keeps): the gaps found and the reasons given for the ones picked.' },
    { table: 'materialAnswers', path: 'materials/answers.jsonl', page: 200, describe: 'Every answer you gave in a materials interview (logline, synopsis, query letter, blurb, comparable titles, series, store listing), every revision of it.' },
    { table: 'materialVersions', path: 'materials/versions.jsonl', page: 100, describe: 'Every version of every draft from your answers and of your edits to it: each sentence, and the answers and facts it cites.' },
    { table: 'queryLetterVariants', path: 'materials/query-letter-variants.jsonl', page: 200, describe: 'Your query letter’s variants for named agents: the agent’s name and your personal line.' },
    { table: 'commentThreads', path: 'collaboration/comment-threads.jsonl', page: 200, describe: 'Every comment thread on the book: what it is about (a bible entry, a relation, a scene or a proposed change) and whether it was resolved.' },
    { table: 'comments', path: 'collaboration/comments.jsonl', page: 200, describe: 'Every comment in those threads: its text, who wrote it and when.' },
    { table: 'editorQuestions', path: 'collaboration/editor-questions.jsonl', page: 200, describe: 'Every question a collaborator wrote for one of your interviews, and whether it was asked.' },
    { table: 'gameDocuments', path: 'engine/documents.jsonl', page: 5, describe: 'A game’s specs and level layouts as they were handed to an engine, every one kept: its number, its fingerprint and its text.' },
    { table: 'agentRuns', path: 'engine/runs.jsonl', page: 200, describe: 'Every run on a game’s engine project: what you asked for, its limits and how it ended.' },
    { table: 'agentSteps', path: 'engine/steps.jsonl', page: 5, describe: 'Every turn of the model in those runs: what it was sent and what it answered.' },
    { table: 'agentToolCalls', path: 'engine/tool-calls.jsonl', page: 5, describe: 'Every command in those runs: what it was to change, what the tool answered, what was read back and how it ended.' },
    { table: 'engineReceipts', path: 'engine/receipts.jsonl', page: 200, describe: 'What those runs made in the engine: for each thing, where it lies there, what was measured, whether it was as planned, and whether it was taken back.' },
    { table: 'toolApprovals', path: 'engine/approvals.jsonl', page: 200, describe: 'Your yes or no to each of those commands, and when.' },
    { table: 'gameAssets', path: 'assets/assets.jsonl', page: 200, describe: 'A game’s assets: which entry of the bible each is for, its key, its budget and the engines it is for.' },
    { table: 'gameAssetVersions', path: 'assets/versions.jsonl', page: 20, describe: 'Every version of those assets: its files by name, size and fingerprint, where they came from and under which licence, what the checks found, and what you decided.' },
    { table: 'recombinationPlans', path: 'patterns/plans.jsonl', page: 20, describe: 'Your story plans: the title and notes you gave each, the catalogue patterns it lays over the book and how they are joined, its steps with the beat you said realizes each, and the order and ties the patterns ask for, and the structure each plan proposed with what you decided about each proposal (codes and ids; what you accepted is in the bible).' },
    { table: 'recombinationRoles', path: 'patterns/plan-roles.jsonl', page: 200, describe: 'Those plans’ roles: the kinds each takes, the element you bound to it, and the roles of the patterns it stands for.' },
    { table: 'gameMilestones', path: 'milestones.jsonl', page: 200, describe: 'A game’s milestones: the stage and title you gave each, when it was marked, and the fingerprint of the game spec it recorded. The design as it stood then is not in this archive; the bible here is the game as it stands now.' },
];

/** The other files of a book's folder. */
export const BOOK_FILES = {
    book: { path: 'book.json', describe: 'The book’s details: title, whether it is a book or a game, logline, genre, audience, target length and stage, and the series library’s sources it draws on.' },
    bundle: { path: 'bible-bundle.zip', describe: 'The book bible as it stands, in the Markdown bundle format the bible export writes — byte for byte the same file — which Import takes back.' },
    docx: { path: 'manuscript/manuscript.docx', describe: 'The manuscript as a Word document: parts, chapters and scenes in order, with your emphasis.' },
    markdown: { path: 'manuscript/manuscript.md', describe: 'The manuscript as Markdown.' },
    outline: { path: 'manuscript/outline.json', describe: 'The manuscript’s structure: every part, chapter and scene with its title, word count, point of view, setting, story time, note, card and links to the bible and the plot beats.' },
} as const;

/** The archive's own files, at its root. */
export const ROOT_FILES = {
    readme: { path: 'README.md', describe: 'This file.' },
    manifest: { path: 'manifest.json', describe: 'The format, when the archive was made, and every file it holds with its row count.' },
    workspace: { path: 'workspace.json', describe: 'The workspace’s name and its members’ roles and names (never their email addresses).' },
    audit: { path: 'audit/audit-log.jsonl', describe: 'The workspace’s audit trail: who did what and when, as ids, counts and codes (it never holds your text).' },
    seriesSources: { path: 'series/sources.jsonl', describe: 'The workspace’s series library: the files shared across books.' },
    seriesChunks: { path: 'series/chunks.jsonl', describe: 'The text of the series library’s sources, as kept chunks.' },
    seriesFacts: { path: 'series/facts.jsonl', describe: 'The facts recorded from the series library, with your decisions.' },
    authorBioAnswers: { path: 'author-bio/answers.jsonl', describe: 'Every answer you gave in the author bio interview, every revision of it (one bio for every book).' },
    authorBioVersions: { path: 'author-bio/versions.jsonl', describe: 'Every version of your author bio: each sentence, and the answers it cites.' },
} as const;

/**
 * What the archive deliberately does not hold, said in its README, keyed so every table the archive leaves out names
 * its sentence (A-64: `tests/unit/export/archive-coverage.test.ts` classifies every model of the schema).
 */
export const NOT_INCLUDED_REASONS = {
    recentlyDeleted: 'Books and scenes in Recently deleted: restore one before you export it (a deleted scene’s versions are in its book’s history all the same).',
    embeddings: 'Embeddings (vectors): numbers derived from your text, made again from it.',
    proseChecks: 'Prose-check notes and your dismissals of them: worked out again from your text (a dismissal names its sentence only by a fingerprint).',
    bookkeeping:
        'The background work’s bookkeeping: the reconciling of each interview round, the nightly continuity check and draft reading, why a deep check showed the facts it did, the reading of your bible into facts and its queues, the flags that an entry may need updating, and the summary a long interview keeps of its earlier rounds for the model — all made from what this archive holds.',
    modelCalls: 'Model-call records and the month’s AI spend: what each call cost and how it ended, holding no text.',
    exportFiles:
        'Files made on a book’s Exports page (DOCX, EPUB, PDF, the bible’s Markdown), the recorded versions they were built from and the covers uploaded for them: each export is made again from its book, and a cover is the image you uploaded.',
    linksAndInvites: 'Invitations and read-only share links: only a fingerprint of each link is kept, so a link cannot be exported, and the people you invited are in workspace.json.',
    settings: 'Settings: interview defaults, prose-check and continuity settings, which style sheet covers which part, notification switches, and which books each collaborator may open. Set them again where you need them.',
    engineConnections:
        'Where your game engines and their projects are on your computer: a path means nothing on another one, so link the folders again there. The projects themselves, the checkpoints Inkquisitor keeps of them, and the files of your assets, are files on your computer and are not copied into this archive.',
    billing: 'Your plan, billing and usage counts, and which books stay writable on a smaller plan: they are about your subscription, not your writing, and Settings → Plan and billing shows them.',
    notifications: 'In-app notifications and the record of reminder emails sent: each only points at something this archive holds.',
    // 8.2 (D111): the operator's review of the story-pattern catalogue, about two public-domain works.
    catalogueReview: 'Your verdicts on the readings of the story-pattern catalogue’s two works (the operator’s review page): they are about those public-domain works, not your writing, and the page exports them itself, as review.json.',
    // 17.1 (D82): the evidence room is left out of every copy. Said here so that nobody looks for it in the archive.
    evidence:
        'Studies of games: the notes you took on a game you studied, what you declared about it and what was worked out from them. They are kept apart from your own projects, only on your own computer, and are left out of every export and backup on purpose.',
} as const;

export type NotIncludedReason = keyof typeof NOT_INCLUDED_REASONS;

/** The README's "Not in this archive" list. */
export const NOT_INCLUDED: readonly string[] = Object.values(NOT_INCLUDED_REASONS);
