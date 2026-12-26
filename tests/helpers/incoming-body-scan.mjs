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
 * that is not a `Response` counts too (a `Body`, a `Pick<Request, 'body'>`). A computed key is judged by the member
 * names its TYPE gives (`const READ = 'arrayBuffer' as const; r[READ]`, `{ [READ]: read } = r`, a union of literals,
 * a string enum's member), like a literal key; a key the checker cannot narrow to names, and a rest, on a request
 * (`req[k]` for a `K extends keyof Request`, `const { ...rest } = req`), or such a key on an `any` / `unknown`
 * receiver, is reported as one the scan cannot follow (repair review of fs, tests-3). A member read BY NAME through a
 * library function, `Reflect.get(req, 'arrayBuffer')`, `Reflect.getOwnPropertyDescriptor`,
 * `Object.getOwnPropertyDescriptor(Request.prototype, 'body')`, is judged by its target and key the same way, and
 * `Object.getOwnPropertyDescriptors` of a request (or a value it could be) as reading every member; such a function
 * taken as a value (`Reflect.get.call(…)`, `const { getOwnPropertyDescriptor } = Object`) is reported as one the scan
 * cannot follow. `Request.prototype.arrayBuffer` is a member of a `Request`, read like any other. The checker decides every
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
 *
 * WHAT THIS GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23): honest mistakes, the ordinary code an honest
 * contributor or an assistant might write. A deliberate author with commit access, who could as well edit this guard,
 * is caught by review and the merge rules, not here: the shapes the audit's reviews built to get past it are listed in
 * issue #194, and the guard is not tightened against them. A form ordinary code takes that slips past it is a gap to
 * close.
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
 * type is untyped or does not declare it, in any file. A member read by NAME through a library function
 * (`reflective`, `Reflect.get(obj, 'body')`) is valid on any object, so there it is one the scan cannot judge when the
 * receiver is untyped or a type a request could be passed as (`object`, `{}`).
 */
function namedMember(sf, node, receiverType, name, form, reflective = false) {
    if (!BODY_MEMBERS.has(name)) return;
    if (holds(receiverType, requestType) || (isMixinMember(receiverType, name) && !onlyResponses(receiverType)) || structuralMember(receiverType, name)) record(sf, node, name, form);
    else if (untyped(receiverType) || (reflective ? couldBeRequest(receiverType) : undeclared(receiverType, name))) record(sf, node, name, 'untyped');
}

const literalName = (node) => (node && (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) ? node.text : undefined);

/**
 * The member names a key expression can be (repair review of fs, tests-3): its literal, or the literal TYPE the checker
 * gives it (`const READ = 'arrayBuffer' as const; r[READ]`, a union of literals, a string enum's member), so a computed
 * key is judged by what it names, like a literal one. A symbol or a number names no Body member, and `null` is a key the
 * checker cannot narrow to names: a `string`, a template, a type parameter, `any`.
 */
function keyNames(expr) {
    const literal = literalName(expr);
    if (literal !== undefined) return [literal];
    const type = checker.getTypeAtLocation(expr);
    const names = [];
    for (const member of type.isUnion() ? type.types : [type]) {
        if (member.isStringLiteral()) names.push(member.value);
        else if (!(member.flags & (ts.TypeFlags.ESSymbolLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BigIntLike))) return null;
    }
    return names;
}

/**
 * A key the checker cannot narrow, on `receiverType`: one the scan cannot follow when the receiver is a request, and
 * when it is untyped (`any`, `unknown`), since a request may be either (repair review of fs, tests-3); through a
 * library function, also on a type a request could be passed as.
 */
function unnamedKey(sf, node, receiverType, reflective = false) {
    if (holds(receiverType, requestType)) record(sf, node, '<computed>', 'computed');
    else if (untyped(receiverType) || (reflective && couldBeRequest(receiverType))) record(sf, node, '<computed>', 'untyped');
}

/** The members `keyNames` gives `key` on `receiverType`, each judged as a named member; an unnamed key by `unnamedKey`. */
function keyedMember(sf, node, receiverType, key, form, reflective = false) {
    const names = keyNames(key);
    if (names === null) return unnamedKey(sf, node, receiverType, reflective);
    for (const name of names) {
        if (!BODY_MEMBERS.has(name)) continue;
        candidates++;
        namedMember(sf, node, receiverType, name, form, reflective);
    }
}

/**
 * The library functions that read a property BY NAME (repair review of fs, tests-3): `Reflect.get` and
 * `Reflect.getOwnPropertyDescriptor` (`Reflect.get(req, 'arrayBuffer').call(req)`), and `Object.getOwnPropertyDescriptor`
 * (`…(Request.prototype, 'body')?.get?.call(req)`), each judged by its target and its key; and
 * `Object.getOwnPropertyDescriptors`, which reads every one. Found by the declaration the checker resolves, so an
 * alias of the namespace or of `Object`, and a call of one held in a binding, are one too; one taken as a value
 * anywhere but a call's callee (`Reflect.get.call(…)`, `Reflect.apply(Reflect.get, …)`, `const { get } = Reflect`) is
 * reported as one the scan cannot follow.
 */
