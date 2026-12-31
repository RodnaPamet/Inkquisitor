/**
 * COMMENTS NEVER REACH A MODEL, AND NO MODEL MODULE READS THE EDITOR QUEUE (Phase 7.3, D46) — held by structure.
 *
 * A comment's body is author text that no feature sends to a model: it is shown to the book's members and
 * collaborators, carried in the full export, and nothing else. So:
 *
 *   1. no MODEL MODULE (the model layer's core and every first-party module that imports it directly, derived from the
 *      import graph exactly as the D3 guard derives it) reaches the comments usecase through its imports;
 *   2. no module any model module reaches — other than the collaboration repository that defines it — names
 *      `CommentRepository` (spelt, or by a key: `ns['CommentRepository']`, `ns[KEY]` with a `const` of the file, a
 *      destructuring key, a string import name; or the whole repository taken: a namespace of it used other than by
 *      another repository's name, an `export *`, an `import()` or `require()` of it; fs review, tests-5), the Prisma delegates `comment` / `commentThread`, the tables in raw SQL, or a relation
 *      field to them in a read shape (`include` / `select`: `{ commentThreads: { include: { comments: true } } }`, a
 *      nested read's arguments `{ comments: { orderBy, take } }`, a value the scanner cannot see into — a constant, a
 *      call, a conditional, a spread — anywhere but a filter, a write or a Zod schema the file imports, a shape
 *      passed through `Object.freeze` or `Prisma.validator`, a computed key that is a literal or a `const` string of
 *      the file, a field written into a shape after it was built (`READ.comments = true`), or the fluent
 *      `db.book.findUnique(…).comments()`, inline or on a query stored by a declaration, an assignment, a branch of a
 *      conditional, `??`, `||` or `&&`, or an alias, judged by every value the name may hold (any other value, a name
 *      bound elsewhere in the file, a read outside the one declaration's scope, a name handed to a call, and a receiver
 *      that is no name, is an unknown that exempts nothing and is judged as a read), or a relation method TAKEN OFF a
 *      query without being called there (`const f = q.comments`, a getter's `return q.thread`, `const { comments } = q`,
 *      judged so where the receiver is shown to be a query) or called after it was taken into a name (`f()`,
 *      `comments()`, `f.call(q)`, on any receiver);
 *      the relation fields derived from the schema, so a new one is covered by being declared; a field whose name
 *      another model also uses for something else (`thread`, also StoryThread's) is no read only where EVERY place the
 *      shape is handed is a query whose model's field is the other one — a Prisma type on the way (`satisfies`, `as`,
 *      `Prisma.validator<T>()`, an annotation) is never checked against that query, so it can add a hit and never
 *      exempt one; audit A-97);
 *   3. no model module itself names the editor queue (`EditorQuestionRepository`, the `editorQuestion` delegate, the
 *      table in SQL, a relation field to it in a read shape): an editor's question reaches a model ONLY as an asked `Question` — written by the editor round,
 *      which makes no model call — shown beside its answer to the round's reconcile and to the rounds summary, as
 *      every answered question is (the `EDITOR_QUESTION` injection surface holds that path).
 *

 *   4. THE UPSTREAM SIDE (final review, tests-5). Rules 1 to 3 judge what the model modules REACH, and a model call's
 *      data is gathered by the modules that reach THEM: `interview-rounds.ts` builds the question generator's input and
 *      hands it to `model-seam.ts`, `enrichment-reconcile.ts` the reconciler's, and neither is a model module or reached
 *      by one, so a comment read added to either went unseen. So the comment readers are a CENSUS, over every module of
 *      the first-party roots (`FIRST_PARTY_ROOTS`): each module that names a comment as rule 2 reads one (`namesIn`, all of it), and each module
 *      that imports a comment reader at any depth (the repository's `CommentRepository` binding counted by its name or a key,
 *      and a namespace of the repository counted unless every use names another repository; the collaboration
 *      repository's other repositories not), is listed in `COMMENT_PATH` with why it hands no comment to a
 *      model, and a module listed as naming no comment at all holds exactly the hits it was triaged with. A new reader
 *      anywhere, a usecase on a model path included, fails here until somebody reads where its comments go.
 *
 * A new import that brings comments onto a model path fails with the chain that brought it. The scanner is proved
 * against planted sources below.
 *
 * WHAT THIS GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23): honest mistakes, the ordinary code an honest
 * contributor or an assistant might write. A deliberate author with commit access, who could as well edit this guard,
 * is caught by review and the merge rules, not here: the shapes the audit's reviews built to get past it are listed in
 * issue #194, and the guard is not tightened against them. A form ordinary code takes that slips past it is a gap to
 * close.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { bundledSpecifiers, reachFrom, resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyModules, REPO_ROOT, repoFiles, repoRelative } from '../helpers/repo-files';

const MODEL_CORE = ['src/lib/ai/providers/anthropic.ts', 'src/lib/ai/providers/registry.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts', 'src/lib/ai/model-stub.ts', 'src/app-layer/usecases/model-calls.ts'];
const COMMENTS_USECASE = 'src/app-layer/usecases/comments.ts';
const COLLABORATION_REPOSITORY = 'src/app-layer/repositories/collaboration.repository.ts';

const abs = (rel: string) => path.join(REPO_ROOT, rel);

function modelModules(p: Population = GIT_POPULATION): string[] {
    const core = new Set(MODEL_CORE.map(abs));
    const importers = firstPartyModules(p.files).filter((f) =>
        bundledSpecifiers(p.textOf(f), f).some((spec) => {
            const target = resolveSpecifier(spec, f);
            return target !== null && core.has(target);
        }),
    );
    return [...new Set([...MODEL_CORE, ...importers.map(repoRelative)])].sort();
}

interface Names {
    readonly identifiers: readonly string[];
    /** The module that exports `identifiers` (repository path): a namespace of it reaches them by any key. */
    readonly definer: string;
    readonly delegates: readonly string[];
    /** The tables, which are also the Prisma models a relation field must name for a nested read to read them. */
    readonly tables: readonly string[];
    /** The Prisma relation fields whose type is one of the tables: a nested read through one reads that table. */
    readonly relations: readonly string[];
}

/** Every model's fields and their declared types (`Comment`, `String`, …), read from the schema's `model` blocks. */
function schemaFields(): Map<string, Map<string, string>> {
    const out = new Map<string, Map<string, string>>();
    for (const f of repoFiles({ under: 'prisma/schema', extensions: ['.prisma'] })) {
        let fields: Map<string, string> | null = null;
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
            const open = /^model\s+(\w+)\s*\{/.exec(line);
            if (open) {
                fields = new Map();
                out.set(open[1], fields);
                continue;
            }
            if (/^\}/.test(line)) fields = null;
            const field = fields ? /^\s+(\w+)\s+(\w+)(?:\[\]|\?)?(?:\s|$)/.exec(line) : null;
            if (fields && field) fields.set(field[1], field[2]);
        }
    }
    return out;
}
const SCHEMA = schemaFields();
/** A Prisma delegate's name (`storyThreadProposal`) → its model (`StoryThreadProposal`). */
const DELEGATE_MODEL = new Map([...SCHEMA.keys()].map((m) => [m[0].toLowerCase() + m.slice(1), m]));
const fieldType = (model: string, field: string): string | undefined => SCHEMA.get(model)?.get(field);

/** The relation fields whose type is one of `models`, read from the schema (as the D3 guard reads its nested writes). */
function relationFieldsTo(models: readonly string[]): string[] {
    const out = new Set<string>();
    for (const fields of SCHEMA.values()) for (const [field, type] of fields) if (models.includes(type)) out.add(field);
    return [...out].sort();
}

/** The other fields of the same name, on any model, whose type is NOT one of the tables (`StoryThreadProposal.thread`). */
function homonymsOf(field: string, names: Names): string[] {
    const out: string[] = [];
    for (const [model, fields] of SCHEMA) {
        const type = fields.get(field);
        if (type !== undefined && !names.tables.includes(type)) out.push(`${model}.${field}`);
    }
    return out.sort();
}

const COMMENT_NAMES: Names = { identifiers: ['CommentRepository'], definer: COLLABORATION_REPOSITORY, delegates: ['comment', 'commentThread'], tables: ['Comment', 'CommentThread'], relations: relationFieldsTo(['Comment', 'CommentThread']) };
const QUEUE_NAMES: Names = { identifiers: ['EditorQuestionRepository'], definer: COLLABORATION_REPOSITORY, delegates: ['editorQuestion'], tables: ['EditorQuestion'], relations: relationFieldsTo(['EditorQuestion']) };

/** The keys of a Prisma read shape: a relation field directly under one of them is read. */
const READ_SHAPE_KEYS = new Set(['include', 'select']);
/**
 * The arguments Prisma takes for a nested relation READ (`{ comments: { orderBy: …, take: 50 } }`): a relation field
 * whose value is an object literal carrying any of them reads it.
 */
const RELATION_READ_ARGS = new Set(['select', 'include', 'omit', 'where', 'orderBy', 'take', 'skip', 'cursor', 'distinct']);
/** The keys under which a relation field is a FILTER or a write, never a read (`where: { comments: { some: {} } }`). */
const NOT_A_READ_KEYS = new Set(['where', 'some', 'every', 'none', 'is', 'isNot', 'AND', 'OR', 'NOT', 'orderBy', 'data', 'create', 'update', 'upsert', 'connect', 'connectOrCreate']);
/** A delegate's methods: the queries whose arguments are a Prisma shape, and whose model a call names. */
const PRISMA_METHODS = new Set(['findFirst', 'findFirstOrThrow', 'findUnique', 'findUniqueOrThrow', 'findMany', 'create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'updateManyAndReturn', 'upsert', 'delete', 'deleteMany', 'count', 'aggregate', 'groupBy']);
/** The delegate methods that return a query a fluent relation read can be called on (`q.comments()`). */
const FLUENT_METHODS = new Set(['findFirst', 'findFirstOrThrow', 'findUnique', 'findUniqueOrThrow', 'create', 'update', 'upsert', 'delete']);

/** A property's key as text: an identifier, a quoted key, or a computed key that is a literal (`['comments']`). */
function keyOf(name: ts.PropertyName | undefined): string | null {
    if (!name) return null;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
    if (ts.isComputedPropertyName(name) && (ts.isStringLiteral(name.expression) || ts.isNoSubstitutionTemplateLiteral(name.expression))) return name.expression.text;
    return null;
}
/**
 * A call that hands its one argument back as it is, for the scanner (round 3): `Object.freeze(x)` (the model seams'
 * own idiom) and Prisma's `Prisma.validator<T>()(x)`. A shape passed through one is the shape it was written as.
 */
function passesThrough(call: ts.CallExpression): boolean {
    if (call.arguments.length !== 1) return false;
    const callee = unwrap(call.expression);
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'freeze' && ts.isIdentifier(callee.expression) && callee.expression.text === 'Object') return true;
    return ts.isCallExpression(callee) && callee.arguments.length === 0 && calleeName(callee) === 'validator';
}
/** Whether `up` holds `at` and gives it back unchanged: `as`, `satisfies`, parentheses, or a call that passes it through. */
function wraps(up: ts.Node, at: ts.Node): boolean {
    if (ts.isAsExpression(up) || ts.isSatisfiesExpression(up) || ts.isParenthesizedExpression(up)) return true;
    return ts.isCallExpression(up) && passesThrough(up) && up.arguments[0] === at;
}
/** An expression past `as`, `satisfies`, parentheses and the calls that pass their argument through. */
function unwrap(e: ts.Expression): ts.Expression {
    if (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e)) return unwrap(e.expression);
    return ts.isCallExpression(e) && passesThrough(e) ? unwrap(e.arguments[0]) : e;
}
/** The node an expression is the operand of, past every wrapper that gives it back unchanged. */
function outerOf(e: ts.Node): ts.Node {
    let at: ts.Node = e;
    let up = e.parent;
    while (up && wraps(up, at)) {
        at = up;
        up = up.parent;
    }
    return up;
}
/** A call's method name: `db.book.findFirst(…)` → `findFirst`, `z.object(…)` → `object`, `build(…)` → `build`. */
function calleeName(call: ts.CallExpression | ts.NewExpression): string | null {
    const callee = unwrap(call.expression);
    if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
    return ts.isIdentifier(callee) ? callee.text : null;
}
/** The identifier a call chain starts from: `z.object({…}).extend({…})` → `z`, `db.book.findFirst(…)` → `db`. */
function rootOf(e: ts.Expression): ts.Identifier | null {
    const at = unwrap(e);
    if (ts.isIdentifier(at)) return at;
    if (ts.isPropertyAccessExpression(at) || ts.isElementAccessExpression(at) || ts.isCallExpression(at) || ts.isNonNullExpression(at)) return rootOf(at.expression);
    return null;
}
/** The local names a file binds to Zod by a value import (`import { z } from 'zod'`, `import * as z from 'zod/v4'`). */
function zodBindings(sf: ts.SourceFile): ReadonlySet<string> {
    const out = new Set<string>();
    for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !/^zod(?:\/|$)/.test(st.moduleSpecifier.text)) continue;
        const clause = st.importClause;
        if (!clause || clause.isTypeOnly) continue;
        if (clause.name) out.add(clause.name.text);
        const bindings = clause.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings)) out.add(bindings.name.text);
        if (bindings && ts.isNamedImports(bindings)) {
            for (const el of bindings.elements) if (!el.isTypeOnly && (el.propertyName ?? el.name).text === 'z') out.add(el.name.text);
        }
    }
    return out;
}

/** The key of the property whose value is the object literal holding `node`, or null when it is not a property's value. */
function holderKey(node: ts.ObjectLiteralElementLike): string | null {
    const holder = outerOf(node.parent);
    return holder && ts.isPropertyAssignment(holder) ? keyOf(holder.name) : null;
}

/** Whether a property sits inside a filter or a write: the nearest read-shape or filter key above it is a filter's. */
function insideFilterOrWrite(node: ts.ObjectLiteralElementLike): boolean {
    for (let at: ts.Node = node.parent; at && !ts.isSourceFile(at); at = at.parent) {
        if (ts.isPropertyAssignment(at)) {
            const key = keyOf(at.name) ?? '';
            if (READ_SHAPE_KEYS.has(key)) return false;
            if (NOT_A_READ_KEYS.has(key)) return true;
        }
    }
    return false;
}

/**
 * Whether a property's object is passed straight to a Zod schema builder: a call whose chain starts from a name the
 * file imports from Zod (`z.object({ thread: z.number() })`, `….extend({ … })`), the one place a relation field's name is
 * certainly a key of something else (round 3). Any other call — a helper, `Object.freeze`, `Prisma.validator` — may
 * hand its object to a query, so it is no exemption.
 */
