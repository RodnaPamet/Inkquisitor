/**
 * Which encrypted columns the D9 egress index reads (A-30; the owner's decision 3, 2026-12-22), one table shared by
 * tests/guards/research-egress-index-coverage.test.ts (every encrypted column is classified, each reason written) and
 * tests/integration/research-egress-index.test.ts (every INDEXED column is planted in a real book and a brief quoting
 * it is refused). A column labelled INDEXED that `readBookText` does not read therefore fails the integration test,
 * where the label alone once passed (final review, tests-6).
 */
export const INDEXED = 'INDEXED';
const HISTORY = 'history: an earlier state of text the index reads as it stands now; a long history would pass the index’s character bound and refuse every brief';
const MODEL_WRITTEN = 'written by the model from text the index reads (the bible, the manuscript, the answers), never the author’s own';
const RESEARCH = 'research’s own rows: where facts came from, as the web addresses in the bible are; indexing them would refuse every later query on the topic';
const NOT_TEXT = 'not text the book holds: a key, a tool’s message, or a copy of indexed text';
/** Owner decision 3 (2026-12-22): D9 covers the author's own words, and these are somebody else's. */
export const OTHERS_WORDS = 'other people’s words about the book (a collaborator’s comment, an editor’s question for the author), not the author’s own: kept out of the D9 index by the owner’s decision 3 (2026-12-22)';
/** Owner decision 3 (2026-12-22): the source library holds what the author reads from, not what the author wrote. */
export const THIRD_PARTY = 'the source library: third-party text the author uploads to read from (published books, other people’s notes), not the author’s own words; kept out of the D9 index by the owner’s decision 3 (2026-12-22)';

/** `Model.field` → INDEXED, or why a brief may carry it. */
const MACHINE_PATH = 'a path on the author’s computer, not their writing';
const TOOL_TEXT = 'what was sent to a tool or a model and what came back, not the author’s own words';

