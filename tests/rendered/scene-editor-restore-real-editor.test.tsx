/**
 * Restoring a scene version with the REAL text editor (TipTap) mounted (audit A-53, round 2).
 *
 * The page holds the editor read-only while a restore is under way. TipTap's `setEditable` emits an `update` event by
 * default, which the editor reports through `onChange` like a keystroke: the unchanged text from before the restore
 * then waits to be saved, and the restore's read-back sends it first, over the revision from before the restore. The
 * server refuses it (VERSION_CONFLICT), the restored text is never shown, and the author is asked to resolve a conflict
 * nobody made. `scene-editor-page.test.tsx` cannot see that: its stand-in editor reports nothing when `editable`
 * changes. Here `next/dynamic` answers the real `SceneTextEditor`, and the server's text route refuses any save that
 * does not name its current revision, as `assertRevision` does.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from '@tiptap/core';

jest.mock('next/dynamic', () => () => jest.requireActual<typeof import('@/components/manuscript/SceneTextEditor')>('@/components/manuscript/SceneTextEditor').default);
jest.mock('next-intl', () => jest.requireActual<typeof import('../helpers/next-intl-plural')>('../helpers/next-intl-plural').pluralNextIntl());
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/manuscript/scenes/sc1',
    useSearchParams: () => new URLSearchParams(),
}));

import { SceneEditorPage } from '@/components/manuscript/SceneEditorPage';
import type { SceneView } from '@/lib/manuscript/api-client';
import { mockFetch } from '../helpers/bible-ui';

const SCENE = '/api/w/ada/books/book_1/manuscript/scenes/sc1';
const BASE: SceneView = {
    id: 'sc1',
    bookId: 'book_1',
    chapterId: 'ch1',
    chapterTitle: 'One',
    title: 'The lamp',
    text: '<p>Old words.</p>',
    wordCount: 2,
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
const VERSIONS = {
    versions: [
        { versionNumber: 2, wordCount: 2, source: 'EDIT', restoredFromVersion: null, createdAt: '2026-12-01T10:00:00.000Z' },
        { versionNumber: 1, wordCount: 2, source: 'EDIT', restoredFromVersion: null, createdAt: '2026-11-30T10:00:00.000Z' },
    ],
    nextBefore: null,
};

type Reply = { status?: number; json: unknown };

/**
 * The server, as the routes the page reaches: a restore answered only when the test says so, a read-back that may fail,
 * and a text route that accepts a save only over the revision the server holds (and moves it), refusing any other.
 */
function server({ readable }: { readable: boolean }) {
    let revision = 1;
    let answerRestore: () => void = () => {
        throw new Error('the restore was never asked for');
    };
    const mock = mockFetch({
        [`GET ${SCENE}/versions`]: { json: VERSIONS },
        [`GET ${SCENE}/versions/1`]: { json: { version: { text: '<p>Version one.</p>' } } },
        [`GET ${SCENE}/versions/2`]: { json: { version: { text: '<p>Old words.</p>' } } },
        [`POST ${SCENE}/versions/1/restore`]: () =>
            new Promise<Reply>((resolve) => {
                answerRestore = () => {
                    revision = 3;
                    resolve({ json: { revision: 3, wordCount: 2, versionNumber: 3, mentionsCut: 0, linksChanged: false } });
                };
            }),
        [`GET ${SCENE}`]: (): Reply => (readable ? { json: { scene: RESTORED } } : { status: 503, json: { error: { code: 'UNAVAILABLE', message: 'x' } } }),
        [`PUT ${SCENE}/text`]: (_url: string, body: unknown): Reply => {
            const { baseRevision } = body as { baseRevision: number };
            if (baseRevision !== revision) return { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentRevision: revision } } } };
            revision += 1;
            return { json: { revision, wordCount: 3, versionNumber: null, mentionsCut: 0, linksChanged: false } };
        },
    });
    return { ...mock, answerRestore: () => answerRestore() };
}

const elapse = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
    jest.useFakeTimers();
});
afterEach(() => {
    jest.useRealTimers();
});

