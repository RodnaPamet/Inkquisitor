/**
 * The interview page (Phase 2.4): a round streams in — the planned fields,
 * then read-only drafts, then the committed questions that replace them —
 * and can be cancelled; the side panel fills as answers arrive (pending
 * enrichment, nothing written to the bible); finishing a round goes straight
 * on to the next; stopping keeps every answer and says so; a paused session
 * shows its reason and resumes; a session that asked nothing is "not
 * assessed"; a reader gets no control.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/interviews/new',
    useSearchParams: () => new URLSearchParams(),
}));

import { InterviewSession, type InterviewSessionProps } from '@/components/interview/InterviewSession';
import { applyInterviewEvent, IDLE_STREAM } from '@/components/interview/use-interview-stream';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import { KIND_LABELS, mockFetch } from '../helpers/bible-ui';
import { answered, BOOK, controlledStream, ELEMENTS, IAPI, interview, question, SLUG, streamOf } from '../helpers/interview-ui';
import type { InterviewView, QuestionView } from '@/lib/interview/api-client';

const FIELD_LABELS = { CHARACTER: { want: 'Want', need: 'Need', wound: 'Wound' } };

function mount(initial: InterviewSessionProps['initial'], over: Partial<InterviewSessionProps> = {}) {
    return render(
        <KeyboardShortcutProvider>
            <InterviewSession
                workspaceSlug={SLUG}
                book={BOOK}
                canEdit
                elements={ELEMENTS}
                fieldLabels={FIELD_LABELS}
                kindLabels={KIND_LABELS}
                initial={initial}
                {...over}
            />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

const START = { kind: 'start' as const, target: { scope: 'ELEMENT' as const, elementId: 'el_1' }, setup: { depth: 2, detail: 3, personaKeys: [], offerRecommended: true, preferChoice: false, generatorsOff: [], length: { mode: 'ROUNDS' as const, rounds: 4 } }, autoStart: true };

describe('a round streams in', () => {
    it('shows the planned fields, then drafts that cannot be answered, then the committed questions in their place', async () => {
        const stream = controlledStream();
        const { requests } = mockFetch({ [`POST ${IAPI}/stream`]: async () => stream.response as never });
        // mockFetch wraps answers; route the stream through the raw fetch instead.
        global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
            requests.push({ method: init?.method ?? 'GET', url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
            return stream.response as unknown as Response;
        }) as unknown as typeof fetch;
        const replaceState = jest.spyOn(window.history, 'replaceState');
        mount(START);
        await waitFor(() => expect(requests[0]).toMatchObject({ method: 'POST', url: `${IAPI}/stream`, body: { scope: 'ELEMENT', elementId: 'el_1', depth: 2, detail: 3, personaKeys: [], offerRecommended: true, preferChoice: false } }));
        expect(screen.getByTestId('session-progress')).toHaveTextContent('Not assessed');

        await act(async () => stream.push({ type: 'started', sessionId: 'sess_1' }));
        expect(replaceState).toHaveBeenCalledWith(null, '', `/w/${SLUG}/books/${BOOK.id}/interviews/sess_1`);
        await act(async () => stream.push({ type: 'planned', roundNumber: 1, targets: [{ elementId: 'el_1', fieldKey: 'want' }, { elementId: 'el_1', fieldKey: 'need' }] }));
        const panel = screen.getByTestId('round-fields');
        expect(within(panel).getAllByTestId('round-field').map((r) => r.getAttribute('data-state'))).toEqual(['waiting', 'waiting']);
        expect(within(panel).getByText('Need')).toBeInTheDocument();
        expect(screen.getByTestId('stream-progress')).toHaveTextContent('Choosing what to ask next');

        await act(async () => stream.push({ type: 'thinking', call: 1, calls: 1 }));
        expect(screen.getByTestId('stream-progress')).toHaveTextContent('Wording the questions');
        await act(async () =>
            stream.push({ type: 'draft', draftId: 'draft-1', question: { elementId: 'el_1', targetsFieldKeys: ['want'], mode: 'FRONTIER', kind: 'OPEN', text: 'What does Aurel want?', options: null, scaleLabels: null, personaKey: null, reviewRequired: false } }),
        );
        const draft = screen.getByTestId('draft-card');
        expect(draft).toHaveTextContent('What does Aurel want?');
        expect(within(draft).queryByRole('textbox')).toBeNull();
        expect(within(draft).queryByRole('button')).toBeNull();
        expect(screen.queryByTestId('question-card')).toBeNull();

        const q1 = question({ text: 'What does Aurel want?' });
        const q2 = question({ kind: 'CHOICE', targetsFieldKeys: ['need'], text: 'What does Aurel need?' });
        await act(async () => {
            stream.push({ type: 'checking' });
            stream.push({ type: 'committed', interview: interview({ questions: [q1, q2] }) });
            stream.push({ type: 'done' });
            stream.end();
        });
        await waitFor(() => expect(screen.getAllByTestId('question-card')).toHaveLength(2));
        expect(screen.queryByTestId('draft-card')).toBeNull();
        expect(screen.queryByTestId('stream-progress')).toBeNull();
        expect(screen.getByRole('textbox', { name: 'Your answer' })).toBeInTheDocument();
    });

    it('cancelling stops the stream, says nothing was asked, and reads the session as stored', async () => {
        const stream = controlledStream();
        const calls: string[] = [];
        global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${String(url)}`);
            if (String(url).endsWith('/stream')) return stream.response as unknown as Response;
            return { ok: true, status: 200, json: async () => ({ interview: interview({ roundStatus: null }) }) } as unknown as Response;
        }) as unknown as typeof fetch;
        mount(START);
        await act(async () => stream.push({ type: 'started', sessionId: 'sess_1' }));
        await act(async () => stream.push({ type: 'thinking', call: 1, calls: 1 }));
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        await act(async () => stream.end());
        expect(await screen.findByTestId('stream-cancelled')).toHaveTextContent('Nothing from that round was asked');
        await waitFor(() => expect(calls).toContain(`GET ${IAPI}/sess_1`));
        expect(await screen.findByRole('button', { name: 'Next round' })).toBeInTheDocument();
    });

    it('words a refusal before the stream from its reason (503 AI_UNAVAILABLE)', async () => {
        mockFetch({ [`POST ${IAPI}/stream`]: { status: 503, json: { error: { code: 'AI_UNAVAILABLE', message: 'x', details: { reason: 'CREDENTIAL_NOT_CONFIGURED' } } } } });
        mount(START);
        expect(await screen.findByTestId('stream-error')).toHaveTextContent('AI questions are not available on this server right now.');
        expect(screen.getByRole('link', { name: 'Back to the book' })).toBeInTheDocument();
    });

    it('names the packs a 503 PACKS_NOT_MOUNTABLE lists, by persona and by kind, and leaves out a name it does not know', async () => {
        const packs = [
            { name: 'craft-character', reason: 'STRUCTURAL_RECORD_REFUSED' },
            { name: 'persona-socratic', reason: 'STRUCTURAL_RECORD_REFUSED' },
            { name: 'persona-nobody', reason: 'UNKNOWN_PACK' },
        ];
        mockFetch({ [`POST ${IAPI}/stream`]: { status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'x', details: { reason: 'PACKS_NOT_MOUNTABLE', packs } } } } });
        mount(START);
        expect(await screen.findByTestId('stream-error')).toHaveTextContent(
            `These question packs are not ready on this server, so the interview cannot go on: ${KIND_LABELS.CHARACTER} questions, the Socratic interviewer.`,
        );
    });

    it('reached from elsewhere (A-82), it starts nothing until the author clicks Start, and then starts once', async () => {
        const stream = controlledStream();
        const calls: string[] = [];
        global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${String(url)}`);
            return stream.response as unknown as Response;
        }) as unknown as typeof fetch;
        const { container } = mount({ ...START, autoStart: false });
        // Mounted, and given time: no request is made, and the page says why it waits.
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        expect(calls).toEqual([]);
        expect(screen.getByTestId('interview-start')).toHaveTextContent('This interview has not started');
        expect(screen.getByTestId('session-progress')).toHaveTextContent('Not assessed');
        expect(await axe(container)).toHaveNoViolations();

        fireEvent.click(screen.getByRole('button', { name: 'Start interview' }));
        await waitFor(() => expect(calls).toEqual([`POST ${IAPI}/stream`]));
        expect(screen.queryByTestId('interview-start')).toBeNull();
        await act(async () => stream.push({ type: 'started', sessionId: 'sess_1' }));
        expect(calls).toEqual([`POST ${IAPI}/stream`]);
    });

    it('a reader reached from elsewhere is offered no Start button', () => {
        mount({ ...START, autoStart: false }, { canEdit: false });
        expect(screen.queryByRole('button', { name: 'Start interview' })).toBeNull();
    });

    it('says the packs are not ready, unnamed, when the refusal lists none it knows', async () => {
        mockFetch({ [`POST ${IAPI}/stream`]: { status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'x', details: { reason: 'PACKS_NOT_MOUNTABLE', packs: [{ name: 'x', reason: 'NO_RECORD' }] } } } } });
        mount(START);
        expect(await screen.findByTestId('stream-error')).toHaveTextContent('The question packs are not ready on this server yet, so an interview cannot start.');
    });
});

it('a session paused PACK_CHANGED says why, and a session from before pinning says to start another', () => {
    const { unmount } = mount({ kind: 'existing', interview: interview({ status: 'PAUSED', stopReason: 'PACK_CHANGED', roundStatus: 'CLOSED' }) });
    expect(screen.getByTestId('stop-reason')).toHaveTextContent('A question pack this interview was started with has changed since.');
    unmount();
    const unpinned = interview({ status: 'PAUSED', stopReason: 'PACK_CHANGED', roundStatus: 'CLOSED' });
    unpinned.session.stopDetail = { problem: 'PACK_NOT_PINNED', packs: ['craft-character'] };
    const second = mount({ kind: 'existing', interview: unpinned });
    expect(screen.getByTestId('stop-reason')).toHaveTextContent('This interview was started before question packs were recorded with it, so it cannot go on.');
    // Presented as ended (issue #36, item 2): never offered "Continue", whether still paused from before or ended by the server.
    expect(document.getElementById('round-next')).toBeNull();
    second.unmount();
    const endedUnpinned = interview({ status: 'STOPPED', stopReason: 'PACK_CHANGED', roundStatus: 'CLOSED' });
    endedUnpinned.session.stopDetail = { problem: 'PACK_NOT_PINNED', packs: ['craft-character'] };
    mount({ kind: 'existing', interview: endedUnpinned });
    expect(screen.getByTestId('stop-reason')).toHaveTextContent('This interview was started before question packs were recorded with it, so it cannot go on.');
    expect(document.getElementById('round-next')).toBeNull();
});

it('the side panel fills as answers arrive: pending enrichment, the answer read-only', async () => {
    const q = question();
    mockFetch({ [`POST ${IAPI}/sess_1/questions/${q.id}/answer`]: { status: 201, json: { question: answered(q, { text: 'To be forgiven.' }) } } });
    mount({ kind: 'existing', interview: interview({ questions: [q] }) });
    const panel = screen.getByTestId('round-fields');
    expect(within(panel).getByTestId('round-field')).toHaveAttribute('data-state', 'waiting');
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'To be forgiven.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    await waitFor(() => expect(within(panel).getByTestId('round-field')).toHaveAttribute('data-state', 'pending'));
    expect(within(panel).getByText('Pending enrichment')).toBeInTheDocument();
    expect(within(panel).getByText('To be forgiven.')).toBeInTheDocument();
    expect(screen.getByTestId('session-progress')).toHaveTextContent('1 of 1 answered');
});

it('a "Grill me on what changed" session has its own heading, never the canvas’s "entries from the map" (4.H-a, #62 item 5)', () => {
    mockFetch({});
    const stale = interview({ roundStatus: null });
    stale.session = { ...stale.session, scope: 'SELECTION', targetElementId: null, scopeElementIds: ['el_1'], staleFlagId: 'flag_1' };
    const { unmount } = mount({ kind: 'existing', interview: stale });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Grill me on what changed: Aurel Pask');
    expect(screen.queryByText(/from the map/)).toBeNull();
    unmount();
    const canvas = interview({ roundStatus: null });
    canvas.session = { ...canvas.session, scope: 'SELECTION', targetElementId: null, scopeElementIds: ['el_1'], staleFlagId: null };
    mount({ kind: 'existing', interview: canvas });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Grill me: .*from the map$/);
});

it('a session that asked nothing reads "not assessed", never a percentage (rule 6)', () => {
    mockFetch({});
    mount({ kind: 'existing', interview: interview({ roundStatus: null }) });
    expect(screen.getByTestId('session-progress')).toHaveTextContent('Not assessed: no question asked yet');
});

it('finishing a round closes it (skipping what is left) and goes straight on to the next', async () => {
    const q = question();
    const calls: Array<{ url: string; body: unknown }> = [];
    const next = question({ text: 'What does Aurel fear?' });
    global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (String(url).endsWith('/rounds/1/close'))
            return { ok: true, status: 200, json: async () => ({ interview: interview({ questions: [q], roundStatus: 'CLOSED' }), reconcile: { roundNumber: 1, status: 'DONE', outcome: 'OK', proposed: { ADD: 2, UPDATE: 0, REMOVE: 0, NEW_ELEMENT: 0 } } }) } as unknown as Response;
        return streamOf([{ type: 'planned', roundNumber: 2, targets: [] }, { type: 'committed', interview: interview({ questions: [next], number: 2 }) }, { type: 'done' }]) as unknown as Response;
    }) as unknown as typeof fetch;
    mount({ kind: 'existing', interview: interview({ questions: [q] }) });
    expect(screen.getByText('Questions without an answer: 1.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip the rest and finish' }));
    expect(await screen.findByText('What does Aurel fear?')).toBeInTheDocument();
    // What the finished round proposed stays in view beside the next round (Phase 4.4: sessions go on with follow-ups).
    // (The test catalogue does not expand plurals: the notice is checked by its words.)
    expect(screen.getByText(/proposed from this round/)).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toEqual([`${IAPI}/sess_1/rounds/1/close`, `${IAPI}/sess_1/rounds/stream`]);
    expect(calls[0].body).toEqual({ skipUnanswered: true });
});

describe('an answer typed before finishing or stopping is never lost', () => {
    /** A server whose answer route answers only when released, and records every request in arrival order. */
    function slowAnswers(q: QuestionView, after: { close?: InterviewView; stop?: InterviewView }) {
        const calls: Array<{ url: string; body: unknown }> = [];
        let release: () => void = () => {};
        const answered$ = new Promise<void>((r) => (release = r));
        global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
            const u = String(url);
            const body = init?.body ? JSON.parse(String(init.body)) : undefined;
            calls.push({ url: u, body });
            if (u.endsWith('/answer')) {
                await answered$;
                calls.push({ url: `${u} (answered)`, body: undefined });
                return { ok: true, status: 201, json: async () => ({ question: answered(q, { text: body.text }) }) } as unknown as Response;
            }
            if (u.endsWith('/close')) return { ok: true, status: 200, json: async () => ({ interview: after.close }) } as unknown as Response;
            if (u.endsWith('/stop')) return { ok: true, status: 200, json: async () => ({ interview: after.stop }) } as unknown as Response;
            return streamOf([{ type: 'committed', interview: interview({ questions: [], status: 'COMPLETED', stopReason: 'FRONTIER_EMPTY', roundStatus: null }) }, { type: 'done' }]) as unknown as Response;
        }) as unknown as typeof fetch;
        return { calls, release };
    }

    it('finishing waits for the answer being saved, and then skips nothing it holds', async () => {
        const q = question();
        const { calls, release } = slowAnswers(q, { close: interview({ questions: [answered(q, { text: 'A boat.' })], roundStatus: 'CLOSED' }) });
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        const box = screen.getByRole('textbox', { name: 'Your answer' });
        fireEvent.change(box, { target: { value: 'A boat.' } });
        // Leaving the box saves it; the click on Finish follows at once, as a mouse does.
        fireEvent.blur(box);
        fireEvent.click(screen.getByRole('button', { name: 'Skip the rest and finish' }));
        await act(async () => {
            await new Promise((r) => setTimeout(r, 20));
        });
        // Nothing closes the round while the answer is in flight.
        expect(calls.map((c) => c.url)).toEqual([`${IAPI}/sess_1/questions/${q.id}/answer`]);
        await act(async () => release());
        await waitFor(() => expect(calls.some((c) => c.url.endsWith('/close'))).toBe(true));
        const close = calls.findIndex((c) => c.url.endsWith('/close'));
        expect(calls.findIndex((c) => c.url.endsWith('(answered)'))).toBeLessThan(close);
        expect(calls[close].body).toEqual({});
    });

    it('finishing saves an answer still being typed (never blurred) before it closes', async () => {
        const q = question();
        const { calls, release } = slowAnswers(q, { close: interview({ questions: [answered(q, { text: 'Salt.' })], roundStatus: 'CLOSED' }) });
        release();
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'Salt.' } });
        fireEvent.click(screen.getByRole('button', { name: 'Skip the rest and finish' }));
        await waitFor(() => expect(calls.some((c) => c.url.endsWith('/close'))).toBe(true));
        expect(calls[0]).toEqual({ url: `${IAPI}/sess_1/questions/${q.id}/answer`, body: { text: 'Salt.' } });
        expect(calls.find((c) => c.url.endsWith('/close'))!.body).toEqual({});
    });

    it('a save that fails holds the round open: the answer stays, and nothing is skipped', async () => {
        const q = question();
        const calls: string[] = [];
        global.fetch = jest.fn(async (url: RequestInfo | URL) => {
            calls.push(String(url));
            return { ok: false, status: 500, json: async () => ({ error: { code: 'INTERNAL', message: 'x' } }) } as unknown as Response;
        }) as unknown as typeof fetch;
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'Salt.' } });
        fireEvent.click(screen.getByRole('button', { name: 'Skip the rest and finish' }));
        expect(await screen.findByTestId('retry-answer')).toBeInTheDocument();
        await act(async () => {
            await new Promise((r) => setTimeout(r, 20));
        });
        expect(calls.filter((u) => u.endsWith('/close'))).toEqual([]);
        expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('Salt.');
    });

    it('stopping saves the answer being typed first', async () => {
        const q = question();
        const { calls, release } = slowAnswers(q, { stop: interview({ questions: [answered(q, { text: 'Rope.' })], status: 'STOPPED', stopReason: 'AUTHOR_STOPPED', roundStatus: 'CLOSED' }) });
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'Rope.' } });
        fireEvent.click(screen.getByRole('button', { name: 'Stop interview' }));
        await waitFor(() => expect(document.getElementById('interview-stop-confirm')).not.toBeNull());
        fireEvent.click(document.getElementById('interview-stop-confirm')!);
        await act(async () => {
            await new Promise((r) => setTimeout(r, 20));
        });
        expect(calls.some((c) => c.url.endsWith('/stop'))).toBe(false);
        await act(async () => release());
        await waitFor(() => expect(calls.some((c) => c.url.endsWith('/stop'))).toBe(true));
        expect(calls.findIndex((c) => c.url.endsWith('(answered)'))).toBeLessThan(calls.findIndex((c) => c.url.endsWith('/stop')));
    });

    it('warns before the page is left with an answer typed and not yet saved', () => {
        const q = question();
        mockFetch({});
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        const quiet = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(quiet);
        expect(quiet.defaultPrevented).toBe(false);
        fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'Unsaved.' } });
        const leaving = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(leaving);
        expect(leaving.defaultPrevented).toBe(true);
    });
});

