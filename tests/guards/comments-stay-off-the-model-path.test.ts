/**
 * COMMENTS NEVER REACH A MODEL, AND NO MODEL MODULE READS THE EDITOR QUEUE (Phase 7.3, D46) — held by structure.
 *
 * A comment's body is author text that no feature sends to a model: it is shown to the book's members and
 * collaborators, carried in the full export, and nothing else. So:
 *
 *   1. no MODEL MODULE (the model layer's core and every module under src that imports it directly, derived from the
 *      import graph exactly as the D3 guard derives it) reaches the comments usecase through its imports;
 *   2. no module any model module reaches — other than the collaboration repository that defines it — names
 *      `CommentRepository`, the Prisma delegates `comment` / `commentThread`, the tables in raw SQL, or a relation
 *      field to them in a read shape (`include` / `select`: `{ commentThreads: { include: { comments: true } } }`,
 *      the relation fields derived from the schema, so a new one is covered by being declared; audit A-97);
 *   3. no model module itself names the editor queue (`EditorQuestionRepository`, the `editorQuestion` delegate, the
 *      table in SQL, a relation field to it in a read shape): an editor's question reaches a model ONLY as an asked `Question` — written by the editor round,
 *      which makes no model call — shown beside its answer to the round's reconcile and to the rounds summary, as
 *      every answered question is (the `EDITOR_QUESTION` injection surface holds that path).
 *
 * A new import that brings comments onto a model path fails with the chain that brought it. The scanner is proved
 * against planted sources below.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { reachFrom, resolveSpecifier, specifiersOf } from '../helpers/client-import-graph';
import { REPO_ROOT, repoFiles, repoRelative } from '../helpers/repo-files';

const MODEL_CORE = ['src/lib/ai/client.ts', 'src/lib/ai/call-structured.ts', 'src/lib/ai/server-tool-loop.ts', 'src/lib/ai/model-stub.ts', 'src/app-layer/usecases/model-calls.ts'];
const COMMENTS_USECASE = 'src/app-layer/usecases/comments.ts';
const COLLABORATION_REPOSITORY = 'src/app-layer/repositories/collaboration.repository.ts';

const abs = (rel: string) => path.join(REPO_ROOT, rel);

function modelModules(): string[] {
    const core = new Set(MODEL_CORE.map(abs));
    const importers = repoFiles({ under: 'src', extensions: ['.ts', '.tsx'] }).filter((f) =>
        specifiersOf(f).some((spec) => {
            const target = resolveSpecifier(spec, f);
            return target !== null && core.has(target);
        }),
    );
    return [...new Set([...MODEL_CORE, ...importers.map(repoRelative)])].sort();
}

interface Names {
    readonly identifiers: readonly string[];
    readonly delegates: readonly string[];
    readonly tables: readonly string[];
    /** The Prisma relation fields whose type is one of the tables: a nested read through one reads that table. */
    readonly relations: readonly string[];
}

/** The relation fields whose type is one of `models`, read from the schema (as the D3 guard reads its nested writes). */
function relationFieldsTo(models: readonly string[]): string[] {
    const re = new RegExp(`^\\s+(\\w+)\\s+(?:${models.join('|')})(?:\\[\\]|\\?)?(?:\\s|$)`);
    const out = new Set<string>();
    for (const f of repoFiles({ under: 'prisma/schema', extensions: ['.prisma'] })) {
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
            const m = re.exec(line);
            if (m) out.add(m[1]);
        }
    }
    return [...out].sort();
}

const COMMENT_NAMES: Names = { identifiers: ['CommentRepository'], delegates: ['comment', 'commentThread'], tables: ['Comment', 'CommentThread'], relations: relationFieldsTo(['Comment', 'CommentThread']) };
const QUEUE_NAMES: Names = { identifiers: ['EditorQuestionRepository'], delegates: ['editorQuestion'], tables: ['EditorQuestion'], relations: relationFieldsTo(['EditorQuestion']) };

/** The keys of a Prisma read shape: a relation field under one of them, or carrying one, is read. */
const READ_SHAPE_KEYS = new Set(['include', 'select']);
const keyOf = (name: ts.PropertyName | undefined): string | null => (name && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) ? name.text : null);
const unwrap = (e: ts.Expression): ts.Expression => (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) ? unwrap(e.expression) : e);

/**
 * Whether a property names a relation field in a READ SHAPE: its object is the value of an `include` / `select`, or
 * its own value reads it (`true`, or an object with its own `include` / `select`) — so a shape held in a constant
 * (`const READ = { comments: { select: { body: true } } }`) counts as one written inline. A permission bag
 * (`comments: { view: true }`) or a schema key (`thread: z.number()`) is no read.
 */
