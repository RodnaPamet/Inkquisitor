/**
 * THE THIRD HOLDOUT'S COMMITTED SIMILARITIES, read from the repository. Scripts and tests only (it reads a file).
 *
 * `npm run continuity:embeddings -- … --third --out <file>` makes them once; the paid run reads the committed file and no
 * other, so what it selected by can be replayed. None is committed until the free comparison is made.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PRODUCTION_EMBEDDING } from '@/lib/launch/checklist';
import { armPairFor, type ArmPair } from './detection';
import { embeddingMismatch, type SemanticScores } from './semantic';

export const THIRD_SCORES_FILE = 'tests/fixtures/selection-semantic/third-scores.json';

/** The committed file, or null when there is none. Not judged: a record's replay compares its digest. */
export function readThirdScores(root: string = process.cwd()): SemanticScores | null {
    const file = path.join(root, THIRD_SCORES_FILE);
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as SemanticScores) : null;
}

/** What a run over THIRD selects by, or why it may not start: no file, another model's vectors, or another set's scores. */
export function thirdRunPair(scores: SemanticScores | null): { readonly pair: ArmPair & { readonly scores: SemanticScores } } | { readonly refusal: string } {
    if (!scores) return { refusal: `${THIRD_SCORES_FILE} is not there` };
    const other = embeddingMismatch(scores, PRODUCTION_EMBEDDING);
    if (other.length > 0) return { refusal: `${THIRD_SCORES_FILE} was not made with the production embedding model (${other.join(', ')})` };
    try {
        return { pair: { ...armPairFor('THIRD', scores), scores } };
    } catch (err) {
        return { refusal: err instanceof Error ? err.message : 'the similarities could not be read' };
    }
}