it('stopping keeps every answer and says why it stopped; a paused session resumes from Continue', async () => {
    const q = answered(question(), { text: 'Yes.' });
    mockFetch({ [`POST ${IAPI}/sess_1/stop`]: { json: { interview: interview({ questions: [q], status: 'STOPPED', stopReason: 'AUTHOR_STOPPED', roundStatus: 'CLOSED' }) } } });
    const { unmount } = mount({ kind: 'existing', interview: interview({ questions: [q] }) });
    fireEvent.click(screen.getByRole('button', { name: 'Stop interview' }));
    await waitFor(() => expect(document.getElementById('interview-stop-confirm')).not.toBeNull());
    fireEvent.click(document.getElementById('interview-stop-confirm')!);
    expect(await screen.findByTestId('stop-reason')).toHaveTextContent('You stopped this interview. Every answer you gave is kept.');
    expect(screen.getAllByText('Yes.').length).toBeGreaterThan(0);
    unmount();

    const calls: string[] = [];
    global.fetch = jest.fn(async (url: RequestInfo | URL) => {
        calls.push(String(url));
        return streamOf([{ type: 'committed', interview: interview({ questions: [question()], number: 2 }) }, { type: 'done' }]) as unknown as Response;
    }) as unknown as typeof fetch;
    mount({ kind: 'existing', interview: interview({ status: 'PAUSED', stopReason: 'KILL_SWITCH', roundStatus: 'CLOSED' }) });
    expect(screen.getByTestId('stop-reason')).toHaveTextContent('AI questions are switched off for now.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.getAllByTestId('question-card')).toHaveLength(1));
    expect(calls).toEqual([`${IAPI}/sess_1/rounds/stream`]);
});

it('a VALUE_FELL pause says the rest is minor, and asks: Go on sends goOn, Finish here offers to stop (Phase 4.4, D30)', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return streamOf([{ type: 'committed', interview: interview({ questions: [question()], number: 2 }) }, { type: 'done' }]) as unknown as Response;
    }) as unknown as typeof fetch;
    const { container, unmount } = mount({ kind: 'existing', interview: interview({ status: 'PAUSED', stopReason: 'VALUE_FELL', roundStatus: 'CLOSED' }) });
    expect(screen.getByTestId('stop-reason')).toHaveTextContent('The questions left are minor');
    const prompt = screen.getByRole('group', { name: 'The questions left are minor. Go on with them?' });
    // The pause offers its own two choices, not the ordinary Continue.
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(within(prompt).getByRole('button', { name: 'Finish here' }));
    await waitFor(() => expect(document.getElementById('interview-stop-confirm')).not.toBeNull());
    expect(calls).toEqual([]);
    unmount();

    mount({ kind: 'existing', interview: interview({ status: 'PAUSED', stopReason: 'VALUE_FELL', roundStatus: 'CLOSED' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Go on' }));
    await waitFor(() => expect(screen.getAllByTestId('question-card')).toHaveLength(1));
    expect(calls).toEqual([{ url: `${IAPI}/sess_1/rounds/stream`, body: { goOn: true } }]);
});

it('words the new stops (Phase 4.4)', () => {
    const { unmount } = mount({ kind: 'existing', interview: interview({ status: 'COMPLETED', stopReason: 'QUESTION_BUDGET', roundStatus: 'CLOSED' }) });
    expect(screen.getByTestId('stop-reason')).toHaveTextContent('This interview has asked the questions you chose.');
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    unmount();
    mount({ kind: 'existing', interview: interview({ status: 'COMPLETED', stopReason: 'SESSION_LIMIT', roundStatus: 'CLOSED' }) });
    expect(screen.getByTestId('stop-reason')).toHaveTextContent('This interview holds as many questions as one interview can.');
});

it('a panel round groups by who asked, and code-worded questions are their own group, never "the craft guidance" (Phase 4.4)', () => {
    mockFetch({});
    const asked = question({ personaKey: 'socratic', personaName: 'Socratic' });
    const other = question({ personaKey: 'gentle-mentor', personaName: 'Gentle Mentor', text: 'What does Aurel fear?' });
    const followUp = question({ origin: 'GENERATOR', generator: 'LADDER', angle: 'WHY', text: 'Where does Aurel’s want come from, and what makes it matter so much?' });
    mount({ kind: 'existing', interview: interview({ questions: [asked, followUp, other] }) });
    const groups = screen.getAllByTestId('persona-group');
    expect(groups.map((g) => g.getAttribute('data-persona'))).toEqual(['socratic', null, 'gentle-mentor']);
    expect(within(groups[1]).getByRole('heading')).toHaveTextContent('Follow-ups and checks drawn from your bible and sources');
    expect(within(groups[1]).getByText('Where does Aurel’s want come from, and what makes it matter so much?')).toBeInTheDocument();
    expect(screen.queryByText('From the craft guidance')).toBeNull();
});

it('a series source’s question is marked as a series fact, an own source’s is not (owner decision 2026-11-26, B)', async () => {
    mockFetch({});
    const series = question({ origin: 'GENERATOR', generator: 'SOURCES', angle: 'SERIES', kind: 'EITHER_OR', options: ['Yes, it is canon', 'No, it is not'], storyFactId: 'f_1', text: 'Your series source “book-one.txt” says “Mara wants the sea.”. Is that canon for every book in the series?' });
    const own = question({ origin: 'GENERATOR', generator: 'SOURCES', angle: null, kind: 'EITHER_OR', options: ['Yes, it is canon', 'No, it is not'], storyFactId: 'f_2', text: 'Your source “draft.txt” says “Mara keeps the lock.”. Is that canon?' });
    const { container } = mount({ kind: 'existing', interview: interview({ questions: [series, own] }) });
    const [first, second] = screen.getAllByTestId('question-card');
    expect(within(first).getByTestId('series-fact')).toHaveTextContent('Series fact');
    expect(within(second).queryByTestId('series-fact')).toBeNull();
    expect(within(second).getByTestId('generator-badge')).toHaveTextContent('From your sources');
    expect(await axe(container)).toHaveNoViolations();
});

it('a series source question withheld from a reader says so in place of its text (D46 answer 12)', async () => {
    mockFetch({});
    const withheld = answered(question({ origin: 'GENERATOR', generator: 'SOURCES', angle: 'SERIES', kind: 'EITHER_OR', options: ['Yes, it is canon', 'No, it is not'], storyFactId: null, text: '', seriesSourceWithheld: true }), { choice: 'Yes, it is canon' });
    const { container } = mount({ kind: 'existing', interview: interview({ questions: [withheld] }) }, { canEdit: false });
    const card = screen.getByTestId('question-card');
    expect(within(card).getByTestId('series-source-withheld')).toHaveTextContent('The series library is not shared with you, so its wording is not shown.');
    expect(within(card).getByTestId('series-fact')).toHaveTextContent('Series fact');
    // The card is still named by its question line, now the withheld sentence.
    expect(card.getAttribute('aria-labelledby')).toBe(within(card).getByTestId('series-source-withheld').id);
    expect(await axe(container)).toHaveNoViolations();
});

it('a series source question reserved to full members is read-only for a co-author, its own source question is not (D46 answer 12)', async () => {
    mockFetch({});
    const reserved = question({ origin: 'GENERATOR', generator: 'SOURCES', angle: 'SERIES', kind: 'EITHER_OR', options: ['Yes, it is canon', 'No, it is not'], storyFactId: 'f_1', text: 'Your series source “book-one.txt” says “Mara wants the sea.”. Is that canon for every book in the series?', seriesFactReserved: true });
    const own = question({ origin: 'GENERATOR', generator: 'SOURCES', angle: null, kind: 'EITHER_OR', options: ['Yes, it is canon', 'No, it is not'], storyFactId: 'f_2', text: 'Your source “draft.txt” says “Mara keeps the lock.”. Is that canon?' });
    const { container } = mount({ kind: 'existing', interview: interview({ questions: [reserved, own] }) });
    const [first, second] = screen.getAllByTestId('question-card');
    // The co-author reads the question as asked, and is told why it cannot answer it: no option, skip or decide later.
    expect(within(first).getByText(/Your series source “book-one.txt”/)).toBeInTheDocument();
    expect(within(first).getByTestId('series-fact-reserved')).toHaveTextContent('a full member of the workspace answers it');
    expect(within(first).queryByRole('radio')).toBeNull();
    expect(within(first).queryByTestId('skip')).toBeNull();
    expect(within(first).queryByTestId('decide-later')).toBeNull();
    // A question about the book's own source is still the co-author's to answer.
    expect(within(second).queryByTestId('series-fact-reserved')).toBeNull();
    expect(within(second).getByTestId('skip')).toBeInTheDocument();
    expect(within(second).getAllByRole('radio')).toHaveLength(2);
    expect(await axe(container)).toHaveNoViolations();
});

it('an AWAITING_DECISIONS pause says why and offers Continue (owner decision 2026-11-26, A)', () => {
    mockFetch({});
    mount({ kind: 'existing', interview: interview({ status: 'PAUSED', stopReason: 'AWAITING_DECISIONS', roundStatus: 'CLOSED' }) });
    expect(screen.getByTestId('stop-reason')).toHaveTextContent('Accept or reject them on the review page, then continue.');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
});

it('a reader sees the interview as text: no answer control, no stop, no next round', async () => {
    mockFetch({});
    const { container } = mount({ kind: 'existing', interview: interview({ questions: [answered(question({ kind: 'CHOICE' }), { choice: 'To stay' })] }) }, { canEdit: false });
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop interview' })).toBeNull();
    expect(screen.queryByTestId('round-controls')).toBeNull();
    expect(screen.getByText('You can read this interview; only an editor can answer.')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
});

it('has no axe violations with a round open', async () => {
    mockFetch({});
    const { container } = mount({ kind: 'existing', interview: interview({ questions: [question({ kind: 'SCALE' }), question({ kind: 'OPEN' })] }) });
    expect(await axe(container)).toHaveNoViolations();
});

describe('the stream reducer (lifted from use-assistant-stream)', () => {
    it('replaces every draft with the committed round, and ignores an event it does not know', () => {
        let s = applyInterviewEvent(IDLE_STREAM, { type: 'draft', draftId: 'd1', question: { elementId: 'e', targetsFieldKeys: ['want'], mode: 'FRONTIER', kind: 'OPEN', text: 'x?', options: null, scaleLabels: null, personaKey: null, reviewRequired: false } });
        expect(s.drafts).toHaveLength(1);
        s = applyInterviewEvent(s, { type: 'committed', interview: interview() });
        expect(s.drafts).toEqual([]);
        expect(s.committed).not.toBeNull();
        expect(applyInterviewEvent(s, { type: 'novel' } as never)).toBe(s);
        expect(applyInterviewEvent(s, { type: 'refusal', reason: 'INTERVIEW_ENDED' })).toMatchObject({ refusal: 'INTERVIEW_ENDED' });
        expect(applyInterviewEvent(s, { type: 'done' })).toMatchObject({ phase: 'done' });
    });
});

describe('a round whose reconcile failed or was refused is named on the interview page (issue #39 item 6)', () => {
    const run = (status: string, roundNumber = 1) => ({ roundNumber, status, outcome: status === 'DONE' ? 'PROPOSED' : 'PROVIDER_FAILURE', attempts: 1, proposed: { ADD: 0, UPDATE: 0, REMOVE: 0, NEW_ELEMENT: 0 }, flagged: 0, noChange: 0, refused: {}, reviewRequired: false, refusalReason: null });

    it('when the page is read, with a link to the review page', () => {
        mockFetch({});
        mount({ kind: 'existing', interview: interview({ roundStatus: 'CLOSED' }) }, { reconcileAttention: [{ roundNumber: 1, outcome: 'PROVIDER_FAILURE', modelRefused: false }, { roundNumber: 3, outcome: 'TIMEOUT', modelRefused: false }] });
        const notice = screen.getByTestId('reconcile-attention');
        expect(notice).toHaveTextContent('The answers of rounds 1, 3 were not turned into proposed bible changes');
        expect(within(notice).getByRole('link', { name: 'Open the review page to run it again.' })).toHaveAttribute('href', `/w/${SLUG}/books/${BOOK.id}/interviews/sess_1/review`);
    });

    it('when finishing a round answers a FAILED run, and when stopping answers a REFUSED one', async () => {
        const q = answered(question(), { text: 'Yes.' });
        global.fetch = jest.fn(async (url: RequestInfo | URL) => {
            const u = String(url);
            if (u.endsWith('/rounds/1/close')) return { ok: true, status: 200, json: async () => ({ interview: interview({ questions: [q], roundStatus: 'CLOSED', status: 'COMPLETED', stopReason: 'FRONTIER_EMPTY' }), reconcile: run('FAILED') }) } as unknown as Response;
            return { ok: true, status: 200, json: async () => ({ interview: interview({ questions: [q], roundStatus: 'CLOSED' }) }) } as unknown as Response;
        }) as unknown as typeof fetch;
        const first = mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        expect(screen.queryByTestId('reconcile-attention')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Finish round' }));
        expect(await screen.findByTestId('reconcile-attention')).toHaveTextContent('The answers of round 1 were not turned into proposed bible changes');
        first.unmount();

        mockFetch({ [`POST ${IAPI}/sess_1/stop`]: { json: { interview: interview({ questions: [q], status: 'STOPPED', stopReason: 'AUTHOR_STOPPED', roundStatus: 'CLOSED' }), reconcile: [run('REFUSED', 2)] } } });
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        fireEvent.click(screen.getByRole('button', { name: 'Stop interview' }));
        await waitFor(() => expect(document.getElementById('interview-stop-confirm')).not.toBeNull());
        fireEvent.click(document.getElementById('interview-stop-confirm')!);
        expect(await screen.findByTestId('reconcile-attention')).toHaveTextContent('The answers of round 2 were not turned');
    });

    it('a TOKEN_BUDGET refusal is worded apart, with no offer to run it again (running it again cannot help)', async () => {
        mockFetch({});
        mount({ kind: 'existing', interview: interview({ roundStatus: 'CLOSED' }) }, { reconcileAttention: [{ roundNumber: 2, outcome: 'TOKEN_BUDGET', modelRefused: false }] });
        expect(screen.queryByTestId('reconcile-attention')).toBeNull();
        expect(screen.queryByRole('link', { name: 'Open the review page to run it again.' })).toBeNull();
        expect(screen.getByTestId('reconcile-budget-spent')).toHaveTextContent('The answers of round 2 were not turned into proposed bible changes: this interview has used its share of the AI budget, so running the step again cannot help.');
    });

    it('a stop whose reconcile was refused TOKEN_BUDGET is worded so, and another round’s failure keeps its own notice', async () => {
        const q = answered(question(), { text: 'Yes.' });
        const refused = { ...run('REFUSED', 2), outcome: 'TOKEN_BUDGET', refusalReason: 'TOKEN_BUDGET' };
        mockFetch({ [`POST ${IAPI}/sess_1/stop`]: { json: { interview: interview({ questions: [q], status: 'STOPPED', stopReason: 'AUTHOR_STOPPED', roundStatus: 'CLOSED' }), reconcile: [refused, run('FAILED', 1)] } } });
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        fireEvent.click(screen.getByRole('button', { name: 'Stop interview' }));
        await waitFor(() => expect(document.getElementById('interview-stop-confirm')).not.toBeNull());
        fireEvent.click(document.getElementById('interview-stop-confirm')!);
        expect(await screen.findByTestId('reconcile-budget-spent')).toHaveTextContent('The answers of round 2 were not turned');
        expect(screen.getByTestId('reconcile-attention')).toHaveTextContent('The answers of round 1 were not turned');
    });

    it('7.H-a: a round the model DECLINED says so plainly, with no offer to run it again (it would be declined, and charged, again)', async () => {
        mockFetch({});
        mount({ kind: 'existing', interview: interview({ roundStatus: 'CLOSED' }) }, { reconcileAttention: [{ roundNumber: 2, outcome: 'PROVIDER_FAILURE', modelRefused: true }, { roundNumber: 3, outcome: 'TIMEOUT', modelRefused: false }] });
        // (The test catalogue mock interpolates but does not select plurals; the round number and the sentence are what matter.)
        expect(screen.getByTestId('reconcile-model-refused')).toHaveTextContent('Round 2:');
        expect(screen.getByTestId('reconcile-model-refused')).toHaveTextContent('The AI declined to work with this content, so nothing was changed.');
        // Round 3 still invites a re-run; round 2 is not in that list.
        expect(screen.getByTestId('reconcile-attention')).toHaveTextContent('The answers of round 3 were not turned');
        expect(screen.getByTestId('reconcile-attention')).not.toHaveTextContent('round 2');
    });

    it('7.H-a: a finished round whose reconcile the model declined joins the declined notice, not the re-run one', async () => {
        const q = answered(question(), { text: 'Yes.' });
        global.fetch = jest.fn(async (url: RequestInfo | URL) => {
            const u = String(url);
            if (u.endsWith('/rounds/1/close')) return { ok: true, status: 200, json: async () => ({ interview: interview({ questions: [q], roundStatus: 'CLOSED', status: 'COMPLETED', stopReason: 'FRONTIER_EMPTY' }), reconcile: { ...run('FAILED'), modelRefused: true } }) } as unknown as Response;
            return { ok: true, status: 200, json: async () => ({ interview: interview({ questions: [q], roundStatus: 'CLOSED' }) }) } as unknown as Response;
        }) as unknown as typeof fetch;
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        fireEvent.click(screen.getByRole('button', { name: 'Finish round' }));
        expect(await screen.findByTestId('reconcile-model-refused')).toHaveTextContent('Round 1:');
        expect(screen.getByTestId('reconcile-model-refused')).toHaveTextContent('The AI declined');
        expect(screen.queryByTestId('reconcile-attention')).toBeNull();
    });

    it('a finished round whose reconcile answered nothing at all (null) is named as waiting', async () => {
        const q = answered(question(), { text: 'Yes.' });
        global.fetch = jest.fn(async (url: RequestInfo | URL) => {
            const u = String(url);
            if (u.endsWith('/rounds/1/close')) return { ok: true, status: 200, json: async () => ({ interview: interview({ questions: [q], roundStatus: 'CLOSED', status: 'COMPLETED', stopReason: 'FRONTIER_EMPTY' }), reconcile: null }) } as unknown as Response;
            return { ok: true, status: 200, json: async () => ({ interview: interview({ questions: [q], roundStatus: 'CLOSED' }) }) } as unknown as Response;
        }) as unknown as typeof fetch;
        mount({ kind: 'existing', interview: interview({ questions: [q] }) });
        expect(screen.queryByTestId('reconcile-attention')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Finish round' }));
        expect(await screen.findByTestId('reconcile-attention')).toHaveTextContent('The answers of round 1 were not turned into proposed bible changes');
    });

    it('a run that succeeded clears its round from the notice', async () => {
        const q = answered(question(), { text: 'Yes.' });
        global.fetch = jest.fn(async (url: RequestInfo | URL) => {
            const u = String(url);
            if (u.endsWith('/rounds/1/close')) return { ok: true, status: 200, json: async () => ({ interview: interview({ questions: [q], roundStatus: 'CLOSED', status: 'COMPLETED', stopReason: 'FRONTIER_EMPTY' }), reconcile: run('DONE') }) } as unknown as Response;
            return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
        }) as unknown as typeof fetch;
        mount({ kind: 'existing', interview: interview({ questions: [q] }) }, { reconcileAttention: [{ roundNumber: 1, outcome: 'PROVIDER_FAILURE', modelRefused: false }] });
        expect(screen.getByTestId('reconcile-attention')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Finish round' }));
        await waitFor(() => expect(screen.queryByTestId('reconcile-attention')).toBeNull());
    });
});
