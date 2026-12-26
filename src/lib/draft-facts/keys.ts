/**
 * The draft reading's keyed hashes (Phase 5.3). Server-only. HMAC-SHA256 under the workspace's own subkey for each
 * purpose (`workspaceSubkey`), never a plain digest of author text.
 *
 *   textKey   the stored scene HTML a read read: an unchanged text is never read again, and a draft fact (or a link)
 *             read from another text is never placed in the editor at its old offsets
 *   claimKey  a draft fact's claim within its scene (4.1's `claimParts` with the scene as owner, keyed by 4.1's
 *             `claimKey`): one live draft fact per claim a scene, and one open mismatch a bible fact, scene and claim
 *
 * And one comparison that is never stored or hashed: `draftClaimAsSaid`, a claim as the scene SAYS it (its subject by
 * name, never by the element the name linked to), which tells a claim the scene stopped making from one whose link
 * moved (A-47).
 */
import { createHmac } from 'node:crypto';
import { claimKey } from '@/lib/facts/claim-key';
import { nameKey } from '@/lib/enrichment/validate';
import { claimParts, type ClaimInput } from '@/lib/facts/dedupe';
import { workspaceSubkey } from '@/lib/security/encryption';

export function draftTextKey(workspaceId: string, storedHtml: string): string {
    return createHmac('sha256', workspaceSubkey('inkquisitor-draft-text/1', workspaceId)).update(storedHtml.normalize('NFC'), 'utf8').digest('hex');
}

export function draftClaimKey(workspaceId: string, sceneId: string, f: ClaimInput): string {
    return claimKey(workspaceId, claimParts({ kind: 'SCENE_TEXT', id: sceneId }, f));
}

/**
 * A draft fact's claim as the scene SAYS it (A-47): `claimParts` with no subject link, led by the subject's NAME key.
 * The claim key names the element a subject's name linked to, so a claim whose link was lost (the book past the names a
 * night links, or two elements now sharing the name) keys differently while the scene still says it. Two draft facts
 * with the same value here make the same claim whatever their links. In memory only: never stored, logged or hashed.
 */
export function draftClaimAsSaid(sceneId: string, f: ClaimInput & { readonly subjectName: string }): string {
    return [nameKey(f.subjectName), ...claimParts({ kind: 'SCENE_TEXT', id: sceneId }, { ...f, subjectElementId: null })].join('\u0000');
}
