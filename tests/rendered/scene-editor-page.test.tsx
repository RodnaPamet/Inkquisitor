/**
 * The scene editor page, rendered (Phase 5.1; audit A-50, A-53, A-81): the chapter and manuscript counts after the
 * page reads the scene again, a restore that the author's own unsaved words must not be lost to, and a card or note
 * left unsaved. The text editor (TipTap) is a stand-in that types through the page's own `onChange`; every request
 * goes through a `fetch` mock that records it.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';

let mockEditor: { onChange: (html: string, words: number) => void; initialHtml: string } | null = null;

jest.mock('next/dynamic', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react') as typeof import('react');
    return () =>
        function StubSceneEditor(props: { onChange: (html: string, words: number) => void; initialHtml: string }) {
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
    return render(<SceneEditorPage workspaceSlug="ada" book={{ id: 'book_1', title: 'The Salt Roads' }} initial={initial} canEdit kindLabels={{}} />);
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
