/**
 * What the economy's checks say of themselves (12.7): each was made, over how many, or was not, and why; and nothing is said
 * of what hangs on an amount nobody has written (rule 6). What they find is judged over the set (`precision.test.ts`).
 */
import { economyView } from '@/lib/game/economy/view';
import { ECONOMY_FINDINGS, ECONOMY_LIST_MAX, ECONOMY_SHOWN_MAX, ECONOMY_STEPS, type EconomyFindingId } from '@/lib/game/economy/vocabulary';
import type { EconomyReport } from '@/lib/game/economy/checks';
import { judge, mechanic, money, moneyCheck, pointsOf, resource, ROUND } from '../../../helpers/economy-games';
import type { EntrySpec, LinkSpec } from '../../../helpers/structure-games';

const states = (r: EconomyReport) => Object.fromEntries(r.checks.map((c) => [c.id, c.reason === null ? c.state : `${c.state} ${c.reason}`]));
const every = (state: string) => Object.fromEntries(ECONOMY_FINDINGS.map((id) => [id, state]));
const said = (r: EconomyReport) => r.findings.map((f) => `${f.finding} ${f.entry}`);

const cast = mechanic('cast', { mana: 10 });
const sword: LinkSpec = ['coin', 'pays_for', 'sword', null, 500];
const pays = (r: string, n?: number): LinkSpec => (n === undefined ? ['round', 'pays_out', r] : ['round', 'pays_out', r, null, n]);
/** One of every finding: no source for the mana, so casting never runs; a purse too small for its sword; dust without end. */
const troubled: EntrySpec[] = [ROUND, cast.entry, resource('mana'), resource('coin', { cap: 90 }), ['sword', 'ITEM'], resource('dust')];
const troubledLinks: LinkSpec[] = [...cast.links, pays('coin', 10), sword, pays('dust', 1)];

it('finds one of each, names what it is about, and gives the figures it rests on', () => {
    const r = judge(troubled, troubledLinks);
    expect(states(r)).toEqual(every('RAN'));
    expect(r.findings).toEqual([
        // No start amount is written for the mana: that is what is said, never nought.
        { finding: 'NO_SOURCE', entry: 'mana', others: ['cast'], figures: { start: null } },
        { finding: 'NO_DRAIN', entry: 'dust', others: ['round'], figures: null },
        { finding: 'NEVER_RUNS', entry: 'cast', others: ['mana'], figures: null },
        { finding: 'PRICE_NEVER_PAID', entry: 'sword', others: ['coin'], figures: { price: 500, most: 90, cap: 90 } },
        { finding: 'HITS_CAP', entry: 'coin', others: [], figures: { cap: 90, runs: 200 } },
    ]);
});

it('a start amount is said as it is written, and one nobody wrote is counted among what is taken for granted', () => {
    const written = troubled.map((e): EntrySpec => (e[0] === 'mana' ? resource('mana', { startAmount: 4 }) : e[0] === 'dust' ? resource('dust', { startAmount: 0 }) : e));
    const r = judge(written, troubledLinks);
    expect(money(r, 'NO_SOURCE')[0]).toMatchObject({ entry: 'mana', figures: { start: 4 } });
    // The coin's alone is left unwritten here; before, the mana's and the dust's were too.
    expect([economyView(r, 1).startNotSaid, economyView(judge(troubled, troubledLinks), 1).startNotSaid]).toEqual([1, 3]);
    // Of rounds that were not played nothing is taken for granted.
    expect(economyView(judge(troubled, troubledLinks, {}, { cut: true }), 1).startNotSaid).toBe(0);
});

