/**
 * Reading the bridges' languages (Phase 10.1): Python, C# and C++, as much of each as a guard needs. A bridge is code
 * that runs inside another program (Blender, Unreal, Unity, Maya), and none of these languages has a parser in this
 * repository, so a guard reads a MASKED copy: comments blanked, and each string's contents blanked with its quotes kept,
 * at the same offsets as the source. A rule over the masked text never matches a word in a comment or a string, and
 * still sees that an argument IS a string.
 *
 * What this does not read, on purpose (owner decision 14: the guards defend against honest mistakes): the expression
 * inside an f-string or a `$"…"` hole, and a name built at run time.
 */

export interface MaskedSource {
    /** The source with comments blanked and string contents blanked (quotes kept), every offset and line kept. */
    readonly code: string;
    /** Each string literal's contents, by the offset of its first character (its prefix, or its opening quote). */
    readonly strings: ReadonlyMap<number, string>;
}

const blank = (text: string): string => text.replace(/[^\n]/g, ' ');

/** A literal's form: where its contents start and end, given the offset of its first character, or null where none starts. */
type LiteralAt = (source: string, at: number) => { open: number; close: number; end: number } | null;

function mask(source: string, commentAt: (s: string, at: number) => number | null, literalAt: LiteralAt): MaskedSource {
    let code = '';
    const strings = new Map<number, string>();
    for (let i = 0; i < source.length; ) {
        const commentEnd = commentAt(source, i);
        if (commentEnd !== null) {
            code += blank(source.slice(i, commentEnd));
            i = commentEnd;
            continue;
        }
        // a literal's prefix is part of it only where a word does not run into it (`xf"…"` is no f-string)
        const literal = i > 0 && /\w/.test(source[i - 1]) && /\w/.test(source[i]) ? null : literalAt(source, i);
        if (literal !== null) {
            const contents = source.slice(literal.open, literal.close);
            strings.set(i, contents);
            code += source.slice(i, literal.open) + blank(contents) + source.slice(literal.close, literal.end);
            i = literal.end;
            continue;
        }
        code += source[i];
        i += 1;
    }
    return { code, strings };
}

/** The end of a literal opened at `open`: the first `quote` no escape covers (`\` skips one character when `escapes`), or the end of the line or file. */
function closeOf(source: string, open: number, quote: string, escapes: boolean, multiline: boolean): { close: number; end: number } {
    for (let i = open; i < source.length; i++) {
        if (escapes && source[i] === '\\') {
            i += 1;
            continue;
        }
        if (!multiline && source[i] === '\n') return { close: i, end: i };
        if (source.startsWith(quote, i)) return { close: i, end: i + quote.length };
    }
    return { close: source.length, end: source.length };
}

const lineEnd = (source: string, at: number): number => {
    const end = source.indexOf('\n', at);
    return end === -1 ? source.length : end;
};

