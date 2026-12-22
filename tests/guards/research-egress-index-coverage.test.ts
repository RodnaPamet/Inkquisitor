/**
 * Every encrypted column is on one side of the D9 egress index's line (A-30): a brief, and every query a research
 * run sends, is refused when it quotes the book's stored author text, and that is only as true as the index is whole.
 * The index once missed a relation's own fields and a scene's card because nobody asked, when those columns were
 * added, whether a brief could quote them. Here a new encrypted column fails until somebody answers: INDEXED (read by
 * `readBookText` in `src/app-layer/usecases/research-common.ts`, and planted in
 * `tests/integration/research-egress-index.test.ts`), or not, with the reason. Plain columns of author text (a book's
 * title, an element's name and custom label) are read by `readBookText` too; they are outside the manifest, so outside
 * this list.
 *
 * The owner's decision 3 (2026-12-22) drew the line at the AUTHOR'S OWN WORDS: the interview answers and the
 * submission materials (their answers and drafts, the query letter variants' personal lines, the workspace's author
 * bio) are indexed; other people's words (comments, a collaborator's question) and the source library's third-party
 * text are not. `DELIBERATELY_EXCLUDED` names those, so neither can drift into the index, or out of this file, unseen.
 * The author bio is INDEXED for a full member only (`workspace.shared`): a collaborator is never shown the bio, so their
 * brief is not held to it, or a refusal would tell them that one exists and what it says (A-76).
 */
import { ENCRYPTED_FIELDS } from '@/lib/security/encrypted-fields';

const INDEXED = 'INDEXED';
const HISTORY = 'history: an earlier state of text the index reads as it stands now; a long history would pass the index’s character bound and refuse every brief';
const MODEL_WRITTEN = 'written by the model from text the index reads (the bible, the manuscript, the answers), never the author’s own';
const RESEARCH = 'research’s own rows: where facts came from, as the web addresses in the bible are; indexing them would refuse every later query on the topic';
const NOT_TEXT = 'not text the book holds: a key, a tool’s message, or a copy of indexed text';
/** Owner decision 3 (2026-12-22): D9 covers the author's own words, and these are somebody else's. */
const OTHERS_WORDS = 'other people’s words about the book (a collaborator’s comment, an editor’s question for the author), not the author’s own: kept out of the D9 index by the owner’s decision 3 (2026-12-22)';
/** Owner decision 3 (2026-12-22): the source library holds what the author reads from, not what the author wrote. */
const THIRD_PARTY = 'the source library: third-party text the author uploads to read from (published books, other people’s notes), not the author’s own words; kept out of the D9 index by the owner’s decision 3 (2026-12-22)';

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
    'MaterialAnswer.text': INDEXED,
    'MaterialVersion.content': INDEXED,
    'QueryLetterVariant.agentName': 'a literary agent’s name: a real person a brief may research',
    'QueryLetterVariant.personalLine': INDEXED,
    'AuthorBioAnswer.text': INDEXED,
    'AuthorBioVersion.content': INDEXED,
    'Comment.body': OTHERS_WORDS,
    'EditorQuestion.text': OTHERS_WORDS,
};

/**
 * What the owner's decision 3 (2026-12-22) keeps OUT, with the reason it gives: changing one of these to INDEXED, or
 * to another reason, is a change to that decision, never a tidying of this file.
 */
const DELIBERATELY_EXCLUDED: Readonly<Record<string, string>> = {
    'Comment.body': OTHERS_WORDS,
    'EditorQuestion.text': OTHERS_WORDS,
    'Source.filename': THIRD_PARTY,
    'SourceChunk.text': THIRD_PARTY,
    'SourceChunk.headingPath': THIRD_PARTY,
};

/** What the same decision brings IN: the author's own words in the interviews and the submission materials. */
const AUTHOR_WORDS_INDEXED = ['Answer.text', 'MaterialAnswer.text', 'MaterialVersion.content', 'QueryLetterVariant.personalLine', 'AuthorBioAnswer.text', 'AuthorBioVersion.content'] as const;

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

it('keeps out exactly what the owner’s decision 3 keeps out, each for its named reason', () => {
    expect(Object.fromEntries(Object.keys(DELIBERATELY_EXCLUDED).map((f) => [f, CLASSIFICATION[f]]))).toEqual(DELIBERATELY_EXCLUDED);
    // Every column classified with either of the decision's reasons is one the decision names: no third is added quietly.
    expect(Object.keys(CLASSIFICATION).filter((f) => CLASSIFICATION[f] === OTHERS_WORDS || CLASSIFICATION[f] === THIRD_PARTY).sort()).toEqual(Object.keys(DELIBERATELY_EXCLUDED).sort());
    // Each named column is still encrypted (an exclusion of a column that no longer exists names nothing).
    expect(Object.keys(DELIBERATELY_EXCLUDED).filter((f) => !manifestFields.includes(f))).toEqual([]);
});

it('indexes the author’s own words the owner’s decision 3 brings in', () => {
    expect(AUTHOR_WORDS_INDEXED.filter((f) => CLASSIFICATION[f] !== INDEXED)).toEqual([]);
});
