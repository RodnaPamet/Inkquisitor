/**
 * THE LAYOUT TAB (Phase 14.3), rendered: what the author reads of a level, and what each button sends. The server here works
 * out places with the product's own solver, so what is shown after a save is a real answer. Every code is worded; axe.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { LAYOUT_ROWS_SHOWN, LayoutTab } from '@/components/game/layout/LayoutTab';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import type { LayoutSubject, LevelLayoutView } from '@/lib/game/layout/api-client';
import { LAYOUT_PROBLEMS } from '@/lib/game/layout/check';
import { LAYOUT_RULES, LAYOUT_SHAPES, MARKER_TYPES, ROOM_PARTS, SOLVER_STATES, type LayoutPart, type LevelLayout } from '@/lib/game/layout/schema';
import { solveLayout } from '@/lib/game/layout/solve';
import { mockFetch } from '../helpers/bible-ui';
import { fullLayout, LEVEL } from '../helpers/level-layouts';
import { marker, piece, placed, roomPieces, rule } from '../helpers/random-layouts';
import messages from '../../messages/game/en.json';

const API = `/api/w/ada/books/game_1/elements/${LEVEL}/layout`;
const words = messages.layout;
const DOOR = 'ckdoor0000000000000000001';
const JAR = 'ckjar00000000000000000001';
const REL = { door: 'ckrel00000000000000000001', jar: 'ckrel00000000000000000002' };

const subject = (over: Partial<LayoutSubject>): LayoutSubject => ({ type: 'PICKUP', elementId: JAR, relationId: REL.jar, name: 'Oil jar', kind: 'ITEM', amount: 3, needs: null, ...over });
const SUBJECTS = [subject({}), subject({ type: 'EXIT', elementId: DOOR, relationId: REL.door, name: 'Lamp room', kind: 'LEVEL', amount: null, needs: 'has done Light the lamp' })];
const PART: LayoutPart = {
    pieces: [...roomPieces(18, 12, 4), piece('crate0001', [1, 1, 1])],
    markers: [marker('oiljar001', 'PICKUP', { elementId: JAR, relationId: REL.jar }), marker('door00001', 'EXIT', { elementId: DOOR, relationId: REL.door })],
    rules: [rule('rule00001', 'NEAR', 'oiljar001', 'door00001', 3)],
    seed: 1,
};
function layoutOf(part: LayoutPart): LevelLayout {
    const { pieces, markers, state, unmet } = solveLayout(part);
    const full = fullLayout();
    return { ...full, pieces, markers, rules: part.rules, solver: { ...full.solver, seed: part.seed, state, unmet } };
}
const viewOf = (part: LayoutPart | null, over: Partial<LevelLayoutView> = {}): LevelLayoutView => ({
    levelId: LEVEL, number: part ? 1 : 0, documentId: part ? 'document0001' : null, layout: part && layoutOf(part), size: { width: 18, length: 12, height: 4 }, sizeUsable: true, subjects: SUBJECTS,
    names: { [JAR]: 'Oil jar', [DOOR]: 'Lamp room' }, assets: [], outOfDate: part ? false : null, update: null, ...over,
});
/** A server that holds one layout, and solves what is put into it. */
function serve(view: LevelLayoutView, more: Parameters<typeof mockFetch>[0] = {}) {
    let now = view;
    const saved = (part: LayoutPart, over: Partial<LevelLayoutView> = {}) => (now = { ...now, number: now.number + 1, layout: layoutOf(part), outOfDate: false, update: null, ...over });
    return mockFetch({
        [`GET ${API}`]: () => ({ json: now }),
        [`PUT ${API}`]: (_url: string, body: unknown) => {
            const { pieces, markers, rules, seed } = body as LayoutPart;
            const bare = { solved: null, proposedPin: null };
            return { json: saved({ pieces: pieces.map((p) => ({ ...p, ...bare })), markers: markers.map((m) => ({ ...m, ...bare })), rules, seed }) };
        },
        [`POST ${API}/start`]: () => ({ json: saved(PART) }),
        ...more,
    });
}
const tab = (over: Partial<Parameters<typeof LayoutTab>[0]> = {}) => (
    <KeyboardShortcutProvider>
        <LayoutTab workspaceSlug="ada" bookId="game_1" levelId={LEVEL} canEdit canBuild={false} open beforeRead={() => Promise.resolve()} {...over} />
    </KeyboardShortcutProvider>
);
async function open(view: LevelLayoutView, over: Partial<Parameters<typeof LayoutTab>[0]> = {}, more: Parameters<typeof mockFetch>[0] = {}) {
    const server = serve(view, more);
    const page = render(tab(over));
    await screen.findByText(view.layout ? words.things : words.title);
    return { server, page };
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** One of the forms' choosers, by its label. */
const chooser = (label: string) => screen.getByRole('combobox', { name: new RegExp(`^${label}`) });
const pick = async (label: string, option: string) => {
    fireEvent.click(chooser(label));
    fireEvent.click(await screen.findByRole('option', { name: option }));
};
const row = (text: string) => screen.getAllByTestId('layout-thing').find((r) => r.textContent!.includes(text))!;

describe('what the tab says', () => {
    test('things by the author’s names, where they stand, how many, what a door needs; the rules as sentences; the picture of it', async () => {
        const { page } = await open(viewOf(PART));
        expect(screen.getByTestId('layout-badge')).toHaveTextContent(words.states.SOLVED);
        expect(row('Something to pick up: Oil jar')).toHaveTextContent(/Worked out at .* m (?:east|west), .* m (?:north|south).*How many: 3/);
        expect(row('Door: Lamp room')).toHaveTextContent('Needs: has done Light the lamp');
        expect(row('Box 1')).toHaveTextContent('1 wide, 1 high, 1 long, in metres.');
        expect(screen.getByTestId('layout-rule')).toHaveTextContent('Something to pick up: Oil jar is near Door: Lamp room, within 3 m, mustHolds.');
        expect(screen.getByRole('img', { name: words.plan.label }).querySelectorAll('[data-thing]')).toHaveLength(8);
        expect(screen.queryByTestId('layout-unmet')).toBeNull();
        expect(await axe(page.container)).toHaveNoViolations();
    });

    test('a rule that cannot hold is named in the author’s words, a missed wish apart from it, and it is never "worked out"', async () => {
        const part = { ...PART, markers: [marker('oiljar001', 'PICKUP', { elementId: JAR, relationId: REL.jar, pin: placed(-8, 0, 0) }), marker('door00001', 'EXIT', { elementId: DOOR, relationId: REL.door, pin: placed(8, 0, 0) })], rules: [rule('rule00001', 'NEAR', 'oiljar001', 'door00001', 3), rule('rule00002', 'HIDDEN_FROM', 'oiljar001', 'door00001', null, false)], pieces: roomPieces(18, 12, 4) };
        await open(viewOf(part));
        expect(screen.getByTestId('layout-badge')).toHaveTextContent(words.states.PARTLY_SOLVED);
        expect(screen.getByTestId('layout-unmet')).toHaveTextContent('Something to pick up: Oil jar is near Door: Lamp room, within 3 m');
        expect(screen.getByTestId('layout-wishes')).toHaveTextContent('Something to pick up: Oil jar is hidden from Door: Lamp room');
        expect(screen.getAllByTestId('layout-rule')[0]).toHaveTextContent(words.doesNotHold);
        expect(document.querySelectorAll('[data-thing] .stroke-content-error').length).toBeGreaterThan(0);
    });

    test('a thing no place was found for is named', async () => {
        await open(viewOf({ ...PART, pieces: [...PART.pieces, piece('huge00001', [30, 2, 30])] }));
        expect(screen.getByTestId('layout-unmet')).toHaveTextContent('No place was found for Box 2.');
        expect(row('Box 2')).toHaveTextContent(words.place.noRoom);
    });

    test('a level with nothing in it is not assessed, never fine', async () => {
        const empty = layoutOf({ ...PART, pieces: roomPieces(18, 12, 4), markers: [], rules: [] });
        await open(viewOf(PART, { layout: { ...empty, solver: { ...empty.solver, state: 'NOT_SOLVED' } } }));
        expect(screen.getByTestId('layout-badge')).toHaveTextContent('Not assessed');
        expect(screen.queryByText(words.states.SOLVED)).toBeNull();
    });

    test('two doors on one link say that they share what it needs, and an entry that was deleted is said to be', async () => {
        await open(viewOf({ ...PART, markers: [...PART.markers, marker('door00002', 'EXIT', { elementId: DOOR, relationId: REL.door })] }, { names: { [DOOR]: 'Lamp room' }, subjects: [SUBJECTS[1]] }));
        expect(screen.getAllByText(words.sharedDoor)).toHaveLength(2);
        expect(row('Door: Lamp room (2)')).toBeDefined();
        expect(row('Something to pick up: something that was deleted')).toBeDefined();
    });

    test('a reader reads it all and is offered nothing', async () => {
        const proposedPin = { position: [1, 0, 1], rotation: [0, 0, 0, 1], receiptId: 'ckrcpt0000000000000000001' };
        const layout = layoutOf(PART);
        await open(viewOf(PART, { layout: { ...layout, markers: layout.markers.map((m, i) => (i === 0 ? { ...m, proposedPin } : m)) }, outOfDate: true, update: { added: [], removed: [], resized: true } }), { canEdit: false });
        expect(screen.getAllByTestId('layout-thing')).toHaveLength(8);
        expect(screen.getByTestId('layout-proposed')).toBeInTheDocument();
        expect(screen.queryAllByRole('button')).toEqual([]);
    });

    test('a long list is drawn a part at a time', async () => {
        const layout = layoutOf(PART);
        const crates = Array.from({ length: LAYOUT_ROWS_SHOWN + 20 }, (_, i) => piece(`crate${String(i).padStart(4, '0')}x`, [1, 1, 1]));
        await open(viewOf(PART, { layout: { ...layout, markers: [], rules: [], pieces: crates } }));
        expect(screen.getAllByTestId('layout-thing')).toHaveLength(LAYOUT_ROWS_SHOWN);
        // What is added past the end of what is drawn is drawn, with its form open.
        await pick(words.forms.what, words.shapes.BOX);
        fireEvent.click(within(screen.getByTestId('layout-add-thing')).getByRole('button', { name: words.forms.add }));
        expect(screen.getAllByTestId('layout-thing')).toHaveLength(LAYOUT_ROWS_SHOWN + 1);
        expect(screen.getByTestId('layout-thing-form')).toBeInTheDocument();
        fireEvent.click(button(/^Show more/));
        expect(screen.getAllByTestId('layout-thing')).toHaveLength(crates.length + 1);
    });

    test('every shape, marker, rule, state, part of the room and refusal has its words', () => {
        for (const [codes, table] of [[LAYOUT_SHAPES, words.shapes], [MARKER_TYPES, words.markers], [LAYOUT_RULES, words.rules], [SOLVER_STATES, words.states], [ROOM_PARTS, words.names.room], [LAYOUT_PROBLEMS, words.problems]] as const) {
            for (const code of codes) expect([code, (table as Record<string, unknown>)[code]]).toEqual([code, expect.anything()]);
        }
    });
});

test('every button that is named for what it is about says its own words too, for somebody who speaks them', async () => {
    const layout = layoutOf(PART);
    const proposedPin = { position: [1, 0, 1], rotation: [0, 0, 0, 1], receiptId: 'ckrcpt0000000000000000001' };
    const markers = layout.markers.map((m, i) => (i === 0 ? { ...m, proposedPin } : { ...m, pin: placed(2, 0, 2) }));
    await open(viewOf(PART, { layout: { ...layout, markers }, assets: [{ assetId: 'ckasst0000000000000000001', key: 'jar', name: 'Jar model', heightMetres: 1, modelOf: [JAR] }] }));
    const named = screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-label') && b.textContent);
    expect(named.length).toBeGreaterThan(12);
    expect(named.filter((b) => !b.getAttribute('aria-label')!.toLowerCase().includes(b.textContent!.trim().toLowerCase())).map((b) => b.getAttribute('aria-label'))).toEqual([]);
});

describe('making one', () => {
    test('of a level that gives its size: one button', async () => {
        const { server } = await open(viewOf(null));
        fireEvent.click(button(words.start));
        expect(await screen.findByTestId('layout-things')).toBeInTheDocument();
        expect(server.requests.at(-1)).toMatchObject({ method: 'POST', body: { baseNumber: 0 } });
        expect(server.requests.at(-1)!.body).not.toHaveProperty('size');
    });

    test('of a level with no size: it is asked for, and the offered one is used only when it is pressed', async () => {
        const { server } = await open(viewOf(null, { size: { width: null, length: null, height: null }, sizeUsable: false }));
        expect(screen.getByLabelText(/^Width/)).toHaveValue('');
        expect(button(words.forms.startWithSize)).toBeDisabled();
        fireEvent.click(button('Use 20 x 20 x 4 m'));
        expect(server.requests.filter((r) => r.method !== 'GET')).toEqual([]);
        fireEvent.change(screen.getByLabelText(/^Height/), { target: { value: '5' } });
        fireEvent.click(button(words.forms.startWithSize));
        await screen.findByTestId('layout-things');
        expect(server.requests.at(-1)!.body).toEqual({ baseNumber: 0, size: { width: 20, length: 20, height: 5 } });
    });

    test('a stored layout this version cannot read is said to be there', async () => {
        await open(viewOf(null, { number: 3 }));
        expect(screen.getByText(words.unreadable)).toBeInTheDocument();
    });

    test('a level that could not be read says so, and can be asked again', async () => {
        let asked = 0;
        mockFetch({ [`GET ${API}`]: () => (asked++ === 0 ? { status: 500, json: {} } : { json: viewOf(PART) }) });
        render(tab());
        expect(await screen.findByRole('alert')).toHaveTextContent(words.loadFailed);
        fireEvent.click(button(words.tryAgain));
        expect(await screen.findByTestId('layout-things')).toBeInTheDocument();
    });
});

describe('changing one', () => {
    const last = (server: ReturnType<typeof serve>) => server.requests.filter((r) => r.method === 'PUT').at(-1)!.body as LayoutPart & { baseNumber: number };

    test('a rule written from three choices and a figure; nothing is said to hold until it was worked out again', async () => {
        const { server } = await open(viewOf(PART));
        const form = screen.getByTestId('layout-add-rule');
        expect(within(form).getByRole('button', { name: words.forms.addRule })).toBeDisabled();
        await pick(words.forms.ruleA, 'Box 1');
        await pick(words.forms.ruleKind, words.rules.NEAR.name);
        await pick(words.forms.ruleB, 'Something to pick up: Oil jar');
        fireEvent.change(within(form).getByLabelText(words.forms.metre), { target: { value: '2.5' } });
        fireEvent.click(within(form).getByRole('checkbox'));
        fireEvent.click(within(form).getByRole('button', { name: words.forms.addRule }));
        expect(screen.getAllByTestId('layout-rule')[1]).toHaveTextContent('Box 1 is near Something to pick up: Oil jar, within 2.5 m, a wish');
        expect(screen.getByTestId('layout-badge')).toHaveTextContent(words.states.CHANGED);
        expect(screen.queryByText(words.holds)).toBeNull();
        fireEvent.click(button(words.save));
        await waitFor(() => expect(screen.getAllByText(words.holds)).toHaveLength(2));
        const sent = last(server);
        expect(sent).toMatchObject({ baseNumber: 1, seed: 1 });
        expect(sent.rules[1]).toMatchObject({ rule: 'NEAR', a: 'crate0001', b: 'oiljar001', value: 2.5, must: false });
        expect(sent.pieces.some((p) => 'solved' in p || 'proposedPin' in p)).toBe(false);
    });

    test('the floor and the walls are never the first thing of a rule, and a thing is never offered against itself', async () => {
        await open(viewOf(PART));
        fireEvent.click(chooser(words.forms.ruleA));
        await screen.findAllByRole('option');
        expect(screen.queryByRole('option', { name: words.names.room.floor })).toBeNull();
        fireEvent.click(screen.getByRole('option', { name: 'Box 1' }));
        fireEvent.click(chooser(words.forms.ruleB));
        expect(await screen.findByRole('option', { name: words.names.room.north })).toBeInTheDocument();
        expect(screen.queryByRole('option', { name: 'Box 1' })).toBeNull();
    });

    test('a thing pinned where it is, moved by its figures, and let go again', async () => {
        const { server } = await open(viewOf(PART));
        fireEvent.click(button('Pin it here: Box 1'));
        expect(row('Box 1')).toHaveTextContent(/Pinned at/);
        fireEvent.click(button('Change Box 1'));
        const form = screen.getByTestId('layout-thing-form');
        for (const [label, value] of [[words.forms.x, '2'], [words.forms.z, '-1.5'], [words.forms.turn, '90'], [words.forms.width, '1.5']]) fireEvent.change(within(form).getByLabelText(label), { target: { value } });
        fireEvent.change(within(form).getByLabelText(words.forms.x), { target: { value: 'two' } });
        expect(within(form).getByRole('button', { name: words.forms.done })).toBeDisabled();
        fireEvent.change(within(form).getByLabelText(words.forms.x), { target: { value: '2' } });
        fireEvent.click(within(form).getByRole('button', { name: words.forms.done }));
        expect(row('Box 1')).toHaveTextContent('Pinned at 2 m east, 1.5 m north, 0 m up, turned 90°.');
        fireEvent.click(button(words.save));
        await waitFor(() => expect(screen.getByTestId('layout-badge')).toHaveTextContent(words.states.SOLVED));
        const box = last(server).pieces.find((p) => p.id === 'crate0001')!;
        expect(box.size).toEqual([1.5, 1, 1]);
        expect(box.pin!.position).toEqual([2, 0, -1.5]);
        expect(box.pin!.rotation[1]).toBeCloseTo(Math.SQRT1_2, 6);
        fireEvent.click(button('Let it move: Box 1'));
        fireEvent.click(button(words.save));
        await waitFor(() => expect(last(server).pieces.find((p) => p.id === 'crate0001')!.pin).toBeNull());
    });

    test('a new door has to be one of the level’s own; the room cannot be changed, and its floor not removed', async () => {
        await open(viewOf(PART));
        await pick(words.forms.what, words.markers.EXIT);
        const add = within(screen.getByTestId('layout-add-thing')).getByRole('button', { name: words.forms.add });
        expect(add).toBeDisabled();
        await pick(words.forms.door, 'Lamp room');
        fireEvent.click(add);
        expect(screen.getAllByText(words.sharedDoor)).toHaveLength(2);
        expect(within(row(words.names.room.floor)).queryAllByRole('button')).toEqual([]);
        expect(within(row(words.names.room.north)).getAllByRole('button')).toHaveLength(1);
    });

    test('removing a thing takes its rules with it; discarding brings both back; a wall taken out can be put back', async () => {
        const { server } = await open(viewOf(PART));
        fireEvent.click(button('Remove Something to pick up: Oil jar'));
        expect(screen.queryByTestId('layout-rule')).toBeNull();
        fireEvent.click(button(words.discard));
        expect(screen.getByTestId('layout-rule')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: words.putBack })).toBeNull();
        fireEvent.click(button('Remove The north wall'));
        fireEvent.click(button(words.save));
        fireEvent.click(await screen.findByRole('button', { name: words.putBack }));
        await waitFor(() => expect(row(words.names.room.north)).toBeDefined());
        expect(server.requests.at(-1)).toMatchObject({ url: `${API}/start`, body: { baseNumber: 2 } });
    });

    test('a model is put beside its marker, and one without a height says why it cannot be', async () => {
        const asset = (over: object) => ({ assetId: 'ckasst0000000000000000001', key: 'oil-jar', name: 'Jar model', heightMetres: 0.8, modelOf: [JAR], ...over });
        const { server, page } = await open(viewOf(PART, { assets: [asset({})] }));
        fireEvent.click(button('Put its model here: Jar model, beside Something to pick up: Oil jar'));
        expect(row('Model of Jar model')).toBeDefined();
        expect(screen.getAllByTestId('layout-rule')[1]).toHaveTextContent('Model of Jar model is next to Something to pick up: Oil jar, within 0.5 m, must');
        fireEvent.click(button(words.save));
        await waitFor(() => expect(last(server).pieces.at(-1)).toMatchObject({ what: { assetId: 'ckasst0000000000000000001' }, size: [0.4, 0.8, 0.4] }));
        page.unmount();
        await open(viewOf(PART, { assets: [asset({ heightMetres: null })] }));
        expect(button('Put its model here: Jar model, beside Something to pick up: Oil jar')).toBeDisabled();
        expect(screen.getByText(words.modelNoHeight)).toBeInTheDocument();
    });

    test('another arrangement is another seed', async () => {
        const { server } = await open(viewOf(PART));
        fireEvent.click(button(words.another));
        await waitFor(() => expect(last(server)).toMatchObject({ seed: 2 }));
    });

    test('a place somebody gave a thing by hand: accepted or rejected one at a time, and not while changes wait', async () => {
        const layout = layoutOf(PART);
        const proposedPin = { position: [1, 0, 1], rotation: [0, 0, 0, 1], receiptId: 'ckrcpt0000000000000000001' };
        const { server } = await open(viewOf(PART, { layout: { ...layout, markers: layout.markers.map((m) => ({ ...m, proposedPin })) } }), {}, { [`POST ${API}/pins`]: () => ({ json: viewOf(PART, { number: 2 }) }) });
        expect(within(screen.getByTestId('layout-proposed')).getAllByRole('listitem')).toHaveLength(2);
        expect(screen.getByTestId('layout-proposed')).toHaveTextContent('Door: Lamp room: 1 m east, 1 m south, 0 m up, turned 0°');
        fireEvent.click(button('Pin it here: Box 1'));
        expect(button('Accept the new place of Door: Lamp room')).toBeDisabled();
        fireEvent.click(button(words.discard));
        fireEvent.click(button('Reject the new place of Door: Lamp room'));
        await waitFor(() => expect(server.requests.at(-1)!.body).toEqual({ baseNumber: 1, id: 'door00001', decision: 'REJECT' }));
    });

    test('out of date: what would be added, taken out and resized is said before the button is pressed', async () => {
        const { server } = await open(viewOf(PART, { outOfDate: true, update: { added: [subject({ name: 'Rusty key' })], removed: ['door00001'], resized: true } }));
        expect(screen.getByTestId('layout-out-of-date')).toHaveTextContent(/Rusty key would be added\.Door: Lamp room would be taken out\.The size of/);
        fireEvent.click(button(words.outOfDate.update));
        await waitFor(() => expect(screen.queryByTestId('layout-out-of-date')).toBeNull());
        expect(server.requests.at(-1)).toMatchObject({ method: 'POST', url: `${API}/start` });
    });
});

