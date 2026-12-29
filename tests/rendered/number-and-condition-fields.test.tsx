/**
 * The number box and the condition builder (12.3, D74), on the element page and the relation sheet, with a template of the
 * tests' own: the unit is printed and never typed, an empty box is not 0, what the field does not take is said and not
 * sent; a condition is built from entries picked by name, and one that needs a deleted entry says so and links to its
 * field.
 */
jest.mock('@/lib/bible/templates/setting.json', () => jest.requireActual('../helpers/number-and-condition-templates').levelTemplate());
jest.mock('@/lib/bible/condition-kinds', () => jest.requireActual('../helpers/number-and-condition-templates').storyConditionKinds());
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/elements/el_1',
    useSearchParams: () => new URLSearchParams(),
}));

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { ConditionBuilder } from '@/components/bible/ConditionBuilder';
import type { ConditionContext, KnownEntry } from '@/components/bible/condition-context';
import { ElementPage } from '@/components/bible/ElementPage';
import { FieldEditor } from '@/components/bible/FieldEditor';
import { RelationSheet } from '@/components/bible/RelationSheet';
import { ElementSheet } from '@/components/canvas/ElementSheet';
import { AUTOSAVE_DEBOUNCE_MS } from '@/components/bible/use-element-autosave';
import type { Condition } from '@/lib/bible/condition';
import type { FieldDef } from '@/lib/bible/template-schema';
import { MINUTES, NEEDS, SPEED } from '../helpers/number-and-condition-templates';
import { API, elementView, KIND_LABELS, mockFetch, pageProps } from '../helpers/bible-ui';

beforeAll(() => {
    Document.prototype.elementFromPoint = () => null;
});

const minutes = MINUTES as unknown as FieldDef;
const speed = SPEED as unknown as FieldDef;
const needs = NEEDS as unknown as FieldDef;
const HOOK: KnownEntry = { id: 'el_hook', name: 'Grapple Hook', kind: 'OBJECT' };
const LAMP: KnownEntry = { id: 'el_lamp', name: 'Lamp', kind: 'OBJECT' };
const ROPE: KnownEntry = { id: 'el_rope', name: 'Rope', kind: 'OBJECT' };
const has = (id: string, atLeast = 1) => ({ is: 'HAS' as const, id, atLeast });
const hookOrBoth: Condition = { any: [has(HOOK.id), { all: [has(LAMP.id), has(ROPE.id)] }] };

function context(over: Partial<ConditionContext> = {}, known: KnownEntry[] = [HOOK, LAMP, ROPE]): ConditionContext {
    return { workspaceSlug: 'ada', bookId: 'book_1', entries: new Map(known.map((e) => [e.id, e])), names: new Map(known.map((e) => [e.id, e.name])), openers: null, onPick: jest.fn(), ...over };
}

describe('the number box', () => {
    const box = () => screen.getByRole('textbox') as HTMLInputElement;

    it('prints the unit beside the box, and reports the figure as a number', () => {
        const onChange = jest.fn();
        render(<FieldEditor def={minutes} value={null} onChange={onChange} readOnly={false} />);
        expect(screen.getByTestId('field-unit-play_minutes')).toHaveTextContent('minutes');
        fireEvent.change(box(), { target: { value: '12' } });
        expect(onChange).toHaveBeenLastCalledWith(12);
    });

    it('0 is a figure and an empty box is none, and they read differently', () => {
        const onChange = jest.fn();
        const { unmount } = render(<FieldEditor def={minutes} value={12} onChange={onChange} readOnly={false} />);
        fireEvent.change(box(), { target: { value: '0' } });
        expect(onChange).toHaveBeenLastCalledWith(0);
        fireEvent.change(box(), { target: { value: '' } });
        expect(onChange).toHaveBeenLastCalledWith(null);
        unmount();
        const { rerender } = render(<FieldEditor def={minutes} value={0} onChange={onChange} readOnly />);
        expect(screen.getByText('0 minutes')).toBeInTheDocument();
        rerender(<FieldEditor def={minutes} value={null} onChange={onChange} readOnly />);
        expect(screen.getByText('Not set')).toBeInTheDocument();
        expect(screen.queryByText(/^0/)).toBeNull();
    });

    it.each([
        ['601', /outside 0 to 600/],
        ['1.5', /whole number/],
    ])('%s is refused in words, and what stood before is what the page keeps', (typed, words) => {
        const onChange = jest.fn();
        render(<FieldEditor def={minutes} value={30} onChange={onChange} readOnly={false} />);
        fireEvent.focus(box());
        fireEvent.change(box(), { target: { value: typed } });
        expect(screen.getByText(words)).toBeInTheDocument();
        expect(onChange).toHaveBeenLastCalledWith(30);
        // The author's keystrokes stay on screen to be mended.
        expect(box()).toHaveValue(typed);
    });

    it('what is not a number is said once the box is left, never on the way to one', () => {
        const onChange = jest.fn();
        render(<FieldEditor def={speed} value={null} onChange={onChange} readOnly={false} />);
        fireEvent.change(box(), { target: { value: '1.' } });
        expect(screen.queryByText(/not a number/)).toBeNull();
        fireEvent.change(box(), { target: { value: '1.2' } });
        expect(onChange).toHaveBeenLastCalledWith(1.2);
        fireEvent.change(box(), { target: { value: 'quick' } });
        fireEvent.blur(box());
        expect(screen.getByText(/not a number/)).toBeInTheDocument();
        expect(box()).toHaveAccessibleDescription(/not a number/);
    });
});

