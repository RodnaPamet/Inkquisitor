/**
 * FILES INSIDE A PROJECT (Phase 13.1, D77). Every path a command names goes through `resolveProjectPath` before any tool
 * or any code of ours opens it, and every file we write into a project ourselves goes through `writeProjectFile`.
 *
 * WHERE A PATH LEADS. The text is judged first (`path-text.ts`). Then each part that exists is followed on the disk, and
 * the REAL path of what is there has to lie inside the real path of the project folder, compared as the disk itself
 * compares names: a disk that takes `Art` and `art` for one folder is asked that way (`caseRuleOf`). A symbolic link or
 * a Windows junction that stays inside may be read; one that leaves, or that points at nothing, is PATH_REFUSED.
 *
 * WHAT A WRITE KEEPS. The rules are ported from dcc-mcp-unity 0.19.0 (MIT, see `NOTICE`; rules only, the code is ours):
 *   - the ending has to be on the command's own list;
 *   - the caller says what it expects to find, a hash or nothing, and a file that is something else is left alone
 *     (STATE_CHANGED): asked before the work, and again right before the change;
 *   - a source or configuration file is at most 256 KiB of UTF-8 with no control characters. A document of ours or an
 *     asset has its own bound, which its command passes;
 *   - no part of the path may be a link or a junction, even one that stays inside, because a write through it changes a
 *     place the plan did not show;
 *   - a file that is read-only stays as it is, its flag too: in a Perforce project nobody checked it out (13.6,
 *     `vcs/perforce.ts`). A rename would put ours in its place without asking;
 *   - the bytes go to a new file beside the target, which then takes its name in one step, and the result is read back;
 *   - nothing here deletes, but for what this very write made and could not finish: its own new file, and the folders it
 *     made for it that are still empty. A refusal leaves the project as it was. `removeProjectFile` (13.2) takes away one
 *     file whose content is still what we wrote.
 *
 * WHAT IT CANNOT DO. Node has no way to open a file relative to an open folder. Between our last look and the change,
 * another program of the same user can still swap a folder for a link. The checks make that window small and tell us
 * afterwards; they do not close it. Such a program could write to the place itself. A hard link inside the project is
 * not seen either, but a write replaces the name and leaves the other file as it was. On Windows, Node reports symbolic
 * links and junctions as links; a reparse point of another kind (a cloud folder's placeholder) is judged by its real path
 * alone.
 *
 * No path reaches a log or an error: a refusal carries a code. Node only.
 */
import { randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync, type BigIntStats } from 'node:fs';
import { link, lstat, mkdir, open, realpath, rename, rmdir, stat, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { sha256Of } from './command';
import { adapterError, isProjectPath, refused, type AdapterError, type ProjectPath, type Result, type Sha256 } from './contract';
import { extensionOf, projectPathProblem } from './path-text';
import { readOnlyReason } from './vcs/perforce';

/** How a disk compares two names. */
export type CaseRule = 'BLIND' | 'AWARE';

const errorCode = (err: unknown): string => (err !== null && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : 'UNKNOWN');
const isMissing = (err: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(errorCode(err));

/** What is at `p` itself, a link not followed, or null. */
const look = async (p: string): Promise<BigIntStats | null> => {
    try {
        return await lstat(p, { bigint: true });
    } catch (err) {
        if (isMissing(err)) return null;
        throw err;
    }
};
const sameThing = (a: BigIntStats, b: BigIntStats): boolean => a.dev === b.dev && a.ino === b.ino;

const flipCase = (text: string): string => [...text].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join('');

/**
 * How the disk under a real folder compares names: the folder is asked for by its own name in the other case. A name
 * with no letters asks the folder above. With nothing to ask, the system's habit: Windows and macOS are blind.
 */
export async function caseRuleOf(realFolder: string): Promise<CaseRule> {
    for (let at = realFolder; path.dirname(at) !== at; at = path.dirname(at)) {
        const name = path.basename(at);
        const other = flipCase(name);
        if (other === name || other.length !== name.length) continue;
        const [as, otherwise] = [await look(at), await look(path.join(path.dirname(at), other))];
        if (as) return otherwise && sameThing(as, otherwise) ? 'BLIND' : 'AWARE';
    }
    return process.platform === 'win32' || process.platform === 'darwin' ? 'BLIND' : 'AWARE';
}

/** Both sides of a comparison, as the disk reads them. */
const folded = (p: string, rule: CaseRule): string => (rule === 'BLIND' ? p.normalize('NFC').toLowerCase() : p);

/** Whether `inner` is `outer` or lies in it. Both are real, absolute paths. `/a/project-2` is not in `/a/project`. */
export function liesInside(outer: string, inner: string, rule: CaseRule, separator: string = path.sep): boolean {
    const [o, i] = [folded(outer, rule), folded(inner, rule)];
    return i === o || i.startsWith(o.endsWith(separator) ? o : o + separator);
}

export interface ResolvedPath {
    /** The project folder's real path. */
    readonly root: string;
    readonly path: ProjectPath;
    /** Where it is on this disk: under the real folder, every link followed. */
    readonly absolute: string;
    /** What is there now. */
    readonly kind: 'FILE' | 'FOLDER' | 'MISSING';
    /** Whether any part of the way is a link that stays inside. */
    readonly throughLink: boolean;
}

/**
 * The place `relative` names inside the project folder `root`, or PATH_REFUSED. A place where nothing is yet is allowed:
 * its nearest existing folder is what was followed. `caseRule` is for a test; a caller lets the disk answer.
 */
export async function resolveProjectPath(root: string, relative: string, o: { caseRule?: CaseRule } = {}): Promise<Result<ResolvedPath>> {
    const problem = projectPathProblem(relative);
    if (problem || !isProjectPath(relative)) return refused('PATH_REFUSED', problem ?? 'NOT_TEXT');
    if (!path.isAbsolute(root)) return refused('PATH_REFUSED', 'ROOT');
    let realRoot: string;
    try {
        realRoot = await realpath(root);
        if (!(await stat(realRoot)).isDirectory()) return refused('PATH_REFUSED', 'ROOT');
    } catch {
        return refused('PATH_REFUSED', 'ROOT');
    }
    try {
        const rule = o.caseRule ?? (await caseRuleOf(realRoot));
        const parts = relative.split('/');
        let at = realRoot;
        let throughLink = false;
        let kind: ResolvedPath['kind'] = 'FOLDER';
        for (const [i, part] of parts.entries()) {
            const next = path.join(at, part);
            const there = await look(next);
            if (!there) return { ok: true, value: { root: realRoot, path: relative, absolute: path.join(at, ...parts.slice(i)), kind: 'MISSING', throughLink } };
            throughLink ||= there.isSymbolicLink();
            try {
                at = await realpath(next);
            } catch (err) {
                if (isMissing(err) || errorCode(err) === 'ELOOP') return refused('PATH_REFUSED', 'LINK_TO_NOTHING');
                throw err;
            }
            if (!liesInside(realRoot, at, rule)) return refused('PATH_REFUSED', 'LEAVES_PROJECT');
            const real = await stat(at);
            kind = real.isDirectory() ? 'FOLDER' : 'FILE';
            if (!real.isDirectory() && !real.isFile()) return refused('PATH_REFUSED', 'NOT_A_FILE');
            if (kind === 'FILE' && i < parts.length - 1) return refused('PATH_REFUSED', 'NOT_A_FOLDER');
        }
        return { ok: true, value: { root: realRoot, path: relative, absolute: at, kind, throughLink } };
    } catch (err) {
        return refused('PATH_REFUSED', errorCode(err));
    }
}

/**
 * Asks again, on a file that is open: does the path still lead inside, and to this very file? For the last moment before
 * a file is used, so that a link put in place after the first look is seen.
 */
export async function stillInside(handle: FileHandle, root: string, relative: string, o: { caseRule?: CaseRule } = {}): Promise<AdapterError | null> {
    const again = await resolveProjectPath(root, relative, o);
    if (!again.ok) return again.error;
    const there = await look(again.value.absolute);
    return there && sameThing(there, await handle.stat({ bigint: true })) ? null : adapterError('PATH_REFUSED', 'SWAPPED');
}

/** No symbolic link at the last part, where the system can say so. The real path is asked either way. */
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;

/**
 * A file's bytes, opened once and judged by what was opened, for a walk that has already listed the name as a file: a
 * link put in its place since is refused (ELOOP) and not followed, where the system can say so.
 */
export function readListedFile(absolute: string): Buffer {
    const fd = openSync(absolute, constants.O_RDONLY | NO_FOLLOW);
    try {
        if (!fstatSync(fd).isFile()) throw new Error('what was listed as a file is none');
        return readFileSync(fd);
    } finally {
        closeSync(fd);
    }
}

/** The bytes of one file in the project, at most `maxBytes`. A file that is not there is INVALID_ARGS. */
export async function readProjectFile(root: string, relative: string, o: { maxBytes: number; caseRule?: CaseRule }): Promise<Result<{ bytes: Buffer; sha256: Sha256 }>> {
    const found = await resolveProjectPath(root, relative, o);
    if (!found.ok) return found;
    if (found.value.kind !== 'FILE') return refused('INVALID_ARGS', 'NO_SUCH_FILE');
    let handle: FileHandle | null = null;
    try {
        handle = await open(found.value.absolute, constants.O_RDONLY | NO_FOLLOW);
        const swapped = await stillInside(handle, root, relative, o);
        if (swapped) return { ok: false, error: swapped };
        const size = (await handle.stat()).size;
        if (size > o.maxBytes) return refused('TOO_LARGE', 'FILE');
        // one byte more than allowed is asked for, so that a file that grew meanwhile is seen
        const buffer = Buffer.alloc(Math.min(size, o.maxBytes) + 1);
        let length = 0;
        while (length < buffer.length) {
            const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
            if (bytesRead === 0) break;
            length += bytesRead;
        }
        if (length > size) return refused('STATE_CHANGED', 'FILE');
        const bytes = buffer.subarray(0, length);
        return { ok: true, value: { bytes, sha256: sha256Of(bytes) } };
    } catch (err) {
        return isMissing(err) ? refused('STATE_CHANGED', 'FILE') : refused(errorCode(err) === 'ELOOP' ? 'PATH_REFUSED' : 'TOOL_ERROR', errorCode(err));
    } finally {
        await handle?.close();
    }
}

export interface WriteRule {
    /** The endings the command may write: its catalogue entry's `writes`. */
    readonly extensions: readonly string[];
    readonly maxBytes: number;
    /** Whether the content has to be clean UTF-8 text. */
    readonly text: boolean;
}

/** The most a source or a configuration file may weigh. */
export const SOURCE_FILE_MAX_BYTES = 256 * 1_024;
/** The rule for a source or a configuration file. */
export const sourceFileRule = (extensions: readonly string[]): WriteRule => ({ extensions, maxBytes: SOURCE_FILE_MAX_BYTES, text: true });

/** FAILED before the change, or not known: the new file has its name, and what came after went wrong. */
export type WriteResult = { ok: true; value: { sha256: Sha256; changed: boolean } } | { ok: false; error: AdapterError; mayHaveChanged: boolean };

const isCleanText = (bytes: Uint8Array): boolean => {
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
        return false;
    }
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if ((c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) || c === 0x7f) return false;
    }
    return true;
};

