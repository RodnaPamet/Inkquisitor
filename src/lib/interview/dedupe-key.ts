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
 * UNTIL THE REKEY REACHES A ROW, the repetition checks still find it: a row with `dedupeKeyId` NULL holds the
 * deployment-wide `/1` key of its tokens, which `legacyQuestionDedupeKey` computes, and every probe asks both
 * (`questionProbeKeys`; `QuestionRepository.findExactRepeats`, `EditorQuestionRepository.findQueuedByKey`), the `/1`
 * key only of rows with no key id. A row written by a release from before #43 (a rollback) is found the same way. A
 * row keyed under a workspace key a master-key rotation has replaced cannot be probed: its old key is gone with the
 * old master key, and only the rekey brings it back.
 *
 * Server only: it derives from the master key. The pure core compares content keys in memory
 * (`questionContentKey`) and never hashes.
 */
import { createHmac } from 'node:crypto';
import { deriveSubkey, workspaceSubkey } from '@/lib/security/encryption';

export const QUESTION_DEDUPE_KEY_INFO = 'inkquisitor-question-dedupe-key/2';
/** The deployment-wide key of before #43 item 1: what a row with `dedupeKeyId` NULL holds. Read, never written. */
export const LEGACY_QUESTION_DEDUPE_KEY_INFO = 'inkquisitor-question-dedupe-key/1';

/** The stored key of a question's tokens in `workspaceId`. */
export function questionDedupeKey(workspaceId: string, tokens: readonly string[]): string {
    return createHmac('sha256', workspaceSubkey(QUESTION_DEDUPE_KEY_INFO, workspaceId)).update(tokens.join(' '), 'utf8').digest('hex');
}

/** The id of the key `questionDedupeKey` uses in `workspaceId` now (16 hex). */
export function questionDedupeKeyId(workspaceId: string): string {
    return createHmac('sha256', workspaceSubkey(QUESTION_DEDUPE_KEY_INFO, workspaceId)).update('key-id', 'utf8').digest('hex').slice(0, 16);
}

/** The deployment-wide `/1` key of a question's tokens: what a row the rekey has not reached yet holds (`dedupeKeyId` NULL). */
export function legacyQuestionDedupeKey(tokens: readonly string[]): string {
    return createHmac('sha256', deriveSubkey(LEGACY_QUESTION_DEDUPE_KEY_INFO)).update(tokens.join(' '), 'utf8').digest('hex');
}

/** The keys a repetition probe asks by: the workspace's key, and the `/1` key a row with no key id may still hold. */
export interface QuestionProbeKeys {
    dedupeKey: string;
    legacyDedupeKey: string;
}

export function questionProbeKeys(workspaceId: string, tokens: readonly string[]): QuestionProbeKeys {
    return { dedupeKey: questionDedupeKey(workspaceId, tokens), legacyDedupeKey: legacyQuestionDedupeKey(tokens) };
}
