/**
 * WHO SIGNED A PROGRAM (Phase 13.4). The system's own program is asked (`host.ts`), and this reads its answer. The names
 * are the makers' as they are known to sign; nobody here has seen them on a real machine (`docs/game/tool-places.md`),
 * and a name that is another reads "publisher not checked", which only asks for the author's own choice.
 */
import type { Tool } from '../contract';
import type { HostPlatform } from '../host/processes';
import type { DiscoveryHost } from './machine';

/**
 * MAKER   signed by the tool's own maker, and whole
 * OTHER   signed by somebody else
 * NONE    not signed
 * BROKEN  signed, and the file is not what was signed
 * NOT_KNOWN   nobody could say; on Linux always
 */
export type Signature = 'MAKER' | 'OTHER' | 'NONE' | 'BROKEN' | 'NOT_KNOWN';

/** The organisation's name, or its beginning up to a whole word: what stands behind it is the kind of company. */
const MAKERS: Readonly<Record<Tool, readonly string[]>> = {
    BLENDER: ['stichting blender foundation', 'blender foundation'],
    MAYA: ['autodesk'],
    UNITY: ['unity technologies'],
    UNREAL: ['epic games'],
};
const isMaker = (tool: Tool, organisation: string): boolean => {
    const said = organisation.trim().toLowerCase();
    return MAKERS[tool].some((m) => said === m || (said.startsWith(m) && /^[ ,.]/.test(said.slice(m.length))));
};

/**
 * `O=` of a certificate's subject. A name that holds a comma stands in quotes, so the subject is read part by part: what
 * looks like an `O=` inside another part's quotes is that part's text. A part that cannot be read ends it: nobody known.
 */
export function organisationOf(subject: string): string | null {
    for (const [, name, quoted, plain] of subject.matchAll(/\s*([A-Za-z0-9.]+)=(?:"((?:[^"]|"")*)"|([^,"]*))(?:,|$)/gy)) {
        if (name === 'O') return quoted?.replaceAll('""', '"') ?? plain;
    }
    return null;
}

/** What `Get-AuthenticodeSignature` said, as our one line of JSON has it. */
export function readAuthenticode(tool: Tool, text: string): Signature {
    let said: { status?: unknown; subject?: unknown };
    try {
        said = JSON.parse(text) as typeof said;
    } catch {
        return 'NOT_KNOWN';
    }
    if (said?.status === 'NotSigned') return 'NONE';
    if (said?.status === 'HashMismatch') return 'BROKEN';
    if (said?.status !== 'Valid') return 'NOT_KNOWN';
    const organisation = typeof said.subject === 'string' ? organisationOf(said.subject) : null;
    return organisation !== null && isMaker(tool, organisation) ? 'MAKER' : 'OTHER';
}

/**
 * What `codesign` said: whether the file is whole, whether Apple stands behind the certificate, and
 * `Authority=Developer ID Application: <name> (<team>)`. Without Apple that name is worth nothing: anybody can make a
 * certificate of their own with a maker's name on it.
 */
export function readCodesign(tool: Tool, said: { verified: boolean; trusted: boolean; text: string }): Signature {
    if (/code object is not signed at all/i.test(said.text)) return 'NONE';
    if (!said.verified) return 'BROKEN';
    if (!said.trusted) return 'OTHER';
    const m = /^Authority=Developer ID Application: (.+?) \([0-9A-Z]{10}\)$/m.exec(said.text);
    return m && isMaker(tool, m[1]) ? 'MAKER' : 'OTHER';
}

export async function signatureOf(host: DiscoveryHost, tool: Tool, realPath: string): Promise<Signature> {
    if (host.platform === 'linux') return 'NOT_KNOWN';
    const said = await host.signature(realPath);
    if (!said) return 'NOT_KNOWN';
    return host.platform === 'win32' ? readAuthenticode(tool, said.text) : readCodesign(tool, said);
}

/** Whether it may be started: its maker's, or named by the author and not broken. Linux has no signature to ask for. */
export const maySignedStart = (platform: HostPlatform, signature: Signature, chosenByAuthor: boolean): boolean =>
    signature === 'MAKER' || platform === 'linux' || (chosenByAuthor && signature !== 'BROKEN');
