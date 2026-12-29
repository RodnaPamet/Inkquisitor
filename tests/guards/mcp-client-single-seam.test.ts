/**
 * ONE FILE LOADS THE MCP CLIENT (Phase 13.6, D77), `src/lib/tools/mcp-client.ts`, as one loads the model's: the pinned tool
 * list, the allowlist, the refusals and the bounds are that file's, and a second importer would have none of them. The
 * server package is for the tests alone, since we offer no server; the 1.x package (`@modelcontextprotocol/sdk`), whose
 * client and server are one, is nobody's. Every tree is read. It is written for honest mistakes.
 */
import lock from '../../package-lock.json';
import manifest from '../../package.json';
import { bundledSpecifiers } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { codeModuleFiles, repoRelative } from '../helpers/repo-files';

const SCOPE = '@modelcontextprotocol/';
const CLIENT = 'src/lib/tools/mcp-client.ts';

const may = (file: string, spec: string): boolean => {
    const name = spec.slice(SCOPE.length).split('/')[0];
    return (name === 'client' && file === CLIENT) || (name === 'server' && file.startsWith('tests/'));
};
/** A type taken from the package is named too: the file's own types are what the rest of the product speaks. */
const typesOf = (text: string): string[] => [...text.matchAll(/\bimport\s+type\b[^;]*?from\s+['"](@modelcontextprotocol\/[^'"]+)['"]/g)].map((m) => m[1]);
function importers(p: Population): string[] {
    return codeModuleFiles({}, p.files).flatMap((at) => {
        const file = at.startsWith('/') ? repoRelative(at) : at;
        const text = p.textOf(file);
        if (!text.includes(SCOPE)) return [];
        return [...new Set([...bundledSpecifiers(text, file), ...typesOf(text)])].filter((spec) => spec.startsWith(SCOPE)).map((spec) => `${file} → ${spec}`);
    });
}
const refused = (p: Population): string[] => importers(p).filter((line) => !may(...(line.split(' → ') as [string, string])));

it('nothing else imports it, and the file does', () => {
    expect(refused(GIT_POPULATION)).toEqual([]);
    expect(importers(GIT_POPULATION)).toEqual(expect.arrayContaining([`${CLIENT} → ${SCOPE}client`]));
});

it('the versions are exact, the server is no part of the product, and the old package is not installed', () => {
    const { dependencies, devDependencies } = manifest as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    const ours = (list: Record<string, string>) => Object.fromEntries(Object.entries(list).filter(([name]) => name.startsWith(SCOPE)));
    expect(ours(dependencies)).toEqual({ [`${SCOPE}client`]: '2.6.0' });
    expect(ours(devDependencies)).toEqual({ [`${SCOPE}server`]: '2.6.0' });
    expect(Object.keys(lock.packages).filter((at) => at.endsWith(`${SCOPE}sdk`))).toEqual([]);
});

it.each([
    ['src/lib/tools/unreal/planted.ts', `import { Client } from '${SCOPE}client';`],
    ['src/lib/tools/planted.ts', `const { Client } = await import('${SCOPE}client/stdio');`],
    ['src/lib/tools/planted.ts', `import type { Tool } from '${SCOPE}client';`],
    ['src/app/api/planted/route.ts', `import { McpServer } from '${SCOPE}server';`],
    ['desktop/planted.ts', `import { Client } from '${SCOPE}sdk/client/index.js';`],
    ['scripts/planted.mjs', `import '${SCOPE}server/stdio';`],
    ['tests/unit/planted.test.ts', `import { Client } from '${SCOPE}client';`],
    [CLIENT, `import { Client } from '${SCOPE}sdk/client/index.js';`],
])('%s that did would be named', (file, text) => {
    expect(refused(withPlants({ [file]: text }))).toEqual([expect.stringContaining(`${file} → ${SCOPE}`)]);
});
