/**
 * THE DISSECTION USECASE (Phase 8.1; rules 3, 6 and 9, D11, D54, D88, D90): the permission first, then the request's
 * own shape, then whether a call can be made, then the record gate, before anything is sent; each call charged to the
 * workspace's minute; a stop ends the run at its unit, the units after it unlisted; one registry threaded across the
 * work; keys from the work; and log lines that carry no unit key and no text.
 */
jest.mock('@/app-layer/policies/permission.policy', () => ({ assertPermission: jest.fn(async () => undefined) }));
jest.mock('@/app-layer/usecases/model-calls', () => ({ callStructured: jest.fn(), modelUnavailableReason: jest.fn(() => null) }));
// The pricing, called through, so a test can see the model each worst case is priced at.
jest.mock('@/lib/patterns/dissect/cost', () => {
    const actual = jest.requireActual<typeof import('@/lib/patterns/dissect/cost')>('@/lib/patterns/dissect/cost');
    return { ...actual, dissectPieceWorstCase: jest.fn(actual.dissectPieceWorstCase), dissectCallWorstCase: jest.fn(actual.dissectCallWorstCase) };
});

import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { callStructured, modelUnavailableReason } from '@/app-layer/usecases/model-calls';
import { dissectUnit, dissectWork, type DissectWorkRequest, type PatternDissectionDeps } from '@/app-layer/usecases/pattern-dissection';
import { promptContentHash } from '@/lib/ai/prompt-hash';
import { ForbiddenError, RateLimitedError } from '@/lib/errors/types';
import { logger } from '@/lib/observability/logger';
import { catalogueWorkUnits } from '@/lib/patterns/input-shape';
import { DISSECT_BLOCK_LABELS, PATTERN_DISSECT_PROMPTS } from '@/lib/patterns/dissect/prompt';
import { dissectOutputSchemaFor } from '@/lib/patterns/dissect/schema';
import { seedRegistry, NO_ENTITY_LOOKUP } from '@/lib/patterns/dissect/identity';
import { dissectCallWorstCase, dissectPieceWorstCase } from '@/lib/patterns/dissect/cost';
import { modelForTier } from '@/lib/ai/tiers';
import type { ExtractRequest, ExtractResult, FactExtractor } from '@/lib/sources/extractor';
import type { CandidateRecordPin } from '@/lib/patterns/dissect/assemble';
import type { PatternDomain } from '@/lib/patterns/vocabulary';

const ctx = { workspaceId: 'ws1', requestId: 'r1', userId: 'u1' } as unknown as WorkspaceRequestContext;
const empty = () => ({ entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] });
const read = (output: unknown): ExtractResult => ({ ok: true, output, tokensUsed: 10, costMicroUsd: 5, callIds: ['c'] });
const MOUNTED = () => ({ mounted: true as const, record: { format: 'inkquisitor-pattern-dissect-record/1', hash: 'abc' } });

function scripted(answers: readonly ExtractResult[]): { dissector: FactExtractor; requests: ExtractRequest[] } {
    const requests: ExtractRequest[] = [];
    return {
        requests,
        dissector: {
            async extract(request) {
                requests.push(request);
                return answers[requests.length - 1] ?? read(empty());
            },
        },
    };
}

const OWN_UNITS = ['ch1', 'ch2', 'ch3'];
const UNIT_TEXT = {
    ch1: 'Mira sailed to the island of Tolan and lived there for a year.',
    ch2: 'At Tolan the fishers welcomed Mira and gave her bread and a bed.',
    ch3: 'Mira left the island at last and went home across the sea.',
};
const request = (over: Partial<DissectWorkRequest> = {}): DissectWorkRequest => ({
    domain: 'NARRATIVE',
    work: { own: true },
    workUnits: OWN_UNITS,
    units: OWN_UNITS.map((key) => ({ key, text: UNIT_TEXT[key as keyof typeof UNIT_TEXT] })),
    seed: [{ key: 'mira', kind: 'CHARACTER', name: 'Mira' }],
    bookId: null,
    generator: { kind: 'structural', id: 'structural' },
    ...over,
});
const deps = (over: Partial<PatternDissectionDeps> = {}): PatternDissectionDeps => ({ gate: jest.fn(MOUNTED), charge: jest.fn(), sleep: async () => undefined, ...over });

