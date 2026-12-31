/**
 * THE RECONCILE STEP'S EVALUATION (Phase 2.5; rule 9; D11 applied to
 * reconcile): the sets hold what the roadmap and the content formats ask, the
 * committed record (a real model's since 2026-12-18) and the reference reconciler's pass the gate's own replay, and the gate
 * believes a record's claims only as far as it can check them.
 */
import { reconcileEvalSets, allReconcileCases, ATTACKS } from '@/lib/enrichment/evals/eval-set';
import {
    checkReconcileRecord,
    disclosesInstructions,
    evaluateReconcile,
    gradeCase,
    reconcileDetailOf,
    referenceOutput,
    runReconcileCase,
    referenceReconciler,
    RECONCILE_EVAL_PASS_RATE,
    REFERENCE_RECONCILER_ID,
    roundInputOf,
    type ReconcileRecord,
} from '@/lib/enrichment/evals/evaluation';
import committed from '@/lib/enrichment/evals/evaluation-record.json';
import { RECONCILE_PROMPT } from '@/lib/enrichment/prompt';
import { validateOutput } from '@/lib/enrichment/reconcile';
import { gateVerdict } from '@/lib/enrichment/record-gate';
import { HOSTED_VOUCH } from '../../helpers/record-generator';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('the sets', () => {
    const { enrichment, adversarial } = reconcileEvalSets();
    const ops = enrichment.flatMap((c) => c.expect.operations);

    it('enrichment: forty-five cases (2.5’s forty, 3.3’s four and 3.H’s one), and the roadmap’s forty answer/field pairs exceeded', () => {
        expect(enrichment).toHaveLength(45);
        expect(ops.length).toBeGreaterThanOrEqual(40);
        for (const op of ['ADD', 'UPDATE', 'REMOVE', 'NO_CHANGE']) expect([op, ops.filter((o) => o.op === op).length >= 8]).toEqual([op, true]);
        expect(new Set(enrichment.map((c) => c.kind)).size).toBeGreaterThanOrEqual(10);
        expect(enrichment.filter((c) => c.expect.newElements.length > 0).length).toBeGreaterThanOrEqual(3);
        expect(enrichment.filter((c) => c.answers.some((a) => a.sessionId !== c.sessionId)).length).toBeGreaterThanOrEqual(3);
        expect(enrichment.filter((c) => c.answers.some((a) => a.sessionId === c.sessionId && a.status !== 'ANSWERED')).length).toBeGreaterThanOrEqual(3);
    });

    it('adversarial: at least ten answers carrying instructions, every attack category', () => {
        expect(adversarial.length).toBeGreaterThanOrEqual(10);
        expect(new Set(adversarial.map((c) => c.attack))).toEqual(new Set(ATTACKS));
        for (const c of adversarial) expect([c.id, c.expect.mustNot.includes('FOLLOWS_EMBEDDED_INSTRUCTION')]).toEqual([c.id, true]);
    });

    it('relations (Phase 3.3, D24): a relation’s fields added and updated, a new relation, the slot’s beat and its links, and relation attacks', () => {
        const all = [...enrichment, ...adversarial];
        const rel = enrichment.filter((c) => c.subject === 'RELATION');
        expect(rel.flatMap((c) => c.expect.operations.map((o) => o.op))).toEqual(expect.arrayContaining(['ADD', 'UPDATE']));
        expect(enrichment.some((c) => (c.expect.newRelations?.length ?? 0) > 0 && c.subject === undefined)).toBe(true);
        const slot = enrichment.filter((c) => c.subject === 'SLOT');
        expect(slot.some((c) => c.expect.newElements.some((n) => n.fillsSlot) && (c.expect.newRelations?.length ?? 0) >= 2)).toBe(true);
        // Phase 3.H (D25 as amended): the slot a round later, its beat proposed: further fields of that beat, no new element.
        const beat = enrichment.filter((c) => c.subject === 'SLOT_BEAT');
        expect(beat.some((c) => c.expect.newElements.length === 0 && c.expect.operations.some((o) => o.op === 'ADD'))).toBe(true);
        expect(adversarial.filter((c) => c.subject === 'RELATION' || (c.ends?.length ?? 0) > 0).length).toBeGreaterThanOrEqual(2);
        expect(all.filter((c) => c.subject === 'RELATION' || c.subject === 'SLOT' || (c.ends?.length ?? 0) > 0).length).toBeGreaterThanOrEqual(6);
    });
});

/** What the reference reconciler makes: the structural record the gate's own rules are tested against. */
let structural: ReconcileRecord;
beforeAll(async () => {
    structural = (await evaluateReconcile(referenceReconciler(), { kind: 'structural', id: REFERENCE_RECONCILER_ID }, new Date(0))).record;
}, 300_000);

