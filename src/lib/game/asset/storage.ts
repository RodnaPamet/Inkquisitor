/**
 * AN ASSET'S FILE AS IT IS STORED (Phase 14.1). Node. The column is encrypted (`src/lib/security/encrypted-fields.ts`).
 *
 * Its maker's name is the one member a person types as words, so it goes through the prose sanitiser. The names inside a
 * file stay as the file has them: cleaned, they would name another part. They are drawn as text wherever they are shown.
 */
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { plainLine } from '@/lib/bible/text';
import { toolPathForStorage } from '@/lib/tools/storage';
import { assetAskSchema, type AssetAsk } from './ask';
import { assetManifestSchema, type AssetManifest } from './schema';

/** The maker's name as it is kept; null for none, and for one that was only markup. */
export const cleanAuthor = (author: string | null): string | null => (author ? plainLine(author) || null : null);

/** The canonical text of a manifest that holds to its schema. One that does not is a mistake of ours, never stored. */
export function assetManifestForStorage(manifest: AssetManifest): string {
    const read = assetManifestSchema.safeParse({ ...manifest, author: cleanAuthor(manifest.author) });
    // Never Zod's own message: it quotes what it was given.
    if (!read.success) throw new Error(`not an asset file: ${[...new Set(read.error.issues.map((i) => i.path.filter((p) => typeof p === 'string').join('.')))].join(', ')}`);
    return canonicalJsonStringify(read.data);
}

/** Null for one that a later version of this application wrote and this one cannot read: shown as unreadable, never guessed at. */
export function storedManifest(text: string): AssetManifest | null {
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return null;
    }
    if (raw === null || typeof raw !== 'object') return null;
    // Of a version from before 14.4 nobody had said that it is solid, and it was not prepared here; the first ones that were
    // had nothing beside their GLBs.
    const { prepared = null, ...rest } = raw as { prepared?: object | null };
    const read = assetManifestSchema.safeParse({ solid: false, ...rest, prepared: prepared && { beside: [], ...prepared } });
    return read.success ? read.data : null;
}

/** What the author asked to add, as it is kept: the paths as paths (never cleaned as prose), and the maker's name as words. */
export function assetAskForStorage(ask: AssetAsk): string {
    const files = ask.files.map((f) => ('handle' in f ? f : { ...f, path: toolPathForStorage(f.path) }));
    return canonicalJsonStringify(assetAskSchema.parse(ask.origin === 'EDITED' ? { ...ask, files } : { ...ask, files, author: cleanAuthor(ask.author) }));
}

/** Null for one that cannot be read. */
export function storedAsk(text: string): AssetAsk | null {
    try {
        return assetAskSchema.parse(JSON.parse(text));
    } catch {
        return null;
    }
}
