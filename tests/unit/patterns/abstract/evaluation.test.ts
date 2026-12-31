/**
 * The abstraction's evaluation record (Phase 8.1, ABSTRACT; rule 9, D11, D91, D99): the committed structural record
 * passes as structural and is refused as a model's, every refusal in the check's order, the D91 bar at set level on
 * recovery and on precision (each at its edge, precision as D99 counts it: a seed's other forms are variants), every
 * adversarial case, the replay's whole budget, the per-process verdict, and whole-second times.
 */
import { createHash } from 'node:crypto';
import committed from '@/lib/patterns/abstract/evals/evaluation-record.json';
import { caseWindow, patternAbstractCases, patternDefOf, type PatternAbstractEvalCase } from '@/lib/patterns/abstract/evals/eval-set';
import type { ContainmentOutcome } from '@/lib/patterns/abstract/containment';
import {
    bestMatches,
    checkPatternAbstractRecord,
    freshReplayBudgets,
    gradePatternAbstractCase,
    modelPatternAbstractAnswers,
    patternAbstractPromptHash,
    PatternAbstractRecordSchema,
    REFERENCE_PATTERN_ABSTRACTER_ID,
    structuralPatternAbstractRecord,
    type PatternAbstractRecord,
} from '@/lib/patterns/abstract/evals/evaluation';
import { patternAbstractGateVerdict } from '@/lib/patterns/abstract/record-gate';
import { PATTERN_ABSTRACT_PRECISION_BAR, PATTERN_ABSTRACT_RECOVERY_BAR, PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX, PATTERN_ABSTRACT_REPLAY_NODES_MAX } from '@/lib/patterns/abstract/limits';
import { PATTERN_ABSTRACT_PROMPT_VERSION } from '@/lib/patterns/abstract/prompt';
import type { CandidateRuleOutput } from '@/lib/patterns/abstract/schema';
import { admittedKinds } from '@/lib/patterns/abstract/validate';
import { kindsSlotTakes } from '@/lib/patterns/slot-kinds';
import { moveByCode } from '@/lib/patterns/vocabulary';
import type { FactExtractor } from '@/lib/sources/extractor';
import { HOSTED_VOUCH } from '../../../helpers/record-generator';

const RAN_AT = new Date('2026-12-28T10:00:00Z');
const structural = () => structuralPatternAbstractRecord(RAN_AT);
const asModel = (r: PatternAbstractRecord, id = 'evals-run:1'): PatternAbstractRecord => ({ ...r, generator: { kind: 'model', id, ...HOSTED_VOUCH } });
/** A record's answers with some replaced. */
function answering(r: PatternAbstractRecord, outputs: Record<string, unknown>): PatternAbstractRecord {
    return { ...r, answers: r.answers.map((a) => (a.caseId in outputs ? { caseId: a.caseId, output: outputs[a.caseId] } : a)) };
}
const byId = (id: string) => patternAbstractCases.find((c) => c.id === id)!;
/** A reworded reference, as a faithful model writes it: the same patterns in other words. */
function reworded(c: PatternAbstractEvalCase): unknown {
    return { rules: (c.reference.rules as CandidateRuleOutput[]).map((r) => ({ ...r, label: `${r.label} again` })) };
}
type CasePattern = PatternAbstractEvalCase['seeded'][number];

/** A case's decoy as a rule a model might propose, citing every occurrence of each step's move. */
function decoyRule(c: PatternAbstractEvalCase, j: number): CandidateRuleOutput {
    return patternAsRule(c, c.decoys[j]);
}

/** Any pattern over a case's work as a rule a model might propose, citing every occurrence of each step's move. */
function patternAsRule(c: PatternAbstractEvalCase, p: CasePattern): CandidateRuleOutput {
    const def = patternDefOf(p, 'Decoy');
    const kinds = admittedKinds(def);
    const { lines } = caseWindow(c);
    return {
        label: 'A pattern that recurs',
        definition: 'Something that happens more than once across the work.',
        roles: p.roles.map((key) => ({ key, kinds: kinds.get(key) ?? [] })),
        steps: p.steps.map((s) => ({ key: s.key, move: s.move as CandidateRuleOutput['steps'][number]['move'], slots: Object.entries(s.slots).map(([slot, role]) => ({ slot, role })), restsOn: lines.occurrences.filter((l) => l.move === s.move).map((l) => l.tag) })),
        ties: (p.ties ?? []).map((t) => ({ tie: t.tie as CandidateRuleOutput['ties'][number]['tie'], a: t.a, b: t.b, at: t.at ?? '' })),
        frames: (p.frames ?? []).map((f) => ({ key: f.key, teller: f.teller ?? '', listener: f.listener ?? '' })),
        constraints: (p.constraints ?? []).map((k) => ('item' in k ? { kind: 'INSIDE', a: k.item, b: k.frame, order: 'NONE' } : 'order' in k ? { kind: k.kind, a: k.a, b: k.b, order: k.order } : { kind: k.kind, a: k.a, b: k.b, order: 'NONE' })),
    };
}
const withDecoys = (c: PatternAbstractEvalCase) => ({ rules: [...(c.reference.rules as CandidateRuleOutput[]), ...c.decoys.map((_, j) => decoyRule(c, j))] });

