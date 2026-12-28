/**
 * A WORK'S UNITS, ASSEMBLED (Phase 8.1; rules 1, 2 and 6, D53, D54, hazard 12). Unit results made by the replay (so
 * every item passed the validator) assemble into a dissection the input shape accepts; places stand on each work's own
 * scheme; a unit nobody read is unlisted, so an absence over the work is UNKNOWN; a long telling is stitched across
 * units, nested ones by the most recently opened, and what cannot be stitched or nested is dropped and counted.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, evaluate, holds } from '@/lib/tensor-logic';
import { catalogueWorkUnits, patternProgram, workInput, workProblems, type DissectedWork, type PatternDef } from '@/lib/patterns/input-shape';
import { assembleWork, catalogueCandidateRefusal, DISSECTION_CANDIDATE_FORMAT, type AssembleInput } from '@/lib/patterns/dissect/assemble';
import { NO_ENTITY_LOOKUP, nameSlugEntityKeys, opaqueEntityKeys, seedRegistry, type EntityRegistry, type SeedEntity } from '@/lib/patterns/dissect/identity';
import { replayUnit, type DissectCallRecord, type UnitResult } from '@/lib/patterns/dissect/run';
import { positionsForWork } from '@/lib/patterns/dissect/unit-text';
import { rng } from '../../../helpers/random-graph';

const empty = () => ({ entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] });

const ODYSSEY: DissectedWork = { catalogue: 'ODYSSEY' };
const OWN: DissectedWork = { own: true };

const SEED: readonly SeedEntity[] = [
    { key: 'ana', kind: 'CHARACTER', name: 'Ana' },
    { key: 'bo', kind: 'CHARACTER', name: 'Bo' },
    { key: 'cy', kind: 'CHARACTER', name: 'Cy' },
];

/** One unit, through the replay of one READ record over its whole text, shown the seed's entities (E1, E2, …). */
function unitResult(work: DissectedWork, key: string, index: number, text: string, output: unknown, registry: EntityRegistry, seed: readonly SeedEntity[] = SEED): UnitResult {
    const shown = seed.map((s) => s.key).filter((k) => registry.entities.some((e) => e.key === k));
    const record: DissectCallRecord = { offset: 0, length: text.length, shown, blockBytes: 30, outcome: 'READ', errorCode: null, output, tokensUsed: 0, costMicroUsd: 0, callIds: [] };
    return replayUnit({ domain: 'NARRATIVE', unit: { key, text }, unitIndex: index, positions: positionsForWork(work), lookup: NO_ENTITY_LOOKUP, mint: 'own' in work ? opaqueEntityKeys : nameSlugEntityKeys, narratorKey: null, bookId: null }, registry, [record]);
}

/** Units of a work in order, the registry threaded. */
function unitsOf(work: DissectedWork, workUnits: readonly string[], parts: readonly [string, string, unknown][], seed: readonly SeedEntity[] = SEED): { units: UnitResult[]; registry: EntityRegistry } {
    let registry = seedRegistry(seed, NO_ENTITY_LOOKUP);
    const units: UnitResult[] = [];
    for (const [key, text, output] of parts) {
        const r = unitResult(work, key, workUnits.indexOf(key), text, output, registry, seed);
        units.push(r);
        registry = r.registry;
    }
    return { units, registry };
}

const PIN = { prompt: { id: 'patterns.dissect.narrative', version: 'v', contentHash: 'h' }, record: { format: 'f', hash: 'r' }, generator: { kind: 'structural' as const, id: 'structural' } };
function assemble(work: DissectedWork, workUnits: readonly string[], parts: readonly [string, string, unknown][], extra: Partial<AssembleInput> = {}) {
    const { units, registry } = unitsOf(work, workUnits, parts);
    return assembleWork({ domain: 'NARRATIVE', work, workUnits, units, registry, stopped: null, ...PIN, ...extra });
}
function candidateOf(...args: Parameters<typeof assemble>) {
    const r = assemble(...args);
    if (!r.ok) throw new Error(JSON.stringify(r.problems));
    return r.candidate;
}

