/**
 * WHAT A PATH INSIDE A PROJECT MAY LOOK LIKE (Phase 13.1, D77): the part of the path rules that needs no disk, so the
 * catalogue's argument schemas, the contract's answers and `paths.ts` share one reading. A path here is relative, with
 * `/` between its parts, and names the same file on every system: what Windows reads as something else (a drive, a
 * network share, a device, a stream, a name whose last dot or space it drops) is refused on every system, because a
 * project moves between them.
 *
 * A path that passes says nothing about links or about where it really leads: that is `resolveProjectPath`.
 */

/** The longest path a plan may name, counted from the project folder. */
export const PROJECT_PATH_MAX_CHARS = 512;

/** Why a text is no project path. A code, never the path: a path is the author's and stays out of errors and logs. */
export type PathProblem = 'NOT_TEXT' | 'EMPTY' | 'TOO_LONG' | 'CONTROL_CHARACTER' | 'BACKSLASH' | 'ABSOLUTE' | 'FORBIDDEN_CHARACTER' | 'EMPTY_PART' | 'DOT_PART' | 'ENDS_IN_DOT_OR_SPACE' | 'DEVICE_NAME';

/** The names Windows gives to devices, with any ending: `nul`, `NUL.txt`, `com1 .png`. The raised digits count as digits there. */
const DEVICE_NAME = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9\u00b9\u00b2\u00b3])$/i;

const isControl = (text: string): boolean => {
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x20 || c === 0x7f) return true;
    }
    return false;
};

/** What is wrong with `text` as a path inside a project, or null. */
export function projectPathProblem(text: unknown): PathProblem | null {
    if (typeof text !== 'string') return 'NOT_TEXT';
    if (text === '') return 'EMPTY';
    if (text.length > PROJECT_PATH_MAX_CHARS) return 'TOO_LONG';
    if (isControl(text)) return 'CONTROL_CHARACTER';
    if (text.includes('\\')) return 'BACKSLASH'; // `..\x`, `\\server\share`
    if (text.startsWith('/')) return 'ABSOLUTE'; // `/x`, `//server/share`
    if (/^[a-z]:/i.test(text)) return 'ABSOLUTE'; // `C:/x`, and `C:x`, which is relative to that drive's own folder
    if (/[<>:"|?*]/.test(text)) return 'FORBIDDEN_CHARACTER'; // `:` is also a stream of a file, and a web address
    for (const part of text.split('/')) {
        if (part === '') return 'EMPTY_PART';
        if (part === '.' || part === '..') return 'DOT_PART';
        if (/[. ]$/.test(part)) return 'ENDS_IN_DOT_OR_SPACE'; // Windows drops them: `secret.txt.` is `secret.txt`
        if (DEVICE_NAME.test(part.split('.')[0].trimEnd())) return 'DEVICE_NAME';
    }
    return null;
}

/** The last part's ending in small letters, dot included, or the empty text. A name that only starts with a dot has none. */
export function extensionOf(path: string): string {
    const name = path.slice(path.lastIndexOf('/') + 1);
    const dot = name.lastIndexOf('.');
    return dot <= 0 ? '' : name.slice(dot).toLowerCase();
}