describe('not assessed, each with its reason', () => {
    it('a cut read: nothing at all is said, since the link not read may be the source', () => {
        const r = judge(troubled, troubledLinks, {}, { cut: true });
        expect([r.reason, r.played, r.findings]).toEqual(['CUT', null, []]);
        expect(states(r)).toEqual(every('NOT_ASSESSED CUT'));
        // Nor that a link has no number, or that no loop runs through a mechanic: either may be what was not read.
        const gaps = judge([ROUND, ['pray', 'MECHANIC'], resource('faith')], [pays('faith'), ['pray', 'consumes', 'faith', null, 5]], {}, { cut: true });
        const nothing = { shown: [], leftOut: 0 };
        expect(economyView(gaps, 1)).toMatchObject({ noAmount: nothing, notInARound: nothing });
        expect(economyView(judge([ROUND, ['pray', 'MECHANIC'], resource('faith')], [pays('faith'), ['pray', 'consumes', 'faith', null, 5]]), 1)).toMatchObject({ noAmount: { shown: [{ type: 'pays_out' }] }, notInARound: { shown: [{ id: 'pray' }] } });
    });
    it('no link that gives or takes a resource', () => {
        const r = judge([ROUND, ['dig', 'MECHANIC'], resource('coin', { startAmount: 5 })], [['round', 'runs_through', 'dig']]);
        expect(states(r)).toEqual(every('NOT_ASSESSED NO_FLOWS'));
    });
    it('no number on any link', () => {
        const r = judge([ROUND, resource('coin'), ['sword', 'ITEM']], [pays('coin'), ['coin', 'pays_for', 'sword']]);
        expect(states(r)).toEqual(every('NOT_ASSESSED NO_NUMBERS'));
    });
    it('no core loop, so no round', () => {
        const r = judge([resource('coin'), ['rat', 'ENEMY'], ['sword', 'ITEM']], [['coin', 'earned_from', 'rat', null, 1], sword]);
        expect(states(r)).toEqual(every('NOT_ASSESSED NO_LOOP'));
    });
    it('a check over nothing', () => {
        expect(states(judge([ROUND, resource('dust')], [pays('dust', 1)]))).toEqual({ NO_SOURCE: 'NOT_ASSESSED NOTHING', NO_DRAIN: 'RAN', NEVER_RUNS: 'NOT_ASSESSED NOTHING', PRICE_NEVER_PAID: 'NOT_ASSESSED NOTHING', HITS_CAP: 'NOT_ASSESSED NOTHING' });
    });
    it('a resource with no number beside one with numbers: it has no figures, and the checks say they are not over everything', () => {
        const burn = mechanic('burn', {});
        const r = judge([ROUND, burn.entry, resource('coin'), resource('oil', { cap: 5 }), ['hat', 'ITEM']], [...burn.links, pays('coin', 5), ['coin', 'pays_for', 'hat', null, 5], pays('oil'), ['burn', 'consumes', 'oil']]);
        expect(r.flows.states).toEqual(new Map([['coin', 'COUNTED'], ['oil', 'NOT_ASSESSED']]));
        expect(moneyCheck(r, 'NO_SOURCE')).toMatchObject({ state: 'PARTLY', reason: 'NUMBERS_MISSING', over: 1, found: 0 });
        expect(moneyCheck(r, 'HITS_CAP')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NUMBERS_MISSING', over: 0 });
        const view = economyView(r, 1);
        expect(view.resources.shown.find((x) => x.entry.id === 'oil')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NO_NUMBERS', points: [] });
        expect(view.noAmount.shown.map((l) => `${l.from.id} ${l.type} ${l.to.id}`)).toEqual(['round pays_out oil', 'burn consumes oil']);
    });
});

describe('what hangs on a gap is not judged', () => {
    it('down a chain: the ore is not written, so the bars and the blades made of them are not known', () => {
        const smelt = mechanic('smelt', { ore: 1 }, { bar: 1 });
        const forge = mechanic('forge', { bar: 50, coal: 1 }, { blade: 1 });
        const dig: LinkSpec[] = [['round', 'runs_through', 'dig'], ['dig', 'produces', 'ore']];
        const entries: EntrySpec[] = [ROUND, ['dig', 'MECHANIC'], smelt.entry, forge.entry, resource('ore'), resource('bar'), resource('coal', { cap: 9 }), resource('blade'), resource('dust')];
        const r = judge(entries, [...dig, ...smelt.links, ...forge.links, pays('coal', 3), pays('dust', 1)]);
        expect(r.flows.states).toEqual(new Map([['ore', 'PARTLY'], ['bar', 'PARTLY'], ['blade', 'PARTLY'], ['coal', 'PARTLY'], ['dust', 'COUNTED']]));
        // The ore has a source, though its number is missing; neither mechanic ran, and neither is said never to.
        expect(said(r)).toEqual(['NO_DRAIN dust']);
        expect(moneyCheck(r, 'NEVER_RUNS')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'NUMBERS_MISSING', over: 0 });
    });
    it('a mechanic no round runs through is named, and what it touches is only partly known', () => {
        const r = judge([ROUND, ['pray', 'MECHANIC'], resource('faith', { cap: 10 }), resource('hope')], [pays('faith', 5), ['pray', 'consumes', 'faith', null, 5], ['pray', 'produces', 'hope', null, 1]]);
        expect(said(r)).toEqual([]);
        const view = economyView(r, 1);
        expect(view.notInARound.shown.map((e) => e.id)).toEqual(['pray']);
        expect(view.resources.shown.map((x) => [x.entry.id, x.state, x.reason, x.points.length > 0])).toEqual([['faith', 'PARTLY', null, true], ['hope', 'NOT_ASSESSED', 'NOT_IN_A_ROUND', false]]);
    });
    it('what a run did show stands: a mechanic that ran runs, though its fuel is only partly known', () => {
        const drive = mechanic('drive', { fuel: 1 });
        const r = judge([ROUND, drive.entry, resource('fuel', { startAmount: 1 }), ['pump', 'QUEST']], [...drive.links, ['fuel', 'earned_from', 'pump']]);
        expect(moneyCheck(r, 'NEVER_RUNS')).toEqual({ id: 'NEVER_RUNS', state: 'RAN', reason: null, over: 1, found: 0 });
    });
});

describe('it piles up for ever, or it only came', () => {
    const wax = (r: EconomyReport) => money(r, 'NO_DRAIN').map((f) => f.entry);
    const burn = mechanic('burn', { candle: 1 }, { wax: 1 });
    it('a store that runs out leaves what it left, however long it lasts; the same out of what a round gives is without end', () => {
        for (const startAmount of [3, 100_000]) {
            const r = judge([ROUND, burn.entry, resource('candle', { startAmount }), resource('wax')], burn.links);
            expect(wax(r)).toEqual([]);
            expect(moneyCheck(r, 'NO_DRAIN')).toMatchObject({ state: 'RAN', over: 1 });
        }
        expect(wax(judge([ROUND, burn.entry, resource('candle'), resource('wax')], [...burn.links, pays('candle', 1)]))).toEqual(['wax']);
    });
    it('two that make each other, a little less each time, come to an end though the links go round', () => {
        const bake = mechanic('bake', { yeast: 2 }, { bread: 1, crumb: 1 });
        const brew = mechanic('brew', { bread: 1 }, { yeast: 1 });
        const r = judge([ROUND, bake.entry, brew.entry, resource('yeast', { startAmount: 40 }), resource('bread'), resource('crumb')], [...bake.links, ...brew.links]);
        expect(pointsOf(r, 'crumb')!.at(-1)!.middle).toBeGreaterThan(10);
        expect(wax(r)).toEqual([]);
    });
});

it('stopped early: it says after how many rounds, and nothing of what never runs or is never paid', () => {
    const r = judge(troubled, troubledLinks, { workMax: 100_000 });
    expect(r.reason).toBe('STOPPED');
    expect(r.played!.rounds).toBeLessThan(ECONOMY_STEPS);
    expect(r.played!.rounds).toBeGreaterThan(9);
    expect(said(r)).toEqual(['NO_SOURCE mana', 'NO_DRAIN dust', 'HITS_CAP coin']);
    expect(states(r)).toEqual({ NO_SOURCE: 'RAN', NO_DRAIN: 'PARTLY STOPPED', NEVER_RUNS: 'NOT_ASSESSED STOPPED', PRICE_NEVER_PAID: 'NOT_ASSESSED STOPPED', HITS_CAP: 'PARTLY STOPPED' });
    expect(economyView(r, 1)).toMatchObject({ state: 'PARTLY', reason: 'STOPPED', rounds: r.played!.rounds, roundsAsked: ECONOMY_STEPS });
});

it('not one round fits: nothing was played, and what the links alone say is still said', () => {
    const r = judge(troubled, troubledLinks, { workMax: 100 });
    expect([r.played, r.reason]).toEqual([null, 'STOPPED']);
    expect(said(r)).toEqual(['NO_SOURCE mana']);
    expect(economyView(r, 1)).toMatchObject({ state: 'NOT_ASSESSED', rounds: 0, roundsAsked: ECONOMY_STEPS });
});

it('more times a round pay for what one did not', () => {
    const entries: EntrySpec[] = [ROUND, ['rat', 'ENEMY'], resource('coin'), ['ship', 'ITEM']];
    const links: LinkSpec[] = [['coin', 'earned_from', 'rat', null, 1], ['coin', 'pays_for', 'ship', null, 1_000]];
    expect(money(judge(entries, links), 'PRICE_NEVER_PAID')[0]).toMatchObject({ entry: 'ship', figures: { price: 1_000, most: 300 } });
    expect(said(judge(entries, links, { times: 4 }))).toEqual([]);
});

it('is full in more than half the runs, or it is not said', () => {
    // Two coins into a purse for one: full in each run where they come up.
    const entries: EntrySpec[] = [ROUND, ['rat', 'ENEMY'], resource('coin', { cap: 1 })];
    const r = judge(entries, [['coin', 'earned_from', 'rat', null, 2, 500]], { runs: 40, rounds: 1 });
    const full = r.played!.fullIn[0]!;
    expect(full).toBeGreaterThan(0);
    expect(full).toBeLessThan(40);
    expect(money(r, 'HITS_CAP').length).toBe(full > 20 ? 1 : 0);
});

it('the view cuts each long list and counts the rest, and gives figures to the resources it shows', () => {
    const many = Array.from({ length: ECONOMY_SHOWN_MAX + 5 }, (_, i) => `dust${String(i).padStart(2, '0')}`);
    const r = judge([ROUND, ['rat', 'ENEMY'], ...many.map((id) => resource(id)), ['coat', 'ITEM']], [...many.map((id) => pays(id, 1)), ...many.map((id): LinkSpec => [id, 'pays_for', 'coat']), ['coat', 'earned_from', 'rat', null, 1, 15]]);
    const view = economyView(r, 3);
    expect([view.resources.shown.length, view.resources.leftOut]).toEqual([ECONOMY_SHOWN_MAX, 5]);
    expect(view.resources.shown.every((x) => x.points.length === 31 && x.points.at(-1)!.round === ECONOMY_STEPS)).toBe(true);
    expect(pointsOf(r, many.at(-1)!)).toBeUndefined();
    expect([view.noAmount.shown.length, view.noAmount.leftOut]).toEqual([ECONOMY_LIST_MAX, many.length - ECONOMY_LIST_MAX]);
    // An item's reward is no flow of a resource, and its chance is worked out all the same: 1 - 0.985^10 = 0.1402…
    expect(view.drops.shown).toMatchObject([{ thing: { id: 'coat' }, from: { id: 'rat' }, chance: 15 }]);
    expect(view.drops.shown[0]!.within.find((w) => w.tries === 10)).toEqual({ tries: 10, chance: 140 });
    expect(view.times).toBe(3);
});

it('counts the rewards whose chance nobody has written, which pay each time', () => {
    const r = judge([ROUND, ['rat', 'ENEMY'], resource('coin'), resource('bone')], [['coin', 'earned_from', 'rat', null, 1], ['bone', 'earned_from', 'rat', null, 1, 0]]);
    expect(economyView(r, 1).chanceNotSaid).toBe(1);
    expect(pointsOf(r, 'coin')!.at(-1)!.low).toBe(ECONOMY_STEPS);
    // A chance of nought gives nothing: the bone has no source, and no figures to show.
    expect(r.flows.givers.has('bone')).toBe(false);
});

it('the same game read in another order says the same', () => {
    const short = (r: EconomyReport) => [r.checks, r.findings.map((f): [EconomyFindingId, string, unknown] => [f.finding, f.entry, f.figures])];
    expect(short(judge([...troubled].reverse(), [...troubledLinks].reverse()))).toEqual(short(judge(troubled, troubledLinks)));
});
