/**
 * No tag-stripping pattern in application code.
 *
 * Markup becomes text through a parser — `HtmlTextReader`
 * (`src/lib/search/plain-text.ts`), the sanitiser behind `plainBlock`, or
 * `valueAsText` (`src/lib/enrichment/validate.ts`) — never through a regular
 * expression that deletes "a `<`, anything, a `>`" (`/<[^>]*>/g`, `/<.*?>/g`).
 * Such a pattern leaves entities undecoded and an unclosed `<script` in
 * place, and it is the shape CodeQL's incomplete multi-character
 * sanitisation query reports at high severity, which the CodeQL check's gate
 * (`scripts/sarif-gate.js`) blocks on. Phase 3.3's evaluation grader carried
 * one; this guard keeps the next out.
 *
 * Specific tags (`/<br\s*\/?>/`, `/<li[^>]*>/`) are line breaks, not
 * sanitisation, and are not what this guards. The population is git's, every first-party root's code
 * modules (`firstPartyModules`).
 */
import ts from 'typescript';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyModules, repoRelative } from '../helpers/repo-files';

const offendersIn = (p: Population): string[] =>
    firstPartyModules(p.files)
        .map(repoRelative)
        .flatMap((file) => anyTagPatternsIn(p.textOf(file), file).map((found) => `${file}: ${found}`));

/** A regex literal's body that matches any tag at all: `<`, then anything up to `>`. */
const ANY_TAG_BODIES: readonly RegExp[] = [/^<\[\^>\][*+]\??>$/, /^<\.[*+]\??>$/, /^<\[\\s\\S\][*+]\??>$/];

function anyTagPatternsIn(source: string, fileName = 'x.ts'): string[] {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const out: string[] = [];
    const visit = (node: ts.Node) => {
        if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
            const text = node.getText(sf);
            const body = text.slice(1, text.lastIndexOf('/'));
            if (ANY_TAG_BODIES.some((p) => p.test(body))) out.push(text);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

describe('no tag-stripping pattern', () => {
    it('recognises the shapes it refuses, and leaves specific tags alone', () => {
        expect(anyTagPatternsIn("const a = s.replace(/<[^>]*>/g, ' ');")).toEqual(['/<[^>]*>/g']);
        expect(anyTagPatternsIn("const a = s.replace(/<[^>]+>/g, '');")).toEqual(['/<[^>]+>/g']);
        expect(anyTagPatternsIn("const a = s.replace(/<.*?>/g, '');")).toEqual(['/<.*?>/g']);
        expect(anyTagPatternsIn("const a = s.replace(/<br\\s*\\/?>/gi, '\\n').replace(/<li[^>]*>/gi, '- ');")).toEqual([]);
    });

    it('no first-party source strips tags with a regular expression', () => {
        expect(offendersIn(GIT_POPULATION)).toEqual([]);
    });

    it('a desktop or bridge module that does fails by its file name (Phase 10.1)', () => {
        const planted = withPlants({ 'desktop/x.ts': "export const t = (s: string) => s.replace(/<[^>]*>/g, '');", 'bridges/unity/y.js': "module.exports = (s) => s.replace(/<.*?>/g, '');" });
        expect(offendersIn(planted)).toEqual(['bridges/unity/y.js: /<.*?>/g', 'desktop/x.ts: /<[^>]*>/g']);
    });
});
