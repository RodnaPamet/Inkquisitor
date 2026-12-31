/**
 * What `npm run records:regrade` prints when it fails (`scripts/regrade-records-failure.ts`): the error's name and its
 * stack frames, never a word of its message. A JSON parse error's message quotes a snippet of the text it could not
 * read, and that snippet can hold a line break followed by a line that reads like a frame ("  at …"); filtering the
 * stack's lines for frames alone printed that line. The message is taken off the front of the stack first, whole.
 */
import { failureReport, stackFrames } from '../../scripts/regrade-records-failure';

const RECORD_WORDS = 'words-of-a-record';

function parseError(text: string): Error {
    try {
        JSON.parse(text);
    } catch (err) {
        return err as Error;
    }
    throw new Error('the text parsed');
}

describe('failureReport', () => {
    it('a JSON parse error whose message quotes a line that reads like a frame prints none of it', () => {
        // V8 quotes the first few characters of the text, so the quoted word is short.
        const quoted = 'Zqx';
        const err = parseError(`x\n  at ${quoted}`);
        // The case is real: the message spans lines, and one of them reads as a frame to a line filter.
        expect(err.message).toContain(`\n  at ${quoted}`);
        expect(err.stack!.split('\n').filter((l) => /^\s+at /.test(l)).some((l) => l.includes(quoted))).toBe(true);
        const report = failureReport(err);
        expect(report).not.toContain(quoted);
        expect(report.startsWith('records:regrade failed: SyntaxError\n')).toBe(true);
        // The real frames are still printed.
        expect(report).toContain('    at JSON.parse');
        expect(stackFrames(err).every((l) => /^\s+at /.test(l))).toBe(true);
    });

    it('a message of one line, and an empty one, leave the frames and nothing else', () => {
        const one = new Error(`a record holds ${RECORD_WORDS}`);
        expect(failureReport(one)).not.toContain(RECORD_WORDS);
        expect(stackFrames(one).length).toBeGreaterThan(0);
        const empty = new Error('');
        expect(stackFrames(empty).length).toBeGreaterThan(0);
        expect(failureReport(empty).startsWith('records:regrade failed: Error\n    at ')).toBe(true);
    });

    it('a stack that does not open with the message prints no frame, rather than guess where the message ends', () => {
        // V8 writes the stack's header when it is first read: a message changed after that is not the header's.
        const err = new Error('first');
        expect(err.stack).toContain('Error: first');
        err.message = `changed to\n  at ${RECORD_WORDS}`;
        expect(stackFrames(err)).toEqual([]);
        const rewritten = new Error(`x\n  at ${RECORD_WORDS}`);
        rewritten.stack = `  at ${RECORD_WORDS}\n    at somewhere (file.ts:1:1)`;
        expect(stackFrames(rewritten)).toEqual([]);
        expect(failureReport(rewritten)).not.toContain(RECORD_WORDS);
    });

    it('anything thrown that is not an Error prints its kind alone', () => {
        expect(failureReport(RECORD_WORDS)).toBe('records:regrade failed: unknown error\n\n');
        expect(failureReport({ message: RECORD_WORDS, stack: `  at ${RECORD_WORDS}` })).toBe('records:regrade failed: unknown error\n\n');
    });
});
