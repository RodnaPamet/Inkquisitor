/**
 * THE FILES OF AN ASSET (Phase 14.1, D77): `<app data>/projects/<projectId>/blobs/sha256/<ab>/<hash>`, each file under the
 * hash of its own bytes, so that a version names bytes and never a place, and one file added twice is kept once. A hash and
 * no key: this never leaves the author's computer, and a key would only stop them from checking it themselves.
 *
 * TAKING ONE IN: it is opened once and judged by what was opened; copied to `blobs/staging/` and hashed as it is copied;
 * its claims are read (`prefilter.ts`) before anything else is done with it, or, of a file made here that nothing here
 * opens, its hash is held against the one it had when it was made; and only then does it get its name. So what is
 * under a hash is whole, and what is in `staging` is nothing: the tool host empties it as it starts.
 *
 * NOT ENCRYPTED, and the page says so: they are the author's own files on their own disk, and an engine has to read them.
 * No cascade takes them: the purges of a game and of a workspace remove the whole folder (`removeProjectData`). Node only,
 * and the tool host's.
 */
import { createHash, randomUUID } from 'node:crypto';
import { constants, closeSync, openSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { projectDataFolder } from '@/lib/tools/app-data';
import type { AskReason } from './ask';
import { PREFILTER_BOUNDS } from './check-limits';
import { openedFile } from './opened-file';
import { packGltf, sideFileReader } from './intake/gltf-pack';
import { intakeKindOf, type IntakeKind } from './intake/kinds';
import { preReadLoose, type LoosePicture } from './intake/pre-read';
import { JSON_BYTES_MAX, prefilterGlb, type PrefilterFacts } from './prefilter';

const PIECE_BYTES = 1024 * 1024;
const SHA256 = /^[0-9a-f]{64}$/;

const blobsOf = (appData: string, bookId: string): string => path.join(projectDataFolder(appData, bookId), 'blobs');
const stagingOf = (appData: string, bookId: string): string => path.join(blobsOf(appData, bookId), 'staging');

export function blobPath(appData: string, bookId: string, sha256: string): string {
    if (!SHA256.test(sha256)) throw new Error('not a hash');
    return path.join(blobsOf(appData, bookId), 'sha256', sha256.slice(0, 2), sha256);
}

interface Kept {
    ok: true;
    sha256: string;
    bytes: number;
    /** It was not here before. */
    isNew: boolean;
}
type NotKept = { ok: false; reason: AskReason };
/** `facts` of a model, `picture` of a loose picture or a sky: what its own reader found before it got its name. */
export type TakenIn = (Kept & { kind: IntakeKind; facts: PrefilterFacts | null; picture: LoosePicture | null }) | NotKept;
/** What a list of a folder, or the shell's dialog, found there: another file under the name since is not taken for it. */
/**
 * `bytes` is of the file as it lies there. So is `sha256`, but for `kept`: then it is of what would be kept, which for a
 * `.gltf` is the GLB made of it and of every file it names, so that a changed side file is caught too.
 */
export interface Expected {
    readonly sha256: string | null;
    readonly bytes: number | null;
    readonly kept?: boolean;
}
/** A `.gltf` as it lies there, against what was found of it before. */
const sameFile = (expected: Expected | null, bytes: Buffer): boolean =>
    !expected || ((expected.bytes === null || expected.bytes === bytes.length) && (expected.kept === true || expected.sha256 === null || expected.sha256 === createHash('sha256').update(bytes).digest('hex')));

const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException).code;
const CANNOT_OPEN: Readonly<Record<string, AskReason>> = { ENOENT: 'FILE_MISSING', ENOTDIR: 'FILE_MISSING', EACCES: 'NOT_ALLOWED_TO_READ', EPERM: 'NOT_ALLOWED_TO_READ' };

