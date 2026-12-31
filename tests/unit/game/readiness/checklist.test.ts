/**
 * A game's checklist (12.9, D74): the pure half. Each item is decided from what was read, an item over nothing is never
 * done (rule 6), a read that was cut is said so, and no figure anywhere in the answer is a share of the whole.
 */
import fs from 'node:fs';
import path from 'node:path';
import { evaluateGameReadiness, GAME_CHECKLIST } from '@/lib/game/readiness/checklist';
import { noCoreFields, sliceRead, structureRead, type GameReadModel, type SliceEntryRow, type SliceLinkRow } from '@/lib/game/readiness/read-model';
import { GAME_ITEM_IDS, GAME_NOT_ASSESSED_REASONS, GAME_STAGES, GAME_LACKS, MILESTONES_PER_GAME_MAX, type GameItemResult } from '@/lib/game/readiness/vocabulary';
import { checkStructure } from '@/lib/game/structure/checks';
import { CERTAIN_FINDINGS } from '@/lib/game/structure/vocabulary';
import { ENDING, gameOf, has, START } from '../../../helpers/structure-games';

const messages = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../messages/game/en.json'), 'utf8')) as { readiness: Record<string, never> };

const structureOf = (game = gameOf([], [])) => structureRead(game, checkStructure(game), 10);

function emptyModel(): GameReadModel {
    return {
        bookId: 'game',
        premise: noCoreFields(),
        coreLoop: noCoreFields(),
        mechanics: noCoreFields(),
        levels: noCoreFields(),
        quests: noCoreFields(),
        assets: noCoreFields(),
        shownNames: noCoreFields(),
        levelsSet: { total: 0, linked: 0, first: [] },
        shownByAsset: { total: 0, linked: 0, first: [] },
        facts: { live: 0, contradictionsOpen: 0 },
        stale: { population: 0, standing: 0, firstStanding: [] },
        structure: structureOf(),
        slice: sliceRead([], [], false),
        unknownKindEntries: 0,
    };
}

const itemsOf = (m: GameReadModel): Map<string, GameItemResult> => new Map(evaluateGameReadiness(m).stages.flatMap((s) => s.items).map((i) => [i.id, i] as const));
const filled = (elements: number, per = 2) => ({ elements, requiredTotal: elements * per, requiredFilled: elements * per, incompleteElements: 0, incomplete: [] });

describe('the checklist as data', () => {
    it('holds every item once, in the stages\' order, and every item, reason and word has its wording', () => {
        expect(GAME_CHECKLIST.map((d) => d.id)).toEqual([...GAME_ITEM_IDS]);
        const stageOf = (id: string) => GAME_STAGES.indexOf(GAME_CHECKLIST.find((d) => d.id === id)!.stage);
        expect(GAME_ITEM_IDS.map(stageOf)).toEqual([...GAME_ITEM_IDS.map(stageOf)].sort((a, b) => a - b));
        const r = messages.readiness as unknown as { item: Record<string, Record<string, string>>; notAssessed: Record<string, string>; lacks: Record<string, string>; stage: Record<string, string>; stageHelp: Record<string, string> };
        for (const id of GAME_ITEM_IDS) {
            const [group, key] = id.split('.');
            expect(typeof r.item[group!]?.[key!]).toBe('string');
        }
        expect(Object.keys(r.notAssessed).sort()).toEqual([...GAME_NOT_ASSESSED_REASONS].sort());
        expect(Object.keys(r.lacks).sort()).toEqual([...GAME_LACKS].sort());
        expect(Object.keys(r.stage)).toEqual([...GAME_STAGES]);
        expect(Object.keys(r.stageHelp)).toEqual([...GAME_STAGES]);
    });
});

describe('the guide', () => {
    it('defines every item under its stage, by the label the page shows, and names the bound on milestones', () => {
        const guide = fs.readFileSync(path.join(__dirname, '../../../../docs/user/how-to/game-readiness.md'), 'utf8');
        const r = messages.readiness as unknown as { item: Record<string, Record<string, string>>; stage: Record<string, string>; status: Record<string, string> };
        for (const id of GAME_ITEM_IDS) {
            const [group, key] = id.split('.');
            expect([id, guide.includes(`| **${r.item[group!]![key!]}** |`)]).toEqual([id, true]);
        }
        for (const stage of GAME_STAGES) expect(guide).toContain(`### ${r.stage[stage]}`);
        for (const status of Object.values(r.status)) expect(guide).toContain(`**${status}**`);
        expect(guide).toContain(`at most ${MILESTONES_PER_GAME_MAX} milestones`);
        // The game's own guide sends a reader there.
        expect(fs.readFileSync(path.join(__dirname, '../../../../docs/user/game.md'), 'utf8')).toContain('(how-to/game-readiness.md)');
    });
});

