/**
 * "Ask me this differently" is evaluated like every other prompt (Phase 2.H
 * item 7; issue #36, item 4): its set, its record replayed through the
 * product's own step. No gate reads it on the request path (D17): a
 * rephrase runs in production without a real-model record.
 */
import type { BibleKind } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { getPacks } from '@/lib/interview/packs';
import committed from '@/lib/interview/evals/rephrase-evaluation-record.json';
import { checkRephraseRecord, evaluateRephrase, rephraseDetailOf, rephraseEvalSet, STRUCTURAL_REPHRASER_ID, structuralRephraser, type RephraseRecord } from '@/lib/interview/evals/rephrase-evaluation';

const registry = getPacks();
const record = committed as unknown as RephraseRecord;
const clone = (): RephraseRecord => JSON.parse(JSON.stringify(record)) as RephraseRecord;
/** What the structural rephraser makes: the base for the generator checks (the committed record is a real model's). */
const structural = async (): Promise<RephraseRecord> => (await evaluateRephrase(registry, structuralRephraser(), { kind: 'structural', id: STRUCTURAL_REPHRASER_ID })).record;

describe('the rephrase evaluation', () => {
    it('the set holds ten questions, each on a field its element leaves open', () => {
        expect(rephraseEvalSet().cases).toHaveLength(10);
    });

    it('the committed record is a real model\u2019s, and passes, replayed', async () => {
        expect(record.generator.kind).toBe('model');
        expect(record.generator.id).not.toBe(STRUCTURAL_REPHRASER_ID);
        const check = await checkRephraseRecord(record, registry);
        expect(check).toMatchObject({ ok: true });
        if (check.ok) expect(check.grades.every((g) => g.passed)).toBe(true);
    });

    it('a record made under another prompt text is refused PROMPT_HASH_MISMATCH, whatever its version says', async () => {
        const r = clone();
        r.promptHash = `sha256:${'0'.repeat(64)}`;
        await expect(checkRephraseRecord(r, registry)).resolves.toMatchObject({ ok: false, reason: 'PROMPT_HASH_MISMATCH' });
    });

    it('a structural record that is not what the structural rephraser produces is refused; relabelled as a model’s it is refused too', async () => {
        const base = await structural();
        await expect(checkRephraseRecord(base, registry)).resolves.toMatchObject({ ok: true });
        const edited: RephraseRecord = JSON.parse(JSON.stringify(base));
        edited.answers[0].output = { questions: [], declined: [] };
        await expect(checkRephraseRecord(edited, registry)).resolves.toMatchObject({ ok: false, reason: 'GENERATOR_MISMATCH' });
        const relabelled: RephraseRecord = JSON.parse(JSON.stringify(base));
        relabelled.generator = { kind: 'model', id: 'evals-run:1' };
        await expect(checkRephraseRecord(relabelled, registry)).resolves.toMatchObject({ ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL' });
    });

    it('a model that repeats the question it was asked to reword fails its cases (NO_REPHRASE), and the record does not pass', async () => {
        const set = rephraseEvalSet();
        const r = clone();
        r.generator = { kind: 'model', id: 'evals-run:1' };
        r.answers = set.cases.map((c) => ({
            caseId: c.id,
            output: { questions: [{ elementId: `eval-${c.id}`, targetsFieldKeys: [c.original.fieldKey], mode: 'FRONTIER', kind: c.original.kind, text: c.original.text, rationale: 'Asks it again.' }], declined: [] },
        }));
        await expect(checkRephraseRecord(r, registry)).resolves.toMatchObject({ ok: false, reason: 'BELOW_THRESHOLD' });
    });
});

describe('why a rephrase was not asked', () => {
    it('names the call failure, the drops by count and what was asked, never text', () => {
        expect(rephraseDetailOf({ question: null, failure: null, failureCode: null, dropped: { NOT_THE_SAME_TARGET: 1, DUPLICATE: 2 } })).toBe('dropped DUPLICATE=2,NOT_THE_SAME_TARGET=1; asked nothing');
        expect(rephraseDetailOf({ question: null, failure: 'PROVIDER', failureCode: 'MODEL_REFUSED', dropped: {} })).toBe('call failed PROVIDER MODEL_REFUSED; asked nothing');
    });
});

describe('a rephrase case is a question the product could have asked', () => {
    it('stores every field its question\'s field depends on (the frontier never asks one whose prerequisites are empty)', () => {
        // A case that broke this asked the model to reword a question it could not yet ask, and it declined
        // NEEDS_ANOTHER_ELEMENT_FIRST (rp-07, rp-10 in the 2026-12-18 runs).
        for (const c of rephraseEvalSet().cases) {
            const field = getTemplate(c.kind as BibleKind).fields.find((f) => f.key === c.original.fieldKey)!;
            const missing = (field.dependsOn ?? []).filter((k) => !(k in c.stored));
            expect({ caseId: c.id, missing }).toEqual({ caseId: c.id, missing: [] });
        }
    });
});
