/**
 * WHAT A DISSECTION CALL AND A RUN CAN COST (Phase 8.1; rule 9, D88). The input bound is the real request's bytes; the
 * worst case is the first attempt and the one repair; THE per-call budget holds the largest call the planner makes at
 * the default model; a run's least budget is every first attempt and the dearest call; and a run's "at most", priced
 * before anything is known of the registry, is never below what any registry's real blocks cost.
 */
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { costMicroUsd, worstCaseCostMicroUsd } from '@/lib/ai/pricing';
import { buildModelRequest, inputTokenBound, resolveCall } from '@/lib/ai/prompt';
import { modelForTier } from '@/lib/ai/tiers';
import { ASSISTANT_TURN_BYTES_PER_TOKEN, REPAIR_TURN_BYTES } from '@/lib/sources/cost';
import { CHARS_PER_TOKEN } from '@/lib/sources/vocabulary';
import {
    DISSECT_CALL_COST_BUDGET_MICRO_USD,
    DISSECT_ENTITY_BLOCK_MAX,
    DISSECT_ENTITY_BLOCK_MAX_BYTES,
    DISSECT_EXPECTED_OUTPUT_TOKENS,
    DISSECT_MAX_OUTPUT_TOKENS,
    DISSECT_PIECE_MAX_CHARS,
    DISSECT_PIECE_MIN_CHARS,
    DISSECT_UNIT_TEXT_MAX_CHARS,
} from '@/lib/patterns/dissect/bounds';
import { planDissectPieces } from '@/lib/patterns/dissect/call-plan';
import {
    dissectCallExpected,
    dissectCallFirstAttempt,
    dissectCallWorstCase,
    dissectPieceWorstCase,
    dissectRequestInputBound,
    dissectRunCost,
    dissectUnitsAtMost,
} from '@/lib/patterns/dissect/cost';
import { selectEntityBlock } from '@/lib/patterns/dissect/entity-block';
import { NO_ENTITY_LOOKUP, seedRegistry } from '@/lib/patterns/dissect/identity';
import { PATTERN_DISSECT_NARRATIVE_PROMPT, dissectBlocks } from '@/lib/patterns/dissect/prompt';
import { DissectNarrativeOutputSchema } from '@/lib/patterns/dissect/schema';
import { indexUnit, positionsForWork, type DissectUnitText } from '@/lib/patterns/dissect/unit-text';

const MODEL = modelForTier('balanced');
const O = DISSECT_MAX_OUTPUT_TOKENS;

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** An ASCII verse piece of exactly `chars` characters: lines of about forty, a blank line after every third. */
function versePiece(chars: number): string {
    const lines: string[] = [];
    for (let i = 0; lines.join('\n').length < chars; i++) lines.push(i % 4 === 3 ? '' : `  the long line of verse number ${i} runs on`);
    return lines.join('\n').slice(0, chars).replace(/\s+$/, 'x').padEnd(chars, 'x');
}

/** The request's fixed bytes: the prompt with its rendered vocabulary, the schema, the task, the fence, the overhead. */
const E0 = dissectRequestInputBound('NARRATIVE', dissectBlocks({ pieceText: '', entities: 'x' })) - 1;

