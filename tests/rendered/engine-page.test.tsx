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
import type { CheckpointView, GameProjectView, RunView, ToolCallView } from '@/lib/tools/api-client';
import { REFUSED_BY_HOST, REFUSED_WHYS, refusedBy, type RollbackDid, type RollbackShown } from '@/lib/tools/checkpoint-view';
import type { OtherUndo } from '@/lib/tools/checkpoint/others';
import type { CheckpointState } from '@/lib/tools/checkpoint/store';
import { ADAPTER_ERRORS, TOOLS, UNKNOWN_REASONS, type Change } from '@/lib/tools/contract';
import { EFFECT_IDS } from '@/lib/tools/effects';
import { FAKE_CATALOGUE } from '@/lib/tools/fake';
import { CALL_STATUSES, CALLS_SPENT, ENGINE_NOT_CHECKED, ENGINE_REFUSALS, LINK_STATES, ROLLBACK_STATES, RUN_STATUSES, RUN_STOP_REASONS } from '@/lib/tools/run-vocabulary';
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
    filesAllowed: false, bibleAllowed: false, bibleWrittenAt: null, createdAt: '2026-12-29T10:00:00.000Z', liveRun: null, unsettled: null, checkpointRoot: null, filesTrusted: false, versionControl: null, rollback: null, ...over,
});
const change = (op: Change['op'], where: string, over: Partial<Change> = {}): Change => ({ op, inkId: 'ink-1' as Change['inkId'], where, fields: [], editedByHand: false, ...over });
const call = (over: Partial<ToolCallView> = {}): ToolCallView => ({
    id: 'call_2', position: 2, commandId: 'fake.build', commandVersion: 1, effects: ['BUILD'], status: 'PROPOSED', errorCode: null, verdict: null, done: false, needsLooking: false, detailLeftOut: false,
    args: { tests: 3 } as never, dryRun: { stateSha256: HASH.state as never, effects: ['BUILD'], changes: [], writes: [], truncated: false }, result: null,
    commandSha256: HASH.command, stateSha256: HASH.state, checkpointId: null, checkpoint: null, approval: null, createdAt: '2026-12-29T10:01:00.000Z', settledAt: null, ...over,
});
const run = (over: Partial<RunView> = {}): RunView => ({
    id: 'run_1', projectLinkId: 'link_1', status: 'WAITING_APPROVAL', stopReason: null, createdAt: '2026-12-29T10:00:00.000Z', finishedAt: null, goal: null, buildAllowed: false, calls: [call()], callsTruncated: false, checkpoints: [], checkpointsTruncated: false, ...over,
});
const NONE = { names: [], more: 0 };
const copy = (over: Partial<CheckpointView> = {}): CheckpointView => ({
    id: 'copy_1', kind: 'BATCH', state: 'READY', why: null, files: 12, bytes: 3_400_000, inGit: false, createdAt: '2026-12-29T10:02:00.000Z',
    seen: { changes: [], more: 0, changed: 0, undeclared: 0 }, offered: true, rollback: null, ...over,
});
const shown = (over: Partial<RollbackShown> = {}): RollbackShown => ({
    items: [], more: 0, conflicts: 0, blocked: NONE, leftKnown: true, files: 13, bytes: 3_500_000, fits: true, otherUndo: [], sha256: 'c'.repeat(64), again: false, ...over,
});
const did = (over: Partial<RollbackDid> = {}): RollbackDid => ({
    restored: 2, takenAway: NONE, keptMine: NONE, shared: NONE, differs: NONE, quarantine: null, editorAsked: true, reloadFailed: null, cutOff: false, ...over,
});
/** A run that is over, with one copy. */
const over = (c: Partial<CheckpointView>, more: Partial<RunView> = {}) =>
    run({ status: 'DONE', calls: [call({ commandId: 'fake.write', effects: ['WRITE_FILE'], status: 'EXECUTED', verdict: 'MATCHED', done: true, checkpointId: 'copy_1' })], checkpoints: [copy(c)], ...more });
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
        expect(screen.getByText(/It lapses if it is not used within 60 minutes/)).toBeInTheDocument();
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

