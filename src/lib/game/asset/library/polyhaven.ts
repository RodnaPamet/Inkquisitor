/**
 * POLY HAVEN, THE ONE FREE LIBRARY (Phase 14.6; D85, D87): its skies, surfaces and models, all under CC0.
 *
 * WHAT WAS READ, ON 2026-12-30:
 *   - the API's terms, https://github.com/Poly-Haven/Public-API/blob/master/ToS.md (read as
 *     https://raw.githubusercontent.com/Poly-Haven/Public-API/master/ToS.md): the API is free to use by anyone, for
 *     commercial purposes too (2.1); no payment, licence or key will be asked for (2.3); every call from a piece of software
 *     carries a Referer or a User-Agent that is that software's name (2.4); the assets are CC0 and need no credit, but an
 *     application that shows Poly Haven's content from the live API says clearly where it comes from, without implying an
 *     endorsement (2.5); nothing may be done that degrades the API (2.6); it comes as it is, and may change or end (4);
 *     the terms may change without notice (8). Nothing in them names a rate, a cache or the pictures
 *   - the API's own description, https://api.polyhaven.com/api-docs/swagger.json, and its README
 *     (https://github.com/Poly-Haven/Public-API): `GET /assets?type=hdris|textures|models`, `GET /files/{id}`,
 *     `GET /info/{id}`; a file is `{ url, md5, size }`, and one with side files adds `include`
 *   - its answers themselves, for the hosts: the API is `api.polyhaven.com`; every file's `url` was on
 *     `dl.polyhaven.org`; every `thumbnail_url` on `cdn.polyhaven.com`. An asset's own page is `polyhaven.com/a/<id>`
 *
 * THE API HAS NO SEARCH BY A WORD: `/assets` gives the whole list of one kind (about 0.9 MB for the surfaces), and its
 * filters are its own category names. So the word the author types is NOT sent: the list of the kind is fetched and is
 * searched here (`index.ts`). The roadmap's prompt expected the word to go to them; the page says what is true.
 *
 * HOW WE HOLD TO THE TERMS: `LIBRARY_USER_AGENT` on every call, the product's name and nothing of the author or the
 * computer; "From Poly Haven, CC0" on every result the page shows; one call for a list, one for an asset's files and one
 * a file, each because a person pressed a button. Nothing is fetched because a file or a model asked for it.
 *
 * EVERYTHING THAT COMES BACK IS HOSTILE. An id is taken only as small letters, digits and underscores; a title and a maker's
 * name are cut, drawn as plain text and never sent to a model; no file is ever written under a name of theirs; an address
 * is followed only on the three hosts below, over HTTPS, with no name or password in it and no port; a redirect is followed
 * only to one of the same three, a few times; every answer has a deadline and a byte limit, and a file's size and MD5 are
 * held against what the API said of it. MD5 is the hash they give: it catches a broken or swapped download from their own
 * host, and is no proof against whoever controls that host. What is kept is named by its SHA-256, taken here.
 *
 * The only two doors to this module are the tool host (`src/app-layer/tool-host/errands.ts`) and the picture route's
 * usecase (`asset-library.ts`); a guard holds that. No test reaches the network: every one hands in its own `fetch`.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { LIBRARY_ID, type LibraryKind, type LibrarySize } from './words';

export { LIBRARY_ID, LIBRARY_KINDS, LIBRARY_SIZES, type LibraryKind, type LibrarySize } from './words';

export const POLYHAVEN_API_HOST = 'api.polyhaven.com';
export const POLYHAVEN_FILE_HOST = 'dl.polyhaven.org';
export const POLYHAVEN_PICTURE_HOST = 'cdn.polyhaven.com';
export const LIBRARY_HOSTS: readonly string[] = Object.freeze([POLYHAVEN_API_HOST, POLYHAVEN_FILE_HOST, POLYHAVEN_PICTURE_HOST]);
/** The product, and nothing about the person or the machine (terms 2.4). */
export const LIBRARY_USER_AGENT = 'Inkquisitor (desktop application; asset library)';
/** The licence row every file of theirs comes under (`licences.json`). */
export const POLYHAVEN_LICENCE = 'cc0-1.0';
export const POLYHAVEN_NAME = 'Poly Haven';

