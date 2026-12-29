/**
 * THE WORDS OF A FOUND PROGRAM (Phase 13.4, D77, D79), mirrored from the CHECKs of migration 20261230110000. Client-safe:
 * no Node built-in, no database.
 *
 * A PROGRAM IS LOOKED FOR IN THIS ORDER (`FOUND_BY`), and the first way that leads to a file is the one that is said.
 * "Not found" is never "not installed": it says where we looked, and we do not look everywhere.
 */
import type { Tool } from './contract';

export const FOUND_BY = ['AUTHOR', 'VENDOR', 'FILE', 'REGISTRY', 'FOLDER', 'PATH'] as const;
export type FoundBy = (typeof FOUND_BY)[number];

export const LOOK_STATUSES = ['QUEUED', 'RUNNING', 'DONE', 'FAILED'] as const;
export type LookStatus = (typeof LOOK_STATUSES)[number];
/** A look that was asked for and has not said anything for this long is taken for lost, and the next one is sent. */
export const LOOK_STALE_MS = 10 * 60_000;
/** A whole look starts no more programs after this. What the files say is still read. */
export const LOOK_ASKS_MAX_MS = 3 * 60_000;

/** Why a file that was named, or known, is not used as it stands. On the row, as `lastErrorCode`. */
export const FIND_PROBLEMS = [
    /** No such file there now. */
    'NOT_THERE',
    /** A file, but not that program: its name or its place is another's. */
    'NOT_THAT_PROGRAM',
    /** It lies in a linked project's folder, which may bring anything. */
    'INSIDE_A_PROJECT',
    /** Not started to ask its version: nobody knows who made it. */
    'NOT_SIGNED',
    /** Its signature does not fit the file. Never started, whoever chose it. */
    'SIGNATURE_BROKEN',
    /** Started, and it did not say its version in time. */
    'NO_ANSWER',
    /** It leads to a file another row stands for. */
    'SAME_FILE',
] as const;
export type FindProblem = (typeof FIND_PROBLEMS)[number];

/** What a look could not read. It went on with the next place each time. */
export const LOOK_NOTES = [
    /** Unity's own program answered something that is no list. */
    'UNITY_LIST_UNREADABLE',
    /** It was there, and was not started: it is not signed by Unity. */
    'UNITY_LIST_NOT_ASKED',
    /** It was started and did not answer in time. */
    'UNITY_LIST_NO_ANSWER',
    'UNITY_FILE_UNREADABLE',
    'UNREAL_FILE_UNREADABLE',
    /** One of the places of this tool could not be looked at. */
    'BLENDER_PLACE_FAILED',
    'MAYA_PLACE_FAILED',
    'UNITY_PLACE_FAILED',
    'UNREAL_PLACE_FAILED',
    /** More were found than are kept. */
    'BLENDER_CUT',
    'MAYA_CUT',
    'UNITY_CUT',
    'UNREAL_CUT',
] as const;
export type LookNote = (typeof LOOK_NOTES)[number];
export const isLookNote = (text: string): text is LookNote => (LOOK_NOTES as readonly string[]).includes(text);

/** The most programs one tool is shown as. */
export const FOUND_PER_TOOL_MAX = 20;

/** Stored where nothing says the version. Shown as "not checked". */
export const UNKNOWN_VERSION = 'unknown';
const VERSION = /^\d[0-9A-Za-z.+-]{0,39}$/;
/** A version as a file or a program gave it, or null: that text is untrusted. */
export const cleanVersion = (said: unknown): string | null => (typeof said === 'string' && VERSION.test(said.trim()) ? said.trim() : null);

/** The maker's own page: the only address the Tools page leads to. */
export const MAKERS_PAGE: Readonly<Record<Tool, { maker: string; url: string }>> = {
    BLENDER: { maker: 'Blender Foundation', url: 'https://www.blender.org/download/lts/' },
    MAYA: { maker: 'Autodesk', url: 'https://www.autodesk.com/products/maya/overview' },
    UNITY: { maker: 'Unity', url: 'https://unity.com/' },
    UNREAL: { maker: 'Epic Games', url: 'https://www.unrealengine.com/' },
};

/** The program inside a Mac's application, as the system names its files. */
const INSIDE_THE_APP: Readonly<Record<Tool, string>> = { BLENDER: 'MacOS/Blender', MAYA: 'bin/maya', UNITY: 'MacOS/Unity', UNREAL: 'MacOS/UnrealEditor' };

/**
 * What the author named, as the program itself. A Mac shows an application as one thing, so its path ends in `.app`; and
 * Windows opens a `.blend` file with `blender-launcher.exe`, which only starts the program beside it.
 */
export function programOfChoice(tool: Tool, path: string): string {
    if (/^\/.*\.app$/i.test(path)) return `${path}/Contents/${INSIDE_THE_APP[tool]}`;
    return tool === 'BLENDER' ? path.replace(/\\blender-launcher\.exe$/i, '\\blender.exe') : path;
}