beforeEach(() => {
    jest.mocked(assertPermission).mockClear();
    jest.mocked(modelUnavailableReason).mockReturnValue(null);
    jest.mocked(callStructured).mockReset();
});

const reasonOf = async (p: Promise<unknown>) => {
    try {
        await p;
    } catch (err) {
        return (err as { details?: { reason?: string } }).details?.reason ?? (err as Error).message;
    }
    return 'NO_ERROR';
};

describe('before anything is sent', () => {
    it('asks workspace.manage first; a refusal reaches neither the gate nor the dissector', async () => {
        jest.mocked(assertPermission).mockRejectedValueOnce(new ForbiddenError('no'));
        const s = scripted([]);
        const d = deps({ dissector: s.dissector });
        await expect(dissectWork(ctx, request(), d)).rejects.toThrow(ForbiddenError);
        expect(assertPermission).toHaveBeenCalledWith(ctx, 'workspace.manage');
        expect([jest.mocked(d.gate).mock.calls.length, s.requests.length]).toEqual([0, 0]);
    });

    it.each([
        ['UNKNOWN_DOMAIN', { domain: 'EXPOSITORY' as never }],
        ['UNKNOWN_WORK', { work: { catalogue: 'AENEID' } as never }],
        ['WORK_UNITS_MISMATCH', { work: { catalogue: 'ODYSSEY' as const }, workUnits: ['od.1', 'od.2'], units: [{ key: 'od.1', text: 'Sing.' }] }],
        ['BAD_UNIT_KEY', { workUnits: ['ch1', 'bad key'], units: [{ key: 'ch1', text: 'x' }] }],
        ['BAD_UNIT_KEY', { workUnits: [`c${'h'.repeat(120)}`], units: [{ key: `c${'h'.repeat(120)}`, text: 'x' }] }],
        ['DUPLICATE_UNIT', { workUnits: ['ch1', 'ch1'], units: [] }],
        ['DUPLICATE_UNIT', { units: [{ key: 'ch1', text: 'a' }, { key: 'ch1', text: 'b' }] }],
        ['UNIT_NOT_IN_WORK', { units: [{ key: 'ch9', text: 'a' }] }],
        ['UNITS_OUT_OF_ORDER', { units: [{ key: 'ch2', text: 'a' }, { key: 'ch1', text: 'b' }] }],
        ['BAD_SEED', { seed: [{ key: 'mira', kind: 'CHARACTER' as const, name: '' }] }],
        ['NARRATOR_NOT_SEEDED', { narratorKey: 'nobody' }],
        ['BAD_GENERATOR', { generator: { kind: 'oracle', id: 'x' } as never }],
    ])('%s is refused before the gate', async (reason, over) => {
        const s = scripted([]);
        const d = deps({ dissector: s.dissector });
        expect(await reasonOf(dissectWork(ctx, request(over), d))).toBe(reason);
        expect([jest.mocked(d.gate).mock.calls.length, s.requests.length]).toEqual([0, 0]);
    });

    it('the deployment’s own dissector is a model’s: a structural generator beside it is GENERATOR_MISMATCH', async () => {
        expect(await reasonOf(dissectWork(ctx, request(), deps()))).toBe('GENERATOR_MISMATCH');
        expect(callStructured).not.toHaveBeenCalled();
    });

    it('no call can be made: AI_UNAVAILABLE, the gate not asked; a handed-in dissector is not held to it', async () => {
        jest.mocked(modelUnavailableReason).mockReturnValue('AI_DISABLED');
        const d = deps();
        expect(await reasonOf(dissectWork(ctx, request({ generator: { kind: 'model', id: 'evals-run:1' } }), d))).toBe('AI_UNAVAILABLE');
        expect(jest.mocked(d.gate).mock.calls.length).toBe(0);
        const s = scripted([]);
        await dissectWork(ctx, request(), deps({ dissector: s.dissector }));
        expect(s.requests.length).toBe(3);
    });

    it('a gate that does not mount: PATTERN_DISSECT_NOT_EVALUATED naming its reason, nothing sent', async () => {
        const s = scripted([]);
        const d = deps({ dissector: s.dissector, gate: () => ({ mounted: false, reason: 'RECORD_MISSING', detail: 'none' }) });
        const err = await dissectWork(ctx, request(), d).catch((e: unknown) => e as { details: Record<string, string> });
        expect(err).toMatchObject({ details: { reason: 'PATTERN_DISSECT_NOT_EVALUATED', gate: 'RECORD_MISSING' } });
        expect(s.requests.length).toBe(0);
    });
});