describe('the copy that is kept first', () => {
    it('its size is asked with the plan, and the yes names it', async () => {
        const plan = run({ calls: [call({ commandId: 'fake.write', effects: ['WRITE_FILE'], checkpoint: { files: 1200, bytes: 2_500_000_000, atMost: 2_750_000_000 } })] });
        const { requests } = serve(initialOf(plan), { [`POST ${API}/runs/run_1/calls/call_2/decision`]: { json: { run: plan } } });
        open(initialOf(plan));
        expect(screen.getByText('A copy of the project is kept first: 2.5 GB in all, files: 1,200. Approving allows a copy of up to 2.8 GB.')).toBeInTheDocument();
        await act(async () => fireEvent.click(button('Approve')));
        expect(posted(requests)[0].body).toMatchObject({ decision: 'APPROVED', checkpointBytes: 2_500_000_000 });
    });

    it('no room for it: both sizes, and nothing about it having been sent', () => {
        const checkpoint = refusedBy('CHECKPOINT_NO_SPACE', 'NO_SPACE', [], { neededBytes: 9_000_000_000, freeBytes: 1_200_000_000, disk: 'STORE' });
        open(initialOf(run({ status: 'STOPPED', stopReason: 'CALL_FAILED', calls: [call({ status: 'REFUSED', errorCode: 'CHECKPOINT_NO_SPACE', result: { checkpoint } })] })));
        expect(screen.getByText('It needs 9 GB, and 1.2 GB is free on the disk of the copies.')).toBeInTheDocument();
        expect(screen.getByTestId('engine-call-status')).toHaveTextContent('Not sent');
    });

    it('files that could not be read are named, and how many more there were', () => {
        const checkpoint = { ...refusedBy('CHECKPOINT_REQUIRED', 'UNREADABLE', ['Assets/\u202Ea.fbx']), files: { names: ['Assets/\u202Ea.fbx'], more: 2 } };
        open(initialOf(run({ status: 'STOPPED', stopReason: 'CALL_FAILED', calls: [call({ status: 'REFUSED', errorCode: 'CHECKPOINT_REQUIRED', result: { checkpoint } })] })));
        expect(screen.getByText('Some files could not be read.')).toBeInTheDocument();
        expect(within(screen.getByRole('list', { name: 'Files: 3' })).getByRole('listitem')).toHaveTextContent('Assets/[U+202E]a.fbx');
        expect(screen.getByText('Not listed here: 2 more.')).toBeInTheDocument();
    });
});

