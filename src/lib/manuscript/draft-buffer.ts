/**
 * THE LOCAL DRAFT BUFFER (Phase 5.H-b, roadmap 5.H item 1; decision D37): text the author typed and the server has
 * not yet confirmed, kept in this browser's IndexedDB until the server confirms the save, then deleted. Client-only.
 *
 *   key        `<userId>:<sceneId>` — one entry a person and a scene; a person never reads another's
 *   holds      the scene's HTML as the editor last had it, the revision it was typed over, and when (this device's
 *              clock: shown to the author, never compared with the server's)
 *   written    on every edit while text is unsaved (one write at a time, the newest text wins), except while an earlier
 *              visit's draft is on offer: that draft holds the entry until the author restores or discards it
 *   deleted    when a save the server confirmed carried the newest text; when the author takes the server's text
 *              instead (reload, a restored version, Discard), except that neither a save nor a reload or restored
 *              version deletes an earlier visit's draft while it is still on offer (it waits for the author to restore
 *              or discard it); at sign-out every entry (`clearDraftBuffer`); and an entry of ANOTHER account is deleted
 *              the moment the editor opens for this one
 *
 * NOTHING HERE SENDS TEXT ANYWHERE: the only way the buffered text leaves the browser is the editor's normal save.
 * It is readable by anyone with access to this device's browser profile, as everything a browser keeps is
 * (docs/your-data.md says so). A browser that refuses IndexedDB (a private window, a policy) gives no buffer: every
 * call resolves quietly and the editor works as before, the autosave alone keeping the text.
 */

export const DRAFT_BUFFER_DB = 'inkquisitor-drafts';
const STORE = 'scenes';
const VERSION = 1;

export interface BufferedDraft {
    key: string;
    userId: string;
    sceneId: string;
    html: string;
    /** The scene revision the text was typed over. */
    baseRevision: number;
    /** When it was kept (this device's clock, ms). */
    savedAt: number;
}

export interface DraftBufferStore {
    put(draft: Omit<BufferedDraft, 'key'>): Promise<void>;
    get(userId: string, sceneId: string): Promise<BufferedDraft | null>;
    delete(userId: string, sceneId: string): Promise<void>;
    /** Delete every entry of another account than `userId`. */
    deleteOtherUsers(userId: string): Promise<void>;
    /** Delete every entry (sign-out). */
    clearAll(): Promise<void>;
}

export const draftKey = (userId: string, sceneId: string) => `${userId}:${sceneId}`;

function request<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function done(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}

/** The buffer over a browser's IndexedDB, or null where there is none. */
export function indexedDbDraftBuffer(factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB): DraftBufferStore | null {
    if (!factory) return null;
    let opened: Promise<IDBDatabase> | null = null;
    const db = (): Promise<IDBDatabase> => {
        opened ??= new Promise<IDBDatabase>((resolve, reject) => {
            const req = factory.open(DRAFT_BUFFER_DB, VERSION);
            req.onupgradeneeded = () => {
                const store = req.result.createObjectStore(STORE, { keyPath: 'key' });
                store.createIndex('userId', 'userId', { unique: false });
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            req.onblocked = () => reject(new Error('draft buffer blocked'));
        }).catch((err: unknown) => {
            opened = null;
            throw err;
        });
        return opened;
    };
    /** Every call is quiet on failure: the buffer is a convenience, never a reason to fail an edit. */
    const quietly = async <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
        try {
            return await work();
        } catch {
            return fallback;
        }
    };
    return {
        put: (draft) =>
            quietly(async () => {
                const tx = (await db()).transaction(STORE, 'readwrite');
                tx.objectStore(STORE).put({ ...draft, key: draftKey(draft.userId, draft.sceneId) });
                await done(tx);
            }, undefined),
        get: (userId, sceneId) =>
            quietly(async () => {
                const tx = (await db()).transaction(STORE, 'readonly');
                const row = (await request(tx.objectStore(STORE).get(draftKey(userId, sceneId)))) as BufferedDraft | undefined;
                return row && row.userId === userId && typeof row.html === 'string' && Number.isInteger(row.baseRevision) ? row : null;
            }, null),
        delete: (userId, sceneId) =>
            quietly(async () => {
                const tx = (await db()).transaction(STORE, 'readwrite');
                tx.objectStore(STORE).delete(draftKey(userId, sceneId));
                await done(tx);
            }, undefined),
        deleteOtherUsers: (userId) =>
            quietly(async () => {
                const tx = (await db()).transaction(STORE, 'readwrite');
                const store = tx.objectStore(STORE);
                const keys = (await request(store.getAllKeys())) as string[];
                for (const key of keys) if (!key.startsWith(`${userId}:`)) store.delete(key);
                await done(tx);
            }, undefined),
        clearAll: () =>
            quietly(async () => {
                const tx = (await db()).transaction(STORE, 'readwrite');
                tx.objectStore(STORE).clear();
                await done(tx);
            }, undefined),
    };
}

/** Sign-out: every buffered draft of this browser deleted (the next person on this device reads none). */
export async function clearDraftBuffer(store: DraftBufferStore | null = indexedDbDraftBuffer()): Promise<void> {
    await store?.clearAll();
}

/**
 * Do a buffered draft and the scene's stored text hold the same content (A-56)? The buffer holds the EDITOR's HTML and
 * the server stores the SANITISER's, and the two spell the same text differently: the editor marks every mention with
 * its own `class="scene-mention"` (which the sanitiser strips), and they write entities and void elements apart
 * (`&nbsp;` and U+00A0, `<br>` and `<br />`). So a byte comparison never matched a scene with a mention, and a draft
 * the server already held was offered back as unsaved. Both are read by this browser's HTML parser, the mentions'
 * editor-only class removed, and compared as the parser writes them back: a real change (a word, a mark, a mention)
 * still differs. Without a DOM (never in the editor), bytes alone.
 */
export function sameSceneText(a: string, b: string): boolean {
    if (a === b) return true;
    if (typeof DOMParser === 'undefined') return false;
    return canonicalSceneHtml(a) === canonicalSceneHtml(b);
}

function canonicalSceneHtml(html: string): string {
    const body = new DOMParser().parseFromString(html.trim(), 'text/html').body;
    for (const mention of Array.from(body.querySelectorAll('span[data-mention]'))) mention.removeAttribute('class');
    return body.innerHTML;
}
