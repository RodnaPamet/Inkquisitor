/**
 * THE TOOLS PAGE (Phase 13.4, D77, D79), rendered: every state in words and never in colour alone; "not checked" where nobody
 * asked; never that a program is missing from the computer; one look when it is opened and none by itself after that.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/settings/tools',
    useSearchParams: () => new URLSearchParams(),
}));

import { TOOLS_POLL_MS, TOOLS_QUICK_POLLS, TOOLS_SLOW_POLL_MS, ToolsPage } from '@/components/tools/ToolsPage';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import { TOOLS, type Tool } from '@/lib/tools/contract';
import { FIND_PROBLEMS, FOUND_BY, LOOK_NOTES, MAKERS_PAGE } from '@/lib/tools/found-vocabulary';
import type { RootPathProblem } from '@/lib/tools/root-path';
import { CONNECTION_STATES } from '@/lib/tools/run-vocabulary';
import type { FoundProgramView, ToolsView } from '@/lib/tools/tools-api';
import { mockFetch } from '../helpers/bible-ui';
import messages from '../../messages/game/en.json';

const API = '/api/w/ada/tools';
const WORDS = messages.tools;
const program = (over: Partial<FoundProgramView> = {}): FoundProgramView => ({
    id: 'c1', toolVersion: '4.5.1', executable: '/opt/blender 4.5/blender', foundBy: 'FOLDER', state: 'FOUND', publisherChecked: false, chosenByAuthor: false, problem: null,
    lastSeenAt: '2026-12-29T10:00:00.000Z', bridge: null, lastAnswerAt: null, checked: { commands: 0, of: 14 }, ...over,
});
const view = (programs: Partial<Record<Tool, FoundProgramView[]>> = {}, over: Partial<ToolsView> = {}): ToolsView => ({
    look: { status: 'DONE', open: false, finishedAt: '2026-12-29T10:00:00.000Z', notes: [] },
    tools: TOOLS.map((tool) => ({ tool, programs: programs[tool] ?? [], truncated: false })),
    signatures: false,
    ...over,
});
function serve(now: ToolsView | (() => ToolsView), more: Parameters<typeof mockFetch>[0] = {}) {
    return mockFetch({ [`GET ${API}`]: () => ({ json: typeof now === 'function' ? now() : now }), [`POST ${API}/look`]: () => ({ status: 202, json: { asked: true } }), ...more });
}
async function open(initial: ToolsView) {
    const r = render(
        <KeyboardShortcutProvider>
            <ToolsPage workspaceSlug="ada" initial={initial} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
    await act(async () => undefined);
    return r;
}
const card = (tool: Tool) => within(screen.getByTestId(`tool-${tool}`));
/** What stands beside a fact's name. */
const fact = (row: HTMLElement, name: keyof typeof WORDS.facts) => within(row).getByText(WORDS.facts[name], { selector: 'dt' }).nextElementSibling?.textContent;
afterEach(() => jest.useRealTimers());

it('a tool nothing is known of is "not found", with where to say it; the page never says that one is not installed', async () => {
    serve(view());
    const { container } = await open(view());
    for (const tool of TOOLS) {
        expect(card(tool).getByText('Not found.')).toBeInTheDocument();
        expect(card(tool).getByRole('button', { name: `Choose it myself: ${WORDS.names[tool]}` })).toBeEnabled();
        expect(card(tool).getByRole('link')).toHaveAttribute('href', MAKERS_PAGE[tool].url);
    }
    // Every link of the page is a maker's own.
    expect(screen.getAllByRole('link')).toHaveLength(TOOLS.length);
    expect(card('MAYA').getByText(/Found does not mean licensed/)).toBeInTheDocument();
    expect(JSON.stringify(WORDS)).not.toMatch(/not installed|isn.t installed|is missing from/i);
    expect((await axe(container)).violations).toEqual([]);
});

it('two versions are two rows with their full paths; what nobody asked is "not checked"', async () => {
    const one = view({ BLENDER: [program(), program({ id: 'c2', toolVersion: null, executable: '/home/ada/制作 ツール/bl\u202eender', foundBy: 'PATH', problem: 'NO_ANSWER', checked: { commands: 3, of: 14 }, bridge: '1.0.2', lastAnswerAt: '2026-12-29T09:00:00.000Z' })] });
    serve(one);
    const { container } = await open(one);
    const [first, second] = card('BLENDER').getAllByTestId('tool-program');
    expect(first).toHaveTextContent('/opt/blender 4.5/blender');
    expect((['found', 'version', 'publisher', 'bridge', 'connected', 'lastAnswer', 'checked'] as const).map((k) => fact(first, k))).toEqual([
        'In its usual folder', '4.5.1', 'Not checked: programs on Linux carry no signature', 'not checked', 'not checked', 'not checked', 'not checked',
    ]);
    // A character that turns the text round is shown as what it is.
    expect(second).toHaveTextContent('/home/ada/制作 ツール/bl');
    expect(second.textContent).not.toContain('\u202e');
    expect([fact(second, 'version'), fact(second, 'bridge'), fact(second, 'checked')]).toEqual(['not checked', '1.0.2', 'Seen to work: 3 of 14 commands']);
    expect(second).toHaveTextContent(WORDS.problems.NO_ANSWER);
    expect((await axe(container)).violations).toEqual([]);
});

