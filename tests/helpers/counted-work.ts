/**
 * COUNTED WORK, for a test that must show a reader is linear without timing it (CLAUDE.md, Testing: "count the work,
 * never time it"; the review of 2026-12-22, interview-3).
 *
 * `countWork(fn)` runs `fn` and returns the work it did, in steps:
 *
 *   - every regular-expression search `fn` makes (each `exec`, so every `test`, `match`, `matchAll`, `replace`,
 *     `search` and `split` over a pattern) is counted by a small BACKTRACKING engine (`compile` / `run` below), one
 *     step for each instruction it executes, backtracking included. That is where a pattern's own cost lives: two
 *     `\s*` side by side, or an unanchored `[^\]]*` that every start reads to the end, cost the square of the text in
 *     the engine and once in a count of calls. Each search is answered by V8 as ever, and the counting engine's
 *     answer is held to V8's (where it matched, and how far): a disagreement throws, so the count is the count of the
 *     search that was made;
 *   - every call of the string built-ins a reader slices, searches and folds with (`slice`, `indexOf`, `includes`,
 *     `toLowerCase`, `normalize`, `split`, `replace`, …) is charged the characters it handles, every read of one
 *     character through a call (`charAt`, `charCodeAt`, `codePointAt`, `at`) one step, every character a string's own
 *     iterator yields (a `for…of`, a spread, `Array.from`, a destructuring) one step, and every `Set.has` one step, so
 *     a reader that re-slices, re-searches or rereads what it has read is counted too.
 *
 * What goes through none of those is NOT seen: above all a read by element access (`text[i]`), which calls nothing,
 * so a loop that rereads its text that way would be counted as free however often it ran. A test that holds a reader
 * to these counts therefore also requires `stringElementReads` (string-element-reads.ts, the TypeScript checker) to
 * find no such read in the modules the reader runs; the address reader's and the guard matchers' tests both do. The
 * engine knows the syntax the readers' patterns use and refuses any other (a back-reference, a modifier group, the `v`
 * flag, a lookbehind under `u` or of no fixed length) by name, so a new pattern it cannot count fails its test rather
 * than going uncounted.
 *
 * Past `budget` steps the count stops with `WorkBudgetExceeded`, so a reader made quadratic fails its test at once
 * instead of running for minutes.
 */

export class WorkBudgetExceeded extends Error {
    constructor(budget: number) {
        super(`counted work passed ${budget} steps`);
        this.name = 'WorkBudgetExceeded';
    }
}

class UnsupportedPattern extends Error {
    constructor(what: string, source: string) {
        super(`counted-work engine: ${what} is not supported (/${source}/)`);
        this.name = 'UnsupportedPattern';
    }
}

type CharTest = (ch: string) => boolean;

type Node =
    | { t: 'char'; test: CharTest }
    | { t: 'assert'; kind: '^' | '$' | 'b' | 'B' }
    | { t: 'seq'; items: Node[] }
    | { t: 'alt'; branches: Node[] }
    | { t: 'look'; behind: boolean; negate: boolean; body: Node }
    | { t: 'quant'; body: Node; min: number; max: number; greedy: boolean };

const ORIGINAL_EXEC = RegExp.prototype.exec;
const testers = new Map<string, CharTest>();

/** Membership of one character in a single-character atom (a literal, an escape, a class, `.`), decided by V8 itself. */
function atomTester(atom: string, flags: string): CharTest {
    const key = `${flags}\u0000${atom}`;
    const known = testers.get(key);
    if (known) return known;
    const re = new RegExp(`^(?:${atom})$`, flags);
    const bmp = new Int8Array(65_536);
    const astral = new Map<string, boolean>();
    const test: CharTest = (ch) => {
        if (ch.length === 1) {
            const code = ch.charCodeAt(0);
            if (bmp[code] === 0) bmp[code] = ORIGINAL_EXEC.call(re, ch) !== null ? 1 : 2;
            return bmp[code] === 1;
        }
        let v = astral.get(ch);
        if (v === undefined) {
            v = ORIGINAL_EXEC.call(re, ch) !== null;
            astral.set(ch, v);
        }
        return v;
    };
    testers.set(key, test);
    return test;
}