const TYPE_OF: Readonly<Record<LibraryKind, string>> = { SKY: 'hdris', SURFACE: 'textures', MODEL: 'models' };
export const LIBRARY_TITLE_MAX = 120;
export const LIBRARY_MAKERS_MAX = 8;
export const LIST_BYTES_MAX = 16 * 1024 * 1024;
export const FILES_ANSWER_BYTES_MAX = 2 * 1024 * 1024;
export const LIBRARY_PICTURE_BYTES_MAX = 2 * 1024 * 1024;
/** One file fetched: a sky at 4k is some tens of megabytes. */
export const LIBRARY_FILE_BYTES_MAX = 256 * 1024 * 1024;
export const LIBRARY_ANSWER_MS = 30_000;
export const LIBRARY_FILE_MS = 10 * 60_000;
export const REDIRECTS_MAX = 3;

export const LIBRARY_REFUSALS = ['ADDRESS_NOT_LISTED', 'REDIRECT_REFUSED', 'NOT_ANSWERED', 'TOO_LARGE', 'TOOK_TOO_LONG', 'ANSWER_UNREADABLE', 'HASH_MISMATCH', 'ID_REFUSED', 'NOT_THERE'] as const;
export type LibraryRefusal = (typeof LIBRARY_REFUSALS)[number];
export class LibraryRefusedError extends Error {
    constructor(readonly reason: LibraryRefusal) {
        super(reason);
        this.name = 'LibraryRefusedError';
    }
}

/** The one thing asked of the network: a GET. A test's own; in service the platform's `fetch`. */
export type LibraryFetch = (url: string, init: { method: 'GET'; headers: Record<string, string>; redirect: 'manual'; signal: AbortSignal }) => Promise<Response>;
export interface LibraryDeps {
    readonly fetch: LibraryFetch;
    readonly signal: AbortSignal;
}

/** The address as it is asked, or a refusal: HTTPS, one of the three hosts, and nothing else in its authority. */
export function listedAddress(address: string): URL {
    let url: URL;
    try {
        url = new URL(address);
    } catch {
        throw new LibraryRefusedError('ADDRESS_NOT_LISTED');
    }
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '' || !LIBRARY_HOSTS.includes(url.hostname)) throw new LibraryRefusedError('ADDRESS_NOT_LISTED');
    return url;
}

/**
 * One GET, to a listed host: at most `maxBytes`, within `ms`, each piece handed to `take` as it comes. A redirect is asked
 * for again only where it leads to a listed host; the body of anything but a 200 is not read.
 */
export async function libraryGet(address: string, o: { maxBytes: number; ms: number }, deps: LibraryDeps, take: (piece: Uint8Array) => void | Promise<void>): Promise<number> {
    const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(o.ms)]);
    const asked = async (): Promise<number> => {
        let url = listedAddress(address);
        for (let hop = 0; ; hop++) {
            const answer = await deps.fetch(url.href, { method: 'GET', headers: { 'User-Agent': LIBRARY_USER_AGENT, Accept: '*/*' }, redirect: 'manual', signal });
            if (answer.status >= 300 && answer.status < 400) {
                await answer.body?.cancel().catch(() => undefined);
                const to = answer.headers.get('location');
                if (hop >= REDIRECTS_MAX || !to) throw new LibraryRefusedError('REDIRECT_REFUSED');
                try {
                    url = listedAddress(new URL(to, url).href);
                } catch {
                    throw new LibraryRefusedError('REDIRECT_REFUSED');
                }
                continue;
            }
            if (answer.status !== 200 || !answer.body) {
                await answer.body?.cancel().catch(() => undefined);
                throw new LibraryRefusedError(answer.status === 404 ? 'NOT_THERE' : 'NOT_ANSWERED');
            }
            const stated = Number(answer.headers.get('content-length') ?? '0');
            const reader = answer.body.getReader();
            try {
                if (stated > o.maxBytes) throw new LibraryRefusedError('TOO_LARGE');
                let got = 0;
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) return got;
                    got += value.byteLength;
                    if (got > o.maxBytes) throw new LibraryRefusedError('TOO_LARGE');
                    await take(value);
                }
            } finally {
                await reader.cancel().catch(() => undefined);
            }
        }
    };
    try {
        return await asked();
    } catch (err) {
        if (err instanceof LibraryRefusedError) throw err;
        deps.signal.throwIfAborted();
        // Never the platform's own words: they name the address.
        throw new LibraryRefusedError(signal.aborted ? 'TOOK_TOO_LONG' : 'NOT_ANSWERED');
    }
}

