/**
 * Every encrypted author-text field is sanitised on its way in (Phase 1.1,
 * roadmap 1.H item 1, built here so no write path lands unsanitised).
 *
 * Encryption hides a value at rest; it does nothing for whoever later READS
 * the value — the editor, an export, a prompt. So every column of the
 * encrypted-fields manifest (`src/lib/security/encrypted-fields.ts`) is
 * classified below with the sanitiser its write path calls, and this suite
 * checks, from the source in git:
 *
 *   1. every manifest field is classified, and nothing classified is stale;
 *   2. the model is written through Prisma in ONE file, its repository (no
 *      second write path around it), and by no raw INSERT or UPDATE anywhere
 *      in first-party code (`FIRST_PARTY_ROOTS`);
 *   3. every file that CALLS one of the repository's write methods also calls
 *      the field's sanitiser — so a new usecase that writes the model without
 *      it fails here;
 *   4. each sanitiser reaches a primitive of `src/lib/security/sanitize.ts`
 *      (a wrapper that stopped calling one would pass rule 3 vacuously);
 *   5. every OTHER method of the repository that writes the model (Phase
 *      1.H: `softDelete`, `touch`, …) writes a `data` object the guard can
 *      read and that does not name the field — so a write method added to a
 *      repository is not a way around rule 3 for being missing from
 *      `writeMethods`.
 *
 * File-grained on purpose: it proves the call is THERE, not that every value
 * flows through it. The behaviour — a `<script>` written through each path is
 * stored stripped — is tests/integration/bible-validation.test.ts. The
 * checker is proved against synthetic sources at the bottom.
 */
import * as ts from 'typescript';
import { ENCRYPTED_FIELDS } from '@/lib/security/encrypted-fields';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyModules, repoRelative } from '../helpers/repo-files';

interface Classification {
    /** The repository object whose write methods store the field. */
    repository: string;
    writeMethods: readonly string[];
    /** The function every caller of those methods must also call. */
    sanitiser: string;
    /** Set when the value is not author input but built from stored, already-sanitised rows. */
    derived?: string;
    /**
     * For a DERIVED value alone: other serialisers of the same value, one per form it takes, any of which a caller may
     * call in place of `sanitiser` (12.9: a recorded GAME version is written by the milestones too, which serialise no
     * manuscript). Each is named here, so a caller that serialises with none of them still fails.
     */
    orBy?: readonly string[];
}

const PATH_WHY = 'A full path on this computer, refused by cleanRootPath unless it is one (length, control characters, a network or a relative path): cleaned as prose it would name another folder.';
const TOOL_JSON_WHY = 'JSON code writes, bounded, holding what was sent to a tool or a model and what it answered: kept as it came, so the record is true, and drawn as text.';