/** The parse of a pattern's source into nodes (the syntax the readers' patterns use; anything else is refused). */
function parse(source: string, flags: string): Node {
    if (flags.includes('v')) throw new UnsupportedPattern('the v flag', source);
    const unicode = flags.includes('u');
    const atomFlags = [...flags].filter((f) => f === 'i' || f === 'u' || f === 's').join('');
    const char = (atom: string): Node => ({ t: 'char', test: atomTester(atom, atomFlags) });
    let i = 0;

    function escapeEnd(at: number): number {
        const n = source[at + 1];
        if (n === undefined) throw new UnsupportedPattern('a trailing backslash', source);
        if (n === 'x') return at + 4;
        if (n === 'c') return at + 3;
        if (n === 'u') return source[at + 2] === '{' ? source.indexOf('}', at) + 1 : at + 6;
        if ((n === 'p' || n === 'P') && unicode) return source.indexOf('}', at) + 1;
        return at + 2;
    }

    function classEnd(at: number): number {
        let j = at + 1;
        while (j < source.length && source[j] !== ']') j += source[j] === '\\' ? 2 : 1;
        if (j >= source.length) throw new UnsupportedPattern('an unclosed class', source);
        return j + 1;
    }

    function parseAlt(): Node {
        const branches = [parseSeq()];
        while (source[i] === '|') {
            i += 1;
            branches.push(parseSeq());
        }
        return branches.length === 1 ? branches[0] : { t: 'alt', branches };
    }

    function parseSeq(): Node {
        const items: Node[] = [];
        while (i < source.length && source[i] !== '|' && source[i] !== ')') items.push(parseQuant(parseAtom()));
        return { t: 'seq', items };
    }

    function parseAtom(): Node {
        const c = source[i];
        if (c === '^' || c === '$') {
            i += 1;
            return { t: 'assert', kind: c };
        }
        if (c === '(') {
            let look: { behind: boolean; negate: boolean } | null = null;
            if (source.startsWith('(?:', i)) i += 3;
            else if (source.startsWith('(?=', i) || source.startsWith('(?!', i)) {
                look = { behind: false, negate: source[i + 2] === '!' };
                i += 3;
            } else if (source.startsWith('(?<=', i) || source.startsWith('(?<!', i)) {
                look = { behind: true, negate: source[i + 3] === '!' };
                i += 4;
            } else if (source.startsWith('(?<', i)) i = source.indexOf('>', i) + 1;
            else if (source.startsWith('(?', i)) throw new UnsupportedPattern('a modifier group', source);
            else i += 1;
            const body = parseAlt();
            if (source[i] !== ')') throw new UnsupportedPattern('an unclosed group', source);
            i += 1;
            if (look === null) return body;
            if (look.behind && unicode) throw new UnsupportedPattern('a lookbehind under the u flag', source);
            return { t: 'look', ...look, body };
        }
        if (c === '[') {
            const end = classEnd(i);
            const atom = source.slice(i, end);
            i = end;
            return char(atom);
        }
        if (c === '.') {
            i += 1;
            return char('.');
        }
        if (c === '\\') {
            const n = source[i + 1];
            if (n === 'b' || n === 'B') {
                i += 2;
                return { t: 'assert', kind: n };
            }
            if (/[1-9]/.test(n) || n === 'k') throw new UnsupportedPattern('a back-reference', source);
            const end = escapeEnd(i);
            const atom = source.slice(i, end);
            i = end;
            return char(atom);
        }
        const width = unicode && (source.codePointAt(i) ?? 0) > 0xffff ? 2 : 1;
        const atom = source.slice(i, i + width);
        i += width;
        return char(atom);
    }

    function parseQuant(atom: Node): Node {
        let min: number;
        let max: number;
        const c = source[i];
        if (c === '*') [min, max] = [0, Infinity];
        else if (c === '+') [min, max] = [1, Infinity];
        else if (c === '?') [min, max] = [0, 1];
        else if (c === '{') {
            const m = /^\{(\d+)(?:(,)(\d*))?\}/.exec(source.slice(i));
            if (!m) return atom;
            min = Number(m[1]);
            max = m[2] === undefined ? min : m[3] === '' ? Infinity : Number(m[3]);
            i += m[0].length - 1;
        } else return atom;
        i += 1;
        const greedy = source[i] !== '?';
        if (!greedy) i += 1;
        return { t: 'quant', body: atom, min, max, greedy };
    }

    const node = parseAlt();
    if (i !== source.length) throw new UnsupportedPattern('an unmatched parenthesis', source);
    return node;
}