const REFLECTIVE = new Map([
    ['Reflect.get', 'keyed'],
    ['Reflect.getOwnPropertyDescriptor', 'keyed'],
    ['ObjectConstructor.getOwnPropertyDescriptor', 'keyed'],
    ['ObjectConstructor.getOwnPropertyDescriptors', 'whole'],
]);
function reflectiveOf(symbol) {
    for (const d of symbol?.declarations ?? []) {
        if (!program.isSourceFileDefaultLibrary(d.getSourceFile()) || !d.name || !ts.isIdentifier(d.name)) continue;
        const owner = ts.isModuleBlock(d.parent) ? d.parent.parent : d.parent;
        const ownerName = owner && (ts.isModuleDeclaration(owner) || ts.isInterfaceDeclaration(owner)) && ts.isIdentifier(owner.name) ? owner.name.text : undefined;
        const kind = ownerName === undefined ? undefined : REFLECTIVE.get(`${ownerName}.${d.name.text}`);
        if (kind !== undefined) return kind;
    }
    return undefined;
}
/** The symbols `node` (a property or element access) can name: the property, or each property its key's names give. */
function symbolsOf(node) {
    if (ts.isPropertyAccessExpression(node)) {
        const symbol = checker.getSymbolAtLocation(node.name);
        return symbol ? [symbol] : [];
    }
    if (!ts.isElementAccessExpression(node)) return [];
    const type = checker.getApparentType(checker.getNonNullableType(checker.getTypeAtLocation(node.expression)));
    return (keyNames(node.argumentExpression) ?? []).map((name) => checker.getPropertyOfType(type, name)).filter(Boolean);
}
const reflectiveKindOf = (node) => symbolsOf(node).map(reflectiveOf).find((k) => k !== undefined);
const unparenthesised = (node) => (ts.isParenthesizedExpression(node) ? unparenthesised(node.expression) : node);
/** Whether `node` is what a call calls (through parentheses): the one place a reflective function is judged by its arguments. */
const isCallee = (node) => {
    let n = node;
    while (ts.isParenthesizedExpression(n.parent)) n = n.parent;
    return ts.isCallExpression(n.parent) && n.parent.expression === n;
};

/** A call of a reflective function: its target and key judged as a member access, or every member for the whole-object read. */
function reflectiveCall(sf, node, kind) {
    const [target, key] = node.arguments;
    if (target === undefined || ts.isSpreadElement(target) || (kind === 'keyed' && (key === undefined || ts.isSpreadElement(key)))) {
        record(sf, node, '<reflective>', 'computed');
        return;
    }
    const targetType = checker.getTypeAtLocation(target);
    if (kind === 'keyed') return keyedMember(sf, node, targetType, key, 'reflect', true);
    candidates++;
    if (holds(targetType, requestType) || [...BODY_MEMBERS].some((m) => isMixinMember(targetType, m) && !onlyResponses(targetType))) record(sf, node, '<computed>', 'reflect');
    else if (untyped(targetType) || couldBeRequest(targetType)) record(sf, node, '<computed>', 'untyped');
}

let candidates = 0;
for (const sf of program.getSourceFiles()) {
    if (!scanned.has(sf.fileName) || sf.isDeclarationFile) continue;
    const visit = (node) => {
        if (ts.isCallExpression(node)) {
            // by the callee's symbol, or by the declaration the call resolves to (a reflective function held in a binding: `g(req, 'body')`)
            const declaration = checker.getResolvedSignature(node)?.declaration;
            const kind = reflectiveKindOf(unparenthesised(node.expression)) ?? (declaration ? reflectiveOf({ declarations: [declaration] }) : undefined);
            if (kind !== undefined) reflectiveCall(sf, node, kind);
        } else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && !isCallee(node) && reflectiveKindOf(node) !== undefined) {
            // a reflective function taken as a value (`const g = Reflect.get`, `Reflect.get.call(…)`, `Reflect.apply(Reflect.get, …)`): its key cannot be followed
            record(sf, node, '<reflective>', 'computed');
        }
        if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)) {
            if (BODY_MEMBERS.has(node.name.text)) {
                candidates++;
                namedMember(sf, node, checker.getTypeAtLocation(node.expression), node.name.text, 'member');
            }
        } else if (ts.isElementAccessExpression(node)) {
            keyedMember(sf, node, checker.getTypeAtLocation(node.expression), node.argumentExpression, 'element');
        } else if (ts.isObjectBindingPattern(node)) {
            const patternType = checker.getTypeAtLocation(node);
            for (const element of node.elements) {
                if (element.dotDotDotToken) {
                    if (holds(patternType, requestType)) record(sf, element, '<rest>', 'computed');
                    continue;
                }
                const key = element.propertyName ?? element.name;
                if (ts.isIdentifier(key) || ts.isPrivateIdentifier(key)) {
                    if (BODY_MEMBERS.has(key.text)) {
                        candidates++;
                        namedMember(sf, element, patternType, key.text, 'destructured');
                    }
                    // a reflective function taken out of `Reflect` or `Object` by destructuring is taken as a value too
                    const property = checker.getPropertyOfType(checker.getApparentType(patternType), key.text);
                    if (property && reflectiveOf(property) !== undefined) record(sf, element, '<reflective>', 'computed');
                } else keyedMember(sf, element, patternType, ts.isComputedPropertyName(key) ? key.expression : key, 'destructured');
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
