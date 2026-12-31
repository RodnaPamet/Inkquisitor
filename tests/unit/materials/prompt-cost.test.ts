/**
 * The materials prompts, their cost and their gate (Phase 6.3, D40; rule 9): one template a material, the
 * synopsis on the deep tier and every other on balanced; author text only in data blocks; each call's worst case
 * inside its per-call budget at the interview's own bounds; production drafts only on a real model's record.
 */
import { buildModelRequest, resolveCall } from '@/lib/ai/prompt';
import { jsonSchemaFor } from '@/lib/ai/providers/anthropic';
import { stubMaterialAnswer } from '@/lib/ai/model-stub';
import { BOOK_LABEL_MAX, BOOK_LOGLINE_MAX, BOOK_TITLE_MAX } from '@/app-layer/schemas/bible';
import { STATEMENT_MAX } from '@/lib/sources/schema';
import { materialWorstCase } from '@/lib/materials/cost';
import { MATERIAL_COST_BUDGET_MICRO_USD, MATERIAL_PROMPTS, materialBlocks, taggedSources, type MaterialInput } from '@/lib/materials/prompt';
import { MaterialOutputSchema } from '@/lib/materials/schema';
import { validateMaterialOutput } from '@/lib/materials/validate';
import { materialGate, materialGateVerdict } from '@/lib/materials/record-gate';
import { structuralMaterialsRecord } from '@/lib/materials/evals/evaluation';
import { MATERIAL_ANSWER_MAX_CHARS, MATERIAL_FACTS_MAX, MATERIAL_KINDS, MATERIAL_QUESTIONS, MATERIAL_TIERS, type MaterialKind } from '@/lib/materials/vocabulary';

function fullInput(kind: MaterialKind): MaterialInput {
    return {
        kind,
        answers: MATERIAL_QUESTIONS[kind].map((q, i) => ({ id: `a${i}`, questionKey: q.key, text: 'w'.repeat(MATERIAL_ANSWER_MAX_CHARS) })),
        facts: Array.from({ length: MATERIAL_FACTS_MAX }, (_, i) => ({ id: `f${i}`, statement: 'x'.repeat(STATEMENT_MAX) })),
        book: kind === 'AUTHOR_BIO' ? null : { title: 't'.repeat(BOOK_TITLE_MAX), logline: 'l'.repeat(BOOK_LOGLINE_MAX), genre: 'g'.repeat(BOOK_LABEL_MAX), audience: 'a'.repeat(BOOK_LABEL_MAX) },
    };
}

describe('the templates', () => {
    it('one a material, the synopsis deep and every other balanced, each with a version, an output and a cost budget', () => {
        for (const kind of MATERIAL_KINDS) {
            const t = MATERIAL_PROMPTS[kind];
            expect(t.tier).toBe(kind === 'SYNOPSIS' ? 'deep' : 'balanced');
            expect(MATERIAL_TIERS[kind]).toBe(t.tier);
            expect(t.costBudgetMicroUsd).toBe(MATERIAL_COST_BUDGET_MICRO_USD[kind]);
            expect(t.version).toMatch(/^material\./);
        }
        expect(new Set(MATERIAL_KINDS.map((k) => MATERIAL_PROMPTS[k].id)).size).toBe(MATERIAL_KINDS.length);
    });

    it('the comps prompt forbids suggesting a title', () => {
        expect(MATERIAL_PROMPTS.COMPARABLE_TITLES.system).toMatch(/never suggest one/i);
    });

    it('author text travels only in the data blocks, never in the system prompt or the task', () => {
        const marker = 'ZQX-planted-answer-marker';
        const input: MaterialInput = { kind: 'BLURB', answers: [{ id: 'a1', questionKey: 'hook', text: marker }], facts: [{ id: 'f1', statement: `${marker} fact` }], book: { title: `${marker} title`, logline: null, genre: null, audience: null } };
        const blocks = materialBlocks('BLURB', taggedSources(input));
        const request = buildModelRequest(MATERIAL_PROMPTS.BLURB, blocks, resolveCall(MATERIAL_PROMPTS.BLURB), jsonSchemaFor(MaterialOutputSchema), 'b'.repeat(32));
        expect(JSON.stringify(request.system ?? '')).not.toContain(marker);
        const user = JSON.stringify(request.messages);
        expect(user).toContain(marker);
        // Fenced: every occurrence sits inside an author_data fence.
        expect(user.split(marker).length - 1).toBe(3);
        expect(MATERIAL_PROMPTS.BLURB.task).not.toContain(marker);
    });

    it('tags answers A, book fields B and facts F, in the interview’s order; the bio is shown no book and no facts', () => {
        const s = taggedSources({ kind: 'LOGLINE', answers: [{ id: 'x2', questionKey: 'stakes', text: 's' }, { id: 'x1', questionKey: 'core', text: 'c' }], facts: [{ id: 'f', statement: 'fact' }], book: { title: 'T', logline: null, genre: 'G', audience: ' ' } });
        expect(s.map((x) => [x.tag, x.type, x.id])).toEqual([
            ['A1', 'ANSWER', 'x1'],
            ['A2', 'ANSWER', 'x2'],
            ['B1', 'BOOK', 'title'],
            ['B2', 'BOOK', 'genre'],
            ['F1', 'FACT', 'f'],
        ]);
        expect(taggedSources({ kind: 'AUTHOR_BIO', answers: [{ id: 'a', questionKey: 'credentials', text: 'c' }], facts: [{ id: 'f', statement: 'x' }], book: null }).map((x) => x.type)).toEqual(['ANSWER']);
    });
});

