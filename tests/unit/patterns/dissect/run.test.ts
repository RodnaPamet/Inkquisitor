/**
 * ONE UNIT, DISSECTED AND REPLAYED (Phase 8.1; rules 6 and 9, D70). Over a scripted dissector: the pieces are sent one
 * at a time; a refused or declined piece is passed over (and a declined one never retried); a stop ends the unit with
 * every later piece NOT_SENT; a later piece is shown what an earlier one declared; and the replay of the stored records
 * is the live result, exactly.
 */
import { MODEL_REFUSED } from '@/lib/model-refusal';
import type { ExtractResult, FactExtractor, ExtractRequest } from '@/lib/sources/extractor';
import { DISSECT_BLOCK_LABELS } from '@/lib/patterns/dissect/prompt';
import { NO_ENTITY_LOOKUP, emptyRegistry, opaqueEntityKeys, seedRegistry, type EntityRegistry } from '@/lib/patterns/dissect/identity';
import { callOutcomeOf, dissectUnitWith, replayUnit, unitStateOf, type DissectCallRecord, type DissectUnitInput, type DissectUnitOptions } from '@/lib/patterns/dissect/run';
import { DISSECT_ENTITY_BLOCK_MAX_BYTES, DISSECT_UNIT_TEXT_MAX_CHARS } from '@/lib/patterns/dissect/bounds';
import { blockTextBytes } from '@/lib/patterns/dissect/entity-block';

const filler = (n: number) => 'The sea was grey and the wind was cold over the long water. '.repeat(n).trimEnd();
const P1 = `Odysseus came to the island of Calypso and stayed there for many years. ${filler(28)}`;
const P2 = `There he fell at the knees of Arete and begged her for a ship to carry him home. ${filler(28)}`;
const P3 = `Calypso watched the sea from her cave and wept for the man who had gone. ${filler(28)}`;
const TEXT = [P1, P2, P3].join('\n\n');

const SEED = [
    { key: 'k.odysseus', kind: 'CHARACTER' as const, name: 'Odysseus' },
    { key: 'k.arete', kind: 'CHARACTER' as const, name: 'Arete' },
];
const seeded = (): EntityRegistry => seedRegistry(SEED, NO_ENTITY_LOOKUP);

const input = (text = TEXT): DissectUnitInput => ({
    domain: 'NARRATIVE',
    unit: { key: 'ch1', text },
    unitIndex: 0,
    positions: { kind: 'CHARACTER', first: 0 },
    lookup: NO_ENTITY_LOOKUP,
    mint: opaqueEntityKeys,
    narratorKey: null,
    bookId: null,
});

/** Pieces of at most 2,000 characters: a worst case of one micro-dollar a character, and a budget of 2,000. */
const OPTS: DissectUnitOptions = { worstForPiece: (t) => t.length, worstForBlocks: () => 0, budgetMicroUsd: 2_000 };

const read = (output: unknown): ExtractResult => ({ ok: true, output, tokensUsed: 100, costMicroUsd: 50, callIds: ['call'] });
const fail = (failure: Extract<ExtractResult, { ok: false }>['failure'], errorCode: string, spent = false): ExtractResult => ({ ok: false, failure, errorCode, tokensUsed: spent ? 10 : 0, costMicroUsd: spent ? 5 : 0, callIds: spent ? ['call'] : [] });
const empty = () => ({ entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] });

const DECLARE_CALYPSO = { ...empty(), entities: [{ tag: 'N1', name: 'Calypso', kind: 'CHARACTER', quote: 'to the island of Calypso' }] };
const PLEAD = {
    ...empty(),
    occurrences: [
        {
            tag: 'O1',
            move: 'PLEAD_AT_THE_KNEES',
            slots: [
                { slot: 'suppliant', entity: 'E1' },
                { slot: 'asked', entity: 'E2' },
            ],
            quote: 'he fell at the knees of Arete and begged her for a ship',
            gloss: 'Odysseus fell at the knees of Arete and begged her for a ship.',
        },
    ],
    ties: [{ tie: 'GUEST_BOND', a: 'E2', b: 'E1', at: 'O1', quote: 'begged her for a ship to carry him home' }],
};