/** The characters a node always matches, or null when it has no fixed length (a lookbehind needs one). */
function fixedLength(node: Node): number | null {
    switch (node.t) {
        case 'char':
            return 1;
        case 'assert':
        case 'look':
            return 0;
        case 'seq': {
            let n = 0;
            for (const item of node.items) {
                const k = fixedLength(item);
                if (k === null) return null;
                n += k;
            }
            return n;
        }
        case 'alt': {
            const lengths = node.branches.map(fixedLength);
            return lengths.every((k) => k !== null && k === lengths[0]) ? lengths[0] : null;
        }
        case 'quant': {
            const k = fixedLength(node.body);
            return k !== null && node.min === node.max ? k * node.min : null;
        }
    }
}

type Instruction =
    | { op: 'char'; test: CharTest }
    | { op: 'split'; a: number; b: number }
    | { op: 'jmp'; to: number }
    | { op: 'assert'; kind: '^' | '$' | 'b' | 'B' }
    | { op: 'look'; prog: Program; behind: number | null; negate: boolean }
    | { op: 'mark'; reg: number }
    | { op: 'progress'; reg: number }
    | { op: 'match' };

interface Program {
    code: Instruction[];
    regs: number;
    unicode: boolean;
    multiline: boolean;
    word: CharTest;
}

function compile(source: string, flags: string): Program {
    const node = parse(source, flags);
    const word = atomTester('\\w', [...flags].filter((f) => f === 'i' || f === 'u').join(''));
    const counter = { regs: 0 };
    const build = (root: Node): Program => {
        const code: Instruction[] = [];
        const emit = (n: Node): void => {
            switch (n.t) {
                case 'char':
                    code.push({ op: 'char', test: n.test });
                    return;
                case 'assert':
                    code.push({ op: 'assert', kind: n.kind });
                    return;
                case 'seq':
                    for (const item of n.items) emit(item);
                    return;
                case 'alt': {
                    const jumps: Array<{ op: 'jmp'; to: number }> = [];
                    n.branches.forEach((branch, k) => {
                        if (k < n.branches.length - 1) {
                            const split = { op: 'split' as const, a: code.length + 1, b: -1 };
                            code.push(split);
                            emit(branch);
                            const jmp = { op: 'jmp' as const, to: -1 };
                            code.push(jmp);
                            jumps.push(jmp);
                            split.b = code.length;
                        } else emit(branch);
                    });
                    for (const j of jumps) j.to = code.length;
                    return;
                }
                case 'look': {
                    let behind: number | null = null;
                    if (n.behind) {
                        behind = fixedLength(n.body);
                        if (behind === null) throw new UnsupportedPattern('a lookbehind of no fixed length', source);
                    }
                    code.push({ op: 'look', prog: build(n.body), behind, negate: n.negate });
                    return;
                }
                case 'quant': {
                    for (let k = 0; k < n.min; k += 1) emit(n.body);
                    const optional = (loopBack: boolean) => {
                        const reg = counter.regs++;
                        const split = { op: 'split' as const, a: -1, b: -1 };
                        const at = code.length;
                        code.push(split);
                        const bodyAt = code.length;
                        code.push({ op: 'mark', reg });
                        emit(n.body);
                        code.push({ op: 'progress', reg });
                        if (loopBack) code.push({ op: 'jmp', to: at });
                        return { split, bodyAt };
                    };
                    if (n.max === Infinity) {
                        const { split, bodyAt } = optional(true);
                        [split.a, split.b] = n.greedy ? [bodyAt, code.length] : [code.length, bodyAt];
                    } else {
                        const splits: Array<{ split: { a: number; b: number }; bodyAt: number }> = [];
                        for (let k = n.min; k < n.max; k += 1) splits.push(optional(false));
                        for (const { split, bodyAt } of splits) [split.a, split.b] = n.greedy ? [bodyAt, code.length] : [code.length, bodyAt];
                    }
                    return;
                }
            }
        };
        emit(root);
        code.push({ op: 'match' });
        return { code, regs: 0, unicode: flags.includes('u'), multiline: flags.includes('m'), word };
    };
    const program = build(node);
    const setRegs = (p: Program) => {
        p.regs = counter.regs;
        for (const ins of p.code) if (ins.op === 'look') setRegs(ins.prog);
    };
    setRegs(program);
    return program;
}

