/**
 * A buffered draft on offer is lost to nothing the page does while the author has not answered for it (D37), with the
 * REAL text editor (TipTap) mounted and a local buffer that keeps what it is given.
 *
 * Reopening a scene with text an earlier visit kept and the server never confirmed holds the editor read-only and offers
 * the draft back. Two things used to lose that draft while the offer stood:
 *
 *   - ACCEPTING A PROSE-NOTE SUGGESTION. The margin offered Accept on `canEdit` alone, and TipTap applies a transaction
 *     whatever `editable` says and reports it as an edit: the accepted text was kept over the draft in the buffer, saved,
 *     and the buffer entry deleted. The draft was then in the page's memory only, and a reload lost it, unasked.
 *   - RESTORING A VERSION from the history. The page took the server's text, and taking it deleted the buffer entry while
 *     the offer stayed on screen: again in memory only.
 *
 * `scene-editor-page.test.tsx` cannot see either: its stand-in editor applies nothing and reports nothing. Here
 * `next/dynamic` answers the real `SceneTextEditor`, and `indexedDbDraftBuffer` answers an in-memory store.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import type { BufferedDraft } from '@/lib/manuscript/draft-buffer';

jest.mock('next/dynamic', () => () => jest.requireActual<typeof import('@/components/manuscript/SceneTextEditor')>('@/components/manuscript/SceneTextEditor').default);
jest.mock('next-intl', () => jest.requireActual<typeof import('../helpers/next-intl-plural')>('../helpers/next-intl-plural').pluralNextIntl());
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/manuscript/scenes/sc1',
    useSearchParams: () => new URLSearchParams(),
}));
// jsdom has no IndexedDB: the browser's own buffer is driven by tests/e2e/draft-buffer.spec.ts. This store keeps what it
// is given, as IndexedDB does, so what the page leaves in it is what a reload would find.
jest.mock('@/lib/manuscript/draft-buffer', () => {
    const actual = jest.requireActual<typeof import('@/lib/manuscript/draft-buffer')>('@/lib/manuscript/draft-buffer');
    const rows = new Map<string, BufferedDraft>();
    const store: import('@/lib/manuscript/draft-buffer').DraftBufferStore = {
        put: async (d) => void rows.set(`${d.userId}:${d.sceneId}`, { ...d, key: `${d.userId}:${d.sceneId}` }),
        get: async (u, s) => rows.get(`${u}:${s}`) ?? null,
        delete: async (u, s) => void rows.delete(`${u}:${s}`),
        deleteOtherUsers: async (u) => {
            for (const k of [...rows.keys()]) if (!k.startsWith(`${u}:`)) rows.delete(k);
        },
        clearAll: async () => rows.clear(),
    };
    return { ...actual, indexedDbDraftBuffer: () => store, mockRows: rows };
});

import { SceneEditorPage } from '@/components/manuscript/SceneEditorPage';
import type { SceneView } from '@/lib/manuscript/api-client';
import type { SceneProseChecksView } from '@/lib/prose-checks/vocabulary';
import { mockFetch } from '../helpers/bible-ui';

const rows = (jest.requireMock('@/lib/manuscript/draft-buffer') as { mockRows: Map<string, BufferedDraft> }).mockRows;

const SCENE = '/api/w/ada/books/book_1/manuscript/scenes/sc1';
const BASE: SceneView = {
    id: 'sc1',
    bookId: 'book_1',
    chapterId: 'ch1',
    chapterTitle: 'One',
    title: 'The lamp',
    text: '<p>He very quickly ran.</p>',
    wordCount: 4,
    revision: 1,
    storyTime: null,
    note: null,
    noteVersion: 0,
    pov: null,
    setting: null,
    links: [],
    beats: [],
    latestVersion: 2,
    chapterWords: 1_000,
    manuscriptWords: 5_000,
    previousSceneId: null,
    nextSceneId: null,
};
const RESTORED: SceneView = { ...BASE, text: '<p>Version one.</p>', wordCount: 2, revision: 3, latestVersion: 3 };
/** The earlier visit's words, typed over the revision the scene opens at. */
const EARLIER = { userId: 'u1', sceneId: 'sc1', html: '<p>An earlier visit, never saved.</p>', baseRevision: 1, savedAt: Date.UTC(2026, 11, 20, 9, 0) };
const VERSIONS = {
    versions: [
        { versionNumber: 2, wordCount: 4, source: 'EDIT', restoredFromVersion: null, createdAt: '2026-12-01T10:00:00.000Z' },
        { versionNumber: 1, wordCount: 2, source: 'EDIT', restoredFromVersion: null, createdAt: '2026-11-30T10:00:00.000Z' },
    ],
    nextBefore: null,
};
/** One note on "very", with the deletion the check suggests. */
const PROSE: SceneProseChecksView = {
    sceneId: 'sc1',
    status: 'CHECKED',
    checkedRevision: 1,
    textCut: false,
    findingsCut: false,
    batch: { number: 1, more: false, handled: false },
    wordsChecked: 4,
    readability: null,
    styleSheetElementId: 'sheet',
    rulesNotRun: [],
    findings: [{ id: 'f1', ruleId: 'intensifiers', severity: 'NOTE', start: 3, end: 7, matched: 'very', params: { word: 'very' }, suggestion: { start: 3, end: 8, replacement: '', matched: 'very ' } }],
    dismissed: 0,
    hiddenByRule: 0,
};

type Reply = { status?: number; json: unknown };

