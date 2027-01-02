/**
 * The plan check (8.3; D55, D64): gaps, conflicts and the verdict, over a book read as CLOSED relations.
 */
import { composePlan, storedConstraints } from '@/lib/patterns/plans/compose';
import { checkPlan, type BookForCheck, type PlanForCheck } from '@/lib/patterns/plans/check';
import type { PatternDef } from '@/lib/patterns/input-shape';

/** A guide leads a ward through a realm, then the ward returns; guide and ward are kept apart and bound by guidance. */
const GUIDED: PatternDef = {
    name: 'Guided',
    roles: ['guide', 'ward', 'realm', 'home'],
    steps: [
        { key: 'led', move: 'GUIDE', slots: { guide: 'guide', ward: 'ward', place: 'realm' } },
        { key: 'back', move: 'RETURN', slots: { traveller: 'ward', home: 'home' } },
    ],
    ties: [{ tie: 'GUIDANCE', a: 'guide', b: 'ward' }],
    constraints: [
        { kind: 'BEFORE', a: 'led', b: 'back', order: 'STORY' },
        { kind: 'BEFORE', a: 'led', b: 'back', order: 'TELLING' },
        { kind: 'DISTINCT', a: 'guide', b: 'ward' },
    ],
};

function planOf(bind: Record<string, string | null>, beats: Record<string, string | null>, skipped: string[] = []): PlanForCheck {
    const r = composePlan([{ pin: 'Guided@sha256:0', operator: null, def: GUIDED }]);
    if (!r.ok) throw new Error('refused');
    return {
        patterns: 1,
        roles: r.plan.roles.map((x) => ({ key: x.key, kinds: x.kinds, elementId: bind[x.key] ?? null, elementLost: false })),
        steps: r.plan.steps.map((s) => ({ key: s.key, beatId: beats[s.key] ?? null, beatLost: false, skipped: skipped.includes(s.key) })),
        constraints: storedConstraints(r.plan),
    };
}

const full = (kind: string) => (kind === 'CHARACTER' ? ['role', 'want', 'need'] : kind === 'SETTING' ? ['place_type', 'story_purpose', 'access'] : []);

function book(opts: { beatRanks?: Record<string, string | null>; relations?: BookForCheck['relations']; beatScenes?: BookForCheck['beatScenes']; truncated?: boolean; emptyFields?: string[] } = {}): BookForCheck {
    const el = (id: string, kind: string, orderRank: string | null = null) => ({ id, kind, orderRank, filled: (opts.emptyFields ?? []).includes(id) ? [] : full(kind) });
    const ranks = opts.beatRanks ?? { b1: 'a', b2: 'b' };
    return {
        elements: [el('vera', 'CHARACTER'), el('ivo', 'CHARACTER'), el('deep', 'SETTING'), el('town', 'SETTING'), ...Object.entries(ranks).map(([id, r]) => el(id, 'PLOT_BEAT', r))],
        relations: opts.relations ?? [{ id: 'rel1', type: 'mentor_of', from: 'vera', to: 'ivo' }],
        scenes: [
            { id: 'sc1', place: ['a', 'a', 'a'] },
            { id: 'sc2', place: ['a', 'a', 'b'] },
        ],
        beatScenes: opts.beatScenes ?? [
            { beat: 'b1', scene: 'sc1' },
            { beat: 'b2', scene: 'sc2' },
        ],
        truncated: opts.truncated ?? false,
    };
}

const ALL = { 'p1:guide': 'vera', 'p1:ward': 'ivo', 'p1:realm': 'deep', 'p1:home': 'town' };
const REALIZED = { 'p1:led': 'b1', 'p1:back': 'b2' };

