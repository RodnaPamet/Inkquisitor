/**
 * The similarities of the selection benchmark's semantic arm, made with the deployment's embedding model (reasoning
 * roadmap I2.2; docs/reasoning/ROADMAP.md).
 *
 *   EMBEDDING_PROVIDER=tei EMBEDDING_TEI_BASE_URL=… EMBEDDING_TEI_MODEL=… EMBEDDING_TEI_DIMENSIONS=… \
 *   EMBEDDING_TEI_PASSAGE_PREFIX='search_document: ' \
 *   npm run continuity:embeddings -- --revision <40-hex Hub commit> --image <tei image@sha256:…> [--fresh | --third] --out <file>
 *       embeds the first case set (or, with --fresh, the fresh holdout; with --third, the third) and writes the fixture.
 *       The third holdout's goes to tests/fixtures/selection-semantic/third-scores.json, committed before anything is paid
 *   … -- --revision … --image … --check
 *       makes the first set's fixture again and says how far it is from the committed one. Writes nothing.
 *
 * The statements are the case generator's own (no author's text). A stand-in provider, a refused call or half an answer
 * writes nothing. Exit 0 when written, or when the check found no score more than a rounding apart; 1 when it did; 2
 * when nothing could be made.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { env } from '../src/env';
import { getEmbeddingProvider } from '../src/lib/ai/embeddings';
import { allSelectionCases, selectionCasesDigest, splitCases } from '../src/lib/continuity/evals/selection/cases';
import { freshCases, freshCasesDigest } from '../src/lib/continuity/evals/selection/fresh-cases';
import { thirdCases, thirdCasesDigest } from '../src/lib/continuity/evals/selection/third-cases';
import { compareScores, makeSemanticScores } from '../src/lib/continuity/evals/selection/semantic-make';
import type { SemanticScores } from '../src/lib/continuity/evals/selection/semantic';

const COMMITTED = path.join(process.cwd(), 'tests/fixtures/selection-semantic/scores.json');
const out = (line: string) => process.stdout.write(`${line}\n`);

async function main(argv: string[]): Promise<number> {
    const flag = (name: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
    const [revision, image, file] = [flag('--revision'), flag('--image'), flag('--out')];
    const [check, fresh, third] = [argv.includes('--check'), argv.includes('--fresh'), argv.includes('--third')];
    if (!revision || !/^[0-9a-f]{40}$/.test(revision) || !image || !/@sha256:[0-9a-f]{64}$/.test(image) || check === (file !== undefined) || Number(check) + Number(fresh) + Number(third) > 1) {
        out('usage: --revision <40-hex Hub commit> --image <image@sha256:…> and either --out <file> [--fresh | --third] or --check');
        return 2;
    }
    const choice = getEmbeddingProvider();
    if (!choice.ok || choice.provider.providerId !== 'tei') {
        out(`continuity-embeddings: nothing made — the embedding provider is ${choice.ok ? 'the stand-in, whose vectors mean nothing' : choice.reason}`);
        return 2;
    }
    const { provider } = choice;
    const cases = third ? thirdCases() : fresh ? freshCases() : [...splitCases('dev'), ...splitCases('holdout')];
    const made = await makeSemanticScores(
        cases,
        third ? thirdCasesDigest(cases) : fresh ? freshCasesDigest(cases) : selectionCasesDigest(allSelectionCases()),
        { model: provider.model, revision, teiImage: image, passagePrefix: env.EMBEDDING_TEI_PASSAGE_PREFIX ?? '', dimensions: provider.dimensions },
        (texts) => provider.embed(texts, { inputType: 'passage' }),
        fresh || third ? 'ENTRY' : 'CASE',
    );
    out(`${made.work.statements} statements, ${made.work.characters} characters, ${made.work.requests} requests`);
    if (check) {
        const d = compareScores(JSON.parse(readFileSync(COMMITTED, 'utf8')) as SemanticScores, made.scores);
        out(`${d.same} of ${d.compared} scores equal the committed fixture's; the largest difference is ${d.largest} of ${made.scores.scale}`);
        return d.largest <= 1 ? 0 : 1;
    }
    writeFileSync(file!, `${JSON.stringify(made.scores)}\n`);
    out(`written: ${file}`);
    return 0;
}

main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
        // The message is this program's own (a reason code); nothing was written.
        out(`continuity-embeddings: nothing made (${err instanceof Error ? err.message : 'Error'})`);
        process.exit(2);
    },
);
