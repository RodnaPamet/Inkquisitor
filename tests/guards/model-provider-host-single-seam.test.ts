/**
 * Roadmap rule 3, the half the ESLint rule cannot see: no module but the seam
 * names the model provider's API host.
 *
 * `local/anthropic-client-single-seam` refuses every load of the SDK outside
 * `src/lib/ai/client.ts`. A module that called the Messages API with a plain
 * `fetch` would load no SDK and so pass the rule, and it would skip
 * everything the seam enforces: the kill switch, the zero-retention check,
 * the messages-only middleware, the call record and the spend ceiling. So the
 * host itself is held to the seam: in every first-party root
 * (`FIRST_PARTY_ROOTS`), only the seam may spell `anthropic.com`, in any case
 * and with any subdomain. Every file that is not bytes is read, whatever its
 * language: a bridge's Python, C# or C++ could call the provider as easily as
 * a TypeScript module (Phase 10.1).
 *
 * The population is git's (`firstPartyFiles`), never a hand-written skip list.
 */
import * as path from 'node:path';
import { BINARY_EXTENSIONS } from '../helpers/binary-extensions';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyFiles, repoRelative } from '../helpers/repo-files';

const SEAM = 'src/lib/ai/client.ts';
// Every host-like token in the text is compared with the provider's host:
// the host itself or any subdomain of it, in any case. Tokens are runs of
// letters, digits, dots and hyphens (one character class, so the match is
// linear), with leading and trailing dots trimmed.
const HOST = 'anthropic.com';
const HOST_TOKEN = /[a-z0-9.-]+/gi;
const namesHost = (text: string): boolean =>
    (text.match(HOST_TOKEN) ?? []).some((token) => {
        let start = 0;
        let end = token.length;
        while (start < end && token[start] === '.') start += 1;
        while (end > start && token[end - 1] === '.') end -= 1;
        const host = token.slice(start, end).toLowerCase();
        return host === HOST || host.endsWith(`.${HOST}`);
    });

const sourcesOf = (p: Population): string[] =>
    firstPartyFiles({}, p.files)
        .map(repoRelative)
        .filter((rel) => !BINARY_EXTENSIONS.has(path.extname(rel).toLowerCase()));
const offendersIn = (p: Population): string[] => sourcesOf(p).filter((rel) => rel !== SEAM && namesHost(p.textOf(rel)));

it('the population is real: the seam itself is read and does name the host', () => {
    const sources = sourcesOf(GIT_POPULATION);
    expect(sources).toContain(SEAM);
    expect(namesHost(GIT_POPULATION.textOf(SEAM))).toBe(true);
    expect(sources.length).toBeGreaterThan(100);
});

it('no other first-party file names the provider’s host', () => {
    expect(offendersIn(GIT_POPULATION)).toEqual([]);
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