it('each state is said in a word of its own beside its colour', async () => {
    for (const state of CONNECTION_STATES) {
        const now = view({ UNITY: [program({ state })] });
        serve(now);
        const { unmount } = await open(now);
        expect(card('UNITY').getByText(WORDS.states[state])).toBeVisible();
        unmount();
    }
    expect(WORDS.states.OFF).not.toBe(WORDS.states.NOT_FOUND);
});

it('where programs are signed, the publisher is said, and one that has to be chosen first says so', async () => {
    const now = view({ MAYA: [program({ publisherChecked: true }), program({ id: 'c2' }), program({ id: 'c3', chosenByAuthor: true, foundBy: 'AUTHOR' })] }, { signatures: true });
    serve(now);
    await open(now);
    const rows = card('MAYA').getAllByTestId('tool-program');
    expect(rows.map((r) => fact(r, 'publisher'))).toEqual(['Checked: signed by its maker', 'Publisher not checked', 'Publisher not checked']);
    expect(rows.map((r) => within(r).queryByText(WORDS.publisher.chooseFirst) !== null)).toEqual([false, true, false]);
});

it('which Blender Inkquisitor works with is said at one it does not, and how far one is shut in', async () => {
    const now = view({ BLENDER: ['5.2.6', '4.5.1', '5.3.0', null].map((toolVersion, i) => program({ id: `c${i}`, toolVersion })), MAYA: [program({ toolVersion: '2020' })] }, { signatures: true });
    serve(now);
    await open(now);
    const said = card('BLENDER').getAllByTestId('tool-program').map((r) => (['NO', 'UNTESTED'] as const).filter((k) => within(r).queryByText(WORDS.blenderVersion[k])));
    expect(said).toEqual([[], ['NO'], ['UNTESTED'], []]);
    expect(card('BLENDER').getByText(/^Limited protection:/)).toBeVisible();
    expect(card('MAYA').queryByText(/Limited protection|works with Blender/)).toBeNull();
    cleanup();

    const linux = view({ BLENDER: [program({ toolVersion: '5.2.6' })] });
    serve(linux);
    await open(linux);
    expect(screen.queryByText(/Limited protection/)).toBeNull();
});

it('every code has its words', () => {
    expect(Object.keys(WORDS.problems).sort()).toEqual([...FIND_PROBLEMS].sort());
    expect(Object.keys(WORDS.foundBy).sort()).toEqual([...FOUND_BY, 'NONE'].sort());
    expect(Object.keys(WORDS.notes).sort()).toEqual([...new Set(LOOK_NOTES.map((n) => n.replace(/^[A-Z]+_(PLACE_FAILED|CUT)$/, '$1')))].sort());
    // 'IN_A_PROJECT' is said of a folder for copies alone (13.3).
    const paths: Record<Exclude<RootPathProblem, 'IN_A_PROJECT'>, true> = { OWN_FOLDER: true, EMPTY: true, TOO_LONG: true, NOT_ABSOLUTE: true, NETWORK_PATH: true, CONTROL_CHARACTER: true, DOT_SEGMENT: true, WHOLE_DISK: true };
    expect(Object.keys(WORDS.refusals.path).sort()).toEqual(Object.keys(paths).sort());
});

it('what a look could not read is said at its tool alone', async () => {
    const now = view({}, { look: { status: 'DONE', open: false, finishedAt: '2026-12-29T10:00:00.000Z', notes: ['UNITY_LIST_UNREADABLE', 'UNREAL_PLACE_FAILED'] } });
    serve(now);
    await open(now);
    expect(TOOLS.map((t) => card(t).queryAllByTestId('tool-note').length)).toEqual(TOOLS.map((t) => (t === 'UNITY' || t === 'UNREAL' ? 1 : 0)));
});

