/**
 * "Does the money add up" as it is drawn (12.7, D74): each finding in words, with the figures it rests on and a link to
 * every entry it names; what the plays take for granted, said beside the box that changes it; and the figures as a table as
 * well as a picture. It is never said that a game's money is right.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { EconomySection } from '@/components/game/economy/EconomySection';
import { getTemplate } from '@/lib/bible/templates';
import { economyView } from '@/lib/game/economy/view';
import { ECONOMY_FINDINGS, type EconomyView } from '@/lib/game/economy/vocabulary';
import { gameOfCase, structureCases } from '@/lib/game/structure/evals/eval-set';
import { STRUCTURE_KINDS, type StructureKind } from '@/lib/game/structure/vocabulary';
import en from '../../messages/game/en.json';
import { economyShown, judge, mechanic, resource, ROUND } from '../helpers/economy-games';
import { flowLabels } from '../helpers/flow-labels';
import { gameOf, type EntrySpec, type LinkSpec } from '../helpers/structure-games';

// jsdom gives everything no size, and the chart draws nothing without one.
jest.mock('@visx/responsive', () => ({ ...jest.requireActual<object>('@visx/responsive'), ParentSize: ({ children }: { children: (size: { width: number; height: number }) => ReactNode }) => <div>{children({ width: 640, height: 220 })}</div> }));

const kindLabels = Object.fromEntries(STRUCTURE_KINDS.map((k) => [k, getTemplate(k).label])) as Record<StructureKind, string>;
const draw = (economy: EconomyView) => render(<EconomySection workspaceSlug="ada" bookId="game_1" economy={economy} kindLabels={kindLabels} flowLabels={flowLabels} />);
const group = (title: string) => screen.getByRole('group', { name: title });
const text = (el: Element) => el.textContent!.replace(/\s+/g, ' ').trim();

const cast = mechanic('cast', { mana: 10 });
const entries: EntrySpec[] = [ROUND, cast.entry, ['rat', 'ENEMY'], ['sword', 'ITEM'], ['ship', 'ITEM'], ['coat', 'ITEM'], resource('mana'), resource('coin', { cap: 90, startAmount: 5 }), resource('dust'), resource('oil')];
const links: LinkSpec[] = [
    ...cast.links,
    ['round', 'pays_out', 'coin', null, 10],
    ['coin', 'pays_for', 'sword', null, 500],
    ['round', 'pays_out', 'dust', null, 1],
    ['dust', 'pays_for', 'ship', null, 9_000],
    ['round', 'pays_out', 'oil'],
    ['coat', 'earned_from', 'rat', null, 1, 15],
];
const game = gameOf(entries, links);

const realFetch = global.fetch;
afterEach(() => {
    global.fetch = realFetch;
});
/** The economy's route, answering what `answer` says, one body at a time. */
function route(answer: (times: number) => Promise<EconomyView | null>) {
    const asked: { url: string; body: unknown }[] = [];
    global.fetch = (async (url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string) as { times: number };
        asked.push({ url: String(url), body });
        const view = await answer(body.times);
        return { ok: view !== null, status: view === null ? 500 : 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => view ?? {}, text: async () => JSON.stringify(view ?? {}) } as unknown as Response;
    }) as typeof fetch;
    return asked;
}

it('says each finding in words, with its figures and a link to every entry, and how sure it is', async () => {
    const { container } = draw(economyShown(game));
    const never = group('No run can pay this price');
    expect(within(never).getByText('In these runs')).toBeInTheDocument();
    expect(within(never).getAllByTestId('economy-finding').map(text)).toEqual([
        'ship (Item)It costs 9,000, and no run ever held more than 300, of:dust (Resource)',
        'sword (Item)It costs 500, and the player can hold 90 at the most, of:coin (Resource)',
    ]);
    const source = group('Nothing gives any more of it');
    expect(within(source).getByText('As it is written')).toBeInTheDocument();
    expect(text(within(source).getByTestId('economy-finding'))).toBe('mana (Resource)The player begins with 0, and it is taken by:cast (Mechanic)');
    expect(within(source).getByRole('link', { name: 'cast (Mechanic)' })).toHaveAttribute('href', '/w/ada/books/game_1/elements/cast');
    expect(text(within(group('The player can never afford to do this')).getByTestId('economy-finding'))).toBe('cast (Mechanic)There was never enough of:mana (Resource)');
    expect(text(within(group('The player is full, and more is given')).getByTestId('economy-finding'))).toBe('coin (Resource)The player can hold 90. More was given than that in 200 of 200 runs.');
    expect(await axe(container)).toHaveNoViolations();
});

