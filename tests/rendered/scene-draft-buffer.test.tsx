/**
 * The local draft buffer in the scene autosave (Phase 5.H-b, roadmap 5.H item 1, D37): every edit is kept locally
 * until a save the server confirmed carried it, then deleted; a save landing while newer text waits keeps that text
 * over the new revision; taking the server's text deletes it; an earlier visit's draft on offer is neither kept over nor
 * deleted until the author answers for it; a buffered draft put back saves like an edit over the
 * server's revision and is HELD as a conflict over an older one (5.1's flow), never sent unasked. The store is an
 * in-memory stand-in (jsdom has no IndexedDB; the browser's own is driven by tests/e2e/draft-buffer.spec.ts).
 */
import { act, renderHook } from '@testing-library/react';
import { useSceneAutosave } from '@/components/manuscript/use-scene-autosave';
import type { BufferedDraft, DraftBufferStore } from '@/lib/manuscript/draft-buffer';

function memoryBuffer() {
    const rows = new Map<string, BufferedDraft>();
    const store: DraftBufferStore = {
        put: async (d) => void rows.set(`${d.userId}:${d.sceneId}`, { ...d, key: `${d.userId}:${d.sceneId}` }),
        get: async (u, s) => rows.get(`${u}:${s}`) ?? null,
        delete: async (u, s) => void rows.delete(`${u}:${s}`),
        deleteOtherUsers: async (u) => {
            for (const k of [...rows.keys()]) if (!k.startsWith(`${u}:`)) rows.delete(k);
        },
        clearAll: async () => rows.clear(),
    };
    return { store, rows };
}

/** The server: each PUT answers the next revision (or the queued answer), after `gate` resolves. */
function server() {
    const puts: Array<{ html: string; baseRevision: number }> = [];
    let revision = 1;
    let fail: 'network' | 'conflict' | null = null;
    let gate: Promise<void> = Promise.resolve();
    global.fetch = jest.fn(async (_url: string, init?: { method?: string; body?: string }) => {
        if (init?.method !== 'PUT') return { ok: true, status: 200, json: async () => ({}) };
        const body = JSON.parse(init.body ?? '{}') as { html: string; baseRevision: number };
        puts.push(body);
        await gate;
        if (fail === 'network') throw new TypeError('Failed to fetch');
        if (fail === 'conflict') return { ok: false, status: 409, json: async () => ({ error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentRevision: 9 } } }) };
        revision++;
        return { ok: true, status: 200, json: async () => ({ revision, wordCount: 1, versionNumber: null, linksChanged: false }) };
    }) as unknown as typeof fetch;
    return {
        puts,
        set: (f: 'network' | 'conflict' | null) => void (fail = f),
        hold: () => {
            let release = () => undefined as void;
            gate = new Promise<void>((r) => (release = r));
            return () => release();
        },
    };
}