const LINE_TERMINATORS = new Set(['\n', '\r', '\u2028', '\u2029']);

interface Meter {
    steps: number;
    budget: number;
}

function charAt(p: Program, s: string, pos: number): string {
    const c = s[pos];
    if (p.unicode && pos + 1 < s.length) {
        const hi = c.charCodeAt(0);
        const lo = s.charCodeAt(pos + 1);
        if (hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff) return c + s[pos + 1];
    }
    return c;
}

function assertHolds(p: Program, kind: '^' | '$' | 'b' | 'B', s: string, pos: number): boolean {
    if (kind === '^') return pos === 0 || (p.multiline && LINE_TERMINATORS.has(s[pos - 1]));
    if (kind === '$') return pos === s.length || (p.multiline && LINE_TERMINATORS.has(s[pos]));
    const before = pos > 0 && p.word(s[pos - 1]);
    const after = pos < s.length && p.word(s[pos]);
    return kind === 'b' ? before !== after : before === after;
}

/** One match attempt at `start`: the end of the match, or -1. Every instruction executed is a step. */
function run(p: Program, s: string, start: number, meter: Meter, requireEnd: number | null = null): number {
    const stack: Array<[number, number, number[]]> = [];
    let pc = 0;
    let pos = start;
    let regs: number[] = new Array<number>(p.regs).fill(-1);
    for (;;) {
        meter.steps += 1;
        if (meter.steps > meter.budget) throw new WorkBudgetExceeded(meter.budget);
        const ins = p.code[pc];
        let ok = false;
        switch (ins.op) {
            case 'char':
                if (pos < s.length) {
                    const ch = charAt(p, s, pos);
                    if (ins.test(ch)) {
                        pos += ch.length;
                        ok = true;
                    }
                }
                break;
            case 'split':
                stack.push([ins.b, pos, regs.slice()]);
                pc = ins.a;
                continue;
            case 'jmp':
                pc = ins.to;
                continue;
            case 'assert':
                ok = assertHolds(p, ins.kind, s, pos);
                break;
            case 'look': {
                let found: boolean;
                if (ins.behind === null) found = run(ins.prog, s, pos, meter) >= 0;
                else found = pos - ins.behind >= 0 && run(ins.prog, s, pos - ins.behind, meter, pos) >= 0;
                ok = found !== ins.negate;
                break;
            }
            case 'mark':
                regs[ins.reg] = pos;
                ok = true;
                break;
            case 'progress':
                ok = pos !== regs[ins.reg];
                break;
            case 'match':
                if (requireEnd === null || pos === requireEnd) return pos;
                break;
        }
        if (ok) {
            pc += 1;
            continue;
        }
        const top = stack.pop();
        if (!top) return -1;
        [pc, pos, regs] = top;
    }
}

const programs = new Map<string, Program>();

/** A search as `RegExpBuiltinExec` makes it: from `lastIndex` for a global or sticky pattern, else from 0. */
function search(re: RegExp, s: string, meter: Meter): { index: number; end: number } | null {
    const key = `${re.flags}\u0000${re.source}`;
    let p = programs.get(key);
    if (!p) {
        p = compile(re.source, re.flags);
        programs.set(key, p);
    }
    const sticky = re.sticky;
    let at = re.global || sticky ? Math.max(0, Math.floor(Number(re.lastIndex)) || 0) : 0;
    while (at <= s.length) {
        const end = run(p, s, at, meter);
        if (end >= 0) return { index: at, end };
        if (sticky) return null;
        at += p.unicode && at < s.length && charAt(p, s, at).length === 2 ? 2 : 1;
    }
    return null;
}

