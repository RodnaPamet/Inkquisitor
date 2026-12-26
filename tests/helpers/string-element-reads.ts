/**
 * Every place a module reads a STRING by element access (`text[i]`, `text?.[i]`, `text['0']`), found by the
 * TypeScript checker. The companion of `countWork` (counted-work.ts): a character read through a call (`charAt`,
 * `charCodeAt`, `codePointAt`, `at`) or the string's iterator is counted there, but element access goes through no
 * call, so a reader that reread its text that way would be counted as doing nothing. A test that holds a reader to
 * counted work therefore also requires this to find nothing in the reader's modules, its own and every one it imports
 * (the review of 2026-12-22, interview-3).
 *
 * The checker decides every type, so a string held in a variable of any name, a parameter, a union with `undefined`, a
 * string literal or template type all count. A receiver whose type the checker cannot know (`any`, an unresolved
 * import) is reported too, as one the scan cannot clear: a scan that could not see the type would otherwise report the
 * module clean. A module the checker reports an error in is refused outright, for the same reason.
 *
 * `files` are the modules scanned; with `importClosure`, every module under `src/` they import, directly or not, is
 * scanned too, so a reader whose work moves into a helper module is still held. The program is the repository's own
 * compiler options with no ambient `types` (the modules this is pointed at read text and need none), so it is small
 * and built in the test's own process. `virtualFiles` are sources served from memory at a repository path, so a test
 * can plant a reader and read what the scan makes of it.
 */
import * as path from 'node:path';
import ts from 'typescript';

export interface StringElementRead {
    readonly file: string;
    readonly line: number;
    readonly text: string;
    /** `string`: the receiver is a string. `unknown`: its type could not be told. */
    readonly receiver: 'string' | 'unknown';
}

const ROOT = path.resolve(__dirname, '..', '..');

export interface StringElementReadOptions {
    /** Sources served from memory at a repository path (scanned when `files` names one, or the closure reaches it). */
    readonly virtualFiles?: Readonly<Record<string, string>>;
    /** Scan every module under `src/` the files import, directly or not, not only the files themselves. */
    readonly importClosure?: boolean;
}

export function stringElementReads(files: readonly string[], { virtualFiles = {}, importClosure = false }: StringElementReadOptions = {}): StringElementRead[] {
    const abs = (rel: string) => path.join(ROOT, rel);
    const relOf = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');
    const virtual = new Map(Object.entries(virtualFiles).map(([rel, text]) => [abs(rel), text]));

    const config = ts.readConfigFile(abs('tsconfig.json'), ts.sys.readFile);
    if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT);
    const options: ts.CompilerOptions = { ...parsed.options, noEmit: true, incremental: false, tsBuildInfoFile: undefined, types: [], plugins: [] };
    const base = ts.createCompilerHost(options, true);
    const host: ts.CompilerHost = {
        ...base,
        fileExists: (f) => virtual.has(f) || base.fileExists(f),
        readFile: (f) => (virtual.has(f) ? virtual.get(f) : base.readFile(f)),
        directoryExists: (d) => [...virtual.keys()].some((f) => f.startsWith(d + path.sep)) || (base.directoryExists ? base.directoryExists(d) : true),
        getSourceFile: (f, language, onError, fresh) => {
            const text = virtual.get(f);
            return text !== undefined ? ts.createSourceFile(f, text, language, true, ts.ScriptKind.TS) : base.getSourceFile(f, language, onError, fresh);
        },
    };
    const scanned = files.map(abs);
    const program = ts.createProgram({ rootNames: scanned, options, host });
    const checker = program.getTypeChecker();

    const srcRoot = abs('src') + path.sep;
    const closure = importClosure
        ? program
              .getSourceFiles()
              .map((f) => path.normalize(f.fileName))
              .filter((f) => f.startsWith(srcRoot) && !scanned.includes(f))
        : [];
    const reads: StringElementRead[] = [];
    for (const name of [...scanned, ...closure]) {
        const source = program.getSourceFile(name);
        if (!source) throw new Error(`string-element-reads: ${relOf(name)} is not in the program`);
        const errors = [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)];
        if (errors.length > 0) {
            const first = ts.flattenDiagnosticMessageText(errors[0].messageText, '\n');
            throw new Error(`string-element-reads: ${relOf(name)} does not type-check (${first}), so its reads cannot be told`);
        }
        const visit = (node: ts.Node): void => {
            if (ts.isElementAccessExpression(node)) {
                const receiver = receiverKind(checker, checker.getTypeAtLocation(node.expression));
                if (receiver !== null) {
                    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
                    reads.push({ file: relOf(name), line: line + 1, text: node.getText(source), receiver });
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return reads;
}

/** `string` when the type is (or a member of its union is) a string, `unknown` when it cannot be told, else null. */
function receiverKind(checker: ts.TypeChecker, type: ts.Type): 'string' | 'unknown' | null {
    const t = checker.getNonNullableType(type);
    if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return 'unknown';
    if (t.flags & ts.TypeFlags.TypeParameter) {
        const constraint = checker.getBaseConstraintOfType(t);
        return constraint && constraint !== t ? receiverKind(checker, constraint) : 'unknown';
    }
    if (t.isUnion()) {
        const kinds = t.types.map((m) => receiverKind(checker, m));
        if (kinds.includes('string')) return 'string';
        return kinds.includes('unknown') ? 'unknown' : null;
    }
    if (t.flags & ts.TypeFlags.StringLike) return 'string';
    if (t.isIntersection() && t.types.some((m) => receiverKind(checker, m) === 'string')) return 'string';
    const symbol = t.getSymbol();
    return symbol?.getName() === 'String' ? 'string' : null;
}
