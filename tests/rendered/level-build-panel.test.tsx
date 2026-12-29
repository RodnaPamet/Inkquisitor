/**
 * THE LEVEL IN BLENDER (Phase 14.3), rendered: what the Layout tab says of each linked folder, when its button may be
 * pressed and what it sends, and the author's word over what was changed by hand. Every code is worded; axe.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { BUILD_POLL_MS, BuildPanel, HAND_ROWS_SHOWN } from '@/components/game/layout/BuildPanel';
import { useLayoutWords } from '@/components/game/layout/use-layout-words';
import { layoutApi, type HandEdit, type LevelBuildPlace, type LevelLayoutView } from '@/lib/game/layout/api-client';
import { partOf } from '@/lib/game/layout/schema';
import { ENGINE_REFUSALS } from '@/lib/tools/run-vocabulary';
import { mockFetch } from '../helpers/bible-ui';
import { fullLayout, LEVEL } from '../helpers/level-layouts';
import messages from '../../messages/game/en.json';

const API = `/api/w/ada/books/game_1/elements/${LEVEL}/layout/builds`;
const words = messages.layout.build;
const JAR = 'oiljar001';
const DOOR = 'door00001';

const layout = fullLayout();
const viewOf = (over: Partial<LevelLayoutView> = {}, state: 'SOLVED' | 'PARTLY_SOLVED' | 'NOT_SOLVED' = 'SOLVED'): LevelLayoutView => ({
    levelId: LEVEL, number: 2, documentId: 'document0002', layout: { ...layout, solver: { ...layout.solver, state, unmet: state === 'PARTLY_SOLVED' ? ['rule00001'] : [] } }, size: { width: 18, length: 12, height: 4 },
    sizeUsable: true, subjects: [], names: { cklevl0000000000000000002: 'Lamp room' }, assets: [], outOfDate: false, update: null, ...over,
});
const placeOf = (over: Partial<LevelBuildPlace> = {}): LevelBuildPlace => ({ projectLinkId: 'folder0001', rootPath: '/projects/vault', state: 'LINKED', last: null, run: null, handEdits: [], answered: [], ...over });
const runOf = (status: string, over: Partial<NonNullable<LevelBuildPlace['run']>> = {}) => ({ id: 'run00001', status, errorCode: null, detail: null, ...over }) as NonNullable<LevelBuildPlace['run']>;
const stopped = (errorCode: string, detail: string | null = null) => runOf('STOPPED', { errorCode, detail });
const moved = (inkId: string, over: Partial<HandEdit> = {}): HandEdit => ({ op: 'UPDATE', inkId, where: `level.blend: THING_${inkId.slice(-6)}`, fields: ['position'], ...over });
const last = { number: 2, at: '2026-12-29T10:00:00.000Z', verdict: 'MATCHED' as const, file: 'Inkquisitor/levels/vault/level.blend' };

const api = layoutApi('ada', 'game_1', LEVEL);
function Panel({ view, dirty, onLanded }: { view: LevelLayoutView; dirty: boolean; onLanded: () => void }) {
    return <BuildPanel workspaceSlug="ada" bookId="game_1" api={api} view={view} dirty={dirty} words={useLayoutWords(view, partOf(view.layout!))} onLanded={onLanded} />;
}
async function open(places: LevelBuildPlace[], { view = viewOf(), dirty = false, more = {} }: { view?: LevelLayoutView; dirty?: boolean; more?: Parameters<typeof mockFetch>[0] } = {}) {
    let now = places;
    const asked: unknown[] = [];
    const onLanded = jest.fn();
    mockFetch({
        [`GET ${API}`]: () => ({ json: { places: now } }),
        [`POST ${API}`]: (_url: string, body: unknown) => {
            asked.push(body);
            now = now.map((p) => ({ ...p, run: runOf('QUEUED'), handEdits: [], answered: [] }));
            return { status: 201, json: { run: { id: 'run00002' } } };
        },
        ...more,
    });
    const page = render(<Panel view={view} dirty={dirty} onLanded={onLanded} />);
    await waitFor(() => expect(screen.queryAllByTestId('layout-build-place')).toHaveLength(places.length));
    return { asked, onLanded, page, become: (next: LevelBuildPlace[]) => (now = next) };
}
const button = (name: string = words.build) => screen.getByRole('button', { name });
const said = () => screen.getByTestId('layout-build');

test('a folder where it was never built: the button asks for a plan of this very layout, and then the Engine page is where to go', async () => {
    const { asked, page } = await open([placeOf()]);
    expect(said()).toHaveTextContent(words.neverBuilt);
    expect(said()).toHaveTextContent('/projects/vault');
    expect(await axe(page.container)).toHaveNoViolations();
    fireEvent.click(button());
    await waitFor(() => expect(said()).toHaveTextContent(words.working));
    expect(asked).toEqual([{ projectLinkId: 'folder0001', documentId: 'document0002', buildPartly: false, handEdits: [] }]);
    expect(screen.queryByRole('button', { name: words.build })).toBeNull();
    expect(screen.getByRole('link', { name: words.toEngine })).toHaveAttribute('href', '/w/ada/books/game_1/engine');
});

test('what was built says from which layout, and whether that is still the newest; one that did not match is never called built as planned', async () => {
    await open([placeOf({ last }), placeOf({ projectLinkId: 'folder0002', last: { ...last, number: 1, verdict: 'DIFFERENT' as never } })]);
    const [one, other] = screen.getAllByTestId('layout-build-place');
    expect(one).toHaveTextContent(/Built from this layout, number 2/);
    expect(one).not.toHaveTextContent(words.notAsPlanned);
    expect(other).toHaveTextContent(/Built from layout number 1, .*The layout has changed since/);
    expect(other).toHaveTextContent(words.notAsPlanned);
    expect(screen.getAllByRole('button', { name: words.again })).toHaveLength(2);
});

test('with no folder linked it says where to link one', async () => {
    await open([]);
    await waitFor(() => expect(said()).toHaveTextContent(words.noFolder));
});

test('nothing is built from a layout with changes that are not saved, or that nobody worked out', async () => {
    const { page } = await open([placeOf()], { dirty: true });
    expect(button()).toBeDisabled();
    expect(said()).toHaveTextContent(words.saveFirst);
    page.unmount();
    await open([placeOf()], { view: viewOf({}, 'NOT_SOLVED') });
    expect(button()).toBeDisabled();
    expect(said()).toHaveTextContent(words.refusals.LAYOUT_NOT_ASSESSED);
});

test('a rule that does not hold: what will be missing is named, and it is built only once the author ticks it, for that layout alone', async () => {
    const base = viewOf({}, 'PARTLY_SOLVED');
    const view = { ...base, layout: { ...base.layout!, pieces: base.layout!.pieces.map((p) => (p.id === JAR ? { ...p, pin: null, solved: null } : p)) } };
    const { asked, page } = await open([placeOf()], { view });
    expect(button()).toBeDisabled();
    expect(screen.getByTestId('layout-build-anyway')).toHaveTextContent('Cylinder 1 is left out, because no place was found for it.');
    expect(screen.getByTestId('layout-build-anyway')).toHaveTextContent(/This does not hold: Cylinder 1 is near Door: Lamp room, within 3 m/);
    fireEvent.click(screen.getByRole('checkbox', { name: words.anyway }));
    expect(button()).toBeEnabled();
    expect(await axe(page.container)).toHaveNoViolations();
    page.rerender(<Panel view={{ ...view, documentId: 'document0003', number: 3 }} dirty={false} onLanded={() => undefined} />);
    expect(button()).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: words.anyway }));
    fireEvent.click(button());
    await waitFor(() => expect(asked).toMatchObject([{ documentId: 'document0003', buildPartly: true }]));
});

describe('changed by hand', () => {
    const edits = [moved(JAR), moved(DOOR, { fields: ['position', 'rotation'] }), moved('gone000001', { op: 'REMOVE', fields: [] }), moved('lamp00001', { op: 'CREATE', fields: [] })];
    const place = (over: Partial<LevelBuildPlace> = {}) => placeOf({ last, run: stopped('EDITED_BY_HAND'), handEdits: edits, ...over });

    test('each thing is named in the author’s words; one answer for all goes for each of them', async () => {
        const { asked, page } = await open([place()]);
        const hand = screen.getByTestId('layout-build-hand');
        expect(within(hand).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Cylinder 1: moved', 'Door: Lamp room: moved, turned', 'level.blend: THING_000001: moved, and no longer in the layout', expect.stringMatching(/^Model of .*: taken out$/)]);
        expect(said()).toHaveTextContent(messages.engine.errors.EDITED_BY_HAND);
        expect(button(words.again)).toBeDisabled();
        expect(await axe(page.container)).toHaveNoViolations();
        fireEvent.click(within(hand).getByRole('radio', { name: words.hand.keepMine }));
        fireEvent.click(button(words.again));
        await waitFor(() => expect(asked).toMatchObject([{ handEdits: edits.map((e) => ({ inkId: e.inkId, choice: 'LEAVE' })) }]));
    });

    test('or each on its own, and none may be left open; what was said for the run before goes with it', async () => {
        const { asked } = await open([place({ handEdits: edits.slice(0, 2), answered: [{ inkId: 'crate0001', choice: 'PUT_BACK' }, { inkId: DOOR, choice: 'LEAVE' }] })]);
        fireEvent.click(screen.getByRole('radio', { name: words.hand.each }));
        const [jar, door] = within(screen.getByTestId('layout-build-hand')).getAllByRole('listitem');
        fireEvent.click(within(jar!).getByRole('radio', { name: words.hand.keepMine }));
        expect(button(words.again)).toBeDisabled();
        fireEvent.click(within(door!).getByRole('radio', { name: words.hand.takeLayout }));
        fireEvent.click(button(words.again));
        await waitFor(() => expect(asked).toMatchObject([{ handEdits: [{ inkId: 'crate0001', choice: 'PUT_BACK' }, { inkId: JAR, choice: 'LEAVE' }, { inkId: DOOR, choice: 'PUT_BACK' }] }]));
    });

    test('a whole file has no place to keep: it is written over by the author’s word, or nothing is built', async () => {
        const file = moved('file000001', { where: 'Inkquisitor/levels/vault/level.glb', fields: ['file'] });
        const { asked } = await open([place({ handEdits: [file] })]);
        expect(screen.queryByTestId('layout-build-hand')).toBeNull();
        expect(said()).toHaveTextContent('Inkquisitor/levels/vault/level.glb');
        expect(button(words.again)).toBeDisabled();
        fireEvent.click(screen.getByRole('checkbox', { name: words.hand.overFiles }));
        fireEvent.click(button(words.again));
        await waitFor(() => expect(asked).toMatchObject([{ handEdits: [{ inkId: 'file000001', choice: 'PUT_BACK' }] }]));
    });

    test('a long list is drawn a part at a time', async () => {
        await open([place({ handEdits: Array.from({ length: HAND_ROWS_SHOWN + 5 }, (_, i) => moved(`thing${String(i).padStart(5, '0')}`)) })]);
        const rows = () => within(screen.getByTestId('layout-build-hand')).getAllByRole('listitem');
        expect(rows()).toHaveLength(HAND_ROWS_SHOWN);
        fireEvent.click(button(`Show more (${HAND_ROWS_SHOWN} of ${HAND_ROWS_SHOWN + 5})`));
        expect(rows()).toHaveLength(HAND_ROWS_SHOWN + 5);
    });
});

test('why it was not built is said in words: ours for the file, the engine’s for the rest', async () => {
    const { page } = await open([placeOf({ run: stopped('INVALID_ARGS', 'OPENS_OTHER_FILES') })]);
    expect(said()).toHaveTextContent(words.why.OPENS_OTHER_FILES);
    page.unmount();
    await open([placeOf({ run: stopped('ENGINE_NOT_CHECKED') })]);
    expect(said()).toHaveTextContent(messages.engine.errors.ENGINE_NOT_CHECKED);
});

test.each(['LAYOUT_PARTLY_SOLVED', 'LAYOUT_NOT_ASSESSED', 'VERSION_CONFLICT', 'ROLLBACK_PENDING', ...ENGINE_REFUSALS.filter((r) => ['RUN_IN_PROGRESS', 'FOLDER_MISSING', 'CALL_UNSETTLED'].includes(r))])('a refusal is worded: %s', async (reason) => {
    await open([placeOf()], { more: { [`POST ${API}`]: () => ({ status: 409, json: { error: { code: 'CONFLICT', message: 'raw words', details: { reason } } } }) } });
    fireEvent.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent((words.refusals as Record<string, string>)[reason]!);
});

test('while a run goes on it asks how it stands, and when it is over the layout is read again', async () => {
    jest.useFakeTimers();
    try {
        const { become, onLanded } = await open([placeOf({ run: runOf('RUNNING') })]);
        become([placeOf({ run: runOf('WAITING_APPROVAL') })]);
        await act(() => jest.advanceTimersByTimeAsync(BUILD_POLL_MS));
        expect(said()).toHaveTextContent(words.waits);
        expect(onLanded).not.toHaveBeenCalled();
        become([placeOf({ last, run: runOf('DONE') })]);
        await act(() => jest.advanceTimersByTimeAsync(BUILD_POLL_MS * 10));
        expect(said()).toHaveTextContent(/Built from this layout/);
        expect(onLanded).toHaveBeenCalledTimes(1);
    } finally {
        jest.useRealTimers();
    }
});

test('what could not be read says so, and may be asked again', async () => {
    let down = true;
    await open([], { more: { [`GET ${API}`]: () => (down ? { status: 500, json: { error: { code: 'INTERNAL', message: 'x' } } } : { json: { places: [placeOf()] } }) } });
    expect(await screen.findByRole('alert')).toHaveTextContent(words.loadFailed);
    down = false;
    fireEvent.click(button(words.tryAgain));
    await screen.findByTestId('layout-build-place');
    expect(screen.queryByRole('alert')).toBeNull();
});