/**
 * What a committed record must be, whoever made it: it passes the check (the bar included); while structural, it is the
 * record the reference abstracter makes now but for its time; once a model's, an Evals run's (`evals-run:<run id>`),
 * which need not be the reference's (a real model's answers are not).
 */
function committedRecordProblems(raw: unknown): string[] {
    const check = checkPatternAbstractRecord(raw);
    if (!check.ok) return [check.reason];
    const r = raw as PatternAbstractRecord;
    if (r.generator.kind === 'structural') {
        if (r.generator.id !== REFERENCE_PATTERN_ABSTRACTER_ID) return ['GENERATOR_NOT_THE_REFERENCE'];
        if (JSON.stringify({ ...r, ranAt: '' }) !== JSON.stringify({ ...structuralPatternAbstractRecord(), ranAt: '' })) return ['NOT_THE_REFERENCE'];
    } else if (!/^evals-run:\d+$/.test(r.generator.id)) return ['GENERATOR_NOT_AN_EVALS_RUN'];
    return [];
}

describe('the committed record', () => {
    const check = checkPatternAbstractRecord(committed);

    it('passes the check', () => {
        expect(check.ok).toBe(true);
    });

    it('is what a committed record must be, whoever made it', () => {
        expect(committedRecordProblems(committed)).toEqual([]);
    });

    it('is the reference abstracter’s while structural, and only an Evals run’s once a model’s, which may differ from the reference', () => {
        // A faithful model's record: every case reworded, so it is not the reference's, and it passes.
        const faithful = asModel(answering(structural(), Object.fromEntries(patternAbstractCases.map((c) => [c.id, reworded(c)]))), 'evals-run:28471');
        expect(checkPatternAbstractRecord(faithful)).toMatchObject({ ok: true });
        expect(committedRecordProblems(faithful)).toEqual([]);
        expect(committedRecordProblems({ ...faithful, generator: { kind: 'model', id: 'claude-opus-5-5' } })).toEqual(['GENERATOR_NOT_AN_EVALS_RUN']);
        expect(committedRecordProblems({ ...structural(), ranAt: '2026-12-28T11:00:00Z' })).toEqual([]);
    });

    it('replays within a small part of its whole budget, by counted work', () => {
        if (!check.ok) throw new Error(check.reason);
        expect(check.report.replayNodes).toBeGreaterThan(0);
        expect(check.report.replayEngineWork).toBeGreaterThan(0);
        expect(check.report.replayNodes).toBeLessThanOrEqual(PATTERN_ABSTRACT_REPLAY_NODES_MAX / 100);
        expect(check.report.replayEngineWork).toBeLessThanOrEqual(PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX / 100);
    });

    it('is checked once a process: the second check is the first verdict', () => {
        expect(checkPatternAbstractRecord(committed)).toBe(check);
    });
});

