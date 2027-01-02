/**
 * Every list query has an index, every workspace table leads with its
 * workspace, every foreign key is indexed (Phase 1.H, item 4).
 *
 * Ported from inflect-compliance's
 * `tests/guardrails/schema-index-coverage.test.ts` (docs/carve-manifest.md):
 * the four layers, read from the LIVE schema through the structured parser
 * (`tests/helpers/prisma-schema-models.ts`), never a migration file.
 *
 *   Layer A  [auto]     every model with a `workspaceId` has an index, unique
 *                       or id LED by `workspaceId` (Postgres uses an index's
 *                       leftmost prefix; every repository query filters by it).
 *   Layer B  [auto]     every foreign key is indexed: some index leads with one
 *                       of its columns other than `workspaceId`, or with
 *                       `workspaceId` and then one of them, so the reverse
 *                       lookup (and its cascade) is no sequential scan. A key
 *                       of `workspaceId` alone is Layer A's.
 *   Layer C  [curated]  `LIST_QUERY_INDEXES`: the composite index each list
 *                       query's filter and order stand on, asserted to exist
 *                       exactly.
 *   C-completeness      every model a `findMany` or `groupBy` in first-party code
 *            [auto]     (`FIRST_PARTY_ROOTS`) reads is in Layer C or in `LIST_MODELS_INDEX_SUFFICIENT`
 *                       with a reason: a new list query on a new model fails
 *                       until somebody looks at its index.
 *
 * Every exemption carries a reason and fails when stale. inflect's baseline
 * maps (dozens of exempt foreign keys) are not carried: Inkquisitor starts at
 * zero, so every map below is empty or curated.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { leadingIndexedFields, parseSchemaModels, type SchemaModel } from '../helpers/prisma-schema-models';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyModules, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const MODELS = parseSchemaModels();
const MODEL_BY_NAME = new Map(MODELS.map((m) => [m.name, m]));

/** Foreign keys allowed without an index, `Model.field` → why. Empty: every key is indexed. */
const FK_INDEX_EXEMPT: Readonly<Record<string, string>> = {};

/** The index each list query stands on. */
interface ListQueryIndex {
    model: string;
    fields: readonly string[];
    justification: string;
}

