/**
 * THE ONE PLACE THAT STARTS GIT (Phase 13.6, D77). A repository's own settings and attributes can name programs, and
 * ordinary commands run them: `git status`, `git diff`, `git add` and `git ls-files -m` each ran a planted filter in our
 * trial (`tests/unit/tools/vcs/git-trial.test.ts`, which every machine that runs the tests runs again). So Git is asked
 * only what `ASKS` holds, word for word. Nothing takes a word from anybody else: an object is named by its hex id and the
 * one ref of ours by an id of ours, and a path is never an argument.
 *
 * WHAT IS NOT ON THE LIST, though the plan had it:
 *   `diff-files`   runs a planted clean filter on a file whose time is not older than the index's (seen on Git 2.43, 2.56
 *                  and 2.98), and starts `git status` in a submodule. What changed is worked out from our manifest anyway.
 *   `hash-object`  is safe with `--no-filters`, but the id of a blob is a hash we can make ourselves (`objects.ts`).
 *
 * THE PIN. `update-ref` writes `refs/inkquisitor/pin/<checkpointId>` and nothing else, so that a commit a checkpoint leans
 * on is not cleaned away. It is asked for by the checkpoint store alone. Since Git 2.54 a hook can be named in the
 * settings themselves (`hook.<name>.command`), and an empty hooks folder does not stop it: it ran in our trial. So a
 * repository that has one gets no pin (HOOKS_IN_SETTINGS), and the store copies the files instead.
 *
 * ALWAYS: no file watcher, a hooks folder of ours that is empty, no lock taken, nothing fetched, no replaced object, no
 * question asked, a clean environment, input closed, a time limit and a bound on what is read (`startHelper`).
 *
 * A FOLDER ANOTHER USER OWNS is refused by Git itself (OTHER_OWNER). We say so, and never add an exception. One the
 * author made in their own Git settings is theirs, and Git keeps to it.
 *
 * What Git prints is untrusted, and its settings may hold a password in an address: of those only the names and the few
 * values of `READ_SETTINGS` are kept. Node only, in the tool host only.
 */
