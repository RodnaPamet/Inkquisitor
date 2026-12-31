/**
 * The catalogue review (Phase 8.2, D111), rendered: a work with no reading committed says so; the shown unit's
 * occurrences with their passage (the translator's words, the quote marked) and the translator's citation; Accept PUTs
 * the occurrence's content hash and shows the verdict; Correct opens a form whose Save PUTs the move, the bindings and
 * the gloss; axe.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { PatternCatalogueReviewPanel } from '@/components/settings/PatternCatalogueReviewPanel';
import type { CatalogueReviewView } from '@/lib/patterns/catalogue/review-view';
import { mockFetch } from '../helpers/bible-ui';

const URL = '/api/w/ada/pattern-catalogue-review';
const HASH = `sha256:${'a'.repeat(64)}`;

const VIEW: CatalogueReviewView = {
    works: [
        { work: 'commedia', reading: { state: 'READY', candidate: `sha256:${'b'.repeat(64)}`, generatorId: 'evals-run:1' }, units: [{ unit: 'inf.1', occurrences: 1, reviewed: 0 }], occurrences: 1, reviewed: 0, staleVerdicts: 0 },
        { work: 'odyssey', reading: { state: 'NO_READING' }, units: [], occurrences: 0, reviewed: 0, staleVerdicts: 0 },
    ],
    shown: {
        work: 'commedia',
        unit: 'inf.1',
        translator: 'Longfellow',
        occurrences: [
            {
                key: 'inf.1:o1',
                contentHash: HASH,
                move: 'WAKE_IN_A_STRANGE_PLACE',
                moveLabel: 'wake in a strange place',
                slots: [
                    { slot: 'waker', entityKey: 'e.dante', entityName: 'Dante' },
                    { slot: 'place', entityKey: 'e.forest', entityName: 'forest' },
                ],
                gloss: 'Dante finds himself within a dark forest.',
                before: 'Midway upon the journey of our life\n',
                quote: 'I found myself within a forest dark',
                after: ',\nFor the straightforward pathway had been lost.',
                citation: 'Inf. 1.2',
                flags: [],
                verdict: null,
            },
        ],
        entities: [
            { key: 'e.dante', kind: 'CHARACTER', name: 'Dante' },
            { key: 'e.forest', kind: 'SETTING', name: 'forest' },
        ],
        moves: [{ code: 'WAKE_IN_A_STRANGE_PLACE', label: 'wake in a strange place', slots: [{ key: 'waker', required: true }, { key: 'place', required: true }] }],
    },
};

it('shows each work, the passage with its citation, and says when no reading is committed', async () => {
    mockFetch({});
    const { container } = render(<PatternCatalogueReviewPanel workspaceSlug="ada" initial={VIEW} />);
    expect(screen.getByText('No reading committed for this work.')).toBeInTheDocument();
    const card = screen.getByTestId('catalogue-review-occurrence');
    expect(within(card).getByText('I found myself within a forest dark').tagName).toBe('MARK');
    expect(within(card).getByText("Longfellow's translation, Inf. 1.2")).toBeInTheDocument();
    expect(within(card).getByTestId('catalogue-review-verdict')).toHaveTextContent('Not reviewed');
    expect(await axe(container)).toHaveNoViolations();
});

it('Accept sends the occurrence’s content hash and shows the verdict', async () => {
    const { requests } = mockFetch({ [`PUT ${URL}`]: { json: { contentHash: HASH, verdict: 'ACCEPT', gloss: null } } });
    render(<PatternCatalogueReviewPanel workspaceSlug="ada" initial={VIEW} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(screen.getByTestId('catalogue-review-verdict')).toHaveTextContent('Accepted'));
    expect(requests).toEqual([{ method: 'PUT', url: URL, body: { work: 'commedia', contentHash: HASH, verdict: 'ACCEPT' } }]);
});

it('Correct opens a form whose Save sends the move, the bindings and the gloss', async () => {
    const { requests } = mockFetch({ [`PUT ${URL}`]: { json: { contentHash: HASH, verdict: 'CORRECT', gloss: 'Dante wakes in a dark forest.' } } });
    render(<PatternCatalogueReviewPanel workspaceSlug="ada" initial={VIEW} />);
    fireEvent.click(screen.getByRole('button', { name: 'Correct' }));
    const form = screen.getByTestId('catalogue-review-correction-form');
    fireEvent.change(within(form).getByRole('textbox'), { target: { value: 'Dante wakes in a dark forest.' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save the correction' }));
    await waitFor(() => expect(screen.getByTestId('catalogue-review-correction')).toHaveTextContent('Dante wakes in a dark forest.'));
    expect(requests).toEqual([
        { method: 'PUT', url: URL, body: { work: 'commedia', contentHash: HASH, verdict: 'CORRECT', move: 'WAKE_IN_A_STRANGE_PLACE', args: { waker: 'e.dante', place: 'e.forest' }, gloss: 'Dante wakes in a dark forest.' } },
    ]);
});