/** The bytes of `from` at `to`, and their hash; or null when it was not the same file all the while. */
async function copyHashed(from: FileHandle, to: FileHandle, size: number, signal: AbortSignal): Promise<string | null> {
    const hash = createHash('sha256');
    const piece = Buffer.alloc(PIECE_BYTES);
    let at = 0;
    for (;;) {
        signal.throwIfAborted();
        const { bytesRead } = await from.read(piece, 0, PIECE_BYTES, at);
        if (bytesRead === 0) break;
        at += bytesRead;
        if (at > size) return null; // it is growing
        hash.update(piece.subarray(0, bytesRead));
        // All of it: one write may take less than it was given.
        await to.writeFile(piece.subarray(0, bytesRead));
    }
    if (at !== size) return null;
    await to.sync();
    return hash.digest('hex');
}

/**
 * Copy one file of the author's into the game's own folder. Their file is read, and never touched. What it is, is taken
 * from its name (`intake/kinds.ts`) and then asked of its bytes: a model by `prefilterGlb`, a loose picture or a sky by
 * `preReadLoose`. A `.gltf` is packed with its side files first, and what is kept, hashed and compared is the GLB made of it.
 */
export const takeIn = (appData: string, bookId: string, file: string, signal: AbortSignal, expected: Expected | null = null): Promise<TakenIn> => takeInNamed(appData, bookId, file, file, signal, expected);