/** The routes the page reaches: a text route that takes a save only over the revision it holds, as `assertRevision` does. */
function server() {
    let revision = 1;
    return mockFetch({
        [`GET ${SCENE}/prose-checks`]: { json: PROSE },
        [`GET ${SCENE}/versions`]: { json: VERSIONS },
        [`GET ${SCENE}/versions/1`]: { json: { version: { text: '<p>Version one.</p>' } } },
        [`GET ${SCENE}/versions/2`]: { json: { version: { text: BASE.text } } },
        [`POST ${SCENE}/versions/1/restore`]: (): Reply => {
            revision = 3;
            return { json: { revision: 3, wordCount: 2, versionNumber: 3, mentionsCut: 0, linksChanged: false } };
        },
        [`GET ${SCENE}`]: (): Reply => ({ json: { scene: revision === 3 ? RESTORED : BASE } }),
        [`PUT ${SCENE}/text`]: (_url: string, body: unknown): Reply => {
            const { baseRevision } = body as { baseRevision: number };
            if (baseRevision !== revision) return { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentRevision: revision } } } };
            revision += 1;
            return { json: { revision, wordCount: 3, versionNumber: null, mentionsCut: 0, linksChanged: false } };
        },
    });
}

const elapse = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
    jest.useFakeTimers();
    rows.clear();
    rows.set('u1:sc1', { ...EARLIER, key: 'u1:sc1' });
});
afterEach(() => {
    jest.useRealTimers();
});

function mount(initial: SceneView = BASE) {
    return render(<SceneEditorPage workspaceSlug="ada" book={{ id: 'book_1', title: 'The Salt Roads', medium: 'BOOK' }} initial={initial} canEdit kindLabels={{}} userId="u1" />);
}

/** The ProseMirror surface, and the TipTap editor TipTap keeps on it. */
function prose(): HTMLElement & { editor: Editor } {
    const el = document.querySelector('.ProseMirror');
    if (!el) throw new Error('the scene editor has not mounted');
    return el as HTMLElement & { editor: Editor };
}

/** Mounted, the earlier visit's draft offered, the notes read and placed. */
async function opened() {
    const view = mount();
    await elapse(0);
    await elapse(0);
    await elapse(0);
    expect(screen.getByTestId('scene-buffer')).toBeInTheDocument();
    expect(prose().getAttribute('contenteditable')).toBe('false');
    return view;
}

const puts = (mock: ReturnType<typeof server>) => mock.requests.filter((r) => r.method === 'PUT');

describe('a buffered draft on offer', () => {
    it('Accept on a prose note is not offered, and edits nothing, until the author answers the offer', async () => {
        const mock = server();
        await opened();
        fireEvent.click(screen.getByTestId('prose-note-button'));
        const accept = screen.getByTestId('prose-accept');
        expect(accept).toBeDisabled();
        fireEvent.click(accept);
        await elapse(5_000);

        // Nothing changed, nothing was sent, and the earlier draft is still on this device, as on the screen.
        expect(prose().textContent).toBe('He very quickly ran.');
        expect(puts(mock)).toEqual([]);
        expect(rows.get('u1:sc1')).toMatchObject({ html: EARLIER.html, baseRevision: 1 });
        expect(screen.getByTestId('scene-buffer')).toBeInTheDocument();

        // Answered (discarded): the editor takes typing again, and Accept is the author's edit, saved like a keystroke.
        fireEvent.click(screen.getByRole('button', { name: 'Discard it' }));
        await elapse(0);
        expect(rows.has('u1:sc1')).toBe(false);
        expect(prose().getAttribute('contenteditable')).toBe('true');
        expect(screen.getByTestId('prose-accept')).toBeEnabled();
        fireEvent.click(screen.getByTestId('prose-accept'));
        expect(prose().textContent).toBe('He quickly ran.');
        await elapse(1_100);
        await elapse(0);
        expect(puts(mock).map((r) => r.body)).toEqual([expect.objectContaining({ html: '<p>He quickly ran.</p>', baseRevision: 1 })]);
    });

    it('restoring a version keeps the draft on this device: a reload offers it again, and restoring it is the conflict to choose', async () => {
        const mock = server();
        const view = await opened();
        fireEvent.click(screen.getByRole('radio', { name: 'History' }));
        await elapse(0);
        await elapse(0);
        fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
        await elapse(0);
        await elapse(0);
        await elapse(0);

        // The restored version is shown; the offer stands, and the buffer still holds what it offers.
        expect(prose().textContent).toBe('Version one.');
        expect(screen.getByTestId('scene-buffer')).toBeInTheDocument();
        expect(prose().getAttribute('contenteditable')).toBe('false');
        expect(rows.get('u1:sc1')).toMatchObject({ html: EARLIER.html, baseRevision: 1 });
        expect(puts(mock)).toEqual([]);

        // A reload before choosing finds it and offers it again.
        view.unmount();
        mount(RESTORED);
        await elapse(0);
        await elapse(0);
        expect(screen.getByTestId('scene-buffer')).toBeInTheDocument();

        // Restored, over a revision older than the scene's: held for the author to choose, never sent unasked, still kept.
        fireEvent.click(screen.getByRole('button', { name: 'Restore my unsaved text' }));
        await elapse(5_000);
        expect(prose().textContent).toBe('An earlier visit, never saved.');
        expect(screen.getByTestId('scene-conflict')).toBeInTheDocument();
        expect(puts(mock)).toEqual([]);
        expect(rows.get('u1:sc1')).toMatchObject({ html: EARLIER.html });
    });
});