const COVERAGE: Readonly<Record<string, Classification>> = {
    // Through `bookWrite` (6.2 review): every book write's one sanitiser. Classed by `optionalBlock` the logline passed
    // in the bundle import only because that file sanitises an element's summary with it too.
    'Book.logline': { repository: 'BookRepository', writeMethods: ['create', 'update'], sanitiser: 'bookWrite' },
    'Book.penName': { repository: 'BookRepository', writeMethods: ['create', 'update'], sanitiser: 'bookWrite' },
    'BibleElement.summary': { repository: 'BibleElementRepository', writeMethods: ['create', 'update'], sanitiser: 'optionalBlock' },
    'BibleField.value': { repository: 'BibleFieldRepository', writeMethods: ['upsert'], sanitiser: 'normaliseFieldValue' },
    'BibleRelation.note': { repository: 'BibleRelationRepository', writeMethods: ['create', 'updateNote'], sanitiser: 'optionalBlock' },
    'BibleEntryVersion.changeSummary': { repository: 'BibleVersionRepository', writeMethods: ['create'], sanitiser: 'optionalBlock' },
    'BibleEntryVersion.snapshot': {
        repository: 'BibleVersionRepository',
        writeMethods: ['create'],
        sanitiser: 'buildSnapshot',
        derived:
            'The snapshot is serialised from the element and field rows as they stand in the same transaction, every one of which ' +
            'came through the sanitisers above; a restore re-sanitises each value it applies.',
    },
    // Phase 3.3 (D24): a relation's fields and its version history, as an element's.
    'BibleRelationField.value': { repository: 'BibleRelationFieldRepository', writeMethods: ['upsert'], sanitiser: 'normaliseFieldValue' },
    'BibleRelationVersion.changeSummary': { repository: 'BibleRelationVersionRepository', writeMethods: ['create'], sanitiser: 'optionalBlock' },
    'BibleRelationVersion.snapshot': {
        repository: 'BibleRelationVersionRepository',
        writeMethods: ['create'],
        sanitiser: 'buildRelationSnapshot',
        derived: 'The snapshot is serialised from the relation and relation-field rows as they stand in the same transaction, every one of which came through the sanitisers above.',
    },
    // Phase 2.2: a generated question is model output built from author text, sanitised as author text.
    'Question.text': { repository: 'QuestionRepository', writeMethods: ['create'], sanitiser: 'sanitiseQuestionForStorage' },
    'Question.options': { repository: 'QuestionRepository', writeMethods: ['create'], sanitiser: 'sanitiseQuestionForStorage' },
    'Question.scaleLabels': { repository: 'QuestionRepository', writeMethods: ['create'], sanitiser: 'sanitiseQuestionForStorage' },
    'Question.recommendedAnswer': { repository: 'QuestionRepository', writeMethods: ['create'], sanitiser: 'sanitiseQuestionForStorage' },
    'Question.rationale': { repository: 'QuestionRepository', writeMethods: ['create'], sanitiser: 'sanitiseQuestionForStorage' },
    'Question.challengeQuote': { repository: 'QuestionRepository', writeMethods: ['create'], sanitiser: 'sanitiseQuestionForStorage' },
    'Answer.text': { repository: 'AnswerRepository', writeMethods: ['create'], sanitiser: 'plainBlock' },
    'Answer.choice': { repository: 'AnswerRepository', writeMethods: ['create'], sanitiser: 'plainLine' },
    // Phase 2.5: a proposal's value is model output drawn from the author's answers; a new element's name and summary are their words.
    'EnrichmentProposal.proposedValue': { repository: 'EnrichmentProposalRepository', writeMethods: ['create'], sanitiser: 'sanitiseProposalForStorage' },
    'EnrichmentProposal.newName': { repository: 'EnrichmentProposalRepository', writeMethods: ['create'], sanitiser: 'sanitiseProposalForStorage' },
    'EnrichmentProposal.newSummary': { repository: 'EnrichmentProposalRepository', writeMethods: ['create'], sanitiser: 'sanitiseProposalForStorage' },
    'ResearchBrief.question': { repository: 'ResearchBriefRepository', writeMethods: ['create'], sanitiser: 'sanitiseBriefForStorage' },
    'ResearchBrief.purpose': { repository: 'ResearchBriefRepository', writeMethods: ['create'], sanitiser: 'sanitiseBriefForStorage' },
    'ResearchBrief.sourceUrls': { repository: 'ResearchBriefRepository', writeMethods: ['create'], sanitiser: 'sanitiseBriefForStorage' },
    'ResearchSource.filename': { repository: 'ResearchSourceRepository', writeMethods: ['create'], sanitiser: 'sanitiseSourceForStorage' },
    'ResearchSource.text': { repository: 'ResearchSourceRepository', writeMethods: ['create'], sanitiser: 'sanitiseSourceForStorage' },
    'ResearchFinding.claim': { repository: 'ResearchFindingRepository', writeMethods: ['create'], sanitiser: 'sanitiseFindingForStorage' },
    'ResearchFinding.summary': { repository: 'ResearchFindingRepository', writeMethods: ['create'], sanitiser: 'sanitiseFindingForStorage' },
    'ResearchFinding.noFitReason': { repository: 'ResearchFindingRepository', writeMethods: ['create'], sanitiser: 'sanitiseFindingForStorage' },
    'ResearchCitation.url': { repository: 'ResearchCitationRepository', writeMethods: ['create'], sanitiser: 'sanitiseFindingForStorage' },
    'ResearchCitation.title': { repository: 'ResearchCitationRepository', writeMethods: ['create'], sanitiser: 'sanitiseFindingForStorage' },
    'ResearchCitation.quotedSpan': { repository: 'ResearchCitationRepository', writeMethods: ['create'], sanitiser: 'sanitiseFindingForStorage' },
    'ResearchProposal.proposedValue': { repository: 'ResearchProposalRepository', writeMethods: ['create'], sanitiser: 'sanitiseResearchProposalForStorage' },
    'ResearchProposal.newName': { repository: 'ResearchProposalRepository', writeMethods: ['create'], sanitiser: 'sanitiseResearchProposalForStorage' },
    'ResearchProposal.newSummary': { repository: 'ResearchProposalRepository', writeMethods: ['create'], sanitiser: 'sanitiseResearchProposalForStorage' },
    'ResearchProposal.rationale': { repository: 'ResearchProposalRepository', writeMethods: ['create'], sanitiser: 'sanitiseResearchProposalForStorage' },
    'ResearchEgress.text': { repository: 'ResearchEgressRepository', writeMethods: ['createMany'], sanitiser: 'sanitiseEgressForStorage' },
    'Source.filename': { repository: 'SourceRepository', writeMethods: ['create'], sanitiser: 'sanitiseSourceNameForStorage' },
    'SourceChunk.text': { repository: 'SourceChunkRepository', writeMethods: ['createMany'], sanitiser: 'sanitiseChunkForStorage' },
    'SourceChunk.headingPath': { repository: 'SourceChunkRepository', writeMethods: ['createMany'], sanitiser: 'sanitiseChunkForStorage' },
    'StoryFact.subjectName': { repository: 'StoryFactRepository', writeMethods: ['createMany', 'createBibleFacts', 'createResolutionFact', 'createDraftFacts'], sanitiser: 'sanitiseFactForStorage' },
    'StoryFact.objectLiteral': { repository: 'StoryFactRepository', writeMethods: ['createMany', 'createBibleFacts', 'createResolutionFact', 'createDraftFacts'], sanitiser: 'sanitiseFactForStorage' },
    'StoryFact.statement': { repository: 'StoryFactRepository', writeMethods: ['createMany', 'createBibleFacts', 'createResolutionFact', 'createDraftFacts'], sanitiser: 'sanitiseFactForStorage' },
    'StoryFact.quote': { repository: 'StoryFactRepository', writeMethods: ['createMany', 'createBibleFacts', 'createResolutionFact', 'createDraftFacts'], sanitiser: 'sanitiseFactForStorage' },
    'StoryFact.storyTimeFrom': { repository: 'StoryFactRepository', writeMethods: ['createMany', 'createBibleFacts', 'createResolutionFact', 'createDraftFacts'], sanitiser: 'sanitiseFactForStorage' },
    'StoryFact.storyTimeTo': { repository: 'StoryFactRepository', writeMethods: ['createMany', 'createBibleFacts', 'createResolutionFact', 'createDraftFacts'], sanitiser: 'sanitiseFactForStorage' },
    // Phase 4.2 (D28): a thread's title and note (by hand, or an accepted proposal's), a proposed thread's title and quote.
    'StoryThread.title': { repository: 'StoryThreadRepository', writeMethods: ['create', 'update'], sanitiser: 'sanitiseThreadForStorage' },
    'StoryThread.note': { repository: 'StoryThreadRepository', writeMethods: ['create', 'update'], sanitiser: 'sanitiseThreadForStorage' },
    // Phase 6.1 (D38): why a promise or clue was dropped on purpose.
    'StoryThread.dropReason': { repository: 'StoryThreadRepository', writeMethods: ['create', 'update'], sanitiser: 'sanitiseThreadForStorage' },
    'StoryThreadProposal.title': { repository: 'StoryThreadProposalRepository', writeMethods: ['raise'], sanitiser: 'sanitiseThreadProposalForStorage' },
    'StoryThreadProposal.quote': { repository: 'StoryThreadProposalRepository', writeMethods: ['raise'], sanitiser: 'sanitiseThreadProposalForStorage' },
    'StoryFactOverride.text': { repository: 'StoryFactOverrideRepository', writeMethods: ['upsert'], sanitiser: 'sanitiseOverrideForStorage' },
    // Phase 4.3 (D29): book-level interrogation's model-written text about the book.
    'StressWeakPoint.title': { repository: 'StressWeakPointRepository', writeMethods: ['createMany'], sanitiser: 'sanitiseWeakPointForStorage' },
    'StressWeakPoint.questions': { repository: 'StressWeakPointRepository', writeMethods: ['createMany'], sanitiser: 'sanitiseWeakPointForStorage' },
    'GapHunt.picks': { repository: 'GapHuntRepository', writeMethods: ['create'], sanitiser: 'sanitiseGapPicksForStorage' },
    'InterviewCompaction.summary': { repository: 'InterviewCompactionRepository', writeMethods: ['create'], sanitiser: 'sanitiseSummaryForStorage' },
    // Phase 5.1 (D33): the manuscript. Titles, story time and note are plain text; a scene's text is the prose
    // profile (`storableSceneHtml` over `sanitizeSceneHtml`), and a version of it is the text the same module stored.
    'ManuscriptPart.title': { repository: 'ManuscriptPartRepository', writeMethods: ['create', 'createParts', 'rename'], sanitiser: 'sanitiseManuscriptTitle' },
    'ManuscriptChapter.title': { repository: 'ManuscriptChapterRepository', writeMethods: ['create', 'createChapters', 'rename'], sanitiser: 'sanitiseManuscriptTitle' },
    'ManuscriptScene.title': { repository: 'ManuscriptSceneRepository', writeMethods: ['create', 'createScenes', 'updateMeta'], sanitiser: 'sanitiseManuscriptTitle' },
    'ManuscriptScene.text': { repository: 'ManuscriptSceneRepository', writeMethods: ['setText', 'createScenes'], sanitiser: 'storableSceneHtml' },
    'ManuscriptScene.storyTime': { repository: 'ManuscriptSceneRepository', writeMethods: ['updateMeta'], sanitiser: 'sanitiseStoryTime' },
    'ManuscriptScene.note': { repository: 'ManuscriptSceneRepository', writeMethods: ['setNote'], sanitiser: 'sanitiseSceneNote' },
    'SceneVersion.text': { repository: 'SceneVersionRepository', writeMethods: ['create', 'createMany'], sanitiser: 'storableSceneHtml' },
    'SceneNoteVersion.note': { repository: 'SceneNoteVersionRepository', writeMethods: ['create'], sanitiser: 'sanitiseSceneNote' },
    // Phase 3.1: a story map's freeform layer (sticky notes and loose text) is author text; a snapshot is the saved state.
    'StoryMap.freeformJson': { repository: 'StoryMapRepository', writeMethods: ['create', 'commit'], sanitiser: 'sanitiseFreeformForStorage' },
    'MapSnapshot.snapshot': {
        repository: 'MapSnapshotRepository',
        writeMethods: ['create'],
        sanitiser: 'serialiseMapState',
        derived:
            'A snapshot is the canonical form of the state the same save stores: node and edge rows (ids and numbers, no text) and the ' +
            'freeform layer exactly as sanitiseFreeformForStorage returned it; a restore re-sanitises the layer before it is stored again.',
    },
    // Phase 5.2 (D34): a prose finding's detail (the words it is about, its suggestion) and the book's word baseline.
    'ProseFinding.detail': { repository: 'ProseFindingRepository', writeMethods: ['createMany'], sanitiser: 'sanitiseFindingDetail' },
    'ProseBookBaseline.baseline': {
        repository: 'ProseBaselineRepository',
        writeMethods: ['save'],
        sanitiser: 'serialiseBaseline',
        derived:
            "The baseline is computed by code from the scenes' stored text (every one of which came through storableSceneHtml): a word " +
            "count and the folded Porter2 stems of the book's most frequent words, with their counts, serialised as JSON.",
    },
    // Phase 5.3 (D35): the scene sentence a plant / pay-off proposal cites (the scene's own plain-text slice, like a
    // fact's quote), a scene's card (plain text) and every version of it.
    'StoryThreadSceneLink.quote': { repository: 'ThreadSceneLinkRepository', writeMethods: ['propose'], sanitiser: 'sanitiseLinkQuoteForStorage' },
    'SceneCard.goal': { repository: 'SceneCardRepository', writeMethods: ['upsert'], sanitiser: 'sanitiseSceneCardField' },
    'SceneCard.conflict': { repository: 'SceneCardRepository', writeMethods: ['upsert'], sanitiser: 'sanitiseSceneCardField' },
    'SceneCard.outcome': { repository: 'SceneCardRepository', writeMethods: ['upsert'], sanitiser: 'sanitiseSceneCardField' },
    'SceneCard.change': { repository: 'SceneCardRepository', writeMethods: ['upsert'], sanitiser: 'sanitiseSceneCardField' },
    'SceneCardVersion.snapshot': {
        repository: 'SceneCardVersionRepository',
        writeMethods: ['createVersion'],
        sanitiser: 'serialiseSceneCardSnapshot',
        derived: "A version's snapshot is the card's four fields exactly as the same transaction stores them, each of which came through sanitiseSceneCardField.",
    },
    // Phase 6.2 (D39): the version an export was built from, the key its stored file is sealed under, EPUBCheck's
    // sentences, and the key a cover image is sealed under.
    'ExportSnapshot.payload': {
        repository: 'ExportSnapshotRepository',
        writeMethods: ['create'],
        sanitiser: 'serialiseManuscriptPayload',
        orBy: ['serialiseGamePayload'],
        derived:
            "The payload is serialised by code from rows the same build read: the live scenes' stored text (every one of which came " +
            'through storableSceneHtml), read back as styled blocks, and the titles beside them; or the bible bundle as the 1.3 export ' +
            'reads it (every value through the bible sanitisers); or a game as 12.4 reads it (`readGameSnapshot`: stored entries, fields and links). Nothing in it is new input.',
    },
    'Export.fileKey': {
        repository: 'ExportFileRepository',
        writeMethods: ['markReady'],
        sanitiser: 'newFileKey',
        derived: 'A random 256-bit key, base64, made by newFileKey: no author text.',
    },
    'Export.validationMessages': { repository: 'ExportFileRepository', writeMethods: ['markReady'], sanitiser: 'sanitiseValidationMessages' },
    'ExportCover.fileKey': {
        repository: 'ExportCoverRepository',
        writeMethods: ['create'],
        sanitiser: 'newFileKey',
        derived: 'A random 256-bit key, base64, made by newFileKey: no author text.',
    },
    // Phase 17.1 (D82): a study's own key. The `sealed` columns it seals are not in the manifest: each is named, with its
    // sanitiser, in `tests/guards/evidence-columns.test.ts`.
    'EvidenceKey.studyKey': {
        repository: 'EvidenceKeyRepository',
        writeMethods: ['create'],
        sanitiser: 'newStudyKey',
        derived: 'A random 256-bit key, base64, made by newStudyKey (file-seal\'s newFileKey): no author text.',
    },
    // Phase 6.3 (D40): the materials. An answer is plain text (one line an item for a list question); a version's
    // items are one JSON string, each item's text one plain line; an agent's name one line, the personal line paragraphs.
    'MaterialAnswer.text': { repository: 'MaterialAnswerRepository', writeMethods: ['create'], sanitiser: 'sanitiseMaterialAnswerForStorage' },
    'MaterialVersion.content': { repository: 'MaterialVersionRepository', writeMethods: ['create'], sanitiser: 'sanitiseMaterialContentForStorage' },
    'QueryLetterVariant.agentName': { repository: 'QueryLetterVariantRepository', writeMethods: ['create', 'update'], sanitiser: 'sanitiseQueryVariantForStorage' },
    'QueryLetterVariant.personalLine': { repository: 'QueryLetterVariantRepository', writeMethods: ['create', 'update'], sanitiser: 'sanitiseQueryVariantForStorage' },
    'AuthorBioAnswer.text': { repository: 'AuthorBioAnswerRepository', writeMethods: ['create'], sanitiser: 'sanitiseMaterialAnswerForStorage' },
    'AuthorBioVersion.content': { repository: 'AuthorBioVersionRepository', writeMethods: ['create'], sanitiser: 'sanitiseMaterialContentForStorage' },
    // Phase 7.3 (D46): a comment's body (paragraphs) and an editor question (one line, as its writer wrote it).
    'Comment.body': { repository: 'CommentRepository', writeMethods: ['createComment', 'updateComment'], sanitiser: 'sanitiseCommentBody' },
    'EditorQuestion.text': { repository: 'EditorQuestionRepository', writeMethods: ['create'], sanitiser: 'plainLine' },
    // Phase 13.2 (D77): a goal is prose. A path is checked and never cleaned (cleaned, it is another path), and a tool's or
    // a model's JSON is kept as it came: escaped where it is drawn, fenced before a model reads it.
    'ToolConnection.executable': { repository: 'ToolConnectionRepository', writeMethods: ['create', 'found'], sanitiser: 'toolPathForStorage', derived: PATH_WHY },
    'GameProjectLink.rootPath': { repository: 'GameProjectLinkRepository', writeMethods: ['create'], sanitiser: 'toolPathForStorage', derived: PATH_WHY },
    'GameProjectLink.checkpointRoot': { repository: 'GameProjectLinkRepository', writeMethods: ['keepCopiesIn'], sanitiser: 'toolPathForStorage', derived: PATH_WHY },
    'GameProjectLink.versionControl': { repository: 'GameProjectLinkRepository', writeMethods: ['versionControlRead'], sanitiser: 'toolJsonForStorage', derived: TOOL_JSON_WHY },
    'GameDocument.body': { repository: 'GameDocumentRepository', writeMethods: ['create'], sanitiser: 'documentBodyForStorage', derived: 'a document made by code from the bible, whose text its own writers sanitised; it is kept byte for byte, because its hash names it' },
    'AgentRun.goal': { repository: 'AgentRunRepository', writeMethods: ['create'], sanitiser: 'sanitiseGoalForStorage' },
    'AgentStep.request': { repository: 'AgentStepRepository', writeMethods: ['create'], sanitiser: 'toolJsonForStorage', derived: TOOL_JSON_WHY },
    'AgentStep.answer': { repository: 'AgentStepRepository', writeMethods: ['create'], sanitiser: 'toolJsonForStorage', derived: TOOL_JSON_WHY },
    'AgentToolCall.args': { repository: 'AgentToolCallRepository', writeMethods: ['create'], sanitiser: 'toolJsonForStorage', derived: TOOL_JSON_WHY },
    'AgentToolCall.dryRun': { repository: 'AgentToolCallRepository', writeMethods: ['create'], sanitiser: 'toolJsonForStorage', derived: TOOL_JSON_WHY },
    // Phase 14.1 (D77): an asset's file. Its maker's name is prose; the rest is ids, figures and a file's own names, held to a schema.
    'GameAsset.ask': { repository: 'GameAssetRepository', writeMethods: ['askFor', 'clearAsk'], sanitiser: 'assetAskForStorage' },
    // Phase 12.9 (D74): a milestone's title, one line of the author's.
    'GameMilestone.title': { repository: 'GameMilestoneRepository', writeMethods: ['create'], sanitiser: 'sanitiseMilestoneTitle' },
    // Phase 8.2 (D111): the operator's rewritten gloss of a catalogue occurrence, one line, judged by the reading's own gloss rules.
    'PatternCatalogueReview.correctedGloss': { repository: 'PatternCatalogueReviewRepository', writeMethods: ['set'], sanitiser: 'plainLine' },
    // Phase 8.3 (D58): a recombination plan's title (one line) and notes (a block), the author's.
    'RecombinationPlan.planTitle': { repository: 'RecombinationPlanRepository', writeMethods: ['create', 'update'], sanitiser: 'plainLine' },
    'RecombinationPlan.planNotes': { repository: 'RecombinationPlanRepository', writeMethods: ['create', 'update'], sanitiser: 'plainBlock' },
    'GameAssetVersion.manifest': { repository: 'GameAssetVersionRepository', writeMethods: ['create', 'settleCheck', 'decide'], sanitiser: 'assetManifestForStorage' },
    'AgentToolCall.result': { repository: 'AgentToolCallRepository', writeMethods: ['create', 'settle', 'refuseWithoutCopy'], sanitiser: 'toolJsonForStorage', derived: TOOL_JSON_WHY },
    // Phase 13.3 (D78): where a copy of a project is, what changed in the project meanwhile, and what a rollback would do or did.
    'ProjectCheckpoint.storeRoot': { repository: 'ProjectCheckpointRepository', writeMethods: ['create'], sanitiser: 'toolPathForStorage', derived: PATH_WHY },
    'ProjectCheckpoint.manifest': { repository: 'ProjectCheckpointRepository', writeMethods: ['seen', 'pruned'], sanitiser: 'toolJsonForStorage', derived: TOOL_JSON_WHY },
    'ProjectCheckpoint.rollback': { repository: 'ProjectCheckpointRepository', writeMethods: ['rollback', 'pruned'], sanitiser: 'rollbackNoteText', derived: TOOL_JSON_WHY },
    'EngineReceipt.enginePath': { repository: 'EngineReceiptRepository', writeMethods: ['create'], sanitiser: 'enginePathForStorage', derived: 'where a thing stands in an engine, refused unless it is a path of a stored length without control characters: cleaned as prose it would name another place' },
};

