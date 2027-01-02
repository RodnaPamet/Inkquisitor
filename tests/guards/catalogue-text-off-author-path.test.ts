/**
 * NO CATALOGUE TEXT ON AN AUTHOR PATH (Phase 8.4; D55, D59). No word of a catalogue work, a gloss, a definition or a
 * label reaches the data blocks of an author-path model prompt. The author-path seams are the model seams of the
 * interviews (their question call, its tie-break and "ask me this differently"), reconcile, research, the draft
 * reading, continuity, the stress test, the gap hunt and the materials, each with the usecase that assembles its data
 * blocks. From every one of those roots, no module reachable through the bundled-import graph:
 *
 *   1. is a catalogue loader or reader of a work's text: the catalogue (`src/lib/patterns/catalogue/`), the reading and
 *      abstraction steps (`dissect/`, `abstract/`), the library (8.5, `library/`), and the usecases over them (the
 *      plans, the proposals, the catalogue review, the patterns page, the dissection and the abstraction);
 *   2. imports the vocabulary's labels or definitions: `MOVES`, `TIES`, `CONSTRAINT_KINDS`, `moveByCode`, `tieByCode`,
 *      `MOVES_BY_DOMAIN`, `ORDER_SCALE_DEFINITIONS`, `VOCABULARY`, or the module as a namespace. Codes and their checks
 *      (`isMoveCode`, `ROLE_KINDS`, …) carry no text and may be read.
 *
 * The planted-marker integration test (`tests/integration/catalogue-text-off-author-path.test.ts`) is the behavioural
 * half. Threat model (owner decision 14, 2026-12-23): an honest import that widens an author path, not a deliberate
 * route around the graph.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { reachFrom, resolveSpecifier } from '../helpers/client-import-graph';

const ROOT = process.cwd();

/** Each author-path seam, with the usecase that builds its data blocks. */
const SEAMS: Readonly<Record<string, readonly string[]>> = {
    interviews: ['src/lib/interview/model-seam.ts', 'src/app-layer/usecases/interview-rounds.ts', 'src/app-layer/usecases/interview-question-order.ts', 'src/app-layer/usecases/interview-rephrase.ts', 'src/app-layer/usecases/interview-compaction.ts'],
    reconcile: ['src/lib/enrichment/model-seam.ts', 'src/app-layer/usecases/enrichment-reconcile.ts'],
    research: ['src/lib/research/model-seam.ts', 'src/app-layer/usecases/research-run.ts'],
    'draft reading': ['src/lib/draft-facts/model-seam.ts', 'src/app-layer/usecases/draft-read.ts'],
    continuity: ['src/lib/continuity/model-seam.ts', 'src/app-layer/usecases/continuity-check.ts'],
    'stress test': ['src/lib/stress-test/model-seam.ts', 'src/app-layer/usecases/stress-tests.ts'],
    'gap hunt': ['src/lib/gap-hunt/model-seam.ts', 'src/app-layer/usecases/gap-hunts.ts'],
    materials: ['src/lib/materials/model-seam.ts', 'src/app-layer/usecases/materials.ts'],
};

/** Modules that load the catalogue or read a work's text, by path prefix. */
const FORBIDDEN_PREFIXES = [
    'src/lib/patterns/catalogue/',
    'src/lib/patterns/dissect/',
    'src/lib/patterns/abstract/',
    'src/lib/patterns/library/',
    'src/app-layer/usecases/recombination-plans.ts',
    'src/app-layer/usecases/recombination-plan-page.ts',
    'src/app-layer/usecases/pattern-proposals.ts',
    'src/app-layer/usecases/pattern-catalogue-review.ts',
    'src/app-layer/usecases/patterns-page.ts',
    'src/app-layer/usecases/pattern-dissection.ts',
    'src/app-layer/usecases/pattern-abstraction.ts',
];

const VOCABULARY = 'src/lib/patterns/vocabulary.ts';
const TEXT_EXPORTS = new Set(['MOVES', 'TIES', 'CONSTRAINT_KINDS', 'moveByCode', 'tieByCode', 'MOVES_BY_DOMAIN', 'ORDER_SCALE_DEFINITIONS', 'VOCABULARY']);

