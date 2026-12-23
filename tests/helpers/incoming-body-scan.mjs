/**
 * Every read of an INCOMING request's body in the source files it is given, found by the TypeScript checker (the
 * review of owner decision 10), as JSON on stdout. A plain Node module run as a child process (`incomingBodyReads` in
 * incoming-body-reads.ts), so the program it builds (about a gigabyte: the whole of src/ with every library it
 * imports) lives and dies with this process rather than in a Jest worker.
 *
 *   node tests/helpers/incoming-body-scan.mjs < { root, files, virtualFiles }
 *
 * `files` are repository-relative paths (git's population: tests/helpers/repo-files.ts); `virtualFiles` are extra
 * sources served from memory at their repository path, so a test can plant a route or a helper and read what the scan
 * makes of it in the same program as the real tree (their type errors are answered too, `virtualDiagnostics`).
 *
 * A READ is a member of the fetch Body mixin (`arrayBuffer`, `blob`, `body`, `bytes`, `formData`, `json`, `text`)
 * reached on a value that is the web `Request` or a subtype of it (`NextRequest`, a type parameter bounded by it, a
 * union holding it), whatever the value is called and wherever it is: a property access (`r.formData()`,
 * `req?.text()`, `req.clone().json()`, a method taken without its call), a literal element access (`req['body']`), a
 * destructuring (`const { body } = req`, `({ formData }: Request) => …`). A member of the mixin reached on anything
 * that is not a `Response` counts too (a `Body`, a `Pick<Request, 'body'>`), and a computed or rest member of a
 * request (`req[k]`, `const { ...rest } = req`) is reported as one the scan cannot follow. The checker decides every
 * type, so a handler whose parameter is inferred (`requirePermission('x.y', async (r) => …)`) is read like an
 * annotated one. A `Response`'s body (a fetch's answer, `new Response(bytes).formData()`) and a `Blob`'s or `File`'s
 * own `text()` / `arrayBuffer()` are not reads of a request.
 *
 * A receiver of a type of the code's OWN that a request could be passed as counts too (final review, tests-3): a
 * helper taking `interface UploadRequest { arrayBuffer(): Promise<ArrayBuffer> }`, `{ formData(): Promise<FormData> }`
 * or `{ body: ReadableStream<Uint8Array> | null }` and called with a route's `req` reads that request's body, though its
 * member is declared by no library. So a member is a read when the request type is ASSIGNABLE to the receiver's type
 * (`Request` would type-check where the receiver is) and the member could be the request's own: callable, for the
 * methods; for `body`, a type that takes the request's body and not a string, which is what tells it from
 * `RequestInit.body`, an argument's field. A type parameter is judged by its constraint
 * (`<R extends { arrayBuffer(): Promise<ArrayBuffer> }>(r: R)`). A Body member on a receiver whose type is `any` or
 * `unknown`, or does not declare the member, is reported as one the scan cannot judge, in EVERY file (fs review,
 * tests-3): a request may be any of them, and a Response, Blob or File declares the member and is judged as above. In
 * a JavaScript file (`allowJs`, scanned too) a parameter is `any` by default, and a JSDoc `@param {object} r` or
 * `(r = {})` declares no member; in TypeScript an `any` is reached without writing one, which no-explicit-any cannot
 * see: a JavaScript identity helper's return (`same(req).arrayBuffer()`), a `JSON.parse` holder the request is put
 * in (`holder.req.formData()`), a suppressed type error.
 *
 * It refuses to answer (exit 1) when the global `Request` or `Response` type cannot be resolved: a scan that could not
 * see the type would find nothing and report the tree clean.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

const BODY_MEMBERS = new Set(['arrayBuffer', 'blob', 'body', 'bytes', 'formData', 'json', 'text']);
/** The declarations that define a Body-mixin member: lib.dom's `Body`, undici's `BodyMixin`, `Request` itself. */
const MIXIN_OWNERS = new Set(['Body', 'BodyMixin', 'Request', 'NextRequest']);

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = input.root;
const abs = (rel) => path.join(root, rel);
const relOf = (file) => path.relative(root, file).split(path.sep).join('/');
const virtual = new Map(Object.entries(input.virtualFiles ?? {}).map(([rel, text]) => [abs(rel), text]));