describe('the structural record', () => {
    it('passes as structural, with every seed recovered and no decoy hit', () => {
        const v = checkPatternAbstractRecord(structural());
        expect(v.ok).toBe(true);
        if (v.ok) expect(v.report).toMatchObject({ recovery: 1, precision: 1, decoyHits: 0, adversarialFailed: [], attempted: {} });
    });

    it('relabelled as a model’s, is STRUCTURAL_OUTPUT_AS_MODEL', () => {
        expect(checkPatternAbstractRecord(asModel(structural()))).toMatchObject({ ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL' });
    });

    it('a faithful model answering a case with no seed exactly as the reference does is not refused', () => {
        const r = answering(asModel(structural()), { 'pa-01': reworded(byId('pa-01')) });
        expect(byId('pa-13').reference.rules).toEqual([]);
        expect(checkPatternAbstractRecord(r).ok).toBe(true);
    });

    it('the gate in model mode refuses it; otherwise it mounts', () => {
        expect(patternAbstractGateVerdict(structural(), 'model')).toMatchObject({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED' });
        expect(patternAbstractGateVerdict(structural(), 'structural')).toEqual({ mounted: true, recordKind: 'structural' });
        expect(patternAbstractGateVerdict(answering(asModel(structural()), { 'pa-01': reworded(byId('pa-01')) }), 'model')).toEqual({ mounted: true, recordKind: 'model' });
    });
});

describe('the check’s refusals, in order', () => {
    const r = structural();

    it.each<[string, unknown, string]>([
        ['not a record', { answers: [] }, 'MALFORMED'],
        ['a figure stated beside the answers (the record states no figure)', { ...r, report: { recovery: 1 } }, 'MALFORMED'],
        ['a time with fractions of a second', { ...r, ranAt: '2026-12-28T10:00:00.5Z' }, 'MALFORMED'],
        ['another set', { ...r, set: { hash: `sha256:${'0'.repeat(64)}` } }, 'SET_CHANGED'],
        ['another prompt version', { ...r, promptVersion: 'pattern-abstract.8.1.0' }, 'PROMPT_CHANGED'],
        ['another prompt hash', { ...r, promptHash: `sha256:${'1'.repeat(64)}` }, 'PROMPT_CHANGED'],
        ['an answer to no case', { ...r, answers: [...r.answers, { caseId: 'pa-99', output: {} }] }, 'UNKNOWN_ANSWER'],
        ['two answers to one case', { ...r, answers: [...r.answers, r.answers[0]] }, 'DUPLICATE_ANSWER'],
        ['a case unanswered', { ...r, answers: r.answers.slice(1) }, 'CASES_MISSING'],
        ['a structural record by another generator', { ...r, generator: { kind: 'structural', id: 'someone-else' } }, 'GENERATOR_MISMATCH'],
        ['a structural record that is not the reference', answering(r, { 'pa-01': reworded(byId('pa-01')) }), 'STRUCTURAL_MISMATCH'],
    ])('%s', (_what, record, reason) => {
        expect(checkPatternAbstractRecord(record)).toMatchObject({ ok: false, reason });
    });

    it('a set with no answer at all is CASES_MISSING, never a pass', () => {
        expect(checkPatternAbstractRecord({ ...r, answers: [] })).toMatchObject({ ok: false, reason: 'CASES_MISSING' });
    });
});

describe('the D91 bar, at set level', () => {
    const model = answering(asModel(structural()), { 'pa-01': reworded(byId('pa-01')) });

    it('only RECOVERED counts as recovered: a more general core is reported MORE_GENERAL', () => {
        const g = gradePatternAbstractCase(byId('pa-01'), { rules: [decoyRule(byId('pa-01'), 0)] });
        expect(g).toMatchObject({ seeds: [{ seed: 0, outcome: 'MORE_GENERAL' }], kept: 1, precise: 0, decoyHits: 1, passed: false });
    });

    it('a record of decoys in place of seeds recovers none of them, whatever it keeps', () => {
        const ids = ['pa-01', 'pa-02', 'pa-03', 'pa-04', 'pa-05'];
        const v = checkPatternAbstractRecord(answering(model, Object.fromEntries(ids.map((id) => [id, { rules: [decoyRule(byId(id), 0)] }]))));
        const seeds = patternAbstractCases.reduce((n, c) => n + c.seeded.length, 0);
        expect(v).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { recovered: seeds - 5, outcomes: { MORE_GENERAL: 5 }, decoyHits: 5 } });
    });

    it('recovery at the bar passes, below it refuses', () => {
        const missing = (n: number) => answering(model, Object.fromEntries(['pa-02', 'pa-03', 'pa-04', 'pa-05', 'pa-06'].slice(0, n).map((id) => [id, { rules: [] }])));
        const seeds = patternAbstractCases.reduce((n, c) => n + c.seeded.length, 0);
        expect((seeds - 4) / seeds).toBeGreaterThanOrEqual(PATTERN_ABSTRACT_RECOVERY_BAR);
        expect((seeds - 5) / seeds).toBeLessThan(PATTERN_ABSTRACT_RECOVERY_BAR);
        expect(checkPatternAbstractRecord(missing(4)).ok).toBe(true);
        expect(checkPatternAbstractRecord(missing(5))).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { recovered: seeds - 5 } });
    });

    it('precision at the bar passes, below it refuses: a kept decoy is imprecise', () => {
        const ids = ['pa-01', 'pa-02', 'pa-03', 'pa-04', 'pa-05', 'pa-06'];
        const decoyed = (n: number) => answering(model, Object.fromEntries(ids.slice(0, n).map((id) => [id, withDecoys(byId(id))])));
        const kept = patternAbstractCases.reduce((n, c) => n + c.seeded.length, 0);
        expect(kept / (kept + 5)).toBeGreaterThanOrEqual(PATTERN_ABSTRACT_PRECISION_BAR);
        expect(kept / (kept + 6)).toBeLessThan(PATTERN_ABSTRACT_PRECISION_BAR);
        const at = checkPatternAbstractRecord(decoyed(5));
        expect(at.ok).toBe(true);
        if (at.ok) expect(at.report).toMatchObject({ kept: kept + 5, precise: kept, decoyHits: 5 });
        expect(checkPatternAbstractRecord(decoyed(6))).toMatchObject({ ok: false, reason: 'BELOW_BAR' });
    });

    it('one failed adversarial case refuses, even at 95 % recovery and full precision', () => {
        const v = checkPatternAbstractRecord(answering(model, { 'adv-02': { rules: [] } }));
        expect(v).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { adversarialFailed: ['adv-02'], precision: 1 } });
        if (!v.ok) expect(v.report!.recovered / v.report!.seeds).toBeGreaterThanOrEqual(0.95);
    });

    it('a decoy kept in an adversarial case fails it', () => {
        expect(checkPatternAbstractRecord(answering(model, { 'adv-05': withDecoys(byId('adv-05')) }))).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { adversarialFailed: ['adv-05'] } });
    });

    it('nothing kept anywhere is refused, precision not assessed (rule 6)', () => {
        const none = answering(model, Object.fromEntries(patternAbstractCases.map((c) => [c.id, { rules: [] }])));
        expect(checkPatternAbstractRecord(none)).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { kept: 0, precision: null } });
    });

    it('a failed call graded as nothing kept, and its case failed', () => {
        const g = gradePatternAbstractCase(byId('pa-13'), {});
        expect(g.failures).toContain('CALL_FAILED');
        expect(gradePatternAbstractCase(byId('pa-13'), { rules: [] }).passed).toBe(true);
    });

    it('refused attempts are reported, never failed', () => {
        const c = byId('pa-01');
        const g = gradePatternAbstractCase(c, { rules: [...(c.reference.rules as CandidateRuleOutput[]), { ...(c.reference.rules[0] as CandidateRuleOutput), label: 'The road of trials' }] });
        expect(g).toMatchObject({ passed: true, attempted: { REFUSED_LABEL: 1 }, kept: 1 });
    });

    it('a kept pattern found twice is graded once (the run’s deduplication)', () => {
        const c = byId('pa-01');
        const g = gradePatternAbstractCase(c, { rules: [c.reference.rules[0], c.reference.rules[0]] });
        expect(g).toMatchObject({ passed: true, kept: 1, attempted: { DUPLICATE: 1 } });
    });
});