it('opening it asks for one look and reads on until it is over; after that it is quiet', async () => {
    jest.useFakeTimers();
    let looking = true;
    const { requests } = serve(() => (looking ? view({}, { look: { status: 'QUEUED', open: true, finishedAt: null, notes: [] } }) : view({ BLENDER: [program()] })));
    await open(view({}, { look: { status: null, open: false, finishedAt: null, notes: [] } }));
    const asks = () => requests.filter((r) => r.method === 'POST').length;
    const reads = () => requests.filter((r) => r.method === 'GET').length;
    expect([asks(), reads()]).toEqual([1, 1]);
    expect(screen.getByRole('status')).toHaveTextContent('Looking…');
    expect(card('BLENDER').getByText('Not looked for yet.')).toBeInTheDocument();
    for (let i = 0; i < 4; i++) await act(async () => jest.advanceTimersByTimeAsync(TOOLS_POLL_MS));
    expect(screen.getByText(WORDS.waiting)).toBeInTheDocument();
    looking = false;
    await act(async () => jest.advanceTimersByTimeAsync(TOOLS_POLL_MS));
    expect(card('BLENDER').getByTestId('tool-program')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/^Last looked/);
    const quiet = [asks(), reads()];
    await act(async () => jest.advanceTimersByTimeAsync(60 * 60_000));
    expect([asks(), reads()]).toEqual(quiet);
});

it('a look that nobody takes is asked after less and less often', async () => {
    jest.useFakeTimers();
    const { requests } = serve(view({}, { look: { status: 'QUEUED', open: true, finishedAt: null, notes: [] } }));
    await open(view({}, { look: { status: 'QUEUED', open: true, finishedAt: null, notes: [] } }));
    for (let i = 0; i < TOOLS_QUICK_POLLS + 2; i++) await act(async () => jest.advanceTimersByTimeAsync(TOOLS_POLL_MS));
    const before = requests.length;
    await act(async () => jest.advanceTimersByTimeAsync(TOOLS_SLOW_POLL_MS));
    expect(requests.length - before).toBeLessThanOrEqual(2);
});

it('"Choose it myself" sends the path that was typed, and a refusal is words and keeps it', async () => {
    let answer: { status: number; json: unknown } = { status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'x', details: { reason: 'PATH_INVALID', problem: 'NOT_ABSOLUTE' } } } };
    const { requests } = serve(view(), { [`POST ${API}`]: () => answer });
    await open(view());
    fireEvent.click(card('UNREAL').getByRole('button', { name: 'Choose it myself: Unreal Engine' }));
    const dialog = await screen.findByRole('dialog');
    expect((await axe(dialog)).violations).toEqual([]);
    const save = within(dialog).getByRole('button', { name: 'Use this program' });
    expect(save).toBeDisabled();
    const path = within(dialog).getByLabelText(WORDS.choosePath);
    fireEvent.change(path, { target: { value: 'UE/UnrealEditor' } });
    fireEvent.click(save);
    expect(await screen.findByText(WORDS.refusals.path.NOT_ABSOLUTE)).toBeInTheDocument();
    expect(path).toHaveValue('UE/UnrealEditor');
    answer = { status: 202, json: { ok: true } };
    fireEvent.change(path, { target: { value: '/opt/UE 5/UnrealEditor' } });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(requests.filter((r) => r.method === 'POST' && r.url === API).at(-1)?.body).toEqual({ tool: 'UNREAL', path: '/opt/UE 5/UnrealEditor' });
});

it('"Turn off" names the version, and one that is off can be turned on again', async () => {
    const now = view({ BLENDER: [program()], MAYA: [program({ id: 'm1', toolVersion: '2027', state: 'OFF' })] });
    const { requests } = serve(now, { [`PUT ${API}/c1`]: () => ({ status: 202, json: { ok: true } }), [`PUT ${API}/m1`]: () => ({ status: 202, json: { ok: true } }) });
    await open(now);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off Blender 4.5.1' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Turn on again: Maya 2027' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Turn on again: Maya 2027' }));
    await waitFor(() => expect(requests.filter((r) => r.method === 'PUT').map((r) => [r.url, r.body])).toEqual([[`${API}/c1`, { use: false }], [`${API}/m1`, { use: true }]]));
});

it('the free library is off until it is turned on here, and the switch says what turning it on does', async () => {
    let on = false;
    const { requests } = serve(view(), { [`PUT ${API}/library`]: (_url, body) => ({ json: { on: (on = (body as { on: boolean }).on) } }) });
    await open(view());
    const library = within(screen.getByTestId('tools-library'));
    expect(library.getByText('Off: nothing is asked of Poly Haven')).toBeInTheDocument();
    expect(library.getByText(/asks polyhaven\.com’s servers for its lists, pictures and files, and tells them it is Inkquisitor\. Nothing of your game is sent\./)).toBeInTheDocument();
    // Opening the page turned nothing on.
    expect(requests.filter((r) => r.method === 'PUT')).toEqual([]);
    fireEvent.click(library.getByRole('button', { name: 'Turn it on' }));
    expect(await library.findByText('On: this computer may ask Poly Haven')).toBeInTheDocument();
    expect(requests.find((r) => r.method === 'PUT')?.body).toEqual({ on: true });
    fireEvent.click(library.getByRole('button', { name: 'Turn it off' }));
    expect(await library.findByText('Off: nothing is asked of Poly Haven')).toBeInTheDocument();
    expect(on).toBe(false);
});
