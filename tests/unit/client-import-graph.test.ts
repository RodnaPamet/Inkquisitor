/**
 * The import graph's resolution (tests/helpers/client-import-graph.ts) names the file the bundlers name, whatever the
 * spelling: the guards that ask what a module reaches (the ledger, the judge, the model modules the comments and D3
 * guards derive) are as blind as this resolver is. Final review, tests-2: a specifier written with an output extension
 * (`@/lib/ai/call-structured.js`), which tsc, esbuild and tsx all read as the TypeScript source, resolved to nothing,
 * and the guards took it for a package.
 */
import * as path from 'node:path';
import { ambiguousModuleFiles, reachFrom, resolveSpecifier, typeScriptSourcesOf } from '../helpers/client-import-graph';
import { REPO_ROOT, repoRelativeFiles } from '../helpers/repo-files';

const at = (rel: string) => path.join(REPO_ROOT, rel);

describe('the import graph resolves a specifier to the file the bundlers name', () => {
    it('reads an output extension as its TypeScript source, by every spelling of the path', () => {
        const from = at('src/app-layer/usecases/continuity-check.ts');
        const core = at('src/lib/ai/call-structured.ts');
        for (const spec of ['@/lib/ai/call-structured', '@/lib/ai/call-structured.js', '../../lib/ai/call-structured.js', 'src/lib/ai/call-structured.js', '@/lib/ai/call-structured.ts', '@/lib/ai/call-structured.jsx', '../../lib/ai/call-structured.jsx'])
            expect([spec, resolveSpecifier(spec, from)]).toEqual([spec, core]);
        // a .tsx source behind .js and .jsx, and an index behind a folder, as before
        expect(resolveSpecifier('@/components/ui/button.js', from)).toBe(resolveSpecifier('@/components/ui/button', from));
        expect(resolveSpecifier('@/components/ui/button', from)).toMatch(/\.tsx$/);
        expect(resolveSpecifier('@/components/ui/button.jsx', from)).toBe(resolveSpecifier('@/components/ui/button', from));
        // a name that is no file is still a package, and a path out of the root is none
        expect(resolveSpecifier('@/lib/ai/no-such-module.js', from)).toBeNull();
        expect(resolveSpecifier('zod', from)).toBeNull();
        expect(typeScriptSourcesOf('a/x.js')).toEqual(['a/x.ts', 'a/x.tsx']);
        expect(typeScriptSourcesOf('a/x.jsx')).toEqual(['a/x.ts', 'a/x.tsx']);
        expect(typeScriptSourcesOf('a/x.mjs')).toEqual(['a/x.mts']);
        expect(typeScriptSourcesOf('a/x.cjs')).toEqual(['a/x.cts']);
        expect(typeScriptSourcesOf('a/x.ts')).toEqual([]);
    });

    it('follows an edge written with an output extension', () => {
        const reach = reachFrom([at('src/app-layer/usecases/model-calls.ts')]);
        expect(reach.reached.has(at('src/lib/ai/call-structured.ts'))).toBe(true);
    });

    it('holds no output file beside its source, so no two bundlers name different files for one specifier', () => {
        expect(ambiguousModuleFiles(repoRelativeFiles())).toEqual([]);
        expect(ambiguousModuleFiles(['src/lib/a.ts', 'src/lib/a.js', 'src/lib/b.tsx', 'src/lib/b.jsx', 'src/lib/c.mts', 'src/lib/c.mjs', 'src/lib/d.js'])).toEqual(['src/lib/a.js', 'src/lib/b.jsx', 'src/lib/c.mjs']);
        // `.jsx` names a `.ts` source too, and a `.ts` beside a `.tsx` of one name is read differently by tsc and esbuild
        expect(ambiguousModuleFiles(['src/lib/e.ts', 'src/lib/e.jsx', 'src/lib/f.ts', 'src/lib/f.tsx'])).toEqual(['src/lib/e.jsx', 'src/lib/f.tsx']);
    });
});