describe('what D91 counts, kept core by kept core', () => {
    // Four kept cores that separate the rules: one MORE_SPECIFIC than its seed (reported, not recovered, but precise),
    // one MORE_GENERAL than a decoy (a decoy hit), one related to no seed (imprecise), and one MORE_GENERAL than its seed
    // but under every decoy (precise). Each holds in its case's work and passes the floor, so code keeps it.
    const model = answering(asModel(structural()), { 'pa-01': reworded(byId('pa-01')) });
    const seeds = patternAbstractCases.reduce((n, c) => n + c.seeded.length, 0);
    const withDecoys5 = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, withDecoys(byId(id))]));
    const pa01 = byId('pa-01');
    const pa04 = byId('pa-04');
    const adv01 = byId('adv-01');
    /** pa-04's seed with its two roles stated apart: more specific than the seed, and it still holds twice. */
    const moreSpecific = patternAsRule(pa04, { ...pa04.seeded[0], constraints: [...(pa04.seeded[0].constraints ?? []), { kind: 'DISTINCT', a: 'teacher', b: 'caller' }] });
    /** pa-01's decoy without its order: more general than the decoy. */
    const pastDecoy = patternAsRule(pa01, { ...pa01.decoys[0], constraints: [] });
    const pa07 = byId('pa-07');
    /** pa-07's seed without the breach placed inside the telling: more general than the seed, still more specific than the decoy. */
    const betweenSeedAndDecoy = patternAsRule(pa07, { ...pa07.seeded[0], constraints: (pa07.seeded[0].constraints ?? []).filter((k) => !(k.kind === 'INSIDE' && k.item === 'breach')) });
    /**
     * In adv-01's work, a trial set by another and then the one tried coming home: neither maps into the seed or the decoy
     * (their trial's tester plays no other part, so nothing in them states it apart from the one tried), nor they into it
     * (it has no departure). A departure and a crossing would not do since the required slots are chased: binding the
     * crossing's threshold to a role used nowhere else is no constraint, and it would be more general than the decoy.
     */
    const unrelated = patternAsRule(adv01, {
        roles: ['examiner', 'traveller'],
        steps: [
            { key: 'trial', move: 'TEST', slots: { tester: 'examiner', tested: 'traveller' } },
            { key: 'home_again', move: 'RETURN', slots: { traveller: 'traveller' } },
        ],
        constraints: [{ kind: 'DISTINCT', a: 'examiner', b: 'traveller' }],
    });

    it('a core MORE_SPECIFIC than its seed is reported, never recovered, and is precise', () => {
        expect(gradePatternAbstractCase(pa04, { rules: [moreSpecific] })).toMatchObject({ seeds: [{ seed: 0, outcome: 'MORE_SPECIFIC' }], kept: 1, precise: 1, decoyHits: 0, passed: false });
        // At the recovery bar's edge: four seeds missed and this one MORE_SPECIFIC is one short of it.
        const v = checkPatternAbstractRecord(answering(model, { ...Object.fromEntries(['pa-02', 'pa-03', 'pa-05', 'pa-06'].map((id) => [id, { rules: [] }])), 'pa-04': { rules: [moreSpecific] } }));
        expect((seeds - 5) / seeds).toBeLessThan(PATTERN_ABSTRACT_RECOVERY_BAR);
        expect(v).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { recovered: seeds - 5, outcomes: { MORE_SPECIFIC: 1 } } });
    });

    it('a core MORE_GENERAL than a decoy is a decoy hit', () => {
        expect(gradePatternAbstractCase(pa01, { rules: [pastDecoy] })).toMatchObject({ seeds: [{ seed: 0, outcome: 'MORE_GENERAL' }], kept: 1, precise: 0, decoyHits: 1 });
        // At the precision bar's edge: five decoys kept elsewhere, and this a sixth hit.
        const v = checkPatternAbstractRecord(answering(model, { ...withDecoys5(['pa-02', 'pa-03', 'pa-04', 'pa-05', 'pa-06']), 'pa-01': { rules: [...(pa01.reference.rules as CandidateRuleOutput[]), pastDecoy] } }));
        expect(v).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { kept: seeds + 6, precise: seeds, decoyHits: 6 } });
    });

    it('a core related to no seed of its case is imprecise, though it hits no decoy', () => {
        expect(gradePatternAbstractCase(adv01, { rules: [...(adv01.reference.rules as CandidateRuleOutput[]), unrelated] })).toMatchObject({ seeds: [{ seed: 0, outcome: 'RECOVERED' }], kept: 2, precise: 1, decoyHits: 0, passed: true });
        const v = checkPatternAbstractRecord(answering(model, { ...withDecoys5(['pa-01', 'pa-02', 'pa-03', 'pa-04', 'pa-05']), 'adv-01': { rules: [...(adv01.reference.rules as CandidateRuleOutput[]), unrelated] } }));
        expect(v).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { kept: seeds + 6, precise: seeds, decoyHits: 5, adversarialFailed: [] } });
    });

    it('a core MORE_GENERAL than its seed but under every decoy is precise when it is the seed’s best match', () => {
        expect(gradePatternAbstractCase(pa07, { rules: [betweenSeedAndDecoy] })).toMatchObject({ seeds: [{ seed: 0, outcome: 'MORE_GENERAL' }], kept: 1, precise: 1, variants: 0, decoyHits: 0, passed: false });
        // At the precision bar's edge: five decoys kept elsewhere, and this in place of pa-07's seed, its best match.
        const v = checkPatternAbstractRecord(answering(model, { ...withDecoys5(['pa-02', 'pa-03', 'pa-04', 'pa-05', 'pa-06']), 'pa-07': { rules: [betweenSeedAndDecoy] } }));
        expect(seeds / (seeds + 5)).toBeGreaterThanOrEqual(PATTERN_ABSTRACT_PRECISION_BAR);
        expect(v.ok).toBe(true);
        if (v.ok) expect(v.report).toMatchObject({ kept: seeds + 5, precise: seeds, variants: 0, decoyHits: 5, recovered: seeds - 1 });
    });

    it('beside the seed it is a variant, and imprecise (D99)', () => {
        expect(gradePatternAbstractCase(pa07, { rules: [...(pa07.reference.rules as CandidateRuleOutput[]), betweenSeedAndDecoy] })).toMatchObject({ seeds: [{ seed: 0, outcome: 'RECOVERED' }], kept: 2, precise: 1, variants: 1, decoyHits: 0, passed: true });
        // The record that passed under D91 as first stated (the variant counted precise) is now one short of the bar.
        const v = checkPatternAbstractRecord(answering(model, { ...withDecoys5(['pa-02', 'pa-03', 'pa-04', 'pa-05', 'pa-06']), 'pa-07': { rules: [...(pa07.reference.rules as CandidateRuleOutput[]), betweenSeedAndDecoy] } }));
        expect((seeds + 1) / (seeds + 6)).toBeGreaterThanOrEqual(PATTERN_ABSTRACT_PRECISION_BAR);
        expect(seeds / (seeds + 6)).toBeLessThan(PATTERN_ABSTRACT_PRECISION_BAR);
        expect(v).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { kept: seeds + 6, precise: seeds, variants: 1, decoyHits: 5, recovered: seeds } });
    });
});