describe('what is not saved', () => {
    test('a save over somebody else’s is refused: theirs can be shown, or mine saved over it, and nothing is sent by itself', async () => {
        let number = 4;
        const conflict = { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_CONFLICT', currentNumber: number, baseNumber: 1 } } } };
        const bodies: Array<{ baseNumber: number }> = [];
        await open(viewOf(PART), {}, {
            [`GET ${API}`]: () => ({ json: viewOf(PART, { number: bodies.length ? number : 1 }) }),
            [`PUT ${API}`]: (_u: string, body: unknown) => {
                bodies.push(body as { baseNumber: number });
                return bodies.at(-1)!.baseNumber === number ? { json: viewOf(PART, { number: ++number }) } : conflict;
            },
        });
        fireEvent.click(button('Remove Box 1'));
        fireEvent.click(button(words.save));
        expect(await screen.findByTestId('layout-conflict')).toHaveTextContent(words.conflict);
        expect(bodies).toHaveLength(1);
        expect(button(words.save)).toBeDisabled();
        expect(screen.queryByText(/Box 1/)).toBeNull();
        fireEvent.click(button(words.keepMine));
        await waitFor(() => expect(screen.queryByTestId('layout-conflict')).toBeNull());
        expect(bodies.map((b) => b.baseNumber)).toEqual([1, 4]);
    });

    test('a refused layout says what is wrong with which row, and keeps what was changed', async () => {
        const refusal = { status: 400, json: { error: { code: 'VALIDATION', message: 'x', details: { reason: 'LAYOUT_REFUSED', problems: [{ code: 'SIZE_OUT_OF_RANGE', id: 'crate0001' }] } } } };
        await open(viewOf(PART), {}, { [`PUT ${API}`]: () => refusal });
        fireEvent.click(button('Pin it here: Box 1'));
        fireEvent.click(button(words.save));
        expect(await screen.findByTestId('layout-error')).toHaveTextContent('Box 1 is too small or too large.');
        expect(row('Box 1')).toHaveTextContent(/Pinned at/);
    });

    test('the tab is read again each time it is opened, after the page’s own edits, but never over what is not saved', async () => {
        const server = serve(viewOf(PART));
        const reads = () => server.requests.filter((r) => r.method === 'GET').length;
        const order: string[] = [];
        const beforeRead = async () => { order.push(`flush before read ${reads() + 1}`); };
        const { rerender } = render(tab({ beforeRead }));
        await screen.findByTestId('layout-things');
        rerender(tab({ beforeRead, open: false }));
        rerender(tab({ beforeRead }));
        await waitFor(() => expect(reads()).toBe(2));
        expect(order).toEqual(['flush before read 1', 'flush before read 2']);
        await act(async () => {});
        fireEvent.click(button('Pin it here: Box 1'));
        rerender(tab({ beforeRead, open: false }));
        rerender(tab({ beforeRead }));
        await act(async () => {});
        expect(reads()).toBe(2);
        expect(row('Box 1')).toHaveTextContent(/Pinned at/);
    });

    test('a read that comes late, or fails late, takes nothing away', async () => {
        const waiting: Array<(reply: { status?: number; json: unknown }) => void> = [];
        let first = true;
        serve(viewOf(PART), { [`GET ${API}`]: () => (first ? ((first = false), { json: viewOf(PART) }) : new Promise((done) => waiting.push(done))) });
        const { rerender } = render(tab());
        await screen.findByTestId('layout-things');
        const reopen = async (nth: number) => {
            rerender(tab({ open: false }));
            rerender(tab());
            await waitFor(() => expect(waiting).toHaveLength(nth));
        };
        // Overtaken by a save: the older answer is not shown over the newer layout.
        await reopen(1);
        fireEvent.click(button('Remove Box 1'));
        fireEvent.click(button(words.save));
        await waitFor(() => expect(screen.getByTestId('layout-badge')).toHaveTextContent(words.states.SOLVED));
        await act(async () => waiting[0]({ json: viewOf(PART) }));
        expect(screen.queryByText(/Box 1/)).toBeNull();
        // Failed while something was being changed: it stays.
        await reopen(2);
        fireEvent.click(button('Remove Something to pick up: Oil jar'));
        await act(async () => waiting[1]({ status: 500, json: {} }));
        expect(screen.getByTestId('layout-badge')).toHaveTextContent(words.states.CHANGED);
    });

    test('a link away asks first while something is not saved, and not otherwise', async () => {
        await open(viewOf(PART));
        const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
        const link = document.body.appendChild(Object.assign(document.createElement('a'), { href: '/w/ada/books' }));
        const click = () => { const e = new MouseEvent('click', { bubbles: true, cancelable: true }); link.addEventListener('click', (x) => x.preventDefault(), { once: true }); link.dispatchEvent(e); };
        click();
        expect(confirm).not.toHaveBeenCalled();
        fireEvent.click(button('Pin it here: Box 1'));
        click();
        expect(confirm).toHaveBeenCalledWith(words.leave);
        link.remove();
        confirm.mockRestore();
    });
});