/**
 * Writes one file into the project, whole. `expected` is the hash the caller found there, or null for nothing: anything
 * else is STATE_CHANGED and nothing is written. The same content again is `changed: false`, and no write.
 * `beforeRename` is for a test: it runs at the last moment before the second look.
 */
export async function writeProjectFile(
    root: string,
    relative: string,
    bytes: Uint8Array,
    o: { rule: WriteRule; expected: Sha256 | null; caseRule?: CaseRule; beforeRename?: () => Promise<void> },
): Promise<WriteResult> {
    const no = (error: AdapterError, mayHaveChanged = false): WriteResult => ({ ok: false, error, mayHaveChanged });
    if (projectPathProblem(relative)) return no(adapterError('PATH_REFUSED', projectPathProblem(relative)!));
    if (!o.rule.extensions.includes(extensionOf(relative))) return no(adapterError('PATH_REFUSED', 'ENDING'));
    if (bytes.byteLength > o.rule.maxBytes) return no(adapterError('TOO_LARGE', 'FILE'));
    if (o.rule.text && !isCleanText(bytes)) return no(adapterError('INVALID_ARGS', 'NOT_CLEAN_TEXT'));

    const target = await writablePlace(root, relative, o);
    if (!target.ok) return no(target.error);
    const now = await hashThere(root, relative, target.value, o);
    if (!now.ok) return no(now.error);
    if (now.value !== o.expected) return no(adapterError('STATE_CHANGED', 'FILE'));
    const wanted = sha256Of(bytes);
    if (now.value === wanted) return { ok: true, value: { sha256: wanted, changed: false } };
    const locked = await readOnly(target.value);
    if (locked) return no(locked);

    let temporary: string | null = null;
    let renamed = false;
    let handle: FileHandle | null = null;
    const made: string[] = [];
    try {
        const folder = await makeFolders(path.dirname(target.value.absolute), target.value.root, made);
        if (!folder.ok) return no(folder.error);
        const name = path.posix.basename(relative);
        const besideName = `.${name.slice(0, 100)}.${randomBytes(8).toString('hex')}.ink-tmp`;
        const beside = path.posix.join(path.posix.dirname(relative), besideName);
        temporary = path.join(path.dirname(target.value.absolute), besideName);
        const mode = target.value.kind === 'FILE' ? (await stat(target.value.absolute)).mode & 0o777 : 0o644;
        handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW, mode);
        const outside = await stillInside(handle, root, beside, o);
        if (outside) return no(outside);
        await handle.writeFile(bytes);
        await handle.sync();
        await o.beforeRename?.();

        // the last look: the open file is still where the path says, and the target is still what the caller saw
        const swapped = await stillInside(handle, root, beside, o);
        if (swapped) return no(swapped);
        const place = await writablePlace(root, relative, o);
        if (!place.ok) return no(place.error);
        const last = await hashThere(root, relative, place.value, o);
        if (!last.ok) return no(last.error);
        if (last.value !== o.expected) return no(adapterError('STATE_CHANGED', 'FILE'));
        const since = await readOnly(place.value);
        if (since) return no(since);
        await handle.close();
        handle = null;

        if (o.expected === null) {
            // a new name is given with a link, which fails when somebody took the name meanwhile; a rename would replace it
            const taken = await giveName(temporary, target.value.absolute);
            if (taken) return no(taken);
        } else {
            await rename(temporary, target.value.absolute);
            temporary = null;
        }
        renamed = true;
        const back = await readProjectFile(root, relative, { maxBytes: o.rule.maxBytes, caseRule: o.caseRule });
        if (!back.ok) return no(back.error, true);
        return back.value.sha256 === wanted ? { ok: true, value: { sha256: wanted, changed: true } } : no(adapterError('STATE_CHANGED', 'AFTER_WRITE'), true);
    } catch (err) {
        return no(adapterError('TOOL_ERROR', errorCode(err)), renamed);
    } finally {
        await handle?.close().catch(() => undefined);
        if (temporary) await unlink(temporary).catch(() => undefined); // our own file, made above under a name of our own
        // folders made for a file that did not come; one that holds something by now stays
        if (!renamed) for (const at of made.reverse()) await rmdir(at).catch(() => undefined);
    }
}