/** Each repository object and the one file allowed to write its model through Prisma. */
const REPOSITORIES: Readonly<Record<string, { file: string; model: string }>> = {
    BookRepository: { file: 'src/app-layer/repositories/book.repository.ts', model: 'Book' },
    BibleElementRepository: { file: 'src/app-layer/repositories/bible.repository.ts', model: 'BibleElement' },
    BibleFieldRepository: { file: 'src/app-layer/repositories/bible.repository.ts', model: 'BibleField' },
    BibleRelationRepository: { file: 'src/app-layer/repositories/bible.repository.ts', model: 'BibleRelation' },
    BibleVersionRepository: { file: 'src/app-layer/repositories/bible.repository.ts', model: 'BibleEntryVersion' },
    BibleRelationFieldRepository: { file: 'src/app-layer/repositories/bible.repository.ts', model: 'BibleRelationField' },
    BibleRelationVersionRepository: { file: 'src/app-layer/repositories/bible.repository.ts', model: 'BibleRelationVersion' },
    QuestionRepository: { file: 'src/app-layer/repositories/interview.repository.ts', model: 'Question' },
    AnswerRepository: { file: 'src/app-layer/repositories/interview.repository.ts', model: 'Answer' },
    EnrichmentProposalRepository: { file: 'src/app-layer/repositories/enrichment.repository.ts', model: 'EnrichmentProposal' },
    ResearchBriefRepository: { file: 'src/app-layer/repositories/research.repository.ts', model: 'ResearchBrief' },
    ResearchSourceRepository: { file: 'src/app-layer/repositories/research.repository.ts', model: 'ResearchSource' },
    ResearchFindingRepository: { file: 'src/app-layer/repositories/research.repository.ts', model: 'ResearchFinding' },
    ResearchCitationRepository: { file: 'src/app-layer/repositories/research.repository.ts', model: 'ResearchCitation' },
    ResearchProposalRepository: { file: 'src/app-layer/repositories/research.repository.ts', model: 'ResearchProposal' },
    ResearchEgressRepository: { file: 'src/app-layer/repositories/research.repository.ts', model: 'ResearchEgress' },
    StoryMapRepository: { file: 'src/app-layer/repositories/story-map.repository.ts', model: 'StoryMap' },
    MapSnapshotRepository: { file: 'src/app-layer/repositories/story-map.repository.ts', model: 'MapSnapshot' },
    SourceRepository: { file: 'src/app-layer/repositories/source.repository.ts', model: 'Source' },
    SourceChunkRepository: { file: 'src/app-layer/repositories/source.repository.ts', model: 'SourceChunk' },
    StoryFactRepository: { file: 'src/app-layer/repositories/source.repository.ts', model: 'StoryFact' },
    StoryFactOverrideRepository: { file: 'src/app-layer/repositories/source.repository.ts', model: 'StoryFactOverride' },
    StoryThreadRepository: { file: 'src/app-layer/repositories/continuity.repository.ts', model: 'StoryThread' },
    StoryThreadProposalRepository: { file: 'src/app-layer/repositories/continuity.repository.ts', model: 'StoryThreadProposal' },
    StressWeakPointRepository: { file: 'src/app-layer/repositories/interrogation.repository.ts', model: 'StressWeakPoint' },
    GapHuntRepository: { file: 'src/app-layer/repositories/interrogation.repository.ts', model: 'GapHunt' },
    InterviewCompactionRepository: { file: 'src/app-layer/repositories/interrogation.repository.ts', model: 'InterviewCompaction' },
    ManuscriptPartRepository: { file: 'src/app-layer/repositories/manuscript.repository.ts', model: 'ManuscriptPart' },
    ManuscriptChapterRepository: { file: 'src/app-layer/repositories/manuscript.repository.ts', model: 'ManuscriptChapter' },
    ManuscriptSceneRepository: { file: 'src/app-layer/repositories/manuscript.repository.ts', model: 'ManuscriptScene' },
    SceneVersionRepository: { file: 'src/app-layer/repositories/manuscript.repository.ts', model: 'SceneVersion' },
    SceneNoteVersionRepository: { file: 'src/app-layer/repositories/manuscript.repository.ts', model: 'SceneNoteVersion' },
    ProseFindingRepository: { file: 'src/app-layer/repositories/prose-check.repository.ts', model: 'ProseFinding' },
    ProseBaselineRepository: { file: 'src/app-layer/repositories/prose-check.repository.ts', model: 'ProseBookBaseline' },
    ThreadSceneLinkRepository: { file: 'src/app-layer/repositories/draft-facts.repository.ts', model: 'StoryThreadSceneLink' },
    SceneCardRepository: { file: 'src/app-layer/repositories/scene-card.repository.ts', model: 'SceneCard' },
    SceneCardVersionRepository: { file: 'src/app-layer/repositories/scene-card.repository.ts', model: 'SceneCardVersion' },
    ExportSnapshotRepository: { file: 'src/app-layer/repositories/export-file.repository.ts', model: 'ExportSnapshot' },
    ExportFileRepository: { file: 'src/app-layer/repositories/export-file.repository.ts', model: 'Export' },
    ExportCoverRepository: { file: 'src/app-layer/repositories/export-file.repository.ts', model: 'ExportCover' },
    EvidenceKeyRepository: { file: 'src/app-layer/repositories/evidence.repository.ts', model: 'EvidenceKey' },
    MaterialAnswerRepository: { file: 'src/app-layer/repositories/materials.repository.ts', model: 'MaterialAnswer' },
    MaterialVersionRepository: { file: 'src/app-layer/repositories/materials.repository.ts', model: 'MaterialVersion' },
    QueryLetterVariantRepository: { file: 'src/app-layer/repositories/materials.repository.ts', model: 'QueryLetterVariant' },
    AuthorBioAnswerRepository: { file: 'src/app-layer/repositories/materials.repository.ts', model: 'AuthorBioAnswer' },
    AuthorBioVersionRepository: { file: 'src/app-layer/repositories/materials.repository.ts', model: 'AuthorBioVersion' },
    CommentRepository: { file: 'src/app-layer/repositories/collaboration.repository.ts', model: 'Comment' },
    EditorQuestionRepository: { file: 'src/app-layer/repositories/collaboration.repository.ts', model: 'EditorQuestion' },
    ToolConnectionRepository: { file: 'src/app-layer/repositories/tools.repository.ts', model: 'ToolConnection' },
    GameProjectLinkRepository: { file: 'src/app-layer/repositories/tools.repository.ts', model: 'GameProjectLink' },
    GameDocumentRepository: { file: 'src/app-layer/repositories/tools.repository.ts', model: 'GameDocument' },
    AgentRunRepository: { file: 'src/app-layer/repositories/tools.repository.ts', model: 'AgentRun' },
    AgentStepRepository: { file: 'src/app-layer/repositories/tools.repository.ts', model: 'AgentStep' },
    ProjectCheckpointRepository: { file: 'src/app-layer/repositories/tools.repository.ts', model: 'ProjectCheckpoint' },
    EngineReceiptRepository: { file: 'src/app-layer/repositories/tools.repository.ts', model: 'EngineReceipt' },
    AgentToolCallRepository: { file: 'src/app-layer/repositories/tools.repository.ts', model: 'AgentToolCall' },
    GameAssetRepository: { file: 'src/app-layer/repositories/game-asset.repository.ts', model: 'GameAsset' },
    GameAssetVersionRepository: { file: 'src/app-layer/repositories/game-asset.repository.ts', model: 'GameAssetVersion' },
    GameMilestoneRepository: { file: 'src/app-layer/repositories/game-readiness.repository.ts', model: 'GameMilestone' },
    PatternCatalogueReviewRepository: { file: 'src/app-layer/repositories/pattern-catalogue-review.repository.ts', model: 'PatternCatalogueReview' },
    RecombinationPlanRepository: { file: 'src/app-layer/repositories/recombination-plan.repository.ts', model: 'RecombinationPlan' },
};