function argumentOfZodSchema(node: ts.ObjectLiteralElementLike, zod: ReadonlySet<string>): boolean {
    const holder = outerOf(node.parent);
    if (!holder || !ts.isCallExpression(holder) || !holder.arguments.some((a) => unwrap(a) === node.parent)) return false;
    const root = rootOf(holder.expression);
    return root !== null && zod.has(root.text);
}

/**
 * A value no read shape can hold for a relation (Prisma takes `true`, `false` or an object): `false`, `null`,
 * `undefined`, a number or a string. Each is certainly no read.
 */
function isNoReadLiteral(value: ts.Expression): boolean {
    if (value.kind === ts.SyntaxKind.FalseKeyword || value.kind === ts.SyntaxKind.NullKeyword) return true;
    if (ts.isIdentifier(value) && value.text === 'undefined') return true;
    return ts.isNumericLiteral(value) || ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value) || ts.isTemplateExpression(value);
}

/**
 * Whether a property names a relation field in a READ SHAPE. Its object is the value of an `include` / `select`; or its
 * own value reads it — `true`, `{}`, an object literal carrying a nested-read argument (`select`, `include`,
 * `orderBy`, `take`, …) or a spread — so a shape held in a constant counts as one written inline; or its value is one
 * the scanner cannot see into (a constant `commentThreads: T`, a call `threadRead(50)`, a conditional
 * `cond ? { take: 5 } : false`, a shorthand `{ comments }`), which counts unless it sits in a filter or a write, or in an
 * object handed to a Zod schema builder. Only a value no shape takes (`false`, a number, …) and a plain object literal of
 * other keys are certainly no read: a permission bag (`comments: { view: true }`), a Zod schema key (`thread: z.number()`) or a relation filter
 * (`where: { comments: { some: {} } }`) is none. A wrapper that gives its argument back (`Object.freeze`,
 * `Prisma.validator<T>()`) hides nothing.
 */
function readsRelation(node: ts.PropertyAssignment | ts.ShorthandPropertyAssignment, zod: ReadonlySet<string>): boolean {
    if (READ_SHAPE_KEYS.has(holderKey(node) ?? '')) return true;
    const opaque = () => !insideFilterOrWrite(node) && !argumentOfZodSchema(node, zod);
    if (ts.isShorthandPropertyAssignment(node)) return opaque();
    const value = unwrap(node.initializer);
    if (isNoReadLiteral(value)) return false;
    if (value.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (!ts.isObjectLiteralExpression(value)) return opaque();
    if (value.properties.length === 0) return !insideFilterOrWrite(node);
    return value.properties.some((p) => (ts.isSpreadAssignment(p) ? !insideFilterOrWrite(node) : RELATION_READ_ARGS.has(keyOf(p.name) ?? '')));
}

/** The model a Prisma type names (`Prisma.StoryThreadProposalInclude`, `…FindManyArgs`), or null. */
function modelOfTypeName(type: ts.TypeNode): string | null {
    if (!ts.isTypeReferenceNode(type)) return null;
    const name = ts.isQualifiedName(type.typeName) ? type.typeName.right.text : type.typeName.text;
    const m = /^([A-Z]\w*?)(?:Include|Select|Omit|DefaultArgs|(?:FindMany|FindFirst(?:OrThrow)?|FindUnique(?:OrThrow)?|Create|Update|Upsert|Delete)Args)$/.exec(name);
    return m && SCHEMA.has(m[1]) ? m[1] : null;
}

/** The model a query reads: `db.storyThreadProposal.findMany(…)`, or a fluent read on one (`….commentThreads(…)`). */
function modelOfQuery(call: ts.CallExpression): string | null {
    const callee = unwrap(call.expression);
    if (!ts.isPropertyAccessExpression(callee)) return null;
    const on = unwrap(callee.expression);
    if (ts.isPropertyAccessExpression(on) && PRISMA_METHODS.has(callee.name.text)) return DELEGATE_MODEL.get(on.name.text) ?? null;
    if (ts.isCallExpression(on)) {
        const outer = modelOfQuery(on);
        const type = outer ? fieldType(outer, callee.name.text) : undefined;
        return type !== undefined && SCHEMA.has(type) ? type : null;
    }
    return null;
}

/** The Prisma type a wrapper checks its operand against: `as T`, `satisfies T`, `Prisma.validator<T>()(…)`. */
function wrapperType(up: ts.Node): ts.TypeNode | undefined {
    if (ts.isAsExpression(up) || ts.isSatisfiesExpression(up)) return up.type;
    if (ts.isCallExpression(up)) {
        const inner = unwrap(up.expression);
        return ts.isCallExpression(inner) ? inner.typeArguments?.[0] : undefined;
    }
    return undefined;
}

/**
 * What the scanner can say about the model a shape's keys name (round 3 of the review):
 *
 *   - `consumers`: the model of each place the shape is HANDED to — the query it is an argument of, the relation it is
 *     nested under in a shape that is itself handed somewhere, and, for a shape held in a constant, every place the
 *     constant is used. A place the scanner cannot name a model for (a helper's argument, a return, an export, a
 *     constant used nowhere) is `null`.
 *   - `claims`: the models a TYPE on the way says it is (`satisfies Prisma.StoryThreadProposalInclude`, an `as`, a
 *     `Prisma.validator<T>()`, a constant's annotation). A type is never checked against the query the shape reaches
 *     (TypeScript accepts `{ thread: true } satisfies Prisma.StoryThreadProposalInclude` as a Notification's include),
 *     so a claim can only ADD a hit, never exempt one.
 */
interface Judgement {
    readonly consumers: ReadonlyArray<string | null>;
    readonly claims: readonly string[];
}
const UNKNOWN: Judgement = { consumers: [null], claims: [] };

/** One file's names, for following a constant to where it is used. */
interface FileScope {
    /** Every identifier in a value position (`include: READ`, `{ READ }`, `export { READ }`), by its text. */
    readonly refs: ReadonlyMap<string, readonly ts.Identifier[]>;
    /** Every variable declared with a plain name, by that name. */
    readonly decls: ReadonlyMap<string, readonly ts.VariableDeclaration[]>;
    /** `const KEY = 'comments'`: the string a `const` names, for a computed key `[KEY]`. */
    readonly strings: ReadonlyMap<string, string>;
    readonly memo: Map<ts.Node, Judgement | 'pending'>;
}

/** Whether an identifier is a declaration's or a key's name rather than a use of a value. */
function isNameNotUse(id: ts.Identifier): boolean {
    const p = id.parent;
    if ((ts.isPropertyAccessExpression(p) && p.name === id) || (ts.isQualifiedName(p) && p.right === id)) return true;
    if ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isPropertySignature(p) || ts.isMethodSignature(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p)) && p.name === id) return true;
    if ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isBindingElement(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isClassDeclaration(p) || ts.isClassExpression(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p) || ts.isEnumDeclaration(p) || ts.isEnumMember(p) || ts.isTypeParameterDeclaration(p)) && p.name === id) return true;
    if (ts.isBindingElement(p) && p.propertyName === id) return true;
    if (ts.isImportSpecifier(p) || ts.isImportClause(p) || ts.isNamespaceImport(p) || ts.isImportEqualsDeclaration(p)) return true;
    if (ts.isTypeReferenceNode(p) || ts.isTypeQueryNode(p) || ts.isExpressionWithTypeArguments(p) || ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)) return true;
    return ts.isExportSpecifier(p) && p.propertyName !== undefined && p.name === id;
}

function fileScopeOf(sf: ts.SourceFile): FileScope {
    const refs = new Map<string, ts.Identifier[]>();
    const decls = new Map<string, ts.VariableDeclaration[]>();
    const strings = new Map<string, string>();
    const push = <T>(into: Map<string, T[]>, key: string, value: T) => {
        const list = into.get(key);
        if (list) list.push(value);
        else into.set(key, [value]);
    };
    const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && !isNameNotUse(node)) push(refs, node.text, node);
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
            push(decls, node.name.text, node);
            const init = node.initializer ? unwrap(node.initializer) : undefined;
            const isConst = ts.isVariableDeclarationList(node.parent) && (node.parent.flags & ts.NodeFlags.Const) !== 0;
            if (isConst && init && (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))) strings.set(node.name.text, init.text);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return { refs, decls, strings, memo: new Map() };
}

/** A property's key as text, a computed key a `const` of the file names (`[KEY]`) included. */
function keyIn(name: ts.PropertyName | undefined, scope: FileScope): string | null {
    const literal = keyOf(name);
    if (literal !== null || !name || !ts.isComputedPropertyName(name) || !ts.isIdentifier(name.expression)) return literal;
    return scope.strings.get(name.expression.text) ?? null;
}

/** A judgement carried one key down: through `include` / `select` / `omit` the model stays; through a relation it becomes the relation's. */
function under(parent: Judgement, key: string | null): Judgement {
    const step = (m: string): string | null => {
        if (key === null) return null;
        if (READ_SHAPE_KEYS.has(key) || key === 'omit') return m;
        const type = fieldType(m, key);
        return type !== undefined && SCHEMA.has(type) ? type : null;
    };
    return {
        consumers: parent.consumers.map((c) => (c === null ? null : step(c))),
        claims: parent.claims.map(step).filter((m): m is string => m !== null),
    };
}

const joined = (claims: readonly string[], j: Judgement): Judgement => ({ consumers: j.consumers, claims: [...claims, ...j.claims] });

/** Whether `node` is what an assignment writes to (`READ.comments = …`, `READ['x'] ??= …`). */
function isAssignmentTarget(node: ts.Node): boolean {
    const p = node.parent;
    return ts.isBinaryExpression(p) && p.left === node && p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && p.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
}

/** Where a value is handed, past every wrapper that gives it back unchanged (the wrappers' types become claims). */
function judgeExpression(e: ts.Node, scope: FileScope): Judgement {
    const claims: string[] = [];
    let at: ts.Node = e;
    let up = e.parent;
    while (up && wraps(up, at)) {
        const type = wrapperType(up);
        const named = type ? modelOfTypeName(type) : null;
        if (named) claims.push(named);
        at = up;
        up = up.parent;
    }
    if (!up) return joined(claims, UNKNOWN);
    if (ts.isPropertyAssignment(up) && up.initializer === at && ts.isObjectLiteralExpression(up.parent)) return joined(claims, under(judgeExpression(up.parent, scope), keyIn(up.name, scope)));
    if (ts.isShorthandPropertyAssignment(up) && ts.isObjectLiteralExpression(up.parent)) return joined(claims, under(judgeExpression(up.parent, scope), up.name.text));
    if (ts.isSpreadAssignment(up) && ts.isObjectLiteralExpression(up.parent)) return joined(claims, judgeExpression(up.parent, scope));
    if (ts.isCallExpression(up) && up.arguments.some((a) => a === at)) return { consumers: [modelOfQuery(up)], claims };
    if (ts.isVariableDeclaration(up) && up.initializer === at) return joined(claims, judgeVariable(up, scope));
    return joined(claims, UNKNOWN);
}

/**
 * Every place a constant is used: its annotation is a claim, and each use a consumer. An exported constant, one used
 * nowhere, or a use that hands on a part of it (`READ.inner`) is a place the scanner cannot name; a write into it
 * (`READ.comments = true`) hands it nowhere.
 */
function judgeVariable(decl: ts.VariableDeclaration, scope: FileScope): Judgement {
    const memo = scope.memo.get(decl);
    if (memo === 'pending') return UNKNOWN;
    if (memo) return memo;
    scope.memo.set(decl, 'pending');
    const claims: string[] = [];
    const consumers: Array<string | null> = [];
    const named = decl.type ? modelOfTypeName(decl.type) : null;
    if (named) claims.push(named);
    const statement = decl.parent.parent;
    if (ts.isVariableStatement(statement) && (ts.getModifiers(statement) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) consumers.push(null);
    if (!ts.isIdentifier(decl.name)) consumers.push(null);
    else {
        for (const ref of scope.refs.get(decl.name.text) ?? []) {
            const p = ref.parent;
            if (ts.isExportSpecifier(p) || ts.isExportAssignment(p)) consumers.push(null);
            else if ((ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) && p.expression === ref) {
                if (!isAssignmentTarget(p)) consumers.push(null);
            } else {
                const j = judgeExpression(ref, scope);
                consumers.push(...j.consumers);
                claims.push(...j.claims);
            }
        }
    }
    const out: Judgement = { consumers, claims };
    scope.memo.set(decl, out);
    return out;
}

/**
 * A read of relation field `field` reads one of the tables when ANY model the scanner can name for it — a consumer's
 * or a type's claim — has that field to one of them (or has no such field: no query Prisma accepts, so it fails
 * closed). It is no read only when every place the shape is handed names a model, and none of those models, nor any
 * type on the way, has the field to one of the tables. Otherwise it is a read, and a field another model uses for
 * something else says so, so the hit explains itself.
 */
function relationHit(j: Judgement, field: string, names: Names, shown: string): string | null {
    for (const m of [...j.claims, ...j.consumers.filter((c): c is string => c !== null)]) {
        const type = fieldType(m, field);
        if (type === undefined || names.tables.includes(type)) return shown;
    }
    if (j.consumers.length > 0 && j.consumers.every((c) => c !== null)) return null;
    const homonyms = homonymsOf(field, names);
    return homonyms.length === 0 ? shown : `${shown} (ambiguous: also ${homonyms.join(', ')})`;
}

/**
 * The names an assignment's target writes: `q`, `(q)`, `q!`, `(q as T)`, and every name a destructuring pattern
 * (`[q] = …`, `({ q, r: s = d } = …)`) writes. A property or element write (`row.q = …`) writes no name.
 */
function targetNames(target: ts.Expression): string[] {
    if (ts.isParenthesizedExpression(target) || ts.isAsExpression(target) || ts.isSatisfiesExpression(target) || ts.isNonNullExpression(target) || ts.isTypeAssertionExpression(target)) return targetNames(target.expression);
    if (ts.isIdentifier(target)) return [target.text];
    if (ts.isBinaryExpression(target) && target.operatorToken.kind === ts.SyntaxKind.EqualsToken) return targetNames(target.left);
    if (ts.isArrayLiteralExpression(target)) return target.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : targetNames(ts.isSpreadElement(e) ? e.expression : e)));
    if (ts.isObjectLiteralExpression(target)) {
        return target.properties.flatMap((p) => {
            if (ts.isPropertyAssignment(p)) return targetNames(p.initializer);
            if (ts.isShorthandPropertyAssignment(p)) return [p.name.text];
            return ts.isSpreadAssignment(p) ? targetNames(p.expression) : [];
        });
    }
    return [];
}

