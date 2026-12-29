/** Every recorded answer of an engine says where it came from (Phase 13.1). */
import { GIT_POPULATION, withPlants } from '../../helpers/population';
import { answerProblem, answerProblems, ANSWERS_FOLDER } from '../../helpers/recorded-answers';

const label = { engine: 'UNREAL', version: '5.9.1', date: '2027-02-01', bridgeCommit: 'a'.repeat(40), how: 'captured' };
const at = `${ANSWERS_FOLDER}/unreal/describe.json`;
const text = (over: object = {}, file: object = {}) => JSON.stringify({ label: { ...label, ...over }, answer: { objects: [] }, ...file });

it('no recorded answer is without its label', () => {
    expect(answerProblems(GIT_POPULATION)).toEqual([]);
});

it('a whole label is fine, by hand and before any bridge too', () => {
    for (const over of [{}, { how: 'written by hand' }, { bridgeCommit: null }]) expect(answerProblem(at, text(over))).toBeNull();
});

it.each([
    ['no label', JSON.stringify({ answer: {} })],
    ['a bare answer', JSON.stringify({ objects: [] })],
    ['no way it was made', text({ how: undefined })],
    ['a way of its own', text({ how: 'recorded' })],
    ['no version', text({ version: '' })],
    ['no date', text({ date: 'last week' })],
    ['a short commit', text({ bridgeCommit: 'abc1234' })],
    ['no commit said', text({ bridgeCommit: undefined })],
    ['no answer', text({}, { answer: undefined })],
    ['a note beside it', text({}, { note: 'x' })],
    ['another tool’s folder', text({ engine: 'UNITY' })],
    ['no JSON', '{'],
])('an answer with %s fails', (_, planted) => {
    expect(answerProblems(withPlants({ [at]: planted }))).toEqual([expect.stringContaining(at)]);
});

it('a file of another kind has no place for a label, so it fails too', () => {
    expect(answerProblems(withPlants({ [`${ANSWERS_FOLDER}/unreal/log.txt`]: 'x', [`${ANSWERS_FOLDER}/unreal/program.ts`]: '', [`${ANSWERS_FOLDER}/unreal/README.md`]: '' }))).toEqual([expect.stringContaining('log.txt')]);
});
