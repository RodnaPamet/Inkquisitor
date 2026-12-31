/**
 * Roadmap rule 3, the half the ESLint rule cannot see: no module but a provider's own file names that provider's API
 * host (decision D76, subphase 10.4: one file per provider, in `src/lib/ai/providers/`).
 *
 * `local/anthropic-client-single-seam` refuses every load of a provider's SDK outside that provider's file. A module
 * that called a provider's API with a plain `fetch` would load no SDK and so pass the rule, and it would skip
 * everything the seam enforces: the kill switch, the zero-retention check, the messages-only middleware, the call
 * record and the spend ceiling. So each provider's hosts are held to its file: in every first-party root
 * (`FIRST_PARTY_ROOTS`), only the file `PROVIDER_SEAMS` names for a provider (and the seam table itself,
 * `src/lib/ai/providers/seams.json`) may spell one of its hosts, in any case and with any subdomain. Every file that is
 * not bytes is read, whatever its language: a bridge's Python, C# or C++ could call a provider as easily as a
 * TypeScript module (Phase 10.1).
 *
 * The table is read here as the registry reads it, and held to the folder: a provider in the list with no file, and a
 * file in `src/lib/ai/providers/` with no entry, each fail.
 *
 * The population is git's (`firstPartyFiles`), never a hand-written skip list.
 */
import * as path from 'node:path';
import { BINARY_EXTENSIONS } from '../helpers/binary-extensions';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyFiles, repoRelative } from '../helpers/repo-files';
import { PROVIDER_SEAMS } from '@/lib/ai/providers/registry';
import { PROVIDER_IDS } from '@/lib/ai/providers/types';

const FOLDER = 'src/lib/ai/providers/';
const TABLE = `${FOLDER}seams.json`;
/** The folder's own files that are no provider: the interface, the registry and the table. */
const FOLDER_FILES = new Set([`${FOLDER}types.ts`, `${FOLDER}registry.ts`, TABLE]);

interface Seam {
    readonly file: string;
    readonly packages: readonly string[];
    readonly hosts: readonly string[];
}
const seamsOf = (p: Population): Record<string, Seam> => JSON.parse(p.textOf(TABLE)) as Record<string, Seam>;
const SEAMS = seamsOf(GIT_POPULATION);
const SEAM = SEAMS.anthropic.file;

// Every host-like token in the text is compared with a provider's host: the
// host itself or any subdomain of it, in any case. Tokens are runs of letters,
// digits, dots and hyphens (one character class, so the match is linear), with
// leading and trailing dots trimmed.
const HOST_TOKEN = /[a-z0-9.-]+/gi;
const hostsNamed = (text: string, hosts: readonly string[]): boolean =>
    (text.match(HOST_TOKEN) ?? []).some((token) => {
        let start = 0;
        let end = token.length;
        while (start < end && token[start] === '.') start += 1;
        while (end > start && token[end - 1] === '.') end -= 1;
        const host = token.slice(start, end).toLowerCase();
        return hosts.some((h) => host === h || host.endsWith(`.${h}`));
    });
const namesHost = (text: string): boolean => hostsNamed(text, SEAMS.anthropic.hosts);

const sourcesOf = (p: Population): string[] =>
    firstPartyFiles({}, p.files)
        .map(repoRelative)
        .filter((rel) => !BINARY_EXTENSIONS.has(path.extname(rel).toLowerCase()));
/** Each file that names a provider's host and is not that provider's file (nor the table). */
const offendersIn = (p: Population, seams: Record<string, Seam> = seamsOf(p)): string[] =>
    sourcesOf(p).filter((rel) => rel !== TABLE && Object.values(seams).some((seam) => rel !== seam.file && hostsNamed(p.textOf(rel), seam.hosts)));