import { realpathSync, statSync } from 'node:fs';
import { mkdtemp, readdir, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { hostPlatform, type HostPlatform } from '../host/processes';
import { LaunchRefusedError, startHelper, type HelperProfile } from '../launch';
import { blobId, parsePointer, POINTER_MAX_BYTES } from './objects';

// ─── The program ───────────────────────────────────────────────────

/** Where Git is, on each system: whole paths of ours, never the search path. The first that is there is used. */
export function gitPlaces(platform: HostPlatform = hostPlatform(), from: Readonly<Record<string, string | undefined>> = process.env): string[] {
    if (platform === 'linux') return ['/usr/bin/git', '/usr/local/bin/git', '/bin/git'];
    // `/usr/bin/git` on macOS is a stand-in that offers to install the developer tools: a window nobody asked for.
    if (platform === 'darwin') return ['/opt/homebrew/bin/git', '/usr/local/bin/git', '/Library/Developer/CommandLineTools/usr/bin/git', '/Applications/Xcode.app/Contents/Developer/usr/bin/git'];
    const programs = [from.ProgramFiles ?? 'C:\\Program Files', from.LOCALAPPDATA ? path.win32.join(from.LOCALAPPDATA, 'Programs') : null];
    return programs.flatMap((p) => (p ? [path.win32.join(p, 'Git', 'cmd', 'git.exe')] : []));
}

export function findGit(places: readonly string[] = gitPlaces()): string | null {
    for (const p of places) {
        try {
            if (statSync(p).isFile()) return p;
        } catch {
            // Not there.
        }
    }
    return null;
}

// ─── The list ──────────────────────────────────────────────────────

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
export const isObjectId = (id: string): boolean => OBJECT_ID.test(id);
/** An id of ours: a letter or a digit first, so no ref of it is hidden, a lock or two dots. */
const CHECKPOINT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
export const PIN_REFS = 'refs/inkquisitor/pin/';

const objectId = (id: string): string => {
    if (!isObjectId(id)) throw new Error('not an object id');
    return id;
};
const pinRef = (checkpointId: string): string => {
    if (!CHECKPOINT_ID.test(checkpointId)) throw new Error('not a checkpoint id');
    return `${PIN_REFS}${checkpointId}`;
};

/** Every question Git is asked, whole. A new one is a reviewed line here, and a case in the trial. */
export const ASKS = {
    settings: () => ['config', '--list', '-z'],
    place: () => ['rev-parse', '--show-object-format', '--absolute-git-dir', '--git-common-dir', '--show-toplevel'],
    commit: () => ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'],
    branch: () => ['symbolic-ref', '--quiet', 'HEAD'],
    index: () => ['ls-files', '-s', '-v', '-z'],
    others: () => ['ls-files', '--others', '--exclude-standard', '-z'],
    tree: (commit: string) => ['ls-tree', '-r', '-z', objectId(commit)],
    blob: (id: string) => ['cat-file', 'blob', objectId(id)],
    pinned: (checkpointId: string) => ['rev-parse', '--verify', '--quiet', `${pinRef(checkpointId)}^{commit}`],
    pin: (checkpointId: string, commit: string) => ['update-ref', pinRef(checkpointId), objectId(commit)],
    unpin: (checkpointId: string) => ['update-ref', '-d', pinRef(checkpointId)],
} as const;
type Ask = keyof typeof ASKS;

/** Set for every start of Git. */
export const GIT_ENVIRONMENT: Readonly<Record<string, string>> = {
    GIT_OPTIONAL_LOCKS: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: 'none',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_TERMINAL_PROMPT: '0',
    // Its messages are matched below.
    LC_ALL: 'C',
};
const before = (noHooks: string): string[] => ['-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${noHooks}`, '-c', 'core.untrackedCache=false'];

const MEMORY_MAX_BYTES = 1_024 ** 3;
const TIME_MAX_MS = 2 * 60_000;
/** A list of files: about 100 bytes for each, and a project may have hundreds of thousands. */
const LIST_MAX_BYTES = 128 * 1_024 * 1_024;
/** The largest file that is read back out of Git. A bigger one is copied by the checkpoint like any other. */
export const BLOB_MAX_BYTES = 64 * 1_024 * 1_024;
const OUTPUT_MAX_BYTES: Readonly<Partial<Record<Ask, number>>> = { index: LIST_MAX_BYTES, others: LIST_MAX_BYTES, tree: LIST_MAX_BYTES, blob: BLOB_MAX_BYTES, settings: 4 * 1_024 * 1_024 };

// ─── The answers ───────────────────────────────────────────────────

export const GIT_FAILURES = ['NO_GIT', 'OTHER_OWNER', 'NOT_ON_THIS_COMPUTER', 'ELSEWHERE', 'TOO_MUCH', 'TOO_LONG', 'HOOKS_IN_SETTINGS', 'STOPPED', 'UNREADABLE'] as const;
export type GitFailure = (typeof GIT_FAILURES)[number];
export type GitAnswer<T> = { ok: true; value: T } | { ok: false; why: GitFailure };
const no = (why: GitFailure): { ok: false; why: GitFailure } => ({ ok: false, why });

/** The values we need; of every other setting only its name is kept. Git writes a name in small letters. */
const READ_SETTINGS = ['core.filemode', 'core.symlinks', 'lfs.storage'] as const;
export interface GitSettings {
    readonly names: ReadonlySet<string>;
    readonly values: Readonly<Partial<Record<(typeof READ_SETTINGS)[number], string>>>;
}

function settingsOf(said: Buffer): GitSettings {
    const names = new Set<string>();
    const values: Partial<Record<(typeof READ_SETTINGS)[number], string>> = {};
    for (const line of said.toString('utf8').split('\0')) {
        if (line === '') continue;
        const at = line.indexOf('\n');
        const name = at < 0 ? line : line.slice(0, at);
        names.add(name);
        const read = READ_SETTINGS.find((s) => s === name);
        if (read) values[read] = at < 0 ? 'true' : line.slice(at + 1);
    }
    return { names, values };
}

export interface GitPlace {
    readonly objectFormat: 'sha1' | 'sha256';
    /** Where this working folder's own state is, and where the objects are. */
    readonly gitDir: string;
    readonly commonDir: string;
    /** The working folder's top: the project is it, or lies in it. */
    readonly top: string;
}

export interface Git {
    settings(): Promise<GitAnswer<GitSettings>>;
    place(): Promise<GitAnswer<GitPlace>>;
    /** Null: there is no commit yet. */
    commit(): Promise<GitAnswer<string | null>>;
    /** Null: no branch is checked out. */
    branch(): Promise<GitAnswer<string | null>>;
    index(): Promise<GitAnswer<Buffer>>;
    others(): Promise<GitAnswer<Buffer>>;
    tree(commit: string): Promise<GitAnswer<Buffer>>;
    /** The bytes of one blob, of `BLOB_MAX_BYTES` at most, once they are what its id says. */
    blob(id: string): Promise<GitAnswer<Buffer>>;
    /** Whether a blob is a Git LFS pointer. It is read no further than a pointer goes. */
    pointer(id: string): Promise<GitAnswer<'POINTER' | 'NONE' | 'NOT_ON_THIS_COMPUTER'>>;
    /** Keeps `commit` from being cleaned away while the checkpoint stands. */
    pin(checkpointId: string, commit: string): Promise<GitAnswer<null>>;
    /** One that is not there is let go already. */
    unpin(checkpointId: string): Promise<GitAnswer<null>>;
    /** The commit a pin holds, or null. */
    pinned(checkpointId: string): Promise<GitAnswer<string | null>>;
    /** Takes our empty folder away. */
    close(): Promise<void>;
}

export interface GitAt {
    /** The project's real folder. */
    readonly root: string;
    /** A folder of our own, outside the project: the empty hooks folder is made in it. */
    readonly scratch: string;
    readonly signal: AbortSignal;
    /** For a test. In service `findGit()`. */
    readonly program?: string;
    readonly environment?: Readonly<Record<string, string | undefined>>;
}

const text = (b: Buffer): string => b.toString('utf8').replace(/\r?\n$/, '');
/** A hook that is named in the settings: `hook.<name>.command`. Any key of that part counts. */
const namesAHook = (s: GitSettings): boolean => [...s.names].some((n) => n.startsWith('hook.'));

type Run = { code: number | null; output: Buffer } | { why: GitFailure };

/** One start of Git, with nothing decided about its answer but what is the same for every question. */
async function start(o: Omit<GitAt, 'scratch'>, program: string, args: readonly string[], profile: Pick<HelperProfile, 'id' | 'outputMaxBytes'> & { environment?: Readonly<Record<string, string>>; folder?: string }): Promise<Run> {
    let run: Awaited<ReturnType<typeof startHelper>>;
    try {
        run = await startHelper(
            { id: profile.id, args, environment: { ...GIT_ENVIRONMENT, ...profile.environment }, memoryMaxBytes: MEMORY_MAX_BYTES, timeMaxMs: TIME_MAX_MS, outputMaxBytes: profile.outputMaxBytes },
            { executable: program, folder: profile.folder ?? o.root, projectRoot: o.root },
            { signal: o.signal, environment: o.environment },
        );
    } catch (err) {
        if (o.signal.aborted) return { why: 'STOPPED' };
        if (err instanceof LaunchRefusedError) return { why: 'NO_GIT' };
        throw err;
    }
    const { end, exitCode } = await run.over;
    if (end === 'TOO_MUCH_OUTPUT') return { why: 'TOO_MUCH' };
    if (end === 'TOO_LONG' || end === 'TOO_MUCH_MEMORY') return { why: 'TOO_LONG' };
    if (end === 'STOPPED') return { why: 'STOPPED' };
    if (end === 'NOT_STARTED') return { why: 'NO_GIT' };
    if (exitCode !== 0 && /dubious ownership/.test(run.said())) return { why: 'OTHER_OWNER' };
    return { code: exitCode, output: run.output() };
}

export async function openGit(at: GitAt): Promise<GitAnswer<Git>> {
    const program = at.program ?? findGit();
    if (!program) return no('NO_GIT');
    const noHooks = await mkdtemp(path.join(realpathSync(at.scratch), 'no-hooks-'));
    const ask = async (what: Ask, args: readonly string[]): Promise<Run> => {
        // Ours, and empty: something put into it since would be a hook.
        if ((await readdir(noHooks)).length > 0) return { why: 'UNREADABLE' };
        return start(at, program, [...before(noHooks), ...args], { id: `git-${what}`, outputMaxBytes: OUTPUT_MAX_BYTES[what] });
    };
    /** The answer's bytes; `otherwise` for one that Git could not give. */
    const bytes = async (what: Ask, args: readonly string[], otherwise: GitFailure = 'UNREADABLE'): Promise<GitAnswer<Buffer>> => {
        const r = await ask(what, args);
        if ('why' in r) return no(r.why);
        return r.code === 0 ? { ok: true, value: r.output } : no(otherwise);
    };
    /** One line, or null when Git says quietly that there is none. */
    const line = async (what: Ask, args: readonly string[]): Promise<GitAnswer<string | null>> => {
        const r = await ask(what, args);
        if ('why' in r) return no(r.why);
        return r.code === 0 ? { ok: true, value: text(r.output) } : r.code === 1 ? { ok: true, value: null } : no('UNREADABLE');
    };
    const id = async (what: Ask, args: readonly string[]): Promise<GitAnswer<string | null>> => {
        const r = await line(what, args);
        return r.ok && r.value !== null && !isObjectId(r.value) ? no('UNREADABLE') : r;
    };
    const git: Git = {
        async settings() {
            const r = await bytes('settings', ASKS.settings());
            return r.ok ? { ok: true, value: settingsOf(r.value) } : r;
        },
        async place() {
            const r = await bytes('place', ASKS.place());
            if (!r.ok) return r;
            const lines = text(r.value).split(/\r?\n/);
            const [objectFormat, gitDir, commonDir, top] = lines;
            // A folder with a line break in its name is not told apart from two answers.
            if (lines.length !== 4 || (objectFormat !== 'sha1' && objectFormat !== 'sha256')) return no('UNREADABLE');
            return { ok: true, value: { objectFormat, gitDir: path.resolve(at.root, gitDir), commonDir: path.resolve(at.root, commonDir), top: path.resolve(top) } };
        },
        commit: () => id('commit', ASKS.commit()),
        async branch() {
            const r = await line('branch', ASKS.branch());
            return r.ok && r.value !== null ? { ok: true, value: r.value.replace(/^refs\/heads\//, '') } : r;
        },
        index: () => bytes('index', ASKS.index()),
        others: () => bytes('others', ASKS.others()),
        // An object that is named by a commit or a tree of ours and cannot be read is one this computer does not have.
        tree: (commit) => bytes('tree', ASKS.tree(commit), 'NOT_ON_THIS_COMPUTER'),
        async blob(blob) {
            const r = await bytes('blob', ASKS.blob(blob), 'NOT_ON_THIS_COMPUTER');
            return !r.ok || blobId(blob.length === 40 ? 'sha1' : 'sha256', r.value) === blob ? r : no('UNREADABLE');
        },
        async pointer(blob) {
            const r = await start(at, program, [...before(noHooks), ...ASKS.blob(blob)], { id: 'git-pointer', outputMaxBytes: POINTER_MAX_BYTES });
            if ('why' in r) return r.why === 'TOO_MUCH' ? { ok: true, value: 'NONE' } : no(r.why);
            return { ok: true, value: r.code !== 0 ? 'NOT_ON_THIS_COMPUTER' : parsePointer(r.output) ? 'POINTER' : 'NONE' };
        },
        async pin(checkpointId, commit) {
            const settings = await git.settings();
            if (!settings.ok) return settings;
            if (namesAHook(settings.value)) return no('HOOKS_IN_SETTINGS');
            const r = await bytes('pin', ASKS.pin(checkpointId, commit), 'NOT_ON_THIS_COMPUTER');
            if (!r.ok) return r;
            const held = await git.pinned(checkpointId);
            return !held.ok ? held : held.value === commit ? { ok: true, value: null } : no('UNREADABLE');
        },
        async unpin(checkpointId) {
            const held = await git.pinned(checkpointId);
            if (!held.ok) return held;
            if (held.value === null) return { ok: true, value: null };
            const settings = await git.settings();
            if (!settings.ok) return settings;
            if (namesAHook(settings.value)) return no('HOOKS_IN_SETTINGS');
            const r = await bytes('unpin', ASKS.unpin(checkpointId));
            return r.ok ? { ok: true, value: null } : r;
        },
        pinned: (checkpointId) => id('pinned', ASKS.pinned(checkpointId)),
        // Not by force: it is empty, or it is no longer only ours.
        close: () => rmdir(noHooks).catch(() => undefined),
    };
    return { ok: true, value: git };
}

/**
 * `git lfs version`, asked in an empty folder of ours: `git-lfs` is a program of its own, and in a repository it would
 * read that repository's settings; nobody's settings are read, since an alias in them could be another program. It is looked for beside Git, where the system's search path does not lead on every
 * system. Null: it is not installed, or did not answer.
 */
export async function askLfsVersion(at: GitAt): Promise<string | null> {
    const program = at.program ?? findGit();
    if (!program) return null;
    const empty = await mkdtemp(path.join(realpathSync(at.scratch), 'lfs-'));
    try {
        const searched: Record<string, string> = hostPlatform() === 'win32' ? {} : { PATH: `${path.dirname(program)}:/usr/bin:/bin:/usr/sbin:/sbin` };
        const r = await start(at, program, [...before(empty), 'lfs', 'version'], { id: 'git-lfs-version', folder: empty, environment: { ...searched, GIT_CEILING_DIRECTORIES: path.dirname(empty), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: hostPlatform() === 'win32' ? 'NUL' : '/dev/null' } });
        return 'code' in r && r.code === 0 ? r.output.toString('utf8') : null;
    } finally {
        await rmdir(empty).catch(() => undefined);
    }
}