const frame = (teller: string, listeners: string[], opensQuote: string, closesQuote: string) => ({ ...empty(), frames: [{ teller, listeners, opensQuote, closesQuote }] });
const OD = catalogueWorkUnits('ODYSSEY');
const OPENS_A = 'Ana began to tell Bo of all her wanderings since the war.';
const CLOSES_A = 'And so the tale of Ana was done, and Bo sat silent in the hall.';
const OPENS_B = 'Ana began again, and told Bo of the island in the west.';
const CLOSES_B = 'That was the end of the island tale, and Bo said nothing.';

describe('frames, stitched across units', () => {
    it('a telling that opens in one book and closes in another is one frame', () => {
        const c = candidateOf(ODYSSEY, OD, [
            ['od.9', OPENS_A, frame('E1', ['E2'], OPENS_A.slice(0, 40), '')],
            ['od.10', 'Bo listened through the night.', empty()],
            ['od.12', CLOSES_A, frame('E1', ['E2'], '', CLOSES_A.slice(0, 40))],
        ]);
        expect(c.dissection.frames).toEqual([{ key: 'od.9:f1', teller: 'ana', listeners: ['bo'], opens: { unit: 'od.9', offset: 0 }, closes: { unit: 'od.12', offset: 0 } }]);
        expect(c.frames.map((f) => [f.opens.unit, f.closes.unit])).toEqual([['od.9', 'od.12']]);
        expect(c.dropped.FRAME_NOT_CLOSED + c.dropped.FRAME_NOT_OPENED).toBe(0);
    });

    it('a close by a teller with two open frames closes the most recent one', () => {
        const c = candidateOf(ODYSSEY, OD, [
            ['od.9', OPENS_A, frame('E1', ['E2'], OPENS_A.slice(0, 40), '')],
            ['od.10', OPENS_B, frame('E1', ['E2'], OPENS_B.slice(0, 40), '')],
            ['od.11', CLOSES_B, frame('E1', ['E2'], '', CLOSES_B.slice(0, 40))],
            ['od.12', CLOSES_A, frame('E1', ['E2'], '', CLOSES_A.slice(0, 40))],
        ]);
        expect(c.dissection.frames.map((f) => [f.key, f.opens.unit, f.closes.unit])).toEqual([
            ['od.9:f1', 'od.9', 'od.12'],
            ['od.10:f1', 'od.10', 'od.11'],
        ]);
        expect(workProblems(c.dissection)).toEqual([]);
    });

    it('a frame closes where its closing quote’s LAST character stands: a close over two lines of verse closes on the second', () => {
        const inferno: DissectedWork = { catalogue: 'INFERNO' };
        const text = ['Ana began to tell Bo of all her wanderings,', 'and Bo listened in the hall all night,', 'and so the tale of Ana was done', 'and Bo sat silent at the end of it.'].join('\n');
        const c = candidateOf(inferno, catalogueWorkUnits('INFERNO'), [['inf.1', text, frame('E1', ['E2'], 'Ana began to tell Bo of all her wanderings', 'and so the tale of Ana was done\nand Bo sat silent')]]);
        expect(c.dissection.frames.map((f) => [f.opens, f.closes])).toEqual([[{ unit: 'inf.1', offset: 1 }, { unit: 'inf.1', offset: 4 }]]);
    });

    it('listeners met at either end are joined', () => {
        const c = candidateOf(ODYSSEY, OD, [
            ['od.9', OPENS_A, frame('E1', ['E2'], OPENS_A.slice(0, 40), '')],
            ['od.12', `${CLOSES_A} Cy wept.`, frame('E1', ['E3'], '', CLOSES_A.slice(0, 40))],
        ]);
        expect(c.dissection.frames[0].listeners).toEqual(['bo', 'cy']);
    });

    it('a close with no frame open is dropped FRAME_NOT_OPENED; an open never closed FRAME_NOT_CLOSED', () => {
        const unopened = candidateOf(ODYSSEY, OD, [['od.12', CLOSES_A, frame('E1', ['E2'], '', CLOSES_A.slice(0, 40))]]);
        expect([unopened.dissection.frames.length, unopened.dropped.FRAME_NOT_OPENED]).toEqual([0, 1]);
        const unclosed = candidateOf(ODYSSEY, OD, [['od.9', OPENS_A, frame('E1', ['E2'], OPENS_A.slice(0, 40), '')]]);
        expect([unclosed.dissection.frames.length, unclosed.dropped.FRAME_NOT_CLOSED]).toEqual([0, 1]);
    });

    it('a close of an older frame drops the frames opened after it', () => {
        const c = candidateOf(ODYSSEY, OD, [
            ['od.9', OPENS_A, frame('E1', ['E2'], OPENS_A.slice(0, 40), '')],
            ['od.10', `${OPENS_B} Cy too began.`, { ...empty(), frames: [{ teller: 'E3', listeners: ['E2'], opensQuote: 'Cy too began', closesQuote: '' }] }],
            ['od.12', CLOSES_A, frame('E1', ['E2'], '', CLOSES_A.slice(0, 40))],
        ]);
        expect(c.dissection.frames.map((f) => f.key)).toEqual(['od.9:f1']);
        expect(c.dropped.FRAME_NOT_CLOSED).toBe(1);
    });

    it('two frames that cross are not nested: the later starting is dropped, FRAMES_CROSS', () => {
        const text = 'Ana began her tale to Bo at the gate. Then Bo began his own tale to Ana. Ana finished her tale at the gate. Bo finished his tale at last.';
        const c = candidateOf(OWN, ['ch1'], [
            [
                'ch1',
                text,
                {
                    ...empty(),
                    frames: [
                        { teller: 'E1', listeners: ['E2'], opensQuote: 'Ana began her tale to Bo', closesQuote: 'Ana finished her tale at the gate' },
                        { teller: 'E2', listeners: ['E1'], opensQuote: 'Bo began his own tale to Ana', closesQuote: 'Bo finished his tale at last' },
                    ],
                },
            ],
        ]);
        expect(c.dissection.frames.map((f) => f.teller)).toEqual(['ana']);
        expect(c.dropped.FRAMES_CROSS).toBe(1);
        expect(workProblems(c.dissection)).toEqual([]);
    });
});