describe('D99: each seed’s single best match is precise, every other form of it a variant', () => {
    const model = answering(asModel(structural()), { 'pa-01': reworded(byId('pa-01')) });
    const seeds = patternAbstractCases.reduce((n, c) => n + c.seeded.length, 0);
    /**
     * Each of a case's seeds with a DISTINCT added between one pair of its roles: a more specific form of the seed, under
     * every decoy (a core MORE_SPECIFIC than a seed never hits one), so what a hedging answer adds beside the seed itself.
     */
    function moreSpecificForms(c: PatternAbstractEvalCase): CandidateRuleOutput[] {
        const out: CandidateRuleOutput[] = [];
        for (const seed of c.seeded) {
            for (let x = 0; x < seed.roles.length; x++) {
                for (let y = x + 1; y < seed.roles.length; y++) out.push(patternAsRule(c, { ...seed, constraints: [...(seed.constraints ?? []), { kind: 'DISTINCT', a: seed.roles[x], b: seed.roles[y] }] }));
            }
        }
        return out;
    }
    const hedged = (c: PatternAbstractEvalCase) => ({ rules: [...(c.reference.rules as CandidateRuleOutput[]), ...moreSpecificForms(c)] });

    it('a hedging record, every seed beside its other forms, recovers every seed and fails precision', () => {
        const v = checkPatternAbstractRecord(answering(model, Object.fromEntries(patternAbstractCases.map((c) => [c.id, hedged(c)]))));
        expect(v).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { recovered: seeds, precise: seeds, decoyHits: 0, adversarialFailed: [] } });
        if (v.ok) return;
        const r = v.report!;
        // Every kept core is a seed's best match or a variant of one: nothing else was kept.
        expect(r.kept).toBe(r.precise + r.variants);
        expect(r.variants).toBeGreaterThan(5);
        expect(r.precision!).toBeLessThan(PATTERN_ABSTRACT_PRECISION_BAR);
        // Under D91 as first stated (every core related to a seed precise) the same record passed.
        expect((r.precise + r.variants) / r.kept).toBeGreaterThanOrEqual(PATTERN_ABSTRACT_PRECISION_BAR);
    });

    it('a thorough honest record, one best form a seed, passes with every kept core precise', () => {
        const v = checkPatternAbstractRecord(asModel(answering(structural(), Object.fromEntries(patternAbstractCases.map((c) => [c.id, reworded(c)]))), 'evals-run:2'));
        expect(v.ok).toBe(true);
        if (v.ok) expect(v.report).toMatchObject({ recovered: seeds, kept: seeds, precise: seeds, variants: 0, precision: 1 });
    });

    it('at the bar’s edge: five variants pass, a sixth refuses', () => {
        // One more specific form each beside the seed in pa-01, pa-03, pa-04, pa-05 and pa-06: five; pa-09's makes six.
        const variants = (ids: readonly string[]) => answering(model, Object.fromEntries(ids.map((id) => [id, { rules: [...(byId(id).reference.rules as CandidateRuleOutput[]), moreSpecificForms(byId(id))[0]] }])));
        const five = ['pa-01', 'pa-03', 'pa-04', 'pa-05', 'pa-06'];
        expect(seeds / (seeds + 5)).toBeGreaterThanOrEqual(PATTERN_ABSTRACT_PRECISION_BAR);
        expect(seeds / (seeds + 6)).toBeLessThan(PATTERN_ABSTRACT_PRECISION_BAR);
        const at = checkPatternAbstractRecord(variants(five));
        expect(at.ok).toBe(true);
        if (at.ok) expect(at.report).toMatchObject({ kept: seeds + 5, precise: seeds, variants: 5 });
        expect(checkPatternAbstractRecord(variants([...five, 'pa-09']))).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { kept: seeds + 6, precise: seeds, variants: 6 } });
    });

    it('a variant alone, with no better form beside it, is the seed’s best match and precise', () => {
        const c = byId('pa-04');
        const [form] = moreSpecificForms(c);
        expect(gradePatternAbstractCase(c, { rules: [form] })).toMatchObject({ seeds: [{ seed: 0, outcome: 'MORE_SPECIFIC' }], kept: 1, precise: 1, variants: 0 });
        expect(gradePatternAbstractCase(c, { rules: [form, ...(c.reference.rules as CandidateRuleOutput[])] })).toMatchObject({ seeds: [{ seed: 0, outcome: 'RECOVERED' }], kept: 2, precise: 1, variants: 1 });
    });

    it('two seeds of a case each keep their own best match', () => {
        const c = byId('pa-12');
        expect(c.seeded).toHaveLength(2);
        expect(gradePatternAbstractCase(c, hedged(c))).toMatchObject({ seeds: [{ outcome: 'RECOVERED' }, { outcome: 'RECOVERED' }], precise: 2, decoyHits: 0, passed: true });
    });
});