it('gives the figures as a table, for every resource: one with no amount is not assessed, never nought', () => {
    draw(economyShown(game));
    const rows = within(screen.getByTestId('economy-resources')).getAllByRole('row').slice(1).map((r) => [...r.children].map(text));
    expect(rows).toEqual([
        ['coin (Resource)', '5', '90', '90', '90', '90'],
        ['dust (Resource)', '0', '300', '300', '300', 'No limit written'],
        ['mana (Resource)', '0', '0', '0', '0', 'No limit written'],
        ['oil (Resource)Not assessed. No link says how many are given or taken.', 'Not assessed.', 'No limit written'],
    ]);
    const left = screen.getByTestId('economy-left-out');
    expect(within(left).getByRole('link', { name: 'round pays out oil' })).toHaveAttribute('href', '/w/ada/books/game_1/elements/round');
});

it('draws one resource round by round, and gives the same figures as a table; another is a choice away', async () => {
    draw(economyShown(game));
    // A band and a line, in one colour; no scale of its own for a line nobody draws.
    await waitFor(() => expect(screen.getByTestId('economy-spread').querySelectorAll('path')).toHaveLength(2));
    const chart = screen.getByTestId('economy-chart');
    expect(chart).toHaveAttribute('aria-hidden', 'true');
    expect([...chart.querySelectorAll('.visx-axis-bottom .visx-axis-tick')].map((x) => x.textContent)).toEqual(['0', '50', '100', '150', '200', '250', '300']);
    const rounds = () => within(screen.getByTestId('economy-rounds')).getAllByRole('row', { hidden: true }).slice(1).map((r) => [...r.children].map(text));
    expect(rounds()).toHaveLength(31);
    expect([rounds()[0], rounds()[1], rounds().at(-1)]).toEqual([['0', '5', '5', '5'], ['10', '90', '90', '90'], ['300', '90', '90', '90']]);
    fireEvent.click(screen.getByRole('combobox', { name: 'Show the rounds of: coin' }));
    fireEvent.click(await screen.findByRole('option', { name: /dust/ }));
    await waitFor(() => expect(rounds()[1]).toEqual(['10', '10', '10', '10']));
    expect(screen.getByRole('combobox', { name: 'Show the rounds of: dust' })).toBeInTheDocument();
});

it('works out the chance of a reward', () => {
    draw(economyShown(game));
    const row = within(screen.getByTestId('economy-drops')).getAllByRole('row')[1]!;
    expect([...row.children].map(text)).toEqual(['coat (Item)', 'rat (Enemy)', '1.5 %', '7.2 %', '14.0 %', '26.0 %', '53.0 %', '77.9 %']);
});

describe('the times a round', () => {
    it('are said beside the box; another number plays the rounds again, says so, and the page shows what came of it', async () => {
        const asked = route(async (times) => economyShown(gameOf([ROUND, ['rat', 'ENEMY'], resource('coin')], [['coin', 'earned_from', 'rat', null, 1]]), times));
        draw(economyShown(gameOf([ROUND, ['rat', 'ENEMY'], resource('coin')], [['coin', 'earned_from', 'rat', null, 1]])));
        const last = () => text(within(screen.getByTestId('economy-resources')).getAllByRole('row')[1]!.children[3]!);
        expect(last()).toBe('300');
        const box = screen.getByLabelText('Times a round a reward is paid');
        expect(box).toHaveValue('1');
        fireEvent.change(box, { target: { value: '4' } });
        fireEvent.submit(box.closest('form')!);
        await waitFor(() => expect(last()).toBe('1,200'));
        expect(asked).toEqual([{ url: '/api/w/ada/books/game_1/structure/economy', body: { times: 4 } }]);
        expect(screen.getByRole('status')).toHaveTextContent('Played again');
    });

    it.each(['', '0', '21', '1.5', '-2', 'two', '1e1'])('“%s” is refused by the box, and nothing is asked', (typed) => {
        const asked = route(async () => null);
        draw(economyShown(game));
        const box = screen.getByLabelText('Times a round a reward is paid');
        fireEvent.change(box, { target: { value: typed } });
        fireEvent.submit(box.closest('form')!);
        expect(screen.getByText('Write a whole number from 1 to 20.')).toBeInTheDocument();
        expect(box).toHaveAttribute('aria-invalid', 'true');
        expect(asked).toEqual([]);
    });

    it('one play at a time, and one that fails leaves what was shown and says so', async () => {
        let fail!: () => void;
        const asked = route(() => new Promise((resolve) => { fail = () => resolve(null); }));
        draw(economyShown(game));
        const press = screen.getByRole('button', { name: 'Play the rounds again' });
        fireEvent.click(press);
        await waitFor(() => expect(asked).toHaveLength(1));
        fireEvent.click(press);
        expect(screen.getByRole('status')).toHaveTextContent('Playing the rounds…');
        await act(async () => fail());
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The rounds could not be played.'));
        expect(asked).toHaveLength(1);
        expect(group('No run can pay this price')).toBeInTheDocument();
    });
});