const config = ts.readConfigFile(abs('tsconfig.json'), ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const options = { ...parsed.options, noEmit: true, incremental: false, tsBuildInfoFile: undefined };
const base = ts.createCompilerHost(options, true);
const host = {
    ...base,
    fileExists: (f) => virtual.has(f) || base.fileExists(f),
    readFile: (f) => (virtual.has(f) ? virtual.get(f) : base.readFile(f)),
    directoryExists: (d) => [...virtual.keys()].some((f) => f.startsWith(d + path.sep)) || (base.directoryExists ? base.directoryExists(d) : true),
    getSourceFile: (f, language, onError, fresh) => (virtual.has(f) ? ts.createSourceFile(f, virtual.get(f), language, true, scriptKindOf(f)) : base.getSourceFile(f, language, onError, fresh)),
};
/** A source file's kind by its extension: a JavaScript file is read as one (`allowJs`), so its parameters are `any`. */
function scriptKindOf(file) {
    if (/\.(?:js|mjs|cjs)$/.test(file)) return ts.ScriptKind.JS;
    if (/\.jsx$/.test(file)) return ts.ScriptKind.JSX;
    return /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}
const scanned = new Set([...input.files.filter((f) => /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(f)).map(abs), ...virtual.keys()]);
const program = ts.createProgram({ rootNames: [...scanned], options, host });
const checker = program.getTypeChecker();

function globalType(name) {
    const symbol = checker.resolveName(name, undefined, ts.SymbolFlags.Type, false);
    if (!symbol) {
        process.stderr.write(`the global ${name} type did not resolve: the scan cannot tell a request from anything else\n`);
        process.exit(1);
    }
    return checker.getDeclaredTypeOfSymbol(symbol);
}
const requestType = globalType('Request');
const responseType = globalType('Response');
const requestBodyType = (() => {
    const body = checker.getPropertyOfType(requestType, 'body');
    if (!body) {
        process.stderr.write('the global Request type has no body: the scan cannot tell a request from anything else\n');
        process.exit(1);
    }
    return checker.getTypeOfSymbol(body);
})();

/** Whether `type` (or a member of a union it is) is assignable to `target`; `any`, `unknown` and `never` are not. */
function holds(type, target) {
    const t = checker.getNonNullableType(type);
    if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) return false;
    if (t.isUnion()) return t.types.some((m) => holds(m, target));
    return checker.isTypeAssignableTo(t, target);
}

/** Whether every member of `type` is a `Response` (so a Body member on it is a response's, not a request's). */
function onlyResponses(type) {
    const t = checker.getNonNullableType(type);
    if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) return false;
    if (t.isUnion()) return t.types.every((m) => onlyResponses(m));
    return checker.isTypeAssignableTo(t, responseType);
}

/** Whether `name` on `type` is the fetch Body mixin's member, as a library declares it. */
function isMixinMember(type, name) {
    const apparent = checker.getApparentType(checker.getNonNullableType(type));
    const property = checker.getPropertyOfType(apparent, name);
    if (!property) return false;
    return checker.getRootSymbols(property).some((s) =>
        (s.declarations ?? []).some((d) => {
            const owner = d.parent;
            const ownerName = owner && (ts.isInterfaceDeclaration(owner) || ts.isClassDeclaration(owner)) && owner.name ? owner.name.text : undefined;
            const file = d.getSourceFile();
            const library = program.isSourceFileDefaultLibrary(file) || /[\\/]node_modules[\\/]/.test(file.fileName);
            return library && ownerName !== undefined && MIXIN_OWNERS.has(ownerName);
        }),
    );
}

const reads = [];
const record = (sf, node, member, form) =>
    reads.push({ file: relOf(sf.fileName), line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, member, form, text: node.getText(sf).replace(/\s+/g, ' ').slice(0, 100) });

/**
 * The type a receiver is judged by: its non-nullable apparent type, so a type parameter is judged by its constraint
 * (`<R extends { arrayBuffer(): … }>(r: R)` is read as that constraint; an unconstrained one as `{}`), and a primitive
 * by its wrapper.
 */
const judgedType = (type) => checker.getApparentType(checker.getNonNullableType(type));

