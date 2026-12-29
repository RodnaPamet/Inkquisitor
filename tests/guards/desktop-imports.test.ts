/**
 * WHAT THE DESKTOP APPLICATION AND THE SERVER MAY IMPORT OF EACH OTHER (Phase 10.1, D68). Three rules, written before
 * `desktop/` holds a file, so its first module meets them:
 *
 *   1. `electron` (and any package of its family: `electron-…`, `@electron/…`) is named only under `desktop/`. The
 *      server's install does not hold it, and a module that needs it cannot run in the web tier, the worker or a browser;
 *   2. nothing outside `desktop/` (tests aside) names a module of `desktop/`: the folder is left out of the server's
 *      image and of its type check, so such an import would build here and fail there;
 *   3. a module of `desktop/` names repository code outside it only from `DESKTOP_SHARED_PATHS`. The desktop application
 *      starts and supervises the server as a process of its own; a usecase or the model layer imported into Electron's
 *      process would run beside the server's policies instead of behind them. (What a shared module itself imports is
 *      read in that module's own review: this rule is about desktop/'s own imports.)
 *
 * A specifier counts by the file it NAMES (`resolveSpecifier`), however it is spelt, and a type-only import counts too:
 * it needs the other side's files at the type check. WHAT THIS GUARD DEFENDS AGAINST (owner decision 14): honest mistakes, as every structural guard here.
 */
import * as path from 'node:path';
import { namedSpecifiers, resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { codeModuleFiles, REPO_ROOT, repoRelative } from '../helpers/repo-files';

/** The repository's paths `desktop/` may import, a folder ending in `/`, each with why. A new one is a review decision. */
const DESKTOP_SHARED_PATHS: Readonly<Record<string, string>> = {
    'scripts/local/': 'what starts a local installation (its database, its settings, its processes): the terminal and the desktop application start it the same way',
    'src/lib/edition.ts': 'which edition is running: a pure module with no Node-only import, the one reading of INKQUISITOR_EDITION',
};

const inDesktop = (rel: string): boolean => rel.startsWith('desktop/');
const isShared = (rel: string): boolean => Object.keys(DESKTOP_SHARED_PATHS).some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p));
const isElectron = (spec: string): boolean => /^(?:electron(?:$|[/-])|@electron\/)/.test(spec);

function desktopImportProblems(p: Population): string[] {
    const out: string[] = [];
    const known = new Set(p.files.map((f) => path.join(REPO_ROOT, f)));
    /** The repository file a specifier in `rel` names, a planted one included, or null for a package. */
    const target = (spec: string, rel: string): string | null => {
        const found = resolveSpecifier(spec, path.join(REPO_ROOT, rel), (candidate) => known.has(candidate));
        return found === null ? null : repoRelative(found);
    };
    for (const rel of codeModuleFiles({ tests: false }, p.files).map(repoRelative)) {
        const text = p.textOf(rel);
        const desktop = inDesktop(rel);
        if (!desktop && !/electron|desktop/.test(text)) continue; // neither rule's word is in the file
        for (const spec of namedSpecifiers(text)) {
            const to = target(spec, rel);
            if (desktop) {
                if (to !== null && !inDesktop(to) && !isShared(to)) out.push(`${rel}: names ${to}, which is not in DESKTOP_SHARED_PATHS`);
                continue;
            }
            if (isElectron(spec)) out.push(`${rel}: names ${spec}, which only desktop/ may`);
            if (to !== null && inDesktop(to)) out.push(`${rel}: names ${to}, a module of the desktop application`);
        }
    }
    return out.sort();
}

it('holds over the repository as it stands', () => {
    expect(desktopImportProblems(GIT_POPULATION)).toEqual([]);
});

it('each shared path says why', () => {
    for (const [shared, why] of Object.entries(DESKTOP_SHARED_PATHS)) expect([shared, why.length > 20]).toEqual([shared, true]);
});

it('refuses electron anywhere but desktop/, however it is imported', () => {
    const spellings: ReadonlyArray<readonly [string, string]> = [
        ['src/planted/a.ts', "import { app } from 'electron';"],
        ['src/planted/b.ts', "import type { BrowserWindow } from 'electron';"],
        ['src/planted/c.ts', "const { app } = require('electron/main');"],
        ['src/planted/d.ts', "const m = await import('electron-updater');"],
        ['scripts/planted.mjs', "import { rebuild } from '@electron/rebuild';"],
        ['packages/ui/src/planted.tsx', "let w: import('electron').BrowserWindow;"],
        ['bridges/unity/planted.cts', "import electron = require('electron');"],
    ];
    for (const [file, text] of spellings) expect([file, desktopImportProblems(withPlants({ [file]: text }))]).toEqual([file, [expect.stringContaining(`${file}: names `)]]);
    const fine = withPlants({
        'desktop/x.ts': "import { app } from 'electron';\nimport { autoUpdater } from 'electron-updater';",
        'src/planted/e.ts': "// import { app } from 'electron';\nexport const what = 'electron';\nimport { x } from 'electronics';\nvoid x;",
    });
    expect(desktopImportProblems(fine)).toEqual([]);
});

it('refuses an import of desktop/ from the server, the package, a script or a bridge', () => {
    const plants = {
        'desktop/window.ts': 'export const size = 1;',
        'src/planted/a.ts': "import { size } from '../../desktop/window';\nvoid size;",
        'src/planted/b.ts': "import type { Size } from 'desktop/window';",
        'scripts/planted.mjs': "import { size } from '../desktop/window.js';\nvoid size;",
        'packages/ui/src/planted.ts': "export * from '../../../desktop/window';",
        'bridges/unity/planted.js': "require('../../desktop/window');",
    };
    expect(desktopImportProblems(withPlants(plants))).toEqual(
        Object.keys(plants).filter((f) => !inDesktop(f)).sort().map((f) => `${f}: names desktop/window.ts, a module of the desktop application`),
    );
});

it('lets desktop/ name only the shared paths, however it spells them', () => {
    const problems = desktopImportProblems(
        withPlants({
            'desktop/x.ts': "import { start } from '../scripts/local/start.js';\nimport { EDITION } from '@/lib/edition';\nimport { own } from './own';\nimport { z } from 'zod';\nimport * as fs from 'node:fs';\nvoid [start, EDITION, own, z, fs];",
            'desktop/own.ts': "import { env } from '../src/env';\nexport const own = env;",
            'desktop/src/types.ts': "import type { X } from '@/lib/bible/kinds';\nimport { Button } from '@inkquisitor/ui/components/ui/button';\nvoid Button;",
            'desktop/src/old.cts': "import check = require('../../scripts/check-lock.js');\nvoid check;",
            'src/lib/edition.ts': "export const EDITION = 'LOCAL';",
            'scripts/local/start.ts': 'export const start = 1;',
        }),
    );
    expect(problems).toEqual([
        'desktop/own.ts: names src/env.ts, which is not in DESKTOP_SHARED_PATHS',
        'desktop/src/old.cts: names scripts/check-lock.js, which is not in DESKTOP_SHARED_PATHS',
        'desktop/src/types.ts: names packages/ui/src/components/ui/button.tsx, which is not in DESKTOP_SHARED_PATHS',
        'desktop/src/types.ts: names src/lib/bible/kinds.ts, which is not in DESKTOP_SHARED_PATHS',
    ]);
});
