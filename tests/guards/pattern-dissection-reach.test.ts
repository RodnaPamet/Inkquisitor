/**
 * WHERE THE PATTERN WORK'S MODEL CALLS ARE REACHED FROM (Phase 8.1; rule 3, D11, D51). Three edges of the import graph
 * (`reachFrom` over every code module git lists, `codeModuleFiles`):
 *
 *   1. NO ROUTE, PAGE OR JOB reaches the pattern usecases or their model seams. In 8.1 exactly three scripts do, and
 *      this test holds the list: the offline reading (`scripts/patterns-dissect.ts`, the dissection's usecase and seam),
 *      the Evals runner (`scripts/evaluate-packs.ts`) and the nightly injection red-team (`scripts/injection-redteam.ts`),
 *      the last two the model seams alone. The feature is built dark (D51), and 8.5b relaxes this in its own pull
 *      request, with the feature's key, plan and share.
 *   2. WITHIN THE PATTERN WORK, only the model seams (`dissect/model-seam.ts`, `abstract/model-seam.ts`) and the
 *      usecases reach the workspace-bound model wrapper (`src/app-layer/usecases/model-calls.ts`). So the validator,
 *      the run, the assembly and everything that grades or gates them load no model layer and price nothing.
 *   3. WHAT GRADES AND GATES A DISSECTION stays inside the record gate's inputs (`RECORD_GATE_INPUT_PATHS`, which the
 *      launch checklist holds as committed): the closure of the validator, the run, the assembly and the record gate
 *      reaches nothing outside them, and neither the pricing (`dissect/cost.ts`) nor the SDK's one file.
 *
 * Threat model (owner decision 14, 2026-12-23): an honest import, not a deliberate route around the walk.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { RECORD_GATE_INPUT_PATHS } from '@/lib/launch/repo-facts';
import { bundledSpecifiers, reachFrom } from '../helpers/client-import-graph';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const at = (rel: string) => path.join(REPO_ROOT, rel);
const WRAPPER = at('src/app-layer/usecases/model-calls.ts');
const SEAMS = ['src/lib/patterns/dissect/model-seam.ts', 'src/lib/patterns/abstract/model-seam.ts'];
const USECASES = ['src/app-layer/usecases/pattern-dissection.ts', 'src/app-layer/usecases/pattern-abstraction.ts'];
const DARK = [...USECASES, ...SEAMS].filter((rel) => fs.existsSync(at(rel)));

const files = codeModuleFiles({ tests: false });
const under = (prefix: string) => files.filter((f) => repoRelative(f).startsWith(prefix));

describe('the pattern work is reached from no route, page or job (D51)', () => {
    it('the dissection’s usecase and seam exist, so the check is not vacuous', () => {
        expect(DARK).toEqual(expect.arrayContaining(['src/app-layer/usecases/pattern-dissection.ts', 'src/lib/patterns/dissect/model-seam.ts']));
    });

    it('nothing under src/app or src/app-layer/jobs reaches a pattern usecase or model seam', () => {
        const roots = [...under('src/app/'), ...under('src/app-layer/jobs/')];
        expect(roots.length).toBeGreaterThan(50);
        const { reached, via } = reachFrom(roots);
        const hits = DARK.filter((rel) => reached.has(at(rel))).map((rel) => `${rel} via ${via(at(rel))}`);
        expect(hits).toEqual([]);
    });
});

describe('outside src, exactly the three scripts reach the pattern work', () => {
    it('the offline reading, the Evals runner and the nightly red-team, and nothing else', () => {
        const outside = codeModuleFiles({ tests: false }).filter((f) => !repoRelative(f).startsWith('src/'));
        expect(outside.length).toBeGreaterThan(10);
        const reaching = outside.flatMap((f) => {
            const r = reachFrom([f]);
            const hit = DARK.filter((rel) => r.reached.has(at(rel)));
            return hit.length === 0 ? [] : [`${repoRelative(f)} -> ${hit.join(', ')}`];
        });
        expect(reaching.sort()).toEqual([
            'scripts/evaluate-packs.ts -> src/lib/patterns/dissect/model-seam.ts, src/lib/patterns/abstract/model-seam.ts',
            'scripts/injection-redteam.ts -> src/lib/patterns/dissect/model-seam.ts, src/lib/patterns/abstract/model-seam.ts',
            'scripts/patterns-dissect.ts -> src/app-layer/usecases/pattern-dissection.ts, src/lib/patterns/dissect/model-seam.ts',
        ]);
    });
});

describe('within the pattern work, only the seams and the usecases reach the model wrapper', () => {
    it('no other module under src/lib/patterns reaches it', () => {
        const modules = under('src/lib/patterns/');
        expect(modules.length).toBeGreaterThan(20);
        const hits = modules
            .filter((m) => !SEAMS.includes(repoRelative(m)))
            .flatMap((m) => {
                const r = reachFrom([m]);
                return r.reached.has(WRAPPER) ? [`${repoRelative(m)} via ${r.via(WRAPPER)}`] : [];
            });
        expect(hits).toEqual([]);
    });

    it('the dissection’s seam and usecase do reach it (the check sees the edge it forbids)', () => {
        for (const rel of ['src/lib/patterns/dissect/model-seam.ts', 'src/app-layer/usecases/pattern-dissection.ts']) expect(reachFrom([at(rel)]).reached.has(WRAPPER)).toBe(true);
    });
});

describe('what grades and gates a dissection stays inside the record gate’s inputs', () => {
    const roots = ['validate.ts', 'run.ts', 'assemble.ts', 'record-gate.ts'].map((f) => `src/lib/patterns/dissect/${f}`).filter((rel) => fs.existsSync(at(rel)));
    const { reached, via } = reachFrom(roots.map(at));
    const inside = (rel: string) => RECORD_GATE_INPUT_PATHS.some((p) => rel === p || rel.startsWith(`${p}/`));

    it('reads the validator, the run and the assembly', () => {
        expect(roots).toEqual(expect.arrayContaining(['src/lib/patterns/dissect/validate.ts', 'src/lib/patterns/dissect/run.ts', 'src/lib/patterns/dissect/assemble.ts']));
    });

    it('every module their closure reaches is a record-gate input', () => {
        const outside = [...reached.keys()].map(repoRelative).filter((rel) => !inside(rel));
        expect(outside.map((rel) => `${rel} via ${via(at(rel))}`)).toEqual([]);
    });

    it('their closure reaches neither the pricing, the seams, nor the SDK’s one file', () => {
        for (const rel of ['src/lib/patterns/dissect/cost.ts', ...SEAMS, 'src/lib/ai/providers/anthropic.ts']) expect([rel, reached.has(at(rel))]).toEqual([rel, false]);
    });

    it('the walk follows the edges it would need to see one (an in-memory proof)', () => {
        expect(bundledSpecifiers("import { dissectPieceWorstCase } from './cost';", 'x.ts')).toEqual(['./cost']);
        expect(bundledSpecifiers("import type { DissectCallRecord } from './run';", 'x.ts')).toEqual([]);
        expect(reached.has(at('src/lib/patterns/dissect/call-plan.ts'))).toBe(true);
    });
});