async function getBytes(address: string, o: { maxBytes: number; ms: number }, deps: LibraryDeps): Promise<Buffer> {
    const pieces: Uint8Array[] = [];
    await libraryGet(address, o, deps, (piece) => void pieces.push(piece));
    return Buffer.concat(pieces);
}
async function getJson(address: string, maxBytes: number, deps: LibraryDeps): Promise<unknown> {
    const bytes = await getBytes(address, { maxBytes, ms: LIBRARY_ANSWER_MS }, deps);
    try {
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        throw new LibraryRefusedError('ANSWER_UNREADABLE');
    }
}

/** One line of somebody else's text: no control or direction character, no line break, cut between code points. */
export function outsideLine(text: unknown, max: number): string {
    if (typeof text !== 'string') return '';
    const clean = Array.from(text.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}]/gu, ' ').replace(/\s+/g, ' ').trim());
    return clean.slice(0, max).join('');
}

/** One asset of theirs, as much of it as we use. `words` are for the search here and are never shown. */
export interface LibraryEntry {
    readonly id: string;
    readonly kind: LibraryKind;
    readonly title: string;
    readonly makers: string[];
    readonly words: string[];
}
const record = z.record(z.string(), z.unknown());

export async function listPolyHaven(kind: LibraryKind, deps: LibraryDeps): Promise<{ entries: LibraryEntry[]; dropped: number }> {
    const read = record.safeParse(await getJson(`https://${POLYHAVEN_API_HOST}/assets?type=${TYPE_OF[kind]}`, LIST_BYTES_MAX, deps));
    if (!read.success) throw new LibraryRefusedError('ANSWER_UNREADABLE');
    const entries: LibraryEntry[] = [];
    let dropped = 0;
    for (const [id, raw] of Object.entries(read.data)) {
        const of = record.safeParse(raw);
        const title = of.success ? outsideLine(of.data.name, LIBRARY_TITLE_MAX) : '';
        if (!LIBRARY_ID.test(id) || !of.success || title === '') {
            dropped++;
            continue;
        }
        const strings = (v: unknown): string[] => (Array.isArray(v) ? v : []).map((x) => outsideLine(x, 60).toLowerCase()).filter((x) => x !== '').slice(0, 40);
        const makers = record.safeParse(of.data.authors);
        entries.push({
            id,
            kind,
            title,
            makers: (makers.success ? Object.keys(makers.data) : []).map((m) => outsideLine(m, LIBRARY_TITLE_MAX)).filter((m) => m !== '').slice(0, LIBRARY_MAKERS_MAX),
            words: [...strings(of.data.categories), ...strings(of.data.tags)],
        });
    }
    return { entries, dropped };
}