describe('ties', () => {
    const tieText = 'Ana and Bo were sister and brother, born of one mother in the hills.';
    const tie = (tie: string, a: string, b: string) => ({ ...empty(), ties: [{ tie, a, b, at: '', quote: 'Ana and Bo were sister and brother' }] });

    it('one a code and pair of ends across the work; either order for a symmetric tie', () => {
        const c = candidateOf(OWN, ['ch1', 'ch2'], [
            ['ch1', tieText, tie('KIN', 'E1', 'E2')],
            ['ch2', tieText, tie('KIN', 'E2', 'E1')],
        ]);
        expect(c.dissection.ties).toEqual([{ key: 'ch1:t1', tie: 'KIN', a: 'ana', b: 'bo' }]);
        expect(c.dropped.TIE_REPEATED).toBe(1);
        const directed = candidateOf(OWN, ['ch1', 'ch2'], [
            ['ch1', tieText, tie('GUIDANCE', 'E1', 'E2')],
            ['ch2', tieText, tie('GUIDANCE', 'E2', 'E1')],
        ]);
        expect(directed.dissection.ties.map((t) => [t.a, t.b])).toEqual([
            ['ana', 'bo'],
            ['bo', 'ana'],
        ]);
    });

    it('a tie stated at an occurrence carries that occurrence’s key into the dissection', () => {
        const text = `${sentence('grey')} Ana and Bo were sister and brother.`;
        const c = candidateOf(OWN, ['ch1'], [['ch1', text, { ...empty(), occurrences: [testAt('grey')], ties: [{ tie: 'KIN', a: 'E1', b: 'E2', at: 'O1', quote: 'Ana and Bo were sister and brother' }] }]]);
        expect(c.dissection.ties).toEqual([{ key: 'ch1:t1', tie: 'KIN', a: 'ana', b: 'bo', at: 'ch1:o1' }]);
        expect(workProblems(c.dissection)).toEqual([]);
    });

    it('a tie whose ends are one entity is dropped TIE_SELF', () => {
        const { units, registry } = unitsOf(OWN, ['ch1'], [['ch1', tieText, tie('KIN', 'E1', 'E2')]]);
        const self = { ...units[0], items: { ...units[0].items, ties: units[0].items.ties.map((t) => ({ ...t, b: t.a })) } };
        const r = assembleWork({ domain: 'NARRATIVE', work: OWN, workUnits: ['ch1'], units: [self], registry, stopped: null, ...PIN });
        if (!r.ok) throw new Error('refused');
        expect([r.candidate.dissection.ties.length, r.candidate.dropped.TIE_SELF]).toEqual([0, 1]);
    });
});