describe('a condition as it reads', () => {
    it('one sentence, with no control for a reader', () => {
        render(<FieldEditor def={needs} value={hookOrBoth} onChange={jest.fn()} readOnly conditions={context()} />);
        expect(screen.getByTestId('condition-sentence')).toHaveTextContent('Grapple Hook, or both Lamp and Rope');
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.queryByTestId('condition-broken')).toBeNull();
    });

    it('says it is broken when an entry was deleted, and never that it is met', () => {
        const { container } = render(<FieldEditor def={needs} value={hookOrBoth} onChange={jest.fn()} readOnly conditions={context({}, [HOOK, ROPE])} />);
        expect(screen.getByTestId('condition-broken')).toHaveTextContent('needs something that was deleted');
        expect(container).not.toHaveTextContent(LAMP.id);
    });

    it('says which entries no link leads from, and nothing when the links are not all known', () => {
        const { rerender } = render(<FieldEditor def={needs} value={hookOrBoth} onChange={jest.fn()} readOnly conditions={context({ openers: new Set([HOOK.id]) })} />);
        expect(screen.getByTestId('condition-unlinked')).toHaveTextContent('Lamp, Rope');
        rerender(<FieldEditor def={needs} value={hookOrBoth} onChange={jest.fn()} readOnly conditions={context({ openers: null })} />);
        expect(screen.queryByTestId('condition-unlinked')).toBeNull();
    });

    it('with no condition: "not decided" when several things open it, never "nothing is needed" while a link says one is or the links are not known', () => {
        const { rerender } = render(<FieldEditor def={needs} value={null} onChange={jest.fn()} readOnly conditions={context({ openers: new Set([HOOK.id, LAMP.id]) })} />);
        expect(screen.getByTestId('condition-empty')).toHaveTextContent(/^Not decided/);
        rerender(<FieldEditor def={needs} value={null} onChange={jest.fn()} readOnly conditions={context({ openers: new Set([HOOK.id]) })} />);
        expect(screen.getByTestId('condition-empty')).toHaveTextContent(/one entry is needed/);
        rerender(<FieldEditor def={needs} value={null} onChange={jest.fn()} readOnly conditions={context({ openers: null })} />);
        expect(screen.getByTestId('condition-empty')).toHaveTextContent(/^Not set\.$/);
        rerender(<FieldEditor def={needs} value={null} onChange={jest.fn()} readOnly conditions={context({ openers: new Set() })} />);
        expect(screen.getByTestId('condition-empty')).toHaveTextContent('Nothing is needed.');
    });
});

