/**
 * THE VECTOR SOURCE REGISTRY (#32 item 3), held by structure.
 *
 * The repository accepts a source model only from `VECTOR_SOURCE_MODELS` (its guarantee 7), so this guard holds what
 * makes a model safe to register:
 *
 *   1. each registered model's table attaches the delete-with-source trigger (its vectors go with the row, whoever
 *      deletes it) and `VectorEmbedding` carries its require-source guard (no vector for a row that is not there),
 *      read from the committed migrations;
 *   2. the registry is exactly the models the product writes: the constants each feature names its vectors by;
 *   3. no product code widens the registry: only a test passes `createVectorRepository` its own `sourceModels`.
 *
 * A new vector source table joins the registry, and this guard, in the change that attaches its two triggers.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { VECTOR_SOURCE_MODELS } from '@/app-layer/repositories/vector.repository';
import { ANSWER_MODEL, BIBLE_ELEMENT_MODEL, STORY_FACT_MODEL } from '@/lib/facts/vocabulary';
import { SOURCE_CHUNK_MODEL } from '@/lib/sources/vocabulary';
import { REPO_ROOT, repoFiles, repoRelative } from '../helpers/repo-files';

const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

/** Every committed migration's statements, comments removed, in migration order. */
function migrationStatements(): string[] {
    const files = repoFiles({ under: 'prisma/migrations', extensions: ['.sql'] }).map(repoRelative).sort();
    expect(files.length).toBeGreaterThan(10);
    return files.flatMap((f) =>
        read(f)
            .replace(/--[^\n]*/g, '')
            .split(';')
            .map((s) => s.replace(/\s+/g, ' ').trim())
            .filter(Boolean),
    );
}

describe('the vector source registry (#32 item 3)', () => {
    const statements = migrationStatements();

    it.each(VECTOR_SOURCE_MODELS)('%s: its table deletes its vectors with the row, and the store refuses a vector for a row that is not there', (model) => {
        const deletes = statements.filter((s) => s.includes(`vector_embedding_delete_with_source('${model}')`) && s.includes(`ON "${model}"`) && /CREATE TRIGGER/i.test(s));
        expect(deletes).not.toHaveLength(0);
        const guards = statements.filter(
            (s) => /CREATE TRIGGER/i.test(s) && s.includes('ON "VectorEmbedding"') && new RegExp(`vector_embedding_require(?:_append_only)?_source\\('${model}', '${model}'\\)`).test(s),
        );
        expect(guards).not.toHaveLength(0);
    });

    it('is exactly the models the product names its vectors by', () => {
        const question = /export const QUESTION_SOURCE_MODEL = '([A-Za-z]+)';/.exec(read('src/app-layer/usecases/question-embeddings.ts'))?.[1];
        expect(question).toBeDefined();
        expect([...VECTOR_SOURCE_MODELS].sort()).toEqual([question!, SOURCE_CHUNK_MODEL, BIBLE_ELEMENT_MODEL, STORY_FACT_MODEL, ANSWER_MODEL].sort());
    });

    it('no product code widens it: only a test passes createVectorRepository a list of its own', () => {
        const widened = repoFiles({ under: 'src', extensions: ['.ts', '.tsx'] }).map(repoRelative).filter((f) => /(?<!function )createVectorRepository\([\s\S]{0,200}?\bsourceModels\s*:/.test(read(f)));
        expect(widened).toEqual([]);
        // The scan can see a widening: the test helper's own does it.
        expect(/(?<!function )createVectorRepository\([\s\S]{0,200}?\bsourceModels\s*:/.test(read('tests/helpers/vectors.ts'))).toBe(true);
    });
});
