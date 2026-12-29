/**
 * THE ENGINE PAGE (Phase 13.2, D77), rendered: what the author reads before a yes, what the page says of a change that
 * was not confirmed or that nobody knows about, and what it never offers. Every code is worded; every text of a tool is
 * drawn with its direction-changing characters as codes; axe.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/game_1/engine',
    useSearchParams: () => new URLSearchParams(),
}));

import { ROWS_SHOWN } from '@/components/engine/CallCard';
import { ENGINE_POLL_MS, EnginePage, type EngineInitial, type EnginePageProps } from '@/components/engine/EnginePage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { GameProjectView, RunView, ToolCallView } from '@/lib/tools/api-client';
import { ADAPTER_ERRORS, TOOLS, UNKNOWN_REASONS, type Change } from '@/lib/tools/contract';
import { EFFECT_IDS } from '@/lib/tools/effects';
import { FAKE_CATALOGUE } from '@/lib/tools/fake';
import { CALL_STATUSES, CALLS_SPENT, ENGINE_NOT_CHECKED, ENGINE_REFUSALS, LINK_STATES, RUN_STATUSES, RUN_STOP_REASONS } from '@/lib/tools/run-vocabulary';
import { shownText } from '@/lib/tools/shown-text';
import { VERSION_CONTROL_KINDS } from '@/lib/tools/vcs/detect';
import { GIT_FAILURES } from '@/lib/tools/vcs/git';
import { READ_ONLY_REASONS } from '@/lib/tools/vcs/perforce';
import { UNFINISHED } from '@/lib/tools/vcs/read';
import { mockFetch } from '../helpers/bible-ui';
import messages from '../../messages/game/en.json';

const GAME = { id: 'game_1', title: 'The Drowned Tower' };
const API = '/api/w/ada/books/game_1/engine';
const HASH = { command: 'a'.repeat(64), state: 'b'.repeat(64) };

const project = (over: Partial<GameProjectView> = {}): GameProjectView => ({
    id: 'link_1', tool: 'BLENDER', rootPath: '/home/ada/Tower', state: 'LINKED', engineVersion: '0.0.0-fake', looked: true,
    program: { executable: '/opt/blender 4/blender', toolVersion: '4.5.1', state: 'READY' },
    filesAllowed: false, bibleAllowed: false, bibleWrittenAt: null, filesTrusted: false, versionControl: null, createdAt: '2026-12-29T10:00:00.000Z', liveRun: null, unsettled: null, ...over,
});
const change = (op: Change['op'], where: string, over: Partial<Change> = {}): Change => ({ op, inkId: 'ink-1' as Change['inkId'], where, fields: [], editedByHand: false, ...over });
const call = (over: Partial<ToolCallView> = {}): ToolCallView => ({
    id: 'call_2', position: 2, commandId: 'fake.build', commandVersion: 1, effects: ['BUILD'], status: 'PROPOSED', errorCode: null, verdict: null, done: false, needsLooking: false, detailLeftOut: false,
    args: { tests: 3 } as never, dryRun: { stateSha256: HASH.state as never, effects: ['BUILD'], changes: [], writes: [], truncated: false }, result: null,
    commandSha256: HASH.command, stateSha256: HASH.state, checkpointId: null, approval: null, createdAt: '2026-12-29T10:01:00.000Z', settledAt: null, ...over,
});
const run = (over: Partial<RunView> = {}): RunView => ({
    id: 'run_1', projectLinkId: 'link_1', status: 'WAITING_APPROVAL', stopReason: null, createdAt: '2026-12-29T10:00:00.000Z', finishedAt: null, goal: null, buildAllowed: false, calls: [call()], callsTruncated: false, ...over,
});
function initialOf(r: RunView | null, projects: GameProjectView[] = [project(r && ['WAITING_APPROVAL', 'QUEUED', 'RUNNING'].includes(r.status) ? { liveRun: { id: r.id, status: r.status } } : {})]): EngineInitial {
    return { projects: { projects, truncated: false }, runs: { runs: r ? [r] : [], truncated: false }, run: r };
}
/** What the server answers from now on. */
function serve(now: EngineInitial, more: Parameters<typeof mockFetch>[0] = {}) {
    return mockFetch({
        [`GET ${API}/projects`]: () => ({ json: now.projects }),
        [`GET ${API}/runs`]: () => ({ json: now.runs }),
        ...(now.run ? { [`GET ${API}/runs/${now.run.id}`]: () => ({ json: { run: now.run } }) } : {}),
        ...more,
    });
}
const open = (initial: EngineInitial | null, over: Partial<EnginePageProps> = {}) =>
    render(
        <KeyboardShortcutProvider>
            <EnginePage workspaceSlug="ada" book={GAME} initial={initial} canRun limitedProtection={false} {...over} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const posted = (requests: Array<{ method: string; url: string; body?: unknown }>) => requests.filter((r) => r.method !== 'GET');

it('a plan shows what is new, changed and removed, every file, what cannot be undone and the command, and has no axe violation', async () => {
    const files = Array.from({ length: ROWS_SHOWN + 5 }, (_, i) => `Assets/part ${i}.fbx`);
    const { container } = open(
        initialOf(
            run({
                calls: [
                    call({
                        commandId: 'fake.place',
                        effects: ['WRITE_SCENE', 'DESTROY'],
                        dryRun: {
                            stateSha256: HASH.state as never, effects: ['WRITE_SCENE', 'DESTROY'], truncated: false,
                            changes: [change('CREATE', 'Gate'), change('UPDATE', 'Bridge', { fields: ['at', 'name'], editedByHand: true }), change('REMOVE', 'Old wall')],
                            writes: files as never,
                        },
                    }),
                ],
            }),
        ),
    );
    const card = screen.getByTestId('engine-call-2');
    const list = (title: string) => within(within(card).getByRole('list', { name: title })).getAllByRole('listitem').map((li) => li.textContent);
    expect(list('New: 1')).toEqual(['Gate']);
    expect(list('Changed: 1')).toEqual(['Bridge: at, name (changed by hand since)']);
    expect(list('Removed: 1')).toEqual(['Old wall']);
    expect(list('What this is allowed to do')).toEqual(['Change the open scene', 'Remove or replace things']);
    expect(list('What cannot be undone')).toEqual([messages.engine.call.undo.DESTROY]);
    expect(list(`Files it writes: ${files.length}`)).toHaveLength(ROWS_SHOWN);
    fireEvent.click(within(card).getByRole('button', { name: `Show all ${files.length}` }));
    expect(list(`Files it writes: ${files.length}`)).toEqual(files);
    expect(within(card).getByText(/"tests": 3/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
});

it('a name that turns the line around is drawn with codes, in a path, a plan and a goal', () => {
    const turned = 'gate\u202Egnp.exe';
    const drawn = 'gate[U+202E]gnp.exe';
    open(initialOf(run({ goal: turned, calls: [call({ dryRun: { stateSha256: HASH.state as never, effects: ['WRITE_FILE'], changes: [change('CREATE', turned)], writes: [turned] as never, truncated: false }, args: { name: turned } as never })] }), [project({ rootPath: `/home/${turned}` })]));
    expect(document.body.textContent).not.toContain('\u202E');
    expect(document.body.textContent!.split(drawn).length - 1).toBe(5);
    expect(shownText('a\u200Bb\u2066c\uFEFF\u061C')).toBe('a[U+200B]b[U+2066]c[U+FEFF][U+061C]');
    // Letters of a script that joins, an emoji made of two, a line break: as they are.
    for (const kept of ['نمی\u200Cخواهم', '👩\u200D🚀', 'a\n\tb', 'Zoë']) expect(shownText(kept)).toBe(kept);
});

describe('the decision', () => {
    it('Approve is neither first nor primary nor focused, and there is no "always"', () => {
        open(initialOf(run()));
        const [refuse, approve] = [button('Refuse'), button('Approve')];
        expect(refuse.compareDocumentPosition(approve) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(approve.className).toBe(refuse.className);
        expect(approve).not.toHaveFocus();
        expect(approve.closest('form')).toBeNull();
        expect(document.body.textContent).not.toMatch(/always/i);
        // The one lasting yes is for later builds of this run, and starts empty.
        expect(screen.getByRole('checkbox', { name: /later build of this run/ })).not.toBeChecked();
    });

    it('a yes names the plan that was shown, and the page says what comes next', async () => {
        const after = run({ status: 'QUEUED', calls: [call({ status: 'APPROVED' })] });
        const now = initialOf(run());
        const { requests } = serve(now, { [`POST ${API}/runs/run_1/calls/call_2/decision`]: () => { Object.assign(now, initialOf(after)); return { json: { run: after } }; } });
        open(initialOf(run()));
        fireEvent.click(screen.getByRole('checkbox', { name: /later build of this run/ }));
        await act(async () => fireEvent.click(button('Approve')));
        expect(posted(requests)).toEqual([{ method: 'POST', url: `${API}/runs/run_1/calls/call_2/decision`, body: { decision: 'APPROVED', commandSha256: HASH.command, stateSha256: HASH.state, forRun: true } }]);
        await waitFor(() => expect(screen.getByTestId('engine-run-status')).toHaveTextContent('Waiting to start'));
        expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Waiting to start');
        expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
        expect(screen.getByText(/It lapses if it is not used within 15 minutes/)).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('heading', { name: /^Run of/ })).toHaveFocus());
    });

    it('a plan that changed since is said so, and the new one is shown', async () => {
        const next = run({ calls: [call({ status: 'REFUSED', errorCode: 'STATE_CHANGED' }), call({ id: 'call_3', position: 3 })] });
        serve(initialOf(next), { [`POST ${API}/runs/run_1/calls/call_2/decision`]: { status: 409, json: { error: { details: { reason: 'PLAN_CHANGED' } } } } });
        open(initialOf(run()));
        await act(async () => fireEvent.click(button('Approve')));
        expect(await screen.findByText('The plan has changed since it was shown. Read it again.')).toBeInTheDocument();
        expect(within(screen.getByTestId('engine-call-2')).getByTestId('engine-call-status')).toHaveTextContent('Not sent');
        expect(within(screen.getByTestId('engine-call-3')).getByRole('button', { name: 'Approve' })).toBeEnabled();
    });

    it('a change alone cannot be allowed for the run, and one too large to show cannot be approved', () => {
        open(initialOf(run({ calls: [call({ effects: ['WRITE_SCENE'] }), call({ id: 'call_3', position: 3, detailLeftOut: true, args: null, dryRun: null, commandSha256: null })] })));
        expect(screen.queryByRole('checkbox', { name: /later build/ })).toBeNull();
        const large = screen.getByTestId('engine-call-3');
        expect(within(large).queryByRole('button')).toBeNull();
        expect(within(large).getByText(/too large to show/)).toBeInTheDocument();
    });
});

describe('what became of it', () => {
    it.each([
        ['read back as planned', { status: 'EXECUTED', verdict: 'MATCHED', done: true }, 'Done, and read back'],
        ['not as planned', { status: 'EXECUTED', verdict: 'MISMATCHED' }, 'The tool says it did this. We could not confirm it.'],
        ['nothing could be checked', { status: 'EXECUTED', verdict: 'NOT_ASSESSED' }, 'The tool says it did this. We could not confirm it.'],
        ['a look', { commandId: 'project.check', effects: ['READ'], status: 'EXECUTED', dryRun: null }, 'Looked'],
        ['nobody knows', { status: 'UNKNOWN', needsLooking: true }, 'Unknown'],
        ['nothing changed', { status: 'FAILED', errorCode: 'BUSY' }, 'Failed: nothing changed'],
    ] as Array<[string, Partial<ToolCallView>, string]>)('%s', (_what, over, says) => {
        open(initialOf(run({ status: 'STOPPED', stopReason: 'CALL_FAILED', calls: [call(over)] })));
        const status = screen.getByTestId('engine-call-status');
        expect(status).toHaveTextContent(says);
        if (says !== 'Done, and read back') expect(document.body.textContent).not.toContain('Done');
    });

    it('a read-back that found something else lists it, and an order in the tool’s words is called text', () => {
        open(initialOf(run({ status: 'STOPPED', stopReason: 'READ_BACK_FAILED', calls: [call({ status: 'EXECUTED', verdict: 'MISMATCHED', result: { said: {}, readBack: { checked: 2, expected: 3, differences: [change('UPDATE', 'Gate', { fields: ['at'] })] }, injectionRules: ['x'] } })] })));
        expect(screen.getByText('2 of 3 things were checked.')).toBeInTheDocument();
        expect(within(screen.getByRole('list', { name: 'Not as planned' })).getByRole('listitem')).toHaveTextContent('Gate: at');
        expect(screen.getByText(/They are treated as text/)).toBeInTheDocument();
    });

    it.each([[null], ['words'], [{ readBack: 'words', injectionRules: 'words' }], [{ readBack: { checked: 1, expected: 1, differences: [null, 3, { where: 5, fields: 'x' }] } }]])('an answer of another shape (%j) breaks nothing', (result) => {
        open(initialOf(run({ status: 'STOPPED', stopReason: 'READ_BACK_FAILED', calls: [call({ status: 'EXECUTED', verdict: 'MISMATCHED', result })] })));
        expect(screen.getByTestId('engine-call-status')).toHaveTextContent('We could not confirm it');
    });

    it('nobody knows: it can be read back, which is said while it lasts, or settled by the author after a question', async () => {
        const lost = run({ status: 'STOPPED', stopReason: 'CALL_UNKNOWN', calls: [call({ status: 'UNKNOWN', errorCode: 'CONNECTION_LOST', needsLooking: true })] });
        const closed = { ...lost, calls: [{ ...lost.calls[0], needsLooking: false, settledAt: '2026-12-29T11:00:00.000Z' }] };
        const now = initialOf(lost, [project({ unsettled: { runId: 'run_1', callId: 'call_2' } })]);
        const { requests } = serve(now, {
            [`POST ${API}/runs/run_1/calls/call_2/check`]: { status: 202, json: { sent: true } },
            [`POST ${API}/runs/run_1/calls/call_2/close`]: () => { Object.assign(now, initialOf(closed)); return { json: { run: closed } }; },
        });
        open(now);
        expect(screen.getByText('The connection to the tool was lost.')).toBeInTheDocument();
        await act(async () => fireEvent.click(button('Check what happened')));
        expect(screen.getByText('Reading the project back.')).toBeInTheDocument();
        expect(button('Check what happened')).toBeDisabled();
        fireEvent.click(button('I have looked'));
        const dialog = await screen.findByRole('dialog');
        expect(dialog).toHaveTextContent('It stays marked as unknown');
        await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'I have looked' })));
        expect(posted(requests).map((r) => r.url)).toEqual([`${API}/runs/run_1/calls/call_2/check`, `${API}/runs/run_1/calls/call_2/close`]);
        expect(screen.getByText('You looked at it yourself.')).toBeInTheDocument();
        expect(screen.getByTestId('engine-call-status')).toHaveTextContent('Unknown');
    });
});

