/**
 * Every encrypted column is on one side of the D9 egress index's line (A-30): a brief, and every query a research
 * run sends, is refused when it quotes the book's stored author text, and that is only as true as the index is whole.
 * The index once missed a relation's own fields and a scene's card because nobody asked, when those columns were
 * added, whether a brief could quote them. Here a new encrypted column fails until somebody answers: INDEXED (read by
 * `readBookText` in `src/app-layer/usecases/research-common.ts`, and planted in
 * `tests/integration/research-egress-index.test.ts`), or not, with the reason. Plain columns of author text (a book's
 * title, an element's name and custom label) are read by `readBookText` too; they are outside the manifest, so outside
 * this list.
 */
import { ENCRYPTED_FIELDS } from '@/lib/security/encrypted-fields';

const INDEXED = 'INDEXED';
const HISTORY = 'history: an earlier state of text the index reads as it stands now; a long history would pass the index’s character bound and refuse every brief';
const MODEL_WRITTEN = 'written by the model from text the index reads (the bible, the manuscript, the answers), never the author’s own';
const RESEARCH = 'research’s own rows: where facts came from, as the web addresses in the bible are; indexing them would refuse every later query on the topic';
const NOT_TEXT = 'not text the book holds: a key, a tool’s message, or a copy of indexed text';

/** `Model.field` → INDEXED, or why a brief may carry it. */
const CLASSIFICATION: Readonly<Record<string, string>> = {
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
    'Answer.text': 'an interview answer: what the author accepts from it becomes bible text, which is indexed (whether unreviewed answers count as bible text is the owner’s to decide)',
    'Answer.choice': 'a picked option, worded by the model',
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
    'Source.filename': 'the source library: the author’s own files, which can hold more text than the index takes (whether they count as bible text is the owner’s to decide)',
    'SourceChunk.text': 'the source library: the author’s own files, which can hold more text than the index takes (whether they count as bible text is the owner’s to decide)',
    'SourceChunk.headingPath': 'the source library’s headings (as its chunks)',
    'StoryFact.subjectName': MODEL_WRITTEN,
    'StoryFact.objectLiteral': MODEL_WRITTEN,
    'StoryFact.statement': MODEL_WRITTEN,
    'StoryFact.quote': 'a span of indexed text (or of the source library)',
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
    'MaterialAnswer.text': 'a submission material’s answers: about the book, not its bible or manuscript (the owner’s to decide)',
    'MaterialVersion.content': 'a submission material’s draft, written by the model from its answers',
    'QueryLetterVariant.agentName': 'a literary agent’s name: a real person a brief may research',
    'QueryLetterVariant.personalLine': 'a line to an agent, not the book’s text',
    'AuthorBioAnswer.text': 'the workspace’s author bio, not a book’s',
    'AuthorBioVersion.content': 'the workspace’s author bio, not a book’s',
    'Comment.body': 'discussion about the book, not its bible or manuscript (the owner’s to decide)',
    'EditorQuestion.text': 'a collaborator’s question for the author',
};

const manifestFields = Object.entries(ENCRYPTED_FIELDS).flatMap(([model, fields]) => fields.map((f) => `${model}.${f}`));

it('reads the manifest (none would pass vacuously)', () => {
    expect(manifestFields.length).toBeGreaterThan(50);
});

it('every encrypted column is classified for the D9 index, and every reason is written', () => {
    expect(manifestFields.filter((f) => !(f in CLASSIFICATION))).toEqual([]);
    expect(Object.entries(CLASSIFICATION).filter(([, why]) => why !== INDEXED && why.trim().length < 20)).toEqual([]);
});

it('no stale entry: every classified column is still in the manifest', () => {
    expect(Object.keys(CLASSIFICATION).filter((f) => !manifestFields.includes(f))).toEqual([]);
});