/** Wrappers, where each is defined and what it must call; the chain must end at a primitive. */
const PRIMITIVES = ['sanitizePlainText', 'sanitizeRichTextHtml', 'sanitizeSceneHtml'] as const;
const WRAPPERS: Readonly<Record<string, { file: string; calls: readonly string[] }>> = {
    bookWrite: { file: 'src/app-layer/usecases/books.ts', calls: ['optionalBlock', 'optionalLine'] },
    optionalBlock: { file: 'src/app-layer/usecases/bible-common.ts', calls: ['plainBlock'] },
    optionalLine: { file: 'src/app-layer/usecases/bible-common.ts', calls: ['plainLine'] },
    requiredLine: { file: 'src/app-layer/usecases/bible-common.ts', calls: ['plainLine'] },
    plainBlock: { file: 'src/lib/bible/text.ts', calls: ['sanitizePlainText'] },
    plainLine: { file: 'src/lib/bible/text.ts', calls: ['sanitizePlainText'] },
    normaliseFieldValue: { file: 'src/lib/bible/field-values.ts', calls: ['plainLine', 'sanitizeRichTextHtml'] },
    sanitiseQuestionForStorage: { file: 'src/lib/interview/storage.ts', calls: ['plainLine', 'plainBlock'] },
    sanitiseProposalForStorage: { file: 'src/lib/enrichment/storage.ts', calls: ['storedValue', 'plainBlock'] },
    storedValue: { file: 'src/lib/enrichment/storage.ts', calls: ['normaliseFieldValue'] },
    sanitiseBriefForStorage: { file: 'src/lib/research/storage.ts', calls: ['plainBlock', 'plainLine'] },
    sanitiseSourceForStorage: { file: 'src/lib/research/storage.ts', calls: ['plainBlock', 'plainLine'] },
    sanitiseFindingForStorage: { file: 'src/lib/research/storage.ts', calls: ['plainBlock', 'plainLine'] },
    sanitiseResearchProposalForStorage: { file: 'src/lib/research/storage.ts', calls: ['normaliseFieldValue', 'plainBlock'] },
    sanitiseEgressForStorage: { file: 'src/lib/research/storage.ts', calls: ['plainLine'] },
    sanitiseFreeformForStorage: { file: 'src/lib/canvas/freeform.ts', calls: ['sanitiseFreeformRecords'] },
    sanitiseSourceNameForStorage: { file: 'src/lib/sources/storage.ts', calls: ['plainLine'] },
    sanitiseChunkForStorage: { file: 'src/lib/sources/storage.ts', calls: ['plainBlock', 'plainLine'] },
    sanitiseFactForStorage: { file: 'src/lib/sources/storage.ts', calls: ['plainLine'] },
    sanitiseLinkQuoteForStorage: { file: 'src/lib/draft-facts/storage.ts', calls: ['plainLine'] },
    sanitiseSceneCardField: { file: 'src/lib/manuscript/storage.ts', calls: ['plainBlock'] },
    sanitiseOverrideForStorage: { file: 'src/lib/sources/storage.ts', calls: ['plainBlock'] },
    sanitiseThreadForStorage: { file: 'src/lib/continuity/storage.ts', calls: ['plainLine', 'plainBlock'] },
    sanitiseThreadProposalForStorage: { file: 'src/lib/continuity/storage.ts', calls: ['plainLine'] },
    sanitiseWeakPointForStorage: { file: 'src/lib/stress-test/storage.ts', calls: ['plainLine'] },
    sanitiseGapPicksForStorage: { file: 'src/lib/gap-hunt/storage.ts', calls: ['plainLine'] },
    sanitiseSummaryForStorage: { file: 'src/lib/interview/compaction-prompt.ts', calls: ['plainBlock'] },
    sanitiseManuscriptTitle: { file: 'src/lib/manuscript/storage.ts', calls: ['plainLine'] },
    sanitiseMilestoneTitle: { file: 'src/lib/game/readiness/storage.ts', calls: ['plainLine'] },
    sanitiseStoryTime: { file: 'src/lib/manuscript/storage.ts', calls: ['plainLine'] },
    sanitiseSceneNote: { file: 'src/lib/manuscript/storage.ts', calls: ['plainBlock'] },
    storableSceneHtml: { file: 'src/lib/manuscript/scene-html.ts', calls: ['sanitizeSceneHtml'] },
    sanitiseFreeformRecords: { file: 'src/lib/canvas/freeform.ts', calls: ['cleanValue'] },
    cleanValue: { file: 'src/lib/canvas/freeform.ts', calls: ['cleanString'] },
    cleanString: { file: 'src/lib/canvas/freeform.ts', calls: ['sanitizePlainText'] },
    sanitiseFindingDetail: { file: 'src/lib/prose-checks/storage.ts', calls: ['cleanDetailString'] },
    cleanDetailString: { file: 'src/lib/prose-checks/storage.ts', calls: ['plainLine'] },
    sanitiseValidationMessages: { file: 'src/lib/export/storage.ts', calls: ['plainLine'] },
    sanitiseMaterialAnswerForStorage: { file: 'src/lib/materials/storage.ts', calls: ['plainLine', 'plainBlock'] },
    sanitiseMaterialContentForStorage: { file: 'src/lib/materials/storage.ts', calls: ['plainLine'] },
    sanitiseQueryVariantForStorage: { file: 'src/lib/materials/storage.ts', calls: ['plainLine', 'plainBlock'] },
    sanitiseCommentBody: { file: 'src/lib/collaboration/storage.ts', calls: ['plainBlock'] },
    sanitiseGoalForStorage: { file: 'src/lib/tools/storage.ts', calls: ['plainBlock'] },
    assetManifestForStorage: { file: 'src/lib/game/asset/storage.ts', calls: ['cleanAuthor'] },
    assetAskForStorage: { file: 'src/lib/game/asset/storage.ts', calls: ['cleanAuthor'] },
    cleanAuthor: { file: 'src/lib/game/asset/storage.ts', calls: ['plainLine'] },
};