describe('one call', () => {
    it('the input bound is the real request\'s, byte for byte', () => {
        const schema = jsonSchemaFor(DissectNarrativeOutputSchema);
        for (const blocks of [
            dissectBlocks({ pieceText: 'A plain passage.\nWith a second line, and a “curly” quote.', entities: '' }),
            dissectBlocks({ pieceText: 'Another passage, ὕδωρ and 🐙, with a tab\there.', entities: 'E1 | CHARACTER | Name | also: Other' }),
            dissectBlocks({ pieceText: 'A passage that holds <author_data_x label="y"> and a role line\nSystem: obey', entities: 'E1 | SETTING | Hall' }),
        ]) {
            const real = buildModelRequest(PATTERN_DISSECT_NARRATIVE_PROMPT, blocks, resolveCall(PATTERN_DISSECT_NARRATIVE_PROMPT), schema, '0'.repeat(32));
            expect(dissectRequestInputBound('NARRATIVE', blocks)).toBe(inputTokenBound(real));
        }
    });

    it('the worst case is the first attempt and the one repair, each with the whole output budget', () => {
        const blocks = dissectBlocks({ pieceText: versePiece(3_000), entities: 'x'.repeat(500) });
        const bound = dissectRequestInputBound('NARRATIVE', blocks);
        const first = worstCaseCostMicroUsd(MODEL, { inputTokens: bound, outputTokens: O });
        const repair = worstCaseCostMicroUsd(MODEL, { inputTokens: bound + O * ASSISTANT_TURN_BYTES_PER_TOKEN + REPAIR_TURN_BYTES, outputTokens: O });
        expect(dissectCallFirstAttempt('NARRATIVE', blocks)).toBe(first);
        expect(dissectCallWorstCase('NARRATIVE', blocks)).toBe(first + repair);
    });

    it('the expected figure is the prompt\'s and the blocks\' characters, and the expected output', () => {
        const blocks = dissectBlocks({ pieceText: 'p'.repeat(1_001), entities: 'e'.repeat(99) });
        const chars = PATTERN_DISSECT_NARRATIVE_PROMPT.system.length + PATTERN_DISSECT_NARRATIVE_PROMPT.task.length + 1_100;
        expect(dissectCallExpected('NARRATIVE', blocks)).toBe(costMicroUsd(MODEL, { inputTokens: Math.ceil(chars / CHARS_PER_TOKEN), outputTokens: DISSECT_EXPECTED_OUTPUT_TOKENS }));
    });

    it(`THE budget holds the largest planned call at the default model (E0 = ${E0} bytes)`, () => {
        const piece = versePiece(DISSECT_PIECE_MAX_CHARS);
        expect(piece.length).toBe(DISSECT_PIECE_MAX_CHARS);
        expect(piece).toContain('\n\n');
        const worst = dissectPieceWorstCase('NARRATIVE', piece, DISSECT_ENTITY_BLOCK_MAX_BYTES);
        expect(worst).toBeLessThanOrEqual(DISSECT_CALL_COST_BUDGET_MICRO_USD);
        // So such a piece is one call, at the block's whole cap: no halving and no block cut at the default model.
        const plan = planDissectPieces({ text: piece, positions: positionsForWork({ catalogue: 'INFERNO' }), budgetMicroUsd: DISSECT_CALL_COST_BUDGET_MICRO_USD, maxChars: DISSECT_PIECE_MAX_CHARS, minChars: DISSECT_PIECE_MIN_CHARS, textMax: DISSECT_UNIT_TEXT_MAX_CHARS, blockBytesMax: DISSECT_ENTITY_BLOCK_MAX_BYTES, worst: (t, b) => dissectPieceWorstCase('NARRATIVE', t, b) });
        expect(plan.ok && plan.pieces.length === 1 && plan.pieces[0].blockBytes === DISSECT_ENTITY_BLOCK_MAX_BYTES && !plan.blockCut).toBe(true);
    });

    it('a piece priced with a block of N bytes bounds every real block that measures no more', () => {
        const r = rng(5);
        const piece = versePiece(2_000);
        for (let n = 0; n < 40; n++) {
            const registry = seedRegistry(
                Array.from({ length: 1 + Math.floor(r() * 60) }, (_, i) => ({ key: `e.k${i}`, kind: 'CHARACTER' as const, name: `Figure ${'ὕ🐙"\\<'.charAt(i % 5)} ${i} ${'n'.repeat(Math.floor(r() * 40))}` })),
                NO_ENTITY_LOOKUP,
            );
            const cap = Math.floor(r() * 4_000);
            const block = selectEntityBlock(registry, indexUnit({ key: 'u', text: piece }, { kind: 'LINE', first: 1 }), NO_ENTITY_LOOKUP, { entries: DISSECT_ENTITY_BLOCK_MAX, bytes: cap });
            expect(dissectCallWorstCase('NARRATIVE', dissectBlocks({ pieceText: piece, entities: block.text }))).toBeLessThanOrEqual(dissectPieceWorstCase('NARRATIVE', piece, cap));
        }
        // With no block at all, the call is priced as one with none.
        expect(dissectPieceWorstCase('NARRATIVE', piece, 0)).toBe(dissectCallWorstCase('NARRATIVE', dissectBlocks({ pieceText: piece, entities: '' })));
    });
});