describe('rule 6', () => {
    it('an empty game has every item NOT ASSESSED, each with a reason, and nothing done or missing', () => {
        const view = evaluateGameReadiness(emptyModel());
        const items = view.stages.flatMap((s) => s.items);
        expect(items).toHaveLength(GAME_ITEM_IDS.length);
        for (const i of items) {
            expect([i.id, i.status, i.measure]).toEqual([i.id, 'NOT_ASSESSED', null]);
            expect(GAME_NOT_ASSESSED_REASONS).toContain(i.reason);
            expect(i.missing).toEqual({ entries: [], total: 0, cut: false });
        }
        for (const s of view.stages) expect(s.counts).toEqual({ done: 0, missing: 0, notAssessed: s.items.length });
    });

    it('a ratio is done only over something, with nothing left', () => {
        const m = emptyModel();
        m.premise = filled(1);
        m.mechanics = { elements: 3, requiredTotal: 6, requiredFilled: 5, incompleteElements: 1, incomplete: [{ id: 'm1', kind: 'MECHANIC', name: 'Diving', missingFields: 1 }] };
        // Entries of a kind with no required field: nothing to judge by.
        m.quests = { elements: 4, requiredTotal: 0, requiredFilled: 0, incompleteElements: 0, incomplete: [] };
        const items = itemsOf(m);
        expect(items.get('concept.premise')).toMatchObject({ status: 'DONE', measure: { kind: 'ratio', done: 2, total: 2 } });
        expect(items.get('systems.mechanics')).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 5, total: 6 }, missing: { total: 1, entries: [{ kind: 'ENTRY', id: 'm1', lacks: ['FIELDS'], missingFields: 1, link: { to: 'element', elementId: 'm1' } }] } });
        expect(items.get('content.quests')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_QUESTS' });
    });

    it('no figure in the answer is a share of the whole: no key or value reads as a percentage or a score', () => {
        const m = emptyModel();
        m.premise = filled(1);
        m.levels = filled(2);
        const seen: string[] = [];
        const walk = (value: unknown, key: string) => {
            if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, k);
            else seen.push(`${key}=${String(value)}`);
            seen.push(key);
        };
        walk(evaluateGameReadiness(m), 'root');
        expect(seen.filter((s) => /percent|score|ratio=|progress|%/i.test(s) && !/kind=ratio/.test(s))).toEqual([]);
    });
});

describe('contradictions and stale entries', () => {
    it('are not assessed over nothing, done with none open, and missing with any', () => {
        const m = emptyModel();
        m.facts = { live: 12, contradictionsOpen: 0 };
        m.stale = { population: 3, standing: 1, firstStanding: [{ id: 'f1', elementId: 'e1', elementName: 'The Vault', upstreamName: 'Mara' }] };
        const items = itemsOf(m);
        expect(items.get('systems.contradictions')).toMatchObject({ status: 'DONE', measure: { kind: 'open', open: 0 } });
        expect(items.get('production.stale_entries')).toMatchObject({ status: 'MISSING', measure: { kind: 'open', open: 1 }, missing: { total: 1, entries: [{ kind: 'STALE', elementId: 'e1' }] } });
        m.facts.contradictionsOpen = 2;
        expect(itemsOf(m).get('systems.contradictions')).toMatchObject({ status: 'MISSING', measure: { kind: 'open', open: 2 }, link: { to: 'continuity', section: 'contradictions' } });
    });
});

describe('what the structure read says', () => {
    const levels = [['a', 'LEVEL', START], ['b', 'LEVEL', ENDING]] as const;

    it('a resource needs a way in and a way out, and each lack is named', () => {
        const game = gameOf(
            [...levels, ['gold', 'RESOURCE', { startAmount: 5 }], ['dust', 'RESOURCE'], ['air', 'RESOURCE'], ['dig', 'MECHANIC'], ['pump', 'MECHANIC'], ['q', 'QUEST', { needs: has('air', 3) }]],
            [['a', 'leads_to', 'b'], ['dig', 'consumes', 'gold'], ['pump', 'produces', 'air']],
        );
        const m = emptyModel();
        m.structure = structureOf(game);
        const item = itemsOf(m).get('systems.resource_flows')!;
        // Gold starts with an amount and is used up; air is made and a quest asks for it; dust has neither.
        expect(item).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 2, total: 3 } });
        expect(item.missing.entries).toEqual([expect.objectContaining({ id: 'dust', entryKind: 'RESOURCE', lacks: ['WAY_IN', 'WAY_OUT'] })]);
    });

    it('a start and an ending are asked of the levels, each named when it is missing', () => {
        const m = emptyModel();
        m.structure = structureOf(gameOf([['a', 'LEVEL', START], ['b', 'LEVEL']], [['a', 'leads_to', 'b']]));
        expect(itemsOf(m).get('content.start_and_ending')).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 1, total: 2 }, missing: { entries: [{ kind: 'FLOW_ROLE', role: 'ending' }] } });
        m.structure = structureOf(gameOf([...levels], [['a', 'leads_to', 'b']]));
        expect(itemsOf(m).get('content.start_and_ending')).toMatchObject({ status: 'DONE' });
    });

    it('"nothing certain" is said only when all three certain checks were made in full and found nothing', () => {
        const m = emptyModel();
        const whole = gameOf([...levels], [['a', 'leads_to', 'b']]);
        m.structure = structureOf(whole);
        expect(m.structure.certain.map((c) => c.id)).toEqual([...CERTAIN_FINDINGS]);
        expect(itemsOf(m).get('slice.structure')).toMatchObject({ status: 'DONE', measure: { kind: 'open', open: 0 } });

        // A level nothing leads to: certain, and named with how many.
        m.structure = structureOf(gameOf([...levels, ['c', 'LEVEL']], [['a', 'leads_to', 'b']]));
        const found = itemsOf(m).get('slice.structure')!;
        expect(found.status).toBe('MISSING');
        expect(found.missing.entries).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'FINDING', finding: 'UNREACHABLE', count: 1, link: { to: 'structure' } })]));

        // No level is an ending: one check could not be made, so nothing found is not the whole answer.
        m.structure = structureOf(gameOf([['a', 'LEVEL', START], ['b', 'LEVEL']], [['a', 'leads_to', 'b']]));
        expect(itemsOf(m).get('slice.structure')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'STRUCTURE_PARTLY_MADE' });

        // The read was cut (12.7): said in those words, whatever was found.
        m.structure = structureOf(gameOf([...levels, ['c', 'LEVEL']], [['a', 'leads_to', 'b']], { cut: true }));
        const items = itemsOf(m);
        expect(items.get('slice.structure')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'STRUCTURE_CUT', missing: { total: 0 } });
        expect(items.get('systems.resource_flows')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'READ_CUT' });
        expect(items.get('content.start_and_ending')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'READ_CUT' });

        // No level at all: none of the three could be made.
        m.structure = structureOf();
        expect(itemsOf(m).get('slice.structure')).toMatchObject({ status: 'NOT_ASSESSED', reason: 'STRUCTURE_NOT_MADE' });
    });
});