const WRITE_OPS = ['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'updateManyAndReturn', 'upsert'];

// ─── The checker (pure, so the negative controls can drive it) ──────

function parse(file: string, source: string): ts.SourceFile {
    return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/** Names called as `name(…)`, and `obj.method(…)` pairs, in a source. */
function callsIn(sf: ts.Node): { names: Set<string>; members: Array<{ object: string; method: string }> } {
    const names = new Set<string>();
    const members: Array<{ object: string; method: string }> = [];
    const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n)) {
            const callee = n.expression;
            if (ts.isIdentifier(callee)) names.add(callee.text);
            else if (ts.isPropertyAccessExpression(callee)) {
                const target = callee.expression;
                const object = ts.isIdentifier(target) ? target.text : ts.isPropertyAccessExpression(target) ? target.name.text : '';
                members.push({ object, method: callee.name.text });
            }
        }
        n.forEachChild(visit);
    };
    visit(sf);
    return { names, members };
}

/** The body of a top-level `function name` or `const name = …` in a source, or null. */
function definitionOf(sf: ts.SourceFile, name: string): ts.Node | null {
    for (const st of sf.statements) {
        if (ts.isFunctionDeclaration(st) && st.name?.text === name) return st;
        if (ts.isVariableStatement(st)) {
            for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name) return d;
        }
    }
    return null;
}