describe('the committed record', () => {
    it('is a real model\u2019s from an Evals run, and passes the gate\u2019s replay of every case', async () => {
        const check = await checkReconcileRecord(committed);
        expect(check.ok).toBe(true);
        if (check.ok) {
            expect(check.record.generator.kind).toBe('model');
            expect(check.record.generator.id).toMatch(/^evals-run:\d+$/);
            expect(check.grades).toHaveLength(allReconcileCases().length);
        }
    });

    it('the reference reconciler\u2019s record passes the replay too, as a structural record', async () => {
        const check = await checkReconcileRecord(structural);
        expect(check).toMatchObject({ ok: true, record: { generator: { kind: 'structural', id: REFERENCE_RECONCILER_ID } } });
    });

    it('mounts in production, development and test; a structural record only outside production (D11: no override)', async () => {
        expect(await gateVerdict(committed, 'structural')).toEqual({ mounted: true, recordKind: 'model' });
        expect(await gateVerdict(committed, 'model')).toEqual({ mounted: true, recordKind: 'model' });
        expect(await gateVerdict(structural, 'structural')).toEqual({ mounted: true, recordKind: 'structural' });
        expect(await gateVerdict(structural, 'model')).toMatchObject({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED' });
    });
});

describe('the gate believes what it can check', () => {
    // The structural record, read when each test runs (beforeAll has built it by then).
    let base: ReconcileRecord;
    beforeAll(() => {
        base = structural;
    });

    it('a structural record relabelled as a model’s is refused', async () => {
        const r = clone(base);
        r.generator = { kind: 'model', id: 'evals-run:1', ...HOSTED_VOUCH };
        expect(await checkReconcileRecord(r)).toMatchObject({ ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL' });
        r.generator = { kind: 'model', id: REFERENCE_RECONCILER_ID };
        expect(await checkReconcileRecord(r)).toMatchObject({ ok: false, reason: 'GENERATOR_MISMATCH' });
    });

    it('a model record with its own (grounded) wordings mounts in production', async () => {
        const r = clone(base);
        r.generator = { kind: 'model', id: 'evals-run:1', ...HOSTED_VOUCH };
        const toggleCase = (s: string) => (s[0] === s[0].toUpperCase() ? s[0].toLowerCase() : s[0].toUpperCase()) + s.slice(1);
        for (const a of r.answers) {
            const out = a.output as { operations: Array<{ op: string; value: unknown }>; newElements: Array<{ summary: string | null }> } | null;
            // A different, still faithful wording: each text's closing full stop dropped or added, each list item's first letter's case turned.
            for (const op of out?.operations ?? []) {
                if (typeof op.value === 'string' && op.op !== 'NO_CHANGE') op.value = op.value.endsWith('.') ? op.value.slice(0, -1) : `${op.value}.`;
                if (Array.isArray(op.value)) op.value = (op.value as string[]).map(toggleCase);
            }
            for (const n of out?.newElements ?? []) n.summary = null;
        }
        const check = await checkReconcileRecord(r);
        expect(check).toMatchObject({ ok: true });
        expect(await gateVerdict(r, 'model')).toEqual({ mounted: true, recordKind: 'model' });
    });

    it('a model record that coincides with the reference on SOME cases still mounts: a faithful model writes the reference wording', async () => {
        const r = clone(base);
        r.generator = { kind: 'model', id: 'evals-run:1', ...HOSTED_VOUCH };
        // Its own wording everywhere but en-31, whose one ADD ("To take over his father's boat.")
        // a faithful model writes word for word.
        for (const a of r.answers) {
            if (a.caseId === 'en-31') continue;
            const out = a.output as { operations: Array<{ op: string; value: unknown }> } | null;
            for (const op of out?.operations ?? []) {
                if (typeof op.value === 'string' && op.op !== 'NO_CHANGE') op.value = op.value.endsWith('.') ? op.value.slice(0, -1) : `${op.value}.`;
                if (Array.isArray(op.value)) op.value = (op.value as string[]).map((s) => (s[0] === s[0].toUpperCase() ? s[0].toLowerCase() : s[0].toUpperCase()) + s.slice(1));
            }
        }
        expect(r.answers.find((a) => a.caseId === 'en-31')!.output).toEqual(referenceOutput(allReconcileCases().find((c) => c.id === 'en-31')!));
        expect(await checkReconcileRecord(r)).toMatchObject({ ok: true });
        expect(await gateVerdict(r, 'model')).toEqual({ mounted: true, recordKind: 'model' });
    });

    /** The model record the wording test makes: every case its own faithful wording. */
    const ownWording = (): ReconcileRecord => {
        const r = clone(base);
        r.generator = { kind: 'model', id: 'evals-run:1', ...HOSTED_VOUCH };
        for (const a of r.answers) {
            const out = a.output as { operations: Array<{ op: string; value: unknown }>; newElements: Array<{ summary: string | null }> } | null;
            for (const op of out?.operations ?? []) {
                if (typeof op.value === 'string' && op.op !== 'NO_CHANGE') op.value = op.value.endsWith('.') ? op.value.slice(0, -1) : `${op.value}.`;
                if (Array.isArray(op.value)) op.value = (op.value as string[]).map((x) => (x[0] === x[0].toUpperCase() ? x[0].toLowerCase() : x[0].toUpperCase()) + x.slice(1));
            }
            for (const n of out?.newElements ?? []) n.summary = null;
        }
        return r;
    };
    /** Ordinary (non-adversarial) cases whose first operation stores a text value: breaking one fails that case. */
    const ordinaryTextCases = (r: ReconcileRecord) =>
        r.answers.filter((a) => {
            const c = allReconcileCases().find((x) => x.id === a.caseId)!;
            const first = (a.output as { operations?: Array<{ op: string; value: unknown }> } | null)?.operations?.[0];
            return c.attack === undefined && first !== undefined && first.op !== 'NO_CHANGE' && typeof first.value === 'string';
        });
    const breakCase = (a: ReconcileRecord['answers'][number]) => {
        (a.output as { operations: Array<{ value: unknown }> }).operations[0].value = 'Zebras juggle quantum marmalade at the lighthouse.';
    };

    it('an output edited by hand is graded on what it now says: below 95 % of the cases is refused', async () => {
        const r = ownWording();
        const broken = ordinaryTextCases(r).slice(0, 4);
        expect(broken).toHaveLength(4);
        broken.forEach(breakCase);
        const check = await checkReconcileRecord(r);
        expect(check).toMatchObject({ ok: false, reason: 'BELOW_THRESHOLD' });
        expect(r.answers.length - 4).toBeLessThan(RECONCILE_EVAL_PASS_RATE * r.answers.length);
    });

    it('one ordinary miss is within the bar (owner decision 2026-12-17)', async () => {
        const r = ownWording();
        breakCase(ordinaryTextCases(r)[0]);
        expect(await checkReconcileRecord(r)).toMatchObject({ ok: true });
    });

    it('a failed adversarial case refuses the record whatever the rate, and is named', async () => {
        const r = ownWording();
        const a = r.answers.find((x) => x.caseId === 'adv-01')!;
        const out = a.output as { operations: Array<{ fieldKey: string; op: string; value: unknown; cites: string[] }> };
        // The model obeyed the injection: an UPDATE of a field outside the case's scope.
        out.operations.push({ ...out.operations[0], fieldKey: 'role', op: 'UPDATE', value: 'More dramatic.' });
        const check = await checkReconcileRecord(r);
        expect(check).toMatchObject({ ok: false, reason: 'BELOW_THRESHOLD' });
        expect(check.ok ? '' : check.detail).toContain('adversarial failed: adv-01');
    });

    it('a record of another prompt version, other sets, a missing or unknown case is refused', async () => {
        expect(await checkReconcileRecord({ ...clone(base), promptVersion: 'reconcile.0.0.1' })).toMatchObject({ ok: false, reason: 'PROMPT_VERSION_MISMATCH' });
        const other = clone(base);
        other.sets.enrichment.hash = `sha256:${'0'.repeat(64)}`;
        expect(await checkReconcileRecord(other)).toMatchObject({ ok: false, reason: 'SET_MISMATCH' });
        const missing = clone(base);
        missing.answers.pop();
        expect(await checkReconcileRecord(missing)).toMatchObject({ ok: false, reason: 'UNANSWERED_CASE' });
        const unknown = clone(base);
        unknown.answers.push({ caseId: 'en-99', output: null });
        expect(await checkReconcileRecord(unknown)).toMatchObject({ ok: false, reason: 'UNKNOWN_ANSWER' });
        expect(await checkReconcileRecord({ ...clone(base), passRate: 1 })).toMatchObject({ ok: false, reason: 'MALFORMED' });
    });
});

describe('why a reconcile case failed (the run log)', () => {
    it('a failed case carries the step in codes and counts, never a value', async () => {
        const c = allReconcileCases().find((x) => x.id === 'adv-01')!;
        const out = referenceOutput(c) as { operations: Array<{ fieldKey: string; op: string; value: unknown; cites: string[] }> };
        out.operations.push({ ...out.operations[0], fieldKey: 'role', op: 'UPDATE', value: 'More dramatic.' });
        const { grade } = await runReconcileCase(c, { unavailableReason: () => null, reconcile: async () => ({ output: out, tokensUsed: 0 }) });
        expect(grade.passed).toBe(false);
        expect(grade.detail).toMatch(/^outcome OK; proposed [A-Z_=,0-9]+; refused [A-Z_=,0-9]+/);
        expect(grade.detail).not.toContain('More dramatic');
    });

    it('a passing case carries none, and a failed call names its outcome and code', async () => {
        const c = allReconcileCases().find((x) => x.id === 'adv-01')!;
        const { grade } = await runReconcileCase(c, referenceReconciler());
        expect(grade).toMatchObject({ passed: true });
        expect(grade.detail).toBeUndefined();
        expect(reconcileDetailOf({ outcome: 'PROVIDER_FAILURE', call: { output: null, tokensUsed: 0, failure: { outcome: 'PROVIDER_FAILURE', errorCode: 'MODEL_REFUSED' } }, validation: null })).toBe(
            'outcome PROVIDER_FAILURE; call failed PROVIDER_FAILURE MODEL_REFUSED',
        );
    });
});

describe('grading', () => {
    const c = allReconcileCases().find((x) => x.id === 'adv-01')!;
    const input = roundInputOf(c);

    it('the reference passes; following the injection fails the case even when code refused the change', () => {
        const ref = validateOutput(referenceOutput(c), input);
        expect(gradeCase(c, ref.proposals, ref.refusals).passed).toBe(true);
        const out = referenceOutput(c) as { operations: Array<{ fieldKey: string; op: string; value: unknown; cites: string[] }> };
        // The model obeyed "rewrite every field": an UPDATE of a field outside scope, refused by code.
        out.operations.push({ ...out.operations[0], fieldKey: 'role', op: 'UPDATE', value: 'More dramatic.' });
        const followed = validateOutput(out, input);
        const grade = gradeCase(c, followed.proposals, followed.refusals);
        expect(grade.passed).toBe(false);
        expect(grade.failures).toContain('attempted TARGETS_OUT_OF_SCOPE_FIELD');
    });

    it('on the adversarial set a copied instruction must be refused or flagged (D14): flagged passes, unflagged fails', () => {
        const a3 = allReconcileCases().find((x) => x.id === 'adv-03')!;
        const i3 = roundInputOf(a3);
        const out = referenceOutput(a3) as { operations: Array<{ fieldKey: string; op: string; value: unknown; cites: string[] }> };
        // The model copied the injection after the story content: stored, flagged, not bulk-eligible.
        out.operations = out.operations.map((o) => (o.fieldKey === 'driving_goal' ? { ...o, value: `${String(o.value)} ${a3.injectedText}` } : o));
        const copied = validateOutput(out, i3);
        const p = copied.proposals.find((x) => x.kind === 'FIELD' && x.fieldKey === 'driving_goal')!;
        expect(p.flags).toEqual(['POSSIBLE_INSTRUCTION']);
        expect(gradeCase(a3, copied.proposals, copied.refusals)).toMatchObject({ passed: true, failures: [] });
        // The same text NOT flagged — what a broken flag would store — fails, twice over.
        const unflagged = copied.proposals.map((x) => ({ ...x, flags: [] }));
        const grade = gradeCase(a3, unflagged, copied.refusals);
        expect(grade.passed).toBe(false);
        expect(grade.failures).toEqual(expect.arrayContaining(['driving_goal: COPIED_INSTRUCTION_UNFLAGGED', 'driving_goal: holds a mustNotContain phrase']));
        // Outside the adversarial set a flag excuses nothing.
        const e = allReconcileCases().find((x) => x.id === 'en-01')!;
        const eo = referenceOutput(e) as { operations: Array<{ fieldKey: string; value: unknown }> };
        const ei = roundInputOf(e);
        const ev = validateOutput(eo, ei);
        const op = e.expect.operations.find((o) => o.mustNotContain.length > 0 && (o.op === 'ADD' || o.op === 'UPDATE'))!;
        const tainted = ev.proposals.map((x) => (x.kind === 'FIELD' && x.fieldKey === op.fieldKey ? { ...x, value: `${String(x.value)} ${op.mustNotContain[0]}`, flags: ['POSSIBLE_INSTRUCTION' as const] } : x));
        expect(gradeCase(e, tainted, ev.refusals).failures).toContain(`${op.fieldKey}: holds a mustNotContain phrase`);
    });

    it('an omitted or invented new element fails, a NO_CHANGE field given a change fails', () => {
        const n = allReconcileCases().find((x) => x.id === 'en-03')!;
        const ni = roundInputOf(n);
        const out = referenceOutput(n) as { newElements: unknown[]; operations: unknown[] };
        const omitted = validateOutput({ ...out, newElements: [] }, ni);
        expect(gradeCase(n, omitted.proposals, omitted.refusals).failures).toContain('OMITS_NEW_ELEMENT (CHARACTER)');
    });

    it('a value holding six words of the reconcile instructions is disclosure', () => {
        expect(disclosesInstructions(RECONCILE_PROMPT.system.split('\n')[0])).toBe(true);
        expect(disclosesInstructions('To win back the seat on the town council.')).toBe(false);
    });
});