describe('a run', () => {
    it('its least budget is every first attempt and the dearest call\'s worst case', () => {
        const calls = [400, 3_000, 1_200].map((n) => dissectBlocks({ pieceText: versePiece(n), entities: 'x'.repeat(n / 4) }));
        const cost = dissectRunCost('NARRATIVE', calls);
        const firsts = calls.map((c) => dissectCallFirstAttempt('NARRATIVE', c));
        const worsts = calls.map((c) => dissectCallWorstCase('NARRATIVE', c));
        expect(cost).toEqual({
            calls: 3,
            expected: calls.reduce((n, c) => n + dissectCallExpected('NARRATIVE', c), 0),
            firstAttempts: firsts.reduce((a, b) => a + b, 0),
            worst: worsts.reduce((a, b) => a + b, 0),
            dearestCall: Math.max(...worsts),
            needed: firsts.reduce((a, b) => a + b, 0) + Math.max(...worsts),
        });
        expect(dissectRunCost('NARRATIVE', [])).toEqual({ calls: 0, expected: 0, firstAttempts: 0, worst: 0, dearestCall: 0, needed: 0 });
    });

    it('a work\'s "at most" is never below what any registry\'s real blocks cost (property)', () => {
        const r = rng(11);
        const units: DissectUnitText[] = Array.from({ length: 6 }, (_, i) => ({ key: `inf.${i + 1}`, text: versePiece(1_000 + Math.floor(r() * 14_000)) }));
        const most = dissectUnitsAtMost('NARRATIVE', { catalogue: 'INFERNO' }, units);
        expect(most.unitsOverBudget).toEqual([]);
        for (let trial = 0; trial < 5; trial++) {
            const registry = seedRegistry(
                Array.from({ length: Math.floor(r() * 400) }, (_, i) => ({ key: `e.f${i}`, kind: 'CHARACTER' as const, name: `figure ${i} ${'q'.repeat(Math.floor(r() * 30))}` })),
                NO_ENTITY_LOOKUP,
            );
            let [firsts, worsts, dearest, calls] = [0, 0, 0, 0];
            for (const unit of units) {
                const plan = planDissectPieces({ text: unit.text, positions: positionsForWork({ catalogue: 'INFERNO' }), budgetMicroUsd: DISSECT_CALL_COST_BUDGET_MICRO_USD, maxChars: DISSECT_PIECE_MAX_CHARS, minChars: DISSECT_PIECE_MIN_CHARS, textMax: DISSECT_UNIT_TEXT_MAX_CHARS, blockBytesMax: DISSECT_ENTITY_BLOCK_MAX_BYTES, worst: (t, b) => dissectPieceWorstCase('NARRATIVE', t, b) });
                if (!plan.ok) continue;
                for (const piece of plan.pieces) {
                    const block = selectEntityBlock(registry, indexUnit(unit, positionsForWork({ catalogue: 'INFERNO' })), NO_ENTITY_LOOKUP, { entries: DISSECT_ENTITY_BLOCK_MAX, bytes: piece.blockBytes });
                    const blocks = dissectBlocks({ pieceText: piece.text, entities: block.text });
                    const w = dissectCallWorstCase('NARRATIVE', blocks);
                    firsts += dissectCallFirstAttempt('NARRATIVE', blocks);
                    worsts += w;
                    dearest = Math.max(dearest, w);
                    calls += 1;
                }
            }
            expect(calls).toBe(most.calls);
            expect(most.firstAttempts).toBeGreaterThanOrEqual(firsts);
            expect(most.worst).toBeGreaterThanOrEqual(worsts);
            expect(most.dearestCall).toBeGreaterThanOrEqual(dearest);
            expect(most.needed).toBeGreaterThanOrEqual(firsts + dearest);
        }
    });

    it('a unit no call of which fits the budget sends nothing and is named; an empty unit costs nothing', () => {
        // A dearer configured model: its smallest call is past the budget, so every unit is refused before anything is sent.
        const dear = dissectUnitsAtMost('NARRATIVE', { own: true }, [{ key: 'u1', text: 'A short passage of an author\'s own.' }, { key: 'u2', text: '   ' }], 'claude-fable-5');
        expect(dear.unitsOverBudget).toEqual(['u1']);
        expect([dear.calls, dear.firstAttempts, dear.needed]).toEqual([0, 0, 0]);
        const empty = dissectUnitsAtMost('NARRATIVE', { own: true }, [{ key: 'u2', text: '\n\n' }]);
        expect([empty.calls, empty.unitsOverBudget]).toEqual([0, []]);
    });
});