const testAt = (w: string) => ({ tag: 'O1', move: 'TEST', slots: [{ slot: 'tester', entity: 'E1' }, { slot: 'tested', entity: 'E2' }], quote: `Ana tested Bo beside the ${w} stone`, gloss: `Ana tested Bo beside the ${w} stone.` });
const sentence = (w: string) => `Ana tested Bo beside the ${w} stone in the morning light.`;

describe('places, keys and units', () => {
    it('places stand on each work’s scheme: a character, a Butler paragraph, a line', () => {
        const own = candidateOf(OWN, ['ch1'], [['ch1', `Before. ${sentence('grey')}`, { ...empty(), occurrences: [testAt('grey')] }]]);
        expect(own.dissection.occurrences[0].at).toEqual({ unit: 'ch1', offset: 'Before. '.length });
        const od = candidateOf(ODYSSEY, OD, [['od.9', `The argument.\n\n${sentence('grey')}`, { ...empty(), occurrences: [testAt('grey')] }]]);
        expect(od.dissection.occurrences[0].at).toEqual({ unit: 'od.9', offset: 1 });
        const inf: DissectedWork = { catalogue: 'INFERNO' };
        const lines = candidateOf(inf, catalogueWorkUnits('INFERNO'), [['inf.1', `First line,\nsecond line,\n${sentence('grey')}`, { ...empty(), occurrences: [testAt('grey')] }]]);
        expect(lines.dissection.occurrences[0].at).toEqual({ unit: 'inf.1', offset: 3 });
        expect(lines.occurrences[0].opens).toEqual({ unit: 'inf.1', offset: 3 });
    });

    it('occurrence keys follow the work’s order, whatever order the units arrive in', () => {
        const parts: [string, string, unknown][] = [
            ['ch1', `${sentence('grey')}\n${sentence('red')}`, { ...empty(), occurrences: [testAt('grey'), { ...testAt('red'), tag: 'O2' }] }],
            ['ch2', sentence('blue'), { ...empty(), occurrences: [testAt('blue')] }],
        ];
        const { units, registry } = unitsOf(OWN, ['ch1', 'ch2'], parts);
        const forward = assembleWork({ domain: 'NARRATIVE', work: OWN, workUnits: ['ch1', 'ch2'], units, registry, stopped: null, ...PIN });
        const backward = assembleWork({ domain: 'NARRATIVE', work: OWN, workUnits: ['ch1', 'ch2'], units: [...units].reverse(), registry, stopped: null, ...PIN });
        expect(forward).toEqual(backward);
        if (!forward.ok) throw new Error('refused');
        expect(forward.candidate.dissection.occurrences.map((o) => o.key)).toEqual(['ch1:o1', 'ch1:o2', 'ch2:o1']);
        expect(forward.candidate.occurrences.map((o) => o.quote)).toEqual(['Ana tested Bo beside the grey stone', 'Ana tested Bo beside the red stone', 'Ana tested Bo beside the blue stone']);
    });

    it('the candidate names its prompt, record, generator and rule, and lists every registry entity', () => {
        const c = candidateOf(OWN, ['ch1'], [['ch1', sentence('grey'), { ...empty(), occurrences: [testAt('grey')] }]]);
        expect([c.format, c.record, c.generator, c.slotKindRule]).toEqual([DISSECTION_CANDIDATE_FORMAT, PIN.record, PIN.generator, 'ACCEPTS']);
        expect(c.dissection.entities).toEqual(SEED.map((s) => ({ key: s.key, kind: s.kind })));
        expect(c.entities.map((e) => [e.key, e.origin, e.resolution])).toEqual(SEED.map((s) => [s.key, 'SEEDED', 'RESOLVED']));
    });

    const TESTED: PatternDef = { name: 'Tested', roles: ['tester', 'tested'], steps: [{ key: 'test', move: 'TEST', slots: { tester: 'tester', tested: 'tested' } }] };
    const verdict = (c: ReturnType<typeof candidateOf>) => {
        const p = patternProgram([TESTED]);
        if (!p.ok) throw new Error('program');
        const compiled = compile(p.program);
        if (!compiled.ok) throw new Error('compile');
        const input = workInput(c.dissection);
        if (!input.ok) throw new Error('input');
        return holds(evaluate(compiled.program, input.input), 'Tested');
    };

    it('a unit nobody read is unlisted, so an absence over the work is UNKNOWN, never NOT_FOUND', () => {
        const disguise = { ...empty(), occurrences: [{ tag: 'O1', move: 'DISGUISE', slots: [{ slot: 'disguiser', entity: 'E1' }, { slot: 'disguised', entity: 'E2' }], quote: 'Ana disguised Bo as a beggar', gloss: 'Ana disguised Bo as a beggar.' }] };
        const ch1: [string, string, unknown] = ['ch1', 'Ana disguised Bo as a beggar by the river.', disguise];
        const part = candidateOf(OWN, ['ch1', 'ch2'], [ch1]);
        expect(part.dissection.units).toEqual([{ key: 'ch1', state: 'READ' }]);
        const v = verdict(part);
        expect(v.value).toBe('UNKNOWN');
        const whole = candidateOf(OWN, ['ch1', 'ch2'], [ch1, ['ch2', 'Bo walked by the sea.', empty()]]);
        expect(verdict(whole).value).toBe('NOT_FOUND');
    });

    it('a stop is carried on the candidate', () => {
        const c = candidateOf(OWN, ['ch1', 'ch2'], [['ch1', sentence('grey'), empty()]], { stopped: { reason: 'KILL_SWITCH', unit: 'ch1' } });
        expect(c.stopped).toEqual({ reason: 'KILL_SWITCH', unit: 'ch1' });
    });
});

