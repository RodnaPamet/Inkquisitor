/**
 * The vector store's contract is read by every backend and caller from its docblocks (what a retirement deletes, what
 * a rebuild judges), so each one must sit on the declaration it describes. A docblock left above another declaration's
 * own (two in a row, as `RevisionRetirement`'s was when `SourceHash` and `RebuiltElsewhere` were inserted beneath it)
 * documents the wrong thing and leaves its own declaration undocumented, and nothing else notices.
 *
 * Read with the TypeScript parser (syntax only): a declaration carrying two docblocks is one with a dangling block.
 * The file's own header is the one block allowed above the first statement's.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { repoRelativeFiles } from '../helpers/repo-files';

const ROOT = path.resolve(__dirname, '../..');
const SEAM = 'src/app-layer/repositories/vector.repository.ts';

function storeFiles(): string[] {
    return [SEAM, ...repoRelativeFiles().filter((f) => f.startsWith('src/app-layer/repositories/vector/') && f.endsWith('.ts'))];
}

function parse(file: string): ts.SourceFile {
    return ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true);
}

/** Every node carrying more than one docblock, but the file header's on the first statement. */
function danglingDocs(sf: ts.SourceFile): string[] {
    const out: string[] = [];
    const visit = (node: ts.Node) => {
        const docs = (node as { jsDoc?: readonly ts.JSDoc[] }).jsDoc ?? [];
        if (docs.length > 1 && node !== sf.statements[0]) out.push(`${sf.fileName}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`);
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

function docOf(sf: ts.SourceFile, name: string): string {
    const decl = sf.statements.find((s): s is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(s) && s.name.text === name);
    if (!decl) throw new Error(`${name} is not declared in ${sf.fileName}`);
    const docs = (decl as { jsDoc?: readonly ts.JSDoc[] }).jsDoc ?? [];
    return docs.map((d) => (typeof d.comment === 'string' ? d.comment : ts.getTextOfJSDocComment(d.comment) ?? '')).join('\n');
}

describe('the vector store contract’s docblocks sit on what they describe', () => {
    it('reads the store’s files', () => {
        expect(storeFiles()).toEqual(expect.arrayContaining([SEAM, 'src/app-layer/repositories/vector/types.ts']));
    });

    it('carries no docblock left dangling above another declaration’s', () => {
        expect(storeFiles().flatMap((f) => danglingDocs(parse(f)))).toEqual([]);
    });

    it('documents each of the retirement’s shapes with its own block', () => {
        const sf = parse('src/app-layer/repositories/vector/types.ts');
        expect(docOf(sf, 'RevisionRetirement')).toMatch(/^What a retirement did in one workspace/);
        expect(docOf(sf, 'SourceHash')).toMatch(/^A row's id and the content hash/);
        expect(docOf(sf, 'RebuiltElsewhere')).toMatch(/^Rows a retirement deletes covered or not/);
    });
});
