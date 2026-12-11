/**
 * The embedding backfill's per-workspace cursor (7.4; D41, issue #89). It is the only thing that says a workspace
 * is DONE under a revision, and retirement of the old revision is refused until every workspace says so — so a
 * cursor written under one revision must never read as done under another, and a cursor that does not parse must
 * read as "start again", never as done.
 */
import { formatWorkspaceCursor, parseWorkspaceCursor, revisionTag, workspaceCursorName } from '@/app-layer/usecases/embedding-backfill';

const REV = 'nomic-embed-text-v1.5@0123456789:d768:p1a2b3c4d';
const OTHER = 'test-embed@4:d4:p00000000';

describe('the backfill cursor', () => {
    it('round-trips every state it can hold', () => {
        for (const state of [
            { done: true as const },
            { done: false as const, model: 0, dirty: false, afterId: null },
            { done: false as const, model: 4, dirty: true, afterId: 'cm3abc_DEF-123' },
        ]) {
            expect(parseWorkspaceCursor(formatWorkspaceCursor(state, REV), REV)).toEqual(state);
        }
    });

    it('a cursor written under one revision is a fresh start under another, never done', () => {
        expect(parseWorkspaceCursor(formatWorkspaceCursor({ done: true }, OTHER), REV)).toEqual({ done: false, model: 0, dirty: false, afterId: null });
    });

    it('an empty or malformed cursor is a fresh start, never done', () => {
        for (const c of ['', `${revisionTag(REV)}`, `${revisionTag(REV)}9`, `${revisionTag(REV)}0x`, `${revisionTag(REV)}d`, `${revisionTag(REV)}01id with space`]) {
            expect(parseWorkspaceCursor(c, REV)).toEqual({ done: false, model: 0, dirty: false, afterId: null });
        }
    });

    it('refuses an id it could not read back', () => {
        expect(() => formatWorkspaceCursor({ done: false, model: 1, dirty: false, afterId: 'a/b' }, REV)).toThrow('EMBEDDING_BACKFILL_CURSOR_ID');
    });

    it("names a workspace's cursor by a digest of its id, never the id", () => {
        const name = workspaceCursorName('ws_secret_id');
        expect(name).toMatch(/^embedding-backfill:[0-9a-f]{40}$/);
        expect(name).not.toContain('ws_secret_id');
        expect(workspaceCursorName('ws_secret_id')).toBe(name);
    });
});
