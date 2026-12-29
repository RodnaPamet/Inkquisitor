/**
 * A TOOL'S TEXT, AND A PATH, AS THE PAGE DRAWS THEM (Phase 13.2, D77). An object's name or a file's can hold characters
 * that turn the line around, so that `gnp.exe` reads `exe.png`, or that nobody sees at all. The author says yes to what
 * they read, so each of those is drawn as its code. A joiner stays as it is: scripts and emoji need it.
 *
 * Pure and client-safe. The file itself holds none of them: they are written as escapes.
 */
const CODED = new RegExp('[\\u0000-\\u0008\\u000B-\\u001F\\u007F-\\u009F\\u00AD\\u061C\\u180E\\u200B\\u200E\\u200F\\u2028-\\u202E\\u2060-\\u2064\\u2066-\\u206F\\uFEFF\\uFFF9-\\uFFFB]|[\\u{E0000}-\\u{E007F}]', 'gu');

export const shownText = (text: string): string => text.replace(CODED, (c) => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`);