/** Python: `#` comments; every string prefix, single, double and triple quoted. A raw string's backslash still covers its quote. */
export function maskPython(source: string): MaskedSource {
    const prefix = /(?:[rbfutRBFUT]{0,2})("""|'''|"|')/y;
    return mask(
        source,
        (s, at) => (s[at] === '#' ? lineEnd(s, at) : null),
        (s, at) => {
            prefix.lastIndex = at;
            const m = prefix.exec(s);
            if (m === null) return null;
            const open = at + m[0].length;
            return { open, ...closeOf(s, open, m[1], true, m[1].length === 3) };
        },
    );
}

/** C# and C++: `//` and `/* *\/` comments; ordinary, character, verbatim (`@"…"`), interpolated (`$"…"`), raw (`"""…"""`, `R"x(…)x"`) literals. */
export function maskCLike(source: string): MaskedSource {
    const rawCpp = /(?:u8|[uUL])?R"([^\s()\\]{0,16})\(/y;
    const rawSharp = /\$*("{3,})/y;
    const verbatim = /(?:@\$?|\$@)"/y;
    const plain = /(?:u8|[uUL$])?(["'])/y;
    return mask(
        source,
        (s, at) => {
            if (s.startsWith('//', at)) return lineEnd(s, at);
            if (!s.startsWith('/*', at)) return null;
            const end = s.indexOf('*/', at + 2);
            return end === -1 ? s.length : end + 2;
        },
        (s, at) => {
            const read = (p: RegExp) => {
                p.lastIndex = at;
                return p.exec(s);
            };
            const cpp = read(rawCpp);
            if (cpp !== null) return { open: at + cpp[0].length, ...closeOf(s, at + cpp[0].length, `)${cpp[1]}"`, false, true) };
            const sharp = read(rawSharp);
            if (sharp !== null) return { open: at + sharp[0].length, ...closeOf(s, at + sharp[0].length, sharp[1], false, true) };
            const v = read(verbatim);
            if (v !== null) {
                // `""` inside a verbatim string is a quote, not its end
                const open = at + v[0].length;
                let end = s.indexOf('"', open);
                while (end !== -1 && s[end + 1] === '"') end = s.indexOf('"', end + 2);
                return end === -1 ? { open, close: s.length, end: s.length } : { open, close: end, end: end + 1 };
            }
            const p = read(plain);
            if (p === null) return null;
            // C++'s digit separator (`1'000'000`) is no character literal
            if (p[0] === "'" && /[0-9a-fA-F]/.test(s[at - 1] ?? '') && /[0-9a-fA-F]/.test(s[at + 1] ?? '')) return null;
            const open = at + p[0].length;
            return { open, ...closeOf(s, open, p[1], true, false) };
        },
    );
}

/** The arguments of a call in masked code, given the offset of its `(`: each trimmed, split at its top-level commas. */
export function argumentsAt(code: string, paren: number): string[] {
    const out: string[] = [];
    let depth = 0;
    let from = paren + 1;
    for (let i = paren; i < code.length; i++) {
        const c = code[i];
        if ('([{'.includes(c)) depth += 1;
        else if (')]}'.includes(c)) {
            depth -= 1;
            if (depth === 0) {
                out.push(code.slice(from, i).trim());
                break;
            }
        } else if (c === ',' && depth === 1) {
            out.push(code.slice(from, i).trim());
            from = i + 1;
        }
    }
    return out.filter((a) => a !== '');
}

/** The 1-based line of an offset. */
export const lineOf = (source: string, at: number): number => source.slice(0, at).split('\n').length;

export interface PythonImport {
    /** The dotted module, without its leading dots (`''` for `from . import x`). */
    readonly module: string;
    /** The leading dots of a relative import, 0 for an absolute one. */
    readonly level: number;
    /** The names a `from … import a, b as c` takes, empty for a plain import. */
    readonly names: readonly string[];
    readonly line: number;
}

/** Every module a Python source imports: `import a.b, c`, `from x import (…)`, and `import_module("a")` / `__import__("a")`. */
export function pythonImports(source: string): PythonImport[] {
    const { code, strings } = maskPython(source);
    const out: PythonImport[] = [];
    const joined = code.replace(/\\\n/g, '  '); // a continued line, at the same offsets
    for (const m of joined.matchAll(/(?:^|[;:])[ \t]*import[ \t]+([\w., \t]+)/gm)) {
        for (const part of m[1].split(',')) {
            const imported = part.trim().split(/\s+/)[0];
            if (imported !== '') out.push({ module: imported, level: 0, names: [], line: lineOf(source, m.index + m[0].indexOf('import')) });
        }
    }
    for (const m of joined.matchAll(/(?:^|[;:])[ \t]*from[ \t]+(\.*)[ \t]*([\w.]*)[ \t]+import[ \t]*(\([^)]*\)|[^\n;]*)/gm)) {
        const names = m[3].replace(/[()]/g, ' ').split(',').map((n) => n.trim().split(/\s+/)[0]).filter((n) => n !== '');
        out.push({ module: m[2], level: m[1].length, names, line: lineOf(source, m.index + m[0].indexOf('from')) });
    }
    for (const m of joined.matchAll(/\b(?:import_module|__import__)\s*\(\s*/g)) {
        const name = strings.get(m.index + m[0].length);
        if (name === undefined) continue;
        const dots = /^\.*/.exec(name)![0].length;
        out.push({ module: name.slice(dots), level: dots, names: [], line: lineOf(source, m.index) });
    }
    return out;
}