function mount() {
    return render(<SceneEditorPage workspaceSlug="ada" book={{ id: 'book_1', title: 'The Salt Roads' }} initial={BASE} canEdit kindLabels={{}} />);
}

/** The ProseMirror surface, and the TipTap editor TipTap keeps on it. */
function prose(): HTMLElement & { editor: Editor } {
    const el = document.querySelector('.ProseMirror');
    if (!el) throw new Error('the scene editor has not mounted');
    return el as HTMLElement & { editor: Editor };
}

/** Mounted, the history open, the editor shown; every request so far is forgotten. */
async function opened(mock: ReturnType<typeof server>) {
    mount();
    await elapse(0);
    fireEvent.click(screen.getByRole('radio', { name: 'History' }));
    await elapse(0);
    await elapse(0);
    expect(prose().textContent).toBe('Old words.');
    mock.requests.length = 0;
}

/** Restore pressed, and the restore answered after the page has rendered the editor read-only. */
async function restoreVersionOne(mock: ReturnType<typeof server>) {
    fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
    await elapse(0);
    await elapse(0);
    expect(prose().getAttribute('contenteditable')).toBe('false');
    await elapse(50);
    await act(async () => mock.answerRestore());
    await elapse(0);
    await elapse(0);
}

const sent = (mock: ReturnType<typeof server>) => mock.requests.map((r) => `${r.method} ${r.url.slice(SCENE.length) || '/'}`);

describe('restoring a version, with the real editor', () => {
    it('opening the scene is no edit: nothing is saved until the author types', async () => {
        const mock = server({ readable: true });
        mount();
        await elapse(0);
        await elapse(0);
        expect(prose().getAttribute('contenteditable')).toBe('true');
        await elapse(5_000);
        expect(mock.requests.some((r) => r.method === 'PUT')).toBe(false);
        expect(screen.getByTestId('scene-save')).not.toHaveAttribute('data-state', 'pending');
    });

    it('shows the restored text: nothing is saved over the restore, and no conflict is raised', async () => {
        const mock = server({ readable: true });
        await opened(mock);
        await restoreVersionOne(mock);
        // Past the autosave's pause and idle checkpoint: still nothing to save.
        await elapse(5_000);
        expect(sent(mock).filter((r) => !r.startsWith('GET /versions'))).toEqual(['POST /versions/1/restore', 'GET /']);
        expect(mock.requests.some((r) => r.method === 'PUT')).toBe(false);
        expect(prose().textContent).toBe('Version one.');
        expect(prose().getAttribute('contenteditable')).toBe('true');
        expect(screen.queryByTestId('scene-restore-error')).toBeNull();
        expect(screen.queryByTestId('scene-conflict')).toBeNull();
    });

    it('a restore it could not read back raises no conflict until the author types', async () => {
        const mock = server({ readable: false });
        await opened(mock);
        await restoreVersionOne(mock);
        expect(screen.getByTestId('scene-restore-error')).toHaveTextContent('Version 1 was restored, but the page could not show it');
        // The editor takes typing again, and that alone is no edit: nothing is sent, nothing is in conflict.
        expect(prose().getAttribute('contenteditable')).toBe('true');
        await elapse(5_000);
        expect(mock.requests.some((r) => r.method === 'PUT')).toBe(false);
        expect(screen.queryByTestId('scene-conflict')).toBeNull();
        expect(prose().textContent).toBe('Old words.');

        // The author types: that is saved over the revision from before the restore, refused, and the author is asked.
        await act(async () => {
            prose().editor.commands.insertContentAt(prose().editor.state.doc.content.size - 1, ' More.');
        });
        await elapse(1_000);
        await elapse(0);
        const puts = mock.requests.filter((r) => r.method === 'PUT');
        expect(puts.map((r) => (r.body as { baseRevision: number; html: string }).baseRevision)).toEqual([1]);
        expect((puts[0]!.body as { html: string }).html).toBe('<p>Old words. More.</p>');
        expect(screen.getByTestId('scene-conflict')).toBeInTheDocument();
    });
});
