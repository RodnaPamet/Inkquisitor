/**
 * WHAT GIT WOULD CALL A FILE (Phase 13.6): the id of a blob, the text of a Git LFS pointer, and Git's lists read apart.
 * All of it is ours to work out, so no program is started for it and no setting of a repository has a say. Pure, but for
 * `readForGit`, which reads one file.
 */
import { createHash } from 'node:crypto';
import type { FileHandle } from 'node:fs/promises';
import type { Sha256 } from '../contract';
import type { GitPlace } from './git';

export type ObjectFormat = GitPlace['objectFormat'];

/** The id Git gives these bytes with every filter off. The same as `git hash-object --no-filters`. */
export const blobId = (format: ObjectFormat, bytes: Uint8Array): string => createHash(format).update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');

// ─── Git LFS ───────────────────────────────────────────────────────

const POINTER_FIRST_LINE = 'version https://git-lfs.github.com/spec/v1';
/** A pointer is shorter than this, says the specification. */
export const POINTER_MAX_BYTES = 1_024;

/** The text Git LFS commits in place of a file, exactly: so a file is known by its own hash and size. */
export const pointerText = (sha256: string, size: number): string => `${POINTER_FIRST_LINE}\noid sha256:${sha256}\nsize ${size}\n`;

/** What a pointer names, or null for any other text. One with extensions is read as well. */
export function parsePointer(bytes: Buffer): { sha256: Sha256; size: number } | null {
    if (bytes.length >= POINTER_MAX_BYTES || !bytes.subarray(0, 8).equals(Buffer.from('version '))) return null;
    const text = bytes.toString('utf8');
    if (!text.startsWith(`${POINTER_FIRST_LINE}\n`)) return null;
    const oid = /^oid sha256:([0-9a-f]{64})$/m.exec(text);
    const size = /^size (\d{1,15})$/m.exec(text);
    return oid && size ? { sha256: oid[1] as Sha256, size: Number(size[1]) } : null;
}

// ─── One file ──────────────────────────────────────────────────────

/** A file that is read whole, to see whether only its line endings are not the committed ones. */
const WHOLE_MAX_BYTES = 8 * 1_024 * 1_024;
/** Where Git looks for a zero byte to call a file binary. */
const BINARY_LOOK_BYTES = 8_000;
const READ_BYTES = 1_024 * 1_024;

export interface ReadForGit {
    /** Of the very bytes the id is of, so the caller sees whether they are the ones its manifest names. */
    sha256: string;
    id: string;
    /** The id it would have with every CRLF an LF: what Git commits where it turns line endings. Null: it has none. */
    idWithLf: string | null;
    binary: boolean;
    pointer: { sha256: Sha256; size: number } | null;
}

function withLf(bytes: Buffer): Buffer {
    const out = Buffer.allocUnsafe(bytes.length);
    let to = 0;
    for (let from = 0; from < bytes.length; ) {
        const at = bytes.indexOf('\r\n', from, 'latin1');
        const until = at < 0 ? bytes.length : at;
        to += bytes.copy(out, to, from, until);
        from = at < 0 ? until : at + 1;
    }
    return out.subarray(0, to);
}

/** Null when it is not as long as it was: it is being written. */
export async function readForGit(handle: FileHandle, size: number, format: ObjectFormat, signal?: AbortSignal): Promise<ReadForGit | null> {
    const [own, git] = [createHash('sha256'), createHash(format).update(`blob ${size}\0`)];
    const whole: Buffer[] | null = size <= WHOLE_MAX_BYTES ? [] : null;
    let binary = false;
    let read = 0;
    for (;;) {
        signal?.throwIfAborted();
        const buffer = Buffer.allocUnsafe(Math.min(READ_BYTES, size - read + 1));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, read);
        if (bytesRead === 0) break;
        const piece = buffer.subarray(0, bytesRead);
        if (read < BINARY_LOOK_BYTES) binary ||= piece.subarray(0, BINARY_LOOK_BYTES - read).includes(0);
        own.update(piece);
        git.update(piece);
        whole?.push(piece);
        read += bytesRead;
        if (read > size) return null;
    }
    if (read !== size) return null;
    const bytes = whole && Buffer.concat(whole);
    const turned = bytes && !binary && bytes.includes('\r\n', 0, 'latin1') ? blobId(format, withLf(bytes)) : null;
    return { sha256: own.digest('hex'), id: git.digest('hex'), idWithLf: turned, binary, pointer: bytes && bytes.length < POINTER_MAX_BYTES ? parsePointer(bytes) : null };
}

// ─── Git's lists ───────────────────────────────────────────────────

/** `120000` a link, `160000` a repository inside this one, `100755` a file that may be run, `100644` any other. */
export interface TreeLine {
    readonly mode: string;
    readonly id: string;
}
export interface IndexLine extends TreeLine {
    /** Git was told not to have it here, or not to look at it. */
    readonly skip: boolean;
    readonly assumed: boolean;
    /** More than one version of it, from a merge that is not finished. */
    readonly unmerged: boolean;
}

/** The parts of a list that ends every line with a zero byte. */
function* parts(said: Buffer): Generator<string> {
    for (let from = 0; from < said.length; ) {
        const end = said.indexOf(0, from);
        if (end < 0) return; // a line that was cut off is none
        yield said.toString('utf8', from, end);
        from = end + 1;
    }
}

/** `<mode> blob <id>\t<path>`. Null when a line is none of those. */
export function parseTree(said: Buffer): Map<string, TreeLine> | null {
    const out = new Map<string, TreeLine>();
    for (const line of parts(said)) {
        const m = /^(\d{6}) (?:blob|commit) ([0-9a-f]{40,64})\t([^]+)$/.exec(line);
        if (!m) return null;
        out.set(m[3], { mode: m[1], id: m[2] });
    }
    return out;
}

/** `<letter> <mode> <id> <stage>\t<path>`: S is skip-worktree, and a small letter says that Git was told not to look. */
export function parseIndex(said: Buffer): Map<string, IndexLine> | null {
    const out = new Map<string, IndexLine>();
    for (const line of parts(said)) {
        const m = /^([A-Za-z?]) (\d{6}) ([0-9a-f]{40,64}) ([0-3])\t([^]+)$/.exec(line);
        if (!m) return null;
        out.set(m[5], { mode: m[2], id: m[3], skip: m[1].toUpperCase() === 'S', assumed: m[1] !== m[1].toUpperCase(), unmerged: m[4] !== '0' });
    }
    return out;
}

/** Paths; a repository inside this one is listed as a folder, with its slash. */
export const parseNames = (said: Buffer): string[] => [...parts(said)];
