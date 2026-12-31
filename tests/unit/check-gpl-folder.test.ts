/**
 * THE GPL FOLDER'S OWN CHECK (Phase 14.H, item 12): `scripts/check-gpl-folder.js` passes on the repository as git holds
 * it, and refuses each thing it is there to refuse, planted.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { problemsOf, runsOf } = require('../../scripts/check-gpl-folder.js') as {
    problemsOf(files: readonly string[], read: (f: string) => Buffer, packageRoot?: string | null): string[];
    runsOf(text: string): [string, number][];
};

const ROOT = process.cwd();
const tracked = (): string[] => execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
const SPDX = '# SPDX-License-Identifier: GPL-3.0-or-later\n';
const PASSAGE = ['the number of points that every triangle of the mesh names', 'what a reader makes of a list when it unpacks it', 'and a picture that names its bytes once more'];

const planted = (files: Record<string, string | Buffer>) => ({ files: Object.keys(files), read: (f: string) => Buffer.from(files[f]!) });

describe('the GPL folder', () => {
    it('holds its own code alone, as git holds it', () => {
        expect(execFileSync(process.execPath, ['scripts/check-gpl-folder.js'], { cwd: ROOT, encoding: 'utf8' })).toContain('holds its own code alone');
    });

    it('refuses a compiled file, a Python file with no SPDX line, a product file copied in, and a passage carried over in another language', () => {
        const p = planted({
            'src/lib/x.ts': `// ${PASSAGE.join('\n// ')}\nexport const x = 1;\n`,
            'scripts/y.ts': 'export const same = "bytes";\n',
            'bridges/blender/runner/ink/a.py': `${SPDX}# ${PASSAGE.join('\n# ')}\n`,
            'bridges/blender/runner/ink/b.py': 'print(1)\n',
            'bridges/blender/runner/ink/c.cpython-313.pyc': Buffer.from([0x0d, 0x0d, 0x0a]),
            'bridges/blender/runner/ink/same.json': 'export const same = "bytes";\n',
        });
        expect(problemsOf(p.files, p.read)).toEqual([
            'bridges/blender/runner/ink/b.py: its first line is not its SPDX GPL line',
            'bridges/blender/runner/ink/c.cpython-313.pyc: no source a person reads (only text files are kept in the folder)',
            'bridges/blender/runner/ink/a.py:2: three lines in a row that src/lib/x.ts:1 holds too',
            'bridges/blender/runner/ink/same.json: the same bytes as scripts/y.ts',
        ]);
    });

    it('two lines alike, or short lines alike, are no passage', () => {
        const p = planted({
            'src/lib/x.ts': `// ${PASSAGE[0]}\n// ${PASSAGE[1]}\nconst a = 1;\n`,
            'bridges/blender/runner/ink/a.py': `${SPDX}# ${PASSAGE[0]}\n# ${PASSAGE[1]}\nx = 2\n`,
        });
        expect(problemsOf(p.files, p.read)).toEqual([]);
        expect(runsOf('return\nelse:\n}\n')).toEqual([]);
    });

    describe('a package', () => {
        let pkg: string;
        beforeEach(() => (pkg = mkdtempSync(path.join(os.tmpdir(), 'gpl-package-'))));
        afterEach(() => rmSync(pkg, { recursive: true, force: true }));
        const put = (file: string, text: string | Buffer) => {
            mkdirSync(path.dirname(path.join(pkg, file)), { recursive: true });
            writeFileSync(path.join(pkg, file), text);
        };
        const p = planted({ 'bridges/blender/LICENSE': 'GPL', 'bridges/blender/runner/runner.py': `${SPDX}x = 1\n`, 'bridges/blender/tests/t.py': `${SPDX}\n` });

        it('carries the licence and every file of the runner byte for byte', () => {
            put('bridges/blender/LICENSE', 'GPL');
            put('bridges/blender/runner/runner.py', `${SPDX}x = 1\n`);
            expect(problemsOf(p.files, p.read, pkg)).toEqual([]);
        });
        it('is refused without its licence, with a changed file, or with a compiled file in place of its source', () => {
            put('bridges/blender/runner/runner.py', `${SPDX}x = 2\n`);
            put('bridges/blender/runner/ink.pyc', Buffer.from([1]));
            expect(problemsOf(p.files, p.read, pkg)).toEqual([
                'bridges/blender/LICENSE: not in the package',
                'bridges/blender/runner/runner.py: in the package, and other bytes than the source',
                'bridges/blender/runner/ink.pyc: compiled, and the package carries no source in its place',
            ]);
        });
    });

    it('reads every file of the folder git lists', () => {
        expect(tracked().filter((f) => f.startsWith('bridges/blender/')).length).toBeGreaterThan(50);
    });
});