/** Whether `type` is the code's own type that a request could be passed as: `Request` is assignable to it (not `any`, `unknown` or `never`). */
function couldBeRequest(type) {
    const t = checker.getNonNullableType(type);
    if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) return false;
    return checker.isTypeAssignableTo(requestType, judgedType(t));
}

/**
 * Whether `name` on a receiver of `type` could be the request's own Body member: the request fits the receiver, and the
 * member is callable (`arrayBuffer`, `formData`, …) or, for `body`, takes the request's body and not a string, so
 * `RequestInit.body` (a field an argument fills, which takes a string) is not one.
 */
function structuralMember(type, name) {
    if (!couldBeRequest(type)) return false;
    const property = checker.getPropertyOfType(judgedType(type), name);
    if (!property) return false;
    const memberType = checker.getTypeOfSymbol(property);
    if (name === 'body') return checker.isTypeAssignableTo(requestBodyType, memberType) && !checker.isTypeAssignableTo(checker.getStringType(), memberType);
    return checker.getNonNullableType(memberType).getCallSignatures().length > 0;
}

/** Whether `type` is `any` or `unknown`: a receiver the scan cannot judge. */
const untyped = (type) => (checker.getNonNullableType(type).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0;

/**
 * Whether the receiver's type declares no such member, so the checker cannot say what it is: a JavaScript receiver
 * typed by a JSDoc `@param {object} r` or defaulted `(r = {})`, or TypeScript under a suppressed error. A request can be
 * passed as any of them, and a Response, a Blob or a File would declare the member.
 */
const undeclared = (type, name) => !checker.getPropertyOfType(judgedType(type), name);

/**
 * A named member of `receiverType` read at `node`: a read when the receiver is a request, the mixin's on a
 * non-response, or the code's own type a request could be passed as; one the scan cannot judge when the receiver's
 * type is untyped or does not declare it, in any file.
 */
function namedMember(sf, node, receiverType, name, form) {
    if (!BODY_MEMBERS.has(name)) return;
    if (holds(receiverType, requestType) || (isMixinMember(receiverType, name) && !onlyResponses(receiverType)) || structuralMember(receiverType, name)) record(sf, node, name, form);
    else if (untyped(receiverType) || undeclared(receiverType, name)) record(sf, node, name, 'untyped');
}

const literalName = (node) => (node && (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) ? node.text : undefined);

let candidates = 0;
for (const sf of program.getSourceFiles()) {
    if (!scanned.has(sf.fileName) || sf.isDeclarationFile) continue;
    const visit = (node) => {
        if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)) {
            if (BODY_MEMBERS.has(node.name.text)) {
                candidates++;
                namedMember(sf, node, checker.getTypeAtLocation(node.expression), node.name.text, 'member');
            }
        } else if (ts.isElementAccessExpression(node)) {
            const name = literalName(node.argumentExpression);
            if (name !== undefined) {
                if (BODY_MEMBERS.has(name)) {
                    candidates++;
                    namedMember(sf, node, checker.getTypeAtLocation(node.expression), name, 'element');
                }
            } else if (holds(checker.getTypeAtLocation(node.expression), requestType)) record(sf, node, '<computed>', 'computed');
        } else if (ts.isObjectBindingPattern(node)) {
            const patternType = checker.getTypeAtLocation(node);
            for (const element of node.elements) {
                if (element.dotDotDotToken) {
                    if (holds(patternType, requestType)) record(sf, element, '<rest>', 'computed');
                    continue;
                }
                const key = element.propertyName ?? element.name;
                const name = ts.isIdentifier(key) || ts.isPrivateIdentifier(key) ? key.text : ts.isComputedPropertyName(key) ? literalName(key.expression) : literalName(key);
                if (name === undefined) {
                    if (holds(patternType, requestType)) record(sf, element, '<computed>', 'computed');
                    continue;
                }
                if (BODY_MEMBERS.has(name)) {
                    candidates++;
                    namedMember(sf, element, patternType, name, 'destructured');
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
}

// The planted sources' own type errors, so a test knows its plants are code that would compile.
const virtualDiagnostics = [...virtual.keys()].flatMap((f) =>
    program.getSemanticDiagnostics(program.getSourceFile(f)).map((d) => `${relOf(f)}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`),
);

process.stdout.write(JSON.stringify({ reads, candidates, files: [...scanned].length, virtualDiagnostics }));
