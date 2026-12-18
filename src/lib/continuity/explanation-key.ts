/**
 * Reasoning roadmap I4.H: what a dismissal of an explanation on the Continuity page names. The explanation's own rows
 * are replaced by every run whose deep call is answered, so a dismissal cannot name a row: it names the subject and
 * this key, a keyed hash of WHAT was explained — the subject's witness pairs (`newFactId:oldFactId`, sorted, each once)
 * and its reason codes (sorted, each once). Equal pairs and reasons key equally whichever night stored them, so a
 * dismissal holds while a later night explains the same pairs; a pair added, gone or changed is a new key, so the
 * explanation shows again. HMAC-SHA256 under the workspace's own subkey (`workspaceSubkey`): ids only go in, and the
 * key means nothing outside the workspace. Server-only.
 */
import { createHmac } from 'node:crypto';
import { workspaceSubkey } from '@/lib/security/encryption';

const PURPOSE = 'inkquisitor-continuity-explanation/1';

export interface ExplainedPair {
    newFactId: string;
    oldFactId: string;
}

export function explanationContentKey(workspaceId: string, explained: { pairs: readonly ExplainedPair[]; reasons: readonly string[] }): string {
    const pairs = [...new Set(explained.pairs.map((p) => `${p.newFactId}:${p.oldFactId}`))].sort();
    const reasons = [...new Set(explained.reasons)].sort();
    return createHmac('sha256', workspaceSubkey(PURPOSE, workspaceId)).update(JSON.stringify({ pairs, reasons }), 'utf8').digest('hex');
}
