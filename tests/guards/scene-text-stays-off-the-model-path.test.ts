/**
 * D3: NO MODEL OUTPUT IS EVER WRITTEN TO A SCENE'S TEXT (Phase 5.1) — held by
 * structure, not by care.
 *
 * A scene's text column (and a version of it) is written by ONE module, the
 * scene text writer `src/app-layer/usecases/manuscript-text.ts`:
 *
 *   1. the repository methods that write the text — `ManuscriptSceneRepository`
 *      `.setText` / `.createScenes`, `SceneVersionRepository.create` /
 *      `.createMany` — are reached from that module and nowhere else: outside
 *      the writer and the repository, the two repository objects are used
 *      ONLY as `Object.readMethod` (never aliased, destructured, indexed,
 *      passed as a value or re-exported, so no alias can carry a text method
 *      past the check); inside the repository only those methods put `text`
 *      in a write's `data`; no other file writes the scene or version table
 *      through Prisma, directly or as a NESTED write through a relation
 *      (`chapter.update({ data: { scenes: { update … } } })`); and no raw
 *      SQL anywhere in src inserts a scene or a version, writes a version, or
 *      sets a scene's text;
 *   2. the writer's functions are taken only by the modules listed here (the
 *      scene usecases: autosave, checkpoint, restore; the import), by name —
 *      and THEIR text-writing usecases (`saveSceneText`, `checkpointScene`,
 *      `restoreSceneVersion`, `confirmManuscriptImport`) only by their own
 *      route handlers, the HTTP boundary where the author's request arrives,
 *      so no model-path module can call a text-writing usecase either;
 *   3. NOTHING on that write path — the writer, its callers, and everything
 *      they reach through their imports, as the bundler sees them — reaches the
 *      model layer: the SDK's one file, `callStructured`, the server-tool loop,
 *      the model stub, the model-calls usecase, or any feature's model seam;
 *   4. and the research acceptance, which writes a finding to a scene's NOTE
 *      (`manuscript-notes.ts`), reaches neither the text writer nor its methods;
 *   5. and the PROSE CHECKS (Phase 5.2, D34) — the engine and its rules, the
 *      job, the reads, the scheduler, the editor's notes and suggestion mark —
 *      reach no model module and neither the text writer nor a text method:
 *      a note is computed by code and a suggestion is applied only by the
 *      author, in the editor, through its autosave;
 *   6. and the DRAFT HELD AGAINST THE BIBLE (Phase 5.3, D35) — the nightly
 *      reading of each scene (it calls a model: it READS the text and writes
 *      only facts and proposals), the mismatch and plant / pay decisions, the
 *      scene interview's reconcile and its acceptance, and the scene CARD
 *      writer — reach neither the text writer nor a text-writing method; and
 *      the card writer, which an accepted proposal reaches, reaches no model
 *      module either: "Grill me on this scene" fills the card, never the prose;
 *   7. and the RECOMBINATION PLANS (Phase 8.3, D55): the composition, the check,
 *      the pins, the plan usecases and their repository reach no model module
 *      (but through the catalogue mount gate's record mode, which calls none)
 *      and neither the text writer nor a text-writing method: a plan is the
 *      author's codes and bindings, and the check is code over the book.
 *
 * So a model can shape what is asked, proposed or noted, and cannot reach the
 * code that stores a scene's prose. A new caller of the writer fails here by
 * name; a new import that brings the model layer onto the path fails with the
 * chain that brought it. The checker is proved against planted sources below.
 *
 * WHAT THIS GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23): honest
 * mistakes, the ordinary code an honest contributor or an assistant might
 * write. A deliberate author with commit access, who could as well edit this
 * guard, is caught by review and the merge rules, not here: the shapes the
 * audit's reviews built to get past it are listed in issue #194, and the guard
 * is not tightened against them. A form ordinary code takes that slips past it
 * is a gap to close.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { reachFrom, resolveSpecifier, specifiersOf } from '../helpers/client-import-graph';
import { codeModuleFiles, isCodeModule, REPO_ROOT, repoFiles, repoRelative } from '../helpers/repo-files';

const SEAM = 'src/app-layer/usecases/manuscript-text.ts';
const SEAM_WRITERS = ['writeSceneText', 'checkpointSceneText', 'restoreSceneText', 'createImportedScenes'];
/** The modules allowed to take a writer: the scene usecases and the import. */
const ALLOWED_CALLERS = ['src/app-layer/usecases/manuscript-scenes.ts', 'src/app-layer/usecases/manuscript-import.ts'];
const REPOSITORY = 'src/app-layer/repositories/manuscript.repository.ts';
/** The text-writing methods, by the repository object that holds them. */
const TEXT_METHODS: ReadonlyArray<[string, string]> = [
    ['ManuscriptSceneRepository', 'setText'],
    ['ManuscriptSceneRepository', 'createScenes'],
    ['SceneVersionRepository', 'create'],
    ['SceneVersionRepository', 'createMany'],
];
/** The research acceptance and the note writer: they write a scene's NOTE, never its text. */
const NOTE_PATH = ['src/app-layer/usecases/research-review.ts', 'src/app-layer/usecases/manuscript-notes.ts'];
/** The callers' text-writing usecases, and the only modules allowed to take each (the route handlers: the author's request). */
const ROUTES = 'src/app/api/w/[workspaceSlug]/books/[bookId]/manuscript';
const TEXT_USECASES: ReadonlyArray<{ module: string; names: readonly string[]; takers: readonly string[] }> = [
    {
        module: 'src/app-layer/usecases/manuscript-scenes.ts',
        names: ['saveSceneText', 'checkpointScene', 'restoreSceneVersion'],
        takers: [`${ROUTES}/scenes/[sceneId]/text/route.ts`, `${ROUTES}/scenes/[sceneId]/checkpoint/route.ts`, `${ROUTES}/scenes/[sceneId]/versions/[versionNumber]/restore/route.ts`],
    },
    { module: 'src/app-layer/usecases/manuscript-import.ts', names: ['confirmManuscriptImport'], takers: [`${ROUTES}/import/route.ts`] },
];
/** The relation fields that reach the scene or version table (a nested write through one writes it), read from the schema. */
function relationFieldsToTextTables(): string[] {
    const out = new Set<string>();
    for (const f of repoFiles({ under: 'prisma/schema', extensions: ['.prisma'] })) {
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
            const m = /^\s+(\w+)\s+(?:ManuscriptScene|SceneVersion)(?:\[\]|\?)?(?:\s|$)/.exec(line);
            if (m) out.add(m[1]);
        }
    }
    return [...out];
}
const NESTED_WRITE_KEYS = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'connectOrCreate', 'set']);