/** Whether a declaration is ambient: under a `declare` (its own statement's, or a `declare namespace` / `declare global` around it). */
function isAmbient(node: ts.Node): boolean {
    for (let at: ts.Node | undefined = node; at; at = at.parent) {
        if (ts.canHaveModifiers(at) && (ts.getModifiers(at) ?? []).some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) return true;
    }
    return node.getSourceFile().isDeclarationFile;
}

/** The operators whose value is one of their two operands: `a ?? b`, `a || b`, `a && b`. */
const LOGICAL_OPERATORS: ReadonlySet<ts.SyntaxKind> = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken]);

/** A stored value: a call that returns a query a fluent read can be called on, or `null`, a value the scanner cannot name. */
type StoredValue = ts.CallExpression | null;

/** Whether a method's or accessor's body uses `this` (an arrow function's `this` is its holder's; another function's is its own). */
function usesThis(node: ts.Node): boolean {
    if (node.kind === ts.SyntaxKind.ThisKeyword) return true;
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isClassLike(node)) return false;
    return ts.forEachChild(node, usesThis) === true;
}

/**
 * A value that can never be a query a fluent read is called on: an `await` (its value is the row, never the
 * `PrismaPromise`), a literal, an array literal, a function, a class, an operator whose result is a number, a string or
 * a boolean, and an object literal whose every member is itself one of these, or a method or a setter that never uses
 * `this` (an object spread from a query, holding one of its methods, `{ thread: q.thread }`, a GETTER, which hands back
 * whatever its body returns, `{ get thread() { return q.thread; } }`, or a method that writes into its object,
 * `{ set(v) { this.thread = v; } }`, is not: review of round 6). A name given one records nothing for it (review of
 * round 5: an `await` or a literal is no unknown, so a name that holds only such values is no stored query).
 */
function holdsNoQuery(v: ts.Expression): boolean {
    if (isNoReadLiteral(v) || v.kind === ts.SyntaxKind.TrueKeyword || ts.isAwaitExpression(v)) return true;
    if (ts.isObjectLiteralExpression(v)) {
        return v.properties.every((p) => ((ts.isMethodDeclaration(p) || ts.isSetAccessorDeclaration(p)) && (p.body === undefined || !usesThis(p.body))) || (ts.isPropertyAssignment(p) && holdsNoQuery(unwrap(p.initializer))));
    }
    if (ts.isArrayLiteralExpression(v) || ts.isFunctionExpression(v) || ts.isArrowFunction(v) || ts.isClassExpression(v) || ts.isRegularExpressionLiteral(v) || ts.isBigIntLiteral(v)) return true;
    if (ts.isTypeOfExpression(v) || ts.isVoidExpression(v) || ts.isDeleteExpression(v) || ts.isPrefixUnaryExpression(v) || ts.isPostfixUnaryExpression(v)) return true;
    if (!ts.isBinaryExpression(v)) return false;
    const op = v.operatorToken.kind;
    return !LOGICAL_OPERATORS.has(op) && op !== ts.SyntaxKind.CommaToken && !(op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment);
}

/**
 * The node a variable declaration's binding is scoped to (review of round 5: a name declared once is known only where
 * that one declaration is the binding a read resolves to). `let`, `const` and `using` are scoped to the nearest block,
 * `case` block, `for` statement or module block; `var` to the nearest function body, class static block or module block;
 * both, at the top, to the file.
 */
function bindingScopeOf(decl: ts.VariableDeclaration): ts.Node {
    const list = decl.parent;
    const blockScoped = ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.BlockScoped) !== 0;
    for (let at: ts.Node = list.parent; ; at = at.parent) {
        if (ts.isSourceFile(at) || ts.isModuleBlock(at) || ts.isClassStaticBlockDeclaration(at)) return at;
        if (ts.isFunctionLike(at)) return ('body' in at && at.body ? at.body : at) as ts.Node;
        if (blockScoped && (ts.isBlock(at) || ts.isCaseBlock(at) || ts.isForStatement(at) || ts.isForOfStatement(at) || ts.isForInStatement(at) || ts.isCatchClause(at))) return at;
    }
}

/** Whether `node` lies inside `container`. */
function within(node: ts.Node, container: ts.Node): boolean {
    for (let at: ts.Node | undefined = node; at; at = at.parent) if (at === container) return true;
    return false;
}

/**
 * Whether a file is a MODULE, whose top-level declarations are its own: an import, an export or `import.meta`
 * (TypeScript's own reading), or a top-level `await`, which TypeScript accepts only in a module. A script's top-level
 * declarations are GLOBALS, which another script may write.
 */
function isModuleFile(sf: ts.SourceFile): boolean {
    if (ts.isExternalModule(sf)) return true;
    const awaits = (node: ts.Node): boolean => {
        if (ts.isFunctionLike(node) || ts.isClassStaticBlockDeclaration(node)) return false;
        if (ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier !== undefined)) return true;
        return ts.forEachChild(node, awaits) === true;
    };
    return sf.statements.some(awaits);
}

/**
 * Every value a file may hold under each name, for the fluent read on a stored query (round 4 of the review: no
 * exemption on partial knowledge). Recorded: a query (`db.book.findUnique(…)`, a fluent method) from a declaration or an
 * assignment (`q = …`, `(q) = …`), from each operand of a conditional, a `??`, a `||` or an `&&` and the last of a comma
 * (`cond ? db.book.findUnique(…) : other`), through parentheses and the wrappers `unwrap` sees through, and an alias of
 * another name (`const r = q`, `r = q`), to a fixed point. A value that can never be a query (`holdsNoQuery`: an
 * `await`, a literal, an object, a function) records nothing. Every OTHER value is `null`: a call that is no query
 * (`loadNotificationQuery(id)`), a `new`, a member read; a compound assignment (`q ??= …`, `q ||= …`); a name a
 * destructuring assignment or a `for … of` / `for … in` target writes; a name handed to a call or a `new` as one of its
 * arguments (`Object.assign(o, q)` gives `o` a query's methods); a name bound anywhere in the file as a parameter,
 * a destructured or catch binding, a `for` or ambient declaration, an import, a function, a class, an enum or a
 * namespace, declared twice, or not declared in the file at all; and a name declared once whose declaration does not
 * reach every read and write of it (a read outside the block or function it is declared in resolves to another
 * binding, a global one included) or is a script's top-level declaration, a global another script may write. A literal
 * (the global `undefined` included) holds no query and records nothing. Names are keyed by their text: the `null`s, the
 * scope check above all, are what make that sound, since a fluent read of a homonym is exempt only when every value its
 * name may hold is a query whose model's field is the other one.
 */
function storedQueries(sf: ts.SourceFile, scope: FileScope): Map<string, StoredValue[]> {
    const direct = new Map<string, StoredValue[]>();
    const aliases: Array<readonly [string, string]> = [];
    const declarations = new Map<string, number>();
    /** Each name's variable declaration's binding scope, for a name declared once. */
    const scopes = new Map<string, ts.Node>();
    const add = (name: string, value: StoredValue) => {
        const list = direct.get(name);
        if (!list) direct.set(name, [value]);
        else if (!list.includes(value)) list.push(value);
    };
    const bind = (name: string, unknown: boolean) => {
        declarations.set(name, (declarations.get(name) ?? 0) + 1);
        if (unknown) add(name, null);
    };
    const store = (name: string, value: ts.Expression): void => {
        const v = unwrap(value);
        if (ts.isConditionalExpression(v)) {
            store(name, v.whenTrue);
            store(name, v.whenFalse);
        } else if (ts.isBinaryExpression(v) && LOGICAL_OPERATORS.has(v.operatorToken.kind)) {
            store(name, v.left);
            store(name, v.right);
        } else if (ts.isBinaryExpression(v) && v.operatorToken.kind === ts.SyntaxKind.CommaToken) store(name, v.right);
        else if (ts.isCallExpression(v) && FLUENT_METHODS.has(calleeName(v) ?? '')) add(name, v);
        else if (ts.isIdentifier(v)) aliases.push([name, v.text]);
        else if (!holdsNoQuery(v)) add(name, null);
    };
    const visit = (node: ts.Node) => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
            // `let q;` holds nothing until it is assigned; a `for … of` / `for … in`, `catch` or ambient (`declare let q`)
            // declaration holds a value the scanner cannot name.
            const plain = ts.isVariableDeclarationList(node.parent) && ts.isVariableStatement(node.parent.parent) && !isAmbient(node);
            bind(node.name.text, !node.initializer && !plain);
            scopes.set(node.name.text, bindingScopeOf(node));
            if (node.initializer) store(node.name.text, node.initializer);
        }
        // A parameter of a function TYPE (`(q: Q) => void`, a method signature) binds no value.
        const typeSignature = ts.isParameter(node) && (ts.isFunctionTypeNode(node.parent) || ts.isConstructorTypeNode(node.parent) || ts.isMethodSignature(node.parent) || ts.isCallSignatureDeclaration(node.parent) || ts.isConstructSignatureDeclaration(node.parent) || ts.isIndexSignatureDeclaration(node.parent));
        if ((ts.isParameter(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name) && !typeSignature) bind(node.name.text, true);
        if ((ts.isImportClause(node) || ts.isNamespaceImport(node) || ts.isImportSpecifier(node) || ts.isImportEqualsDeclaration(node)) && node.name) bind(node.name.text, true);
        if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isClassDeclaration(node) || ts.isClassExpression(node) || ts.isEnumDeclaration(node)) && node.name) bind(node.name.text, true);
        // `namespace q {}` binds `q` (a `declare module 'x'` names a module, and `declare global` binds nothing).
        if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name) && (node.flags & ts.NodeFlags.GlobalAugmentation) === 0) bind(node.name.text, true);
        if (ts.isBinaryExpression(node)) {
            const op = node.operatorToken.kind;
            const target = unwrap(node.left);
            if (op === ts.SyntaxKind.EqualsToken && ts.isIdentifier(target)) store(target.text, node.right);
            else if (op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment) for (const name of targetNames(node.left)) add(name, null);
            // A member written into a name's object (`o.thread = q.thread`) may be a query's method, whatever `o` held.
            const holder = (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) && op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment ? unwrap(target.expression) : null;
            if (holder && ts.isIdentifier(holder)) add(holder.text, null);
        }
        if ((ts.isForOfStatement(node) || ts.isForInStatement(node)) && !ts.isVariableDeclarationList(node.initializer)) for (const name of targetNames(node.initializer)) add(name, null);
        // A name handed to a call may come back holding something else (`Object.assign(o, q)`,
        // `Object.defineProperty(o, 'comments', …)`, a helper that writes into its argument): review of round 6.
        if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && node.arguments) {
            for (const arg of node.arguments) {
                const v = unwrap(arg);
                if (ts.isIdentifier(v)) add(v.text, null);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    // A name declared twice, or not in this file (another module's, or a global), may hold a value written elsewhere;
    // so may one declared once whose declaration is not the binding of every use of it, or is a script's global. The
    // global `undefined` holds none. Every name the file uses is asked, so a receiver no value was ever given to
    // (`other.comments()`, a global) is an unknown too.
    const inModule = isModuleFile(sf);
    for (const name of new Set([...direct.keys(), ...aliases.flat(), ...scope.refs.keys()])) {
        const declared = declarations.get(name) ?? 0;
        if (declared !== 1) {
            if (!(name === 'undefined' && declared === 0)) add(name, null);
            continue;
        }
        const container = scopes.get(name);
        if (container === undefined) continue;
        if ((ts.isSourceFile(container) && !inModule) || (scope.refs.get(name) ?? []).some((ref) => !within(ref, container))) add(name, null);
    }
    for (let grew = true; grew; ) {
        grew = false;
        for (const [to, from] of aliases) {
            const have = direct.get(to) ?? [];
            const more = (direct.get(from) ?? []).filter((q) => !have.includes(q));
            if (more.length > 0) {
                direct.set(to, [...have, ...more]);
                grew = true;
            }
        }
    }
    return direct;
}

/** A member's name, written `.comments` or `['comments']` (or `[KEY]`, a `const` of the file). */
function memberName(e: ts.Expression, scope: FileScope): string | null {
    if (ts.isPropertyAccessExpression(e)) return e.name.text;
    if (!ts.isElementAccessExpression(e)) return null;
    const arg = e.argumentExpression;
    if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) return arg.text;
    return ts.isIdentifier(arg) ? scope.strings.get(arg.text) ?? null : null;
}

/**
 * Prisma's fluent relation read: a relation called on a query's result, inline (`db.book.findUnique({ … }).comments()`)
 * or on a query stored first (`const q = db.book.findUnique(…); await q.comments()`, by assignment, a branch or an
 * alias). A name is judged by EVERY value it may hold, an unknown one (`null`) included, so a homonym is exempt only
 * when each is a query whose model's field is the other one, and a name that may hold a value the scanner cannot name
 * (a call that is no query, a parameter, a global) is judged as the same call written inline is (review of round 5:
 * `const q = loadNotificationQuery(id); q.thread()` as `loadNotificationQuery(id).thread()`), and so is a receiver that
 * is no name at all (`this.q.comments()`, `holder.q.thread()`). Only a name that holds nothing but values that are never
 * a query (`const row = await …; row.comments()`), or a receiver that is one, is no stored query.
 */
function fluentRelationRead(node: ts.CallExpression, names: Names, stored: ReadonlyMap<string, readonly StoredValue[]>, scope: FileScope): string | null {
    const callee = node.expression;
    const field = memberName(callee, scope);
    if (field === null || !names.relations.includes(field) || !(ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee))) return null;
    return calledRelation(callee.expression, field, names, stored, `.${field}()`);
}

/**
 * A relation member CALLED on `receiver`, judged by every value the receiver may hold: a query written inline is
 * itself, a name holds what `storedQueries` recorded, and any other receiver (a member `holder.q`, `this.q`, an element,
 * a `new`) holds a value the scanner cannot name, unless it is one that is never a query (`(await q).comments()`).
 * `null` for a receiver no relation can be called on, else the hit or none.
 */
function calledRelation(receiver: ts.Expression | null, field: string, names: Names, stored: ReadonlyMap<string, readonly StoredValue[]>, shown: string): string | null {
    let on = receiver === null ? null : unwrap(receiver);
    while (on !== null && ts.isNonNullExpression(on)) on = unwrap(on.expression);
    const values: readonly StoredValue[] = on === null ? [null] : ts.isCallExpression(on) ? [on] : ts.isIdentifier(on) ? stored.get(on.text) ?? [] : holdsNoQuery(on) ? [] : [null];
    if (values.length === 0) return null;
    return relationHit({ consumers: values.map((v) => (v === null ? null : modelOfQuery(v))), claims: [] }, field, names, shown);
}

