/**
 * The repo's ESLint configuration holds every bundled module to the vector store's one seam.
 *
 * `vector-store-single-seam.test.ts` proves the RULE catches a backend import, the table's name and its delegate. This
 * proves the CONFIG applies it where product code lives: under `src/`, and under `scripts/`, whose worker, exporter and
 * operator commands are bundled into the production image (a script building its own pgvector repository could widen
 * the source-model registry with nothing else noticing). The seam and its backends are the one exemption.
 */
import { lintWithRepoConfig, type LintResult } from './helpers/lint-with-repo-config';

const RULE_ID = 'local/vector-store-single-seam';
const SEAM = 'src/app-layer/repositories/vector.repository.ts';

const PLANTED = [
    `import { createPgvectorStore } from '@/app-layer/repositories/vector/pgvector-store';`,
    `export const store = createPgvectorStore();`,
    '',
].join('\n');

const PLANT_SITES = ['src/app-layer/usecases/planted-vector-backend.ts', 'scripts/planted-vector-backend.ts'];

describe('the ESLint config allows one way into the vector store, scripts included', () => {
    let results: LintResult[];
    const at = (filePath: string) => results.find((r) => r.filePath === filePath)!;

    beforeAll(() => {
        results = lintWithRepoConfig(RULE_ID, PLANTED, [...PLANT_SITES, SEAM]);
    }, 120_000);

    it('every file parsed, so no verdict below is vacuous', () => {
        expect(results).toHaveLength(PLANT_SITES.length + 1);
        expect(results.filter((r) => r.fatal.length > 0)).toEqual([]);
    });

    it.each(PLANT_SITES)('refuses the planted backend load at %s', (site) => {
        expect(at(site).ruleIds).toContain(RULE_ID);
    });

    it('allows the same text in the seam itself', () => {
        expect(at(SEAM).ruleIds).not.toContain(RULE_ID);
    });
});