/** Makes a folder of ours in the project, and those above it. One that is there already is as good. */
export async function makeProjectFolder(root: string, relative: string, o: { caseRule?: CaseRule } = {}): Promise<Result<null>> {
    const found = await resolveProjectPath(root, relative, o);
    if (!found.ok) return found;
    if (found.value.throughLink) return refused('PATH_REFUSED', 'LINK');
    if (found.value.kind === 'FILE') return refused('PATH_REFUSED', 'NOT_A_FOLDER');
    try {
        return await makeFolders(found.value.absolute, found.value.root, []);
    } catch (err) {
        return refused('TOOL_ERROR', errorCode(err));
    }
}

/** Takes away one file of ours, while it still is what we wrote (`expected`). Another content is STATE_CHANGED, and it stays. */
export async function removeProjectFile(root: string, relative: string, expected: Sha256, o: { caseRule?: CaseRule } = {}): Promise<Result<null>> {
    const target = await writablePlace(root, relative, o);
    if (!target.ok) return target;
    const now = await hashThere(root, relative, target.value, o);
    if (!now.ok) return now;
    if (now.value === null) return { ok: true, value: null };
    if (now.value !== expected) return refused('STATE_CHANGED', 'FILE');
    const locked = await readOnly(target.value);
    if (locked) return { ok: false, error: locked };
    try {
        await unlink(target.value.absolute);
        return { ok: true, value: null };
    } catch (err) {
        return isMissing(err) ? { ok: true, value: null } : refused('TOOL_ERROR', errorCode(err));
    }
}