const delegateOf = (model: string) => model[0].toLowerCase() + model.slice(1);

/** A `data` value the guard can read: an object literal, or `<rows>.map((r) => ({ … }))` whose arrow returns one. */
export function mappedLiteralOf(init: ts.Expression): ts.ObjectLiteralExpression | null {
    if (ts.isObjectLiteralExpression(init)) return init;
    if (ts.isCallExpression(init) && ts.isPropertyAccessExpression(init.expression) && init.expression.name.text === 'map' && init.arguments.length === 1) {
        const fn = init.arguments[0];
        if (ts.isArrowFunction(fn)) {
            let body: ts.Node = fn.body;
            while (ts.isParenthesizedExpression(body)) body = body.expression;
            if (ts.isObjectLiteralExpression(body)) return body;
        }
    }
    return null;
}

/**
 * Every method of `export const <repository> = { … }` that calls a Prisma
 * write on `<delegate>`, with the keys of the `data` object it writes (null
 * when the guard cannot read them: a spread, a variable, no literal).
 */
export function repositoryWrites(sf: ts.SourceFile, repository: string, delegate: string): Array<{ method: string; dataKeys: string[] | null }> {
    const out: Array<{ method: string; dataKeys: string[] | null }> = [];
    const decl = definitionOf(sf, repository);
    const init = decl && ts.isVariableDeclaration(decl) ? decl.initializer : undefined;
    if (!init || !ts.isObjectLiteralExpression(init)) return out;
    for (const prop of init.properties) {
        const method = prop.name && ts.isIdentifier(prop.name) ? prop.name.text : null;
        if (!method) continue;
        const visit = (n: ts.Node): void => {
            if (
                ts.isCallExpression(n) &&
                ts.isPropertyAccessExpression(n.expression) &&
                WRITE_OPS.includes(n.expression.name.text) &&
                ts.isPropertyAccessExpression(n.expression.expression) &&
                n.expression.expression.name.text === delegate
            ) {
                const [arg] = n.arguments;
                let dataKeys: string[] | null = null;
                if (arg && ts.isObjectLiteralExpression(arg)) {
                    const data = arg.properties.find((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'data');
                    // A literal, or (a batch, Phase 5.1) `rows.map((r) => ({ … }))`: the keys of the object each row becomes.
                    const literal = data && ts.isPropertyAssignment(data) ? mappedLiteralOf(data.initializer) : null;
                    if (literal) {
                        const props = literal.properties;
                        dataKeys = props.every((p) => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && ts.isIdentifier(p.name))
                            ? props.map((p) => (p.name as ts.Identifier).text)
                            : null;
                    }
                }
                out.push({ method, dataKeys });
            }
            n.forEachChild(visit);
        };
        visit(prop);
    }
    return out;
}

export function coverageProblems(
    sources: Readonly<Record<string, string>>,
    manifest: Readonly<Record<string, readonly string[]>>,
    coverage: Readonly<Record<string, Classification>>,
): string[] {
    const problems: string[] = [];
    const manifestFields = Object.entries(manifest).flatMap(([model, fields]) => fields.map((f) => `${model}.${f}`));
    for (const f of manifestFields) if (!(f in coverage)) problems.push(`${f}: encrypted but not classified with a sanitiser`);
    for (const f of Object.keys(coverage)) if (!manifestFields.includes(f)) problems.push(`${f}: classified but not in the manifest (stale)`);

    const parsed = Object.fromEntries(Object.entries(sources).map(([file, src]) => [file, parse(file, src)]));
    const calls = Object.fromEntries(Object.entries(parsed).map(([file, sf]) => [file, callsIn(sf)]));

    for (const [field, c] of Object.entries(coverage)) {
        const repo = REPOSITORIES[c.repository];
        if (!repo) {
            problems.push(`${field}: unknown repository ${c.repository}`);
            continue;
        }
        // 2. One Prisma write path per model, and no raw SQL write.
        const delegate = delegateOf(repo.model);
        for (const [file, found] of Object.entries(calls)) {
            if (file === repo.file) continue;
            if (found.members.some((m) => m.object === delegate && WRITE_OPS.includes(m.method))) {
                problems.push(`${field}: ${file} writes ${repo.model} through Prisma outside ${repo.file}`);
            }
            const sql = new RegExp(`(INSERT\\s+INTO|UPDATE)\\s+"${repo.model}"`, 'i');
            if (sql.test(sources[file])) problems.push(`${field}: ${file} writes ${repo.model} with raw SQL`);
        }
        // 3. Every caller of a write method calls the sanitiser.
        const callers = Object.entries(calls).filter(([, found]) => found.members.some((m) => m.object === c.repository && c.writeMethods.includes(m.method)));
        if (callers.length === 0) problems.push(`${field}: nothing calls ${c.repository}.${c.writeMethods.join('/')} (a check over no writer proves nothing)`);
        for (const [file, found] of callers) {
            if (![c.sanitiser, ...(c.derived ? (c.orBy ?? []) : [])].some((name) => found.names.has(name))) problems.push(`${field}: ${file} calls ${c.repository}.${c.writeMethods.join('/')} without calling ${c.sanitiser}`);
        }
        // 5. Every other write method of the repository leaves the field alone, readably.
        const repoSf = parsed[repo.file];
        if (repoSf) {
            const column = field.split('.')[1];
            for (const w of repositoryWrites(repoSf, c.repository, delegate)) {
                if (c.writeMethods.includes(w.method)) continue;
                if (w.dataKeys === null) problems.push(`${field}: ${c.repository}.${w.method} writes ${repo.model} with data the guard cannot read (list it in writeMethods, or write a literal)`);
                else if (w.dataKeys.includes(column)) problems.push(`${field}: ${c.repository}.${w.method} writes ${column} but is not in writeMethods`);
            }
        }
        // 4. The sanitiser reaches a primitive.
        if (!c.derived) {
            const seen = new Set<string>();
            const reaches = (name: string): boolean => {
                if ((PRIMITIVES as readonly string[]).includes(name)) return true;
                if (seen.has(name)) return false;
                seen.add(name);
                const w = WRAPPERS[name];
                const sf = w && parsed[w.file];
                const def = sf && definitionOf(sf, name);
                if (!def) return false;
                const inside = callsIn(def).names;
                return w.calls.every((callee) => inside.has(callee) && reaches(callee));
            };
            if (!reaches(c.sanitiser)) problems.push(`${field}: ${c.sanitiser} does not reach ${PRIMITIVES.join(' or ')}`);
        }
    }
    return problems;
}

// ─── Against the tree ───────────────────────────────────────────────

const sourcesOf = (p: Population): Record<string, string> => Object.fromEntries(firstPartyModules(p.files).map(repoRelative).map((f) => [f, p.textOf(f)]));
const sources = sourcesOf(GIT_POPULATION);

it('reads the source tree and a non-empty manifest (zero fields is never full coverage)', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(Object.keys(ENCRYPTED_FIELDS).length).toBeGreaterThan(0);
});