describe('going back', () => {
    const change = (path: string, declared: boolean) => ({ path, did: 'CHANGED' as const, declared });
    const item = (path: string, over: Partial<RollbackShown['items'][number]> = {}) => ({ path, does: 'PUT_BACK' as const, conflict: false, declared: true, shared: false, ...over });
    const list = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('listitem').map((li) => li.textContent);
    const at = (state: 'SHOWN' | 'DONE' | 'REFUSED' | 'RUNNING' | 'UNFINISHED', note: object = {}) => ({ state, ...note });

    it('what changed and was not planned is listed by name, first, and nobody is named for it', () => {
        open(initialOf(over({ seen: { changes: [change('Assets/other.txt', false), change('trial.txt', true)], more: 0, changed: 2, undeclared: 1 } }, { status: 'STOPPED', stopReason: 'UNDECLARED_WRITE' })));
        expect(screen.getByText(messages.engine.runs.stopReasons.UNDECLARED_WRITE)).toBeInTheDocument();
        expect(list('Changed during this step, and not in its plan: 1')).toEqual(['Assets/other.txt (changed)']);
        expect(list('Changed as planned: 1')).toEqual(['trial.txt (changed)']);
        expect(screen.getByText(/Nobody can tell which/)).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Before step 2' })).toBeInTheDocument();
        expect(button('See what going back would do')).toBeEnabled();
    });

    it('nobody could look: it says so, never that nothing changed', () => {
        open(initialOf(over({ seen: null })));
        expect(screen.getByText(/what changed is not known/)).toBeInTheDocument();
        expect(screen.queryByText(/Nothing in the project changed/)).toBeNull();
    });

    it('a step that was never sent offers no way back, and says that what changed is not from it', () => {
        open(initialOf(over({ offered: false, seen: { changes: [change('trial.txt', true)], more: 0, changed: 1, undeclared: 0, sent: false } })));
        expect(screen.getByText(/never sent to the tool, so there is nothing of it to take back/)).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/Changed as planned|See what going back would do/);
    });

    it('it is looked at first, which changes nothing, and is followed until it is shown', async () => {
        jest.useFakeTimers();
        try {
            const asked = over({ rollback: { state: 'ASKED' } });
            const now = initialOf(asked);
            const { requests } = serve(now, { [`POST ${API}/runs/run_1/rollback`]: { status: 202, json: { run: asked } } });
            open(initialOf(over({})));
            await act(async () => fireEvent.click(button('See what going back would do')));
            await act(async () => jest.advanceTimersByTimeAsync(1));
            expect(posted(requests)).toEqual([{ method: 'POST', url: `${API}/runs/run_1/rollback`, body: { do: 'LOOK', checkpointId: 'copy_1' } }]);
            expect(screen.getByText(/Looking at the project. Nothing is changed./)).toBeInTheDocument();
            expect(screen.getByRole('heading', { name: 'Before step 2' })).toHaveFocus();
            Object.assign(now, initialOf(over({ rollback: at('SHOWN', { shown: shown({ items: [item('trial.txt')] }) }) })));
            await act(async () => jest.advanceTimersByTimeAsync(ENGINE_POLL_MS));
            expect(list('Comes back as it was: 1')).toEqual(['trial.txt']);
        } finally {
            jest.useRealTimers();
        }
    });

    it('every file that is not as the step left it needs an answer, and the yes names what was shown', async () => {
        const plan = over({
            rollback: at('SHOWN', {
                shown: shown({
                    items: [item('mine.txt', { conflict: true }), item('new.txt', { conflict: true, does: 'TAKE_AWAY' }), item('old.txt'), item('made.txt', { does: 'TAKE_AWAY' })],
                    conflicts: 2, otherUndo: ['UNITY_ASSISTANT'],
                }),
            }),
        });
        const { requests } = serve(initialOf(plan), { [`POST ${API}/runs/run_1/rollback`]: { status: 202, json: { run: plan } } });
        const { container } = open(initialOf(plan));
        expect(list('Comes back as it was: 1')).toEqual(['old.txt']);
        expect(list('Is taken away, because it was not there: 1')).toEqual(['made.txt']);
        expect(screen.getByText(messages.engine.copies.otherUndo.UNITY_ASSISTANT)).toBeInTheDocument();
        expect(screen.getByText(messages.engine.copies.notCovered)).toBeInTheDocument();
        expect(screen.getByText(/is made first: 3.5 MB, or up to 70.6 MB, files: 13/)).toBeInTheDocument();
        const go = button('Go back to this copy');
        expect(go).toBeDisabled();
        for (const radio of within(screen.getByTestId('engine-copy')).getAllByRole('radio')) expect(radio).not.toBeChecked();
        fireEvent.click(within(screen.getByRole('radiogroup', { name: 'mine.txt' })).getByRole('radio', { name: 'Keep it as it is now' }));
        expect(go).toBeDisabled();
        fireEvent.click(within(screen.getByRole('radiogroup', { name: 'new.txt' })).getByRole('radio', { name: 'Take it away' }));
        expect(go).toBeEnabled();
        expect(await axe(container)).toHaveNoViolations();
        await act(async () => fireEvent.click(go));
        expect(posted(requests)[0].body).toEqual({ do: 'GO_BACK', checkpointId: 'copy_1', previewSha256: 'c'.repeat(64), bytes: 3_500_000, files: { 'mine.txt': 'KEEP_MINE', 'new.txt': 'PUT_BACK' }, others: null });
    });

    it('more of them than are listed: only an answer for all the others opens the way', () => {
        open(initialOf(over({ rollback: at('SHOWN', { shown: shown({ items: [item('a', { conflict: true })], conflicts: 9, more: 8 }) }) })));
        fireEvent.click(within(screen.getByRole('radiogroup', { name: 'a' })).getByRole('radio', { name: 'Put the old one back' }));
        expect(button('Go back to this copy')).toBeDisabled();
        fireEvent.click(within(screen.getByRole('radiogroup', { name: 'All the others' })).getByRole('radio', { name: 'Keep them as they are now' }));
        expect(button('Go back to this copy')).toBeEnabled();
    });

    it('a list that changed since asks again from the start', () => {
        const first = initialOf(over({ rollback: at('SHOWN', { shown: shown({ items: [item('a', { conflict: true })], conflicts: 1 }) }) }));
        const { unmount } = open(first);
        fireEvent.click(screen.getByRole('radio', { name: 'Put the old one back' }));
        unmount();
        open(initialOf(over({ rollback: at('SHOWN', { shown: shown({ items: [item('a', { conflict: true })], conflicts: 1, again: true, sha256: 'd'.repeat(64) }) }) })));
        expect(screen.getByText(/The project had changed since you read this/)).toBeInTheDocument();
        expect(button('Go back to this copy')).toBeDisabled();
    });

    it.each([
        ['something is in the way', { blocked: { names: ['made'], more: 0 } }, /Move these somewhere else yourself/],
        ['there is no room for the copy of now', { fits: false }, /not enough room for that copy/],
    ])('%s: there is no button to go back, only another look', (_what, more, says) => {
        open(initialOf(over({ rollback: at('SHOWN', { shown: shown({ items: [item('a')], ...more }) }) })));
        expect(screen.getByText(says)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Go back to this copy' })).toBeNull();
    });

    it('nothing is offered while a run is on the project, or for a copy that is gone', () => {
        const { unmount } = open(initialOf(over({ rollback: at('SHOWN', { shown: shown({ items: [item('a')] }) }) }), [project({ liveRun: { id: 'run_9', status: 'RUNNING' } })]));
        expect(screen.queryByRole('button', { name: /back/ })).toBeNull();
        unmount();
        open(initialOf(over({ state: 'PRUNED', offered: false })));
        expect(screen.getByText(/no way back to it any more/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /going back/ })).toBeNull();
    });

    it('while it runs the project offers only another look, and what was cut off says what to do', () => {
        const moving = over({ rollback: at('UNFINISHED', { refused: refusedBy('ROLLBACK_PENDING', 'FILE_HELD', ['open.txt']) }) });
        open(initialOf(moving, [project({ rollback: { runId: 'run_1', checkpointId: 'copy_1', state: 'UNFINISHED' } })]));
        const card = within(screen.getByTestId('engine-project'));
        expect(card.getByText(/being put back as it was before a step/)).toBeInTheDocument();
        for (const name of ['Start a trial run', 'Let go']) expect(card.getByRole('button', { name })).toBeDisabled();
        expect(card.getByRole('button', { name: 'Look again' })).toBeEnabled();
        expect(screen.getByText(/could not be put back whole yet. Close every program/)).toBeInTheDocument();
        expect(list('Files: 1')).toEqual(['open.txt']);
        expect(document.body.textContent).not.toContain('Nothing was put back.');
    });

    it('cut off with its copies away: it asks for them, not for programs to be closed', () => {
        open(initialOf(over({ rollback: at('UNFINISHED', { refused: refusedBy('ROLLBACK_REFUSED', 'STORE_MISSING') }) }), [project({ rollback: { runId: 'run_1', checkpointId: 'copy_1', state: 'UNFINISHED' } })]));
        expect(screen.getByText(/its copies cannot be found. Bring them back to where they were/)).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('Close every program');
        // And when they are gone for good, the one way out, step by step, with the names of the buttons it speaks of.
        const wayOut = screen.getByText(/^If the copies are gone for good/).textContent!;
        const steps = ['rename the project’s folder', 'Look again', 'let the folder go', 'link it again under its new name', '.inkquisitor/local'].map((s) => wayOut.indexOf(s));
        expect(steps).toEqual([...steps].sort((a, b) => a - b));
        expect(steps).not.toContain(-1);
    });

    it('it is done: what came back, what was taken away and where it is, what was kept', () => {
        open(initialOf(over({ state: 'ROLLED_BACK', rollback: at('DONE', { did: did({ takenAway: { names: ['made.txt'], more: 0 }, keptMine: { names: ['mine.txt'], more: 0 }, quarantine: '/data/copies/q1', editorAsked: false }) }) })));
        expect(screen.getByText('Files that came back: 2')).toBeInTheDocument();
        expect(list('Taken away: 1')).toEqual(['made.txt']);
        expect(screen.getByText(/\/data\/copies\/q1, where names.json says which is which, until this copy is deleted/)).toBeInTheDocument();
        expect(list('Kept as they were: 1')).toEqual(['mine.txt']);
        expect(screen.getByText(/No open editor was asked/)).toBeInTheDocument();
        // Two files are not as the copy has them, so it is not said.
        expect(screen.queryByText('The project is as this copy has it.')).toBeNull();
    });

    it('a copy that leans on Git says so; what is not to be had there is named when it is seen, before the way back and after it', () => {
        const lost = { names: ['tower\u202e.blend'], more: 3 };
        const seen = { changes: [{ path: 'tower.blend', did: 'CHANGED' as const, declared: false }], more: 0, changed: 1, undeclared: 1, lost };
        const { unmount } = open(initialOf(over({ inGit: true, seen, rollback: at('SHOWN', { shown: shown({ lost }) }) })));
        expect(screen.getByText(/Git keeps them for this copy/)).toBeInTheDocument();
        for (const title of ['The old content could not be found right after the step: 4', 'Cannot come back, and will stay as they are now: 4']) expect(list(title)).toEqual([shownText(lost.names[0])]);
        expect(screen.getAllByText(/If you moved the project’s .git away, bring it back/)).toHaveLength(2);
        expect(button('Go back to this copy')).toBeEnabled(); // everything else can
        unmount();
        open(initialOf(over({ state: 'ROLLED_BACK', rollback: at('DONE', { did: did({ lost }) }) })));
        expect(list('Could not come back, and stayed as they were: 4')).toEqual([shownText(lost.names[0])]);
        expect(screen.queryByText('The project is as this copy has it.')).toBeNull();
        expect(screen.queryByText(/Git keeps them for this copy/)).toBeNull();
    });

    it('a refusal says that nothing was put back, and why', () => {
        open(initialOf(over({ rollback: at('REFUSED', { refused: refusedBy('ROLLBACK_CONFLICT', 'CHANGED_SINCE', ['x.txt']) }) })));
        expect(screen.getByText('Nothing was put back.', { selector: 'p.font-medium' })).toBeInTheDocument();
        expect(screen.getByText('Some files changed just now. Look again.')).toBeInTheDocument();
        expect(button('See what going back would do')).toBeEnabled();
    });
});