const rel = (abs: string) => path.relative(ROOT, abs).split(path.sep).join('/');

/** The text-bearing names `file` takes from the vocabulary (a namespace import or `export *` counts as all of them). */
function vocabularyTextImports(file: string, source: string, resolves: (spec: string) => string | null): string[] {
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const out: string[] = [];
    for (const st of sf.statements) {
        if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier)) continue;
        if (resolves(st.moduleSpecifier.text) !== VOCABULARY) continue;
        if (ts.isImportDeclaration(st)) {
            const b = st.importClause?.namedBindings;
            if (b && ts.isNamespaceImport(b)) out.push('* as namespace');
            if (b && ts.isNamedImports(b)) for (const e of b.elements) if (TEXT_EXPORTS.has((e.propertyName ?? e.name).text)) out.push((e.propertyName ?? e.name).text);
        } else if (!st.exportClause || ts.isNamespaceExport(st.exportClause)) out.push('export *');
        else for (const e of st.exportClause.elements) if (TEXT_EXPORTS.has((e.propertyName ?? e.name).text)) out.push((e.propertyName ?? e.name).text);
    }
    return out;
}

function offenders(seams: Readonly<Record<string, readonly string[]>> = SEAMS): string[] {
    const out: string[] = [];
    for (const [seam, roots] of Object.entries(seams)) {
        const reach = reachFrom(roots.map((r) => path.join(ROOT, r)));
        for (const abs of reach.reached.keys()) {
            const file = rel(abs);
            if (FORBIDDEN_PREFIXES.some((p) => file.startsWith(p))) out.push(`${seam}: ${reach.via(abs)} reaches ${file}`);
            if (file === VOCABULARY || !/\.tsx?$/.test(file) || !fs.existsSync(abs)) continue;
            const resolves = (spec: string) => {
                const target = resolveSpecifier(spec, abs);
                return target ? rel(target) : null;
            };
            for (const name of vocabularyTextImports(file, fs.readFileSync(abs, 'utf8'), resolves)) out.push(`${seam}: ${file} imports ${name} from the pattern vocabulary`);
        }
    }
    return [...new Set(out)].sort();
}

describe('no catalogue text on an author path (8.4)', () => {
    it('every seam and usecase named is there', () => {
        for (const roots of Object.values(SEAMS)) for (const r of roots) expect([r, fs.existsSync(path.join(ROOT, r))]).toEqual([r, true]);
        expect(fs.existsSync(path.join(ROOT, VOCABULARY))).toBe(true);
    });

    it('no module an author-path seam reaches loads the catalogue, reads a work, or takes the vocabulary\'s words', () => {
        expect(offenders()).toEqual([]);
    });

    it('sees an import of a text-bearing name, or of the whole vocabulary', () => {
        const planted = "import { isMoveCode, moveByCode } from '@/lib/patterns/vocabulary';\nimport * as V from '../../lib/patterns/vocabulary';\n";
        expect(vocabularyTextImports('x.ts', planted, (spec) => (spec.endsWith('patterns/vocabulary') ? VOCABULARY : null))).toEqual(['moveByCode', '* as namespace']);
        expect(vocabularyTextImports('x.ts', "import { isMoveCode, ROLE_KINDS } from '@/lib/patterns/vocabulary';\n", () => VOCABULARY)).toEqual([]);
        expect(vocabularyTextImports('x.ts', "export * from '@/lib/patterns/vocabulary';\n", () => VOCABULARY)).toEqual(['export *']);
    });

    it('sees a root that does reach the catalogue and the vocabulary\'s words (the proposals usecase, as a seam)', () => {
        const found = offenders({ planted: ['src/app-layer/usecases/pattern-proposals.ts'] });
        expect(found.some((f) => f.includes('reaches src/lib/patterns/catalogue/'))).toBe(true);
        expect(found.some((f) => / imports (moveByCode|MOVES|TIES|tieByCode) from the pattern vocabulary$/.test(f))).toBe(true);
    });
});
