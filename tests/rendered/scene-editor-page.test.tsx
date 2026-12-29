/**
 * The scene editor page, rendered (Phase 5.1; audit A-50, A-53, A-81): the chapter and manuscript counts after the
 * page reads the scene again, a restore that the author's own unsaved words must not be lost to (and one the page could
 * not read back, which must not be lost to them), and a card or note
 * left unsaved. The text editor (TipTap) is a stand-in that types through the page's own `onChange`; every request
 * goes through a `fetch` mock that records it. The stand-in reports nothing when `editable` changes, as the real editor
 * must not either: `scene-editor-restore-real-editor.test.tsx` mounts the real one through a restore.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';

let mockEditor: { onChange: (html: string, words: number) => void; initialHtml: string; editable: boolean } | null = null;

jest.mock('next/dynamic', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react') as typeof import('react');
    return () =>
        function StubSceneEditor(props: { onChange: (html: string, words: number) => void; initialHtml: string; editable: boolean }) {
            mockEditor = props;
            return React.createElement('div', { 'data-testid': 'stub-editor' }, props.initialHtml);
        };
});
// The shared next-intl stand-in, with ICU plurals filled in (`{count, plural, one {# word} other {# words}}`): the counts
// are what these tests read.
jest.mock('next-intl', () => {
    const base = jest.requireActual('../../__mocks__/next-intl.js') as { useTranslations: (ns?: string) => (key: string, params?: Record<string, unknown>) => string };
    const plural = (text: string, params?: Record<string, unknown>) =>
        text.replace(/\{(\w+), plural, ((?:=?\w+ \{[^{}]*\} ?)+)\}/g, (m: string, name: string, options: string) => {
            const n = Number(params?.[name]);
            if (!Number.isFinite(n)) return m;
            const forms = new Map([...options.matchAll(/(=?\w+) \{([^{}]*)\}/g)].map((x) => [x[1], x[2]] as const));
            const form = forms.get(`=${n}`) ?? (n === 1 ? forms.get('one') : undefined) ?? forms.get('other') ?? m;
            return form.replace(/#/g, String(n));
        });
    return {
        ...base,
        useTranslations: (ns?: string) => {
            const t = base.useTranslations(ns);
            return Object.assign((key: string, params?: Record<string, unknown>) => plural(t(key, params), params), t);
        },
    };
});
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
    wordCount: 100,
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
const VERSIONS = {
    versions: [
        { versionNumber: 2, wordCount: 100, source: 'EDIT', restoredFromVersion: null, createdAt: '2026-12-01T10:00:00.000Z' },
        { versionNumber: 1, wordCount: 90, source: 'EDIT', restoredFromVersion: null, createdAt: '2026-11-30T10:00:00.000Z' },
    ],
    nextBefore: null,
};
const CARD = { card: { sceneId: 'sc1', version: 0, goal: null, conflict: null, outcome: null, change: null, versions: [] } };

const elapse = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
    jest.useFakeTimers();
    mockEditor = null;
});
afterEach(() => {
    jest.useRealTimers();
    document.querySelectorAll('a[data-test-leave]').forEach((a) => a.remove());
});

function mount(initial: SceneView = BASE) {
    return render(<SceneEditorPage workspaceSlug="ada" book={{ id: 'book_1', title: 'The Salt Roads', medium: 'BOOK' }} initial={initial} canEdit kindLabels={{}} />);
}

const type = (html: string, words: number) => act(() => mockEditor!.onChange(html, words));
const counts = () => [screen.getByTestId('chapter-words').textContent, screen.getByTestId('manuscript-words').textContent];
const tab = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));

describe('the live word counts (A-50)', () => {
    it('stay right after the page reads the scene again: the stored totals already count what was saved', async () => {
        const saved = { ...BASE, text: '<p>New</p>', wordCount: 150, revision: 2, latestVersion: 3, chapterWords: 1_050, manuscriptWords: 5_050 };
        const { requests } = mockFetch({
            [`PUT ${SCENE}/text`]: { json: { revision: 2, wordCount: 150, versionNumber: 3, mentionsCut: 0, linksChanged: false } },
            [`GET ${SCENE}`]: { json: { scene: saved } },
        });
        mount();
        await elapse(0);
        await type('<p>New</p>', 150);
        expect(counts()).toEqual(['Chapter: 1050 words', 'Manuscript: 5050 words']);
        // The save wrote a version, so the page reads the scene again: its totals count the 150 words already.
        await elapse(1_000);
        await elapse(0);
        expect(requests.some((r) => r.method === 'GET' && r.url === SCENE)).toBe(true);
        expect(counts()).toEqual(['Chapter: 1050 words', 'Manuscript: 5050 words']);
    });
});

describe('restoring a version (A-53)', () => {
    it('saves the words typed first, then names the revision that save made', async () => {
        const restored = { ...BASE, text: '<p>Version one.</p>', wordCount: 90, revision: 3, latestVersion: 4 };
        const { requests } = mockFetch({
            [`GET ${SCENE}/versions`]: { json: VERSIONS },
            [`GET ${SCENE}/versions/1`]: { json: { version: { text: '<p>Version one.</p>' } } },
            [`GET ${SCENE}/versions/2`]: { json: { version: { text: '<p>Old words.</p>' } } },
            [`PUT ${SCENE}/text`]: { json: { revision: 2, wordCount: 101, versionNumber: null, mentionsCut: 0, linksChanged: false } },
            [`POST ${SCENE}/versions/1/restore`]: { json: { revision: 3, wordCount: 90, versionNumber: 4, mentionsCut: 0, linksChanged: false } },
            [`GET ${SCENE}`]: { json: { scene: restored } },
        });
        mount();
        tab('History');
        await elapse(0);
        // Typed, and Restore pressed inside the autosave's pause: the flush saves the words (revision 1 → 2) first.
        await type('<p>Old words, and one more.</p>', 101);
        fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
        await elapse(0);
        await elapse(0);
        const sent = requests.filter((r) => r.method !== 'GET').map((r) => [r.method, r.url.slice(SCENE.length), (r.body as { baseRevision?: number }).baseRevision]);
        expect(sent).toEqual([
            ['PUT', '/text', 1],
            ['POST', '/versions/1/restore', 2],
        ]);
        expect(screen.queryByTestId('scene-restore-error')).toBeNull();
        expect(mockEditor!.initialHtml).toBe('<p>Version one.</p>');
    });

    it('is refused, in words, while the words typed could not be saved: nothing is restored over them', async () => {
        const { requests } = mockFetch({
            [`GET ${SCENE}/versions`]: { json: VERSIONS },
            [`GET ${SCENE}/versions/1`]: { json: { version: { text: '<p>Version one.</p>' } } },
            [`GET ${SCENE}/versions/2`]: { json: { version: { text: '<p>Old words.</p>' } } },
            [`PUT ${SCENE}/text`]: { status: 503, json: { error: { code: 'UNAVAILABLE', message: 'x' } } },
        });
        mount();
        tab('History');
        await elapse(0);
        await type('<p>Words the server never got.</p>', 5);
        fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
        await elapse(0);
        await elapse(0);
        expect(requests.some((r) => r.url.endsWith('/restore'))).toBe(false);
        expect(screen.getByTestId('scene-restore-error')).toHaveTextContent('Your latest words are not saved yet');
        // The words are still the editor's, and still waiting to be saved.
        expect(screen.getByTestId('scene-save')).toHaveAttribute('data-state', 'error');
    });

    it('a refused restore is worded, never silent', async () => {
        mockFetch({
            [`GET ${SCENE}/versions`]: { json: VERSIONS },
            [`GET ${SCENE}/versions/1`]: { json: { version: { text: '<p>Version one.</p>' } } },
            [`GET ${SCENE}/versions/2`]: { json: { version: { text: '<p>Old words.</p>' } } },
            [`POST ${SCENE}/versions/1/restore`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentRevision: 7 } } } },
        });
        mount();
        tab('History');
        await elapse(0);
        fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
        await elapse(0);
        expect(screen.getByTestId('scene-restore-error')).toHaveTextContent('This was saved elsewhere since you began');
    });

    // The server restored, but the page could not read the scene back: the editor still shows the old words. Its base
    // stays the revision from before the restore, so the next word typed is refused, never saved over the restore.
    function restoredButUnread() {
        let readable = false;
        const restored = { ...BASE, text: '<p>Version one.</p>', wordCount: 90, revision: 3, latestVersion: 3 };
        const mock = mockFetch({
            [`GET ${SCENE}/versions`]: { json: VERSIONS },
            [`GET ${SCENE}/versions/1`]: { json: { version: { text: '<p>Version one.</p>' } } },
            [`GET ${SCENE}/versions/2`]: { json: { version: { text: '<p>Old words.</p>' } } },
            [`POST ${SCENE}/versions/1/restore`]: { json: { revision: 3, wordCount: 90, versionNumber: 3, mentionsCut: 0, linksChanged: false } },
            [`GET ${SCENE}`]: () => (readable ? { json: { scene: restored } } : { status: 503, json: { error: { code: 'UNAVAILABLE', message: 'x' } } }),
            // The server holds revision 3: a save naming any other is refused.
            [`PUT ${SCENE}/text`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentRevision: 3 } } } },
        });
        return { ...mock, readable: () => (readable = true) };
    }

    it('a restore the page could not read back is said, and the next word is refused rather than saved over it', async () => {
        const { requests } = restoredButUnread();
        mount();
        tab('History');
        await elapse(0);
        fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
        await elapse(0);
        await elapse(0);
        expect(requests.some((r) => r.method === 'POST' && r.url.endsWith('/versions/1/restore'))).toBe(true);
        expect(screen.getByTestId('scene-restore-error')).toHaveTextContent('Version 1 was restored, but the page could not show it');
        expect(mockEditor!.initialHtml).toBe('<p>Old words.</p>');
        await type('<p>Old words. More.</p>', 3);
        await elapse(1_000);
        await elapse(0);
        const puts = requests.filter((r) => r.method === 'PUT');
        expect(puts.length).toBeGreaterThan(0);
        // Every save named the revision from before the restore, and the author is asked, not overwritten.
        expect(puts.every((r) => (r.body as { baseRevision: number }).baseRevision === 1)).toBe(true);
        expect(screen.getByTestId('scene-conflict')).toBeInTheDocument();
    });

    it('takes no typing while the restore is under way, so nothing typed then is dropped by the reload', async () => {
        let answer: (reply: { json: unknown }) => void = () => undefined;
        const restored = { ...BASE, text: '<p>Version one.</p>', wordCount: 90, revision: 3, latestVersion: 3 };
        mockFetch({
            [`GET ${SCENE}/versions`]: { json: VERSIONS },
            [`GET ${SCENE}/versions/1`]: { json: { version: { text: '<p>Version one.</p>' } } },
            [`GET ${SCENE}/versions/2`]: { json: { version: { text: '<p>Old words.</p>' } } },
            [`POST ${SCENE}/versions/1/restore`]: { json: { revision: 3, wordCount: 90, versionNumber: 3, mentionsCut: 0, linksChanged: false } },
            [`GET ${SCENE}`]: () => new Promise((resolve) => (answer = resolve)),
        });
        mount();
        tab('History');
        await elapse(0);
        expect(mockEditor!.editable).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
        await elapse(0);
        await elapse(0);
        expect(mockEditor!.editable).toBe(false);
        await act(async () => answer({ json: { scene: restored } }));
        await elapse(0);
        expect(mockEditor!.initialHtml).toBe('<p>Version one.</p>');
        expect(mockEditor!.editable).toBe(true);
    });

    it('offers the restored text, and shows it once the scene can be read', async () => {
        const { readable, requests } = restoredButUnread();
        mount();
        tab('History');
        await elapse(0);
        fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
        await elapse(0);
        await elapse(0);
        readable();
        fireEvent.click(screen.getByRole('button', { name: 'Show the restored text' }));
        await elapse(0);
        await elapse(0);
        expect(mockEditor!.initialHtml).toBe('<p>Version one.</p>');
        expect(screen.queryByTestId('scene-restore-error')).toBeNull();
        // Based on the restored revision now: the next word is saved over revision 3.
        await type('<p>Version one. More.</p>', 3);
        await elapse(1_000);
        await elapse(0);
        expect(requests.filter((r) => r.method === 'PUT').map((r) => (r.body as { baseRevision: number }).baseRevision)).toEqual([3]);
    });
});

describe('an unsaved card or note (A-81)', () => {
    /** An in-app link outside the page (the sidebar's, a breadcrumb's). */
    function inAppLink(href = '/w/ada/books') {
        const a = document.createElement('a');
        a.href = href;
        a.textContent = 'Books';
        a.setAttribute('data-test-leave', '');
        document.body.appendChild(a);
        return a;
    }

    it('survives a switch to another panel tab, and to focus and back', async () => {
        mockFetch({ [`GET ${SCENE}/card`]: { json: CARD } });
        mount();
        tab('Card');
        await elapse(0);
        fireEvent.change(screen.getByLabelText('Goal'), { target: { value: 'Find the key.' } });
        tab('Details');
        tab('Card');
        expect(screen.getByLabelText('Goal')).toHaveValue('Find the key.');
        fireEvent.click(screen.getByRole('button', { name: 'Focus' }));
        fireEvent.click(screen.getByRole('button', { name: 'Leave focus' }));
        expect(screen.getByLabelText('Goal')).toHaveValue('Find the key.');
        expect(screen.getByRole('button', { name: 'Save card' })).toBeEnabled();
    });

    it('a link asks first while the card or the note holds a change; staying keeps it', async () => {
        const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
        mockFetch({ [`GET ${SCENE}/card`]: { json: CARD } });
        mount();
        // Nothing unsaved: a link is followed unasked.
        expect(fireEvent.click(inAppLink())).toBe(true);
        expect(confirm).not.toHaveBeenCalled();

        tab('Card');
        await elapse(0);
        fireEvent.change(screen.getByLabelText('Goal'), { target: { value: 'Find the key.' } });
        expect(fireEvent.click(inAppLink())).toBe(false);
        expect(confirm).toHaveBeenCalledWith('Your note or card has changes that are not saved. Leave without saving them?');

        // The card put back as it was, the note holding a change instead: still asked.
        fireEvent.change(screen.getByLabelText('Goal'), { target: { value: '' } });
        expect(fireEvent.click(inAppLink())).toBe(true);
        tab('Note');
        fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Check the tide tables.' } });
        confirm.mockClear();
        expect(fireEvent.click(inAppLink())).toBe(false);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(screen.getByLabelText('Note')).toHaveValue('Check the tide tables.');
        confirm.mockRestore();
    });

    it('closing the tab with an unsaved note asks first', async () => {
        mockFetch({});
        mount();
        tab('Note');
        fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Unsaved.' } });
        const unload = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(unload);
        expect(unload.defaultPrevented).toBe(true);
    });
});