it('every encrypted author-text field is sanitised on every write path', () => {
    expect(coverageProblems(sources, ENCRYPTED_FIELDS, COVERAGE)).toEqual([]);
});

it('a desktop module that writes an encrypted model itself, or calls its repository unsanitised, fails by its file name (Phase 10.1)', () => {
    const field = 'BibleRelation.note';
    const planted = coverageProblems(
        sourcesOf(
            withPlants({
                'desktop/x.ts': "export const w = (db: Db) => db.bibleRelation.create({ data: { note: 'raw' } });",
                'desktop/y.ts': 'export const w = (db: Db) => db.$executeRaw`UPDATE "BibleRelation" SET "note" = ${raw}`;',
                'desktop/z.mts': `export const w = (db: Db) => ${COVERAGE[field].repository}.${COVERAGE[field].writeMethods[0]}(db, id, { note });`,
            }),
        ),
        ENCRYPTED_FIELDS,
        COVERAGE,
    );
    const named = (file: string) => planted.filter((p) => p.startsWith(`${field}: ${file} `)).length;
    expect([named('desktop/x.ts'), named('desktop/y.ts'), named('desktop/z.mts')]).toEqual([1, 1, 1]);
    expect(planted.filter((p) => !p.includes('desktop/'))).toEqual([]);
});

