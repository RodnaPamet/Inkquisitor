/**
 * THE FREE LIBRARY HAS TWO DOORS (Phase 14.6): the tool host's errands (search, bringing files in) and the usecase of the
 * route that hands on its small pictures. Nothing else of the product's own code takes a value from the modules that ask
 * its servers, and no other module names one of its hosts: so a new place that reached the library would have to be
 * written here first, with why, and "off" stays one question asked in few places.
 *
 * Types, and the words a page shows (`library/words.ts`) and the setting (`library/setting.ts`, which asks no server), are
 * anybody's. Written for honest mistakes: a computed `import()` is an edge it cannot see (another guard refuses those).
 */
import path from 'node:path';
import { bundledSpecifiers, resolveSpecifier } from '../helpers/client-import-graph';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyModules, REPO_ROOT, repoRelative } from '../helpers/repo-files';

/** The modules that ask the library's servers. */
const ASKS = ['src/lib/game/asset/library/index.ts', 'src/lib/game/asset/library/polyhaven.ts'];
/** The two doors, and why each is one. */
const DOORS: Readonly<Record<string, string>> = {
    'src/app-layer/tool-host/errands.ts': 'the tool host: a search, and fetching what is brought in',
    'src/app-layer/usecases/asset-errands.ts': 'the picture route: a result’s small picture, so that the page’s policy names no host of theirs',
};
const HOSTS = /polyhaven\.(com|org)/;
/** Where a host may be written: the one module that asks them. Wording for people is in the catalogue and the docs, which are no code. */
const NAMES_A_HOST = ['src/lib/game/asset/library/polyhaven.ts'];

function offenders(p: Population): { importers: string[]; namers: string[] } {
    const files = new Set(p.files);
    const importers: string[] = [];
    const namers: string[] = [];
    for (const file of firstPartyModules(p.files)) {
        const rel = path.isAbsolute(file) ? repoRelative(file) : file;
        const text = p.textOf(rel);
        if (HOSTS.test(text) && !NAMES_A_HOST.includes(rel)) namers.push(rel);
        if (ASKS.includes(rel) || rel in DOORS) continue;
        const takes = bundledSpecifiers(text, rel).some((spec) => {
            const at = resolveSpecifier(spec, path.join(REPO_ROOT, rel), (f) => files.has(repoRelative(f)));
            return at !== null && ASKS.includes(repoRelative(at));
        });
        if (takes) importers.push(rel);
    }
    return { importers, namers };
}

it('nothing but the two doors takes a value from the modules that ask the library, and nothing else names its hosts', () => {
    expect(offenders(GIT_POPULATION)).toEqual({ importers: [], namers: [] });
    for (const door of [...Object.keys(DOORS), ...ASKS]) expect(GIT_POPULATION.files).toContain(door);
});

it('finds a third door wherever code may live, and a host written anywhere', () => {
    const planted = offenders(
        withPlants({
            'desktop/main/library.ts': "import { searchLibrary } from '../../src/lib/game/asset/library';\nexport const s = searchLibrary;\n",
            'src/components/assets/Direct.tsx': "import { listPolyHaven } from '@/lib/game/asset/library/polyhaven';\nexport const l = listPolyHaven;\n",
            'scripts/thumbs.ts': "export const at = 'https://cdn.polyhaven.com/asset_img/thumbs/x.png';\n",
            'src/components/assets/TypesOnly.tsx': "import type { LibraryItem } from '@/lib/game/asset/library';\nexport type T = LibraryItem;\n",
        }),
    );
    expect(planted.importers).toEqual(['desktop/main/library.ts', 'src/components/assets/Direct.tsx']);
    expect(planted.namers).toEqual(['scripts/thumbs.ts']);
});
