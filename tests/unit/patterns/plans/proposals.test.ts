/**
 * What a plan proposes (8.4; D55, D62): made by code from the check's gaps and the thread moves, codes and ids only.
 */
import { composePlan, storedConstraints } from '@/lib/patterns/plans/compose';
import { checkPlan, type BookForCheck } from '@/lib/patterns/plans/check';
import { proposalsFor, resolvePlanSlot, targetFingerprint, type PlacedBeat, type PlanForProposals } from '@/lib/patterns/plans/proposals';
import type { PatternDef } from '@/lib/patterns/input-shape';
import { compareRanks } from '@/lib/bible/story-order';
import { beatFunctionOf } from '@/lib/patterns/relations';

/** A guide leads a ward, warns them, and the ward returns; guide and ward bound by guidance. */
const WARNED: PatternDef = {
    name: 'Warned',
    roles: ['guide', 'ward', 'home'],
    steps: [
        { key: 'led', move: 'GUIDE', slots: { guide: 'guide', ward: 'ward' } },
        { key: 'warned', move: 'WARN', slots: { warner: 'guide', warned: 'ward' } },
        { key: 'back', move: 'RETURN', slots: { traveller: 'ward', home: 'home' } },
    ],
    ties: [{ tie: 'GUIDANCE', a: 'guide', b: 'ward' }],
    constraints: [{ kind: 'BEFORE', a: 'led', b: 'back', order: 'STORY' }],
};
const PIN = 'Warned@sha256:' + '0'.repeat(64);

function setup(bind: Record<string, string | null>, realized: Record<string, string | null>, skipped: string[] = []) {
    const r = composePlan([{ pin: PIN, operator: null, def: WARNED }]);
    if (!r.ok) throw new Error('refused');
    const plan: PlanForProposals = {
        steps: r.plan.steps.map((s) => ({ id: `step-${s.key}`, key: s.key, position: s.pattern, move: s.move, slots: s.slots, rank: s.rank, beatId: realized[s.key] ?? null, beatLost: false, skipped: skipped.includes(s.key) })),
        roles: r.plan.roles.map((x) => ({ id: `role-${x.key}`, key: x.key, kinds: x.kinds, elementId: bind[x.key] ?? null, elementLost: false })),
        pins: { 1: PIN },
    };
    const kinds: Record<string, string> = { vera: 'CHARACTER', ivo: 'CHARACTER', town: 'SETTING', b1: 'PLOT_BEAT', b3: 'PLOT_BEAT' };
    const elements = Object.entries(kinds).map(([id, kind]) => ({ id, kind, orderRank: id === 'b1' ? 'a' : id === 'b3' ? 'c' : null, filled: [] }));
    const book: BookForCheck = { elements, relations: [], scenes: [], beatScenes: [], truncated: false };
    const check = checkPlan({ patterns: 1, roles: plan.roles.map((x) => ({ key: x.key, kinds: x.kinds as never, elementId: x.elementId, elementLost: false })), steps: plan.steps.map((s) => ({ key: s.key, beatId: s.beatId, beatLost: false, skipped: s.skipped })), constraints: storedConstraints(r.plan) }, book);
    const beats = new Map<string, PlacedBeat>([
        ['b1', { id: 'b1', orderRank: 'a', act: 'opening' }],
        ['b3', { id: 'b3', orderRank: 'c', act: 'crisis' }],
    ]);
    return { plan, check, beats, kindOf: (id: string) => kinds[id] };
}

