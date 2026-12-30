/**
 * A STUDY OF A GAME, rendered (Phase 17.2; D81): one question at a time, the answer sent as the author wrote it with the
 * game's own words kept apart; a refusal worded from its code, never the server's sentence; "not assessed" with nothing
 * kept; a page that never offers a sitting the server would refuse, and says why in words; no banned word on any tab;
 * axe on each.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/game-studies/s1',
    useSearchParams: () => new URLSearchParams(),
}));

import { StudyPage } from '@/components/game/study/StudyPage';
import { StudiesList } from '@/components/game/study/StudiesList';
import type { AskView, ClaimView, NoteView, StudyWorkbook } from '@/lib/game/evidence/api-client';
import { NEVER_PRINTED } from '@/lib/game/evidence/vocabulary';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import { mockFetch } from '../helpers/bible-ui';
import messages from '../../messages/game/en.json';

const WORDS = messages.study;
const API = '/api/w/ada/game-studies/s1';
const ask = (over: Partial<AskView> = {}): AskView => ({
    id: 'a1', sessionId: 'e1', position: 0, templateKey: 'ten.most_often', group: 'TEN_MINUTES', text: 'What did you do most often in the last ten minutes?', state: 'ASKED', noteId: null,
    leadsTo: { moves: ['EARN'], roleKinds: ['RESOURCE'] }, intent: false, ...over,
});
const note = (over: Partial<NoteView> = {}): NoteView => ({
    id: 'n1', kind: 'PLAY_NOTE', question: 'What did you do most often in the last ten minutes?', askId: 'a1', sessionId: 'e1', date: '2026-12-29', text: 'I sold reeds at the jetty.',
    marks: { gameWords: [], othersWords: [] }, picture: null, corrects: null, correctedBy: null, web: null, experiment: null, createdAt: '2026-12-29T10:00:00.000Z', ...over,
});
const claim = (over: Partial<ClaimView> = {}): ClaimView => ({
    id: 'c1', code: 'game:EARN', move: 'EARN', group: 'ECONOMY', status: 'OBSERVED', decision: 'PENDING', text: 'sold reeds', quote: { itemId: 'n1', start: 2, end: 12 },
    slots: { gives: { name: 'copper', kind: 'RESOURCE' } }, number: null, ownReading: false, cites: ['n1'], kindsBehind: 1, offersExperiment: false, hasExperiment: false, ...over,
});
const session = { id: 'e1', position: 0, unitId: null, lengthMode: 'QUESTIONS' as const, questionsMax: 5, captured: '2026-12-29', state: 'OPEN' as const, asked: 1, answered: 0 };
const workbook = (over: Partial<StudyWorkbook> = {}): StudyWorkbook => ({
    study: {
        id: 's1', title: 'Saltmarsh Lanterns', version: '1.4', platform: 'desk', store: 'a shop', basis: 'OBSERVE_ONLY', mode: 'PLAY', state: 'OPEN', createdAt: '2026-12-29T09:00:00.000Z',
        declaration: { id: 'd1', country: 'BULGARIA', lawfulCopy: true, noDuty: true, rightsHolder: null, protection: null, antiCheat: null, online: null, termsBarAnalysis: null, details: {}, createdAt: '2026-12-29T09:00:00.000Z' },
        counts: { units: 0, items: 0, claims: 0 },
        notes: { allowed: true },
    },
    units: [],
    sessions: [],
    open: null,
    asks: [],
    notes: [],
    claims: [],
    found: { state: 'NOT_ASSESSED', reason: 'NO_KEPT_CLAIM' },
    questionsHash: 'sha256:x',
    truncated: { units: false, sessions: false, asks: false, notes: false, claims: false },
    ...over,
});
const playing = (over: Partial<StudyWorkbook> = {}) => workbook({ sessions: [session], open: { session, ask: ask() }, asks: [ask()], ...over });

async function open(initial: StudyWorkbook) {
    const r = render(
        <KeyboardShortcutProvider>
            <StudyPage workspaceSlug="ada" initial={initial} />
        </KeyboardShortcutProvider>,
    );
    await act(async () => undefined);
    return r;
}
const noBannedWord = (root: HTMLElement) => {
    const text = root.textContent ?? '';
    for (const w of NEVER_PRINTED) expect([w, new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '[- ]')}([^a-z]|$)`, 'i').test(text)]).toEqual([w, false]);
};
afterEach(cleanup);

it('asks one question, sends the answer as written with the game\'s own words apart, and shows the next', async () => {
    const after = ask({ id: 'a2', position: 1, templateKey: 'ten.cost', text: 'What did it cost?' });
    const { requests } = mockFetch({
        [`POST ${API}/asks/a1/answer`]: () => ({ json: { workbook: playing({ open: { session: { ...session, asked: 2, answered: 1 }, ask: after }, asks: [ask({ state: 'ANSWERED', noteId: 'n1' }), after], notes: [note()] }) } }),
    });
    const { container } = await open(playing());
    const card = within(screen.getByTestId('play-question'));
    expect(card.getByText('What did you do most often in the last ten minutes?')).toBeInTheDocument();
    expect(card.getByText(WORDS.play.groups.TEN_MINUTES)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    noBannedWord(container);
    expect(screen.getByTestId('play-save')).toBeDisabled();
    fireEvent.change(screen.getByTestId('play-answer'), { target: { value: 'I sold reeds at the jetty.' } });
    fireEvent.change(screen.getByTestId('play-game-words'), { target: { value: 'the jetty\n\n' } });
    fireEvent.click(screen.getByTestId('play-save'));
    await waitFor(() => expect(screen.getByText('What did it cost?')).toBeInTheDocument());
    expect(requests.filter((r) => r.method === 'POST')).toEqual([{ method: 'POST', url: `${API}/asks/a1/answer`, body: { text: 'I sold reeds at the jetty.', marks: { gameWords: ['the jetty'], othersWords: [] } } }]);
    // The answer box is a new one, empty: the next question is never prefilled with the last answer.
    expect(screen.getByTestId('play-answer')).toHaveValue('');
    expect(within(screen.getByTestId('sitting-answers')).getByText('I sold reeds at the jetty.')).toBeInTheDocument();
});

it('words a refusal from its code and keeps what the author wrote', async () => {
    mockFetch({ [`POST ${API}/asks/a1/answer`]: () => ({ status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'server words never shown', details: { reason: 'QUOTE_NOT_IN_NOTE' } } } }) });
    await open(playing());
    fireEvent.change(screen.getByTestId('play-answer'), { target: { value: 'The tide came in.' } });
    fireEvent.click(screen.getByTestId('play-save'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(WORDS.play.refusals.QUOTE_NOT_IN_NOTE);
    expect(alert).not.toHaveTextContent('server words never shown');
    expect(screen.getByTestId('play-answer')).toHaveValue('The tide came in.');
});

it('offers no sitting where notes may not be taken, and says why in words', async () => {
    mockFetch({});
    const { container } = await open(workbook({ study: { ...workbook().study, declaration: null, notes: { allowed: false, reason: 'RIGHTS_BASIS_MISSING' } } }));
    expect(screen.getByTestId('notes-not-allowed')).toHaveTextContent(WORDS.refusals.RIGHTS_BASIS_MISSING);
    expect(screen.queryByTestId('start-sitting')).toBeNull();
    expect(screen.getByTestId('not-backed-up')).toHaveTextContent(WORDS.page.notBackedUp);
    expect(await axe(container)).toHaveNoViolations();
});

it('says "not assessed" with nothing kept, and a mark waits for the author\'s Keep', async () => {
    const { requests } = mockFetch({ [`POST ${API}/claims/c1/decision`]: () => ({ json: { workbook: workbook({ notes: [note()], claims: [claim({ decision: 'KEPT' })], found: { state: 'ASSESSED', groups: [{ group: 'ECONOMY', claimIds: ['c1'] }], loops: [], noLoopFound: false, lessons: [], leftOut: 0, unplaced: true } }) } }) });
    const { container } = await open(workbook({ notes: [note()], claims: [claim()] }));
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(WORDS.tabs.found) }));
    expect(screen.getByTestId('found-not-assessed')).toHaveTextContent(WORDS.found.notAssessed);
    expect(await axe(container)).toHaveNoViolations();
    noBannedWord(container);
    fireEvent.click(screen.getByTestId('claim-keep'));
    await waitFor(() => expect(screen.queryByTestId('found-not-assessed')).toBeNull());
    expect(requests.filter((r) => r.method === 'POST').map((r) => r.body)).toEqual([{ decision: 'KEPT' }]);
    const group = within(screen.getByTestId('found-group'));
    expect(group.getByText(WORDS.found.groups.ECONOMY)).toBeInTheDocument();
    // Never a loop said to be absent while a part was not read.
    expect(screen.queryByText(WORDS.found.noLoop)).toBeNull();
    expect(screen.getByText(WORDS.found.loopsUnknown)).toBeInTheDocument();
});

it('a page of what a guide says is shown with its address as text, never as a link, and marked not checked', async () => {
    mockFetch({});
    const web = note({ id: 'n2', kind: 'WEB_PAGE', askId: null, sessionId: null, question: null, text: 'A guide says the fog lifts at dusk.', web: { address: 'https://example.test/fog', quote: null, checked: false } });
    const { container } = await open(workbook({ notes: [web] }));
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(WORDS.tabs.notes) }));
    const card = within(screen.getByTestId('note'));
    expect(card.getByText('https://example.test/fog')).toBeInTheDocument();
    expect(card.getByTestId('not-checked')).toHaveTextContent(WORDS.notes.notChecked);
    expect(container.querySelector('a[href="https://example.test/fog"]')).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
    noBannedWord(container);
});

it('the list asks both questions before a study is made, and names the countries it was written for', async () => {
    mockFetch({});
    const { container } = render(
        <KeyboardShortcutProvider>
            <StudiesList workspaceSlug="ada" studies={[]} truncated={false} max={20} />
        </KeyboardShortcutProvider>,
    );
    await act(async () => undefined);
    expect(screen.getByTestId('studies-empty')).toBeInTheDocument();
    expect(screen.getByTestId('study-declaration')).toHaveTextContent(WORDS.create.lawful);
    expect(screen.getByTestId('study-declaration')).toHaveTextContent(WORDS.create.noDuty);
    expect(await axe(container)).toHaveNoViolations();
    noBannedWord(container);
});

it('a study whose declaration was refused is declared again, never made a second time', async () => {
    const study = { id: 's9', title: 'Copper Fog', version: '2', platform: '', store: '', basis: 'OBSERVE_ONLY', mode: 'PLAY', state: 'OPEN', createdAt: '2026-12-29T09:00:00.000Z' };
    let declared = 0;
    const { requests } = mockFetch({
        'POST /api/w/ada/game-studies': () => ({ status: 201, json: { study } }),
        'POST /api/w/ada/game-studies/s9/declaration': () =>
            ++declared === 1 ? { status: 403, json: { error: { code: 'FORBIDDEN', message: 'x', details: { reason: 'DUTY_NOT_TO_LOOK' } } } } : { status: 201, json: { declaration: { id: 'd9' } } },
    });
    render(
        <KeyboardShortcutProvider>
            <StudiesList workspaceSlug="ada" studies={[]} truncated={false} max={20} />
        </KeyboardShortcutProvider>,
    );
    await act(async () => undefined);
    fireEvent.change(screen.getByTestId('study-title'), { target: { value: 'Copper Fog' } });
    fireEvent.change(screen.getByTestId('study-version'), { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('study-lawful'));
    fireEvent.click(screen.getByTestId('new-study-submit'));
    expect(await screen.findByTestId('new-study-error')).toHaveTextContent(WORDS.refusals.DUTY_NOT_TO_LOOK);
    // What the study is of was written when it was made: it is not offered to change, so no edit is silently left out.
    expect(screen.getByTestId('new-study-made')).toHaveTextContent(WORDS.create.made);
    for (const id of ['study-title', 'study-version', 'study-platform', 'study-store']) expect(screen.getByTestId(id)).toBeDisabled();
    fireEvent.click(screen.getByTestId('study-no-duty'));
    fireEvent.click(screen.getByTestId('new-study-submit'));
    await waitFor(() => expect(declared).toBe(2));
    expect(requests.filter((r) => r.method === 'POST').map((r) => [r.url, r.body])).toEqual([
        ['/api/w/ada/game-studies', { title: 'Copper Fog', version: '2', platform: '', store: '', basis: 'OBSERVE_ONLY', mode: 'PLAY' }],
        ['/api/w/ada/game-studies/s9/declaration', { lawfulCopy: true, noDuty: false, country: 'BULGARIA' }],
        ['/api/w/ada/game-studies/s9/declaration', { lawfulCopy: true, noDuty: true, country: 'BULGARIA' }],
    ]);
});

it('the mark form, with every move and kind it offers, prints no banned word', async () => {
    mockFetch({});
    const { container } = await open(workbook({ asks: [ask({ state: 'ANSWERED', noteId: 'n1' })], notes: [note()], claims: [claim({ decision: 'KEPT', offersExperiment: true })], found: { state: 'ASSESSED', groups: [{ group: 'ECONOMY', claimIds: ['c1'] }], loops: [], noLoopFound: false, lessons: [], leftOut: 0, unplaced: true } }));
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(WORDS.tabs.notes) }));
    fireEvent.click(screen.getByTestId('note-mark'));
    expect(screen.getByTestId('mark-form')).toBeInTheDocument();
    noBannedWord(container);
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(WORDS.tabs.found) }));
    fireEvent.click(screen.getByTestId('claim-experiment'));
    expect(screen.getByTestId('experiment-form')).toBeInTheDocument();
    noBannedWord(container);
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(WORDS.tabs.about) }));
    noBannedWord(container);
});

it('a kind picked for one move\'s slot is not sent for another move whose slot does not take it', async () => {
    const { requests } = mockFetch({ [`POST ${API}/claims`]: { json: { workbook: workbook({ notes: [note()] }) } } });
    await open(workbook({ asks: [ask({ state: 'ANSWERED', noteId: 'n1' })], notes: [note()] }));
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(WORDS.tabs.notes) }));
    fireEvent.click(screen.getByTestId('note-mark'));
    const form = screen.getByTestId('mark-form');
    // EARN's "gives" takes an item; REFILL's "gives" does not.
    const gives = () => within(form).getAllByTestId('mark-slot').find((s) => s.getAttribute('data-slot') === 'gives')!;
    fireEvent.click(within(gives()).getByRole('radio', { name: 'item' }));
    fireEvent.change(within(gives()).getByTestId('mark-slot-name'), { target: { value: 'a lamp' } });
    fireEvent.click(within(form).getByRole('radio', { name: /^refill/ }));
    expect(within(gives()).getByRole('radio', { name: 'resource' })).toBeChecked();
    fireEvent.submit(form);
    await waitFor(() => expect(requests.some((r) => r.url.endsWith('/claims'))).toBe(true));
    const sent = requests.find((r) => r.url.endsWith('/claims'))!.body as { move: string; slots: Record<string, { kind: string }> };
    expect([sent.move, sent.slots.gives?.kind]).toEqual(['REFILL', 'RESOURCE']);
});