/** What a receiver may hold, through a conditional's branches, a `??` / `||` / `&&`'s operands and a comma's last. */
function receiverValues(e: ts.Expression, stored: ReadonlyMap<string, readonly StoredValue[]>): StoredValue[] {
    let on = unwrap(e);
    while (ts.isNonNullExpression(on)) on = unwrap(on.expression);
    if (ts.isConditionalExpression(on)) return [...receiverValues(on.whenTrue, stored), ...receiverValues(on.whenFalse, stored)];
    if (ts.isBinaryExpression(on) && LOGICAL_OPERATORS.has(on.operatorToken.kind)) return [...receiverValues(on.left, stored), ...receiverValues(on.right, stored)];
    if (ts.isBinaryExpression(on) && on.operatorToken.kind === ts.SyntaxKind.CommaToken) return receiverValues(on.right, stored);
    if (ts.isCallExpression(on)) return [on];
    if (ts.isIdentifier(on)) return [...(stored.get(on.text) ?? [])];
    return holdsNoQuery(on) ? [] : [null];
}

/** Whether a value the scanner recorded is SHOWN to be a query: a delegate's fluent method, or a fluent read the scanner names a model for. */
const isShownQuery = (v: StoredValue): boolean => v !== null && (FLUENT_METHODS.has(calleeName(v) ?? '') || modelOfQuery(v) !== null);

/**
 * A relation member TAKEN OFF a query without being called there (review of round 6): read and kept
 * (`const f = q.comments`), handed back by a getter (`get thread() { return q.thread; }`), handed to a call
 * (`Object.defineProperty(o, 'comments', { value: q.comments })`), or destructured (`const { comments } = q`, a
 * parameter's default, a nested pattern's). Every row's relation data is read exactly this way (`row.comments.length`),
 * so it counts only where the receiver is SHOWN to be a query (one of the values it may hold is a delegate's fluent
 * method); there it is judged by every value it may hold, an unknown included, as the call is (`orUnknown`: a
 * parameter's or a nested pattern's default, whose value may be the argument's instead). The member is no read where
 * it is the callee of the call (`fluentRelationRead` judges that one) or what an assignment writes.
 */
function takenOffQuery(receiver: ts.Expression, field: string, names: Names, stored: ReadonlyMap<string, readonly StoredValue[]>, orUnknown = false): string | null {
    const values = [...receiverValues(receiver, stored), ...(orUnknown ? [null] : [])];
    if (!values.some(isShownQuery)) return null;
    return relationHit({ consumers: values.map((v) => (v === null ? null : modelOfQuery(v))), claims: [] }, field, names, `.${field}`);
}

/** The invocations of a function value: `f.call(…)`, `f.apply(…)`, `f.bind(…)`. */
const INVOKERS = new Set(['call', 'apply', 'bind']);

/**
 * A relation member read off `node` (`x.comments`, `x['thread']`, `x[KEY]`) that is not the callee of its own call:
 * called through `.call` / `.apply` / `.bind` (judged as the call is, on any receiver), or taken off a query
 * (`takenOffQuery`).
 */
function detachedRelationRead(node: ts.PropertyAccessExpression | ts.ElementAccessExpression, names: Names, stored: ReadonlyMap<string, readonly StoredValue[]>, scope: FileScope): string | null {
    const field = memberName(node, scope);
    if (field === null || !names.relations.includes(field)) return null;
    if (ts.isCallExpression(node.parent) && node.parent.expression === node) return null;
    if (isAssignmentTarget(node)) return null;
    const up = node.parent;
    if (ts.isPropertyAccessExpression(up) && up.expression === node && INVOKERS.has(up.name.text) && ts.isCallExpression(up.parent) && up.parent.expression === up) {
        return calledRelation(node.expression, field, names, stored, `.${field}.${up.name.text}()`);
    }
    return takenOffQuery(node.expression, field, names, stored);
}

/** The pattern's key for one binding element: `{ comments }`, `{ comments: f }`, `{ ['thread']: t }`, `{ [KEY]: t }`. */
function bindingKey(element: ts.BindingElement, scope: FileScope): string | null {
    if (element.dotDotDotToken) return null;
    if (element.propertyName) return keyIn(element.propertyName, scope);
    return ts.isIdentifier(element.name) ? element.name.text : null;
}

/**
 * A relation destructured off an object pattern's initializer (`const { comments } = q`): judged as `takenOffQuery`, a
 * parameter's or a nested pattern's default as one value of several (the argument's, the property's).
 */
function destructuredRelationReads(holder: ts.VariableDeclaration | ts.ParameterDeclaration | ts.BindingElement, names: Names, stored: ReadonlyMap<string, readonly StoredValue[]>, scope: FileScope): string[] {
    if (!ts.isObjectBindingPattern(holder.name) || !holder.initializer) return [];
    const hits: string[] = [];
    for (const element of holder.name.elements) {
        const key = bindingKey(element, scope);
        if (key === null || !names.relations.includes(key)) continue;
        const hit = takenOffQuery(holder.initializer, key, names, stored, !ts.isVariableDeclaration(holder));
        if (hit) hits.push(hit);
    }
    return hits;
}

/** The assignments whose value is their right operand when they assign at all: `f ??= x`, `f ||= x`, `f &&= x`. */
const LOGICAL_ASSIGNMENTS: ReadonlySet<ts.SyntaxKind> = new Set([ts.SyntaxKind.QuestionQuestionEqualsToken, ts.SyntaxKind.BarBarEqualsToken, ts.SyntaxKind.AmpersandAmpersandEqualsToken]);
const assignsRight = (kind: ts.SyntaxKind): boolean => kind === ts.SyntaxKind.EqualsToken || LOGICAL_ASSIGNMENTS.has(kind);

/**
 * Every name a relation member is taken into, by its text, with the receiver it was taken off (`null`: a parameter's
 * argument, a `for … of` element, a value the scanner cannot name): `const f = q.comments`, `f = q.comments`,
 * `f ??= q.comments` (and `||=`, `&&=`), `const f = q.comments.bind(q)`, `const f = c ? q.comments : noop` (each branch
 * the value may take), a binding's default (`const { x: f = q.comments } = o`, `const [f = q.comments] = a`),
 * `const { comments } = q`, `({ comments: f } = q)`. A call of such a name (`f()`, `comments()`) is a fluent read
 * judged by its receiver as the call written inline is (review of round 6): no row's relation data is a function, so a
 * name holding one that is called holds a query's method.
 */
function relationsTakenIntoNames(sf: ts.SourceFile, names: Names, scope: FileScope): Map<string, Array<{ readonly receiver: ts.Expression | null; readonly field: string }>> {
    const out = new Map<string, Array<{ readonly receiver: ts.Expression | null; readonly field: string }>>();
    const take = (name: string, receiver: ts.Expression | null, field: string) => {
        const list = out.get(name);
        if (list) list.push({ receiver, field });
        else out.set(name, [{ receiver, field }]);
    };
    /**
     * `q.comments`, `q.comments.bind(q)` and the like, in every branch the value may take (a conditional's two, a
     * `??` / `||` / `&&`'s operands, a comma's last, as `storedQueries` reads a value; review of round 7:
     * `const f = p.comments ?? noop; f()` was no read), and an assignment's right operand (`const f = (g = p.comments)`,
     * and `??=`, `||=`, `&&=`; review of round 8): each receiver and field.
     */
    const members = (value: ts.Expression): Array<{ receiver: ts.Expression; field: string }> => {
        let v = unwrap(value);
        if (ts.isConditionalExpression(v)) return [...members(v.whenTrue), ...members(v.whenFalse)];
        if (ts.isBinaryExpression(v) && LOGICAL_OPERATORS.has(v.operatorToken.kind)) return [...members(v.left), ...members(v.right)];
        if (ts.isBinaryExpression(v) && v.operatorToken.kind === ts.SyntaxKind.CommaToken) return members(v.right);
        if (ts.isBinaryExpression(v) && assignsRight(v.operatorToken.kind)) return members(v.right);
        if (ts.isCallExpression(v) && ts.isPropertyAccessExpression(v.expression) && v.expression.name.text === 'bind') v = unwrap(v.expression.expression);
        if (!(ts.isPropertyAccessExpression(v) || ts.isElementAccessExpression(v))) return [];
        const field = memberName(v, scope);
        return field !== null && names.relations.includes(field) ? [{ receiver: v.expression, field }] : [];
    };
    /** A pattern's relation names, taken off each receiver it may destructure (a default is one of two: `null`, the argument's or the property's). */
    const pattern = (p: ts.ObjectBindingPattern, receivers: ReadonlyArray<ts.Expression | null>) => {
        for (const element of p.elements) {
            const key = bindingKey(element, scope);
            if (key !== null && names.relations.includes(key) && ts.isIdentifier(element.name)) for (const r of receivers) take(element.name.text, r, key);
            if (ts.isObjectBindingPattern(element.name)) pattern(element.name, element.initializer ? [element.initializer, null] : [null]);
        }
    };
    const visit = (node: ts.Node) => {
        if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && ts.isIdentifier(node.name) && node.initializer) {
            for (const m of members(node.initializer)) {
                take(node.name.text, m.receiver, m.field);
                if (ts.isParameter(node)) take(node.name.text, null, m.field);
            }
        }
        if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && ts.isObjectBindingPattern(node.name)) {
            pattern(node.name, !node.initializer ? [null] : ts.isParameter(node) ? [node.initializer, null] : [node.initializer]);
        }
        // a binding's default, in an object or an array pattern at any depth (review of round 8)
        if (ts.isBindingElement(node) && ts.isIdentifier(node.name) && node.initializer) for (const m of members(node.initializer)) take(node.name.text, m.receiver, m.field);
        if (ts.isBinaryExpression(node) && assignsRight(node.operatorToken.kind)) {
            const target = unwrap(node.left);
            if (ts.isIdentifier(target)) for (const m of members(node.right)) take(target.text, m.receiver, m.field);
            if (ts.isObjectLiteralExpression(target) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
                for (const p of target.properties) {
                    const key = ts.isShorthandPropertyAssignment(p) ? p.name.text : ts.isPropertyAssignment(p) ? keyIn(p.name, scope) : null;
                    const into = ts.isShorthandPropertyAssignment(p) ? p.name : ts.isPropertyAssignment(p) ? unwrap(p.initializer) : null;
                    if (key !== null && names.relations.includes(key) && into !== null && ts.isIdentifier(into)) take(into.text, node.right, key);
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

/** A call of a name a relation member was taken into (`const f = q.comments; f()`), judged by the receiver it was taken off. */
function calledTakenRelation(node: ts.CallExpression, names: Names, taken: ReadonlyMap<string, ReadonlyArray<{ readonly receiver: ts.Expression | null; readonly field: string }>>, stored: ReadonlyMap<string, readonly StoredValue[]>): string | null {
    let callee = unwrap(node.expression);
    if (ts.isPropertyAccessExpression(callee) && INVOKERS.has(callee.name.text)) callee = unwrap(callee.expression);
    if (!ts.isIdentifier(callee)) return null;
    for (const { receiver, field } of taken.get(callee.text) ?? []) {
        const hit = calledRelation(receiver, field, names, stored, `.${field}()`);
        if (hit) return hit;
    }
    return null;
}

/**
 * A relation field written INTO a shape after it was built (`const READ: Prisma.BookInclude = {}; READ.comments = true;`,
 * the conditional include's idiom): a read when its value is `true`, `{}` or a nested read's arguments, or one the scanner
 * cannot see into written to an object a Prisma type names or a query is handed; never `false` (or another value no
 * shape takes), a plain object literal of other keys, or a write to a filter or a write (`where.comments = { some: {} }`).
 * Judged by every place the shape it is written into is handed.
 */
function memberAssignmentRead(node: ts.BinaryExpression, names: Names, scope: FileScope): string | null {
    if (!isAssignmentTarget(node.left) || !(ts.isPropertyAccessExpression(node.left) || ts.isElementAccessExpression(node.left))) return null;
    const field = memberName(node.left, scope);
    if (field === null || !names.relations.includes(field)) return null;
    const target = unwrap(node.left.expression);
    const targetKey = ts.isIdentifier(target) ? target.text : ts.isPropertyAccessExpression(target) ? target.name.text : null;
    if (targetKey !== null && NOT_A_READ_KEYS.has(targetKey)) return null;
    const value = unwrap(node.right);
    if (isNoReadLiteral(value)) return null;
    if (ts.isObjectLiteralExpression(value) && value.properties.length > 0 && !value.properties.some((p) => ts.isSpreadAssignment(p) || RELATION_READ_ARGS.has(keyOf(p.name) ?? ''))) return null;
    const decls = ts.isIdentifier(target) ? scope.decls.get(target.text) ?? [] : [];
    const each = decls.map((d) => judgeVariable(d, scope));
    const judgement: Judgement = each.length > 0 ? { consumers: each.flatMap((j) => j.consumers), claims: each.flatMap((j) => j.claims) } : UNKNOWN;
    // `true`, `{}` or a nested read's arguments say "read shape" by themselves; a value the scanner cannot see into
    // (`row.thread = thread`) counts only where the object written to is shown to be one: a Prisma type names it, or it
    // is handed to a query.
    const plainRead = value.kind === ts.SyntaxKind.TrueKeyword || ts.isObjectLiteralExpression(value);
    if (!plainRead && judgement.claims.length === 0 && !judgement.consumers.some((c) => c !== null)) return null;
    return relationHit(judgement, field, names, `{${field}}`);
}

/**
 * A Prisma delegate reached at `node`, however it is spelt (final review, tests-5): `db.comment`, `db?.comment`,
 * `db['comment']`, `db[KEY]` (a `const` of the file), each past parentheses, `as`, `satisfies` and `!`; or destructured,
 * `const { comment } = db`, `({ commentThread: t }: Db) => …`. A member of that name that is CALLED
 * (`COLLAB_API.comment(slug, …)`, a URL builder) or written to is no delegate; any other use of it is one, read,
 * stored or passed on, since that is how a delegate reaches the call that reads it. `null` for no delegate.
 */
function delegateAccess(node: ts.Node, names: Names, scope: FileScope): string | null {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        const name = memberName(node, scope);
        if (name === null || !names.delegates.includes(name)) return null;
        let at: ts.Node = node;
        let up = node.parent;
        while (up && (ts.isParenthesizedExpression(up) || ts.isAsExpression(up) || ts.isSatisfiesExpression(up) || ts.isNonNullExpression(up) || ts.isTypeAssertionExpression(up))) {
            at = up;
            up = up.parent;
        }
        if (up && ts.isCallExpression(up) && up.expression === at) return null;
        if (up && ts.isBinaryExpression(up) && up.left === at && up.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && up.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return null;
        return `.${name}`;
    }
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && !node.dotDotDotToken) {
        const key = node.propertyName ? keyIn(node.propertyName, scope) : ts.isIdentifier(node.name) ? node.name.text : null;
        return key !== null && names.delegates.includes(key) ? `.${key}` : null;
    }
    return null;
}

/**
 * One of `names.identifiers` reached by a KEY rather than spelt as an identifier (fs review, tests-5), as the identifier:
 * an element access `ns['CommentRepository']` or `ns[KEY]` (a `const` string of the file, as `memberName` reads a
 * delegate), a destructuring key `const { ['CommentRepository']: R } = ns`, an import or export name written as a string
 * (`import { 'CommentRepository' as R } from …`). `null` for none.
 */
function identifierByKey(node: ts.Node, names: Names, scope: FileScope): string | null {
    let key: string | null = null;
    if (ts.isElementAccessExpression(node)) key = memberName(node, scope);
    else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && node.propertyName !== undefined && !ts.isIdentifier(node.propertyName)) key = keyIn(node.propertyName, scope);
    else if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) {
        const exported = node.propertyName ?? node.name;
        if (ts.isStringLiteral(exported)) key = exported.text;
    }
    return key !== null && names.identifiers.includes(key) ? key : null;
}

