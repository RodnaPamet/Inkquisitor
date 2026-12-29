/** What a page is handed of a checkpoint and a rollback (13.3): lists cut where one answer ends, and never a row it cannot read taken for one it can. */
import { batchSeenIn, checkpointRefusedIn, countOf, cutToShow, namedFiles, refusedBy, rollbackNoteIn } from '@/lib/tools/checkpoint-view';
import { FILES_NAMED_CHARS_MAX, FILES_NAMED_MAX } from '@/lib/tools/run-vocabulary';

const names = (n: number, chars = 5): string[] => Array.from({ length: n }, (_, i) => String(i).padStart(chars, '0'));

it('a list is cut by its count and by its characters, says how many it left out, and none is lost from the total', () => {
    expect(namedFiles(names(3))).toEqual({ names: ['00000', '00001', '00002'], more: 0 });
    const many = namedFiles(names(FILES_NAMED_MAX + 7));
    expect([many.names.length, many.more, countOf(many)]).toEqual([FILES_NAMED_MAX, 7, FILES_NAMED_MAX + 7]);
    // Exactly as many characters as there is room for are shown; one more name is not.
    const long = 1_000;
    const fit = FILES_NAMED_CHARS_MAX / long;
    expect(namedFiles(names(fit, long)).more).toBe(0);
    expect(namedFiles(names(fit + 1, long))).toMatchObject({ more: 1 });
    expect(cutToShow([{ p: 'x'.repeat(FILES_NAMED_CHARS_MAX + 1) }], (o) => o.p)).toEqual({ shown: [], more: 1 });
    expect(namedFiles([])).toEqual({ names: [], more: 0 });
});

it('why there is no copy: the code, the reason, the files, and both sizes where it was room', () => {
    const space = { neededBytes: 9, freeBytes: 1, disk: 'STORE' as const };
    expect(refusedBy('CHECKPOINT_NO_SPACE', 'NO_SPACE', [], space)).toEqual({ code: 'CHECKPOINT_NO_SPACE', why: 'NO_SPACE', files: { names: [], more: 0 }, space });
    expect(refusedBy('CHECKPOINT_REQUIRED', 'UNREADABLE', ['a'])).toEqual({ code: 'CHECKPOINT_REQUIRED', why: 'UNREADABLE', files: { names: ['a'], more: 0 } });
});

it('a call’s own answer is never read as a refusal', () => {
    const refused = refusedBy('CHECKPOINT_REQUIRED', 'MOVING', ['a']);
    expect(checkpointRefusedIn({ checkpoint: refused })).toEqual(refused);
    for (const other of [null, undefined, 'words', { said: {} }, { checkpoint: null }, { checkpoint: 'words' }, { checkpoint: { files: [] } }]) expect(checkpointRefusedIn(other)).toBeNull();
});

it('nothing was kept, or something of another shape: null for what changed, never an empty list, which would read as nothing changed', () => {
    const seen = { changes: [{ path: 'a', did: 'ADDED', declared: true }], more: 0, changed: 1, undeclared: 0 };
    expect(batchSeenIn(JSON.stringify(seen))).toEqual(seen);
    for (const other of [null, 'null', '[]', '{}', '{"changes":3}']) expect(batchSeenIn(other)).toBeNull();
    expect([rollbackNoteIn(null), rollbackNoteIn('[]'), rollbackNoteIn('{"undoId":"copy_12345"}')]).toEqual([{}, {}, { undoId: 'copy_12345' }]);
});
