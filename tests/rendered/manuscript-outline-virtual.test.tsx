/**
 * A long manuscript edits without lag (Phase 5.H-b, roadmap 5.H item 1): past `OUTLINE_VIRTUALIZE_SCENES` scenes the
 * outline is one windowed list (the UI platform's `VirtualizedList`), so a manuscript of a thousand scenes puts a
 * screenful of rows in the page — never every row — and each row keeps its controls; a short outline is the nested
 * one, every row present. The DOM is counted, never timed.
 */
import { render, screen, within } from '@testing-library/react';
import { ManuscriptPage, OUTLINE_VIRTUALIZE_SCENES } from '@/components/manuscript/ManuscriptPage';
import type { OutlineView } from '@/lib/manuscript/api-client';
import { mockFetch, SLUG } from '../helpers/bible-ui';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));

function outline(chapters: number, scenesPerChapter: number): OutlineView {
    const ch = Array.from({ length: chapters }, (_, c) => ({
        id: `c${c}`,
        title: `Chapter ${c + 1}`,
        wordCount: scenesPerChapter * 500,
        scenes: Array.from({ length: scenesPerChapter }, (_, s) => ({ id: `s${c}-${s}`, title: `Scene ${c + 1}.${s + 1}`, wordCount: 500, povElementId: null })),
    }));
    return {
        manuscriptId: 'm1',
        singleDefaultPart: true,
        parts: [{ id: 'p1', title: null, wordCount: chapters * scenesPerChapter * 500, chapters: ch }],
        totals: { parts: 1, chapters, scenes: chapters * scenesPerChapter, words: chapters * scenesPerChapter * 500, recentlyDeleted: 0 },
    };
}

beforeEach(() => mockFetch({}));

it('a thousand scenes: a windowed list of a screenful of rows, each with its controls', () => {
    render(<ManuscriptPage workspaceSlug={SLUG} book={{ id: 'book_1', title: 'Long', medium: 'BOOK' }} initial={outline(50, 20)} canEdit />);
    const list = screen.getByTestId('manuscript-outline-virtual');
    const scenes = within(list).getAllByTestId('manuscript-scene');
    expect(scenes.length).toBeGreaterThan(0);
    expect(scenes.length).toBeLessThanOrEqual(30);
    expect(screen.getAllByTestId('manuscript-scene').length).toBeLessThanOrEqual(30);
    // A row keeps its controls: the scene's link and its moves.
    expect(within(scenes[0]).getByRole('link', { name: 'Scene 1.1' })).toBeInTheDocument();
    expect(within(scenes[0]).getByRole('button', { name: /later/i })).toBeInTheDocument();
    expect(within(list).getAllByTestId('manuscript-chapter')[0]).toHaveTextContent('Chapter 1');
});

it(`${OUTLINE_VIRTUALIZE_SCENES} scenes or fewer: the nested outline, every row in the page`, () => {
    render(<ManuscriptPage workspaceSlug={SLUG} book={{ id: 'book_1', title: 'Short', medium: 'BOOK' }} initial={outline(5, 6)} canEdit={false} />);
    expect(screen.queryByTestId('manuscript-outline-virtual')).toBeNull();
    expect(screen.getAllByTestId('manuscript-scene')).toHaveLength(30);
    expect(screen.getAllByTestId('manuscript-chapter')).toHaveLength(5);
});

it('a book read-only on the plan: an editor may delete parts, chapters and scenes to make room, and nothing else (owner decision 2026-12-05)', () => {
    render(<ManuscriptPage workspaceSlug={SLUG} book={{ id: 'book_1', title: 'Read-only', medium: 'BOOK' }} initial={outline(2, 2)} canEdit={false} canDelete />);
    const scene = screen.getAllByTestId('manuscript-scene')[0];
    expect(within(scene).getByRole('button', { name: /delete/i })).toBeInTheDocument();
    expect(within(scene).queryByRole('button', { name: /later|earlier/i })).toBeNull();
    const chapter = screen.getAllByTestId('manuscript-chapter')[0];
    expect(within(chapter).getAllByRole('button', { name: /delete/i }).length).toBeGreaterThan(0);
    expect(within(chapter).queryByRole('button', { name: /later|earlier/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /add scene/i })).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
});