type Patched = { target: object; key: PropertyKey; original: unknown };

/** The characters each string built-in handles, given its receiver, its arguments and its result. */
const STRING_CHARGES: Record<string, (s: string, args: unknown[], result: unknown) => number> = {
    slice: (_s, _a, r) => (r as string).length,
    substring: (_s, _a, r) => (r as string).length,
    substr: (_s, _a, r) => (r as string).length,
    indexOf: (s, a, r) => {
        const from = Math.max(0, Number(a[1]) || 0);
        return (r as number) >= 0 ? (r as number) - from + String(a[0]).length : Math.max(0, s.length - from);
    },
    lastIndexOf: (s, _a, r) => ((r as number) >= 0 ? s.length - (r as number) : s.length),
    includes: (s, a) => Math.max(0, s.length - (Math.max(0, Number(a[1]) || 0))),
    startsWith: (_s, a) => String(a[0]).length,
    endsWith: (_s, a) => String(a[0]).length,
    charAt: () => 1,
    charCodeAt: () => 1,
    codePointAt: () => 1,
    at: () => 1,
    toLowerCase: (s) => s.length,
    toUpperCase: (s) => s.length,
    normalize: (s) => s.length,
    trim: (s) => s.length,
    split: (s) => s.length,
    replace: (s) => s.length,
    replaceAll: (s) => s.length,
};

/**
 * Run `fn`, and the work it did in steps (the header says what is counted). Throws `WorkBudgetExceeded` past `budget`.
 */
export function countWork(fn: () => void, budget = 40_000_000): number {
    const meter: Meter = { steps: 0, budget };
    let inEngine = false;
    const patched: Patched[] = [];
    const patch = (target: object, key: PropertyKey, wrap: (original: (...args: unknown[]) => unknown) => (...args: unknown[]) => unknown) => {
        const original = (target as Record<PropertyKey, unknown>)[key] as (...args: unknown[]) => unknown;
        patched.push({ target, key, original });
        Object.defineProperty(target, key, { value: wrap(original), writable: true, configurable: true, enumerable: false });
    };
    patch(RegExp.prototype, 'exec', (original) =>
        function (this: RegExp, input: unknown) {
            if (inEngine) return original.call(this, input);
            const s = String(input);
            inEngine = true;
            let ours: { index: number; end: number } | null;
            try {
                ours = search(this, s, meter);
            } finally {
                inEngine = false;
            }
            const theirs = original.call(this, s) as RegExpExecArray | null;
            const agree = theirs === null ? ours === null : ours !== null && ours.index === theirs.index && ours.end - ours.index === theirs[0].length;
            if (!agree) throw new Error(`counted-work engine disagrees with V8 on /${this.source}/${this.flags} over a text of ${s.length} characters`);
            return theirs;
        },
    );
    for (const [key, charge] of Object.entries(STRING_CHARGES)) {
        patch(String.prototype, key, (original) =>
            function (this: string, ...args: unknown[]) {
                const result = original.apply(this, args);
                if (!inEngine) {
                    meter.steps += charge(String(this), args, result);
                    if (meter.steps > meter.budget) throw new WorkBudgetExceeded(meter.budget);
                }
                return result;
            },
        );
    }
    patch(String.prototype, Symbol.iterator, (original) =>
        function (this: string) {
            const characters = original.call(this) as Iterator<string>;
            if (inEngine) return characters;
            const counted: IterableIterator<string> = {
                next() {
                    const step = characters.next();
                    if (!step.done && !inEngine) {
                        meter.steps += 1;
                        if (meter.steps > meter.budget) throw new WorkBudgetExceeded(meter.budget);
                    }
                    return step;
                },
                [Symbol.iterator]() {
                    return counted;
                },
            };
            return counted;
        },
    );
    patch(Set.prototype, 'has', (original) =>
        function (this: Set<unknown>, value: unknown) {
            if (!inEngine) meter.steps += 1;
            return original.call(this, value);
        },
    );
    try {
        fn();
    } finally {
        for (const { target, key, original } of patched.reverse()) Object.defineProperty(target, key, { value: original, writable: true, configurable: true, enumerable: false });
    }
    return meter.steps;
}