const flush = async (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function hook(buffer: DraftBufferStore, initialRevision = 1) {
    return renderHook(() => useSceneAutosave({ workspaceSlug: 'w', bookId: 'b', sceneId: 's', enabled: true, initialRevision, debounceMs: 100, idleMs: 1_000_000, userId: 'u1', buffer }));
}

it('keeps an edit locally until the server confirms it, then deletes it', async () => {
    const { store, rows } = memoryBuffer();
    server();
    const { result } = hook(store);
    await flush();
    act(() => result.current.edit('<p>one</p>'));
    await flush();
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>one</p>', baseRevision: 1 });
    await flush(150);
    await flush();
    expect(result.current.state).toBe('saved');
    expect(rows.has('u1:s')).toBe(false);
});

it('a failed save loses nothing locally: the text stays buffered', async () => {
    const { store, rows } = memoryBuffer();
    const s = server();
    s.set('network');
    const { result } = hook(store);
    await flush();
    act(() => result.current.edit('<p>offline words</p>'));
    await flush(150);
    await flush();
    expect(result.current.state).toBe('error');
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>offline words</p>', baseRevision: 1 });
});

it('newer text typed during a save is kept over the revision that save made', async () => {
    const { store, rows } = memoryBuffer();
    const s = server();
    const { result } = hook(store);
    await flush();
    const release = s.hold();
    act(() => result.current.edit('<p>a</p>'));
    await flush(150);
    act(() => result.current.edit('<p>a b</p>'));
    await flush();
    // The first save lands while the second is held at the server: the newer text is kept over revision 2.
    const releaseSecond = s.hold();
    release();
    await flush();
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>a b</p>', baseRevision: 2 });
    releaseSecond();
    await flush();
    await flush();
    expect(rows.has('u1:s')).toBe(false);
    expect(s.puts.map((p) => p.baseRevision)).toEqual([1, 2]);
});

it('taking the server’s text (a reload) deletes the buffered draft', async () => {
    const { store, rows } = memoryBuffer();
    const s = server();
    s.set('conflict');
    const { result } = hook(store);
    await flush();
    act(() => result.current.edit('<p>mine</p>'));
    await flush(150);
    await flush();
    expect(result.current.state).toBe('conflict');
    expect(rows.has('u1:s')).toBe(true);
    act(() => result.current.rebase(9));
    await flush();
    expect(rows.has('u1:s')).toBe(false);
});

it('a buffered draft over the server’s revision is saved; over an older one it is held as a conflict and nothing is sent', async () => {
    const { store } = memoryBuffer();
    const s = server();
    const fresh = hook(store, 4);
    await flush();
    act(() => fresh.result.current.adopt('<p>kept</p>', 4, 4));
    await flush();
    await flush();
    expect(s.puts).toEqual([expect.objectContaining({ html: '<p>kept</p>', baseRevision: 4 })]);

    const stale = hook(store, 7);
    await flush();
    act(() => stale.result.current.adopt('<p>old</p>', 5, 7));
    await flush(500);
    expect(stale.result.current.state).toBe('conflict');
    expect(stale.result.current.conflictRevision).toBe(7);
    expect(s.puts).toHaveLength(1);
    // Keep mine: saved over the scene's revision, knowingly.
    act(() => stale.result.current.keepMine());
    await flush();
    await flush();
    expect(s.puts[1]).toMatchObject({ html: '<p>old</p>', baseRevision: 7 });
});

it('keeps nothing for a viewer with no account in hand', async () => {
    const { store, rows } = memoryBuffer();
    server();
    const { result } = renderHook(() => useSceneAutosave({ workspaceSlug: 'w', bookId: 'b', sceneId: 's', enabled: true, initialRevision: 1, debounceMs: 100, userId: null, buffer: store }));
    await flush();
    act(() => result.current.edit('<p>x</p>'));
    await flush();
    expect(rows.size).toBe(0);
});

/** A store whose reads wait until released: the open read is still in flight while the author types. */
function slowReads(base: DraftBufferStore) {
    let release = () => undefined as void;
    const gate = new Promise<void>((r) => (release = r));
    const store: DraftBufferStore = { ...base, get: async (u, s) => (await gate, base.get(u, s)) };
    return { store, release: () => release() };
}

function openHook(buffer: DraftBufferStore, initialText = '') {
    return renderHook(() =>
        useSceneAutosave({ workspaceSlug: 'w', bookId: 'b', sceneId: 's', enabled: true, initialRevision: 1, debounceMs: 100, idleMs: 1_000_000, userId: 'u1', buffer, initialText }),
    );
}

it('text typed while the open read is in flight is never offered back as an unsaved draft', async () => {
    const { store, rows } = memoryBuffer();
    const slow = slowReads(store);
    const s = server();
    const hold = s.hold();
    const { result } = openHook(slow.store);
    await flush();
    act(() => result.current.edit('<p>typed at once</p>'));
    await flush();
    // The edit waits behind the open read: nothing of this visit is kept before the earlier visit's draft is read.
    expect(rows.size).toBe(0);
    slow.release();
    await flush();
    expect(result.current.offered).toBeNull();
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>typed at once</p>' });
    hold();
    await flush(150);
    await flush();
    expect(result.current.offered).toBeNull();
});

it('an earlier visit’s draft is read, and offered, before this visit’s typing is kept over it', async () => {
    const { store, rows } = memoryBuffer();
    await store.put({ userId: 'u1', sceneId: 's', html: '<p>left behind</p>', baseRevision: 1, savedAt: 1 });
    const slow = slowReads(store);
    server().hold();
    const { result } = openHook(slow.store);
    await flush();
    act(() => result.current.edit('<p>new words</p>'));
    await flush();
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>left behind</p>' });
    slow.release();
    await flush();
    expect(result.current.offered).toMatchObject({ html: '<p>left behind</p>', baseRevision: 1 });
    act(() => result.current.clearOffer());
    expect(result.current.offered).toBeNull();
});

it('a kept draft equal to the stored text is deleted, not offered', async () => {
    const { store, rows } = memoryBuffer();
    await store.put({ userId: 'u1', sceneId: 's', html: '<p>same</p>', baseRevision: 1, savedAt: 1 });
    server();
    const { result } = openHook(store, '<p>same</p>');
    await flush();
    await flush();
    expect(result.current.offered).toBeNull();
    expect(rows.has('u1:s')).toBe(false);
});

it('a kept draft equal to the stored text is deleted even where the editor spells it differently (A-56)', async () => {
    // The editor marks a mention with its own class, and writes a line break and a no-break space its own way; the
    // sanitiser stores none of that. The same content, compared as bytes, was offered back as unsaved text.
    const stored = '<p>Meet <span data-mention="el1">@Mara</span>.<br />Then\u00a0run.</p>';
    const edited = '<p>Meet <span data-mention="el1" class="scene-mention">@Mara</span>.<br>Then&nbsp;run.</p>';
    const { store, rows } = memoryBuffer();
    await store.put({ userId: 'u1', sceneId: 's', html: edited, baseRevision: 1, savedAt: 1 });
    server();
    const { result } = openHook(store, stored);
    await flush();
    await flush();
    expect(result.current.offered).toBeNull();
    expect(rows.has('u1:s')).toBe(false);
});

it('a kept draft that differs from the stored text is still offered, a changed mark or mention included (A-56)', async () => {
    const stored = '<p>Meet <span data-mention="el1">@Mara</span>.</p>';
    for (const edited of [
        '<p>Meet <span data-mention="el1" class="scene-mention">@Mara</span>, at last.</p>',
        '<p>Meet <strong><span data-mention="el1" class="scene-mention">@Mara</span></strong>.</p>',
        '<p>Meet <span data-mention="el2" class="scene-mention">@Mara</span>.</p>',
    ]) {
        const { store } = memoryBuffer();
        await store.put({ userId: 'u1', sceneId: 's', html: edited, baseRevision: 1, savedAt: 1 });
        server();
        const { result, unmount } = openHook(store, stored);
        await flush();
        await flush();
        expect(result.current.offered).toMatchObject({ html: edited });
        unmount();
    }
});

it('another person signing in on this browser is never offered the first one’s draft, and that draft is deleted', async () => {
    const { store, rows } = memoryBuffer();
    await store.put({ userId: 'u1', sceneId: 's', html: '<p>u1 private words</p>', baseRevision: 1, savedAt: 1 });
    await store.put({ userId: 'u1', sceneId: 'other', html: '<p>more of u1</p>', baseRevision: 1, savedAt: 1 });
    server();
    const { result } = renderHook(() =>
        useSceneAutosave({ workspaceSlug: 'w', bookId: 'b', sceneId: 's', enabled: true, initialRevision: 1, debounceMs: 100, idleMs: 1_000_000, userId: 'u2', buffer: store, initialText: '' }),
    );
    await flush();
    await flush();
    expect(result.current.offered).toBeNull();
    expect([...rows.keys()]).toEqual([]);
    // u2's own typing is kept under u2 alone.
    act(() => result.current.edit('<p>u2 words</p>'));
    await flush();
    expect([...rows.keys()]).toEqual(['u2:s']);
});

it('a buffer write that fails (a full quota) breaks no edit: the save still goes out', async () => {
    const { store } = memoryBuffer();
    const failing: DraftBufferStore = { ...store, put: async () => Promise.reject(new DOMException('quota', 'QuotaExceededError')) };
    const s = server();
    const { result } = hook(failing);
    await flush();
    act(() => result.current.edit('<p>typed</p>'));
    await flush(150);
    await flush();
    expect(s.puts).toEqual([expect.objectContaining({ html: '<p>typed</p>' })]);
    expect(result.current.state).toBe('saved');
});

it('taking the server’s text keeps an earlier visit’s draft still on offer; once answered, it goes', async () => {
    const { store, rows } = memoryBuffer();
    await store.put({ userId: 'u1', sceneId: 's', html: '<p>left behind</p>', baseRevision: 1, savedAt: 1 });
    server();
    const { result } = openHook(store);
    await flush();
    await flush();
    expect(result.current.offered).toMatchObject({ html: '<p>left behind</p>' });
    // A restored version shown while the offer stands: the draft stays on this device, where a reload finds it.
    act(() => result.current.rebase(3));
    await flush();
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>left behind</p>', baseRevision: 1 });
    // The author answered the offer: taking the server's text now deletes what was kept.
    act(() => result.current.clearOffer());
    act(() => result.current.rebase(4));
    await flush();
    expect(rows.has('u1:s')).toBe(false);
});

it('a rebase made while the open read is still in flight never deletes the draft that read is about to offer', async () => {
    const { store, rows } = memoryBuffer();
    await store.put({ userId: 'u1', sceneId: 's', html: '<p>left behind</p>', baseRevision: 1, savedAt: 1 });
    const slow = slowReads(store);
    server();
    const { result } = openHook(slow.store);
    await flush();
    // A restore pressed before the buffer answered: its delete waits behind the open read, which finds the draft.
    act(() => result.current.rebase(3));
    await flush();
    slow.release();
    await flush();
    await flush();
    expect(result.current.offered).toMatchObject({ html: '<p>left behind</p>' });
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>left behind</p>' });
});

it('text typed before the open read answered is saved, never kept over the earlier visit’s draft it then offers', async () => {
    // The editor takes typing until the buffer answers (it is never held on IndexedDB). A keystroke in that moment is
    // queued behind the open read; the read then offers the earlier draft, and neither that keystroke's keep nor its
    // confirmed save may replace or delete the draft on offer: the offer would stand over nothing kept.
    const { store, rows } = memoryBuffer();
    await store.put({ userId: 'u1', sceneId: 's', html: '<p>left behind</p>', baseRevision: 1, savedAt: 1 });
    const slow = slowReads(store);
    const s = server();
    const { result } = openHook(slow.store);
    await flush();
    act(() => result.current.edit('<p>new words</p>'));
    await flush();
    slow.release();
    await flush(150);
    await flush();
    expect(s.puts).toEqual([expect.objectContaining({ html: '<p>new words</p>', baseRevision: 1 })]);
    expect(result.current.state).toBe('saved');
    expect(result.current.offered).toMatchObject({ html: '<p>left behind</p>', baseRevision: 1 });
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>left behind</p>', baseRevision: 1 });
    // The author answered: putting the draft back over the revision that save made is the conflict to choose, and the
    // draft is still kept while they choose.
    act(() => result.current.adopt('<p>left behind</p>', 1, result.current.revision));
    act(() => result.current.clearOffer());
    await flush();
    expect(result.current.state).toBe('conflict');
    expect(rows.get('u1:s')).toMatchObject({ html: '<p>left behind</p>', baseRevision: 1 });
    // Taking the server's text now deletes it (the offer was answered).
    act(() => result.current.rebase(2));
    await flush();
    expect(rows.has('u1:s')).toBe(false);
});