/** A dissector answering from a script, one answer a call, that records each request and how many were in flight. */
function scripted(answers: readonly ExtractResult[]) {
    const requests: ExtractRequest[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const dissector: FactExtractor = {
        async extract(request) {
            requests.push(request);
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            await new Promise((r) => setTimeout(r, 1));
            inFlight -= 1;
            const a = answers[requests.length - 1];
            if (a === undefined) throw new Error('no more answers');
            return a;
        },
    };
    return { dissector, requests, maxInFlight: () => maxInFlight };
}

const blockOf = (r: ExtractRequest) => r.data.find((b) => b.label === DISSECT_BLOCK_LABELS.ENTITIES)?.text ?? '';
const unitTextOf = (r: ExtractRequest) => r.data.find((b) => b.label === DISSECT_BLOCK_LABELS.UNIT_TEXT)?.text ?? '';

describe('the pieces', () => {
    it('are sent one at a time, in order, each an exact slice of the unit', async () => {
        const s = scripted([read(empty()), read(empty()), read(empty())]);
        const { result } = await dissectUnitWith(s.dissector, input(), seeded(), OPTS);
        expect(s.requests.map(unitTextOf)).toEqual([P1, P2, P3]);
        expect(s.maxInFlight()).toBe(1);
        expect(result.records.map((r) => TEXT.slice(r.offset, r.offset + r.length))).toEqual([P1, P2, P3]);
        expect(result.report.state).toBe('READ');
        expect(result.report.reason).toBeNull();
    });

    it('a later piece is shown what an earlier piece declared', async () => {
        const s = scripted([read(DECLARE_CALYPSO), read(empty()), read(empty())]);
        const { result } = await dissectUnitWith(s.dissector, input(), seeded(), OPTS);
        expect(blockOf(s.requests[0])).not.toContain('Calypso');
        expect(blockOf(s.requests[1])).toContain('Calypso');
        expect(result.records[1].shown).toContain(result.items.entitiesDeclared[0].key);
        expect(result.items.entitiesDeclared.map((e) => [e.key, e.name, e.kind])).toEqual([['e1', 'Calypso', 'CHARACTER']]);
    });

    it('a piece the guard refused is passed over and the others read: the unit is CUT', async () => {
        const s = scripted([read(DECLARE_CALYPSO), fail('GUARD_REFUSED', 'GUARD_REFUSED'), read(empty())]);
        const { result, stopped } = await dissectUnitWith(s.dissector, input(), seeded(), OPTS);
        expect(result.report.calls.map((c) => c.outcome)).toEqual(['READ', 'GUARD_REFUSED', 'READ']);
        expect([result.report.state, result.report.reason, stopped]).toEqual(['CUT', 'GUARD_REFUSED', null]);
    });

    it('a piece the model declined is passed over and never sent again', async () => {
        const s = scripted([read(empty()), fail('PROVIDER_FAILURE', MODEL_REFUSED, true), read(empty())]);
        const { result } = await dissectUnitWith(s.dissector, input(), seeded(), OPTS);
        expect(s.requests).toHaveLength(3);
        expect(result.report.calls.map((c) => c.outcome)).toEqual(['READ', 'MODEL_REFUSED', 'READ']);
        expect(result.report.reason).toBe('MODEL_REFUSED');
    });

    it('a kill switch ends the unit: nothing more is sent and every later piece is NOT_SENT', async () => {
        const s = scripted([read(empty()), fail('KILL_SWITCH', 'KILL_SWITCH'), read(empty())]);
        const { result, stopped } = await dissectUnitWith(s.dissector, input(), seeded(), OPTS);
        expect(s.requests).toHaveLength(2);
        expect(stopped).toBe('KILL_SWITCH');
        expect(result.report.calls.map((c) => [c.outcome, c.stop])).toEqual([
            ['READ', null],
            ['NOT_SENT', 'KILL_SWITCH'],
            ['NOT_SENT', null],
        ]);
        expect([result.report.state, result.report.reason]).toEqual(['CUT', 'STOPPED']);
    });

    it('a stop the caller names before a call (the rate minute) sends nothing more', async () => {
        const s = scripted([read(empty())]);
        let asked = 0;
        const { result, stopped } = await dissectUnitWith(s.dissector, input(), seeded(), { ...OPTS, beforeCall: async () => (++asked === 2 ? 'MODEL_RATE_LIMITED' : null) });
        expect(s.requests).toHaveLength(1);
        expect(stopped).toBe('MODEL_RATE_LIMITED');
        expect(result.report.calls.map((c) => c.outcome)).toEqual(['READ', 'NOT_SENT', 'NOT_SENT']);
    });

    it('an aborted signal sends nothing', async () => {
        const s = scripted([]);
        const ac = new AbortController();
        ac.abort();
        const { result, stopped } = await dissectUnitWith(s.dissector, input(), seeded(), { ...OPTS, signal: ac.signal });
        expect(s.requests).toHaveLength(0);
        expect(stopped).toBe('ABORTED');
        expect(result.report.state).toBe('CUT');
    });

    it('a call over the budget with its exact blocks is not sent; the others are', async () => {
        const s = scripted([read(empty()), read(empty())]);
        const { result } = await dissectUnitWith(s.dissector, input(), seeded(), { ...OPTS, worstForBlocks: (blocks) => (blocks[0].text === P2 ? 10_000 : 0) });
        expect(result.report.calls.map((c) => [c.outcome, c.errorCode])).toEqual([
            ['READ', null],
            ['NOT_SENT', 'CALL_OVER_BUDGET'],
            ['READ', null],
        ]);
        expect([result.report.state, result.report.reason]).toEqual(['CUT', 'CALL_OVER_BUDGET']);
    });

    it('a unit no piece of which fits the budget sends nothing and is CUT, CALL_OVER_BUDGET', async () => {
        const s = scripted([]);
        const { result } = await dissectUnitWith(s.dissector, input(), seeded(), { ...OPTS, worstForPiece: () => 1_000_000 });
        expect(s.requests).toHaveLength(0);
        expect(result.records).toHaveLength(1);
        expect([result.report.state, result.report.reason]).toEqual(['CUT', 'CALL_OVER_BUDGET']);
    });

    it('a unit of whitespace is READ with nothing in it to miss', async () => {
        const s = scripted([]);
        const { result } = await dissectUnitWith(s.dissector, input('  \n\n  '), seeded(), OPTS);
        expect([result.report.state, result.report.reason, result.records.length, s.requests.length]).toEqual(['READ', 'EMPTY_TEXT', 0, 0]);
    });

    it('a unit whose read part is whitespace and whose text lies past the bound is CUT, TEXT_CUT, live and replayed (rule 6)', async () => {
        const text = `${'\n'.repeat(DISSECT_UNIT_TEXT_MAX_CHARS + 100)}Odysseus came to the hall of Alcinous and fell at the knees of Arete.`;
        const s = scripted([]);
        const { result } = await dissectUnitWith(s.dissector, input(text), seeded(), OPTS);
        expect(s.requests).toHaveLength(0);
        expect([result.report.state, result.report.reason, result.report.textCut]).toEqual(['CUT', 'TEXT_CUT', true]);
        expect(result.report.readChars).toBeLessThan(text.length);
        const replayed = replayUnit(input(text), seeded(), result.records);
        expect([replayed.report.state, replayed.report.reason, replayed.report.textCut]).toEqual(['CUT', 'TEXT_CUT', true]);
    });

    it('a whitespace unit past the bound reports the same cut live and replayed', async () => {
        const text = ' '.repeat(DISSECT_UNIT_TEXT_MAX_CHARS + 10);
        const { result } = await dissectUnitWith(scripted([]).dissector, input(text), seeded(), OPTS);
        const replayed = replayUnit(input(text), seeded(), result.records);
        expect([result.report.state, result.report.reason]).toEqual(['READ', 'EMPTY_TEXT']);
        expect(replayed.report).toEqual(result.report);
    });
});

describe('the records', () => {
    it('a record carries the block’s bytes as the request carried them, not the block’s cap', async () => {
        const s = scripted([read(empty()), read(empty()), read(empty())]);
        const { result } = await dissectUnitWith(s.dissector, input(), seeded(), OPTS);
        const sent = result.records.map((r, i) => [r.blockBytes, blockTextBytes(s.requests[i].data.find((b) => b.label === DISSECT_BLOCK_LABELS.ENTITIES)?.text ?? '')]);
        expect(sent.length).toBe(3);
        for (const [stored, carried] of sent) expect(stored).toBe(carried);
        expect(result.records.every((r) => r.blockBytes > 0 && r.blockBytes < DISSECT_ENTITY_BLOCK_MAX_BYTES)).toBe(true);
    });
});

describe('what a unit keeps', () => {
    it('items name registry keys, spans are the unit’s own, and a tie names its occurrence by call', async () => {
        const s = scripted([read(empty()), read(PLEAD), read(empty())]);
        const { result } = await dissectUnitWith(s.dissector, input(), seeded(), OPTS);
        const [o] = result.items.occurrences;
        expect(o.args).toEqual({ suppliant: 'k.odysseus', asked: 'k.arete' });
        expect(TEXT.slice(o.at.start, o.at.end)).toBe(o.at.quote);
        expect(o.at.opens).toBe(o.at.start);
        expect(o.at.closes).toBe(o.at.end - 1);
        expect(result.items.ties.map((t) => [t.a, t.b, t.at])).toEqual([['k.arete', 'k.odysseus', '1:O1']]);
        expect(result.report.kept).toEqual({ entities: 0, occurrences: 1, ties: 1, frames: 0, storyOrder: 0 });
    });
});

describe('the replay', () => {
    it('deep-equals the live result, refusals, stops and declarations included', async () => {
        for (const script of [
            [read(DECLARE_CALYPSO), read(PLEAD), read(empty())],
            [read(DECLARE_CALYPSO), fail('GUARD_REFUSED', 'GUARD_REFUSED'), read(PLEAD)],
            [read(PLEAD), fail('KILL_SWITCH', 'KILL_SWITCH')],
            [fail('PROVIDER_FAILURE', MODEL_REFUSED, true), fail('PROVIDER_FAILURE', MODEL_REFUSED, true), fail('PROVIDER_FAILURE', MODEL_REFUSED, true)],
        ]) {
            const s = scripted(script);
            const live = await dissectUnitWith(s.dissector, input(), seeded(), OPTS);
            expect(replayUnit(input(), seeded(), live.result.records)).toEqual(live.result);
        }
    });

    it('a record whose block names an entity the registry lacks is refused', () => {
        const record: DissectCallRecord = { offset: 0, length: P1.length, shown: ['k.nobody'], blockBytes: 10, outcome: 'READ', errorCode: null, output: empty(), tokensUsed: 0, costMicroUsd: 0, callIds: [] };
        expect(() => replayUnit(input(), emptyRegistry(), [record])).toThrow('DISSECT_RECORD_UNKNOWN_ENTITY');
    });

    it('reads a stored record’s answer against the block it names, in its order', () => {
        // The record shows Arete as E1 and Odysseus as E2: the answer's E1 is Arete.
        const output = { ...PLEAD, ties: [], occurrences: [{ ...PLEAD.occurrences[0], slots: [{ slot: 'suppliant', entity: 'E2' }, { slot: 'asked', entity: 'E1' }] }] };
        const offset = TEXT.indexOf(P2);
        const record: DissectCallRecord = { offset, length: P2.length, shown: ['k.arete', 'k.odysseus'], blockBytes: 40, outcome: 'READ', errorCode: null, output, tokensUsed: 0, costMicroUsd: 0, callIds: [] };
        const r = replayUnit(input(), seeded(), [record]);
        expect(r.items.occurrences[0].args).toEqual({ suppliant: 'k.odysseus', asked: 'k.arete' });
    });
});

describe('outcomes and states', () => {
    it('callOutcomeOf maps each failure', () => {
        const cases: [ExtractResult, string, string | null][] = [
            [read({}), 'READ', null],
            [fail('GUARD_REFUSED', 'GUARD_REFUSED'), 'GUARD_REFUSED', null],
            [fail('PROMPT_INVALID', 'REPEATS_PROMPT'), 'REPEATS_PROMPT', null],
            [fail('PROMPT_INVALID', 'OTHER'), 'FAILED', null],
            [fail('PROVIDER_FAILURE', MODEL_REFUSED), 'MODEL_REFUSED', null],
            [fail('PROVIDER_FAILURE', 'OVERLOADED'), 'FAILED', null],
            [fail('TIMEOUT', 'TIMEOUT'), 'FAILED', null],
            [fail('INVALID_OUTPUT', 'INVALID_OUTPUT'), 'FAILED', null],
            [fail('KILL_SWITCH', 'KILL_SWITCH'), 'NOT_SENT', 'KILL_SWITCH'],
            [fail('WORKSPACE_CEILING', 'WORKSPACE_CEILING'), 'NOT_SENT', 'WORKSPACE_CEILING'],
            [fail('AI_UNAVAILABLE', 'AI_UNAVAILABLE'), 'NOT_SENT', 'AI_UNAVAILABLE'],
            [fail('ABORTED', 'ABORTED', true), 'FAILED', 'ABORTED'],
        ];
        for (const [r, outcome, stop] of cases) expect(callOutcomeOf(r)).toEqual({ outcome, stop });
    });

    const call = (outcome: DissectCallRecord['outcome'], errorCode: string | null = null) => ({ outcome, errorCode });
    const facts = { empty: false, textCut: false, stopped: false };

    it.each([
        ['every call read', facts, [call('READ'), call('READ')], 'READ', null],
        ['a whitespace unit', { ...facts, empty: true }, [], 'READ', 'EMPTY_TEXT'],
        ['every call read, the text cut', { ...facts, textCut: true }, [call('READ')], 'CUT', 'TEXT_CUT'],
        ['one call read, one failed', facts, [call('READ'), call('FAILED')], 'CUT', 'CALL_FAILED'],
        ['every call refused by the guard', facts, [call('GUARD_REFUSED'), call('GUARD_REFUSED')], 'REFUSED', 'GUARD_REFUSED'],
        ['refused and repeating the prompt', facts, [call('GUARD_REFUSED'), call('REPEATS_PROMPT')], 'REFUSED', 'GUARD_REFUSED'],
        ['every call declined', facts, [call('MODEL_REFUSED'), call('MODEL_REFUSED')], 'DECLINED', 'MODEL_REFUSED'],
        ['refused, then stopped', { ...facts, stopped: true }, [call('GUARD_REFUSED'), call('NOT_SENT', 'KILL_SWITCH')], 'CUT', 'STOPPED'],
        ['refused, the text cut', { ...facts, textCut: true }, [call('GUARD_REFUSED')], 'CUT', 'TEXT_CUT'],
        ['declined and refused', facts, [call('MODEL_REFUSED'), call('GUARD_REFUSED')], 'CUT', 'GUARD_REFUSED'],
        ['over the budget', facts, [call('NOT_SENT', 'CALL_OVER_BUDGET')], 'CUT', 'CALL_OVER_BUDGET'],
        // The reasons' order: a stop before the budget, the budget before a cut, a cut before a failed call.
        ['stopped and the text cut', { ...facts, stopped: true, textCut: true }, [call('READ'), call('NOT_SENT', 'KILL_SWITCH')], 'CUT', 'STOPPED'],
        ['over the budget and the text cut', { ...facts, textCut: true }, [call('READ'), call('NOT_SENT', 'CALL_OVER_BUDGET')], 'CUT', 'CALL_OVER_BUDGET'],
        ['the text cut and a call failed', { ...facts, textCut: true }, [call('READ'), call('FAILED')], 'CUT', 'TEXT_CUT'],
    ] as const)('%s', (_name, f, calls, state, reason) => {
        expect(unitStateOf(f, calls)).toEqual({ state, reason });
    });
});
