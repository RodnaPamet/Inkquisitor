/**
 * "Does it hang together" as it is drawn (12.7, D74): every finding by its words, with a link to each entry it names and
 * its path or its ring; how sure it is, as a word; and what was checked, over how many, or why not. With nothing found it
 * says those words, and never that the game is well.
 */
import { render, screen, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { StructurePage } from '@/components/game/structure/StructurePage';
import { getTemplate } from '@/lib/bible/templates';
import { gameOfCase, structureCases } from '@/lib/game/structure/evals/eval-set';
import { checkStructure } from '@/lib/game/structure/checks';
import type { StructureGame } from '@/lib/game/structure/game';
import { structureView } from '@/lib/game/structure/view';
import { STRUCTURE_FINDINGS, STRUCTURE_KINDS, STRUCTURE_SHOWN_MAX, type StructureKind } from '@/lib/game/structure/vocabulary';
import { economyShown } from '../helpers/economy-games';
import { flowLabels } from '../helpers/flow-labels';
import { ENDING, gameOf, has, START, type EntrySpec, type LinkSpec } from '../helpers/structure-games';

const kindLabels = Object.fromEntries(STRUCTURE_KINDS.map((k) => [k, getTemplate(k).label])) as Record<StructureKind, string>;
const draw = (game: StructureGame, unknown = 0) => render(<StructurePage workspaceSlug="ada" book={{ id: 'game_1', title: 'The Drowned Bell' }} view={{ ...structureView(checkStructure(game), unknown), economy: economyShown(game) }} kindLabels={kindLabels} flowLabels={flowLabels} />);
const group = (title: string) => screen.getByRole('group', { name: title });
const text = (el: Element) => el.textContent!.replace(/\s+/g, ' ').trim();

const sound: EntrySpec[] = [['hall', 'LEVEL', START], ['yard', 'LEVEL', ENDING]];

it('names a ring step by step, each entry a link to where it is changed', async () => {
    const { container } = draw(gameOf([...sound, ['vault', 'LEVEL', ENDING], ['key', 'ITEM']], [['hall', 'leads_to', 'yard'], ['hall', 'leads_to', 'vault', has('key')], ['key', 'opens', 'vault'], ['key', 'found_in', 'vault']]));
    const found = group('What opens it may lie behind it');
    expect(within(found).getByText('Possible')).toBeInTheDocument();
    const steps = within(within(found).getByRole('list', { name: 'How it goes round' })).getAllByRole('listitem');
    expect(steps.map(text)).toEqual(['The way from hall (Level) to vault (Level) needs key', 'key (Item) is found in vault', 'vault (Level) is reached by the way from hall to vault']);
    expect(within(found).getAllByRole('link', { name: 'key (Item)' })[0]).toHaveAttribute('href', '/w/ada/books/game_1/elements/key');
    expect(await axe(container)).toHaveNoViolations();
});

it('shows one way to a place the game stops at, and says it is certain', () => {
    draw(gameOf([...sound, ['stair', 'LEVEL'], ['pit', 'LEVEL']], [['hall', 'leads_to', 'yard'], ['hall', 'leads_to', 'stair'], ['stair', 'leads_to', 'pit'], ['stair', 'leads_to', 'yard']]));
    const found = group('The game stops here and this is not marked as an ending');
    expect(within(found).getByText('Certain')).toBeInTheDocument();
    expect(within(within(found).getByRole('list', { name: 'One way the player may come here' })).getAllByRole('listitem').map(text)).toEqual(['hall (Level)', 'stair (Level)', 'pit (Level)']);
});

it('says “These checks found nothing” and over how many, never that the game is well', async () => {
    const { container } = draw(gameOf(sound, [['hall', 'leads_to', 'yard']]));
    expect(screen.getByText('These checks found nothing')).toBeInTheDocument();
    const lines = Object.fromEntries(screen.getAllByTestId('structure-check').map((li) => [li.dataset.check!, text(li)]));
    expect(Object.keys(lines)).toEqual([...STRUCTURE_FINDINGS]);
    // The mock of next-intl does not count ("2 levels"); tests/e2e/game-project.spec.ts reads the page as it is shown.
    expect(lines.UNREACHABLE).toMatch(/^Nothing leads hereChecked: .*level.*\. Found: 0\.$/);
    expect(lines.USED_NOWHERE).toBe('Nothing uses thisNot assessed. The game holds nothing this check is about.');
    // "Found nothing" never stands alone where a check was not made: it says so beside it.
    expect(screen.getByTestId('structure-not-made')).toHaveTextContent(/not made at all/);
    expect(container.textContent).not.toMatch(/balanced|no problems|all good|passed/i);
    expect(await axe(container)).toHaveNoViolations();
});

it('a game with nothing to read says that nothing could be checked, not that nothing was found', () => {
    draw(gameOf([['hall', 'LEVEL', START]], []));
    expect(screen.getByText('Nothing could be checked yet')).toBeInTheDocument();
    expect(screen.queryByText('These checks found nothing')).toBeNull();
});

it('a cut read says “Not fully checked” where the findings are, and beside each check', () => {
    draw(gameOf([...sound, ['attic', 'LEVEL']], [['hall', 'leads_to', 'yard']], { cut: true }), 3);
    expect(screen.getByTestId('structure-cut')).toHaveTextContent('Not fully checked.');
    expect(screen.queryByText('Nothing leads here', { selector: 'h3' })).toBeNull();
    expect(screen.getByTestId('unknown-kinds')).toHaveTextContent('3');
    // No check could be made at all here, and that is what it says.
    expect(screen.getByTestId('structure-nothing')).toHaveTextContent('Nothing could be checked yet');
});

it('a cut read in which the checks that could be made found nothing does not say what a whole read says', () => {
    draw(gameOf([...sound, ['attic', 'LEVEL'], ['oath', 'QUEST']], [['hall', 'leads_to', 'yard']], { cut: true }));
    expect(screen.getByTestId('structure-cut')).toHaveTextContent('Not fully checked.');
    expect(screen.getByTestId('structure-nothing')).toHaveTextContent('Nothing was found, and not everything was checked');
    expect(screen.queryByText('These checks found nothing')).toBeNull();
    expect(screen.getByTestId('structure-not-made')).toHaveTextContent(/not made at all/);
});

it('checks of locks that stopped at their steps: nothing found is said as not everything checked, and each says it stopped', () => {
    const game = gameOf([...sound, ['vault', 'LEVEL', ENDING], ['key', 'ITEM']], [['hall', 'leads_to', 'yard'], ['hall', 'leads_to', 'vault', has('key')], ['key', 'opens', 'vault'], ['key', 'found_in', 'vault']]);
    render(<StructurePage workspaceSlug="ada" book={{ id: 'game_1', title: 'The Drowned Bell' }} view={{ ...structureView(checkStructure(game, 1), 0), economy: economyShown(game) }} kindLabels={kindLabels} flowLabels={flowLabels} />);
    expect(screen.getByTestId('structure-nothing')).toHaveTextContent('Nothing was found, and not everything was checked');
    expect(screen.queryByText('These checks found nothing')).toBeNull();
    const stopped = screen.getAllByTestId('structure-check').filter((li) => li.dataset.state === 'PARTLY');
    expect(stopped.map((li) => li.dataset.check)).toEqual(['LOCKED_BEHIND_ITSELF']);
    for (const li of stopped) expect(text(li)).toMatch(/Not fully checked: .*too tangled/);
});

it('a finding about a ring draws no empty line above the ring', () => {
    const { container } = draw(gameOf([...sound, ['vault', 'LEVEL', ENDING], ['key', 'ITEM']], [['hall', 'leads_to', 'yard'], ['hall', 'leads_to', 'vault', has('key')], ['key', 'opens', 'vault'], ['key', 'found_in', 'vault']]));
    expect([...container.querySelectorAll('[data-testid="structure-finding"] p')].filter((p) => p.textContent === '')).toEqual([]);
});

it('shows a long list’s two ends and counts the rest', () => {
    const rooms = Array.from({ length: 80 }, (_, i): EntrySpec => [`room${String(i).padStart(2, '0')}`, 'LEVEL', i === 0 ? START : {}]);
    const line = rooms.slice(1).map((r, i): LinkSpec => [rooms[i]![0], 'leads_to', r[0]]);
    const lost = Array.from({ length: STRUCTURE_SHOWN_MAX + 7 }, (_, i): EntrySpec => [`lost${String(i).padStart(2, '0')}`, 'LEVEL']);
    draw(gameOf([...rooms, ...lost, ['yard', 'LEVEL', ENDING]], line));
    const unreached = group('Nothing leads here');
    expect(within(unreached).getAllByTestId('structure-finding')).toHaveLength(STRUCTURE_SHOWN_MAX);
    expect(within(unreached).getByText('Not listed here: 8')).toBeInTheDocument();
    const path = within(group('The game stops here and this is not marked as an ending')).getByRole('list', { name: 'One way the player may come here' });
    expect(within(path).getAllByRole('listitem').map(text)).toEqual([...[0, 1, 2, 3, 4, 5].map((n) => `room0${n} (Level)`), expect.stringContaining('are not shown'), ...[74, 75, 76, 77, 78, 79].map((n) => `room${n} (Level)`)]);
    expect(within(path).getByText('room74 (Level)').closest('li')).toHaveAttribute('value', '75');
});

it('words every game of the set: each finding under its own heading, no key left bare, every entry named by a link', () => {
    for (const c of structureCases) {
        const game = gameOfCase(c);
        const view = structureView(checkStructure(game), 0);
        const { container, unmount } = draw(game);
        expect([c.id, screen.queryAllByTestId('structure-finding').length]).toEqual([c.id, view.findings.length]);
        expect([c.id, container.textContent!.match(/game\.structure|game\.economy|undefined|\{[a-z]+\}/)]).toEqual([c.id, null]);
        const linked = new Set([...container.querySelectorAll('a[href*="/elements/"]')].map((a) => a.getAttribute('href')!.split('/').pop()));
        for (const f of view.findings) for (const e of [...(f.ring ? [] : [f.entry]), ...f.others.shown]) expect([c.id, e.id, linked.has(e.id)]).toEqual([c.id, e.id, true]);
        unmount();
    }
});
