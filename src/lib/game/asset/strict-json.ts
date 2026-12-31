/**
 * JSON WITH ONE READING (Phase 14.1). `JSON.parse` takes a key that stands twice and keeps the last; the parsers in the
 * engines may keep the first, so that two readers of one file would see two files. It also makes infinity of `1e999`. A model
 * from outside is read here instead: one pass over the text before the parse, and one over the values after it.
 *
 * LINEAR in the text, and never recursive over it: brackets are counted, not followed. What it answers is a code, never a
 * word of the file. Pure.
 */
export type StrictJsonProblem = 'JSON_NOT_STRICT' | 'NESTED_TOO_DEEP';

/** Deeper than any member of glTF 2.0 goes, with room for what an exporter puts in `extras`. */
export const JSON_DEPTH_MAX = 64;

const QUOTE = 34, BACKSLASH = 92, OPEN_OBJECT = 123, CLOSE_OBJECT = 125, OPEN_LIST = 91, CLOSE_LIST = 93, COLON = 58;

/** The end of the string that begins at `at`: the place of its closing quote, or -1. */
function stringEnd(text: string, at: number): number {
    for (let end = text.indexOf('"', at + 1); end !== -1; end = text.indexOf('"', end + 1)) {
        let slashes = 0;
        while (text.charCodeAt(end - 1 - slashes) === BACKSLASH) slashes++;
        if (slashes % 2 === 0) return end;
    }
    return -1;
}

const nextMark = (text: string, at: number): number => {
    let i = at;
    while (i < text.length && text.charCodeAt(i) <= 32) i++;
    return i;
};

function shapeProblem(text: string): StrictJsonProblem | null {
    /** The keys of each object that is open; null for a list. */
    const open: Array<Set<string> | null> = [];
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c === OPEN_OBJECT || c === OPEN_LIST) {
            if (open.length === JSON_DEPTH_MAX) return 'NESTED_TOO_DEEP';
            open.push(c === OPEN_OBJECT ? new Set() : null);
        } else if (c === CLOSE_OBJECT || c === CLOSE_LIST) {
            open.pop();
        } else if (c === QUOTE) {
            const end = stringEnd(text, i);
            if (end === -1) return 'JSON_NOT_STRICT';
            const keys = open.at(-1);
            if (keys && text.charCodeAt(nextMark(text, end + 1)) === COLON) {
                let key: unknown;
                try {
                    key = JSON.parse(text.slice(i, end + 1));
                } catch {
                    return 'JSON_NOT_STRICT';
                }
                if (keys.has(key as string)) return 'JSON_NOT_STRICT';
                keys.add(key as string);
            }
            i = end;
        }
    }
    return null;
}

const finite = (value: unknown): boolean => {
    if (typeof value === 'number') return Number.isFinite(value);
    if (value === null || typeof value !== 'object') return true;
    return Array.isArray(value) ? value.every(finite) : Object.values(value).every(finite);
};

export function parseStrictJson(bytes: Uint8Array): { ok: true; value: unknown } | { ok: false; problem: StrictJsonProblem } {
    try {
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
        const problem = shapeProblem(text);
        if (problem) return { ok: false, problem };
        const value: unknown = JSON.parse(text);
        // As deep as `JSON_DEPTH_MAX` by now, so this may call itself.
        return finite(value) ? { ok: true, value } : { ok: false, problem: 'JSON_NOT_STRICT' };
    } catch {
        return { ok: false, problem: 'JSON_NOT_STRICT' };
    }
}