describe('where the copies go', () => {
    it('it says that they are not encrypted and go with the workspace, and takes a folder or the app’s own', async () => {
        const now = initialOf(null, [project({ checkpointRoot: '/media/disk' })]);
        const { requests } = serve(now, { [`PUT ${API}/projects/link_1/checkpoints`]: { json: { project: project() } } });
        const { container } = open(now);
        const card = within(screen.getByTestId('engine-project'));
        expect(card.getByText(/The copies are not encrypted/)).toBeInTheDocument();
        expect(card.getByText(/Deleting this game for good, or the workspace, deletes them too. If they are on a disk that is not connected/)).toBeInTheDocument();
        expect(card.getByText('/media/disk')).toBeInTheDocument();
        expect(await axe(container)).toHaveNoViolations();
        const field = card.getByRole('textbox', { name: /Another folder/ });
        fireEvent.change(field, { target: { value: '/media/other' } });
        await act(async () => fireEvent.click(card.getByRole('button', { name: 'Keep copies there' })));
        expect(field).toHaveValue('');
        await act(async () => fireEvent.click(card.getByRole('button', { name: 'Use the app’s own folder' })));
        expect(posted(requests).map((r) => r.body)).toEqual([{ folder: '/media/other' }, { folder: null }]);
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
        // The yes is to the mark as well, so its words name it, where it is, and when it goes.
        const box = screen.getByRole('checkbox', { name: 'I trust the files of this project' });
        expect(box).toHaveAccessibleDescription(expect.stringMatching(/refs\/inkquisitor\/pin, is written into the project’s \.git.*taken away again/));
        await act(async () => fireEvent.click(box));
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
        ['copies', Object.keys({ WRITING: 1, READY: 1, INCOMPLETE: 1, ROLLED_BACK: 1, PRUNED: 1 } satisfies Record<CheckpointState, 1>), e.copies.states],
        ['rollbacks', ROLLBACK_STATES, e.copies.said],
        ['why there is no copy, or nothing was put back', [...Object.keys(REFUSED_WHYS), ...REFUSED_BY_HOST], e.copies.why],
        ['another tool’s own undo', Object.keys({ UNITY_ASSISTANT: 1, UNREAL_FILE_SANDBOX: 1 } satisfies Record<OtherUndo, 1>), e.copies.otherUndo],
        ['errors', ['ROLLBACK_PENDING', ...Object.keys(ADAPTER_ERRORS), ...UNKNOWN_REASONS, ENGINE_NOT_CHECKED, CALLS_SPENT, 'APPROVAL_REFUSED', 'APPROVAL_EXPIRED', 'APPROVAL_USED', 'PLAN_CHANGED', ...READ_ONLY_REASONS], e.errors],
        ['version control', VERSION_CONTROL_KINDS, e.projects.versionControl.kinds],
        ['why Git was not read', [...GIT_FAILURES, 'PROJECT_NOT_READ'], e.projects.versionControl.failed],
        ['what is not finished', UNFINISHED, e.projects.versionControl.unfinished],
    ];
    for (const [what, codes, words] of need) expect([what, codes.filter((c) => !Object.hasOwn(words, c))]).toEqual([what, []]);
});
