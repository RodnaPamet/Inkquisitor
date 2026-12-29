/**
 * THE FOLDER OF AN ENGINE PROJECT, AS THE AUTHOR TYPED IT (Phase 13.2). A path is not prose: the sanitiser of the
 * author's text would change it (`R&D`, a `<` in a name), so it has a rule of its own. Text only: nothing here asks the
 * disk. The web server cannot see the project; the tool host looks, and keys the folder again by where it really leads.
 *
 * Pure and client-safe.
 */
import { ROOT_PATH_MAX_CHARS } from './run-vocabulary';

/**
 * `OWN_FOLDER` is the server's to find: the path leads into this app's own files, or holds them. `IN_A_PROJECT` too: a
 * folder for copies that lies in a linked project (13.3).
 */
export type RootPathProblem = 'OWN_FOLDER' | 'IN_A_PROJECT' | 'EMPTY' | 'TOO_LONG' | 'NOT_ABSOLUTE' | 'NETWORK_PATH' | 'CONTROL_CHARACTER' | 'DOT_SEGMENT' | 'WHOLE_DISK';

const DRIVE = /^[A-Za-z]:[\\/]/;
// C0, DEL and C1: a newline in a path would end the line it is shown on. Direction marks are drawn as codes by the page.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** The parts of a path between its separators, the drive or the leading slash left out. */
const partsOf = (text: string, windows: boolean): string[] => (windows ? text.slice(3) : text.slice(1)).split(windows ? /[\\/]+/ : /\/+/).filter((p) => p !== '');

/** A full path on this computer, tidied (one separator between parts, none at the end), or why it is not one. */
export function cleanRootPath(typed: string): { ok: true; path: string } | { ok: false; problem: RootPathProblem } {
    if (typed.length > ROOT_PATH_MAX_CHARS) return { ok: false, problem: 'TOO_LONG' };
    if (CONTROL.test(typed)) return { ok: false, problem: 'CONTROL_CHARACTER' };
    const text = typed.trim();
    if (text === '') return { ok: false, problem: 'EMPTY' };
    if (/^(?:\\\\|\/\/)/.test(text)) return { ok: false, problem: 'NETWORK_PATH' };
    const windows = DRIVE.test(text);
    if (!windows && !text.startsWith('/')) return { ok: false, problem: 'NOT_ABSOLUTE' };
    const parts = partsOf(text, windows);
    if (parts.length === 0) return { ok: false, problem: 'WHOLE_DISK' };
    if (parts.some((p) => p === '.' || p === '..')) return { ok: false, problem: 'DOT_SEGMENT' };
    return { ok: true, path: windows ? `${text[0].toUpperCase()}:\\${parts.join('\\')}` : `/${parts.join('/')}` };
}

/** Our own folder in the one the author chose for copies (13.3): what the app may remove, and nothing else there. */
export const CHOSEN_CHECKPOINTS = 'Inkquisitor checkpoints';
export const chosenCheckpointsIn = (cleaned: string): string => `${cleaned}${DRIVE.test(cleaned) ? '\\' : '/'}${CHOSEN_CHECKPOINTS}`;

/**
 * The text a folder is keyed by, so that two spellings of one folder meet: composed characters, and on Windows no
 * difference between capitals and small letters. A Mac's disk usually makes none either, which text cannot tell; the
 * host's key, from the folder itself, does.
 */
export function rootKeyText(path: string): string {
    const composed = path.normalize('NFC');
    return DRIVE.test(composed) ? composed.replace(/\\/g, '/').toLowerCase() : composed;
}

/** Whether one of two folders is the other, or lies in it, as text. */
export function pathsOverlap(a: string, b: string): boolean {
    const [x, y] = [`${rootKeyText(a)}/`, `${rootKeyText(b)}/`];
    return x.startsWith(y) || y.startsWith(x);
}