describe('the proposals a plan makes', () => {
    it('an unrealized step proposes a beat placed between the realized steps around it, its act from the one before', () => {
        const { plan, check, beats, kindOf } = setup({ 'p1:guide': 'vera', 'p1:ward': 'ivo', 'p1:home': 'town' }, { 'p1:led': 'b1', 'p1:back': 'b3' });
        const made = proposalsFor(plan, check, { beats, kindOf, compare: compareRanks }, { strictTables: false });
        const beat = made.drafts.find((d) => d.kind === 'NEW_BEAT');
        expect(beat).toMatchObject({ kind: 'NEW_BEAT', targetKey: 'p1:warned', stepId: 'step-p1:warned', pin: PIN, beatFunction: beatFunctionOf('WARN'), act: 'opening', slotAfterId: 'b1', slotBeforeId: 'b3' });
        // A WARN step opens a PROMISE thread (move-thread), whether or not a beat realizes it.
        expect(made.drafts.filter((d) => d.kind === 'NEW_THREAD').map((d) => [d.targetKey, d.kind === 'NEW_THREAD' && d.threadKind])).toEqual([['p1:warned', 'PROMISE']]);
        // A tie between two bound roles with no relation proposes the mapped relation, from the end the table names.
        expect(made.drafts.find((d) => d.kind === 'NEW_RELATION')).toMatchObject({ relationType: 'mentor_of', fromElementId: 'vera', toElementId: 'ivo', stepId: 'step-p1:led' });
        expect(made.drafts.some((d) => d.kind === 'NEW_ELEMENT')).toBe(false);
    });

    it('an unbound role proposes an element of its kind, naming the first step that binds the role; nothing says a word of the pattern', () => {
        const { plan, check, beats, kindOf } = setup({}, {});
        const made = proposalsFor(plan, check, { beats, kindOf, compare: compareRanks }, { strictTables: false });
        const elements = made.drafts.filter((d) => d.kind === 'NEW_ELEMENT');
        expect(elements.map((d) => [d.targetKey, d.kind === 'NEW_ELEMENT' && d.elementKind, d.stepId])).toEqual([
            ['p1:guide', 'CHARACTER', 'step-p1:led'],
            ['p1:ward', 'CHARACTER', 'step-p1:led'],
            ['p1:home', 'SETTING', 'step-p1:back'],
        ]);
        // No tie gap while its roles are unbound, and every draft is codes and ids.
        expect(made.drafts.some((d) => d.kind === 'NEW_RELATION')).toBe(false);
        for (const d of made.drafts) for (const v of Object.values(d)) if (typeof v === 'string') expect(v).toMatch(/^[A-Za-z0-9_:@.-]*$/);
    });

    it('production makes nothing from an unreviewed table (D62); an element needs none', () => {
        const { plan, check, beats, kindOf } = setup({}, {});
        const strict = proposalsFor(plan, check, { beats, kindOf, compare: compareRanks }, { strictTables: true });
        expect([...new Set(strict.drafts.map((d) => d.kind))]).toEqual(['NEW_ELEMENT']);
        expect(strict.heldBack.map((h) => [h.kind, h.tables])).toEqual([
            ['NEW_BEAT', ['move-beat-function']],
            ['NEW_RELATION', ['tie-relation-type']],
            ['NEW_THREAD', ['move-thread']],
        ]);
        expect(strict.unreviewed).toEqual(['move-beat-function', 'tie-relation-type', 'move-thread']);
    });

    it('a skipped step proposes no beat and no thread', () => {
        const { plan, check, beats, kindOf } = setup({ 'p1:guide': 'vera', 'p1:ward': 'ivo', 'p1:home': 'town' }, { 'p1:led': 'b1', 'p1:back': 'b3' }, ['p1:warned']);
        const made = proposalsFor(plan, check, { beats, kindOf, compare: compareRanks }, { strictTables: false });
        expect(made.drafts.filter((d) => d.targetKey === 'p1:warned')).toEqual([]);
    });

    it('a step\'s fingerprint moves when its beat is lost, and not when nothing about it changed', () => {
        const a = setup({}, {});
        const b = setup({}, {});
        const printsOf = (x: ReturnType<typeof setup>) => proposalsFor(x.plan, x.check, { beats: x.beats, kindOf: x.kindOf, compare: compareRanks }, { strictTables: false }).drafts.map((d) => d.fingerprint);
        expect(printsOf(a)).toEqual(printsOf(b));
        const lost = setup({}, {});
        const stepped = { ...lost, plan: { ...lost.plan, steps: lost.plan.steps.map((s) => (s.key === 'p1:led' ? { ...s, beatLost: true } : s)) } };
        expect(printsOf(stepped)).not.toEqual(printsOf(a));
        expect(targetFingerprint({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
    });
});

describe('the slot a step\'s beat goes in (D25)', () => {
    const steps = (beats: (string | null)[]) => ({ steps: beats.map((b, i) => ({ id: `s${i}`, key: `p1:s${i}`, position: 1, move: 'GUIDE', slots: {}, rank: i, beatId: b, beatLost: false, skipped: false })) });
    const placed = new Map<string, PlacedBeat>([
        ['x', { id: 'x', orderRank: 'b', act: null }],
        ['y', { id: 'y', orderRank: 'd', act: 'crisis' }],
        ['u', { id: 'u', orderRank: null, act: 'opening' }],
    ]);
    it('between the nearest placed beats around it, skipping an unplaced one; the act from the one after when the one before has none', () => {
        expect(resolvePlanSlot(steps(['x', 'u', null, 'y']), placed, 'p1:s2', compareRanks)).toEqual({ after: 'x', before: 'y', act: 'crisis' });
        expect(resolvePlanSlot(steps([null, 'y']), placed, 'p1:s0', compareRanks)).toEqual({ after: null, before: 'y', act: 'crisis' });
        expect(resolvePlanSlot(steps([null]), placed, 'p1:s0', compareRanks)).toEqual({ after: null, before: null, act: null });
    });
    it('a pair the story order holds the other way round is no slot: only the beat before is kept', () => {
        expect(resolvePlanSlot(steps(['y', null, 'x']), placed, 'p1:s1', compareRanks)).toEqual({ after: 'y', before: null, act: 'crisis' });
    });
});