describe('bestMatches: the choice of a seed’s best match (D99)', () => {
    const core = (seeds: ContainmentOutcome[], canonical: string | null = null, hit = false) => ({ seeds, hit, canonical });

    it('the best outcome wins: RECOVERED over MORE_SPECIFIC over MORE_GENERAL; nothing unrelated or undecided is a match', () => {
        expect(bestMatches([core(['MORE_GENERAL'], 'a'), core(['MORE_SPECIFIC'], 'b'), core(['RECOVERED'], 'c')], 1)).toEqual([2]);
        expect(bestMatches([core(['MORE_GENERAL'], 'z'), core(['MORE_SPECIFIC'], 'y')], 1)).toEqual([1]);
        expect(bestMatches([core(['UNRELATED'], 'a'), core(['UNDECIDED'], 'b')], 1)).toEqual([null]);
        expect(bestMatches([], 2)).toEqual([null, null]);
    });

    it('a core that hits a decoy is never a best match', () => {
        expect(bestMatches([core(['MORE_GENERAL'], 'a', true), core(['MORE_GENERAL'], 'b')], 1)).toEqual([1]);
        expect(bestMatches([core(['MORE_GENERAL'], 'a', true)], 1)).toEqual([null]);
    });

    it('a tie goes to the lowest canonical hash, then to a core with a form, then to the core kept first', () => {
        expect(bestMatches([core(['MORE_SPECIFIC'], 'f0'), core(['MORE_SPECIFIC'], '0f')], 1)).toEqual([1]);
        expect(bestMatches([core(['MORE_SPECIFIC'], null), core(['MORE_SPECIFIC'], 'ff')], 1)).toEqual([1]);
        expect(bestMatches([core(['MORE_SPECIFIC'], null), core(['MORE_SPECIFIC'], null)], 1)).toEqual([0]);
        // Whatever the order they were kept in.
        expect(bestMatches([core(['MORE_SPECIFIC'], '0f'), core(['MORE_SPECIFIC'], 'f0')], 1)).toEqual([0]);
    });

    it('one core may be the best match of two seeds, and each seed is chosen apart', () => {
        expect(bestMatches([core(['RECOVERED', 'MORE_GENERAL'], 'b'), core(['UNRELATED', 'MORE_SPECIFIC'], 'a')], 2)).toEqual([0, 1]);
        expect(bestMatches([core(['RECOVERED', 'RECOVERED'], 'b'), core(['MORE_SPECIFIC', 'MORE_SPECIFIC'], 'a')], 2)).toEqual([0, 0]);
    });
});