describe('the per-call budget (rule 9)', () => {
    it('every material’s worst case at its bounds — every answer full, the book full, the whole fact page at its longest — is inside its budget', () => {
        for (const kind of MATERIAL_KINDS) {
            const input = fullInput(kind);
            const worst = materialWorstCase(kind, materialBlocks(kind, taggedSources(input)));
            expect([kind, worst <= MATERIAL_COST_BUDGET_MICRO_USD[kind]]).toEqual([kind, true]);
            expect(worst).toBeGreaterThan(0);
        }
    });

    it('the worst case grows with what the call is shown (so halving the facts can bring a call inside)', () => {
        const input = fullInput('SYNOPSIS');
        expect(materialWorstCase('SYNOPSIS', materialBlocks('SYNOPSIS', taggedSources(input, 0)))).toBeLessThan(materialWorstCase('SYNOPSIS', materialBlocks('SYNOPSIS', taggedSources(input))));
    });
});

describe('the gate (D11)', () => {
    it('the committed record is a real model\u2019s: it mounts every material in production, development and test', () => {
        for (const kind of MATERIAL_KINDS) {
            expect(materialGate(kind, 'structural')).toEqual({ mounted: true, recordKind: 'model' });
            expect(materialGate(kind, 'model')).toEqual({ mounted: true, recordKind: 'model' });
        }
    });

    it('production refuses a structural record for every material; development and test accept it', () => {
        const record = structuralMaterialsRecord();
        for (const kind of MATERIAL_KINDS) {
            expect(materialGateVerdict(record, kind, 'model')).toMatchObject({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED' });
            expect(materialGateVerdict(record, kind, 'structural')).toEqual({ mounted: true, recordKind: 'structural' });
        }
    });

    it('a record made before a prompt changed mounts nothing for that material, and names why', () => {
        const record = structuralMaterialsRecord();
        const stale = { ...record, prompts: { ...record.prompts, BLURB: `sha256:${'0'.repeat(64)}` } };
        expect(materialGateVerdict(stale, 'BLURB', 'structural')).toMatchObject({ mounted: false, reason: 'NO_PASSING_RECORD' });
        expect(materialGateVerdict(stale, 'LOGLINE', 'structural')).toEqual({ mounted: true, recordKind: 'structural' });
        expect(materialGateVerdict({ nonsense: true }, 'LOGLINE', 'structural')).toMatchObject({ mounted: false });
    });

    it('a "model" record holding the reference answers is refused', () => {
        const record = { ...structuralMaterialsRecord(), generator: { kind: 'model', id: 'claude' } };
        expect(materialGateVerdict(record, 'LOGLINE', 'model')).toMatchObject({ mounted: false, reason: 'NO_PASSING_RECORD' });
    });
});

describe('the stub model (D13)', () => {
    it('answers a material request with items its own rules keep, each citing its answer', () => {
        const input: MaterialInput = {
            kind: 'KEYWORDS',
            answers: [{ id: 'a1', questionKey: 'search', text: 'flooded village\nlock keeper' }],
            facts: [],
            book: { title: 'The Weir', logline: null, genre: null, audience: null },
        };
        const sources = taggedSources(input);
        const request = buildModelRequest(MATERIAL_PROMPTS.KEYWORDS, materialBlocks('KEYWORDS', sources), resolveCall(MATERIAL_PROMPTS.KEYWORDS), jsonSchemaFor(MaterialOutputSchema), 'c'.repeat(32));
        const out = stubMaterialAnswer(request as unknown as Record<string, unknown>);
        expect(out?.items).toEqual([
            { text: 'flooded village', cites: ['A1'], newParagraph: false },
            { text: 'lock keeper', cites: ['A1'], newParagraph: false },
        ]);
        expect(validateMaterialOutput('KEYWORDS', out, sources).items).toHaveLength(2);
        expect(stubMaterialAnswer({ messages: [] })).toBeNull();
    });
});
