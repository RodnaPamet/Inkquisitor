/**
 * The scene autosave beside a details save and a restore (Phase 5.1; audit A-53, A-54): text typed while a details
 * save is in flight is saved AFTER it, over the revision it produced, never beside it over the same one (which the
 * second to land loses as a conflict); and a flush says whether anything typed is left unsaved, with the revision it
 * moved to read as it is now.
 */
import { act, renderHook } from '@testing-library/react';
import { useSceneAutosave } from '@/components/manuscript/use-scene-autosave';

/** The text route: each PUT answers the next revision unless told to fail. */
function server(start = 1) {
    const puts: Array<{ html: string; baseRevision: number }> = [];
    let revision = start;
    let fail = false;
    global.fetch = jest.fn(async (_url: string, init?: { method?: string; body?: string }) => {
        if (init?.method !== 'PUT') return { ok: true, status: 200, json: async () => ({}) };
        const body = JSON.parse(init.body ?? '{}') as { html: string; baseRevision: number };
        puts.push(body);
        if (fail) return { ok: false, status: 503, json: async () => ({ error: { code: 'UNAVAILABLE', message: 'x' } }) };
        // The server's revision check: a save naming any other revision is a conflict.
        if (body.baseRevision !== revision) {
            return { ok: false, status: 409, json: async () => ({ error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentRevision: revision } } }) };
        }
        revision++;
        return { ok: true, status: 200, json: async () => ({ revision, wordCount: 1, versionNumber: null, linksChanged: false }) };
    }) as unknown as typeof fetch;
    return {
        puts,
        bump: () => ++revision,
        fail: (f: boolean) => void (fail = f),
    };
}

const flush = async (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function hook() {
    return renderHook(() => useSceneAutosave({ workspaceSlug: 'w', bookId: 'b', sceneId: 's', enabled: true, initialRevision: 1, debounceMs: 100, idleMs: 1_000_000, userId: null }));
}

it('text typed during a details save waits for it, then is saved over the revision it produced (A-54)', async () => {
    const s = server();
    const { result } = hook();
    await flush();
    let release!: () => void;
    let details: Promise<{ revision: number }> | null = null;
    act(() => {
        details = result.current.alongside(
            (base) =>
                new Promise<{ revision: number }>((resolve) => {
                    // The PATCH: it lands only when released, moving the scene from `base` on (as the server would).
                    release = () => resolve({ revision: base === 1 ? s.bump() : base });
                }),
        );
    });
    await flush();
    // Typed while the details save is in flight, and the autosave's pause passes: nothing is sent beside it.
    act(() => result.current.edit('<p>typed meanwhile</p>'));
    await flush(500);
    expect(s.puts).toEqual([]);
    expect(result.current.state).toBe('pending');
    // The details save lands (revision 2): the text goes after it, naming revision 2, and is saved.
    await act(async () => {
        release();
        await details;
    });
    await flush();
    await flush();
    expect(s.puts).toEqual([{ html: '<p>typed meanwhile</p>', baseRevision: 2, checkpoint: false }]);
    expect(result.current.state).toBe('saved');
    expect(result.current.revision).toBe(3);
});

it('a flush says whether anything typed is left unsaved, and the revision is read as it is now (A-53)', async () => {
    const s = server();
    const { result } = hook();
    await flush();
    act(() => result.current.edit('<p>one</p>'));
    let saved: boolean | null = null;
    // The revision this render holds, against the one the flush moves to.
    const before = result.current.revision;
    await act(async () => {
        saved = await result.current.flush();
    });
    expect(saved).toBe(true);
    expect(before).toBe(1);
    expect(result.current.currentRevision()).toBe(2);

    s.fail(true);
    act(() => result.current.edit('<p>two</p>'));
    await act(async () => {
        saved = await result.current.flush();
    });
    expect(saved).toBe(false);
    expect(result.current.state).toBe('error');
    expect(result.current.currentRevision()).toBe(2);
});