/** What is wrong between the seam table, the provider ids and the folder. */
function tableProblemsIn(p: Population, seams: Record<string, Seam>, ids: readonly string[]): string[] {
    const problems: string[] = [];
    const files = new Set(p.files.map(repoRelative));
    if (JSON.stringify(Object.keys(seams).sort()) !== JSON.stringify([...ids].sort())) problems.push('the table and PROVIDER_IDS name different providers');
    for (const [id, seam] of Object.entries(seams)) {
        if (seam.file !== `${FOLDER}${id}.ts`) problems.push(`${id}: its file is not ${FOLDER}${id}.ts`);
        if (!files.has(seam.file)) problems.push(`${id}: no file`);
        if (seam.packages.length === 0 && seam.hosts.length === 0) problems.push(`${id}: names no package and no host`);
    }
    const seamFiles = new Set(Object.values(seams).map((s) => s.file));
    for (const rel of files) {
        if (rel.startsWith(FOLDER) && !FOLDER_FILES.has(rel) && !seamFiles.has(rel)) problems.push(`${rel}: no entry`);
    }
    return problems.sort();
}

it('the population is real: the seam itself is read and does name the host', () => {
    const sources = sourcesOf(GIT_POPULATION);
    expect(sources).toContain(SEAM);
    expect(SEAM).toBe('src/lib/ai/providers/anthropic.ts');
    expect(namesHost(GIT_POPULATION.textOf(SEAM))).toBe(true);
    expect(sources.length).toBeGreaterThan(100);
});

it('no other first-party file names a provider’s host', () => {
    expect(offendersIn(GIT_POPULATION)).toEqual([]);
});

it('the seam table is the registry’s, and it and the folder agree: every provider has its file, every file its entry', () => {
    expect(PROVIDER_SEAMS).toEqual(SEAMS);
    expect(tableProblemsIn(GIT_POPULATION, SEAMS, PROVIDER_IDS)).toEqual([]);
});

it('a provider in the list with no file, and a file in the folder with no entry, each fail', () => {
    const planted = withPlants({ 'src/lib/ai/providers/other.ts': "export const x = 1;" });
    expect(tableProblemsIn(planted, SEAMS, PROVIDER_IDS)).toEqual(['src/lib/ai/providers/other.ts: no entry']);
    const withoutFile = { ...SEAMS, local: { file: 'src/lib/ai/providers/local.ts', packages: [], hosts: ['local.example'] } };
    expect(tableProblemsIn(GIT_POPULATION, withoutFile, [...PROVIDER_IDS, 'local'])).toEqual(['local: no file']);
    expect(tableProblemsIn(GIT_POPULATION, SEAMS, [...PROVIDER_IDS, 'local'])).toEqual(['the table and PROVIDER_IDS name different providers']);
});

it('a provider host planted outside its file fails, and inside it passes', () => {
    const seams = { ...SEAMS, other: { file: 'src/lib/ai/providers/other.ts', packages: ['@other/'], hosts: ['other-provider.example'] } };
    const planted = withPlants({
        'src/lib/ai/providers/other.ts': "const BASE = 'https://api.other-provider.example';",
        'src/lib/ai/call-structured.ts': "const BASE = 'https://api.other-provider.example';",
        'src/lib/ai/providers/registry.ts': "const H = 'https://api.anthropic.com';",
    });
    expect(offendersIn(planted, seams)).toEqual(['src/lib/ai/call-structured.ts', 'src/lib/ai/providers/registry.ts']);
});

it('a desktop module, and a bridge in Python, C# or C++, that names the host fails by its file name (Phase 10.1)', () => {
    const planted = withPlants({
        'desktop/x.ts': "await fetch('https://api.anthropic.com/v1/messages');",
        'bridges/blender/inkquisitor/net.py': 'URL = "https://API.Anthropic.com/v1/messages"',
        'bridges/unity/Editor/Net.cs': 'const string Url = "https://api.anthropic.com";',
        'bridges/unreal/Source/Net.cpp': 'const TCHAR* Url = TEXT("https://api.anthropic.com");',
        'bridges/unreal/Source/Net.h': '// the host is api.anthropic.com',
        'desktop/other.ts': "await fetch('https://example.com/not-anthropic.com.example');",
    });
    expect(offendersIn(planted)).toEqual([
        'bridges/blender/inkquisitor/net.py',
        'bridges/unity/Editor/Net.cs',
        'bridges/unreal/Source/Net.cpp',
        'bridges/unreal/Source/Net.h',
        'desktop/x.ts',
    ]);
});