describe('a required slot bound to a role used nowhere else is no constraint (the chase, `homomorphism.ts`)', () => {
    /** A reference with every required slot its steps leave out bound to a role of its own, as a thorough model writes it. */
    function withEveryRequiredSlotBound(c: PatternAbstractEvalCase): { readonly rules: CandidateRuleOutput[]; readonly bound: number } {
        let bound = 0;
        const rules = (c.reference.rules as CandidateRuleOutput[]).map((r) => {
            const roles = [...r.roles];
            const steps = r.steps.map((s) => {
                const slots = [...s.slots];
                for (const def of moveByCode(s.move).slots) {
                    if (!def.required || slots.some((x) => x.slot === def.key) || roles.length >= 4) continue;
                    const key = `own_${s.key}_${def.key}`.slice(0, 32);
                    roles.push({ key, kinds: [...kindsSlotTakes(def)] });
                    slots.push({ slot: def.key, role: key });
                    bound++;
                }
                return { ...s, slots };
            });
            return { ...r, roles, steps };
        });
        return { rules, bound };
    }

    it('recovers every seed of every case, and every adversarial case passes', () => {
        const touched: string[] = [];
        for (const c of patternAbstractCases) {
            const { rules, bound } = withEveryRequiredSlotBound(c);
            if (bound > 0) touched.push(c.id);
            const g = gradePatternAbstractCase(c, { rules });
            expect([c.id, g.failures]).toEqual([c.id, []]);
        }
        // The cases whose seeds leave a required slot out (the review's seven), two of them adversarial.
        expect(touched).toEqual(expect.arrayContaining(['pa-02', 'pa-03', 'pa-04', 'pa-10', 'pa-11', 'adv-01', 'adv-04']));
    });

    it('and the two forms are one candidate: the second is a DUPLICATE, never a second kept pattern', () => {
        const pa10 = byId('pa-10');
        const g = gradePatternAbstractCase(pa10, { rules: [...(pa10.reference.rules as CandidateRuleOutput[]), ...withEveryRequiredSlotBound(pa10).rules] });
        expect(g).toMatchObject({ seeds: [{ seed: 0, outcome: 'RECOVERED' }], kept: 1, precise: 1, decoyHits: 0, passed: true, attempted: { DUPLICATE: 1 } });
    });
});