it('a derived value written with one of its named serialisers passes, with none of them fails, and `orBy` counts for a derived value alone (12.9)', () => {
    const field = 'ExportSnapshot.payload';
    const write = `${COVERAGE[field].repository}.${COVERAGE[field].writeMethods[0]}(db, ws, { payload })`;
    const plants = withPlants({
        'desktop/game.ts': `export const w = (db: Db) => { const payload = serialiseGamePayload(game); return ${write}; };`,
        'desktop/neither.ts': `export const w = (db: Db) => { const payload = JSON.stringify(game); return ${write}; };`,
    });
    const about = (coverage: typeof COVERAGE) => coverageProblems(sourcesOf(plants), ENCRYPTED_FIELDS, coverage).filter((p) => p.startsWith(`${field}: desktop/`));
    expect(about(COVERAGE)).toEqual([expect.stringContaining('desktop/neither.ts')]);
    // Without the reason it is derived, the other names count for nothing.
    const notDerived = { ...COVERAGE, [field]: { ...COVERAGE[field], derived: undefined } };
    expect(about(notDerived).filter((p) => p.includes('without calling')).length).toBe(2);
});

it('reads the repositories’ other write methods (rule 5 over none would prove nothing)', () => {
    const book = parse('book.repository.ts', sources['src/app-layer/repositories/book.repository.ts']);
    expect(repositoryWrites(book, 'BookRepository', 'book').map((w) => w.method)).toEqual(expect.arrayContaining(['create', 'update', 'softDelete', 'restore']));
    expect(repositoryWrites(book, 'BookRepository', 'book').find((w) => w.method === 'softDelete')?.dataKeys).toEqual(['deletedAt']);
});

it('the primitives themselves call sanitize-html', () => {
    const sf = parse('sanitize.ts', sources['src/lib/security/sanitize.ts']);
    for (const p of PRIMITIVES) expect(callsIn(definitionOf(sf, p)!).names).toContain('sanitizeHtml');
});

// ─── The checker catches what it should ─────────────────────────────

describe('negative controls', () => {
    const repoFile = 'src/app-layer/repositories/bible.repository.ts';
    const textFile = `export function plainBlock(s: string) { return sanitizePlainText(s); }\nexport function plainLine(s: string) { return sanitizePlainText(s); }`;
    const commonFile = `export function optionalBlock(s: string) { return plainBlock(s); }\nexport function requiredLine(s: string) { return plainLine(s); }`;
    const base = {
        [repoFile]: `export const BibleRelationRepository = { create(db, d) { return db.bibleRelation.create({ data: d }); } };`,
        'src/lib/bible/text.ts': textFile,
        'src/app-layer/usecases/bible-common.ts': commonFile,
    };
    const manifest = { BibleRelation: ['note'] };
    const coverage = { 'BibleRelation.note': COVERAGE['BibleRelation.note'] };

    it('passes a usecase that sanitises before it writes (the controls below fail for their defect)', () => {
        const ok = { ...base, 'src/app-layer/usecases/x.ts': `const n = optionalBlock(i.note); BibleRelationRepository.create(db, { note: n });` };
        expect(coverageProblems(ok, manifest, coverage)).toEqual([]);
    });

    it('flags a usecase that writes without the sanitiser', () => {
        const bad = { ...base, 'src/app-layer/usecases/x.ts': `BibleRelationRepository.create(db, { note: i.note });` };
        expect(coverageProblems(bad, manifest, coverage)).toEqual([
            'BibleRelation.note: src/app-layer/usecases/x.ts calls BibleRelationRepository.create/updateNote without calling optionalBlock',
        ]);
    });

    it('flags a second Prisma write path and a raw SQL write', () => {
        const bad = {
            ...base,
            'src/app-layer/usecases/x.ts': `const n = optionalBlock(i.note); BibleRelationRepository.create(db, { note: n });`,
            'src/lib/sneaky.ts': `db.bibleRelation.update({ data: { note: raw } }); db.$executeRaw\`UPDATE "BibleRelation" SET note = \${raw}\`;`,
        };
        expect(coverageProblems(bad, manifest, coverage)).toEqual(
            expect.arrayContaining([
                `BibleRelation.note: src/lib/sneaky.ts writes BibleRelation through Prisma outside ${repoFile}`,
                'BibleRelation.note: src/lib/sneaky.ts writes BibleRelation with raw SQL',
            ]),
        );
    });

    it('flags a wrapper that stopped sanitising, an unclassified field and a stale one', () => {
        const bad = {
            ...base,
            'src/lib/bible/text.ts': `export function plainBlock(s: string) { return s.trim(); }\nexport function plainLine(s: string) { return s; }`,
            'src/app-layer/usecases/x.ts': `const n = optionalBlock(i.note); BibleRelationRepository.create(db, { note: n });`,
        };
        expect(coverageProblems(bad, manifest, coverage)).toContain('BibleRelation.note: optionalBlock does not reach sanitizePlainText or sanitizeRichTextHtml or sanitizeSceneHtml');
        expect(coverageProblems(base, { ...manifest, BibleRelation: ['note', 'secret'] }, coverage)).toContain(
            'BibleRelation.secret: encrypted but not classified with a sanitiser',
        );
        expect(coverageProblems(base, {}, coverage)).toContain('BibleRelation.note: classified but not in the manifest (stale)');
    });

    it('flags another write method that writes the field, or writes data it cannot read (rule 5, Phase 1.H)', () => {
        const usecase = { 'src/app-layer/usecases/x.ts': `const n = optionalBlock(i.note); BibleRelationRepository.create(db, { note: n });` };
        const repo = (methods: string) => ({ ...base, ...usecase, [repoFile]: `export const BibleRelationRepository = { create(db, d) { return db.bibleRelation.create({ data: d }); }, ${methods} };` });
        // A method that writes only other columns passes.
        expect(coverageProblems(repo(`touch(db, id) { return db.bibleRelation.updateMany({ where: { id }, data: { updatedAt: new Date() } }); }`), manifest, coverage)).toEqual([]);
        expect(coverageProblems(repo(`setNote(db, id, note) { return db.bibleRelation.updateMany({ where: { id }, data: { note } }); }`), manifest, coverage)).toEqual([
            'BibleRelation.note: BibleRelationRepository.setNote writes note but is not in writeMethods',
        ]);
        // A batch `rows.map((r) => ({ … }))` is read like a literal (Phase 5.1): its keys are checked too.
        expect(coverageProblems(repo(`many(db, rows) { return db.bibleRelation.createMany({ data: rows.map((r) => ({ id: r.id, type: r.type })) }); }`), manifest, coverage)).toEqual([]);
        expect(coverageProblems(repo(`many(db, rows) { return db.bibleRelation.createMany({ data: rows.map((r) => ({ id: r.id, note: r.note })) }); }`), manifest, coverage)).toEqual([
            'BibleRelation.note: BibleRelationRepository.many writes note but is not in writeMethods',
        ]);
        expect(coverageProblems(repo(`patch(db, id, d) { return db.bibleRelation.update({ where: { id }, data: d }); }`), manifest, coverage)).toEqual([
            'BibleRelation.note: BibleRelationRepository.patch writes BibleRelation with data the guard cannot read (list it in writeMethods, or write a literal)',
        ]);
    });

    it('flags a classified write path nobody calls', () => {
        expect(coverageProblems(base, manifest, coverage)).toContain(
            'BibleRelation.note: nothing calls BibleRelationRepository.create/updateNote (a check over no writer proves nothing)',
        );
    });
});
