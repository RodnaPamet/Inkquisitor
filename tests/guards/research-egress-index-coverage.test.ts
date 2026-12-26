/**
 * Every encrypted column is on one side of the D9 egress index's line (A-30): a brief, and every query a research
 * run sends, is refused when it quotes the book's stored author text, and that is only as true as the index is whole.
 * The index once missed a relation's own fields and a scene's card because nobody asked, when those columns were
 * added, whether a brief could quote them. Here a new encrypted column fails until somebody answers: INDEXED (read by
 * `readBookText` in `src/app-layer/usecases/research-common.ts`, which the integration test proves for every INDEXED
 * column of this table by planting it in a book and refusing a brief that quotes it), or not, with the reason. The
 * table is tests/helpers/research-egress-classification.ts, which both tests read (final review, tests-6). Plain columns of author text (a book's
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
import { AUTHOR_WORDS_INDEXED, CLASSIFICATION, DELIBERATELY_EXCLUDED, INDEXED, OTHERS_WORDS, THIRD_PARTY } from '../helpers/research-egress-classification';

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