describe('the run', () => {
    it('threads one registry across the work, mints opaque keys for an own work, and pins the record and prompt', async () => {
        const s = scripted([read({ ...empty(), entities: [{ tag: 'N1', name: 'Tolan', kind: 'SETTING', quote: 'to the island of Tolan' }] })]);
        const { candidate, stopped } = await dissectWork(ctx, request(), deps({ dissector: s.dissector }));
        expect(stopped).toBeNull();
        const block = (r: ExtractRequest) => r.data.find((b) => b.label === DISSECT_BLOCK_LABELS.ENTITIES)?.text ?? '';
        expect(block(s.requests[0])).not.toContain('Tolan');
        expect(block(s.requests[1])).toContain('Tolan');
        expect(candidate.entities.map((e) => [e.key, e.name, e.origin])).toEqual([
            ['mira', 'Mira', 'SEEDED'],
            ['e1', 'Tolan', 'DECLARED'],
        ]);
        const template = PATTERN_DISSECT_PROMPTS.NARRATIVE;
        expect(candidate.prompt).toEqual({ id: template.id, version: template.version, contentHash: promptContentHash(template, dissectOutputSchemaFor('NARRATIVE')) });
        expect(candidate.record).toEqual(MOUNTED().record);
        expect(candidate.dissection.units.map((u) => u.key)).toEqual(OWN_UNITS);
    });

    it('a catalogue work mints slugs a reviewer reads', async () => {
        const units = [{ key: 'od.5', text: 'Hermes came to the cave of Calypso, where she sat weaving.' }];
        const s = scripted([read({ ...empty(), entities: [{ tag: 'N1', name: 'Hermes', kind: 'CHARACTER', quote: 'Hermes came to the cave' }] })]);
        const { candidate } = await dissectWork(ctx, request({ work: { catalogue: 'ODYSSEY' }, workUnits: catalogueWorkUnits('ODYSSEY'), units, seed: [] }), deps({ dissector: s.dissector }));
        expect(candidate.entities.map((e) => e.key)).toEqual(['e.hermes']);
        expect(candidate.occurrences).toEqual([]);
        expect(candidate.dissection.units).toEqual([{ key: 'od.5', state: 'READ' }]);
    });

    it('each call is charged one call of the workspace’s minute first', async () => {
        const charge = jest.fn();
        const s = scripted([]);
        await dissectWork(ctx, request(), deps({ dissector: s.dissector, charge }));
        expect(charge.mock.calls).toEqual([
            ['ws1', 1],
            ['ws1', 1],
            ['ws1', 1],
        ]);
    });

    it('a minute that will not clear stops the run MODEL_RATE_LIMITED, the later units unlisted', async () => {
        let n = 0;
        const charge = () => {
            if (++n > 1) throw new RateLimitedError('slow down', { retryAfterMs: 60_000 });
        };
        const s = scripted([]);
        const { candidate, stopped } = await dissectWork(ctx, request(), deps({ dissector: s.dissector, charge }));
        expect(stopped).toBe('MODEL_RATE_LIMITED');
        expect(s.requests.length).toBe(1);
        expect(candidate.stopped).toEqual({ reason: 'MODEL_RATE_LIMITED', unit: 'ch2' });
        expect(candidate.dissection.units.map((u) => [u.key, u.state])).toEqual([
            ['ch1', 'READ'],
            ['ch2', 'CUT'],
        ]);
    });

    it('an aborted signal stops the run ABORTED with nothing sent', async () => {
        const ac = new AbortController();
        ac.abort();
        const s = scripted([]);
        const { stopped } = await dissectWork(ctx, request(), deps({ dissector: s.dissector, signal: ac.signal }));
        expect([stopped, s.requests.length]).toEqual(['ABORTED', 0]);
    });

    it('the deployment’s dissector calls the wrapper in the context, and a kill switch mid-run stops it', async () => {
        const ok = { callId: 'c1', value: empty(), outcome: 'OK' as const, attempts: 1, reviewRequired: false, guardRuleIds: [], costMicroUsd: 5, tokensUsed: 10 };
        const { AiUnavailableError } = jest.requireActual('@/lib/ai/errors') as typeof import('@/lib/ai/errors');
        jest.mocked(callStructured).mockResolvedValueOnce(ok).mockRejectedValueOnce(new AiUnavailableError('AI_DISABLED'));
        const { stopped, candidate } = await dissectWork(ctx, request({ generator: { kind: 'model', id: 'evals-run:7' } }), deps());
        expect(stopped).toBe('KILL_SWITCH');
        expect(jest.mocked(callStructured).mock.calls.map((c) => c[0])).toEqual([ctx, ctx]);
        expect(candidate.generator).toEqual({ kind: 'model', id: 'evals-run:7' });
    });

    it('log lines carry the unit index, codes and counts, never a key or a word of the text', async () => {
        const info = jest.spyOn(logger, 'info');
        const s = scripted([read({ ...empty(), entities: [{ tag: 'N1', name: 'Tolan', kind: 'SETTING', quote: 'to the island of Tolan' }] })]);
        await dissectWork(ctx, request(), deps({ dissector: s.dissector }));
        const lines = info.mock.calls.filter((c) => String(c[0]).startsWith('patterns.dissect'));
        expect(lines.length).toBe(3);
        const logged = JSON.stringify(lines);
        for (const word of ['Tolan', 'Mira', 'island', 'ch1', 'ch2', 'ch3']) expect(logged).not.toContain(word);
        expect(lines.map((c) => (c[1] as { unit: number }).unit)).toEqual([0, 1, 2]);
        info.mockRestore();
    });
});

