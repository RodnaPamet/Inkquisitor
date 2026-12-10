/**
 * COMMENTS NEVER REACH A MODEL, AND NO MODEL MODULE READS THE EDITOR QUEUE (Phase 7.3, D46) — held by structure.
 *
 * A comment's body is author text that no feature sends to a model: it is shown to the book's members and
 * collaborators, carried in the full export, and nothing else. So:
 *
 *   1. no MODEL MODULE (the model layer's core and every module under src that imports it directly, derived from the
 *      import graph exactly as the D3 guard derives it) reaches the comments usecase through its imports;
 *   2. no module any model module reaches — other than the collaboration repository that defines it — names
 *      `CommentRepository`, the Prisma delegates `comment` / `commentThread`, or the tables in raw SQL;
 *   3. no model module itself names the editor queue (`EditorQuestionRepository`, the `editorQuestion` delegate, the
 *      table in SQL): an editor's question reaches a model ONLY as an asked `Question` — written by the editor round,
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
}

const COMMENT_NAMES: Names = { identifiers: ['CommentRepository'], delegates: ['comment', 'commentThread'], tables: ['Comment', 'CommentThread'] };
const QUEUE_NAMES: Names = { identifiers: ['EditorQuestionRepository'], delegates: ['editorQuestion'], tables: ['EditorQuestion'] };

/** Where a source names any of `names` in code (never in a comment): an identifier, a delegate access, a quoted table in a literal. */
export function namesIn(source: string, names: Names, fileName = 'x.ts'): string[] {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const hits: string[] = [];
    const tableRe = new RegExp(`"(${names.tables.join('|')})"`);
    const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && names.identifiers.includes(node.text)) hits.push(node.text);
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
});