describe('the slice', () => {
    const e = (id: string, kind: string, status = 'SETTLED'): SliceEntryRow => ({ id, kind, name: id, status });
    const l = (fromElementId: string, type: string, toElementId: string): SliceLinkRow => ({ type, fromElementId, toElementId });
    const whole = {
        entries: [e('vault', 'LEVEL'), e('chapel', 'SETTING'), e('flood', 'ENCOUNTER'), e('key', 'ITEM'), e('eel', 'ENEMY')],
        links: [l('vault', 'set_in', 'chapel'), l('vault', 'holds', 'flood'), l('key', 'found_in', 'vault'), l('eel', 'appears_in', 'flood'), l('vault', 'shown_by', 'a1'), l('key', 'shown_by', 'a2'), l('eel', 'shown_by', 'a3')],
    };
    const itemOf = (entries: SliceEntryRow[], links: SliceLinkRow[], cut = false) => {
        const m = emptyModel();
        m.slice = sliceRead(entries, links, cut);
        return itemsOf(m).get('slice.one_level')!;
    };

    it('is done for a level settled, set, holding an encounter, with everything in it settled and shown', () => {
        expect(itemOf(whole.entries, whole.links)).toMatchObject({ status: 'DONE', measure: { kind: 'ratio', done: 5, total: 5 }, subject: { id: 'vault' } });
    });

    it('names each entry that is not settled or not shown, the level first', () => {
        const entries = whole.entries.map((x) => (x.id === 'eel' || x.id === 'vault' ? { ...x, status: 'IN_PROGRESS' } : x));
        const links = whole.links.filter((x) => !(x.fromElementId === 'key' && x.type === 'shown_by'));
        const item = itemOf(entries, links);
        expect(item).toMatchObject({ status: 'MISSING', measure: { kind: 'ratio', done: 2, total: 5 } });
        expect(item.missing.entries.map((m) => (m.kind === 'ENTRY' ? [m.id, m.lacks] : null))).toEqual([['vault', ['NOT_SETTLED']], ['key', ['ASSET']], ['eel', ['NOT_SETTLED']]]);
    });

    it('a level with no setting and no encounter lacks both, and the nearest level to done is the one answered', () => {
        const entries = [...whole.entries.map((x) => (x.id === 'eel' ? { ...x, status: 'DRAFT' } : x)), e('attic', 'LEVEL', 'DRAFT')];
        const item = itemOf(entries, whole.links);
        expect(item.subject).toEqual({ id: 'vault', name: 'vault' });
        expect(item.missing.total).toBe(1);
        const alone = itemOf([e('attic', 'LEVEL')], []);
        expect(alone.missing.entries).toEqual([expect.objectContaining({ id: 'attic', lacks: ['ASSET', 'SETTING', 'ENCOUNTER'] })]);
    });

    it('is not assessed with no level, or when the read was cut', () => {
        expect(itemOf([e('chapel', 'SETTING')], [])).toMatchObject({ status: 'NOT_ASSESSED', reason: 'NO_LEVELS' });
        expect(itemOf(whole.entries, whole.links, true)).toMatchObject({ status: 'NOT_ASSESSED', reason: 'READ_CUT', subject: null });
    });
});