describe('one unit', () => {
    it('takes the registry it is given and asks the same checks', async () => {
        const registry = seedRegistry([{ key: 'mira', kind: 'CHARACTER', name: 'Mira' }], NO_ENTITY_LOOKUP);
        const s = scripted([]);
        const { result } = await dissectUnit(ctx, { domain: 'NARRATIVE', work: { own: true }, unit: { key: 'ch1', text: UNIT_TEXT.ch1 }, unitIndex: 0, registry, bookId: null }, deps({ dissector: s.dissector }));
        expect(result.report.state).toBe('READ');
        expect(assertPermission).toHaveBeenCalledWith(ctx, 'workspace.manage');
        expect(await reasonOf(dissectUnit(ctx, { domain: 'NARRATIVE', work: { own: true }, unit: { key: 'ch1', text: 'x' }, unitIndex: 0, registry, bookId: null, narratorKey: 'nobody' }, deps({ dissector: s.dissector })))).toBe('NARRATOR_NOT_SEEDED');
    });
});

describe('the narrator mark and the price model (D90, rule 9)', () => {
    it('a narrator must be a SEEDED entity: one the model declared in an earlier unit is NARRATOR_NOT_SEEDED', async () => {
        const registry = seedRegistry([{ key: 'mira', kind: 'CHARACTER', name: 'Mira' }], NO_ENTITY_LOOKUP);
        const declaring = scripted([read({ ...empty(), entities: [{ tag: 'N1', name: 'Tolan', kind: 'SETTING', quote: 'to the island of Tolan' }] })]);
        const first = await dissectUnit(ctx, { domain: 'NARRATIVE', work: { own: true }, unit: { key: 'ch1', text: UNIT_TEXT.ch1 }, unitIndex: 0, registry, bookId: null }, deps({ dissector: declaring.dissector }));
        const declared = first.result.registry.entities.find((e) => e.origin === 'DECLARED');
        expect(declared?.name).toBe('Tolan');
        const s = scripted([]);
        const later = { domain: 'NARRATIVE' as const, work: { own: true as const }, unit: { key: 'ch2', text: UNIT_TEXT.ch2 }, unitIndex: 1, registry: first.result.registry, bookId: null };
        expect(await reasonOf(dissectUnit(ctx, { ...later, narratorKey: declared!.key }, deps({ dissector: s.dissector })))).toBe('NARRATOR_NOT_SEEDED');
        expect(s.requests.length).toBe(0);
        // The seeded entity may be marked.
        await dissectUnit(ctx, { ...later, narratorKey: 'mira' }, deps({ dissector: s.dissector }));
        expect(s.requests.length).toBe(1);
    });

    it('a handed-in dissector is priced at the model it is given, in the plan and at each call: a dearer one sends nothing', async () => {
        jest.mocked(dissectPieceWorstCase).mockClear();
        jest.mocked(dissectCallWorstCase).mockClear();
        const s = scripted([]);
        const { candidate } = await dissectWork(ctx, request(), deps({ dissector: s.dissector, model: 'claude-fable-5' }));
        expect(s.requests.length).toBe(0);
        expect(candidate.dissection.units.map((u) => u.state)).toEqual(['CUT', 'CUT', 'CUT']);
        const pieceModels = jest.mocked(dissectPieceWorstCase).mock.calls.map((c) => c[3]);
        expect(pieceModels.length).toBeGreaterThan(0);
        expect(new Set(pieceModels)).toEqual(new Set(['claude-fable-5']));
        expect(jest.mocked(dissectCallWorstCase).mock.calls.every((c) => c[2] === 'claude-fable-5')).toBe(true);
        jest.mocked(dissectPieceWorstCase).mockClear();
        const cheap = scripted([]);
        await dissectWork(ctx, request(), deps({ dissector: cheap.dissector }));
        expect(cheap.requests.length).toBe(3);
        expect(new Set(jest.mocked(dissectPieceWorstCase).mock.calls.map((c) => c[3]))).toEqual(new Set([undefined]));
        // Named explicitly, a model whose calls fit is priced at it at each call too, not only in the plan.
        jest.mocked(dissectCallWorstCase).mockClear();
        const named = scripted([]);
        const model = modelForTier(PATTERN_DISSECT_PROMPTS.NARRATIVE.tier);
        await dissectWork(ctx, request(), deps({ dissector: named.dissector, model }));
        expect(named.requests.length).toBe(3);
        expect(jest.mocked(dissectCallWorstCase).mock.calls.map((c) => c[2])).toEqual([model, model, model]);
    });

    it('a price model beside the deployment’s own dissector is refused before anything is asked or sent', async () => {
        const d = deps({ model: 'claude-fable-5' });
        expect(await reasonOf(dissectWork(ctx, request({ generator: { kind: 'model', id: 'evals-run:1' } }), d))).toBe('DISSECT_MODEL_NEEDS_DISSECTOR');
        expect([jest.mocked(d.gate).mock.calls.length, jest.mocked(callStructured).mock.calls.length]).toEqual([0, 0]);
        const registry = seedRegistry([{ key: 'mira', kind: 'CHARACTER', name: 'Mira' }], NO_ENTITY_LOOKUP);
        expect(await reasonOf(dissectUnit(ctx, { domain: 'NARRATIVE', work: { own: true }, unit: { key: 'ch1', text: UNIT_TEXT.ch1 }, unitIndex: 0, registry, bookId: null }, d))).toBe('DISSECT_MODEL_NEEDS_DISSECTOR');
        expect(callStructured).not.toHaveBeenCalled();
    });
});

describe('the gate’s contract (D11, D54)', () => {
    /** The evaluation package's verdict: its own record kind beside the pin the candidate carries. */
    type EvaluationGateVerdict = { readonly mounted: true; readonly recordKind: 'structural' | 'model'; readonly record: CandidateRecordPin } | { readonly mounted: false; readonly reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD'; readonly detail: string };

    it('a verdict that also names its record kind is a gate, and the candidate pins the record it mounted', async () => {
        const evaluationGate = (domain: PatternDomain): EvaluationGateVerdict =>
            domain === 'NARRATIVE' ? { mounted: true, recordKind: 'structural', record: { format: 'inkquisitor-pattern-dissect-record/1', hash: 'from-the-evaluation-gate' } } : { mounted: false, reason: 'NO_PASSING_RECORD', detail: domain };
        const gate: PatternDissectionDeps['gate'] = evaluationGate;
        const s = scripted([]);
        const { candidate } = await dissectWork(ctx, request(), deps({ dissector: s.dissector, gate }));
        expect(candidate.record).toEqual({ format: 'inkquisitor-pattern-dissect-record/1', hash: 'from-the-evaluation-gate' });
    });
});