/** The model layer's core: the SDK's one file, the structured call, the server-tool loop, the stub, the ledger-bound call. */
const MODEL_CORE = ['src/lib/ai/providers/anthropic.ts', 'src/lib/ai/providers/registry.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts', 'src/lib/ai/model-stub.ts', 'src/app-layer/usecases/model-calls.ts'];

/**
 * EVERY MODEL-CALLING MODULE, derived from the import graph (Phase 5.H-a, roadmap 5.H item 5: D3 re-verified): the
 * core, and every module under src that imports one of them directly, as the bundler resolves its specifiers
 * (`clientForRun`'s file, `callStructured`'s, the server-tool loop's, the stub's, the ledger-bound call's). No module can
 * call a model without importing one of these, so a path that reaches no module of this set reaches no model call —
 * and a NEW feature's seam joins the set by being written, with no list to update. A hand list (the seams found by
 * name) is kept beside it only to prove the derivation misses none of them. Its population is EVERY code module git
 * lists, in every tree and of every code extension (`codeModuleFiles`), and this file's others are every one outside
 * tests/: the bundlers follow a relative import into any tree and read a `.mts` as readily as a `.ts` (repair review
 * of fs: `src/app-layer/usecases/zz-draft-writer.mts`, importing `callStructured` and `restoreSceneText` and imported
 * as `./zz-draft-writer.mjs`, type-checked, linted clean and was bundled, while a population of src/'s `.ts` / `.tsx`
 * did not hold it).
 */
function modelModules(): string[] {
    const core = new Set(MODEL_CORE.map((f) => path.join(REPO_ROOT, f)));
    const importers = codeModuleFiles().filter((f) => specifiersOf(f).some((spec) => {
        const target = resolveSpecifier(spec, f);
        return target !== null && core.has(target);
    }));
    return [...new Set([...MODEL_CORE, ...importers.map(repoRelative)])].sort();
}

/**
 * `import()` / `require()` calls whose specifier is not a literal: an edge the graph cannot see, so a model module
 * reached through one would be missing from both the derivation and the reach (5.H-a review). None may exist in src —
 * but a template that can only name a JSON file (a `.json` tail: the message catalogue, `src/i18n.ts`) loads data,
 * never code, and is not counted.
 */
function computedImports(source: string, fileName = 'x.ts'): number {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    let n = 0;
    const visit = (node: ts.Node): void => {
        if (
            ts.isCallExpression(node) &&
            (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) &&
            !(node.arguments.length >= 1 && ts.isStringLiteralLike(node.arguments[0])) &&
            !(node.arguments.length >= 1 && ts.isTemplateExpression(node.arguments[0]) && node.arguments[0].templateSpans.at(-1)!.literal.text.endsWith('.json'))
        ) {
            n++;
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return n;
}

/** The feature seams found by NAME (the 5.1 guard's list): the derivation above must hold every one. */
function seamsByName(): string[] {
    return repoFiles({ under: 'src', extensions: ['.ts', '.tsx'] })
        .map(repoRelative)
        .filter((f) => /(^|\/)(model-seam|[a-z-]+-seam)\.ts$/.test(f) && fs.readFileSync(path.join(REPO_ROOT, f), 'utf8').includes('callStructured'));
}

const abs = (rel: string) => path.join(REPO_ROOT, rel);
const parse = (file: string, source: string) => ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** Calls `Object.method(` in a source: the repository methods a file calls. */
export function callsOf(source: string, file = 'x.ts'): Array<[string, string]> {
    const out: Array<[string, string]> = [];
    const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression)) {
            out.push([n.expression.expression.text, n.expression.name.text]);
        }
        ts.forEachChild(n, visit);
    };
    visit(parse(file, source));
    return out;
}

const REPOSITORY_OBJECTS = new Map<string, ReadonlySet<string>>([
    ['ManuscriptSceneRepository', new Set(['setText', 'createScenes'])],
    ['SceneVersionRepository', new Set(['create', 'createMany'])],
]);

/**
 * Every use of the two text-writing repository objects in a source that is
 * not `Object.method` with a method that does not write text: a text method
 * reached by any spelling, the object aliased, destructured, indexed, spread,
 * passed or re-exported, a namespace import of the repository used any other
 * way than `ns.Object.method`, a dynamic import of it. `isRepository` says
 * whether a specifier names the repository module.
 */