function readsRelation(node: ts.PropertyAssignment | ts.ShorthandPropertyAssignment): boolean {
    const holder = node.parent.parent;
    if (ts.isPropertyAssignment(holder) && unwrap(holder.initializer) === node.parent && READ_SHAPE_KEYS.has(keyOf(holder.name) ?? '')) return true;
    if (!ts.isPropertyAssignment(node)) return false;
    const value = unwrap(node.initializer);
    if (value.kind === ts.SyntaxKind.TrueKeyword) return true;
    return ts.isObjectLiteralExpression(value) && value.properties.some((p) => READ_SHAPE_KEYS.has(keyOf(p.name) ?? ''));
}

/**
 * Where a source names any of `names` in code (never in a comment): an identifier, a delegate access, a quoted table in
 * a literal, a relation field in a read shape.
 */
export function namesIn(source: string, names: Names, fileName = 'x.ts'): string[] {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const hits: string[] = [];
    const tableRe = new RegExp(`"(${names.tables.join('|')})"`);
    const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && names.identifiers.includes(node.text)) hits.push(node.text);
        if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && names.relations.includes(keyOf(node.name) ?? '') && readsRelation(node)) {
            hits.push(`{${keyOf(node.name)}}`);
        }
        if (ts.isPropertyAccessExpression(node) && names.delegates.includes(node.name.text)) {
            // `db.comment.findMany(…)`: a delegate is a property read whose own property is then read.
            if (ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node) hits.push(`.${node.name.text}`);
        }
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
            const m = tableRe.exec(node.text);
            if (m) hits.push(`"${m[1]}"`);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return hits;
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
            .filter((f) => namesIn(fs.readFileSync(f, 'utf8'), COMMENT_NAMES, f).length > 0);
        expect(hits.map((h) => reach.via(h))).toEqual([]);
    });

    it('no model module names the editor queue', () => {
        const hits = models.filter((m) => namesIn(fs.readFileSync(abs(m), 'utf8'), QUEUE_NAMES, m).length > 0);
        expect(hits).toEqual([]);
    });
});

describe('the scanner sees what it should (planted sources)', () => {
    it('finds the repository, a delegate read and a raw table, and nothing in a comment', () => {
        expect(namesIn('import { CommentRepository } from "x"; CommentRepository.list(db);', COMMENT_NAMES)).toEqual(['CommentRepository', 'CommentRepository']);
        expect(namesIn('await db.commentThread.findMany({});', COMMENT_NAMES)).toEqual(['.commentThread']);
        expect(namesIn('await db.$queryRaw`SELECT body FROM "Comment" WHERE 1`;', COMMENT_NAMES)).toEqual(['"Comment"']);
        expect(namesIn('// CommentRepository, db.comment.findMany, "Comment"\nconst x = 1;', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('const comment = 1; obj.comment = 2;', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('await tx.editorQuestion.findFirst({});', QUEUE_NAMES)).toEqual(['.editorQuestion']);
    });

    it('finds a comment read through a relation, inline or held in a constant (A-97), and not a key that is no read', () => {
        expect(COMMENT_NAMES.relations).toEqual(expect.arrayContaining(['commentThreads', 'comments']));
        expect(QUEUE_NAMES.relations).toEqual(expect.arrayContaining(['editorQuestions', 'editorQuestion']));
        expect(namesIn('await db.book.findFirst({ include: { commentThreads: { include: { comments: true } } } });', COMMENT_NAMES)).toEqual(['{commentThreads}', '{comments}']);
        expect(namesIn('await db.book.findFirst({ select: { comments: { select: { body: true } } } });', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn('const READ = { id: true, comments: { select: { body: true } } } as const;', COMMENT_NAMES)).toEqual(['{comments}']);
        expect(namesIn("const shape = { 'commentThreads': true };", COMMENT_NAMES)).toEqual(['{commentThreads}']);
        expect(namesIn('const READ = { editorQuestion: { select: { sessionId: true } } };', QUEUE_NAMES)).toEqual(['{editorQuestion}']);
        expect(namesIn('const p = { comments: { view: true, write: false } }; const s = z.object({ thread: z.number() });', COMMENT_NAMES)).toEqual([]);
        expect(namesIn('await db.book.findFirst({ where: { comments: { some: {} } } });', COMMENT_NAMES)).toEqual([]);
    });
});