describe('a game\'s script (12.1, D74)', () => {
    it('is written in the same editor, with no prose notes, no draft notes, and neither asked for', async () => {
        const { requests } = mockFetch({ [`GET ${SCENE}`]: { json: { scene: BASE } }, [`GET ${SCENE}/versions`]: { json: VERSIONS }, [`GET ${SCENE}/card`]: { json: CARD } });
        const page = (medium: 'BOOK' | 'GAME') => <SceneEditorPage workspaceSlug="ada" book={{ id: 'book_1', title: 'The Salt Roads', medium }} initial={BASE} canEdit kindLabels={{}} initialPanel="draft" />;
        const { unmount } = render(page('GAME'));
        await elapse(5_000);
        expect(mockEditor).not.toBeNull();
        expect(screen.queryByRole('radio', { name: 'Draft vs bible' })).toBeNull();
        expect(screen.getByRole('radio', { name: 'Card' })).toBeInTheDocument();
        expect(screen.queryByTestId('prose-notes-margin')).toBeNull();
        expect(screen.getAllByText('Script').length).toBeGreaterThan(0);
        expect(requests.filter((r) => /prose-checks|draft-notes/.test(r.url))).toEqual([]);
        unmount();
        // A book's asks for both, as ever.
        render(page('BOOK'));
        await elapse(5_000);
        expect(screen.getByRole('radio', { name: 'Draft vs bible' })).toBeInTheDocument();
        expect(requests.filter((r) => /prose-checks|draft-notes/.test(r.url)).length).toBeGreaterThanOrEqual(2);
    });
});