async function takeInNamed(appData: string, bookId: string, file: string, name: string, signal: AbortSignal, expected: Expected | null): Promise<TakenIn> {
    const named = intakeKindOf(name);
    if (!named.ok) return { ok: false, reason: named.reason };
    const { kind } = named;
    let facts: PrefilterFacts | null = null;
    let picture: LoosePicture | null = null;
    const refuse = (staged: string, sha256: string, bytes: number): AskReason | null => {
        // Of a `.gltf` the file itself was held to what was expected as it was read (`packedGlb`); here is the GLB made of it.
        const hashIsOfThis = !kind.packed || expected?.kept === true;
        if (expected && hashIsOfThis && expected.sha256 !== null && expected.sha256 !== sha256) return 'FILE_CHANGED';
        if (expected && !kind.packed && expected.bytes !== null && expected.bytes !== bytes) return 'FILE_CHANGED';
        const fd = openSync(staged, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        try {
            if (kind.format === 'glb') {
                const claims = prefilterGlb(openedFile(fd), PREFILTER_BOUNDS);
                if (!claims.ok) return claims.reason;
                ({ facts } = claims);
                return null;
            }
            const read = preReadLoose(openedFile(fd), kind.format, PREFILTER_BOUNDS);
            if (!read.ok) return read.reason;
            ({ picture } = read);
            return null;
        } finally {
            closeSync(fd);
        }
    };
    let from = file;
    let packed: string | null = null;
    try {
        if (kind.packed) {
            const made = await packedGlb(appData, bookId, file, expected);
            if (!made.ok) return made;
            from = packed = made.file;
        }
        const kept = await copyIn(appData, bookId, from, signal, refuse);
        return kept.ok ? { ...kept, kind, facts, picture } : kept;
    } finally {
        if (packed) await rm(packed, { force: true }).catch(() => undefined);
    }
}

/** A `.gltf` and what it names, as one GLB in `staging`. */
async function packedGlb(appData: string, bookId: string, file: string, expected: Expected | null): Promise<{ ok: true; file: string } | NotKept> {
    let gltf: Buffer;
    try {
        const from = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
        try {
            const { size } = await from.stat().then((s) => (s.isFile() ? s : { size: null }));
            if (size === null) return { ok: false, reason: 'NOT_A_FILE' };
            if (size > JSON_BYTES_MAX) return { ok: false, reason: 'JSON_TOO_LARGE' };
            gltf = await from.readFile();
        } finally {
            await from.close();
        }
    } catch (err) {
        return { ok: false, reason: CANNOT_OPEN[codeOf(err) ?? ''] ?? 'COULD_NOT_COPY' };
    }
    if (!sameFile(expected, gltf)) return { ok: false, reason: 'FILE_CHANGED' };
    const made = await packGltf(gltf, sideFileReader(path.dirname(path.resolve(file))), PREFILTER_BOUNDS.bytes);
    if (!made.ok) return made;
    const staged = path.join(stagingOf(appData, bookId), randomUUID());
    try {
        await mkdir(path.dirname(staged), { recursive: true, mode: 0o700 });
        const to = await open(staged, 'wx', 0o600);
        await to.writeFile(made.glb).finally(() => to.close());
        return { ok: true, file: staged };
    } catch (err) {
        await rm(staged, { force: true }).catch(() => undefined);
        return { ok: false, reason: codeOf(err) === 'ENOSPC' || codeOf(err) === 'EDQUOT' ? 'NO_ROOM' : 'COULD_NOT_COPY' };
    }
}

/** The same for a file that was made here and that no reader of ours opens: it is the one with this hash, or it is not taken. */
export const takeInOurs = (appData: string, bookId: string, file: string, sha256: string, signal: AbortSignal): Promise<Kept | NotKept> => copyIn(appData, bookId, file, signal, (_, found) => (found === sha256 ? null : 'FILE_CHANGED'));

/** Bytes that were made or fetched here, and are to be read like any file a person brought: under `name`, which says what they are. */
export const takeInAs = (appData: string, bookId: string, file: string, name: string, signal: AbortSignal, expected: Expected | null = null): Promise<TakenIn> => takeInNamed(appData, bookId, file, name, signal, expected);

/** `refuse` looks at the whole copy, before it has a name. */
async function copyIn(appData: string, bookId: string, file: string, signal: AbortSignal, refuse: (staged: string, sha256: string, bytes: number) => AskReason | null): Promise<Kept | NotKept> {
    let from: FileHandle;
    try {
        // NONBLOCK: a pipe under a file's name would otherwise hold the open for ever.
        from = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    } catch (err) {
        return { ok: false, reason: CANNOT_OPEN[codeOf(err) ?? ''] ?? 'COULD_NOT_COPY' };
    }
    const staged = path.join(stagingOf(appData, bookId), randomUUID());
    try {
        const { size } = await from.stat().then((s) => (s.isFile() ? s : { size: null }));
        if (size === null) return { ok: false, reason: 'NOT_A_FILE' };
        if (size > PREFILTER_BOUNDS.bytes) return { ok: false, reason: 'FILE_TOO_LARGE' };
        await mkdir(path.dirname(staged), { recursive: true, mode: 0o700 });
        const to = await open(staged, 'wx', 0o600);
        const sha256 = await copyHashed(from, to, size, signal).finally(() => to.close());
        if (sha256 === null) return { ok: false, reason: 'FILE_CHANGED' };
        const no = refuse(staged, sha256, size);
        if (no) return { ok: false, reason: no };
        const place = blobPath(appData, bookId, sha256);
        await mkdir(path.dirname(place), { recursive: true, mode: 0o700 });
        const isNew = !(await readdir(path.dirname(place))).includes(sha256);
        // Over one that is there already too: the same bytes, unless that one was damaged.
        await rename(staged, place);
        return { ok: true, sha256, bytes: size, isNew };
    } catch (err) {
        signal.throwIfAborted();
        return { ok: false, reason: codeOf(err) === 'ENOSPC' || codeOf(err) === 'EDQUOT' ? 'NO_ROOM' : 'COULD_NOT_COPY' };
    } finally {
        await from.close();
        await rm(staged, { force: true }).catch(() => undefined);
    }
}

/** Take away files that were taken in for a version that was then refused. Only ones that were not here before it. */
export async function dropBlobs(appData: string, bookId: string, sha256s: readonly string[]): Promise<void> {
    for (const sha256 of sha256s) await rm(blobPath(appData, bookId, sha256), { force: true });
}

/** What a host that died was still copying, in every game. Nobody else copies: there is one host on a computer. */
export async function clearStaging(appData: string): Promise<void> {
    const projects = path.join(appData, 'projects');
    const games = await readdir(projects, { withFileTypes: true }).catch(() => []);
    for (const game of games) if (game.isDirectory()) await rm(path.join(projects, game.name, 'blobs', 'staging'), { recursive: true, force: true });
}