describe('assembled from validated units, the input shape accepts it (property)', () => {
    const WORDS = ['grey', 'red', 'blue', 'white', 'black', 'green', 'gold', 'tall', 'low', 'old'];
    // A setting and a faction beside the three characters, so the drawn items reach ends, listeners and slots of a
    // kind their tie, telling or move does not take: the validator must refuse them, or the assembly is refused.
    const WIDE_SEED: readonly SeedEntity[] = [...SEED, { key: 'fort', kind: 'SETTING', name: 'the hill fort' }, { key: 'riders', kind: 'FACTION', name: 'the Grey Riders' }];
    const PEOPLE = ['E1', 'E2', 'E3'];
    const WIDE = ['E4', 'E5'];
    const CLOSING = 'The Grey Riders watched from the hill fort.';
    const SEEDS = 120;
    function caseOf(seed: number) {
        const next = rng(seed);
        const pick = <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)];
        // Mostly a character, now and then the setting or the faction.
        const tag = () => (next() < 0.8 ? pick(PEOPLE) : pick(WIDE));
        const units = ['ch1', 'ch2', 'ch3'];
        const parts: [string, string, unknown][] = units.map((key) => {
            const ws = WORDS.filter(() => next() < 0.6);
            const text = [...ws.map(sentence), CLOSING].join('\n');
            const occurrences = ws.slice(0, 6).map((w, i) => ({ ...testAt(w), tag: `O${i + 1}`, slots: [{ slot: 'tester', entity: tag() }, { slot: 'tested', entity: tag() }] }));
            const quotes = ws.map((w) => `Ana tested Bo beside the ${w} stone`);
            const listenersOf = () => (next() < 0.3 ? [tag(), tag()] : [tag()]);
            const frames = quotes.length === 0 ? [] : Array.from({ length: Math.floor(next() * 6) }, () => ({ teller: tag(), listeners: listenersOf(), opensQuote: next() < 0.7 ? pick(quotes) : '', closesQuote: next() < 0.7 ? pick(quotes) : '' }));
            const ties = quotes.length === 0 ? [] : Array.from({ length: Math.floor(next() * 3) }, () => ({ tie: pick(['KIN', 'GUIDANCE', 'LOVE']), a: tag(), b: tag(), at: '', quote: pick(quotes) }));
            const storyOrder = occurrences.length < 2 ? [] : Array.from({ length: Math.floor(next() * 3) }, () => ({ before: pick(occurrences).tag, after: pick(occurrences).tag, quote: pick(quotes) }));
            return [key, text, { entities: [], occurrences, ties, frames, storyOrder }];
        });
        const { units: results, registry } = unitsOf(OWN, units, parts.filter(() => next() < 0.8), WIDE_SEED);
        return { results, r: assembleWork({ domain: 'NARRATIVE', work: OWN, workUnits: units, units: results, registry, stopped: null, ...PIN }) };
    }

    it(`over ${SEEDS} seeds, every assembly is accepted, and the cases reach every kind, every frame drop and every kind refusal`, () => {
        const seen = { occurrences: 0, ties: 0, frames: 0, storyOrder: 0, FRAMES_CROSS: 0, FRAME_NOT_OPENED: 0, FRAME_NOT_CLOSED: 0, TIE_REPEATED: 0, tieKind: 0, frameKind: 0, frameRepeat: 0, slotKind: 0 };
        for (let seed = 1; seed <= SEEDS; seed++) {
            const { results, r } = caseOf(seed);
            for (const u of results) {
                seen.tieKind += u.report.refusals.ties.KIND_NOT_ACCEPTED ?? 0;
                seen.frameKind += u.report.refusals.frames.KIND_NOT_ACCEPTED ?? 0;
                seen.frameRepeat += u.report.refusals.frames.SELF_REFERENCE ?? 0;
                seen.slotKind += u.report.refusals.occurrences.KIND_NOT_ACCEPTED ?? 0;
            }
            if (!r.ok) throw new Error(`seed ${seed}: ${JSON.stringify(r.problems)}`);
            expect(workProblems(r.candidate.dissection)).toEqual([]);
            const d = r.candidate.dissection;
            seen.occurrences += d.occurrences.length;
            seen.ties += d.ties.length;
            seen.frames += d.frames.length;
            seen.storyOrder += d.storyOrder.length;
            for (const k of ['FRAMES_CROSS', 'FRAME_NOT_OPENED', 'FRAME_NOT_CLOSED', 'TIE_REPEATED'] as const) seen[k] += r.candidate.dropped[k];
        }
        for (const [k, n] of Object.entries(seen)) expect([k, n > 0]).toEqual([k, true]);
    });
});

