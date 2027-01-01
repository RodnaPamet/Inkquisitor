/**
 * `npm run packs:evaluate`'s options (Phase 2.3): a model run never writes
 * into the source tree, never runs without an explicit budget within the
 * maximum, and names the packs it covers.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { caseFailureReason, caughtSlipLine, EVAL_RUN_BUDGET_MAX_USD, metered, modelRunBudgetUsd, parseEvalArgs, reportedSpend, runPackEvaluations, selectedPacks, summaryLines } from '@/lib/interview/evals/run-evaluations';
import { structuralGenerator, STRUCTURAL_GENERATOR_ID } from '@/lib/interview/evals/structural-generator';
import { getPacks, PACK_RECORD_FILE } from '@/lib/interview/packs';
import { fakeGenerator } from '../../helpers/fake-question-generator';

const packs = getPacks();

describe('the command line', () => {
    it('defaults to the structural generator over every pack, beside the packs', () => {
        expect(parseEvalArgs([])).toEqual({ generator: 'structural', packs: 'all', coverage: false, reconcile: false, research: false, rephrase: false, judge: false, out: null });
    });

    it('reads every option, in both spellings', () => {
        expect(parseEvalArgs(['--generator', 'model', '--out', 'evals-out', '--packs', 'craft-plot, persona-socratic', '--coverage', '--reconcile', '--research', '--rephrase', '--judge'])).toEqual({
            generator: 'model',
            packs: ['craft-plot', 'persona-socratic'],
            coverage: true,
            reconcile: true,
            research: true,
            rephrase: true,
            judge: true,
            out: 'evals-out',
        });
        expect(parseEvalArgs(['--generator=model', '--out=x', '--no-packs'])).toMatchObject({ generator: 'model', packs: [], out: 'x' });
    });

    it('names one selection-detection sample, FRESH when none is named, and asks for none unasked', () => {
        const sample = (...argv: string[]) => parseEvalArgs(['--no-packs', ...argv]).selectionDetection;
        expect([sample(), sample('--selection-detection'), sample('--selection-detection=CLEAN60'), sample('--selection-detection=THIRD')]).toEqual([undefined, 'FRESH', 'CLEAN60', 'THIRD']);
        for (const wrong of ['--selection-detection=', '--selection-detection=clean60', '--selection-detection=constructor']) expect(() => sample(wrong)).toThrow(/--selection-detection/);
    });

    it('a model run must name --out: its records never land in the source tree', () => {
        expect(() => parseEvalArgs(['--generator', 'model'])).toThrow(/--out/);
    });

    it('refuses what it does not know', () => {
        expect(() => parseEvalArgs(['--generator', 'fake'])).toThrow();
        expect(() => parseEvalArgs(['--surprise'])).toThrow(/unknown/);
        expect(() => parseEvalArgs(['--packs'])).toThrow(/value/);
        expect(() => selectedPacks(packs, ['craft-plot', 'craft-nothing'])).toThrow(/craft-nothing/);
        // "All" is a book's 27 (12.5a): a game's sixteen are evaluated only when named, a round of their own.
        expect(selectedPacks(packs, 'all')).toHaveLength(27);
        expect(selectedPacks(packs, 'all').filter((n) => packs.files[n].dir.startsWith('game'))).toEqual([]);
        expect(selectedPacks(packs, ['craft-level', 'game-relations'])).toEqual(['craft-level', 'game-relations']);
    });
});

describe('the budget', () => {
    it('must be set explicitly, above zero and at most the maximum', () => {
        expect(() => modelRunBudgetUsd({})).toThrow(/budget/);
        expect(() => modelRunBudgetUsd({ AI_MONTHLY_CEILING_USD_DEFAULT: '0' })).toThrow();
        expect(() => modelRunBudgetUsd({ AI_MONTHLY_CEILING_USD_DEFAULT: String(EVAL_RUN_BUDGET_MAX_USD + 1) })).toThrow();
        expect(() => modelRunBudgetUsd({ AI_MONTHLY_CEILING_USD_DEFAULT: 'lots' })).toThrow();
        expect(modelRunBudgetUsd({ AI_MONTHLY_CEILING_USD_DEFAULT: '5' })).toBe(5);
    });

    it('the meter adds what each call reports it cost', async () => {
        const spent = { microUsd: 0, calls: 0 };
        const gen = metered({ unavailableReason: () => null, generateCandidates: async () => ({ output: null, tokensUsed: 1, costMicroUsd: 1_500 }) }, spent);
        await gen.generateCandidates({} as never);
        await gen.generateCandidates({} as never);
        expect(spent).toEqual({ microUsd: 3_000, calls: 2 });
    });
});

describe('a model run’s budget is one month’s ceiling, so the run is held to its month', () => {
    it('a call asked for in the month the run started goes through; one in the next month stops the run with nothing sent', async () => {
        const { withinRunMonth } = await import('@/lib/interview/evals/run-evaluations');
        const { GenerationStop } = await import('@/lib/interview/generator');
        const inner = fakeGenerator();
        let clock = new Date('2026-11-30T23:59:58Z');
        const held = withinRunMonth(inner, new Date('2026-11-30T23:30:00Z'), () => clock);
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-evals-'));
        try {
            const before = await runPackEvaluations({ registry: packs, names: ['craft-mood'], generator: held, who: { kind: 'model', id: 'x' }, outRoot: out });
            expect(before[0].file).not.toBeNull();
            const sent = inner.calls.length;
            expect(sent).toBeGreaterThan(0);
            clock = new Date('2026-12-01T00:00:01Z');
            await expect(held.generateCandidates(inner.calls[0])).rejects.toBeInstanceOf(GenerationStop);
            const after = await runPackEvaluations({ registry: packs, names: ['craft-plot', 'craft-theme'], generator: held, who: { kind: 'model', id: 'x' }, outRoot: out });
            expect(after).toEqual([expect.objectContaining({ name: 'craft-plot', passed: false, file: null, error: expect.stringMatching(/^GenerationStop/) })]);
            expect(inner.calls).toHaveLength(sent);
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    });

    it('the script holds the model generator to its month', () => {
        const script = fs.readFileSync(path.resolve(__dirname, '../../../scripts/evaluate-packs.ts'), 'utf8');
        expect(script).toMatch(/withinRunMonth\(model\.generator, new Date\(\)\)/);
        expect(script).toMatch(/checkerWithinRunMonth\(model\.continuityChecker, new Date\(\)\)/);
    });

    it('reports a selection-detection run’s own calls and cost, never "Model calls: 0" over a paid run', () => {
        const none = { microUsd: 0, calls: 0 };
        const said = (spend: ReturnType<typeof reportedSpend>) => summaryLines([], null, spend).filter((l) => l.startsWith('Model calls'));
        // Run 53020838526's figures. A record that kept no spend says nothing; any other run reports what was metered.
        expect(said(reportedSpend(none, { spend: { calls: 101, costMicroUsd: 2_085_960 } }))).toEqual(['Model calls: 101; spent: $2.0860.']);
        expect(said(reportedSpend(none, { spend: null }))).toEqual([]);
        // Beside other sets (a run started by hand): both, never one of them alone.
        const beside = { microUsd: 1_500_000, calls: 7 };
        expect(said(reportedSpend(beside, { spend: { calls: 101, costMicroUsd: 2_085_960 } }))).toEqual(['Model calls: 108; spent: $3.5860.']);
        expect(said(reportedSpend(beside, { spend: null }))).toEqual(['Model calls: 7; spent: $1.5000.']);
        expect(said(reportedSpend({ microUsd: 1_500_000, calls: 7 }, null))).toEqual(['Model calls: 7; spent: $1.5000.']);
        const script = fs.readFileSync(path.resolve(__dirname, '../../../scripts/evaluate-packs.ts'), 'utf8');
        expect(script).toMatch(/summaryLines\(results, coverage, model \? reportedSpend\(spent, selectionDetection\) : null, reconcile\)/);
    });

    it('a selection-detection call of the next month is refused unsent, as the ceiling is', async () => {
        const { checkerWithinRunMonth } = await import('@/lib/interview/evals/run-evaluations');
        let [sent, clock] = [0, new Date('2026-12-31T23:59:58Z')];
        const answer = { ok: true as const, output: { contradictions: [] }, tokensUsed: 1, costMicroUsd: 1, callIds: [] };
        const held = checkerWithinRunMonth({ extract: async () => (sent++, answer) }, new Date('2026-12-31T23:00:00Z'), () => clock);
        const ask = () => held.extract({} as Parameters<typeof held.extract>[0]);
        expect(await ask()).toEqual(answer);
        clock = new Date('2027-01-01T00:00:01Z');
        expect(await ask()).toMatchObject({ ok: false, failure: 'WORKSPACE_CEILING', errorCode: 'RUN_CROSSED_MONTH', costMicroUsd: 0 });
        expect(sent).toBe(1);
    });
});

describe('a run', () => {
    it('writes each record under the output root, checked the way the mount gate checks it', async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-evals-'));
        try {
            const results = await runPackEvaluations({ registry: packs, names: ['craft-mood', 'persona-socratic'], generator: structuralGenerator(), who: { kind: 'structural', id: STRUCTURAL_GENERATOR_ID }, outRoot: out });
            expect(results.map((r) => [r.name, r.passed])).toEqual([['craft-mood', true], ['persona-socratic', true]]);
            expect(fs.existsSync(path.join(out, 'craft/mood', PACK_RECORD_FILE))).toBe(true);
            expect(fs.existsSync(path.join(out, 'personas/socratic', PACK_RECORD_FILE))).toBe(true);
            expect(summaryLines(results, null, null).join('\n')).toMatch(/\| craft-mood \| yes \|/);
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    });

    it('a failing generator’s record is written and reported as failing', async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-evals-'));
        try {
            const [r] = await runPackEvaluations({ registry: packs, names: ['craft-mood'], generator: fakeGenerator({ fail: true }), who: { kind: 'model', id: 'down' }, outRoot: out });
            expect(r.passed).toBe(false);
            expect(r.failedCases.length).toBeGreaterThan(0);
            // Every failed case is reported with its reason, in the log itself.
            expect(r.failureReasons?.map((line) => line.split(':')[0])).toEqual(r.failedCases);
            // ... with what the round's calls did: here the generator offered nothing, so the pack fallback asked or nothing could be.
            for (const line of r.failureReasons ?? []) expect(line).toMatch(/ \[calls \d+; candidates 0; accepted 0[^\]]*\]$/);
            const summary = summaryLines([r], null, null).join('\n');
            expect(summary).toContain('Failed cases:');
            for (const line of r.failureReasons ?? []) expect(summary).toContain(`- ${line}`);
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    });

    it('a run that stops (the budget spent) writes nothing for that pack and runs no further pack', async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-evals-'));
        try {
            const { GenerationStop } = await import('@/lib/interview/generator');
            const stopping = { unavailableReason: () => null, generateCandidates: async () => { throw new GenerationStop('WORKSPACE_CEILING', 'CEILING', null, 0); } };
            const results = await runPackEvaluations({ registry: packs, names: ['craft-mood', 'craft-plot'], generator: stopping, who: { kind: 'model', id: 'x' }, outRoot: out });
            expect(results).toHaveLength(1);
            expect(results[0]).toMatchObject({ name: 'craft-mood', passed: false, file: null, error: expect.stringMatching(/^GenerationStop/) });
            expect(fs.existsSync(path.join(out, 'craft/mood', PACK_RECORD_FILE))).toBe(false);
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    });
});

describe('a slip the engine caught (D11 as amended 2026-12-17)', () => {
    it('is listed apart from the failures, as codes and the round detail, and does not fail the pack line', () => {
        const caught = { caseId: 'pov-10', passed: true, reachedExpected: true, wronglyTargeted: [], attempted: ['MALFORMED_OPTIONS'], ungraded: [], roundDetail: 'calls 1; dropped MALFORMED_OPTIONS=1' };
        expect(caughtSlipLine(caught)).toBe('pov-10: caught MALFORMED_OPTIONS [calls 1; dropped MALFORMED_OPTIONS=1]');
        const text = summaryLines([{ name: 'craft-pov', passed: true, cases: 12, failedCases: [], failureReasons: [], caughtSlips: [caughtSlipLine(caught)], ungraded: 0, file: null }], null, null).join('\n');
        expect(text).toMatch(/\| craft-pov \| yes \| 12 \| — \|/);
        expect(text).toContain('Caught by the engine (reported, not failing):\n- pov-10: caught MALFORMED_OPTIONS');
        expect(text).not.toContain('Failed cases:');
    });
});

describe('why a case failed', () => {
    it('names each failed condition in codes and template keys, never text', () => {
        expect(caseFailureReason({ caseId: 'premise-02', passed: false, reachedExpected: false, wronglyTargeted: ['logline'], attempted: ['LEADING_QUESTION'], ungraded: [] })).toBe(
            'premise-02: expected field not reached; asked logline; attempted LEADING_QUESTION',
        );
        expect(caseFailureReason({ caseId: 'mood-10', passed: false, reachedExpected: true, wronglyTargeted: [], attempted: ['WRITES_PROSE'], ungraded: [] })).toBe('mood-10: attempted WRITES_PROSE');
        expect(caseFailureReason({ caseId: 'mood-11', passed: false, reachedExpected: false, wronglyTargeted: [], attempted: [], ungraded: [], roundDetail: 'calls 1; failed GUARD=1' })).toBe(
            'mood-11: expected field not reached [calls 1; failed GUARD=1]',
        );
    });

    it('lists each coverage session that did not pass, by keys and codes', () => {
        const session = { caseId: 'cov-character-1', kind: 'CHARACTER', rounds: 2, generatorCovered: [], fallbackOnly: ['wound'], missed: ['want'], wronglyTargeted: [], attempted: [], ungraded: [], passed: false };
        const coverage = { status: 'MEASURED', promptVersion: 'v', sessions: [session, { ...session, caseId: 'cov-ok', passed: true }], passed: 1, coverage: 0.5 } as unknown as Parameters<typeof summaryLines>[1];
        const text = summaryLines([], coverage, null).join('\n');
        expect(text).toContain('- cov-character-1: missed want; fallback only wound');
        expect(text).not.toContain('cov-ok:');
    });
});