describe('the folders', () => {
    it('one is linked by its path; a refusal is worded and what was typed stays', async () => {
        const now = initialOf(null, []);
        let answer: { status: number; json: unknown } = { status: 400, json: { error: { details: { reason: 'PATH_INVALID', problem: 'NETWORK_PATH' } } } };
        const { requests } = serve(now, { [`POST ${API}/projects`]: () => answer });
        open(now);
        expect(screen.getByText('No folder is linked yet.')).toBeInTheDocument();
        expect(button('Link this folder')).toBeDisabled();
        const path = screen.getByRole('textbox', { name: /Folder of the project/ });
        fireEvent.click(screen.getByRole('radio', { name: 'Unity' }));
        fireEvent.change(path, { target: { value: '//server/Tower' } });
        await act(async () => fireEvent.click(button('Link this folder')));
        expect(await screen.findByText('A folder on another computer cannot be linked.')).toBeInTheDocument();
        expect(path).toHaveValue('//server/Tower');
        answer = { status: 201, json: { project: project({ looked: false }) } };
        now.projects = { projects: [project({ looked: false, program: null })], truncated: false };
        await act(async () => fireEvent.click(button('Link this folder')));
        expect(path).toHaveValue('');
        expect(posted(requests).map((r) => r.body)).toEqual(Array(2).fill({ tool: 'UNITY', rootPath: '//server/Tower' }));
        expect(within(screen.getByTestId('engine-project')).getByText('Waiting for the first look')).toBeInTheDocument();
    });

    it('the program is shown in full, and both questions are no until they are answered', async () => {
        const now = initialOf(null, [project()]);
        const { requests } = serve(now, { [`PUT ${API}/projects/link_1/folder`]: { status: 202, json: { sent: true } } });
        const { container } = open(now);
        expect(screen.getByText('/opt/blender 4/blender, version 4.5.1')).toBeInTheDocument();
        const [names, bible] = [screen.getByRole('checkbox', { name: 'The files that name things' }), screen.getByRole('checkbox', { name: 'The bible, a file for each entry' })];
        expect([names, bible].map((c) => (c as HTMLButtonElement).getAttribute('aria-checked'))).toEqual(['false', 'false']);
        expect(names).toHaveAccessibleDescription(/public repository, everyone can read/);
        expect(bible).toBeDisabled();
        expect(screen.queryByRole('button', { name: 'Write the bible now' })).toBeNull();
        expect(await axe(container)).toHaveNoViolations();
        now.projects = { projects: [project({ filesAllowed: true, bibleAllowed: true })], truncated: false };
        await act(async () => fireEvent.click(names));
        expect(posted(requests)).toEqual([{ method: 'PUT', url: `${API}/projects/link_1/folder`, body: { filesAllowed: true, bibleAllowed: false } }]);
        expect(button('Write the bible now')).toBeEnabled();
        // The first no takes the second with it.
        await act(async () => fireEvent.click(screen.getByRole('checkbox', { name: 'The files that name things' })));
        expect(posted(requests)[1].body).toEqual({ filesAllowed: false, bibleAllowed: false });
    });

    it('trusting its files keeps the two answers as they are', async () => {
        const now = initialOf(null, [project({ filesAllowed: true, versionControl: { kind: 'GIT', perforce: false, git: { state: 'NOT_TRUSTED' }, readAt: '2026-12-30T10:00:00.000Z' } })]);
        const { requests } = serve(now, { [`PUT ${API}/projects/link_1/folder`]: { status: 202, json: { sent: true } } });
        open(now);
        await act(async () => fireEvent.click(screen.getByRole('checkbox', { name: 'I trust the files of this project' })));
        expect(posted(requests)[0].body).toEqual({ filesAllowed: true, bibleAllowed: false, filesTrusted: true });
    });

    it('while a run on it is not over nothing else is offered but that run', () => {
        open(initialOf(run()));
        const card = within(screen.getByTestId('engine-project'));
        for (const name of ['Start a trial run', 'Look again', 'Let go']) expect(card.getByRole('button', { name })).toBeDisabled();
        for (const box of card.getAllByRole('checkbox')) expect(box).toBeDisabled();
        expect(card.getByRole('button', { name: 'Show that run' })).toBeEnabled();
    });
});