describe('which candidates 8.2 may load as a catalogue work’s reading', () => {
    it('only a model’s made inside an Evals run: never the structural dissector’s, the loopback stub’s or a local run’s', () => {
        expect(catalogueCandidateRefusal({ kind: 'model', id: 'evals-run:28471' })).toBeNull();
        expect(catalogueCandidateRefusal({ kind: 'structural', id: 'patterns-dissect.empty' })).toBe('NOT_A_MODEL');
        expect(catalogueCandidateRefusal({ kind: 'structural', id: 'evals-run:28471' })).toBe('NOT_A_MODEL');
        // The offline script labels a stub run `model` (it reads through the deployment's dissector) and names it so.
        expect(catalogueCandidateRefusal({ kind: 'model', id: 'loopback-stub' })).toBe('NOT_AN_EVALS_RUN');
        expect(catalogueCandidateRefusal({ kind: 'model', id: 'claude-opus-5-5' })).toBe('NOT_AN_EVALS_RUN');
        expect(catalogueCandidateRefusal({ kind: 'model', id: 'evals-run:' })).toBe('NOT_AN_EVALS_RUN');
        expect(catalogueCandidateRefusal({ kind: 'model', id: 'evals-run:12x' })).toBe('NOT_AN_EVALS_RUN');
    });

    it('the offline script names a stub run loopback-stub and a model run its Evals run, which the check tells apart', () => {
        const source = readFileSync(join(process.cwd(), 'scripts', 'patterns-dissect.ts'), 'utf8');
        expect(source).toContain("args.generator === 'model' ? `evals-run:${process.env.GITHUB_RUN_ID}` : 'loopback-stub'");
        expect(catalogueCandidateRefusal({ kind: 'model', id: `evals-run:${'90210'}` })).toBeNull();
    });
});
