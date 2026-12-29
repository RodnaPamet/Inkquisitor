/**
 * A FOLDER UNDER ANOTHER LICENCE STAYS ONE (Phase 10.1, D80): each folder of `bridges/` is in `BRIDGE_FOLDERS` with its
 * licence, carries that licence's own text, and `bridges/blender` (GPL) neither imports nor is imported by anything else
 * in the repository. A GPL module imported into the server, or a BUSL module into the add-on, would put one work under
 * two licences that do not allow it.
 *
 * What counts as an import: a JavaScript or TypeScript specifier, by the file it names (`resolveSpecifier`); a Python
 * import whose module is found only on the other side of the line, or a relative one that climbs across it; a quoted C or
 * C++ `#include`, by its path. Starting a bridge as a process of its own, and handing it a file, is how the two talk, and
 * is no import. The folders are empty until Phase 14, so each case is planted. WHAT THIS GUARD DEFENDS AGAINST (owner
 * decision 14): honest mistakes.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BRIDGE_FOLDERS, LICENCE_HASHES, licenceHash } from '../helpers/bridge-folders';
import { maskCLike, pythonImports, type PythonImport } from '../helpers/bridge-source';
import { namedSpecifiers, resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { isCodeFile, isCodeModule, REPO_ROOT, repoRelative } from '../helpers/repo-files';

const BLENDER = 'bridges/blender/';
const PYTHON = /\.pyw?i?$/i;
const C_FAMILY = /\.(?:c|cc|cpp|cxx|h|hh|hpp|inl)$/i;

/** Folders under bridges/ nobody decided a licence for, code beside them, and a missing or a wrong LICENSE. */
function licenceProblems(p: Population): string[] {
    const inside = p.files.filter((f) => f.startsWith('bridges/'));
    const folders = [...new Set(inside.filter((f) => f.split('/').length > 2).map((f) => f.split('/').slice(0, 2).join('/')))].sort();
    const out = inside.filter((f) => f.split('/').length === 2 && isCodeFile(f)).map((f) => `${f}: code under no bridge folder, so under no licence of its own`);
    for (const folder of folders) {
        const licence = BRIDGE_FOLDERS[folder];
        const file = `${folder}/LICENSE`;
        if (licence === undefined) out.push(`${folder}: not in BRIDGE_FOLDERS (its licence is the owner's decision)`);
        else if (!p.files.includes(file)) out.push(`${file}: not found (${licence})`);
        else if (licenceHash(licence, p.textOf(file)) !== LICENCE_HASHES[licence]) out.push(`${file}: not the text of ${licence}`);
    }
    return out;
}

const isBlender = (file: string): boolean => file.startsWith(BLENDER);

/** Whether a Python import could be served by `file`: `a.b` by `…/a/b.py`, `…/a/b/__init__.py` or a folder `…/a/b/`; `from a import b` also by `a.b`. */
function servedBy(imported: PythonImport, file: string): boolean {
    const dotted = [imported.module, ...imported.names.map((n) => `${imported.module}.${n}`)].filter((m) => m !== '' && !m.startsWith('.'));
    return dotted.some((m) => {
        const at = `/${m.replace(/\./g, '/')}`;
        const rooted = `/${file}`;
        return rooted.endsWith(`${at}.py`) || rooted.includes(`${at}/`);
    });
}