describe('what was not played', () => {
    it.each([
        ['CUT', gameOf(entries, links, { cut: true }), 'Not fully checked.'],
        ['NO_FLOWS', gameOf([ROUND, resource('coin')], []), 'No link says that anything gives or takes a resource.'],
        ['NO_NUMBERS', gameOf([ROUND, resource('coin')], [['round', 'pays_out', 'coin']]), 'none says how many'],
        ['NO_LOOP', gameOf([resource('coin'), ['rat', 'ENEMY']], [['coin', 'earned_from', 'rat', null, 1]]), 'The game has no core loop'],
    ])('%s is said in words, with no figures, no box and no finding', async (_reason, unplayed, words) => {
        const { container } = draw(economyShown(unplayed));
        expect(screen.getByTestId('economy-not-assessed')).toHaveTextContent(words);
        expect(screen.queryByTestId('economy-nothing')).toBeNull();
        expect(screen.queryByTestId('economy-resources')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Play the rounds again' })).toBeNull();
        expect(screen.getAllByTestId('economy-check').map((li) => [li.dataset.check, li.dataset.state])).toEqual(ECONOMY_FINDINGS.map((id) => [id, 'NOT_ASSESSED']));
        expect(await axe(container)).toHaveNoViolations();
    });

    it('stopped early says after how many rounds, and not one round says that', () => {
        const { unmount } = draw(economyView(judge(entries, links, { workMax: 300_000 }), 1));
        expect(screen.getByTestId('economy-stopped')).toHaveTextContent(/^Stopped early after \d+ rounds of 300/);
        unmount();
        draw(economyView(judge(entries, links, { workMax: 100 }), 1));
        expect(screen.getByTestId('economy-stopped')).toHaveTextContent('Not one round could be played');
        expect(screen.queryByTestId('economy-resources')).toBeNull();
    });
});

it('nothing found says those words, over how many, and never that the money is right', () => {
    const { container } = draw(economyShown(gameOf([ROUND, resource('coin', { cap: 1_000 })], [['round', 'pays_out', 'coin', null, 1]])));
    expect(screen.getByTestId('economy-nothing')).toHaveTextContent('The checks of the rounds found nothing');
    expect(container.textContent).not.toMatch(/balanc|no problems|all good|passed/i);
});

it('rounds that could check nothing never say that nothing was found', () => {
    // The loop is there, and the one mechanic that gives anything is not in it.
    draw(economyShown(gameOf([ROUND, ['hunt', 'MECHANIC'], resource('hide')], [['hunt', 'produces', 'hide', null, 5]])));
    expect(screen.getAllByTestId('economy-check').map((li) => li.dataset.state)).toEqual(ECONOMY_FINDINGS.map(() => 'NOT_ASSESSED'));
    expect(screen.getByTestId('economy-nothing')).toHaveTextContent('Nothing could be checked over these rounds');
    expect(screen.getByTestId('economy')).not.toHaveTextContent('found nothing');
});

it('no words of a game say that anything is balanced', () => {
    expect(JSON.stringify(en)).not.toMatch(/balanc|no problems/i);
});

it('words every game of the set: each finding under its heading, no key left bare, every entry named by a link', () => {
    for (const c of structureCases) {
        const economy = economyShown(gameOfCase(c));
        const { container, unmount } = draw(economy);
        expect([c.id, screen.queryAllByTestId('economy-finding').length]).toEqual([c.id, economy.findings.length]);
        expect([c.id, container.textContent!.match(/game\.economy|undefined|NaN|\{[a-z]+\}/)]).toEqual([c.id, null]);
        const linked = new Set([...container.querySelectorAll('a[href*="/elements/"]')].map((a) => a.getAttribute('href')!.split('/').pop()));
        for (const f of economy.findings) for (const e of [f.entry, ...f.others.shown]) expect([c.id, e.id, linked.has(e.id)]).toEqual([c.id, e.id, true]);
        unmount();
    }
});
