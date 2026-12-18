/**
 * THE STORED DEDUPE KEY, PER WORKSPACE (issue #43 item 1; owner decision 2026-12-18).
 *
 * A question's `dedupeKey` is an HMAC-SHA256 of its sorted content tokens (`dedupeTokens`) under the workspace's own
 * subkey (`workspaceSubkey('inkquisitor-question-dedupe-key/2', workspaceId)`), so two workspaces asking the same
 * question store different keys, and a reader of the database cannot tell they match. Equal keys within a workspace
 * are still exact repeats, found by an index lookup. The key recovers nothing of the question without the deployment's
 * key.
 *
 * `questionDedupeKeyId` names the key a row was written under: a short HMAC of a fixed label under the same subkey. A
 * row whose `dedupeKeyId` differs from the workspace's current one (written under `/1`, the deployment-wide key, or
 * before a master-key rotation) is re-keyed by the `question-dedupe-rekey` job, which compares nothing else.
 *
 * Server only: it derives from the master key. The pure core compares content keys in memory
 * (`questionContentKey`) and never hashes.
 */
import { createHmac } from 'node:crypto';
import { workspaceSubkey } from '@/lib/security/encryption';

export const QUESTION_DEDUPE_KEY_INFO = 'inkquisitor-question-dedupe-key/2';

/** The stored key of a question's tokens in `workspaceId`. */
export function questionDedupeKey(workspaceId: string, tokens: readonly string[]): string {
    return createHmac('sha256', workspaceSubkey(QUESTION_DEDUPE_KEY_INFO, workspaceId)).update(tokens.join(' '), 'utf8').digest('hex');
}

/** The id of the key `questionDedupeKey` uses in `workspaceId` now (16 hex). */
export function questionDedupeKeyId(workspaceId: string): string {
    return createHmac('sha256', workspaceSubkey(QUESTION_DEDUPE_KEY_INFO, workspaceId)).update('key-id', 'utf8').digest('hex').slice(0, 16);
}