const fileSchema = z.object({ url: z.string().max(2_000), md5: z.string().regex(/^[0-9a-f]{32}$/), size: z.int().min(1).max(LIBRARY_FILE_BYTES_MAX) });
export interface LibraryFile {
    readonly url: string;
    readonly md5: string;
    readonly size: number;
}
/** A file of theirs as the API states it, or null: not one we would fetch. */
function fileOf(raw: unknown): LibraryFile | null {
    const read = fileSchema.safeParse(raw);
    if (!read.success) return null;
    try {
        if (listedAddress(read.data.url).hostname !== POLYHAVEN_FILE_HOST) return null;
    } catch {
        return null;
    }
    return { url: read.data.url, md5: read.data.md5, size: read.data.size };
}
const under = (raw: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((at, key) => (record.safeParse(at).success && Object.hasOwn(at as object, key) ? (at as Record<string, unknown>)[key] : undefined), raw);

/** What of one asset can be fetched at one size. A map of a surface that is not there is null: it is said, not made up. */
export type LibraryFiles =
    | { kind: 'SKY'; file: LibraryFile; format: 'hdr' | 'exr' }
    | { kind: 'SURFACE'; baseColour: LibraryFile | null; normal: LibraryFile | null; packed: LibraryFile | null; roughness: LibraryFile | null; metal: LibraryFile | null; occlusion: LibraryFile | null }
    | { kind: 'MODEL'; gltf: LibraryFile; /** By the name the `.gltf` calls each, which is never a file's name here. */ include: Map<string, LibraryFile> };

export const MODEL_SIDE_FILES_MAX = 64;

export async function filesOfPolyHaven(kind: LibraryKind, id: string, size: LibrarySize, deps: LibraryDeps): Promise<LibraryFiles> {
    if (!LIBRARY_ID.test(id)) throw new LibraryRefusedError('ID_REFUSED');
    const answer = await getJson(`https://${POLYHAVEN_API_HOST}/files/${id}`, FILES_ANSWER_BYTES_MAX, deps);
    if (kind === 'SKY') {
        for (const format of ['hdr', 'exr'] as const) {
            const file = fileOf(under(answer, 'hdri', size, format));
            if (file) return { kind, file, format };
        }
        throw new LibraryRefusedError('NOT_THERE');
    }
    if (kind === 'SURFACE') {
        // A PNG where there is one: a JPEG has lost some of the figures already.
        const map = (name: string): LibraryFile | null => fileOf(under(answer, name, size, 'png')) ?? fileOf(under(answer, name, size, 'jpg'));
        const found = { kind, baseColour: map('Diffuse'), normal: map('nor_gl'), packed: map('arm'), roughness: map('Rough'), metal: map('Metal'), occlusion: map('AO') } as const;
        if (!found.baseColour && !found.normal && !found.packed && !found.roughness) throw new LibraryRefusedError('NOT_THERE');
        return found;
    }
    const gltf = under(answer, 'gltf', size, 'gltf');
    const file = fileOf(gltf);
    const sides = record.safeParse(under(gltf, 'include') ?? {});
    if (!file || !sides.success || Object.keys(sides.data).length > MODEL_SIDE_FILES_MAX) throw new LibraryRefusedError(file ? 'ANSWER_UNREADABLE' : 'NOT_THERE');
    const include = new Map<string, LibraryFile>();
    for (const [name, raw] of Object.entries(sides.data)) {
        const side = fileOf(raw);
        if (!side) throw new LibraryRefusedError('ANSWER_UNREADABLE');
        include.set(name, side);
    }
    return { kind, gltf: file, include };
}

/** One file of theirs, whole, with the size and the MD5 the API stated. In memory: each is bounded, and so is their sum (`room`). */
export async function fetchLibraryFile(file: LibraryFile, room: number, deps: LibraryDeps): Promise<Buffer> {
    if (file.size > room) throw new LibraryRefusedError('TOO_LARGE');
    const md5 = createHash('md5');
    const pieces: Uint8Array[] = [];
    const got = await libraryGet(file.url, { maxBytes: file.size, ms: LIBRARY_FILE_MS }, deps, (piece) => {
        md5.update(piece);
        pieces.push(piece);
    });
    if (got !== file.size || md5.digest('hex') !== file.md5) throw new LibraryRefusedError('HASH_MISMATCH');
    return Buffer.concat(pieces, got);
}

/** The small picture of one asset, for the page, through our own route: the page's policy names no host of theirs. */
export async function pictureOfPolyHaven(id: string, deps: LibraryDeps): Promise<Buffer> {
    if (!LIBRARY_ID.test(id)) throw new LibraryRefusedError('ID_REFUSED');
    return getBytes(`https://${POLYHAVEN_PICTURE_HOST}/asset_img/thumbs/${id}.png?width=256&height=256&format=png`, { maxBytes: LIBRARY_PICTURE_BYTES_MAX, ms: LIBRARY_ANSWER_MS }, deps);
}

export const polyHavenPage = (id: string): string => `https://polyhaven.com/a/${id}`;