/**
 * Where a source takes the WHOLE module that exports `names.identifiers` (fs review, tests-5), as hits: a namespace
 * import whose every use is not a named access of another of its exports (`ns.ShareLinkRepository` is one; `ns[KEY]`,
 * `ns['CommentRepository']`, a key the scanner cannot name, and `ns` passed, spread or re-exported are not), a default
 * import, an `export *` (or `export * as`) of it, and an `import()` or `require()` of it. A use in a type position
 * (`typeof ns.X`) carries no value. The module is found by `resolveSpecifier`, the bundlers' spellings.
 */
function wholeDefinerTaken(sf: ts.SourceFile, names: Names, scope: FileScope): string[] {
    const from = path.isAbsolute(sf.fileName) ? sf.fileName : abs(sf.fileName);
    const isDefiner = (spec: ts.Expression | undefined): spec is ts.StringLiteralLike => spec !== undefined && ts.isStringLiteralLike(spec) && resolveSpecifier(spec.text, from) === abs(names.definer);
    const definerName = path.posix.basename(names.definer);
    const hits: string[] = [];
    const namespaces = new Set<string>();
    for (const statement of sf.statements) {
        if (ts.isImportDeclaration(statement) && isDefiner(statement.moduleSpecifier)) {
            const clause = statement.importClause;
            if (!clause || clause.isTypeOnly) continue;
            if (clause.name) hits.push(`default import of ${definerName}`);
            if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) namespaces.add(clause.namedBindings.name.text);
        } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && isDefiner(statement.moduleSpecifier) && (statement.exportClause === undefined || ts.isNamespaceExport(statement.exportClause))) {
            hits.push(`export * from ${definerName}`);
        }
    }
    const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && node.arguments.length === 1 && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) && isDefiner(node.arguments[0])) {
            hits.push(`import(${definerName})`);
        }
        if (ts.isIdentifier(node) && namespaces.has(node.text) && !ts.isNamespaceImport(node.parent) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
            const p = node.parent;
            const member = (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) && p.expression === node ? memberName(p, scope) : null;
            const anotherExport = member !== null && !names.identifiers.includes(member);
            const typeOnly = ts.isTypeQueryNode(p) || (ts.isQualifiedName(p) && p.left === node);
            if (!anotherExport && !typeOnly) hits.push(`* as ${node.text}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return hits;
}

/**
 * Where a source names any of `names` in code (never in a comment): an identifier, the identifier by a key, the whole
 * module that exports it, a delegate access, a quoted table in a literal, a relation field in a read shape.
 */
export function namesIn(source: string, names: Names, fileName = 'x.ts'): string[] {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const hits: string[] = [];
    const tableRe = new RegExp(`"(${names.tables.join('|')})"`);
    const scope = fileScopeOf(sf);
    const stored = storedQueries(sf, scope);
    const taken = relationsTakenIntoNames(sf, names, scope);
    const zod = zodBindings(sf);
    hits.push(...wholeDefinerTaken(sf, names, scope));
    const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && names.identifiers.includes(node.text)) hits.push(node.text);
        const keyed = identifierByKey(node, names, scope);
        if (keyed) hits.push(keyed);
        if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && names.relations.includes(keyIn(node.name, scope) ?? '') && readsRelation(node, zod)) {
            const field = keyIn(node.name, scope) ?? '';
            const hit = relationHit(ts.isObjectLiteralExpression(node.parent) ? judgeExpression(node.parent, scope) : UNKNOWN, field, names, `{${field}}`);
            if (hit) hits.push(hit);
        }
        if (ts.isBinaryExpression(node)) {
            const written = memberAssignmentRead(node, names, scope);
            if (written) hits.push(written);
        }
        if (ts.isCallExpression(node)) {
            const fluent = fluentRelationRead(node, names, stored, scope) ?? calledTakenRelation(node, names, taken, stored);
            if (fluent) hits.push(fluent);
        }
        if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
            const detached = detachedRelationRead(node, names, stored, scope);
            if (detached) hits.push(detached);
        }
        if (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) hits.push(...destructuredRelationReads(node, names, stored, scope));
        const delegate = delegateAccess(node, names, scope);
        if (delegate) hits.push(delegate);
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
            const m = tableRe.exec(node.text);
            if (m) hits.push(`"${m[1]}"`);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return hits;
}

/**
 * Whether code in `source` names a comment table by the names only a reader of it uses (rule 4): the repository's
 * identifier, spelt or by a key (`identifierByKey`), the whole collaboration repository taken (`wholeDefinerTaken`: a
 * namespace used other than by another repository's name, an `export *`), a delegate access (`db.comment.findMany`,
 * `db['comment']`, `const { comment } = db`: `delegateAccess`), a quoted table in a literal. These are the modules whose
 * importers rule 4 follows; a relation read through another model (`include: { commentThreads: … }`) is caught by the
 * census of `namesIn` hits instead.
 */
function namesCommentTablesIn(source: string, names: Names, fileName: string): boolean {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, /\.[jt]sx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const tableRe = new RegExp(`"(${names.tables.join('|')})"`);
    const scope = fileScopeOf(sf);
    let named = wholeDefinerTaken(sf, names, scope).length > 0;
    const visit = (node: ts.Node) => {
        if (named) return;
        if (ts.isIdentifier(node) && names.identifiers.includes(node.text)) named = true;
        else if (identifierByKey(node, names, scope) !== null) named = true;
        else if (delegateAccess(node, names, scope) !== null) named = true;
        else if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && tableRe.test(node.text)) named = true;
        else ts.forEachChild(node, visit);
    };
    visit(sf);
    return named;
}

/** A `namesIn` hit without its ambiguity note (`{thread} (ambiguous: also …)` → `{thread}`), so a new model's homonym moves no triage. */
const hitKey = (hit: string): string => hit.replace(/ \(ambiguous: [^)]*\)$/, '');

/**
 * Every module on a comment's path (rule 4): `hits` absent, a module that reads comments or uses one that does, with
 * why no comment it holds reaches a model; `hits` present, a module that names a comment as rule 2 reads one but reads
 * none, held to exactly those hits (as `hitKey` gives them).
 */
const COMMENT_PATH: Readonly<Record<string, { readonly why: string; readonly hits?: readonly string[] }>> = {
    'src/app-layer/repositories/collaboration.repository.ts': { why: 'defines CommentRepository; its importers that use it name it, and are listed here' },
    'src/app-layer/repositories/export.repository.ts': { why: 'the workspace export’s readers, a page at a time; imported by the export usecase alone' },
    'src/app-layer/usecases/comments.ts': { why: 'the comments usecase: shown to the book’s members and collaborators, and nothing else (D46)' },
    'src/app-layer/usecases/notification-comments.ts': { why: 'the bell’s comment writer: reads a thread’s writers and ids, writes ids and codes (D49)' },
    'src/app-layer/usecases/presence.ts': { why: 'asks only whether a subject is in the book (CommentRepository.subjectInBook); reads no comment' },
    'src/app-layer/usecases/workspace-export.ts': { why: 'the full export: comments go into the author’s encrypted archive and nowhere else' },
    'src/app/api/w/[workspaceSlug]/export/route.ts': { why: 'the export’s route: streams the archive to the OWNER' },
    'src/app/api/w/[workspaceSlug]/books/[bookId]/comments/route.ts': { why: 'the comments API: a subject’s threads, a new thread' },
    'src/app/api/w/[workspaceSlug]/books/[bookId]/comments/messages/[commentId]/route.ts': { why: 'the comments API: one comment’s edit and delete' },
    'src/app/api/w/[workspaceSlug]/books/[bookId]/comments/threads/[threadId]/route.ts': { why: 'the comments API: a reply, resolve and reopen' },
    'src/app/api/w/[workspaceSlug]/books/[bookId]/presence/route.ts': { why: 'presence: ids only, nothing stored (Phase 7.3)' },
    'src/app/w/[workspaceSlug]/books/[bookId]/comments/page.tsx': { why: 'the book’s comments page, rendered for its reader' },
    'src/components/collaboration/CommentsPanel.tsx': { why: 'client code: renders the comments API’s answer as text in the browser' },
    'src/components/collaboration/BookComments.tsx': { why: 'client code: renders the comments API’s answer as text in the browser' },
    'src/lib/collaboration/api-client.ts': { why: 'client code: the comments API’s URL table and fetches' },
    'src/app/api/w/[workspaceSlug]/books/[bookId]/threads/route.ts': { why: 'a story thread’s response key `{ thread }`, no Prisma read', hits: ['{thread}'] },
    'src/app/api/w/[workspaceSlug]/books/[bookId]/threads/[threadId]/route.ts': { why: 'a story thread’s response key `{ thread }`, no Prisma read', hits: ['{thread}'] },
    'src/app/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/page.tsx': { why: 'the comments panel’s permission prop `{ comments: { canWrite, canResolve } }`, no Prisma read', hits: ['{comments}'] },
    'src/app/w/[workspaceSlug]/books/[bookId]/manuscript/scenes/[sceneId]/page.tsx': { why: 'the comments panel’s permission prop `{ comments: { canWrite, canResolve } }`, no Prisma read', hits: ['{comments}'] },
    'src/components/canvas/tldraw/auto-layout-host.ts': { why: 'the layout’s answer `{ thread: \'worker\' | \'main\' }`: which thread ran dagre', hits: ['{thread}'] },
    'src/lib/continuity/api-client.ts': { why: 'the story-thread API’s response type `{ thread: ThreadView }`', hits: ['{thread}'] },
};

/** The modules rule 4 holds: every first-party source the bundlers read. */
const sourceModules = (p: Population = GIT_POPULATION): string[] => firstPartyModules(p.files);

/** A per-file result, recomputed only when the file's text differs from the one it was computed for (a plant changes one file). */
function memo<T>(compute: (text: string, file: string) => T): (text: string, file: string) => T {
    const cache = new Map<string, { text: string; value: T }>();
    return (text, file) => {
        const hit = cache.get(file);
        if (hit && hit.text === text) return hit.value;
        const value = compute(text, file);
        cache.set(file, { text, value });
        return value;
    };
}
const specifiersIn = memo((text, file) => bundledSpecifiers(text, file));
const commentHitsIn = memo((text, file) => [...new Set(namesIn(text, COMMENT_NAMES, file).map(hitKey))].sort());
const readsCommentTables = memo((text, file) => namesCommentTablesIn(text, COMMENT_NAMES, file));

/** The comment readers by table name and every module that imports one at any depth (the collaboration repository itself seeds nothing: its importers that use CommentRepository name it). */
function commentReaderClosure(modules: readonly string[], textOf: (file: string) => string): Map<string, string | null> {
    const importers = new Map<string, string[]>();
    for (const f of modules) {
        for (const spec of specifiersIn(textOf(f), f)) {
            const target = resolveSpecifier(spec, f);
            if (target !== null) importers.set(target, [...(importers.get(target) ?? []), f]);
        }
    }
    const closure = new Map<string, string | null>();
    const queue = modules.filter((f) => repoRelative(f) !== COLLABORATION_REPOSITORY && readsCommentTables(textOf(f), f));
    for (const f of queue) closure.set(f, null);
    for (let i = 0; i < queue.length; i++) {
        for (const importer of importers.get(queue[i]) ?? []) {
            if (closure.has(importer)) continue;
            closure.set(importer, queue[i]);
            queue.push(importer);
        }
    }
    return closure;
}

/** Rule 4's problems over a population: every namer and every importer of a reader listed, a listed non-reader held to its hits, nothing stale. */
function commentPathNotHeld(modules: readonly string[], textOf: (file: string) => string, held: typeof COMMENT_PATH = COMMENT_PATH): string[] {
    const out: string[] = [];
    const hitsOf = new Map(modules.map((f) => [repoRelative(f), commentHitsIn(textOf(f), f)] as const));
    const closure = commentReaderClosure(modules, textOf);
    const via = (f: string): string => {
        const chain: string[] = [];
        for (let at: string | null | undefined = f; at; at = closure.get(at)) chain.push(repoRelative(at));
        return chain.join(' ← ');
    };
    for (const [rel, hits] of hitsOf) {
        const entry = held[rel];
        if (hits.length > 0 && entry === undefined) out.push(`${rel}: names a comment (${hits.join(', ')}) and is not listed in COMMENT_PATH`);
        if (entry?.hits !== undefined && JSON.stringify(hits) !== JSON.stringify([...entry.hits].sort())) out.push(`${rel}: listed as naming no comment with ${JSON.stringify(entry.hits)}, but names ${JSON.stringify(hits)}`);
    }
    for (const f of closure.keys()) {
        const rel = repoRelative(f);
        if (held[rel] === undefined) out.push(`${rel}: reaches a comment reader (${via(f)}) and is not listed in COMMENT_PATH`);
        else if (held[rel].hits !== undefined) out.push(`${rel}: reaches a comment reader (${via(f)}) but is listed as naming no comment`);
    }
    const onPath = new Set([...[...hitsOf].filter(([, hits]) => hits.length > 0).map(([rel]) => rel), ...[...closure.keys()].map(repoRelative)]);
    for (const rel of Object.keys(held)) if (!onPath.has(rel)) out.push(`${rel}: listed in COMMENT_PATH, but names no comment and reaches no reader`);
    return out.sort();
}

describe('comments never reach a model, and no model module reads the editor queue (D46)', () => {
    const models = modelModules();

    it('finds the model layer and the comments usecase (a guard that found none would pass vacuously)', () => {
        expect(MODEL_CORE.filter((f) => !fs.existsSync(abs(f)))).toEqual([]);
        expect(models.length).toBeGreaterThanOrEqual(10);
        expect(models).toContain('src/lib/enrichment/model-seam.ts');
        expect(models).toContain('src/lib/interview/compaction-seam.ts');
        expect(fs.existsSync(abs(COMMENTS_USECASE))).toBe(true);
        expect(namesIn(fs.readFileSync(abs(COMMENTS_USECASE), 'utf8'), COMMENT_NAMES)).toContain('CommentRepository');
    });

    it('no model module reaches the comments usecase', () => {
        const reach = reachFrom(models.map(abs));
        expect(reach.reached.has(abs(COMMENTS_USECASE)) ? [reach.via(abs(COMMENTS_USECASE))] : []).toEqual([]);
    });

    it('no module a model module reaches reads a comment', () => {
        const reach = reachFrom(models.map(abs));
        const hits = [...reach.reached.keys()]
            .filter((f) => repoRelative(f) !== COLLABORATION_REPOSITORY && /\.tsx?$/.test(f))
            .map((f) => ({ f, names: namesIn(fs.readFileSync(f, 'utf8'), COMMENT_NAMES, f) }))
            .filter(({ names }) => names.length > 0);
        expect(hits.map(({ f, names }) => `${reach.via(f)}: ${names.join(', ')}`)).toEqual([]);
    });

    it('every module that reads a comment, or uses one that does, is listed with where its comments go: a model path’s usecases included (rule 4)', () => {
        const modules = sourceModules();
        const text = (f: string) => fs.readFileSync(f, 'utf8');
        expect(commentPathNotHeld(modules, text)).toEqual([]);
        // the census reads the tree: it finds the usecase and the export among the readers
        const closure = commentReaderClosure(modules, text);
        expect([abs(COMMENTS_USECASE), abs('src/app-layer/usecases/workspace-export.ts')].filter((f) => !closure.has(f))).toEqual([]);
    });

    it('no model module names the editor queue', () => {
        const hits = models.map((m) => ({ m, names: namesIn(fs.readFileSync(abs(m), 'utf8'), QUEUE_NAMES, m) })).filter(({ names }) => names.length > 0);
        expect(hits.map(({ m, names }) => `${m}: ${names.join(', ')}`)).toEqual([]);
    });
});

describe('the scanner sees what it should (planted sources)', () => {
    const THREAD_IN_A_CONSTANT = '{thread} (ambiguous: also StoryThreadProposal.thread, StoryThreadSceneLink.thread)';

    it('finds the repository, a delegate read and a raw table, and nothing in a comment', () => {
        expect(namesIn('import { CommentRepository } from "x"; CommentRepository.list(db);', COMMENT_NAMES)).toEqual(['CommentRepository', 'CommentRepository']);
        expect(namesIn('await db.commentThread.findMany({});', COMMENT_NAMES)).toEqual(['.commentThread']);
        expect(namesIn('await db.$queryRaw`SELECT body FROM "Comment" WHERE 1`;', COMMENT_NAMES)).toEqual(['"Comment"']);
        expect(namesIn('// CommentRepository, db.comment.findMany, "Comment"\nconst x = 1;', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const comment = 1; obj.comment = 2;', COMMENT_NAMES)).toEqual([]);
        // a delegate however it is reached: a literal or a file const key, an optional chain, a wrapper, a destructuring,
        // a store (final review, tests-5); a member of that name that is called (a URL builder) or written is none
        const delegateSpellings: ReadonlyArray<readonly [string, string]> = [
            ["await db['comment'].findMany({ take: 5, select: { body: true } });", '.comment'],
            ["const KEY = 'commentThread'; await db[KEY].findMany({});", '.commentThread'],
            ['await db?.comment?.findMany({});', '.comment'],
            ['await (db.comment as Delegate).findMany({});', '.comment'],
            ['await db.comment!.findMany({});', '.comment'],
            ["await db.comment['findMany']({});", '.comment'],
            ['const { comment } = db; await comment.findMany({});', '.comment'],
            ['const { commentThread: t } = tx; await t.findMany({});', '.commentThread'],
            ['export const f = ({ comment }: Db) => comment.count();', '.comment'],
            ['const c = db.comment; await c.findMany({});', '.comment'],
            ['export const f = (db: Db) => read(db.commentThread);', '.commentThread'],
        ];
        for (const [source, hit] of delegateSpellings) expect([source, namesIn(source, COMMENT_NAMES)]).toEqual([source, [hit]]);
        expect(namesIn("obj['comment'] = 2; obj.commentThread = 3;", COMMENT_NAMES)).toEqual([]);
        // the delegate rule alone (no relation of the name), so a called member is judged by it and nothing else
        const delegateOnly: Names = { identifiers: [], definer: COLLABORATION_REPOSITORY, delegates: ['comment'], tables: [], relations: [] };
        expect(namesIn("const url = API.comment(slug, id); const u2 = API['comment'](slug, id); const u3 = (API.comment as F)(id);", delegateOnly)).toEqual([]);
        expect(namesIn('await db.comment.findMany({});', delegateOnly)).toEqual(['.comment']);
        expect(namesIn("await tx['editorQuestion'].findMany({});", QUEUE_NAMES)).toEqual(['.editorQuestion']);
        expect(namesIn('await tx.editorQuestion.findFirst({});', QUEUE_NAMES)).toEqual(['.editorQuestion']);
        // the repository by a key, and the whole module that exports it (fs review, tests-5)
        const COLLAB = "import * as c from '@/app-layer/repositories/collaboration.repository';\n";
        expect(namesIn(`${COLLAB}const K = 'CommentRepository'; await c[K].threadWriters(db);`, COMMENT_NAMES)).toEqual(['* as c', 'CommentRepository']);
        expect(namesIn(`${COLLAB}await c['CommentRepository'].threadWriters(db);`, COMMENT_NAMES)).toEqual(['* as c', 'CommentRepository']);
        expect(namesIn(`${COLLAB}await c[\`CommentRepository\`].threadWriters(db);`, COMMENT_NAMES)).toEqual(['* as c', 'CommentRepository']);
        expect(namesIn(`${COLLAB}await c['EditorQuestionRepository'].listQueued(db);`, QUEUE_NAMES)).toEqual(['* as c', 'EditorQuestionRepository']);
        expect(namesIn(`${COLLAB}export const all = c;`, COMMENT_NAMES)).toEqual(['* as c']);
        expect(namesIn(`${COLLAB}export const r = c.ShareLinkRepository; export type T = typeof c.InviteRepository;`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn("export * from '@/app-layer/repositories/collaboration.repository';", COMMENT_NAMES)).toEqual(['export * from collaboration.repository.ts']);
        expect(namesIn("export * as collab from '@/app-layer/repositories/collaboration.repository';", COMMENT_NAMES)).toEqual(['export * from collaboration.repository.ts']);
        expect(namesIn("const c = require('@/app-layer/repositories/collaboration.repository');", COMMENT_NAMES)).toEqual(['import(collaboration.repository.ts)']);
        expect(namesIn("import { 'CommentRepository' as R } from '@/app-layer/repositories/collaboration.repository'; R.list();", COMMENT_NAMES)).toEqual(['CommentRepository']);
        expect(namesIn("const K = 'CommentRepository'; const { [K]: R, ['CommentRepository']: S } = repos;", COMMENT_NAMES)).toEqual(['CommentRepository', 'CommentRepository']);
        // a module of another name is not the repository: its namespace is no reader
        expect(namesIn("import * as c from '@/app-layer/repositories/export.repository'; export const all = c;", COMMENT_NAMES)).toEqual([]);
    });

    it('finds a comment read through a relation, inline or held in a constant (A-97), and not a key that is no read', () => {
        expect(COMMENT_NAMES.relations).toEqual(expect.arrayContaining(['commentThreads', 'comments']));
        expect(QUEUE_NAMES.relations).toEqual(expect.arrayContaining(['editorQuestions', 'editorQuestion']));
        expect(namesIn('await db.book.findFirst({ include: { commentThreads: { include: { comments: true } } } });', COMMENT_NAMES)).toEqual(['{commentThreads}', '{comments}']);
        expect(namesIn('await db.book.findFirst({ select: { comments: { select: { body: true } } } });', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const READ = { id: true, comments: { select: { body: true } } } as const;', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn("const shape = { 'commentThreads': true };", COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn('const READ = { editorQuestion: { select: { sessionId: true } } };', QUEUE_NAMES)).toEqual(['{editorQuestion}']);
        expect(namesIn("import { z } from 'zod';\nconst p = { comments: { view: true, write: false } }; const s = z.object({ thread: z.number() });", COMMENT_NAMES)).toEqual([]);
        expect(namesIn('await db.book.findFirst({ where: { comments: { some: {} } } });', COMMENT_NAMES)).toEqual([]);
    });

    it('finds a bounded nested read held in a constant, an empty one, a computed key and the fluent read, and no filter or write', () => {
        expect(namesIn("const READ = { comments: { orderBy: { createdAt: 'asc' }, take: 50 } }; await db.book.findFirst({ include: READ });", COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const READ = { commentThreads: { where: { resolvedAt: null }, skip: 1 } };', COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn('const READ = { comments: {} } satisfies object;', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn("const READ = { ['comments']: true, [`thread`]: { distinct: ['id'] } };", COMMENT_NAMES)).toEqual(['{comments}', THREAD_IN_A_CONSTANT]);
        expect(namesIn('const rows = await db.book.findUnique({ where: { id } }).comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('const rows = await (db.book.findUnique({ where: { id } })).commentThreads({ take: 5 });', COMMENT_NAMES)).toEqual(['.commentThreads()']);
        expect(namesIn('const q = await db.interviewQuestion.findUnique({ where: { id } })?.editorQuestion();', QUEUE_NAMES)).toEqual(['.editorQuestion()']);
        // a relation filter, a nested write, a count's order, a method on a value that is never a query and a member read
        // are no read
        expect(namesIn('await db.book.findMany({ where: { thread: {}, comments: { none: {} } } });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('await db.book.update({ data: { comments: { deleteMany: { where: {} } }, thread: {} } });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn("await db.book.findMany({ orderBy: { comments: { _count: 'desc' } } });", COMMENT_NAMES)).toEqual([]);
        expect(namesIn('export const list = [1]; const n = list.comments(); const m = view().comments;', COMMENT_NAMES)).toEqual([]);
    });

    it('finds a nested read whose value it cannot see into: a constant, a call, a conditional, a spread, a shorthand (round 2)', () => {
        expect(namesIn("const T = { orderBy: { createdAt: 'asc' }, take: 50 } as const; const READ = { id: true, commentThreads: T }; await db.book.findFirst({ include: READ });", COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn('const READ = { commentThreads: threadRead(50) };', COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn('const READ = { comments: cond ? { take: 5 } : false };', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const READ = { comments: { ...BOUNDED } };', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const comments = { take: 5 }; const READ = { comments };', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const READ = { editorQuestions: shapes[0] };', QUEUE_NAMES)).toEqual(['{editorQuestions}']);
        // `false`, a permission bag, a Zod schema key, and the same opaque values in a filter, a write or an order are no read
        expect(namesIn('const READ = { comments: false, commentThreads: { view: canView } };', COMMENT_NAMES)).toEqual([]);
        expect(namesIn("import { z } from 'zod';\nconst S = z.object({ thread: z.number().int(), comments: z.array(Line) }).extend({ commentThreads: X });", COMMENT_NAMES)).toEqual([]);
        expect(namesIn('await db.book.findMany({ where: { comments: FILTER, thread: cond ? a : b }, orderBy: { comments: ORDER } });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('await db.book.update({ data: { comments: nested(), commentThreads: { ...WRITE } } });', COMMENT_NAMES)).toEqual([]);
    });

    it('sees through Object.freeze and Prisma.validator, and exempts only a Zod schema builder the file imports (round 3)', () => {
        // a wrapper that gives its argument back hides nothing: the model seams freeze their constants
        expect(namesIn('const READ = Object.freeze({ commentThreads: T }); await db.book.findFirst({ include: READ });', COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn('const READ = Prisma.validator<Prisma.BookInclude>()({ commentThreads: T });', COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn('await db.book.findFirst({ include: Object.freeze({ comments: SHAPE }) });', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const READ = Object.freeze({ comments: Object.freeze({ take: 5 }) });', COMMENT_NAMES)).toEqual(['{comments}']);
        // ...and a validator's type can add a hit, never exempt one: only the query the shape reaches does
        expect(namesIn('const READ = Prisma.validator<Prisma.StoryThreadProposalInclude>()({ thread: true });', COMMENT_NAMES)).toEqual([THREAD_IN_A_CONSTANT]);
        expect(namesIn('const READ = Prisma.validator<Prisma.StoryThreadProposalInclude>()({ thread: true }); await db.storyThreadProposal.findMany({ include: READ });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const READ = Prisma.validator<Prisma.CommentInclude>()({ thread: true });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('const READ = Object.freeze({ thread: true });', COMMENT_NAMES)).toEqual([THREAD_IN_A_CONSTANT]);
        // any other call may hand its object to a query
        expect(namesIn('const READ = pick({ commentThreads: T }); const R2 = new Shape({ comments: SHAPE });', COMMENT_NAMES)).toEqual(['{commentThreads}', '{comments}']);
        // a Zod builder is exempt only when the file imports it from Zod as a value, under whatever local name
        expect(namesIn("import { z as zod } from 'zod';\nconst S = zod.object({ thread: zod.number() });", COMMENT_NAMES)).toEqual([]);
        expect(namesIn("import * as z from 'zod/v4';\nconst S = z.object({ comments: z.array(Line) }).partial();", COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const z = helpers; const S = z.object({ commentThreads: T });', COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn("import type { z } from 'zod';\nconst S = z.object({ commentThreads: T });", COMMENT_NAMES)).toEqual(['{commentThreads}']);
    });

    it('finds the fluent read on a stored query, and none on a stored value that is no query (round 2)', () => {
        expect(namesIn('const q = db.book.findUnique({ where: { id } }); await q.comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('const q = (tx.bibleElement.findFirst({ where: { id } }) as Q); const t = await q.commentThreads({ take: 5 });', COMMENT_NAMES)).toEqual(['.commentThreads()']);
        expect(namesIn('const q = db.question.findUniqueOrThrow({ where: { id } }); await q?.editorQuestion();', QUEUE_NAMES)).toEqual(['.editorQuestion()']);
        // an awaited row, an array and an object of methods and literals are never a query...
        expect(namesIn('const row = await db.book.findUnique({ where: { id } }); row.comments(); const xs = [row]; xs.comments(); const o = { n: 1, comments() { return 1; } }; o.comments();', COMMENT_NAMES)).toEqual([]);
        // ...while an object spread from a query, holding one of its methods, or given one afterwards may be one (and the
        // method taken off the query is itself a hit, review of round 6)
        expect(namesIn('const q = db.book.findUnique({ where: { id } }); const o = { ...q }; o.comments(); const p = { comments: q.comments }; p.comments(); const r = {}; r.comments = q.comments; r.comments();', COMMENT_NAMES)).toEqual(['.comments()', '{comments}', '.comments', '.comments()', '.comments', '.comments()']);
        // ...while a call that is no query the scanner can name, or a name it cannot name a value for, is judged as the
        // same call written inline is (review of round 5: `items.filter(f).comments()` was always a hit)
        expect(namesIn('const xs = items.filter(f); xs.comments(); other.comments(); items.filter(f).comments();', COMMENT_NAMES)).toEqual(['.comments()', '.comments()', '.comments()']);
    });

    it('judges `thread` by the query\'s model where it can name one, and says so where it cannot (round 2)', () => {
        // `thread` is Comment's and Notification's relation to CommentThread, and also StoryThreadProposal's and
        // StoryThreadSceneLink's to StoryThread: a continuity read of the latter is no comment read.
        expect(COMMENT_NAMES.relations).toContain('thread');
        expect(namesIn('await db.storyThreadProposal.findMany({ include: { thread: true } });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('await tx.storyThreadSceneLink.findMany({ select: { id: true, thread: { select: { kind: true } } } });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const READ = { thread: { select: { kind: true } } } satisfies Prisma.StoryThreadSceneLinkInclude; await tx.storyThreadSceneLink.findMany({ include: READ });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const q = db.storyThreadProposal.findUnique({ where: { id } }); await q.thread();', COMMENT_NAMES)).toEqual([]);
        // ...while the comment models' `thread` is a comment read, inline, nested, typed or fluent
        expect(namesIn('await db.notification.findMany({ include: { thread: true } });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('await db.book.findFirst({ include: { comments: { include: { thread: true } } } });', COMMENT_NAMES)).toEqual(['{comments}', '{thread}']);
        expect(namesIn('const READ = { thread: true } satisfies Prisma.CommentInclude;', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('await db.notification.findUnique({ where: { id } }).thread();', COMMENT_NAMES)).toEqual(['.thread()']);
        // ...and a constant used nowhere the scanner can name (or typed, and used nowhere) names the homonyms, so the
        // hit explains itself
        expect(namesIn('const READ = { thread: true };', COMMENT_NAMES)).toEqual([THREAD_IN_A_CONSTANT]);
        expect(namesIn('const READ = { thread: { select: { kind: true } } } satisfies Prisma.StoryThreadSceneLinkInclude;', COMMENT_NAMES)).toEqual([THREAD_IN_A_CONSTANT]);
        // a field the query's model does not have fails closed
        expect(namesIn('await db.book.findMany({ include: { thread: true } });', COMMENT_NAMES)).toEqual(['{thread}']);
    });

    it('never lets a type on the way exempt a homonym the query reads as a comment (round 3 of the review)', () => {
        // TypeScript accepts each of these: a StoryThread include is structurally a Notification include
        expect(namesIn('await db.notification.findMany({ include: { thread: true } satisfies Prisma.StoryThreadProposalInclude });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('await db.notification.findMany({ include: Prisma.validator<Prisma.StoryThreadSceneLinkInclude>()({ thread: true }) });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('const READ = { thread: true } satisfies Prisma.StoryThreadProposalInclude; await db.notification.findMany({ include: READ });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('const READ: Prisma.StoryThreadProposalInclude = { thread: true }; await db.notification.findMany({ include: READ });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('const READ = { thread: true } as Prisma.StoryThreadProposalInclude; const ARGS = { include: READ }; await db.notification.findFirst(ARGS);', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('const READ = { thread: true } satisfies Prisma.StoryThreadProposalInclude; await db.notification.findMany({ include: { ...READ } });', COMMENT_NAMES)).toEqual(['{thread}']);
        // a constant is no read only when every use is a query whose model's field is the other one
        expect(namesIn('const READ = { thread: true } satisfies Prisma.StoryThreadProposalInclude; await db.storyThreadProposal.findMany({ include: READ }); await tx.storyThreadProposal.findFirst({ include: READ });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const READ = { thread: true }; const ARGS = { where: {}, include: READ }; await db.storyThreadProposal.findMany(ARGS);', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const READ = { thread: true }; await db.storyThreadProposal.findMany({ include: READ }); await db.notification.findMany({ include: READ });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('const READ = { thread: true }; await db.storyThreadProposal.findMany({ include: READ }); helper(READ);', COMMENT_NAMES)).toEqual([THREAD_IN_A_CONSTANT]);
        expect(namesIn('export const READ = { thread: true }; await db.storyThreadProposal.findMany({ include: READ });', COMMENT_NAMES)).toEqual([THREAD_IN_A_CONSTANT]);
        expect(namesIn('const READ = { thread: true }; await db.storyThreadProposal.findMany({ include: READ }); export { READ as SHAPE };', COMMENT_NAMES)).toEqual([THREAD_IN_A_CONSTANT]);
        expect(namesIn('const READ = { thread: true }; await db.storyThreadProposal.findMany({ include: READ.thread ? READ : {} });', COMMENT_NAMES)).toEqual([THREAD_IN_A_CONSTANT]);
    });

    it('finds the fluent read on a query stored by an assignment or through an alias (round 3 of the review)', () => {
        expect(namesIn('let q; q = db.book.findUnique({ where: { id } }); await q.comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('const q = db.book.findUnique({ where: { id } }); const r = q; await r.comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('let r; const q = db.book.findUnique({ where: { id } }); const s = r; r = (q as Q); await s.commentThreads({ take: 5 });', COMMENT_NAMES)).toEqual(['.commentThreads()']);
        expect(namesIn("const q = db.book.findUnique({ where: { id } }); await q['comments']();", COMMENT_NAMES)).toEqual(['.comments()']);
        // a stored query of a model whose `thread` is StoryThread is no comment read, unless the name is also given another
        expect(namesIn('const q = db.storyThreadProposal.findUnique({ where: { id } }); const r = q; await r.thread();', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('let q = db.storyThreadProposal.findUnique({ where: { id } }); q = db.notification.findUnique({ where: { id } }); await q.thread();', COMMENT_NAMES)).toEqual(['.thread()']);
    });

    it('never exempts a stored query\'s homonym on partial knowledge: every value the name may hold counts (round 4 of the review)', () => {
        const STP = 'db.storyThreadProposal.findUnique({ where: { id } })';
        const NOTIFICATION = 'db.notification.findUnique({ where: { id } })';
        const THREAD_ON_AN_UNKNOWN = '.thread() (ambiguous: also StoryThreadProposal.thread, StoryThreadSceneLink.thread)';
        // a value that is no query the scanner can name, given to the name another way
        expect(namesIn(`let q = ${STP}; q = loadNotificationQuery(id); await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`const q = loadNotificationQuery(id); await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`let q = ${STP}; q ??= loadNotificationQuery(id); await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`let q = ${STP}; q ||= ${NOTIFICATION}; await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`let q = ${STP}; [q] = [loadNotificationQuery(id)]; await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`let q = ${STP}; ({ query: q } = loaded); await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`let q = ${STP}; for (q of loaded) await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        // every branch of a conditional, a `??`, a `||` or an `&&`, inside parentheses or not, and a comma's last operand
        expect(namesIn(`let q = ${STP}; q = cond ? ${NOTIFICATION} : q; await q.thread();`, COMMENT_NAMES)).toEqual(['.thread()']);
        expect(namesIn(`const q = ${STP} || ${NOTIFICATION}; await q.thread();`, COMMENT_NAMES)).toEqual(['.thread()']);
        expect(namesIn(`const q = ok && ${NOTIFICATION}; await q.thread();`, COMMENT_NAMES)).toEqual(['.thread()']);
        expect(namesIn(`const q = (cond ? (${STP} as Q) : ((other ?? ${NOTIFICATION}))); await q.thread();`, COMMENT_NAMES)).toEqual(['.thread()']);
        expect(namesIn(`const q = (log(), ${NOTIFICATION}); await q.thread();`, COMMENT_NAMES)).toEqual(['.thread()']);
        expect(namesIn('const q = cond ? db.book.findUnique({ where: { id } }) : db.book.findFirst({}); await q.comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('const q = db.book.findUnique({ where: { id } }) ?? other; await q.comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('const q = (cond ? (db.book.findUnique({ where: { id } })) : (db.book.findFirst({}))); await q.comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        // the same name bound anywhere else in the file: a parameter, a destructuring, a catch, a `for`, an import, a second
        // declaration, an ambient one, none at all, or a shadowed `undefined`
        expect(namesIn(`const q = ${STP}; const h = (q) => q.thread(); h(${NOTIFICATION});`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`const q = ${STP}; function f({ q }: Args) { return q.thread(); }`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`const q = ${STP}; { const [q] = loaded; await q.thread(); }`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`let q = ${STP}; try { await run(); } catch (q) { await q.thread(); }`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`const q = ${STP}; for (const q of loaded) await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`import { q } from './queries';\nasync function f() { const q = ${STP}; }\nawait q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`const q = ${STP}; function f() { let q; return q?.thread(); }`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`declare let q: Q; q = ${STP}; await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`declare global { let q: Q; }\nq = ${STP}; await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`q = ${STP}; await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`function f() { const undefined = loadNotificationQuery(id); let q = ${STP}; q = undefined; return q.thread(); }`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        // ...while what the name holds is known and every value is StoryThread's, it stays no comment read
        expect(namesIn(`const q = ${STP}; const r = q; await r.thread();`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`const q = cond ? ${STP} : null; await q?.thread();`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`let q = ${STP} ?? db.storyThreadProposal.findFirst({}); q = cond ? q : undefined; await q?.thread();`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`const ok = true; const q = ok && ${STP}; await q.thread();`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`type Load = (q: Q) => void; interface I { m(q: Q): void } const q = ${STP}; await q.thread();`, COMMENT_NAMES)).toEqual([]);
        // an awaited value is never a query (`await` adopts the PrismaPromise), so it adds nothing to what the name holds
        expect(namesIn(`let q = ${STP}; q = await pick(); await q.thread();`, COMMENT_NAMES)).toEqual([]);
        // ...and a name that holds nothing but values that are never a query is no stored query, while a parameter may be
        // handed one (`f(db.book.findUnique(…))`)
        expect(namesIn('const row = await db.book.findUnique({ where: { id } }); row.comments();', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('function f(xs) { return xs.comments(); } f(db.book.findUnique({ where: { id } }));', COMMENT_NAMES)).toEqual(['.comments()']);
        // a receiver that is no name and no inline query (a member, `this`, an element) holds a value the scanner cannot
        // name; an awaited one is never a query, and `!` hides nothing
        expect(namesIn('class C { q = db.book.findUnique({ where: { id } }); m() { return this.q.comments(); } }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn(`holder.q = ${NOTIFICATION}; await holder.q.thread(); await queries[0].thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN, THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`export {};\nconst q = ${STP}; await (await q).thread(); await q!.thread();`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`const q = ${NOTIFICATION}; await q!.thread();`, COMMENT_NAMES)).toEqual(['.thread()']);
    });

    it('never exempts a stored query\'s homonym where its one declaration is not the binding every use resolves to (review of round 5)', () => {
        const STP = 'db.storyThreadProposal.findUnique({ where: { id } })';
        const THREAD_ON_AN_UNKNOWN = '.thread() (ambiguous: also StoryThreadProposal.thread, StoryThreadSceneLink.thread)';
        // a read outside the function or block the name is declared in resolves to another binding (a global another
        // file declares, `declare global { var q: … }`), whatever the declaration holds
        expect(namesIn(`function warm() { const q = ${STP}; return q; }\nexport async function read() { return q.thread(); }`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`{ const q = ${STP}; }\nawait q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`for (let q = ${STP}; ; ) break;\nawait q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`switch (k) { case 1: let q = ${STP}; }\nawait q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`function f() { var q = ${STP}; }\nawait q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        // ...and an alias read outside its source's scope is the same unknown
        expect(namesIn(`{ const q = ${STP}; }\nconst r = q; await r.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        // a script's top-level declaration is a global another script may write; a module's is its own
        expect(namesIn(`let q = ${STP}; q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`export {};\nlet q = ${STP}; q.thread();`, COMMENT_NAMES)).toEqual([]);
        // a namespace binds its name too, so the name is declared twice
        expect(namesIn(`namespace N { namespace q { export const thread = () => 0; } export const x = q.thread(); }\nconst q = ${STP}; export {};`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        // ...while every use lies inside the one declaration's scope (`var` reaching its whole function), it stays known
        expect(namesIn(`function f() { const q = ${STP}; return q.thread(); }`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`function f() { if (x) { var q = ${STP}; } return q.thread(); }`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`for (let q = ${STP}; ; ) { await q.thread(); break; }`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`export function f() { const q = ${STP}; const r = q; return r.thread(); }`, COMMENT_NAMES)).toEqual([]);
    });

    it('finds a relation method taken off a query and called elsewhere: a getter, a destructuring, a stored member, a property set by a call (review of round 6)', () => {
        const STP = 'db.storyThreadProposal.findUnique({ where: { id } })';
        const NOTIFICATION = 'db.notification.findUnique({ where: { id } })';
        const THREAD_ON_AN_UNKNOWN = '.thread() (ambiguous: also StoryThreadProposal.thread, StoryThreadSceneLink.thread)';
        // a getter hands back whatever its body returns: the method taken off the query, and the object that holds it
        expect(namesIn(`export {}; const q = ${NOTIFICATION}; const o = { get thread() { return q.thread; } }; await o.thread();`, COMMENT_NAMES)).toEqual(['.thread', THREAD_ON_AN_UNKNOWN]);
        expect(namesIn(`export {}; const o = { get thread() { return load().thread; } }; await o.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        // ...and so may a method that writes into its own object
        expect(namesIn(`export {}; const o = { put(v) { this.thread = v; } }; o.put(source.thread); await o.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        // a relation destructured off a query, by a declaration, a parameter's default, a nested default, or an assignment
        expect(namesIn('export {}; const { comments } = db.book.findUnique({ where: { id } }); await comments();', COMMENT_NAMES)).toEqual(['.comments', '.comments()']);
        expect(namesIn(`export {}; const { thread: t } = ${NOTIFICATION}; await t();`, COMMENT_NAMES)).toEqual(['.thread', '.thread()']);
        expect(namesIn(`export {}; function f({ thread } = ${STP}) { return thread(); }`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN.replace('()', ''), THREAD_ON_AN_UNKNOWN]);
        expect(namesIn('export {}; const { a: { comments } = db.book.findUnique({ where: { id } }) } = x; await comments();', COMMENT_NAMES)).toEqual(['.comments', '.comments()']);
        expect(namesIn('export {}; let comments; ({ comments } = db.book.findUnique({ where: { id } })); await comments();', COMMENT_NAMES)).toEqual(['{comments}', '.comments()']);
        // a relation member read into a name, through `.bind`, and called, on a query or on a receiver the scanner cannot name
        expect(namesIn('export {}; const q = db.book.findUnique({ where: { id } }); const f = q.comments; await f();', COMMENT_NAMES)).toEqual(['.comments', '.comments()']);
        expect(namesIn('export {}; function g(p) { const f = p.comments; return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p) { const f = p.comments.bind(p); return f(); }', COMMENT_NAMES)).toEqual(['.comments.bind()', '.comments()']);
        expect(namesIn('export {}; function g(p) { let f; f = p.comments; return f.call(p); }', COMMENT_NAMES)).toEqual(['.comments()']);
        // ...through every branch the value may take: a conditional's, a `??` / `||` / `&&`'s operands, a comma's last
        // (review of round 7)
        expect(namesIn('export {}; function g(p) { const f = p.comments ?? noop; return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p, c) { const f = c ? p.comments : noop; return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p, c) { const f = c ? noop : (p.commentThreads as F); return f(); }', COMMENT_NAMES)).toEqual(['.commentThreads()']);
        expect(namesIn('export {}; function g(p) { const f = p.comments || noop; return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p, c) { const f = c && p.comments.bind(p); return f(); }', COMMENT_NAMES)).toEqual(['.comments.bind()', '.comments()']);
        expect(namesIn('export {}; function g(p) { const f = (log(), p.comments); return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p, c) { let f; f = c ? p.comments : (d ? noop : p.commentThreads); return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p, c, f = c ? p.comments : noop) { return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; const q = db.book.findUnique({ where: { id } }); const f = q.comments ?? noop; await f();', COMMENT_NAMES)).toEqual(['.comments', '.comments()']);
        // ...through a logical assignment, an assignment's value, and a binding's default (review of round 8)
        expect(namesIn('export {}; function g(p) { let f; f ??= p.comments; return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p) { let f; f ||= p.comments; return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p) { let f = noop; f &&= p.comments.bind(p); return f(); }', COMMENT_NAMES)).toEqual(['.comments.bind()', '.comments()']);
        expect(namesIn('export {}; function g(p) { let h; const f = (h = p.comments); return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p) { const { x: f = p.comments } = {}; return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p, c) { const [f = c ? p.comments : noop] = []; return f(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p, { a: { f = p.commentThreads } } = o) { return f(); }', COMMENT_NAMES)).toEqual(['.commentThreads()']);
        expect(namesIn('export {}; const q = db.book.findUnique({ where: { id } }); let f; f ??= q.comments; await f();', COMMENT_NAMES)).toEqual(['.comments', '.comments()']);
        // ...and a branch's member that is a row's data, or a StoryThread query's own `thread`, is still no read
        expect(namesIn('export {}; const row = await db.book.findUnique({ where: { id } }); const f = row.comments ?? noop; f();', COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`export {}; const q = ${STP}; const f = c ? q.thread : noop; await f();`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn('export {}; const row = await db.book.findUnique({ where: { id } }); let f; f ??= row.comments; const { x: g = row.comments } = {}; f(); g();', COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`export {}; const q = ${STP}; let f; f ||= q.thread; await f();`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn('export {}; function g({ comments }) { return comments(); }', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; for (const { comments } of queries) await comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn('export {}; function g(p) { return p.comments.call(p); }', COMMENT_NAMES)).toEqual(['.comments.call()']);
        expect(namesIn('export {}; const q = db.book.findUnique({ where: { id } }); await (q.comments)();', COMMENT_NAMES)).toEqual(['.comments']);
        // a name handed to a call may come back holding a query's methods
        expect(namesIn("export {}; const q = db.book.findUnique({ where: { id } }); const o = {}; Object.defineProperty(o, 'comments', { value: q.comments }); await o.comments();", COMMENT_NAMES)).toEqual(['.comments', '.comments()']);
        expect(namesIn('export {}; const o = {}; Object.assign(o, db.book.findUnique({ where: { id } })); await o.comments();', COMMENT_NAMES)).toEqual(['.comments()']);
        expect(namesIn(`export {}; const q = ${STP}; patch(q); await q.thread();`, COMMENT_NAMES)).toEqual([THREAD_ON_AN_UNKNOWN]);
        // ...while a row's relation data, read off an awaited row or a value not shown to be a query, is no read, nor is a
        // StoryThread query's own `thread` taken off it, nor a method of an object that never uses `this`
        expect(namesIn('export {}; const row = await db.book.findUnique({ where: { id } }); const n = row.comments.length; const { comments } = row; use(comments);', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('export {}; function g(p) { const { thread } = p; return p.comments.length + thread.title; }', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('export {}; const { comments } = await db.book.findUnique({ where: { id } }); use(comments);', COMMENT_NAMES)).toEqual([]);
        expect(namesIn(`export {}; const q = ${STP}; const t = q.thread; const { thread } = q;`, COMMENT_NAMES)).toEqual([]);
        expect(namesIn('export {}; const o = { n: 1, comments() { return 1; }, set thread(v) { void v; } }; o.comments();', COMMENT_NAMES)).toEqual([]);
    });

    it('finds a field written into a shape after it was built, and a computed key a const names (round 3 of the review)', () => {
        expect(namesIn('const READ: Prisma.BookInclude = {}; READ.comments = true; await db.book.findFirst({ include: READ });', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn("const READ = {} as Prisma.BookInclude; READ['commentThreads'] = { take: 5 };", COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn('const include: Prisma.BookInclude = {}; if (x) include.comments = SHAPE; await db.book.findMany({ include });', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const READ = {}; READ.comments = BOUNDED; await db.book.findMany({ include: READ });', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const READ = {}; READ.thread = true; await db.notification.findMany({ include: READ });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn('const READ: Prisma.StoryThreadProposalInclude = {}; READ.thread = true; await db.notification.findMany({ include: READ });', COMMENT_NAMES)).toEqual(['{thread}']);
        expect(namesIn("const KEY = 'comments'; const READ = { [KEY]: true };", COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn("const KEY = 'commentThreads'; const q = db.book.findUnique({ where: { id } }); await q[KEY]();", COMMENT_NAMES)).toEqual(['.commentThreads()']);
        // `false`, a filter's or a write's object, StoryThread's own `thread`, and a plain object's field are no read
        expect(namesIn('const READ: Prisma.BookInclude = {}; READ.comments = false;', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const where: Prisma.BookWhereInput = {}; where.comments = { some: {} }; args.data.comments = X;', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const READ: Prisma.StoryThreadProposalInclude = {}; READ.thread = true; await db.storyThreadProposal.findMany({ include: READ });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const result = { id }; result.thread = thread; row.comment = text; return result;', COMMENT_NAMES)).toEqual([]);
    });
});

describe('rule 4 holds the upstream side (final review, tests-5: planted sources)', () => {
    const modules = sourceModules();
    const real = (f: string) => fs.readFileSync(f, 'utf8');
    const ROUNDS = abs('src/app-layer/usecases/interview-rounds.ts');
    const RECONCILE = abs('src/app-layer/usecases/enrichment-reconcile.ts');
    const planted = (file: string, extra: string) => (f: string) => (f === file ? `${real(f)}\n${extra}\n` : real(f));

    it('a desktop module that reads a comment, or reaches a reader, fails by its file name, and one that imports a model core is a model module (Phase 10.1)', () => {
        const p = withPlants({
            'desktop/x.ts': 'export const read = (db: Db) => db.comment.findMany({ take: 5 });',
            'desktop/y.mts': "import { listThreads } from '../src/app-layer/usecases/comments';\nvoid listThreads;",
            'desktop/seam.ts': "import { callStructured } from '../src/app-layer/usecases/model-calls';\nvoid callStructured;",
        });
        expect(commentPathNotHeld(sourceModules(p), p.textOf).map((line) => line.split(' ').slice(0, 3).join(' '))).toEqual(['desktop/x.ts: names a', 'desktop/x.ts: reaches a', 'desktop/y.mts: reaches a']);
        expect(modelModules(p)).toContain('desktop/seam.ts');
    });

    it('finds a model call’s data gatherer that reads comments, however it reads them', () => {
        expect(fs.existsSync(ROUNDS) && fs.existsSync(RECONCILE)).toBe(true);
        const cases: ReadonlyArray<readonly [string, string, string, string]> = [
            // the review's plants: the usecases that build the question generator's and the reconciler's input
            ['the repository, in the round builder', ROUNDS, "import { CommentRepository as PlantedComments } from '@/app-layer/repositories/collaboration.repository';\nexport const plantedThreads = PlantedComments;", 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['the comments usecase, in the reconciler', RECONCILE, "import { listThreads as plantedThreads } from '@/app-layer/usecases/comments';\nexport const plantedRead = plantedThreads;", 'src/app-layer/usecases/enrichment-reconcile.ts: reaches a comment reader'],
            ['a relation read through another model', ROUNDS, 'export const plantedRead = (db: Db, id: string) => db.bibleElement.findFirst({ where: { id }, include: { commentThreads: { include: { comments: true } } } });', 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['a delegate read', RECONCILE, 'export const plantedRead = (db: Db) => db.comment.findMany({ take: 5 });', 'src/app-layer/usecases/enrichment-reconcile.ts: names a comment'],
            // the review of the repair: a delegate by a bracket, destructured, or stored before it is read
            ['the comments usecase by an output extension', RECONCILE, "import { listThreads as plantedThreads } from './comments.jsx';\nexport const plantedRead = plantedThreads;", 'src/app-layer/usecases/enrichment-reconcile.ts: reaches a comment reader'],
            ['a delegate by a bracket', ROUNDS, "export const plantedRead = (db: Db) => db['comment'].findMany({ take: 5, select: { body: true } });", 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['a destructured delegate', RECONCILE, 'export const plantedRead = ({ commentThread }: Db) => commentThread.findMany({ take: 5 });', 'src/app-layer/usecases/enrichment-reconcile.ts: names a comment'],
            ['a stored delegate', ROUNDS, 'export const plantedRead = (db: Db) => { const c = db.comment; return c.findMany({ take: 5 }); };', 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['the table in SQL', ROUNDS, 'export const plantedRead = (db: Db) => db.$queryRaw`SELECT body FROM "Comment"`;', 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['the export’s readers', RECONCILE, "import { ExportRepository as PlantedExport } from '@/app-layer/repositories/export.repository';\nexport const plantedRead = PlantedExport;", 'src/app-layer/usecases/enrichment-reconcile.ts: reaches a comment reader'],
            // the fs review's plants: the repository reached through a namespace by a key, a `const` of the file or a literal
            ['the repository by a namespace and a const key', ROUNDS, `import * as plantedCollab from '@/app-layer/repositories/collaboration.repository';\nconst PLANTED_KEY = 'CommentRepository';\nexport const plantedRead = (db: Db, ws: string, id: string) => plantedCollab[PLANTED_KEY].threadWriters(db, ws, id, 5);`, 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['the repository by a namespace and a literal key', ROUNDS, "import * as plantedCollab from '@/app-layer/repositories/collaboration.repository';\nexport const plantedRead = (db: Db, ws: string, id: string) => plantedCollab['CommentRepository'].threadWriters(db, ws, id, 5);", 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['the repository by a namespace and a key the scanner cannot name', ROUNDS, "import * as plantedCollab from '@/app-layer/repositories/collaboration.repository';\nexport const plantedRead = (k: 'CommentRepository') => plantedCollab[k];", 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['the namespace handed on', ROUNDS, "import * as plantedCollab from '@/app-layer/repositories/collaboration.repository';\nexport const plantedRead = Object.values(plantedCollab);", 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['the whole repository re-exported', RECONCILE, "export * from '@/app-layer/repositories/collaboration.repository';", 'src/app-layer/usecases/enrichment-reconcile.ts: names a comment'],
            ['the repository by an import()', RECONCILE, "export const plantedRead = async () => (await import('../repositories/collaboration.repository')).ShareLinkRepository;", 'src/app-layer/usecases/enrichment-reconcile.ts: names a comment'],
            ['the identifier as a string import name', ROUNDS, "import { 'CommentRepository' as PlantedComments } from '@/app-layer/repositories/collaboration.repository';\nexport const plantedRead = PlantedComments;", 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
            ['the identifier by a destructuring key', ROUNDS, "import { BookGrantRepository } from '@/app-layer/repositories/collaboration.repository';\nconst PLANTED_KEY = 'CommentRepository';\nexport const plantedRead = (repos: Record<string, unknown>) => { const { [PLANTED_KEY]: c } = repos; return [c, BookGrantRepository]; };", 'src/app-layer/usecases/interview-rounds.ts: names a comment'],
        ];
        for (const [what, file, extra, line] of cases) {
            const problems = commentPathNotHeld(modules, planted(file, extra));
            expect([what, problems.some((p) => p.startsWith(line))]).toEqual([what, true]);
        }
    });

    it('lets a namespace of the collaboration repository through only when every use names another of its repositories (fs review, tests-5)', () => {
        const another = "import * as plantedCollab from '@/app-layer/repositories/collaboration.repository';\nconst PLANTED_KEY = 'ShareLinkRepository';\nexport const plantedRead = [plantedCollab.ShareLinkRepository, plantedCollab['InviteRepository'], plantedCollab[PLANTED_KEY]];\nexport type Planted = typeof plantedCollab.BookGrantRepository;";
        expect(commentPathNotHeld(modules, planted(ROUNDS, another))).toEqual([]);
        expect(namesIn(another, COMMENT_NAMES, ROUNDS)).toEqual([]);
    });

    it('holds a module listed as naming no comment to its hits, and refuses a stale entry', () => {
        const ELEMENT_PAGE = abs('src/app/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/page.tsx');
        expect(commentPathNotHeld(modules, planted(ELEMENT_PAGE, 'export const plantedRead = (db: Db) => db.book.findFirst({ include: { commentThreads: true } });')).some((p) => p.startsWith('src/app/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/page.tsx: listed as naming no comment'))).toBe(true);
        expect(commentPathNotHeld(modules, real, { ...COMMENT_PATH, 'src/app-layer/usecases/interviews.ts': { why: 'stale' } })).toEqual(['src/app-layer/usecases/interviews.ts: listed in COMMENT_PATH, but names no comment and reaches no reader']);
        // and a reader's importer listed as naming no comment is refused too
        expect(commentPathNotHeld(modules, real, { ...COMMENT_PATH, 'src/app/api/w/[workspaceSlug]/export/route.ts': { why: 'x', hits: [] } })).toEqual(
            expect.arrayContaining([expect.stringMatching(/^src\/app\/api\/w\/\[workspaceSlug\]\/export\/route\.ts: reaches a comment reader .* but is listed as naming no comment$/)]),
        );
    });
});
