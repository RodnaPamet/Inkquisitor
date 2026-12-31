/**
 * A FILE NAME WINDOWS KEEPS FOR A DEVICE (12.9; owner, 2026-12-30: "say it on the page"). A quest's file is
 * `quests/<slug>.ink`, and a slug is the author's (derived from the quest's name, or chosen), so a quest called "Con" gives
 * `quests/con.ink`: a zip that holds it unpacks on Linux and macOS, and Windows cannot make or open that file. The file
 * keeps its name; the Exports page says which quest it is and that another address for it fixes the next export.
 *
 * Microsoft, "Naming Files, Paths, and Namespaces" (learn.microsoft.com/windows/win32/fileio/naming-a-file, read
 * 2026-12-30): "Do not use the following reserved names for the name of a file: CON, PRN, AUX, NUL, COM1, COM2, COM3,
 * COM4, COM5, COM6, COM7, COM8, COM9, COM¹, COM², COM³, LPT1, LPT2, LPT3, LPT4, LPT5, LPT6, LPT7, LPT8, LPT9, LPT¹, LPT²,
 * and LPT³. Also avoid these names followed immediately by an extension; for example, NUL.txt and NUL.tar.gz are both
 * equivalent to NUL." and "Windows recognizes the 8-bit ISO/IEC 8859-1 superscript digits ¹, ², and ³ as digits and
 * treats them as valid parts of COM# and LPT# device names, making them reserved in every directory." Names are compared
 * without case ("Do not assume case sensitivity"). COM0 and LPT0 are NOT on the list, so they are not here.
 *
 * So the rule is: the part of a file's name before its FIRST period, without case, is one of those 28. A slug is lower case
 * letters, digits and hyphens (`SLUG_PATTERN`), so of the 28 only the 22 without a superscript can be a slug today; the
 * superscripts are kept so that the rule stays Windows' own if the slug ever widens. Pure, client-safe.
 */

const DEVICES = ['CON', 'PRN', 'AUX', 'NUL'];
const NUMBERED = ['COM', 'LPT'].flatMap((port) => ['1', '2', '3', '4', '5', '6', '7', '8', '9', '\u00b9', '\u00b2', '\u00b3'].map((digit) => `${port}${digit}`));

/** The names Windows keeps for a device, in capitals (28). */
export const WINDOWS_RESERVED_NAMES: ReadonlySet<string> = new Set([...DEVICES, ...NUMBERED]);

/**
 * At most how many quests of one game can have such a file: slugs are unique in a game and lower case, and 22 of the
 * names can be one (the CHECK on `Export.windowsReservedQuestIds` says the same number).
 */
export const WINDOWS_RESERVED_SLUGS_MAX = 22;

/** Is this one file name (no folder) one Windows keeps for a device, with or without extensions? */
export function isWindowsReservedFileName(fileName: string): boolean {
    const dot = fileName.indexOf('.');
    const base = dot === -1 ? fileName : fileName.slice(0, dot);
    // Only ASCII letters are folded: every reserved name is ASCII letters and a digit, so no other character can be one.
    return WINDOWS_RESERVED_NAMES.has(base.replace(/[a-z]/g, (c) => c.toUpperCase()));
}