/** Every import, in either direction, between bridges/blender and the rest, as `<importer>:<line>: …`. */
function crossingImports(p: Population): string[] {
    const out: string[] = [];
    const known = new Set(p.files.map((f) => path.join(REPO_ROOT, f)));
    const python = p.files.filter((f) => PYTHON.test(f));
    for (const file of python) {
        const side = isBlender(file);
        const own = python.filter((f) => isBlender(f) === side);
        const other = python.filter((f) => isBlender(f) !== side);
        for (const imported of pythonImports(p.textOf(file))) {
            const where = `${file}:${imported.line}: imports ${'.'.repeat(imported.level)}${imported.module || imported.names.join(', ')}`;
            if (imported.level > 0) {
                const base = path.posix.join(path.posix.dirname(file), ...Array.from({ length: imported.level - 1 }, () => '..'), ...imported.module.split('.'), '/');
                if (isBlender(base) !== side) out.push(`${where}, across the bridges/blender line`);
            } else if (!own.some((f) => servedBy(imported, f)) && other.some((f) => servedBy(imported, f))) out.push(`${where}, found only across the bridges/blender line`);
        }
    }
    for (const file of p.files.filter(isCodeModule)) {
        const side = isBlender(file);
        const text = p.textOf(file);
        if (!side && !text.includes('blender')) continue; // a specifier into the folder spells its name
        for (const spec of namedSpecifiers(text)) {
            const target = resolveSpecifier(spec, path.join(REPO_ROOT, file), (candidate) => known.has(candidate));
            if (target !== null && isBlender(repoRelative(target)) !== side) out.push(`${file}: imports ${repoRelative(target)}, across the bridges/blender line`);
        }
    }
    for (const file of p.files.filter((f) => C_FAMILY.test(f))) {
        const { code, strings } = maskCLike(p.textOf(file));
        for (const m of code.matchAll(/^[ \t]*#[ \t]*include[ \t]*(?=")/gm)) {
            const spec = strings.get(m.index + m[0].length) ?? '';
            const target = path.posix.join(path.posix.dirname(file), spec);
            if (p.files.includes(target) && isBlender(target) !== isBlender(file)) out.push(`${file}: includes ${target}, across the bridges/blender line`);
        }
    }
    return out.sort();
}

const fixture = (name: string): string => fs.readFileSync(path.join(REPO_ROOT, 'tests/fixtures/licences', name), 'utf8');
const GPL = fixture('gpl-3.0.txt');
const MIT = fixture('mit.txt');

it('holds over the repository as it stands', () => {
    expect(licenceProblems(GIT_POPULATION)).toEqual([]);
    expect(crossingImports(GIT_POPULATION)).toEqual([]);
});

describe('each bridge folder carries its own licence', () => {
    const complete = Object.fromEntries(Object.entries(BRIDGE_FOLDERS).flatMap(([folder, licence]) => [[`${folder}/LICENSE`, licence === 'MIT' ? MIT : GPL], [`${folder}/README.md`, 'words']]));

    it('the four, with the texts the table names, pass', () => {
        expect(BRIDGE_FOLDERS).toEqual({ 'bridges/blender': 'GPL-3.0-or-later', 'bridges/unreal': 'MIT', 'bridges/unity': 'MIT', 'bridges/maya': 'MIT' });
        expect(licenceProblems(withPlants(complete))).toEqual([]);
    });

    it('a folder nobody decided, a missing LICENSE, an MIT text in bridges/blender and code beside the folders each fail', () => {
        expect(licenceProblems(withPlants({ ...complete, 'bridges/godot/LICENSE': MIT }))).toEqual(["bridges/godot: not in BRIDGE_FOLDERS (its licence is the owner's decision)"]);
        expect(licenceProblems(withPlants({ 'bridges/unity/Editor/Bridge.cs': 'class Bridge {}' }))).toEqual(['bridges/unity/LICENSE: not found (MIT)']);
        expect(licenceProblems(withPlants({ ...complete, 'bridges/blender/LICENSE': MIT }))).toEqual(['bridges/blender/LICENSE: not the text of GPL-3.0-or-later']);
        expect(licenceProblems(withPlants({ ...complete, 'bridges/maya/LICENSE': GPL }))).toEqual(['bridges/maya/LICENSE: not the text of MIT']);
        expect(licenceProblems(withPlants({ ...complete, 'bridges/shared.py': 'x = 1', 'bridges/README.md': 'words' }))).toEqual(['bridges/shared.py: code under no bridge folder, so under no licence of its own']);
    });

    it('a licence is compared by its words: line endings, wrapping and the holder’s name do not count, a changed term does', () => {
        const held = MIT.replace('<year> <copyright holders>', '2027 Inflect Ltd.').replace(/\n/g, '\r\n');
        expect(licenceProblems(withPlants({ ...complete, 'bridges/unity/LICENSE': held }))).toEqual([]);
        expect(licenceProblems(withPlants({ ...complete, 'bridges/blender/LICENSE': GPL.replace(/https:/g, 'http:').replace(/\n {2,}/g, '\n ') }))).toEqual([]);
        expect(licenceProblems(withPlants({ ...complete, 'bridges/unity/LICENSE': MIT.replace('without restriction', 'for private use') }))).toEqual(['bridges/unity/LICENSE: not the text of MIT']);
        expect(licenceProblems(withPlants({ ...complete, 'bridges/blender/LICENSE': GPL.slice(0, 20_000) }))).toHaveLength(1);
    });
});

describe('nothing is imported across the bridges/blender line, in either direction', () => {
    it('refuses a Python import that only the other side can serve, and a relative one that climbs across', () => {
        const planted = withPlants({
            'bridges/blender/runner/runner.py': 'import bpy\nimport json\nfrom ink import job\nfrom ink_core.protocol import encode\n',
            'bridges/blender/runner/ink/job.py': 'from . import result\nfrom ....unreal import shared\n',
            'bridges/blender/runner/ink/result.py': 'x = 1\n',
            'bridges/unreal/Inkquisitor/Content/Python/ink_core/protocol.py': 'import json\nimport ink.job\n# from ink import job\n',
            'bridges/unreal/shared.py': 'import importlib\nm = importlib.import_module("ink.result")\n',
        });
        expect(crossingImports(planted)).toEqual([
            'bridges/blender/runner/ink/job.py:2: imports ....unreal, across the bridges/blender line',
            'bridges/blender/runner/runner.py:4: imports ink_core.protocol, found only across the bridges/blender line',
            'bridges/unreal/Inkquisitor/Content/Python/ink_core/protocol.py:2: imports ink.job, found only across the bridges/blender line',
            'bridges/unreal/shared.py:2: imports ink.result, found only across the bridges/blender line',
        ]);
    });

    it('lets each side import a module of its own by a name the other side also has', () => {
        const planted = withPlants({ 'bridges/blender/runner/commands/move.py': 'import names', 'bridges/blender/runner/names.py': '', 'bridges/maya/names.py': '', 'bridges/maya/tool.py': 'import names' });
        expect(crossingImports(planted)).toEqual([]);
    });

    it('refuses a module specifier and an include by the file each names, and not a path handed to a process', () => {
        const planted = withPlants({
            'src/planted/a.ts': "import names from '../../bridges/blender/names.json';\nvoid names;",
            'src/planted/b.ts': "export const runner = 'bridges/blender/runner/runner.py';",
            'bridges/blender/names.json': '{}',
            'bridges/blender/tools/build.mjs': "import { REPO_ROOT } from '../../../src/env';\nvoid REPO_ROOT;",
            'bridges/blender/native/x.h': 'int x;',
            'bridges/unreal/Source/y.cpp': '#include "../../blender/native/x.h"\n#include "z.h"\n// #include "../../blender/native/x.h"',
        });
        expect(crossingImports(planted)).toEqual([
            'bridges/blender/tools/build.mjs: imports src/env.ts, across the bridges/blender line',
            'bridges/unreal/Source/y.cpp: includes bridges/blender/native/x.h, across the bridges/blender line',
            'src/planted/a.ts: imports bridges/blender/names.json, across the bridges/blender line',
        ]);
    });
});