const LIST_QUERY_INDEXES: readonly ListQueryIndex[] = [
    { model: 'Book', fields: ['workspaceId', 'updatedAt'], justification: 'the books list: live books, most recently updated first' },
    { model: 'Book', fields: ['workspaceId', 'deletedAt'], justification: 'the recently-deleted list, newest deletion first' },
    { model: 'Book', fields: ['deletedAt'], justification: 'the purge’s discovery across workspaces: deleted at or before the cutoff' },
    { model: 'BibleElement', fields: ['workspaceId', 'bookId', 'kind', 'name'], justification: 'the board and its pages: a kind’s elements by name; the count per kind' },
    { model: 'BibleElement', fields: ['bookId', 'slug'], justification: 'slug lookups: import matching, free-slug candidates' },
    { model: 'BibleField', fields: ['workspaceId', 'elementId'], justification: 'an element’s fields, and the keys of a page of elements' },
    { model: 'BibleRelation', fields: ['fromElementId', 'toElementId', 'type'], justification: 'an element’s relations from its own end' },
    { model: 'BibleRelation', fields: ['bookId', 'toElementId'], justification: 'an element’s relations from the other end' },
    { model: 'BibleRelation', fields: ['workspaceId', 'bookId'], justification: 'a book’s relations (the export)' },
    { model: 'BibleEntryVersion', fields: ['elementId', 'versionNumber'], justification: 'the history newest first, and the latest number every save reads' },
    { model: 'BibleRelationField', fields: ['workspaceId', 'relationId'], justification: 'a relation’s fields, and those of the relations a page reads (Phase 3.3)' },
    { model: 'BibleRelationVersion', fields: ['relationId', 'versionNumber'], justification: 'a relation’s history newest first, and the latest number every save reads (Phase 3.3)' },
    { model: 'Question', fields: ['bookId', 'relationId', 'createdAt'], justification: 'earlier sessions’ questions about a relation (book-wide deduplication, Phase 3.3)' },
    { model: 'EnrichmentProposal', fields: ['relationId', 'fieldKey'], justification: 'the other pending proposals for one relation field (superseded on an acceptance, Phase 3.3)' },
    { model: 'InterviewSession', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s interviews, newest first (Phase 2.2)' },
    { model: 'InterviewRound', fields: ['sessionId', 'number'], justification: 'a session’s rounds by number' },
    { model: 'Question', fields: ['roundId', 'position'], justification: 'a round’s questions in their order' },
    { model: 'Question', fields: ['workspaceId', 'sessionId', 'id'], justification: 'a session’s questions; a question by id within its session' },
    { model: 'Question', fields: ['bookId', 'elementId', 'createdAt'], justification: 'earlier sessions’ questions about an element (book-wide deduplication)' },
    { model: 'Question', fields: ['workspaceId', 'bookId', 'dedupeKey'], justification: 'exact repeats anywhere in the book, by keyed dedupe key' },
    { model: 'Answer', fields: ['workspaceId', 'sessionId', 'questionId'], justification: 'a session’s answers, every revision, by question' },
    { model: 'ReconcileRun', fields: ['workspaceId', 'sessionId'], justification: 'a session’s reconcile runs (Phase 2.5)' },
    { model: 'EnrichmentProposal', fields: ['workspaceId', 'sessionId', 'createdAt'], justification: 'a session’s proposals in the order they were made (the review)' },
    { model: 'EnrichmentProposal', fields: ['workspaceId', 'bookId', 'status'], justification: 'a book’s pending proposals: counts per session, pending new-element names' },
    { model: 'EnrichmentProposal', fields: ['elementId', 'fieldKey'], justification: 'the other pending proposals for one field (superseded on an acceptance)' },
    { model: 'ResearchBrief', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s research briefs, newest first (Phase 2.6, the Research page)' },
    { model: 'ResearchSource', fields: ['workspaceId', 'briefId'], justification: 'a brief’s attached files' },
    { model: 'ResearchRun', fields: ['workspaceId', 'briefId', 'createdAt'], justification: 'a brief’s runs, newest first (and the latest run of each brief)' },
    { model: 'ResearchFinding', fields: ['workspaceId', 'runId', 'position'], justification: 'a run’s findings in order' },
    { model: 'ResearchProposal', fields: ['workspaceId', 'runId', 'createdAt'], justification: 'a run’s proposals in the order they were made' },
    { model: 'ResearchProposal', fields: ['elementId', 'fieldKey'], justification: 'the other pending research proposals for one field (superseded on an acceptance)' },
    { model: 'ResearchEgress', fields: ['workspaceId', 'runId', 'position'], justification: 'a run’s queries and fetch URLs in order (decision D15, the run’s result page)' },
    { model: 'Source', fields: ['workspaceId', 'libraryId', 'createdAt'], justification: 'a library’s sources, newest first (Phase 4.0: the Sources and Series pages, the book’s source set)' },
    { model: 'SourceChunk', fields: ['workspaceId', 'sourceId', 'position'], justification: 'a source’s chunks in order (the ingestion’s cursor, embedding, the retriever’s bounded scan)' },
    { model: 'StoryFact', fields: ['workspaceId', 'sourceId', 'status', 'chunkId', 'position'], justification: 'a view’s facts by source and status in chunk order (the Facts page, the confirmed facts the frontier reads)' },
    { model: 'BookSeriesSource', fields: ['workspaceId', 'bookId'], justification: 'a book’s opted-in series sources (D26)' },
    { model: 'StoryFact', fields: ['workspaceId', 'bookId', 'subjectElementId'], justification: 'a book’s live bible facts about some elements (Phase 4.1: the frontier’s check, the retriever, an extraction’s resolve)' },
    { model: 'StoryFact', fields: ['workspaceId', 'bookId', 'elementId', 'supersededAt'], justification: 'the live facts one element’s versions state (Phase 4.1: NO_LONGER_STATED)' },
    { model: 'StoryFactProvenance', fields: ['workspaceId', 'factId'], justification: 'a fact’s provenance (Phase 4.1)' },
    { model: 'StoryFactProposal', fields: ['workspaceId', 'bookId', 'status', 'createdAt'], justification: 'a book’s pending proposals, newest first (Phase 4.1: the Facts page)' },
    { model: 'StoryFactProposal', fields: ['workspaceId', 'bookId', 'status', 'reason', 'createdAt'], justification: 'a book’s pending proposals of one reason, newest first, and their counts (4.H-b: the Continuity page at 10,000 facts)' },
    { model: 'BibleFactExtraction', fields: ['origin', 'status', 'createdAt'], justification: 'the dispatchers’ scans for due extractions across workspaces, by origin (Phase 4.1; 4.H-b: SAVE minutely, BACKFILL hourly)' },
    { model: 'BibleFactExtraction', fields: ['origin', 'workspaceId', 'status'], justification: 'the minutely discovery’s distinct workspaces with due rows, in workspace order from its cursor (4.H-b, #60.4)' },
    { model: 'BibleFactExtraction', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s extractions, newest first (Phase 4.1)' },
    { model: 'EmbeddingTask', fields: ['createdAt'], justification: 'the minutely dispatcher’s scan for workspaces with vectors due (Phase 4.1)' },
    { model: 'EmbeddingTask', fields: ['workspaceId', 'createdAt'], justification: 'a workspace’s oldest embedding tasks (Phase 4.1)' },
    { model: 'StoryFactOverride', fields: ['workspaceId', 'bookId', 'factId'], justification: 'a book’s overrides of the facts on one page (D26)' },
    { model: 'ContinuityRun', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s nightly runs, newest first (Phase 4.2: the Continuity page’s last run)' },
    { model: 'ContinuitySelectionSubject', fields: ['workspaceId', 'bookId', 'subjectKey'], justification: 'the Continuity page’s explanation: a book’s explained subjects by key (reasoning roadmap I4)' },
    { model: 'ContinuitySelectionPair', fields: ['workspaceId', 'bookId', 'runId', 'subjectKey'], justification: 'the explained run’s witness pairs, by subject (reasoning roadmap I4)' },
    { model: 'ContinuityExplanationDismissal', fields: ['workspaceId', 'bookId', 'subjectKey', 'contentKey'], justification: 'which of the shown explanations the author dismissed, by subject and content key (reasoning roadmap I4.H): the unique key' },
    { model: 'ContinuityExplanationDismissal', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s oldest dismissals, dropped past the bound (reasoning roadmap I4.H)' },
    { model: 'StoryThread', fields: ['workspaceId', 'bookId', 'updatedAt'], justification: 'a book’s threads, most recently changed first (Phase 4.2: the Continuity page)' },
    { model: 'StoryThread', fields: ['workspaceId', 'bookId', 'state', 'createdAt'], justification: 'a book’s open threads, oldest first (Phase 4.2: what a bible fact extraction is shown)' },
    { model: 'StoryThreadProposal', fields: ['workspaceId', 'bookId', 'status', 'createdAt'], justification: 'a book’s pending thread proposals, newest first (Phase 4.2: the Continuity page)' },
    { model: 'StaleFlag', fields: ['workspaceId', 'bookId', 'status', 'raisedAt'], justification: 'a book’s open stale flags, newest first (Phase 4.2: the Continuity page, the nightly sweep)' },
    { model: 'StressTest', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s stress tests, newest first (Phase 4.3: the Interrogate page; a live one refuses a second)' },
    { model: 'GapHunt', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s gap hunts, newest first (Phase 4.3: the newest is read; older ones beyond the kept few are pruned)' },
    { model: 'StressWeakPoint', fields: ['workspaceId', 'stressTestId'], justification: 'the weak points of the listed stress tests (Phase 4.3)' },
    { model: 'InterviewCompaction', fields: ['workspaceId', 'sessionId'], justification: 'a session’s summaries of its earlier rounds (Phase 4.3)' },
    { model: 'StoryMap', fields: ['bookId', 'kind'], justification: 'a book’s maps, one of each kind, which a bible deletion locks and snapshots (Phase 3.1, D20)' },
    { model: 'MapNode', fields: ['mapId', 'bibleElementId'], justification: 'a story map’s nodes, by element (Phase 3.1)' },
    { model: 'MapEdge', fields: ['mapId', 'bibleRelationId'], justification: 'a story map’s edges, by relation (Phase 3.1)' },
    { model: 'MapSnapshot', fields: ['mapId', 'version'], justification: 'a story map’s history, newest save first (Phase 3.1)' },
    { model: 'ManuscriptScene', fields: ['workspaceId', 'bookId', 'deletedAt'], justification: 'a manuscript’s Recently deleted scenes, newest first, and its deleted scenes per chapter (5.H-a, issue #71)' },
    { model: 'ManuscriptScene', fields: ['deletedAt'], justification: 'the daily scene purge’s scan for scenes deleted 30 days ago, every workspace (5.H-a)' },
    { model: 'Workspace', fields: ['deletedAt'], justification: 'the daily workspace purge’s scan for workspaces deleted 30 days ago (5.H-a, D36)' },
    { model: 'ManuscriptPart', fields: ['workspaceId', 'bookId'], justification: 'a book’s manuscript parts: the outline (Phase 5.1)' },
    { model: 'ManuscriptChapter', fields: ['workspaceId', 'bookId'], justification: 'a book’s manuscript chapters: the outline (Phase 5.1)' },
    { model: 'ManuscriptChapter', fields: ['partId', 'rank'], justification: 'a part’s chapters in order: placing a new or moved chapter (Phase 5.1)' },
    { model: 'ManuscriptScene', fields: ['workspaceId', 'bookId'], justification: 'a book’s scenes: the outline and its word counts, no text (Phase 5.1)' },
    { model: 'ManuscriptScene', fields: ['chapterId', 'rank'], justification: 'a chapter’s scenes in order: placing a new or moved scene, a chapter’s deletion count (Phase 5.1)' },
    { model: 'SceneElementLink', fields: ['sceneId', 'elementId'], justification: 'a scene’s linked elements (its primary key, Phase 5.1)' },
    { model: 'SceneBeatLink', fields: ['sceneId', 'beatElementId'], justification: 'the plot beats a scene dramatises (its primary key, Phase 5.1)' },
    { model: 'SceneBeatLink', fields: ['bookId', 'beatElementId'], justification: 'a plot beat’s scenes (D33 item 2: the beat’s page and the plot board’s sheet)' },
    { model: 'SceneVersion', fields: ['sceneId', 'versionNumber'], justification: 'a scene’s history newest first, and the newest version every save compares (Phase 5.1)' },
    { model: 'ProseFinding', fields: ['workspaceId', 'checkId'], justification: 'a scene check’s findings, by position: the editor’s margin (Phase 5.2, D34)' },
    { model: 'ProseDismissal', fields: ['workspaceId', 'bookId', 'sentenceKey'], justification: 'which of a check’s sentence keys the book dismissed (Phase 5.2, D34)' },
    { model: 'ProseDismissal', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s oldest dismissals, dropped past the bound (Phase 5.2, D34)' },
    { model: 'StyleSheetPart', fields: ['workspaceId', 'bookId', 'styleElementId'], justification: 'a book’s part-sheet links, read whole for the check and the settings (the 5.H-b review, the D37 addendum A): led by the workspace and the book' },
    { model: 'ProseUsefulnessReview', fields: ['workspaceId', 'sampleKey'], justification: 'the owner’s overrules of the usefulness rubric, in key order (Phase 5.H-b): the unique key, led by the workspace' },
    { model: 'PatternCatalogueReview', fields: ['workspaceId', 'work', 'contentHash'], justification: 'the operator’s verdicts on one catalogue work, in content-hash order (8.2, D111): the unique key, led by the workspace' },
    { model: 'StoryThreadSceneLink', fields: ['workspaceId', 'bookId', 'status', 'createdAt'], justification: 'a book’s plant / pay-off proposals by status, newest first: the Continuity page (Phase 5.3, D35)' },
    { model: 'StoryThreadSceneLink', fields: ['workspaceId', 'bookId', 'sceneId'], justification: 'a scene’s plant / pay-off links: the scene editor’s side panel (Phase 5.3, D35)' },
    { model: 'SceneCard', fields: ['workspaceId', 'bookId', 'sceneId'], justification: 'the cards of an interview’s or a review’s scenes, by id (its unique key, Phase 5.3)' },
    { model: 'SceneCardVersion', fields: ['sceneId', 'versionNumber'], justification: 'a scene card’s history newest first (its unique key, Phase 5.3), as a scene’s own versions' },
    { model: 'Export', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s exports newest first, and those queued or running: the exports page (Phase 6.2, D39)' },
    { model: 'Export', fields: ['workspaceId', 'status', 'expiresAt'], justification: 'the retention’s due exports of one workspace, oldest expiry first (Phase 6.2, D39)' },
    { model: 'MaterialAnswer', fields: ['workspaceId', 'bookId', 'kind', 'questionKey', 'revision'], justification: 'a book’s materials answers, each question’s newest revision (Phase 6.3, D40): the unique key; the export reads a book’s rows in id order under the same lead' },
    { model: 'MaterialVersion', fields: ['workspaceId', 'bookId', 'kind', 'versionNumber'], justification: 'a material’s versions newest first, and each material’s newest (Phase 6.3, D40): the unique key' },
    { model: 'QueryLetterVariant', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s query letter variants, oldest first (Phase 6.3, D40): the Materials page' },
    { model: 'AuthorBioAnswer', fields: ['workspaceId', 'questionKey', 'revision'], justification: 'the workspace’s author bio answers, each question’s newest revision (Phase 6.3, D40): the unique key' },
    { model: 'AuthorBioVersion', fields: ['workspaceId', 'versionNumber'], justification: 'the author bio’s versions newest first (Phase 6.3, D40): the unique key' },
    { model: 'WorkspaceInvite', fields: ['workspaceId', 'createdAt'], justification: 'a workspace’s invitations newest first (Phase 7.3, D46): the collaborators page' },
    { model: 'MembershipBookGrant', fields: ['workspaceId', 'membershipId'], justification: 'a collaborator’s granted books (Phase 7.3, D46): the gate and the collaborators page' },
    { model: 'CommentThread', fields: ['workspaceId', 'bookId', 'lastActivityAt'], justification: 'a book’s comment threads, newest activity first (Phase 7.3, D46): the book’s comments page' },
    { model: 'CommentThread', fields: ['bookId', 'elementId', 'lastActivityAt'], justification: 'an element’s threads, newest activity first (Phase 7.3, D46): its comments panel' },
    { model: 'Notification', fields: ['workspaceId', 'userId', 'createdAt'], justification: 'the bell (#110): a person’s notifications here, newest first, and the unread count' },
    { model: 'Comment', fields: ['workspaceId', 'threadId', 'createdAt'], justification: 'the threads’ comments oldest first (Phase 7.3, D46)' },
    { model: 'EditorQuestion', fields: ['workspaceId', 'sessionId', 'status', 'createdAt'], justification: 'a session’s queued editor questions, oldest first (Phase 7.3, D46): the round that asks them' },
    { model: 'ShareLink', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s share links newest first (Phase 7.3, D46): the sharing page' },
    { model: 'ToolConnection', fields: ['workspaceId', 'tool', 'createdAt'], justification: 'the programs one tool was found as, newest first (Phase 13.2, D77)' },
    { model: 'GameProjectLink', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a game’s linked folders, oldest first (Phase 13.2)' },
    { model: 'AgentRun', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a game’s runs, newest first (Phase 13.2)' },
    { model: 'AgentRun', fields: ['workspaceId', 'bookId', 'projectLinkId', 'createdAt'], justification: 'one linked folder’s runs, newest first (Phase 13.2)' },
    { model: 'AgentToolCall', fields: ['runId', 'position'], justification: 'a run’s calls in order, and its newest (its unique key, Phase 13.2)' },
    { model: 'ProjectCheckpoint', fields: ['workspaceId', 'bookId', 'runId', 'createdAt'], justification: 'a run’s copies, newest first (Phase 13.3)' },
    { model: 'ProjectCheckpoint', fields: ['workspaceId', 'bookId', 'projectLinkId', 'createdAt'], justification: 'one linked folder’s copies, newest first, and a book’s for the purges (Phase 13.3)' },
    { model: 'ToolApproval', fields: ['workspaceId', 'bookId', 'runId'], justification: 'a run’s decisions (Phase 13.2)' },
    { model: 'GameMilestone', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a game’s milestones, newest first (Phase 12.9)' },
    { model: 'RecombinationPlan', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a book’s story plans, oldest first, at most 20 (Phase 8.3)' },
    { model: 'RecombinationPlanPattern', fields: ['planId', 'position'], justification: 'a plan’s pinned patterns in their order, at most 6 (8.3): the unique key, led by the plan' },
    { model: 'RecombinationRole', fields: ['planId', 'roleKey'], justification: 'a plan’s roles, at most 24 (8.3): the unique key, led by the plan; the order is sorted in memory' },
    { model: 'RecombinationStep', fields: ['planId', 'stepKey'], justification: 'a plan’s steps, at most 60 (8.3): the unique key, led by the plan; the order is sorted in memory' },
    { model: 'RecombinationConstraint', fields: ['planId', 'constraintKey'], justification: 'a plan’s constraints in key order (8.3): the unique key, led by the plan' },
    { model: 'PatternProposal', fields: ['workspaceId', 'bookId', 'planId', 'createdAt'], justification: 'a plan’s proposals, pending oldest first and decided newest first, at most 60 pending and 100 decided shown (8.4)' },
    { model: 'GameAsset', fields: ['workspaceId', 'bookId', 'createdAt'], justification: 'a game’s assets, oldest first (Phase 14.1)' },
    { model: 'GameAssetVersion', fields: ['assetId', 'number'], justification: 'an asset’s versions, newest first (its unique key, Phase 14.1)' },
    { model: 'AiCallLog', fields: ['workspaceId', 'bookId'], justification: 'a book’s calls grouped by feature, tier and outcome: the AI-use record (Phase 7.4)' },
    { model: 'WorkspaceMembership', fields: ['userId'], justification: 'a person’s workspaces' },
    { model: 'WorkspaceMembership', fields: ['workspaceId', 'userId'], justification: 'a workspace’s members' },
    { model: 'WorkspaceMembership', fields: ['workspaceId', 'id'], justification: 'the lifecycle email dispatcher’s pages of a workspace’s members, in id order after its member cursor (issue #106 item 2)' },
    { model: 'UserSession', fields: ['userId', 'revokedAt'], justification: 'a person’s live sessions' },
    // The evidence room (Phase 17.1, D82): every list is one study's rows, or a workspace's studies.
    { model: 'EvidenceStudy', fields: ['workspaceId', 'createdAt'], justification: 'a workspace’s studies of games, newest first (Phase 17.1)' },
    { model: 'EvidenceStudy', fields: ['workspaceId', 'id'], justification: 'a purged workspace’s study folders, a page in id order (its unique key, Phase 17.1)' },
    { model: 'EvidenceUnit', fields: ['workspaceId', 'studyId', 'position'], justification: 'a study’s parts in the author’s order (Phase 17.1)' },
    { model: 'EvidenceItem', fields: ['workspaceId', 'studyId', 'createdAt'], justification: 'a study’s pieces of evidence, oldest first (Phase 17.1)' },
    { model: 'EvidenceClaim', fields: ['workspaceId', 'studyId', 'createdAt'], justification: 'a study’s claims, oldest first (Phase 17.1)' },
    { model: 'EvidenceRun', fields: ['workspaceId', 'studyId', 'createdAt'], justification: 'a study’s runs, newest first (Phase 17.1)' },
    { model: 'EvidenceSession', fields: ['workspaceId', 'studyId', 'position'], justification: 'a study’s sittings of play, in the order played (Phase 17.2)' },
    { model: 'EvidenceAsk', fields: ['workspaceId', 'studyId', 'createdAt'], justification: 'a study’s questions of play, in the order asked (Phase 17.2)' },
    { model: 'EvidenceCitation', fields: ['workspaceId', 'studyId', 'claimId'], justification: 'what a study’s claims cite, claim by claim (Phase 17.2)' },
];

/**
 * The author-led indexes a member's activity is read through (issue #106 item 1): the weekly note's three counts
 * (`LifecycleEmailRepository.progress`) and the reminder's idle clock (`lastSaveAt`) filter each table by workspace and
 * author over a time window, every hour for every opted-in member. Counts and raw SQL, so Layer C's list scan does not
 * see them: they are curated here, and each must exist exactly.
 */
const AUTHOR_ACTIVITY_INDEXES: readonly ListQueryIndex[] = [
    { model: 'Answer', fields: ['workspaceId', 'answeredById', 'createdAt'], justification: 'the weekly note’s questions answered; the idle clock' },
    { model: 'BibleEntryVersion', fields: ['workspaceId', 'authorId', 'createdAt'], justification: 'the weekly note’s bible changes; the idle clock' },
    { model: 'SceneVersion', fields: ['workspaceId', 'authorId', 'createdAt'], justification: 'the weekly note’s scenes saved; the idle clock' },
    { model: 'BibleRelationVersion', fields: ['workspaceId', 'authorId', 'createdAt'], justification: 'the idle clock' },
    { model: 'SceneNoteVersion', fields: ['workspaceId', 'authorId', 'createdAt'], justification: 'the idle clock' },
    { model: 'SceneCardVersion', fields: ['workspaceId', 'authorId', 'createdAt'], justification: 'the idle clock' },
    { model: 'MapSnapshot', fields: ['workspaceId', 'createdById', 'createdAt'], justification: 'the idle clock' },
    { model: 'MaterialAnswer', fields: ['workspaceId', 'createdById', 'createdAt'], justification: 'the idle clock' },
    { model: 'MaterialVersion', fields: ['workspaceId', 'createdById', 'createdAt'], justification: 'the idle clock' },
    { model: 'RecombinationPlan', fields: ['workspaceId', 'editedById', 'updatedAt'], justification: 'the idle clock: a story plan edited (8.3)' },
];

/** Models read by a list query whose index the model's leading ones already give, → why. */
const LIST_MODELS_INDEX_SUFFICIENT: Readonly<Record<string, string>> = {
    GameDocument: 'a game’s documents, read whole only by the workspace export (13.2): `[workspaceId, bookId, …]` finds the book’s, five a page in id order',
    EngineReceipt: 'a game’s receipts, read whole only by the workspace export (13.3): `[workspaceId, bookId, …]` finds the book’s, a page in id order',
    AgentStep: 'a game’s runs’ steps, read whole only by the workspace export (13.2): `[workspaceId, bookId, …]` finds the book’s, five a page in id order',
    NotificationPreference:
        'a person’s notification switches in one workspace (#110): by primary key `[workspaceId, userId, kind]`, at most the three kinds',
    EnrichmentCitation:
        'the answers cited by the proposals that put a cleared field on a slot’s beat (#55 item 4): its primary key `[proposalId, answerId]` leads with the proposal and is the read’s order, at most a few proposals and 2,000 rows',
    JobCursor:
        'the embedding backfill’s read of its per-workspace cursors (7.4, D41): by primary key (`name IN …`), at most 50 names a tick',
    User: 'the lifecycle email dispatcher’s read of one workspace’s members as recipients (7.2, D44): by primary key (`id IN …`), at most 50 ids a workspace',
    EmailPreference:
        'a person’s lifecycle email choices (7.2, D44): its unique `[userId, category]` leads with the person, and a person holds at most one row per category (two)',
    LifecycleEmail:
        'the dispatcher’s re-queue of rows a lost job left QUEUED (7.2, D44): `[workspaceId, status, createdAt]` is exactly the read’s filter and order, at most 20 rows a workspace a tick',
    BillingAccount:
        'the daily purge’s retry of deleted workspaces’ subscription cancellations (the 7.1 review, #98): the read joins each account (one per workspace, unique on `workspaceId`) to its workspace through `Workspace.deletedAt`’s own index, so only deleted workspaces — a 30-day window — are read, at most 50 a run',
    StripeCustomerCleanup:
        'purged workspaces’ Stripe customers still to delete (the 7.1 review, #98): a row lives only from a purge until Stripe answers, read oldest first through its `[createdAt]` index, at most 50 a run',
    BookWritableChoice:
        'the books an owner keeps writable past a downgrade (the 7.1 review, #97): its key `[workspaceId, bookId]` leads with the workspace, and a workspace holds at most one row per book its plan allows (five on Author), so the read is a handful of rows',
    AiSpendReservation:
        'the expired-reservation sweep (2.H, issue #30 item 9): a workspace holds one row per call in flight, so `[workspaceId, periodStart, expiresAt]`, led by the workspace, bounds the read to a handful of rows',
    ExportSnapshot:
        'the scene purge’s snapshots holding a purged scene (6.2, D39): `[workspaceId, bookId, kind, contentHash]` (unique), led by the workspace and the book, bounds the read to one book’s recorded versions — one per distinct content, a few hundred at most — and the array test runs over those',
    ExportCover:
        'a book’s current covers at a replacement or removal (A-60), and its oldest removed covers past the cap when one is added (owner decision 2026-12-22): `[workspaceId, bookId, createdAt]`, led by the workspace and the book, bounds the read to one book’s covers (at most `COVERS_KEPT_PER_BOOK_MAX` + 1), and the ids read back after the delete are those few; the retention’s due removed covers of one workspace go through `[workspaceId, removedAt]`, at most 200 a run',
    AuditLog: 'the full export’s pages of one workspace’s trail in id order (5.H-a): `[workspaceId, createdAt]`, led by the workspace, bounds the read to that workspace; a page is 500 rows, read once a download',
    SceneNoteVersion: 'the full export’s pages of one book’s note versions in id order (5.H-a): `[workspaceId, bookId]` bounds the read to the book; read once a download',
    ResearchCitation:
        'the full export’s pages of one book’s citations in id order (A-64): led by the workspace, each joined to its finding through the finding’s unique `[workspaceId, runId, id]` (the citation’s own `[workspaceId, runId, findingId]`) to keep the book’s; at most four a finding, read once a download',
};

// ─── The checks (pure, so the negative controls can drive them) ─────

export function fkCovered(model: SchemaModel, group: readonly string[]): boolean {
    const constructs = [...model.blockIndexes, ...model.blockUniques, ...(model.blockId ? [model.blockId] : [])];
    const singles = [...(model.fieldIdName ? [model.fieldIdName] : []), ...model.fieldUniqueNames];
    const own = group.filter((f) => f !== 'workspaceId');
    return (
        own.some((f) => singles.includes(f)) ||
        constructs.some((c) => (c[0] !== 'workspaceId' && own.includes(c[0])) || (c[0] === 'workspaceId' && own.includes(c[1])))
    );
}

export function fkViolations(models: readonly SchemaModel[]): string[] {
    const out: string[] = [];
    for (const m of models) {
        for (const group of m.relationFkFieldGroups) {
            if (group.every((f) => f === 'workspaceId')) continue; // Layer A's.
            if (!fkCovered(m, group)) out.push(`${m.name}.${group.filter((f) => f !== 'workspaceId').join('+')}`);
        }
    }
    return out;
}

/** Layer A: the workspace-scoped models (a `workspaceId` column) no index, unique or id leads with `workspaceId`. */
export function workspaceLeadViolations(models: readonly SchemaModel[]): string[] {
    return models.filter((m) => m.scalarFieldNames.includes('workspaceId') && !leadingIndexedFields(m).has('workspaceId')).map((m) => m.name);
}

/** Every index, unique and id a model declares, each as its column list. */
function declaredIndexes(m: SchemaModel): string[][] {
    return [...m.blockIndexes, ...m.blockUniques, ...(m.blockId ? [m.blockId] : []), ...m.fieldUniqueNames.map((f) => [f])];
}

/** Layer C: the curated list indexes the schema does not declare EXACTLY (model unknown, or no index with these columns in this order). */
export function listIndexViolations(indexes: readonly ListQueryIndex[], byName: ReadonlyMap<string, SchemaModel>): string[] {
    return indexes
        .filter((i) => {
            const m = byName.get(i.model);
            return !m || !declaredIndexes(m).some((c) => c.length === i.fields.length && c.every((f, n) => f === i.fields[n]));
        })
        .map((i) => `${i.model}(${i.fields.join(', ')})`);
}

/** Models a `<accessor>.findMany(` / `.groupBy(` call names, in the given sources. */
export function listQueriedModels(sources: readonly string[], known: ReadonlySet<string>): Set<string> {
    const found = new Set<string>();
    for (const text of sources) {
        for (const m of text.matchAll(/\b([a-z][A-Za-z0-9]*)\.(?:findMany|groupBy)\s*\(/g)) {
            const name = m[1][0].toUpperCase() + m[1].slice(1);
            if (known.has(name)) found.add(name);
        }
    }
    return found;
}

// ─── Against the schema ─────────────────────────────────────────────

describe('parser sanity (a parser that broke would pass every layer vacuously)', () => {
    it('reads every model, with its indexes and foreign keys', () => {
        expect(MODELS.length).toBeGreaterThanOrEqual(12);
        expect(MODEL_BY_NAME.get('BibleElement')?.blockIndexes).toContainEqual(['workspaceId', 'bookId', 'kind', 'name']);
        expect(MODEL_BY_NAME.get('BibleRelation')?.relationFkFieldGroups).toContainEqual(['bookId', 'fromElementId']);
        expect(MODEL_BY_NAME.get('Book')?.fieldIdName).toBe('id');
        expect(MODELS.reduce((n, m) => n + m.relationFkFieldGroups.length, 0)).toBeGreaterThanOrEqual(12);
    });
});

describe('Layer A: every workspace-scoped model leads an index with workspaceId', () => {
    const scoped = MODELS.filter((m) => m.scalarFieldNames.includes('workspaceId'));
    it('finds the workspace-scoped models', () => {
        expect(scoped.length).toBeGreaterThanOrEqual(8);
    });
    it('each has an index led by workspaceId', () => {
        expect(workspaceLeadViolations(MODELS)).toEqual([]);
    });
});

describe('Layer B: every foreign key is indexed', () => {
    const violations = fkViolations(MODELS);
    it('no foreign key without an index (FK_INDEX_EXEMPT names any with a reason)', () => {
        expect(violations.filter((v) => !(v in FK_INDEX_EXEMPT))).toEqual([]);
    });
    it('no stale exemption', () => {
        expect(Object.keys(FK_INDEX_EXEMPT).filter((k) => !violations.includes(k))).toEqual([]);
    });
});

describe('Layer C: the index of every list query exists, exactly', () => {
    it('every curated index is declared, exactly', () => {
        expect(listIndexViolations(LIST_QUERY_INDEXES, MODEL_BY_NAME)).toEqual([]);
    });
    it('every curated entry says why', () => {
        expect(LIST_QUERY_INDEXES.filter((i) => i.justification.trim().length < 10)).toEqual([]);
    });
});

describe('the author activity a lifecycle email reads stands on author-led indexes (issue #106 item 1)', () => {
    it('every curated index is declared, exactly', () => {
        expect(listIndexViolations(AUTHOR_ACTIVITY_INDEXES, MODEL_BY_NAME)).toEqual([]);
    });
    it('the activity reads name exactly these tables (a new kind of save joins the list with its index)', () => {
        const repo = fs.readFileSync(path.join(REPO_ROOT, 'src/app-layer/repositories/lifecycle-email.repository.ts'), 'utf8');
        // Not activity: a row's own book (the sample book left out) and its question's book (a collaborator's scope), each
        // looked up by primary key from the activity row the index found.
        const byPrimaryKey = new Set(['Book', 'Question']);
        const sqlTables = new Set([...repo.matchAll(/FROM "([A-Za-z]+)" [a-z]\b/g)].map((m) => m[1]).filter((t) => !byPrimaryKey.has(t)));
        const counted = new Set([...repo.matchAll(/\bdb\.([a-z][A-Za-z]+)\.count\(/g)].map((m) => m[1][0].toUpperCase() + m[1].slice(1)).filter((t) => t !== 'Workspace'));
        expect([...new Set([...sqlTables, ...counted])].sort()).toEqual([...new Set(AUTHOR_ACTIVITY_INDEXES.map((i) => i.model))].sort());
    });
});

describe('Layer C-completeness: every model a list query reads is triaged', () => {
    const known = new Set(MODEL_BY_NAME.keys());
    const curated = new Set(LIST_QUERY_INDEXES.map((i) => i.model));
    /** Each model a population's list queries read, with the first-party files that read it. */
    const readersOf = (p: Population): Map<string, string[]> => {
        const readers = new Map<string, string[]>();
        for (const rel of firstPartyModules(p.files).map(repoRelative)) {
            for (const model of listQueriedModels([p.textOf(rel)], known)) readers.set(model, [...(readers.get(model) ?? []), rel]);
        }
        return readers;
    };
    const untriagedIn = (p: Population): string[] =>
        [...readersOf(p)].filter(([m]) => !curated.has(m) && !(m in LIST_MODELS_INDEX_SUFFICIENT)).map(([m, files]) => `${m}: ${files.join(', ')}`).sort();
    const queried = new Set(readersOf(GIT_POPULATION).keys());

    it('finds the list queries (a scan that found none would pass vacuously)', () => {
        expect([...queried]).toEqual(expect.arrayContaining(['Book', 'BibleElement', 'BibleEntryVersion']));
    });
    it('each is in LIST_QUERY_INDEXES or LIST_MODELS_INDEX_SUFFICIENT', () => {
        expect(untriagedIn(GIT_POPULATION)).toEqual([]);
    });
    it('a desktop module that lists a model nobody triaged fails by its file name (Phase 10.1)', () => {
        const model = [...known].find((m) => !queried.has(m) && !curated.has(m) && !(m in LIST_MODELS_INDEX_SUFFICIENT));
        if (model === undefined) throw new Error('every model is list-queried or curated: plant an unread one another way');
        const planted = withPlants({ 'desktop/x.ts': `export const all = (db: Db) => db.${model[0].toLowerCase()}${model.slice(1)}.findMany({ take: 5 });` });
        expect(untriagedIn(planted)).toEqual([`${model}: desktop/x.ts`]);
    });
    it('no stale entry: every curated model is still list-queried', () => {
        expect([...curated, ...Object.keys(LIST_MODELS_INDEX_SUFFICIENT)].filter((m) => !queried.has(m))).toEqual([]);
    });
});

// ─── The checks catch what they should ──────────────────────────────

describe('negative controls', () => {
    const model = (over: Partial<SchemaModel>): SchemaModel => ({
        name: 'X',
        tableName: 'X',
        fields: [],
        scalarFieldNames: [],
        blockIndexes: [],
        blockUniques: [],
        blockId: null,
        fieldIdName: 'id',
        fieldUniqueNames: [],
        relationFkFieldGroups: [],
        relations: [],
        hasField: () => false,
        ...over,
    });

    it('flags a foreign key no index leads, and passes one a composite covers', () => {
        expect(fkViolations([model({ relationFkFieldGroups: [['workspaceId', 'bookId']] })])).toEqual(['X.bookId']);
        expect(fkViolations([model({ relationFkFieldGroups: [['workspaceId', 'bookId']], blockIndexes: [['workspaceId', 'bookId', 'kind']] })])).toEqual([]);
        expect(fkViolations([model({ relationFkFieldGroups: [['authorId']], blockIndexes: [['createdAt', 'authorId']] })])).toEqual(['X.authorId']);
        expect(fkViolations([model({ relationFkFieldGroups: [['bookId', 'fromId']], blockUniques: [['fromId', 'toId']] })])).toEqual([]);
        // The workspace key alone is Layer A's, not B's.
        expect(fkViolations([model({ relationFkFieldGroups: [['workspaceId']] })])).toEqual([]);
    });

    // Issue #29 item 5: Layers A and C were checked by hand only.
    it('Layer A flags a workspace-scoped model no index leads with workspaceId', () => {
        const scoped = { scalarFieldNames: ['id', 'workspaceId', 'bookId'] };
        expect(workspaceLeadViolations([model({ ...scoped, blockIndexes: [['bookId', 'workspaceId']] })])).toEqual(['X']);
        expect(workspaceLeadViolations([model({ ...scoped, blockUniques: [['bookId', 'workspaceId']], fieldUniqueNames: ['bookId'] })])).toEqual(['X']);
        expect(workspaceLeadViolations([model({ ...scoped, blockIndexes: [['workspaceId', 'bookId']] })])).toEqual([]);
        expect(workspaceLeadViolations([model({ ...scoped, blockId: ['workspaceId', 'id'], fieldIdName: null })])).toEqual([]);
        // A model with no workspace column is not Layer A's.
        expect(workspaceLeadViolations([model({ scalarFieldNames: ['id', 'bookId'] })])).toEqual([]);
    });

    it('Layer C flags a curated index that is missing, a prefix, a superset, reordered, or on an unknown model', () => {
        const byName = new Map([['X', model({ blockIndexes: [['workspaceId', 'bookId', 'createdAt']], blockUniques: [['bookId', 'slug']], fieldUniqueNames: ['code'] })]]);
        const entry = (m: string, fields: string[]): ListQueryIndex => ({ model: m, fields, justification: 'a planted control' });
        expect(listIndexViolations([entry('X', ['workspaceId', 'bookId', 'createdAt']), entry('X', ['bookId', 'slug']), entry('X', ['code'])], byName)).toEqual([]);
        expect(
            listIndexViolations(
                [entry('X', ['workspaceId', 'bookId']), entry('X', ['workspaceId', 'bookId', 'createdAt', 'id']), entry('X', ['bookId', 'workspaceId', 'createdAt']), entry('X', ['status']), entry('Y', ['workspaceId'])],
                byName,
            ),
        ).toEqual(['X(workspaceId, bookId)', 'X(workspaceId, bookId, createdAt, id)', 'X(bookId, workspaceId, createdAt)', 'X(status)', 'Y(workspaceId)']);
    });

    it('finds the models list queries name, and only real ones', () => {
        const found = listQueriedModels(['db.bibleElement.findMany({ take: 1 })', 'tx.book.groupBy({ by: ["stage"] })', 'delegate.findMany()'], new Set(['BibleElement', 'Book']));
        expect([...found].sort()).toEqual(['BibleElement', 'Book']);
    });
});