export const CLASSIFICATION: Readonly<Record<string, string>> = {
    'Book.logline': INDEXED,
    'Book.penName': 'the author’s name, not the book’s text: a brief may name its author',
    'BibleElement.summary': INDEXED,
    'BibleField.value': INDEXED,
    'BibleRelation.note': INDEXED,
    'BibleRelationField.value': INDEXED,
    'BibleEntryVersion.snapshot': HISTORY,
    'BibleEntryVersion.changeSummary': HISTORY,
    'BibleRelationVersion.snapshot': HISTORY,
    'BibleRelationVersion.changeSummary': HISTORY,
    'Question.text': MODEL_WRITTEN,
    'Question.options': MODEL_WRITTEN,
    'Question.scaleLabels': MODEL_WRITTEN,
    'Question.recommendedAnswer': MODEL_WRITTEN,
    'Question.rationale': MODEL_WRITTEN,
    'Question.challengeQuote': 'a challenge quotes stored bible text, which is indexed',
    'Answer.text': INDEXED,
    'Answer.choice': 'a picked option: one of the question’s options exactly, worded by the model or by code, never the author’s own (the note given with a pick is `Answer.text`, which is indexed)',
    'EnrichmentProposal.proposedValue': MODEL_WRITTEN,
    'EnrichmentProposal.newName': MODEL_WRITTEN,
    'EnrichmentProposal.newSummary': MODEL_WRITTEN,
    'ResearchBrief.question': 'the brief itself, which the check judges',
    'ResearchBrief.purpose': 'the brief itself, which the check judges',
    'ResearchBrief.sourceUrls': 'the brief itself, which the check judges',
    'ResearchSource.filename': RESEARCH,
    'ResearchSource.text': RESEARCH,
    'ResearchFinding.claim': RESEARCH,
    'ResearchFinding.summary': RESEARCH,
    'ResearchFinding.noFitReason': RESEARCH,
    'ResearchCitation.url': RESEARCH,
    'ResearchCitation.title': RESEARCH,
    'ResearchCitation.quotedSpan': RESEARCH,
    'ResearchProposal.proposedValue': RESEARCH,
    'ResearchProposal.newName': RESEARCH,
    'ResearchProposal.newSummary': RESEARCH,
    'ResearchProposal.rationale': RESEARCH,
    'ResearchEgress.text': 'what a run already sent',
    'StoryMap.freeformJson': INDEXED,
    'MapSnapshot.snapshot': HISTORY,
    'Source.filename': THIRD_PARTY,
    'SourceChunk.text': THIRD_PARTY,
    'SourceChunk.headingPath': THIRD_PARTY,
    'StoryFact.subjectName': MODEL_WRITTEN,
    'StoryFact.objectLiteral': MODEL_WRITTEN,
    'StoryFact.statement': MODEL_WRITTEN,
    'StoryFact.quote': 'a span of indexed text, or of the source library’s third-party text, which is not',
    'StoryFact.storyTimeFrom': MODEL_WRITTEN,
    'StoryFact.storyTimeTo': MODEL_WRITTEN,
    'StoryFactOverride.text': INDEXED,
    'StoryThread.title': INDEXED,
    'StoryThread.note': INDEXED,
    'StoryThread.dropReason': INDEXED,
    'StoryThreadProposal.title': MODEL_WRITTEN,
    'StoryThreadProposal.quote': 'a span of indexed text',
    'StressWeakPoint.title': MODEL_WRITTEN,
    'StressWeakPoint.questions': MODEL_WRITTEN,
    'GapHunt.picks': MODEL_WRITTEN,
    'InterviewCompaction.summary': MODEL_WRITTEN,
    'ManuscriptPart.title': INDEXED,
    'ManuscriptChapter.title': INDEXED,
    'ManuscriptScene.title': INDEXED,
    'ManuscriptScene.text': INDEXED,
    'ManuscriptScene.storyTime': INDEXED,
    'ManuscriptScene.note': INDEXED,
    'SceneVersion.text': HISTORY,
    'SceneNoteVersion.note': HISTORY,
    'ProseFinding.detail': 'a prose check’s words, drawn from a scene, which is indexed',
    'ProseBookBaseline.baseline': 'word counts drawn from the scenes, which are indexed',
    'StoryThreadSceneLink.quote': 'a span of a scene, which is indexed',
    'SceneCard.goal': INDEXED,
    'SceneCard.conflict': INDEXED,
    'SceneCard.outcome': INDEXED,
    'SceneCard.change': INDEXED,
    'SceneCardVersion.snapshot': HISTORY,
    'ExportSnapshot.payload': NOT_TEXT,
    'Export.fileKey': NOT_TEXT,
    'Export.validationMessages': NOT_TEXT,
    'ExportCover.fileKey': NOT_TEXT,
    // 17.1 (D82): a study's key. The words of a studied game are sealed with it, outside the manifest, and are no part of
    // the author's own book: a brief is never held to them, and no research index reads the evidence room.
    'EvidenceKey.studyKey': NOT_TEXT,
    'PatternCatalogueReview.correctedGloss': 'the operator’s gloss of a passage of a public-domain catalogue work (8.2, D111), in the operator’s workspace: no word of any book',
    // 8.3 (D58): a story plan's title and notes, the author's words about the book.
    'RecombinationPlan.planTitle': INDEXED,
    'RecombinationPlan.planNotes': INDEXED,
    'MaterialAnswer.text': INDEXED,
    'MaterialVersion.content': INDEXED,
    'QueryLetterVariant.agentName': 'a literary agent’s name: a real person a brief may research',
    'QueryLetterVariant.personalLine': INDEXED,
    'AuthorBioAnswer.text': INDEXED,
    'AuthorBioVersion.content': INDEXED,
    'Comment.body': OTHERS_WORDS,
    'EditorQuestion.text': OTHERS_WORDS,
    'ToolConnection.executable': MACHINE_PATH,
    'GameProjectLink.rootPath': MACHINE_PATH,
    'GameProjectLink.checkpointRoot': MACHINE_PATH,
    'GameProjectLink.versionControl': 'the names of files in the author’s engine project, and counts: none of it was written in the app',
    'GameDocument.body': 'a spec or a layout made by code from the bible, whose text is indexed where it is written',
    'AgentRun.goal': INDEXED,
    'AgentStep.request': TOOL_TEXT,
    'AgentStep.answer': TOOL_TEXT,
    'AgentToolCall.args': TOOL_TEXT,
    'AgentToolCall.dryRun': TOOL_TEXT,
    'AgentToolCall.result': TOOL_TEXT,
    'GameAsset.ask': 'where files are on the author’s computer, and who made them: no sentence of the book',
    // 12.9: the title the author gives a marked moment of a game's design, as a chapter's title is.
    'GameMilestone.title': INDEXED,
    'GameAssetVersion.manifest': 'ids, hashes and figures, with the names other people gave to the parts of their files and their own name: no sentence of the book',
    'ProjectCheckpoint.storeRoot': MACHINE_PATH,
    'ProjectCheckpoint.manifest': MACHINE_PATH,
    'ProjectCheckpoint.rollback': MACHINE_PATH,
    'EngineReceipt.enginePath': MACHINE_PATH,
};

/**
 * What the owner's decision 3 (2026-12-22) keeps OUT, with the reason it gives: changing one of these to INDEXED, or
 * to another reason, is a change to that decision, never a tidying of this file.
 */
export const DELIBERATELY_EXCLUDED: Readonly<Record<string, string>> = {
    'Comment.body': OTHERS_WORDS,
    'EditorQuestion.text': OTHERS_WORDS,
    'Source.filename': THIRD_PARTY,
    'SourceChunk.text': THIRD_PARTY,
    'SourceChunk.headingPath': THIRD_PARTY,
};

/** What the same decision brings IN: the author's own words in the interviews and the submission materials. */
export const AUTHOR_WORDS_INDEXED = ['Answer.text', 'MaterialAnswer.text', 'MaterialVersion.content', 'QueryLetterVariant.personalLine', 'AuthorBioAnswer.text', 'AuthorBioVersion.content'] as const;

/** The columns classified INDEXED, as `Model.field`, sorted. */
export const indexedColumns = (): string[] => Object.keys(CLASSIFICATION).filter((column) => CLASSIFICATION[column] === INDEXED).sort();