describe('checkPlan', () => {
    it('a plan the book satisfies reads SATISFIED, every constraint HOLDS', () => {
        const c = checkPlan(planOf(ALL, REALIZED), book());
        expect(c.verdict).toBe('SATISFIED');
        expect(c.gaps).toEqual([]);
        expect(c.conflicts).toEqual([]);
        expect(c.constraints.map((k) => k.result.state)).toEqual(['HOLDS', 'HOLDS', 'HOLDS', 'HOLDS']);
    });

    it('a plan with no pattern is NOT_ASSESSED; one with nothing bound gives no verdict but lists its unbound roles', () => {
        expect(checkPlan({ patterns: 0, roles: [], steps: [], constraints: [] }, book()).verdict).toBe('NOT_ASSESSED');
        const c = checkPlan(planOf({}, {}), book());
        expect(c.verdict).toBe('NO_VERDICT');
        expect(c.gaps.filter((g) => g.code === 'ROLE_UNBOUND').map((g) => (g.code === 'ROLE_UNBOUND' ? g.role : null))).toEqual(['p1:guide', 'p1:ward', 'p1:realm', 'p1:home']);
    });

    it('realized steps out of story order conflict, naming both steps and beats', () => {
        const c = checkPlan(planOf(ALL, REALIZED), book({ beatRanks: { b1: 'b', b2: 'a' } }));
        expect(c.verdict).toBe('CONFLICTS');
        expect(c.conflicts).toContainEqual({ code: 'OUT_OF_ORDER', constraint: 'k2', order: 'STORY', steps: ['p1:led', 'p1:back'], beats: ['b1', 'b2'] });
    });

    it('an order touching an unplaced beat is UNKNOWN, and TELLING with no linked scenes is NOT_ASSESSED', () => {
        const c = checkPlan(planOf(ALL, REALIZED), book({ beatRanks: { b1: 'a', b2: null }, beatScenes: [] }));
        expect(c.constraints.find((k) => k.key === 'k2')!.result).toEqual({ state: 'UNKNOWN', reason: 'UNPLACED_BEAT' });
        expect(c.constraints.find((k) => k.key === 'k3')!.result).toEqual({ state: 'NOT_ASSESSED', reason: 'NO_LINKED_SCENES' });
        expect(c.verdict).toBe('INCOMPLETE');
    });

    it('two DISTINCT roles on one element conflict', () => {
        const c = checkPlan(planOf({ ...ALL, 'p1:ward': 'vera' }, REALIZED), book());
        expect(c.conflicts).toContainEqual({ code: 'DISTINCT_ON_ONE_ELEMENT', constraint: 'k4', roles: ['p1:guide', 'p1:ward'], element: 'vera' });
    });

    it('a tie with no relation of its mapped type is a gap; over a truncated read it is UNKNOWN, never a gap', () => {
        const none = checkPlan(planOf(ALL, REALIZED), book({ relations: [] }));
        expect(none.gaps).toContainEqual({ code: 'TIE_MISSING', constraint: 'k1', tie: 'GUIDANCE', roles: ['p1:guide', 'p1:ward'], elements: ['vera', 'ivo'], relationType: 'mentor_of' });
        // A relation the wrong way round is not the tie.
        expect(checkPlan(planOf(ALL, REALIZED), book({ relations: [{ id: 'r', type: 'mentor_of', from: 'ivo', to: 'vera' }] })).gaps.some((g) => g.code === 'TIE_MISSING')).toBe(true);
        const cut = checkPlan(planOf(ALL, REALIZED), book({ relations: [], truncated: true }));
        expect(cut.gaps.some((g) => g.code === 'TIE_MISSING')).toBe(false);
        expect(cut.constraints.find((k) => k.key === 'k1')!.result).toEqual({ state: 'UNKNOWN', reason: 'TRUNCATED' });
        expect(cut.verdict).not.toBe('SATISFIED');
    });

    it('a step no beat realizes is a gap unless the author skipped it; a deleted beat says so', () => {
        const open = checkPlan(planOf(ALL, { 'p1:led': 'b1' }), book());
        expect(open.gaps).toContainEqual({ code: 'STEP_UNREALIZED', step: 'p1:back', beatLost: false });
        expect(checkPlan(planOf(ALL, { 'p1:led': 'b1' }, ['p1:back']), book()).gaps.some((g) => g.code === 'STEP_UNREALIZED')).toBe(false);
        const p = planOf(ALL, { 'p1:led': 'b1' });
        const lost = { ...p, steps: p.steps.map((s) => (s.key === 'p1:back' ? { ...s, beatLost: true } : s)) };
        expect(checkPlan(lost, book()).gaps).toContainEqual({ code: 'STEP_UNREALIZED', step: 'p1:back', beatLost: true });
    });

    it('a bound role whose element lacks the fields its kind needs is a gap', () => {
        const c = checkPlan(planOf(ALL, REALIZED), book({ emptyFields: ['ivo'] }));
        expect(c.gaps).toContainEqual({ code: 'ROLE_FIELDS_EMPTY', role: 'p1:ward', element: 'ivo', fields: ['role', 'want', 'need'] });
        expect(c.verdict).toBe('INCOMPLETE');
    });
});