/** The place of a write: resolved, a file or nothing, and no link on the way. */
async function writablePlace(root: string, relative: string, o: { caseRule?: CaseRule }): Promise<Result<ResolvedPath>> {
    const found = await resolveProjectPath(root, relative, o);
    if (!found.ok) return found;
    if (found.value.throughLink) return refused('PATH_REFUSED', 'LINK');
    if (found.value.kind === 'FOLDER') return refused('PATH_REFUSED', 'NOT_A_FILE');
    return found;
}

const readOnly = async (at: ResolvedPath): Promise<AdapterError | null> => {
    const why = at.kind === 'FILE' ? await readOnlyReason(at.root, at.absolute) : null;
    return why && adapterError('PATH_REFUSED', why);
};

/** The hash of what is there now, or null for nothing. A file past every bound of ours is not read. */
const COMPARED_MAX_BYTES = 256 * 1_024 * 1_024;
async function hashThere(root: string, relative: string, at: ResolvedPath, o: { caseRule?: CaseRule }): Promise<Result<Sha256 | null>> {
    if (at.kind === 'MISSING') return { ok: true, value: null };
    const read = await readProjectFile(root, relative, { maxBytes: COMPARED_MAX_BYTES, caseRule: o.caseRule });
    return read.ok ? { ok: true, value: read.value.sha256 } : read;
}

/** Makes a folder and those above it, one at a time, and looks at each after it is made. `made` takes the new ones. */
async function makeFolders(folder: string, root: string, made: string[]): Promise<Result<null>> {
    const parts = path.relative(root, folder).split(path.sep).filter(Boolean);
    let at = root;
    for (const part of parts) {
        at = path.join(at, part);
        try {
            await mkdir(at);
            made.push(at);
        } catch (err) {
            if (errorCode(err) !== 'EEXIST') throw err;
        }
        const there = await look(at);
        if (!there || there.isSymbolicLink() || !there.isDirectory()) return refused('PATH_REFUSED', 'LINK');
    }
    return { ok: true, value: null };
}

/** Gives a new file its name, unless something has it. A disk without hard links is asked, and then renamed on. */
async function giveName(temporary: string, target: string): Promise<AdapterError | null> {
    try {
        await link(temporary, target);
        return null;
    } catch (err) {
        if (errorCode(err) === 'EEXIST') return adapterError('STATE_CHANGED', 'FILE');
        if (await look(target)) return adapterError('STATE_CHANGED', 'FILE');
        await rename(temporary, target);
        return null;
    }
}
