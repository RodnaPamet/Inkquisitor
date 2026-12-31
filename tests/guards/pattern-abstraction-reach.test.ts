/**
 * WHERE THE ABSTRACTION'S MODEL CALL IS REACHED FROM (Phase 8.1, ABSTRACT; rule 3, D11, D51). Three edges of the import
 * graph (`reachFrom` over every code module git lists, `codeModuleFiles`):
 *
 *   1. NO ROUTE, PAGE OR JOB reaches the abstraction's usecase or its model seam: the feature is built dark (D51), and
 *      8.5b relaxes this in its own pull request, with the feature's key, plan and share.
 *   2. WITHIN THE ABSTRACTION, only the model seam reaches the workspace-bound model wrapper
 *      (`src/app-layer/usecases/model-calls.ts`); the usecase reaches it too, for the seam and the budget reads.
 *   3. WHAT GRADES AND GATES AN ABSTRACTION (the validator, the verification, the run, the evaluation and the record gate)
 *      never reaches the seam, the wrapper or the usecase, and stays inside the record gate's inputs
 *      (`RECORD_GATE_INPUT_PATHS`, which the launch checklist holds as committed). The steps an answer passes through
 *      (the validator, the verification, the run) also never reach the SDK's one file; the evaluation does, as every
 *      record does, only through the prompt's content hash (`src/lib/ai/prompt-hash.ts` reads the schema's JSON form).
 *
 * Threat model (owner decision 14, 2026-12-23): an honest import, not a deliberate route around the walk.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { RECORD_GATE_INPUT_PATHS } from '@/lib/launch/repo-facts';
import { reachFrom } from '../helpers/client-import-graph';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const at = (rel: string) => path.join(REPO_ROOT, rel);
const WRAPPER = 'src/app-layer/usecases/model-calls.ts';
const SEAM = 'src/lib/patterns/abstract/model-seam.ts';
const USECASE = 'src/app-layer/usecases/pattern-abstraction.ts';
const SDK = 'src/lib/ai/providers/anthropic.ts';
const GRADERS = ['validate.ts', 'verify.ts', 'run.ts', 'record-gate.ts', 'evals/evaluation.ts', 'evals/eval-set.ts'].map((f) => `src/lib/patterns/abstract/${f}`);

const files = codeModuleFiles({ tests: false });
const under = (prefix: string) => files.filter((f) => repoRelative(f).startsWith(prefix));

describe('the abstraction is reached from no route, page or job (D51)', () => {
    it('its usecase and seam exist, so the check is not vacuous', () => {
        for (const rel of [USECASE, SEAM]) expect([rel, fs.existsSync(at(rel))]).toEqual([rel, true]);
    });

    it('nothing under src/app or src/app-layer/jobs reaches the usecase or the seam', () => {
        const roots = [...under('src/app/'), ...under('src/app-layer/jobs/')];
        expect(roots.length).toBeGreaterThan(50);
        const { reached, via } = reachFrom(roots);
        const hits = [USECASE, SEAM].filter((rel) => reached.has(at(rel))).map((rel) => `${rel} via ${via(at(rel))}`);
        expect(hits).toEqual([]);
    });
});

describe('within the abstraction, only the seam reaches the model wrapper', () => {
    it('no other module under src/lib/patterns/abstract reaches it', () => {
        const modules = under('src/lib/patterns/abstract/');
        expect(modules.length).toBeGreaterThan(15);
        const hits = modules
            .filter((m) => repoRelative(m) !== SEAM)
            .flatMap((m) => {
                const r = reachFrom([m]);
                return r.reached.has(at(WRAPPER)) ? [`${repoRelative(m)} via ${r.via(at(WRAPPER))}`] : [];
            });
        expect(hits).toEqual([]);
    });

    it('the seam and the usecase do reach it (the check sees the edge it forbids)', () => {
        for (const rel of [SEAM, USECASE]) expect([rel, reachFrom([at(rel)]).reached.has(at(WRAPPER))]).toEqual([rel, true]);
    });
});

describe('what grades and gates an abstraction loads no model layer', () => {
    const roots = GRADERS.filter((rel) => fs.existsSync(at(rel)));
    const { reached, via } = reachFrom(roots.map(at));
    const inside = (rel: string) => RECORD_GATE_INPUT_PATHS.some((p) => rel === p || rel.startsWith(`${p}/`));

    it('reads every grader and gate module', () => {
        expect(roots).toEqual(GRADERS);
    });

    it('their closure reaches neither the seam, the wrapper, nor the usecase', () => {
        for (const rel of [SEAM, WRAPPER, USECASE]) expect([rel, reached.has(at(rel)) ? via(at(rel)) : false]).toEqual([rel, false]);
    });

    it('the steps an answer passes through never reach the SDK’s one file', () => {
        const steps = reachFrom(['validate.ts', 'verify.ts', 'run.ts'].map((f) => at(`src/lib/patterns/abstract/${f}`)));
        expect(steps.reached.has(at(SDK)) ? steps.via(at(SDK)) : false).toBe(false);
    });

    it('every module their closure reaches is a record-gate input', () => {
        const outside = [...reached.keys()].map(repoRelative).filter((rel) => !inside(rel));
        expect(outside.map((rel) => `${rel} via ${via(at(rel))}`)).toEqual([]);
    });
});