export function repositoryObjectMisuses(source: string, file: string, isRepository: (spec: string) => boolean): string[] {
    const out: string[] = [];
    const sf = parse(file, source);
    const locals = new Map<string, string>();
    const namespaces = new Set<string>();
    for (const st of sf.statements) {
        if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && isRepository(st.moduleSpecifier.text)) {
            const clause = st.importClause;
            if (!clause || clause.isTypeOnly) continue;
            if (clause.name) out.push('default import of the repository');
            const named = clause.namedBindings;
            if (named && ts.isNamespaceImport(named)) namespaces.add(named.name.text);
            if (named && ts.isNamedImports(named)) {
                for (const e of named.elements) {
                    const imported = (e.propertyName ?? e.name).text;
                    if (!e.isTypeOnly && REPOSITORY_OBJECTS.has(imported)) locals.set(e.name.text, imported);
                }
            }
        } else if (ts.isExportDeclaration(st) && st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier) && isRepository(st.moduleSpecifier.text) && !st.isTypeOnly) {
            const clause = st.exportClause;
            if (!clause || ts.isNamespaceExport(clause) || clause.elements.some((e) => REPOSITORY_OBJECTS.has((e.propertyName ?? e.name).text))) out.push('re-export of the repository');
        }
    }
    /** A use of `obj` (the repository object, by its real name) at `node`: allowed only as `node.readMethod` called or read. */
    const judge = (node: ts.Expression, obj: string) => {
        const parent = node.parent;
        if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
            if (REPOSITORY_OBJECTS.get(obj)!.has(parent.name.text)) out.push(`${obj}.${parent.name.text}`);
            return;
        }
        out.push(`${obj} used as a value`);
    };
    const visit = (n: ts.Node): void => {
        if (ts.isIdentifier(n) && !ts.isImportSpecifier(n.parent) && !ts.isNamespaceImport(n.parent)) {
            const obj = locals.get(n.text);
            // `x.ManuscriptSceneRepository` is a property NAME, not the import (judged below through the namespace).
            const isName = ts.isPropertyAccessExpression(n.parent) && n.parent.name === n;
            if (obj && !isName) judge(n, obj);
            if (namespaces.has(n.text) && !isName) {
                const parent = n.parent;
                if (ts.isPropertyAccessExpression(parent) && parent.expression === n) {
                    if (REPOSITORY_OBJECTS.has(parent.name.text)) judge(parent, parent.name.text);
                } else {
                    out.push('the repository namespace used as a value');
                }
            }
        }
        if (ts.isCallExpression(n) && n.arguments.length >= 1 && ts.isStringLiteralLike(n.arguments[0]) && isRepository(n.arguments[0].text) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) {
            out.push('dynamic import of the repository');
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

/** Inside the repository: the methods (`Object.method`) that put `text` in a write's `data` (directly or by shorthand). */
export function methodsWritingText(source: string, file = 'repo.ts'): string[] {
    const out = new Set<string>();
    const sf = parse(file, source);
    const enclosing = (n: ts.Node): string => {
        let method = '?';
        for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
            if ((ts.isMethodDeclaration(p) || ts.isPropertyAssignment(p)) && method === '?' && ts.isIdentifier(p.name) && (ts.isMethodDeclaration(p) || ts.isArrowFunction(p.initializer) || ts.isFunctionExpression(p.initializer))) method = p.name.text;
            if (ts.isFunctionDeclaration(p) && p.name && method === '?') method = p.name.text;
            if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return `${p.name.text}.${method}`;
        }
        return `?.${method}`;
    };
    const insideData = (n: ts.Node): boolean => {
        for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
            if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'data') return true;
            // A callback inside the data (`rows.map((r) => ({ text: r.text }))`) is still the data; a method is the edge.
            if (ts.isMethodDeclaration(p) || ts.isFunctionDeclaration(p)) return false;
        }
        return false;
    };
    const visit = (n: ts.Node): void => {
        const named = (ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) && ts.isIdentifier(n.name) && n.name.text === 'text';
        if (named && insideData(n)) out.add(enclosing(n));
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return [...out].sort();
}

/** Nested writes through a relation field that reaches the scene or version table: `{ <field>: { create | update | … } }`. */
export function nestedTextTableWrites(source: string, file: string, fields: ReadonlySet<string>): string[] {
    const out: string[] = [];
    const visit = (n: ts.Node): void => {
        if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && fields.has(n.name.text) && ts.isObjectLiteralExpression(n.initializer)) {
            for (const p of n.initializer.properties) {
                const key = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null;
                if (key && NESTED_WRITE_KEYS.has(key)) out.push(`${n.name.text}.${key}`);
            }
        }
        ts.forEachChild(n, visit);
    };
    visit(parse(file, source));
    return out;
}

/** The scene's text column assigned, quoted or not (`"text" =`, `text =`), never `==`, a cast, a qualified name or a longer name. */
const SETS_TEXT = /(?<![:\w".])(?:"text"|text)\s*=(?!=)/i;
/**
 * A multi-column assignment's column list: `SET (text, "rank") = (…)` / `= ROW(…)` / `= (SELECT …)`, first in the SET or
 * after a comma (`SET "rank" = 1, (text, "title") = (…)`), which PostgreSQL allows as surely.
 */
const SET_COLUMN_LIST = /(?:\bSET|,)\s*\(([^()]*)\)\s*=(?!=)/gi;
const TEXT_COLUMN = /^(?:"text"|text)$/i;

/** Whether an UPDATE's tail assigns the text column, one column at a time or in a parenthesised column list. */
function setsText(tail: string): boolean {
    if (SETS_TEXT.test(tail)) return true;
    for (const list of tail.matchAll(SET_COLUMN_LIST)) if (list[1].split(',').some((column) => TEXT_COLUMN.test(column.trim()))) return true;
    return false;
}

/** Raw SQL that inserts a scene or a version, writes a version, or sets a scene's text (`MERGE`, `COPY` and a schema prefix included). */
export function rawTextTableWrites(source: string): string[] {
    const out: string[] = [];
    const table = String.raw`(?:"?public"?\s*\.\s*)?"(ManuscriptScene|SceneVersion)"`;
    // `ONLY` (no descendant tables) may stand before the table of an UPDATE and a MERGE; it writes the same rows.
    for (const m of source.matchAll(new RegExp(String.raw`\b(INSERT\s+INTO|MERGE\s+INTO|COPY)\s+(?:ONLY\s+)?${table}`, 'gi'))) out.push(`${m[1].replace(/\s+/g, ' ').toUpperCase()} ${m[2]}`);
    for (const m of source.matchAll(new RegExp(String.raw`\bUPDATE\s+(?:ONLY\s+)?${table}([^;\`]{0,400})`, 'gi'))) {
        // A version is never updated; a scene's UPDATE may set its rank or details, never its text. The column is
        // lowercase `text` with no @map, so `SET text = …` writes it as surely as `SET "text" = …` (audit A-98): either
        // spelling counts, but not a cast (`::text[]`), a qualified reference (`v."text"`) or a longer name (`context`);
        // so does a multi-column assignment naming it (`SET (text, "rank") = (…)`).
        if (m[1] === 'SceneVersion' || setsText(m[2])) out.push(`UPDATE ${m[1]}`);
    }
    return out;
}

/** Does a source take one of the seam's writers (by name, a namespace, a default, a re-export, a dynamic import)? */
export function takesAWriter(source: string, file: string, isSeam: (spec: string) => boolean, names: readonly string[] = SEAM_WRITERS): boolean {
    let found = false;
    const visit = (n: ts.Node): void => {
        if (found) return;
        if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && isSeam(n.moduleSpecifier.text)) {
            const clause = n.importClause;
            if (clause && !clause.isTypeOnly) {
                if (clause.name) found = true;
                const named = clause.namedBindings;
                if (named && ts.isNamespaceImport(named)) found = true;
                if (named && ts.isNamedImports(named) && named.elements.some((e) => !e.isTypeOnly && names.includes((e.propertyName ?? e.name).text))) found = true;
            }
        } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && isSeam(n.moduleSpecifier.text) && !n.isTypeOnly) {
            const clause = n.exportClause;
            if (!clause || ts.isNamespaceExport(clause) || clause.elements.some((e) => names.includes((e.propertyName ?? e.name).text))) found = true;
        } else if (
            ts.isCallExpression(n) &&
            n.arguments.length >= 1 &&
            ts.isStringLiteralLike(n.arguments[0]) &&
            isSeam(n.arguments[0].text) &&
            (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))
        ) {
            found = true;
        }
        ts.forEachChild(n, visit);
    };
    visit(parse(file, source));
    return found;
}