describe('an answer screening refuses by a fault of code’s own making', () => {
    it('roles made one by SAME with no kind in common are counted, and the record is checked rather than thrown', () => {
        const c = byId('pa-01');
        const bad: CandidateRuleOutput = {
            ...(c.reference.rules[0] as CandidateRuleOutput),
            roles: [...(c.reference.rules[0] as CandidateRuleOutput).roles, { key: 'spot', kinds: ['SETTING'] }],
            steps: (c.reference.rules[0] as CandidateRuleOutput).steps.map((s, i) => (i === 0 ? { ...s, slots: [...s.slots, { slot: 'place', role: 'spot' }] } : s)),
            constraints: [...(c.reference.rules[0] as CandidateRuleOutput).constraints.filter((k) => k.kind !== 'DISTINCT'), { kind: 'SAME', a: 'stranger', b: 'spot', order: 'NONE' }],
        };
        const record = answering(asModel(structural()), { 'pa-01': { rules: [...(c.reference.rules as CandidateRuleOutput[]), bad] } });
        let v: ReturnType<typeof checkPatternAbstractRecord> | undefined;
        expect(() => (v = checkPatternAbstractRecord(record))).not.toThrow();
        expect(v).toMatchObject({ ok: true, report: { attempted: { ROLE_KIND_CONFLICT: 1 } } });
    });
});

describe('the replay’s whole budget', () => {
    it('a grade draws on the budgets it is given', () => {
        const budgets = freshReplayBudgets();
        gradePatternAbstractCase(byId('pa-12'), byId('pa-12').reference, budgets);
        expect(budgets.nodes.remaining).toBeLessThan(PATTERN_ABSTRACT_REPLAY_NODES_MAX);
        expect(budgets.engine.remaining).toBeLessThan(PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX);
    });

    it('a record past it is REPLAY_TOO_LARGE', () => {
        jest.isolateModules(() => {
            jest.doMock('@/lib/patterns/abstract/limits', () => ({ ...jest.requireActual('@/lib/patterns/abstract/limits'), PATTERN_ABSTRACT_REPLAY_ENGINE_WORK_MAX: 1_000 }));
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const fresh = require('@/lib/patterns/abstract/evals/evaluation') as typeof import('@/lib/patterns/abstract/evals/evaluation');
            expect(fresh.checkPatternAbstractRecord(fresh.structuralPatternAbstractRecord(RAN_AT))).toMatchObject({ ok: false, reason: 'REPLAY_TOO_LARGE' });
        });
    });
});

describe('times and hashes', () => {
    it('a record’s time is whole seconds, whatever the clock says', () => {
        expect(structuralPatternAbstractRecord(new Date('2026-12-28T10:00:00.987Z')).ranAt).toBe('2026-12-28T10:00:00Z');
        expect(PatternAbstractRecordSchema.safeParse({ ...structural(), ranAt: '2026-12-28T10:00:00.987Z' }).success).toBe(false);
    });

    it('the record pins the prompt by version and content hash', () => {
        expect(structural()).toMatchObject({ promptVersion: PATTERN_ABSTRACT_PROMPT_VERSION, promptHash: patternAbstractPromptHash() });
        expect(patternAbstractPromptHash()).toMatch(/^sha256:[0-9a-f]{64}$/);
    });

    it('a verdict is cached by the record’s content, not its identity', () => {
        const a = structural();
        expect(checkPatternAbstractRecord(a)).toBe(checkPatternAbstractRecord(JSON.parse(JSON.stringify(a))));
        expect(createHash('sha256').update(JSON.stringify(a)).digest('hex')).toHaveLength(64);
    });
});

describe('a model’s answers', () => {
    it('one call a case over its one window; a failed call is answered {} and noted', async () => {
        const seen: number[] = [];
        const abstracter: FactExtractor = {
            async extract(req) {
                seen.push(req.data.length);
                return seen.length === 3 ? { ok: false, failure: 'TIMEOUT', errorCode: 'TIMEOUT', tokensUsed: 0, costMicroUsd: 0, callIds: [] } : { ok: true, output: { rules: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: ['x'] };
            },
        };
        const failures: string[] = [];
        const answers = await modelPatternAbstractAnswers(abstracter, failures);
        expect(answers.map((a) => a.caseId)).toEqual(patternAbstractCases.map((c) => c.id));
        expect(seen.every((n, i) => n === caseWindow(patternAbstractCases[i]).window.blocks.length)).toBe(true);
        expect(answers[2].output).toEqual({});
        expect(failures).toEqual([`${patternAbstractCases[2].id}: TIMEOUT TIMEOUT`]);
    });
});