describe('the condition builder', () => {
    const search = (found: KnownEntry[]) => mockFetch({ [`POST ${API}/elements/page`]: { json: { elements: found, nextCursor: null } } });

    async function pick(user: ReturnType<typeof userEvent.setup>, trigger: HTMLElement, name: string) {
        await user.click(trigger);
        await user.click(await screen.findByRole('option', { name: new RegExp(name) }));
    }

    it('builds one from entries picked by name; the search asks only for kinds a condition may name', async () => {
        const user = userEvent.setup();
        const { requests } = search([HOOK, LAMP]);
        const onChange = jest.fn();
        const ctx = context({}, [HOOK, LAMP]);
        render(<ConditionBuilder value={null} onChange={onChange} context={ctx} label="What opens it" />);
        await user.click(screen.getByRole('button', { name: 'Add an entry to What opens it' }));
        // A row with nothing picked is not part of the condition.
        expect(onChange).not.toHaveBeenCalled();
        await pick(user, screen.getByRole('combobox', { name: 'Choose an entry for What opens it, row 1' }), 'Grapple Hook');
        expect(onChange).toHaveBeenLastCalledWith(has(HOOK.id));
        expect(ctx.onPick).toHaveBeenCalledWith(HOOK);
        expect(new Set((requests[0].body as { kinds: string[] }).kinds)).toEqual(new Set(['OBJECT', 'PLOT_BEAT', 'SETTING']));
        await user.click(screen.getByRole('button', { name: 'Add an entry to What opens it' }));
        await pick(user, screen.getByRole('combobox', { name: 'Choose an entry for What opens it, row 2' }), 'Lamp');
        expect(onChange).toHaveBeenLastCalledWith({ all: [has(HOOK.id), has(LAMP.id)] });
        await user.click(within(screen.getByRole('radiogroup', { name: 'How the rows of What opens it combine' })).getByRole('radio', { name: 'Any of' }));
        expect(onChange).toHaveBeenLastCalledWith({ any: [has(HOOK.id), has(LAMP.id)] });
        // No id is typed or shown.
        expect(document.body).not.toHaveTextContent(HOOK.id);
    });

    it('edits an inner list, counts what can be counted, and taking every row away is no condition', async () => {
        const user = userEvent.setup();
        const onChange = jest.fn();
        const { container } = render(<ConditionBuilder value={hookOrBoth} onChange={onChange} context={context()} label="What opens it" />);
        expect(screen.getAllByTestId('condition-inner')).toHaveLength(1);
        const count = screen.getByRole('textbox', { name: 'How many are needed for What opens it, row 2, row 1' });
        fireEvent.change(count, { target: { value: '3' } });
        expect(onChange).toHaveBeenLastCalledWith({ any: [has(HOOK.id), { all: [has(LAMP.id, 3), has(ROPE.id)] }] });
        // Half of one is not a count: it is not reported, and the box goes back to the last that was.
        fireEvent.change(count, { target: { value: '1.5' } });
        fireEvent.blur(count);
        expect(count).toHaveValue('3');
        expect(onChange).toHaveBeenCalledTimes(1);
        // The last level holds entries alone.
        expect(within(screen.getByTestId('condition-inner')).queryByRole('button', { name: 'Add a list' })).toBeNull();
        expect(await axe(container)).toHaveNoViolations();
        await user.click(screen.getByRole('button', { name: 'Remove What opens it, row 2' }));
        expect(onChange).toHaveBeenLastCalledWith(has(HOOK.id));
        await user.click(screen.getByRole('button', { name: 'Remove What opens it, row 1' }));
        expect(onChange).toHaveBeenLastCalledWith(null);
    });

    it('keeps the row of a deleted entry, said as such, until the author takes it away', async () => {
        const user = userEvent.setup();
        const onChange = jest.fn();
        render(<ConditionBuilder value={hookOrBoth} onChange={onChange} context={context({}, [HOOK, ROPE])} label="What opens it" />);
        expect(screen.getByText('An entry that was deleted')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Add an entry to What opens it' }));
        expect(onChange).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Remove What opens it, row 2, row 1' }));
        expect(onChange).toHaveBeenLastCalledWith({ any: [has(HOOK.id), has(ROPE.id)] });
    });
});

describe('on the pages', () => {
    const level = (values: Record<string, unknown>, over: object = {}) => elementView({ kind: 'SETTING', name: 'Quarry', values: values as never, ...over });

    it('the element page names each field that needs something deleted, linked to where the field is', async () => {
        mockFetch({});
        await act(async () => {
            render(<ElementPage {...pageProps({ element: level({ entry_needs: hookOrBoth }, { conditionEntries: [HOOK, ROPE] }) })} />);
        });
        const link = within(screen.getByTestId('broken-conditions')).getByRole('link', { name: 'What opens it' });
        expect(link).toHaveAttribute('href', '#field-entry_needs');
        expect(document.getElementById('field-entry_needs')).not.toBeNull();
        expect(screen.getByTestId('broken-conditions')).toHaveTextContent('needs something that was deleted');
    });

    it('a map’s element sheet and a relation’s sheet name it too', async () => {
        const door = { id: 'rel_1', type: 'leads_to', label: 'leads to', from: { id: 'el_1', name: 'Quarry', kind: 'SETTING' }, to: { id: 'el_2', name: 'Gatehouse', kind: 'SETTING' }, note: null, fields: [{ field: { ...NEEDS, key: 'needs', label: 'What the door needs' }, value: has(LAMP.id) }], versionNumber: 2, versions: [], conditionEntries: [], opening: [] };
        mockFetch({ [`GET ${API}/elements/el_1`]: { json: { element: level({ entry_needs: hookOrBoth }, { conditionEntries: [HOOK, ROPE] }) } }, [`GET ${API}/relations/rel_1`]: { json: { relation: door } } });
        const { unmount } = render(<ElementSheet open onOpenChange={jest.fn()} workspaceSlug="ada" bookId="book_1" elementId="el_1" fieldDefs={{ SETTING: [needs] }} kindLabels={KIND_LABELS} canEdit={false} />);
        const onSheet = await screen.findByTestId('broken-conditions');
        expect(within(onSheet).getByRole('link', { name: 'What opens it' })).toHaveAttribute('href', '#field-entry_needs');
        expect(screen.getByTestId('condition-sentence')).toHaveTextContent('something that was deleted');
        unmount();
        render(<RelationSheet open onOpenChange={jest.fn()} workspaceSlug="ada" bookId="book_1" relationId="rel_1" title="leads to Gatehouse" canEdit={false} />);
        expect(within(await screen.findByTestId('broken-conditions')).getByRole('link', { name: 'What the door needs' })).toHaveAttribute('href', '#field-needs');
    });

    it('a figure it does not take is never sent: the save carries the one that stood', async () => {
        jest.useFakeTimers();
        try {
            const url = `${API}/elements/el_1/fields`;
            const { requests } = mockFetch({ [`PUT ${url}`]: { json: { element: { ...level({ play_minutes: 30 }), changedKeys: [] } } } });
            render(<ElementPage {...pageProps({ element: level({ play_minutes: 30 }) })} />);
            const box = screen.getByTestId('field-number-play_minutes');
            fireEvent.focus(box);
            fireEvent.change(box, { target: { value: '60' } });
            fireEvent.change(box, { target: { value: '601' } });
            await act(async () => {
                jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
            });
            expect(requests.filter((r) => r.method === 'PUT').map((r) => r.body)).toEqual([{ fields: [{ key: 'play_minutes', value: 30 }], baseVersion: 3 }]);
        } finally {
            jest.useRealTimers();
        }
    });

    it('a relation’s sheet edits both, and says what its door needs of the entry it leads to', async () => {
        const fields = [
            { field: { ...MINUTES, key: 'distance', label: 'Distance', unit: 'metre' }, value: 40 },
            { field: { ...NEEDS, key: 'needs', label: 'What the door needs' }, value: has(LAMP.id) },
        ];
        const relation = {
            id: 'rel_1',
            type: 'leads_to',
            label: 'leads to',
            from: { id: 'el_1', name: 'Quarry', kind: 'SETTING' },
            to: { id: 'el_2', name: 'Gatehouse', kind: 'SETTING' },
            note: null,
            fields,
            versionNumber: 2,
            versions: [],
            conditionEntries: [LAMP],
            opening: [{ type: 'opened_by', fromElementId: 'el_2', toElementId: HOOK.id }],
        };
        const { requests } = mockFetch({ [`GET ${API}/relations/rel_1`]: { json: { relation } }, [`PUT ${API}/relations/rel_1/fields`]: { json: { relation: { ...relation, versionNumber: 3 } } } });
        render(<RelationSheet open onOpenChange={jest.fn()} workspaceSlug="ada" bookId="book_1" relationId="rel_1" title="leads to Gatehouse" canEdit />);
        const sheet = await screen.findByTestId('relation-sheet');
        expect(within(sheet).getByTestId('condition-sentence')).toHaveTextContent('Lamp');
        expect(within(sheet).getByTestId('condition-unlinked')).toHaveTextContent('Lamp');
        expect(within(sheet).getByTestId('field-unit-distance')).toHaveTextContent('metres');
        fireEvent.change(within(sheet).getByTestId('field-number-distance'), { target: { value: '0' } });
        fireEvent.click(document.getElementById('relation-sheet-save')!);
        await waitFor(() => expect(requests.find((r) => r.method === 'PUT')?.body).toEqual({ baseVersion: 2, fields: [{ key: 'distance', value: 0 }] }));
    });
});