/** Does a specifier name `target`? By the import graph's one resolution, so every spelling the bundlers read (`./manuscript-text.js`, `.jsx`, a bare `src/…`) is the module (final review, tests-2). */
function resolvesTo(target: string) {
    return (spec: string, from: string): boolean => resolveSpecifier(spec, from) === abs(target);
}
const resolvesToSeam = resolvesTo(SEAM);
const resolvesToRepository = resolvesTo(REPOSITORY);

/** Every code module outside tests/, in every tree (`codeModuleFiles`): what the writer's, the repository's and the usecases' takers are judged over. */
const sources = codeModuleFiles({ tests: false }).map((f) => ({ file: f, rel: repoRelative(f), source: fs.readFileSync(f, 'utf8') }));

describe('the scene text column has one writer', () => {
    it('finds the writer, its methods and its callers (a guard that found none would pass vacuously)', () => {
        expect(fs.existsSync(abs(SEAM))).toBe(true);
        const repo = fs.readFileSync(abs(REPOSITORY), 'utf8');
        for (const [, method] of TEXT_METHODS) expect(repo).toContain(`async ${method}(`);
        for (const c of ALLOWED_CALLERS) expect(fs.existsSync(abs(c))).toBe(true);
        expect(modelModules().length).toBeGreaterThanOrEqual(10);
    });

    it('reaches the text-writing repository methods only from the writer, by no alias, and uses the objects no other way', () => {
        const hits = sources
            .filter((s) => s.rel !== SEAM && s.rel !== REPOSITORY)
            .flatMap((s) => repositoryObjectMisuses(s.source, s.file, (spec) => resolvesToRepository(spec, s.file)).map((m) => `${s.rel}: ${m}`));
        expect(hits).toEqual([]);
        // And the writer itself does reach them (the check is not vacuous).
        const seam = sources.find((s) => s.rel === SEAM)!;
        expect(new Set(repositoryObjectMisuses(seam.source, seam.file, (spec) => resolvesToRepository(spec, seam.file)))).toEqual(
            new Set(['ManuscriptSceneRepository.createScenes', 'ManuscriptSceneRepository.setText', 'SceneVersionRepository.create', 'SceneVersionRepository.createMany']),
        );
    });

    it('inside the repository, only the text methods put `text` in a write', () => {
        const repo = sources.find((s) => s.rel === REPOSITORY)!;
        expect(methodsWritingText(repo.source, repo.file)).toEqual(['ManuscriptSceneRepository.createScenes', 'ManuscriptSceneRepository.setText', 'SceneVersionRepository.create', 'SceneVersionRepository.createMany'].sort());
    });

    it('writes the scene and version tables through Prisma only in the repository, by no nested write, and by no raw SQL', () => {
        const delegate = /\.(manuscriptScene|sceneVersion)\.(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert)\s*\(/;
        expect(sources.filter((s) => s.rel !== REPOSITORY && delegate.test(s.source)).map((s) => s.rel)).toEqual([]);
        const fields = new Set(relationFieldsToTextTables());
        expect([...fields].sort()).toEqual(expect.arrayContaining(['scene', 'scenes', 'scenesAsPov', 'scenesAsSetting', 'sceneVersions']));
        expect(sources.flatMap((s) => nestedTextTableWrites(s.source, s.file, fields).map((w) => `${s.rel}: ${w}`))).toEqual([]);
        expect(sources.flatMap((s) => rawTextTableWrites(s.source).map((w) => `${s.rel}: ${w}`))).toEqual([]);
    });

    it('lets only their route handlers take the callers\' text-writing usecases', () => {
        for (const u of TEXT_USECASES) {
            const isModule = resolvesTo(u.module);
            const takers = sources.filter((s) => s.rel !== u.module && takesAWriter(s.source, s.file, (spec) => isModule(spec, s.file), u.names)).map((s) => s.rel);
            expect(takers.sort()).toEqual([...u.takers].sort());
        }
    });

    it('lets only the listed modules take the writer', () => {
        const takers = sources.filter((s) => s.rel !== SEAM && takesAWriter(s.source, s.file, (spec) => resolvesToSeam(spec, s.file))).map((s) => s.rel);
        expect(takers.sort()).toEqual([...ALLOWED_CALLERS].sort());
    });
});

describe('the text write path never reaches the model layer', () => {
    const models = new Set(modelModules());

    it('the model-calling modules come from the import graph and include every feature seam (5.H-a)', () => {
        // The core exists where the derivation looks (a renamed core file would shrink the set silently).
        expect(MODEL_CORE.filter((f) => !fs.existsSync(abs(f)))).toEqual([]);
        const derived = modelModules();
        // Every seam found by name is a direct importer of the core: the derivation is never narrower than the 5.1 list.
        expect(seamsByName().filter((f) => !derived.includes(f))).toEqual([]);
        expect(seamsByName().length).toBeGreaterThanOrEqual(10);
        // Every module that names `clientForRun` or `callStructured` outside a comment-free type import is in the set.
        const callers = codeModuleFiles({ tests: false })
            .map((f) => ({ rel: repoRelative(f), text: fs.readFileSync(f, 'utf8') }))
            // the lint rule that holds the SDK to one file names the functions in its messages, and calls none
            .filter((x) => /\b(clientForRun|callStructured|runServerToolLoop)\s*\(/.test(x.text) && !x.rel.startsWith('src/lib/ai/') && !x.rel.startsWith('eslint-rules/'));
        expect(callers.length).toBeGreaterThan(0);
        expect(callers.map((c) => c.rel).filter((f) => !derived.includes(f))).toEqual([]);
    });

    it('no module outside tests/ imports by a computed specifier (an edge the graph could not see), and the detector sees one', () => {
        const hidden = codeModuleFiles({ tests: false })
            .filter((f) => computedImports(fs.readFileSync(f, 'utf8'), f) > 0)
            .map(repoRelative);
        expect(hidden).toEqual([]);
        expect(computedImports("const m = await import('@/lib/ai/providers/anthropic');")).toBe(0);
        expect(computedImports('const m = await import(`@/lib/ai/providers/anthropic`);')).toBe(0);
        expect(computedImports('const name = "client"; const m = await import(`@/lib/ai/${name}`);')).toBe(1);
        expect(computedImports('const p = "./x"; const m = require(p);')).toBe(1);
        expect(computedImports('const m = await import(`../messages/${locale}.json`);')).toBe(0);
        expect(computedImports('const m = await import(`./${name}.json.ts`);')).toBe(1);
    });

    it('judges every code module in every tree, of every code extension, and holds every module the reach walk resolves (repair review of fs)', () => {
        const rel = (files: readonly string[]) => files.map(repoRelative);
        // a `.mts` / `.cts` / `.js` module and a scripts/ or packages/ module are in the populations; a declaration file,
        // data and (for the takers') tests/ are not
        const listed = ['src/app-layer/usecases/zz-draft-writer.mts', 'src/lib/zz.cts', 'src/lib/zz.JS', 'scripts/zz-allow.ts', 'packages/ui/src/zz.tsx', 'eslint.config.mjs', 'src/lib/x.d.ts', 'src/lib/x.json', 'tests/helpers/zz.ts'];
        expect(rel(codeModuleFiles({}, listed))).toEqual(listed.filter((f) => !/\.(?:d\.ts|json)$/.test(f)));
        expect(rel(codeModuleFiles({ tests: false }, listed))).toEqual(listed.filter((f) => !/\.(?:d\.ts|json)$/.test(f) && !f.startsWith('tests/')));
        // the model population is the tree's: it holds the core's importers outside src/ too, if any, and every module the
        // writer's and callers' reach resolves is one the populations judge, whatever its tree or extension
        const population = new Set(codeModuleFiles());
        expect(population.size).toBeGreaterThan(1500);
        const reach = reachFrom([SEAM, ...ALLOWED_CALLERS].map(abs));
        expect([...reach.reached.keys()].filter((f) => isCodeModule(f) && !population.has(f)).map(repoRelative)).toEqual([]);
    });

    it('no module the writer or its callers reach is a model module', () => {
        const reach = reachFrom([SEAM, ...ALLOWED_CALLERS].map(abs));
        const hits = [...reach.reached.keys()].filter((f) => models.has(repoRelative(f)));
        expect(hits.map((h) => reach.via(h))).toEqual([]);
    });

    it('the research acceptance and the note writer reach neither the text writer nor a text method', () => {
        const reach = reachFrom(NOTE_PATH.map(abs));
        expect([...reach.reached.keys()].map(repoRelative)).not.toContain(SEAM);
        const callers = [...reach.reached.keys()].filter((f) => repoRelative(f) !== REPOSITORY && callsOf(fs.readFileSync(f, 'utf8'), f).some(([obj, m]) => TEXT_METHODS.some(([o, mm]) => o === obj && mm === m)));
        expect(callers.map(repoRelative)).toEqual([]);
    });
});

/** The prose checks (5.2, D34): every module of the feature, by directory and by name. */
function proseCheckModules(): string[] {
    const named = [
        'src/app-layer/usecases/prose-check-run.ts',
        'src/app-layer/usecases/prose-check-setup.ts',
        'src/app-layer/usecases/prose-check-schedule.ts',
        'src/app-layer/usecases/prose-checks.ts',
        'src/app-layer/repositories/prose-check.repository.ts',
        'src/components/manuscript/ProseNotesMargin.tsx',
        'src/components/manuscript/ProseCheckSettings.tsx',
        'src/components/manuscript/prose-notes-extension.ts',
        'src/components/manuscript/use-prose-notes.ts',
    ];
    const lib = codeModuleFiles().map(repoRelative).filter((f) => f.startsWith('src/lib/prose-checks/'));
    return [...lib, ...named];
}

describe('the prose checks never reach the model layer or the text writer (D3, D34)', () => {
    const models = new Set(modelModules());
    const modules = proseCheckModules();

    it('finds the feature (a guard that found none would pass vacuously)', () => {
        expect(modules.filter((m) => m.startsWith('src/lib/prose-checks/')).length).toBeGreaterThanOrEqual(10);
        for (const m of modules) expect(fs.existsSync(abs(m))).toBe(true);
    });

    it('no module the prose checks reach is a model module', () => {
        const reach = reachFrom(modules.map(abs));
        const hits = [...reach.reached.keys()].filter((f) => models.has(repoRelative(f)));
        expect(hits.map((h) => reach.via(h))).toEqual([]);
    });

    it('the prose checks reach neither the text writer nor a text-writing method', () => {
        const reach = reachFrom(modules.map(abs));
        expect([...reach.reached.keys()].map(repoRelative)).not.toContain(SEAM);
        const callers = [...reach.reached.keys()].filter((f) => repoRelative(f) !== REPOSITORY && callsOf(fs.readFileSync(f, 'utf8'), f).some(([obj, m]) => TEXT_METHODS.some(([o, mm]) => o === obj && mm === m)));
        expect(callers.map(repoRelative)).toEqual([]);
    });
});

/** The draft held against the bible (5.3, D35): every module of the feature, by directory and by name. */
function draftModules(): string[] {
    const named = [
        'src/app-layer/usecases/draft-read.ts',
        'src/app-layer/usecases/draft-read-dispatch.ts',
        'src/app-layer/usecases/draft-mismatches.ts',
        'src/app-layer/usecases/thread-scene-links.ts',
        'src/app-layer/repositories/draft-facts.repository.ts',
        'src/app-layer/usecases/enrichment-reconcile.ts',
        'src/app-layer/usecases/enrichment-review.ts',
        'src/components/continuity/DraftAgainstBible.tsx',
        ...CARD_WRITER,
    ];
    const lib = codeModuleFiles().map(repoRelative).filter((f) => f.startsWith('src/lib/draft-facts/'));
    return [...lib, ...named];
}
/** The ONE scene card writer and its repository: no model module behind them. */
const CARD_WRITER = ['src/app-layer/usecases/scene-card.ts', 'src/app-layer/repositories/scene-card.repository.ts'];

describe('the draft reading, its decisions and the scene card reach neither the text writer nor a text method (D3, D35)', () => {
    const models = new Set(modelModules());
    const modules = draftModules();

    it('finds the feature (a guard that found none would pass vacuously)', () => {
        expect(modules.filter((m) => m.startsWith('src/lib/draft-facts/')).length).toBeGreaterThanOrEqual(8);
        for (const m of modules) expect(fs.existsSync(abs(m))).toBe(true);
    });

    it('none of it reaches the text writer or a text-writing method', () => {
        const reach = reachFrom(modules.map(abs));
        expect([...reach.reached.keys()].map(repoRelative)).not.toContain(SEAM);
        const callers = [...reach.reached.keys()].filter((f) => repoRelative(f) !== REPOSITORY && callsOf(fs.readFileSync(f, 'utf8'), f).some(([obj, m]) => TEXT_METHODS.some(([o, mm]) => o === obj && mm === m)));
        expect(callers.map(repoRelative)).toEqual([]);
    });

    it('the scene card writer reaches no model module', () => {
        const reach = reachFrom(CARD_WRITER.map(abs));
        const hits = [...reach.reached.keys()].filter((f) => models.has(repoRelative(f)));
        expect(hits.map((h) => reach.via(h))).toEqual([]);
    });

    it('the draft reading does reach the model layer (so the checks above are about a model path, not a quiet one)', () => {
        const reach = reachFrom([abs('src/app-layer/usecases/draft-read.ts')]);
        expect([...reach.reached.keys()].some((f) => models.has(repoRelative(f)))).toBe(true);
    });
});

/**
 * Collaboration and sharing (7.3, D46): comments, share links, invitations and presence never reach a model module
 * (a comment is never sent to a model), and nothing of the feature reaches the scene text writer. Editor questions are
 * asked by code in the author's interview; they reach the text writer by no path.
 */
const COLLABORATION_MODEL_FREE = [
    'src/app-layer/usecases/comments.ts',
    'src/app-layer/usecases/share-links.ts',
    'src/app-layer/usecases/invites.ts',
    'src/app-layer/usecases/presence.ts',
    'src/app-layer/repositories/collaboration.repository.ts',
    'src/lib/collaboration/storage.ts',
    'src/lib/collaboration/presence-store.ts',
    'src/components/collaboration/CommentsPanel.tsx',
    'src/components/collaboration/SharedBook.tsx',
];

describe('collaboration and sharing never send a comment to a model, nor reach the text writer (D3, D46)', () => {
    const models = new Set(modelModules());

    it('finds the feature (a guard that found none would pass vacuously)', () => {
        for (const m of [...COLLABORATION_MODEL_FREE, 'src/app-layer/usecases/editor-questions.ts']) expect(fs.existsSync(abs(m))).toBe(true);
    });

    it('comments, share links, invitations and presence reach no model module', () => {
        const reach = reachFrom(COLLABORATION_MODEL_FREE.map(abs));
        const hits = [...reach.reached.keys()].filter((f) => models.has(repoRelative(f)));
        expect(hits.map((h) => reach.via(h))).toEqual([]);
    });

    it('none of it, editor questions included, reaches the text writer or a text-writing method', () => {
        const reach = reachFrom([...COLLABORATION_MODEL_FREE, 'src/app-layer/usecases/editor-questions.ts'].map(abs));
        expect([...reach.reached.keys()].map(repoRelative)).not.toContain(SEAM);
        const callers = [...reach.reached.keys()].filter((f) => repoRelative(f) !== REPOSITORY && callsOf(fs.readFileSync(f, 'utf8'), f).some(([obj, m]) => TEXT_METHODS.some(([o, mm]) => o === obj && mm === m)));
        expect(callers.map(repoRelative)).toEqual([]);
    });
});

/** The recombination plans (8.3, D55): every module of the feature. */
const PLAN_MODULES = [
    'src/lib/patterns/plans/compose.ts',
    'src/lib/patterns/plans/check.ts',
    'src/lib/patterns/plans/pin.ts',
    'src/lib/patterns/plans/api-client.ts',
    'src/app-layer/usecases/recombination-plans.ts',
    'src/app-layer/usecases/recombination-plan-page.ts',
    'src/app-layer/repositories/recombination-plan.repository.ts',
];
/**
 * The one door from a plan module to the model layer: the catalogue's mount gate asks the deployment's record mode
 * (D11), whose module imports the pack evaluation's hashing, which names the provider's file to hash a request frame.
 * It reads configuration and calls nothing; the patterns page goes through the same door. A plan module that reaches
 * a model module any OTHER way fails below.
 */
const PLAN_MODEL_DOOR = 'src/app-layer/usecases/interview-packs.ts';

/** Every module reachable from `roots` without going through `stop`. */
function reachWithout(roots: readonly string[], stop: string): Set<string> {
    const seen = new Set(roots);
    const queue = [...roots];
    for (let i = 0; i < queue.length; i++) {
        if (repoRelative(queue[i]) === stop) continue;
        for (const spec of specifiersOf(queue[i])) {
            const target = resolveSpecifier(spec, queue[i]);
            if (target !== null && !seen.has(target)) {
                seen.add(target);
                queue.push(target);
            }
        }
    }
    return seen;
}

describe('the recombination plans reach no model module, nor the text writer (D3, D55)', () => {
    it('finds the feature (a guard that found none would pass vacuously)', () => {
        for (const m of [...PLAN_MODULES, PLAN_MODEL_DOOR]) expect(fs.existsSync(abs(m))).toBe(true);
    });

    it('no plan module reaches a model module but through the mount gate’s record mode', () => {
        const models = new Set(modelModules());
        const reached = [...reachWithout(PLAN_MODULES.map(abs), PLAN_MODEL_DOOR)].map(repoRelative);
        expect(reached.filter((f) => models.has(f))).toEqual([]);
        // and the door is a door: the plan usecase does go through it (else this test would check nothing of it).
        expect(reached).toContain(PLAN_MODEL_DOOR);
    });

    it('none of it reaches the text writer or a text-writing method', () => {
        const reach = reachFrom(PLAN_MODULES.map(abs));
        expect([...reach.reached.keys()].map(repoRelative)).not.toContain(SEAM);
        const callers = [...reach.reached.keys()].filter((f) => repoRelative(f) !== REPOSITORY && callsOf(fs.readFileSync(f, 'utf8'), f).some(([obj, m]) => TEXT_METHODS.some(([o, mm]) => o === obj && mm === m)));
        expect(callers.map(repoRelative)).toEqual([]);
    });
});

describe('the checker sees what is planted (negative controls)', () => {
    const seamFrom = (file: string) => (spec: string) => resolvesToSeam(spec, file);
    const beside = abs('src/app-layer/usecases/zz-planted.ts');

    it('a writer taken by name, alias, namespace, re-export or dynamic import is a taker; a type alone is not', () => {
        const cases: Array<[string, boolean]> = [
            ["import { writeSceneText } from './manuscript-text';", true],
            ["import { restoreSceneText as r } from '@/app-layer/usecases/manuscript-text';", true],
            ["import * as text from './manuscript-text';", true],
            ["export { createImportedScenes } from './manuscript-text';", true],
            ["export const x = () => import('./manuscript-text');", true],
            // an output extension names the TypeScript source (tsc, esbuild and tsx all read it so), and so does a bare baseUrl path
            ["import { writeSceneText } from './manuscript-text.js';", true],
            ["import { writeSceneText } from '@/app-layer/usecases/manuscript-text.jsx';", true],
            ["import { restoreSceneText } from 'src/app-layer/usecases/manuscript-text';", true],
            ["import type { SceneTextResult } from './manuscript-text';", false],
            ["import { MENTION_LINKS_MAX } from './manuscript-text';", false],
        ];
        for (const [src, want] of cases) expect([src, takesAWriter(src, beside, seamFrom(beside))]).toEqual([src, want]);
    });

    it('a text method called from another file is seen', () => {
        expect(callsOf('await ManuscriptSceneRepository.setText(db, w, id, data);')).toContainEqual(['ManuscriptSceneRepository', 'setText']);
        expect(callsOf('await SceneVersionRepository.createMany(db, w, b, rows, a);')).toContainEqual(['SceneVersionRepository', 'createMany']);
    });

    it('a text method reached through an alias, a destructuring, an index, a namespace or a re-export is seen; a read is not', () => {
        const isRepo = (spec: string) => resolvesToRepository(spec, beside);
        const imp = "import { ManuscriptSceneRepository, SceneVersionRepository } from '@/app-layer/repositories/manuscript.repository';\n";
        const cases: Array<[string, boolean]> = [
            [`${imp}await ManuscriptSceneRepository.find(db, w, b, id);`, false],
            [`${imp}await SceneVersionRepository.latest(db, w, id);`, false],
            [`${imp}await ManuscriptSceneRepository.setText(db, w, id, d);`, true],
            [`${imp}const R = ManuscriptSceneRepository; await R.setText(db, w, id, d);`, true],
            [`${imp}const { setText } = ManuscriptSceneRepository;`, true],
            [`${imp}await ManuscriptSceneRepository['setText'](db, w, id, d);`, true],
            [`${imp}helper(SceneVersionRepository);`, true],
            ["import { ManuscriptSceneRepository as S } from '@/app-layer/repositories/manuscript.repository';\nawait S.createScenes(db, w, b, rows);", true],
            ["import * as repo from '@/app-layer/repositories/manuscript.repository';\nawait repo.SceneVersionRepository.create(db, w, d);", true],
            ["import * as repo from '@/app-layer/repositories/manuscript.repository';\nawait repo.ManuscriptSceneRepository.find(db, w, b, id);", false],
            ["import * as repo from '@/app-layer/repositories/manuscript.repository';\nuse(repo);", true],
            ["export { ManuscriptSceneRepository as Scenes } from '@/app-layer/repositories/manuscript.repository';", true],
            ["export * from '@/app-layer/repositories/manuscript.repository';", true],
            ["const m = await import('@/app-layer/repositories/manuscript.repository');", true],
            ["import { ManuscriptPartRepository } from '@/app-layer/repositories/manuscript.repository';\nawait ManuscriptPartRepository.create(db, w, d);", false],
            // an output extension names the TypeScript source (final review, tests-2)
            ["import { ManuscriptSceneRepository } from '../repositories/manuscript.repository.js';\nawait ManuscriptSceneRepository.setText(db, w, id, d);", true],
        ];
        for (const [src, want] of cases) expect([src, repositoryObjectMisuses(src, beside, isRepo).length > 0]).toEqual([src, want]);
    });

    it('a repository method that puts `text` in a write is seen, as a read of it is not', () => {
        const repo = `export const ManuscriptSceneRepository = {
            async updateMeta(db, w, id, data) { return db.manuscriptScene.updateMany({ where: { id }, data: { title: data.title, text: data.text } }); },
            async find(db, w, id) { return db.manuscriptScene.findFirst({ where: { id }, select: { text: true } }); },
        };
        export const SceneVersionRepository = { async create(db, w, text) { return db.sceneVersion.create({ data: { text } }); } };`;
        expect(methodsWritingText(repo)).toEqual(['ManuscriptSceneRepository.updateMeta', 'SceneVersionRepository.create']);
    });

    it('a nested write through a relation to the scene or version table is seen', () => {
        const fields = new Set(['scenes', 'scene', 'sceneVersions']);
        expect(nestedTextTableWrites('db.manuscriptChapter.update({ where: { id }, data: { scenes: { updateMany: { where: {}, data: { text: t } } } } });', 'x.ts', fields)).toEqual(['scenes.updateMany']);
        expect(nestedTextTableWrites('db.researchProposal.update({ where: { id }, data: { scene: { update: { text: t } } } });', 'x.ts', fields)).toEqual(['scene.update']);
        expect(nestedTextTableWrites('db.book.update({ data: { sceneVersions: { create: [{ text: t }] } } });', 'x.ts', fields)).toEqual(['sceneVersions.create']);
        expect(nestedTextTableWrites('db.manuscriptChapter.findMany({ include: { scenes: { select: { id: true } } } });', 'x.ts', fields)).toEqual([]);
    });

    it('raw SQL inserting a scene or a version, writing a version, or setting a scene\'s text is seen; a rank update is not', () => {
        expect(rawTextTableWrites('db.$executeRaw`INSERT INTO "ManuscriptScene" ("id") VALUES (1)`')).toEqual(['INSERT INTO ManuscriptScene']);
        expect(rawTextTableWrites('db.$executeRaw`UPDATE public."ManuscriptScene" SET "title" = 1, "text" = ${t}`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('db.$executeRaw`update "SceneVersion" set "wordCount" = 1`')).toEqual(['UPDATE SceneVersion']);
        expect(rawTextTableWrites('db.$executeRaw`MERGE INTO "SceneVersion" AS v USING x ON true`')).toEqual(['MERGE INTO SceneVersion']);
        expect(rawTextTableWrites('db.$executeRaw`UPDATE "ManuscriptScene" AS t SET "rank" = v."rank" FROM unnest(${a}::text[]) AS v("id")`')).toEqual([]);
    });

    it('an unquoted `SET text = …` writes the column as surely as the quoted one (A-98)', () => {
        expect(rawTextTableWrites('await db.$executeRaw`UPDATE "ManuscriptScene" SET text = ${draft} WHERE "id" = ${id}`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('await db.$executeRaw`UPDATE "ManuscriptScene" SET "rank" = 1,\n  TEXT=${draft}`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('db.$executeRaw`UPDATE "ManuscriptScene" SET "context" = 1, "textHash" = 2, "rank" = v."text" WHERE "x" != 1`')).toEqual([]);
    });

    it('a multi-column assignment naming the text column writes it too', () => {
        expect(rawTextTableWrites('await db.$executeRaw`UPDATE "ManuscriptScene" SET (text, "rank") = (${a}, 1) WHERE "id" = ${id}`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('await db.$executeRaw`UPDATE "ManuscriptScene" SET ( "rank", TEXT ) = ROW(1, ${a})`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('await db.$executeRaw`UPDATE "ManuscriptScene" SET ("rank","text")=(SELECT 1, ${a})`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('db.$executeRaw`UPDATE "ManuscriptScene" SET ("rank", "textHash") = (1, 2), "title" = ${t}`')).toEqual([]);
    });

    it('a column list after a comma, and an UPDATE or MERGE of ONLY the table, write it too (round 2)', () => {
        expect(rawTextTableWrites('await db.$executeRaw`UPDATE "ManuscriptScene" SET "rank" = 1, (text, "title") = (${a}, ${b})`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('await db.$executeRaw`UPDATE "ManuscriptScene" SET ("rank") = (1),\n ( "title", TEXT ) = ROW(${b}, ${a})`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('await db.$executeRaw`UPDATE ONLY "ManuscriptScene" SET text = ${a} WHERE "id" = ${id}`')).toEqual(['UPDATE ManuscriptScene']);
        expect(rawTextTableWrites('await db.$executeRaw`update only public."SceneVersion" set "wordCount" = 1`')).toEqual(['UPDATE SceneVersion']);
        expect(rawTextTableWrites('db.$executeRaw`merge into only "ManuscriptScene" AS s USING x ON true`')).toEqual(['MERGE INTO ManuscriptScene']);
        // ...and a column list after a comma that names no text column, or ONLY on a rank update, is still no text write
        expect(rawTextTableWrites('db.$executeRaw`UPDATE ONLY "ManuscriptScene" SET "rank" = 1, ("title", "textHash") = (${t}, 2)`')).toEqual([]);
    });

    it('a text-writing usecase taken by a module that is not its route is seen', () => {
        const isScenes = (spec: string) => resolvesTo('src/app-layer/usecases/manuscript-scenes.ts')(spec, beside);
        const names = TEXT_USECASES[0].names;
        expect(takesAWriter("import { saveSceneText } from './manuscript-scenes';", beside, isScenes, names)).toBe(true);
        expect(takesAWriter("import { restoreSceneVersion as r } from '@/app-layer/usecases/manuscript-scenes';", beside, isScenes, names)).toBe(true);
        expect(takesAWriter("import * as scenes from './manuscript-scenes';", beside, isScenes, names)).toBe(true);
        expect(takesAWriter("import { saveSceneText } from './manuscript-scenes.js';", beside, isScenes, names)).toBe(true);
        expect(takesAWriter("import { checkpointScene } from '../usecases/manuscript-scenes.jsx';", beside, isScenes, names)).toBe(true);
        expect(takesAWriter("import { getScene, beatScenesInTx } from './manuscript-scenes';", beside, isScenes, names)).toBe(false);
    });

    it('a model module reached through a chain is found (the walk sees the research model seam from its run usecase)', () => {
        const reach = reachFrom([abs('src/app-layer/usecases/research-run.ts')]);
        expect([...reach.reached.keys()].map(repoRelative)).toContain('src/lib/research/model-seam.ts');
        expect(modelModules()).toContain('src/lib/research/model-seam.ts');
    });
});