it('it asks how things stand while something is under way, and stops when nothing is', async () => {
    jest.useFakeTimers();
    try {
        const working = run({ status: 'RUNNING', calls: [] });
        const now = initialOf(working);
        const { fn } = serve(now);
        open(now);
        await act(async () => jest.advanceTimersByTimeAsync(ENGINE_POLL_MS));
        expect(fn).toHaveBeenCalledTimes(3);
        // One look that fails is not the last.
        global.fetch = jest.fn(async () => Promise.reject(new Error('offline'))) as never;
        await act(async () => jest.advanceTimersByTimeAsync(ENGINE_POLL_MS));
        const done = run({ status: 'DONE', calls: [] });
        const { fn: later } = serve(initialOf(done));
        await act(async () => jest.advanceTimersByTimeAsync(ENGINE_POLL_MS));
        expect(screen.getByTestId('engine-run-status')).toHaveTextContent('Done');
        expect(later).toHaveBeenCalledTimes(3);
        await act(async () => jest.advanceTimersByTimeAsync(ENGINE_POLL_MS * 30));
        expect(later).toHaveBeenCalledTimes(3);
    } finally {
        jest.useRealTimers();
    }
});

it('a viewer without the permission gets a sentence and nothing of the computer; a read-only game starts nothing', () => {
    const { unmount } = open(null);
    expect(document.getElementById('engine-not-permitted')).toHaveTextContent('Only the game’s owner');
    expect(screen.queryByRole('button', { name: 'Link this folder' })).toBeNull();
    unmount();
    open(initialOf(null), { canRun: false, limitedProtection: true });
    expect(document.getElementById('engine-read-only')).toBeInTheDocument();
    expect(document.getElementById('engine-limited-protection')).toHaveTextContent('Limited protection');
    expect(button('Start a trial run')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Link this folder' })).toBeNull();
});

it('every code there is has its words', () => {
    const e = messages.engine;
    const need: Array<[string, readonly string[], object]> = [
        ['tools', TOOLS, e.projects.tools],
        ['link states', LINK_STATES, e.projects.states],
        ['run statuses', RUN_STATUSES, e.runs.statuses],
        ['stop reasons', RUN_STOP_REASONS, e.runs.stopReasons],
        ['call statuses', CALL_STATUSES, e.call.statuses],
        ['effects', EFFECT_IDS, e.call.effects],
        ['commands', /* the shipped commands are in it */ Object.keys(FAKE_CATALOGUE).map((id) => id.split('.').join('_')), e.call.commands],
        ['refusals', ENGINE_REFUSALS, e.refusals],
        ['errors', [...Object.keys(ADAPTER_ERRORS), ...UNKNOWN_REASONS, ENGINE_NOT_CHECKED, CALLS_SPENT, 'APPROVAL_REFUSED', 'APPROVAL_EXPIRED', 'APPROVAL_USED', 'PLAN_CHANGED', ...READ_ONLY_REASONS], e.errors],
        ['version control', VERSION_CONTROL_KINDS, e.projects.versionControl.kinds],
        ['why Git was not read', [...GIT_FAILURES, 'PROJECT_NOT_READ'], e.projects.versionControl.failed],
        ['what is not finished', UNFINISHED, e.projects.versionControl.unfinished],
    ];
    for (const [what, codes, words] of need) expect([what, codes.filter((c) => !Object.hasOwn(words, c))]).toEqual([what, []]);
});
