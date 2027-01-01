/**
 * The patterns page (Phase 8.2, D65, hazard 12), rendered from a synthetic view: with no catalogue it says none is
 * mounted yet; a mounted one shows each pattern's roles, steps and constraints in our words, opens a pattern's
 * passages with the translator and the citation named (the translator's words in a blockquote, our note apart), names
 * the shared patterns, says a work's coverage is partial, and reads an absence "not found in the reviewed dissection"
 * over a covered work, "not found in the units reviewed so far" with what is left over a partly covered one (D112), and
 * "not checked" otherwise; axe.
 */
import { render, screen, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { PatternsCatalogue } from '@/components/patterns/PatternsCatalogue';
import type { PatternsPageView } from '@/lib/patterns/catalogue/patterns-view';

const VIEW: PatternsPageView = {
    state: 'MOUNTED',
    works: [
        { work: 'commedia', translator: 'Longfellow', units: 100, covered: 2, partial: true },
        { work: 'odyssey', translator: 'Butler', units: 24, covered: 24, partial: false },
    ],
    shared: ['FixtureLeading'],
    patterns: [
        {
            name: 'FixtureDescentWithAGuide',
            label: 'a guide offered, then a descent among the dead',
            definition: 'One figure offers to lead another, and later the two go down among the dead together.',
            roles: [
                { key: 'traveller', label: 'the traveller' },
                { key: 'guide', label: 'the one who leads' },
            ],
            steps: [
                { key: 'offer', label: 'the offer to lead' },
                { key: 'descent', label: 'the descent' },
            ],
            frames: [],
            constraints: [
                { kind: 'BEFORE', a: 'the offer to lead', b: 'the descent', order: 'TELLING' },
                { kind: 'DISTINCT', a: 'the traveller', b: 'the one who leads' },
            ],
            shared: false,
            works: [
                {
                    work: 'commedia',
                    witnessCount: 1,
                    cut: false,
                    absent: null,
                    witnesses: [
                        {
                            passages: [
                                { step: 'the offer to lead', citation: 'Inf. 1.113', before: 'Therefore I think and judge it for thy best\n', quote: 'Thou follow me, and I will be thy guide', after: ',\nAnd will lead thee hence', gloss: 'Virgil offers to lead Dante.' },
                                { step: 'the descent', citation: 'Inf. 3.3', before: '', quote: 'Through me the way among the people lost', after: '.', gloss: null },
                            ],
                        },
                    ],
                },
                { work: 'odyssey', witnessCount: 0, cut: false, absent: 'NOT_FOUND', witnesses: [] },
            ],
        },
        {
            name: 'FixtureEscortOfTheDead',
            label: 'the dead led to their place',
            definition: 'A figure leads the dead to where they belong.',
            roles: [{ key: 'escort', label: 'the one who leads them' }],
            steps: [{ key: 'escort', label: 'the leading of the dead' }],
            frames: [],
            constraints: [],
            shared: false,
            works: [
                { work: 'commedia', witnessCount: 0, cut: false, absent: 'NOT_FOUND_IN_REVIEWED', witnesses: [] },
                { work: 'odyssey', witnessCount: 1, cut: false, absent: null, witnesses: [{ passages: [{ step: 'the leading of the dead', citation: 'Butler XXIV ¶1', before: 'Then ', quote: 'Mercury of Cyllene summoned the ghosts of the suitors', after: ', and in his hand', gloss: 'Mercury gathers the suitors’ ghosts.' }] }] },
            ],
        },
        {
            name: 'FixtureCut',
            label: 'a pattern the reading could not settle',
            definition: 'A figure is cut off before the end.',
            roles: [],
            steps: [{ key: 'cut', label: 'the cutting off' }],
            frames: [],
            constraints: [],
            shared: false,
            works: [{ work: 'commedia', witnessCount: 0, cut: true, absent: 'UNKNOWN', witnesses: [] }],
        },
        {
            name: 'FixtureLeading',
            label: 'one figure leads another',
            definition: 'One figure takes another through a place the other could not pass alone.',
            roles: [],
            steps: [{ key: 'lead', label: 'the leading' }],
            frames: [],
            constraints: [],
            shared: true,
            works: [],
        },
    ],
};

describe('the patterns page', () => {
    it('says no catalogue is mounted yet when none is committed', () => {
        render(<PatternsCatalogue view={{ state: 'NOT_PRESENT' }} />);
        expect(screen.getByTestId('patterns-not-present')).toHaveTextContent('No story-pattern catalogue is mounted yet.');
    });

    it('shows a pattern in our words, and opens its passages with the translator and citation named', () => {
        render(<PatternsCatalogue view={VIEW} />);
        const card = screen.getAllByTestId('pattern-card').find((c) => c.getAttribute('data-pattern') === 'FixtureDescentWithAGuide')!;
        expect(within(card).getByRole('heading', { name: 'a guide offered, then a descent among the dead' })).toBeInTheDocument();
        expect(within(card).getByText('the offer to lead', { selector: 'li' })).toBeInTheDocument();
        expect(within(card).getByText('“the offer to lead” is told before “the descent”.')).toBeInTheDocument();
        expect(within(card).getByText('the traveller and the one who leads are different figures.')).toBeInTheDocument();
        const commedia = within(card).getAllByTestId('pattern-work').find((w) => w.getAttribute('data-work') === 'commedia')!;
        const passages = within(commedia).getAllByTestId('pattern-passage');
        expect(passages[0].tagName).toBe('BLOCKQUOTE');
        expect(passages[0]).toHaveTextContent('Thou follow me, and I will be thy guide');
        expect(within(commedia).getByText("Longfellow's translation, Inf. 1.113")).toBeInTheDocument();
        // Our note is kept apart from the translator's words, and a dropped one is not shown.
        expect(within(commedia).getAllByTestId('pattern-gloss')).toHaveLength(1);
        expect(within(passages[0]).queryByText(/Virgil offers/)).toBeNull();
    });

    it('reads an absence NOT_FOUND over a covered work, "not found in the units reviewed so far" naming what is left over a partly covered one, "not checked" otherwise (D112)', () => {
        render(<PatternsCatalogue view={VIEW} />);
        const absences = screen.getAllByTestId('pattern-absent');
        expect(absences.map((a) => [a.getAttribute('data-absent'), a.textContent])).toEqual([
            ['NOT_FOUND', 'Not found in the reviewed dissection.'],
            ['NOT_FOUND_IN_REVIEWED', 'Not found in the units reviewed so far (2 of 100); 98 still to review.'],
            ['UNKNOWN', 'Not checked: what has been reviewed of this work cannot settle it.'],
        ]);
        const coverage = screen.getAllByTestId('patterns-coverage');
        expect(coverage.map((c) => c.getAttribute('data-partial'))).toEqual(['true', 'false']);
        expect(coverage[0]).toHaveTextContent('2 of 100 units fully reviewed');
    });

    it('names the patterns both works share', () => {
        render(<PatternsCatalogue view={VIEW} />);
        expect(within(screen.getByTestId('patterns-shared')).getByText('one figure leads another')).toBeInTheDocument();
    });

    it('has no axe violations', async () => {
        const { container } = render(<PatternsCatalogue view={VIEW} />);
        expect(await axe(container)).toHaveNoViolations();
    });
});
