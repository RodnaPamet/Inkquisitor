/**
 * A computer that is not there (Phase 13.4): its files, its registry, its signatures and what its programs answer, for
 * `lookForTools`. Windows and macOS are made up on Linux too, since the finder asks a `DiscoveryHost` for everything.
 *
 * A folder is there when a file is in it. What is asked for and was not said is not there, as on a real one.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { HostPlatform } from '@/lib/tools/host/processes';
import { fileKey, pathsOf, type Answer, type DiscoveryHost, type Places } from '@/lib/tools/discovery/machine';
import { REPO_ROOT } from './repo-files';

export const fixture = (name: string): string => fs.readFileSync(path.join(REPO_ROOT, 'tests/fixtures/tool-discovery', name), 'utf8');

export interface MadeUp {
    platform: HostPlatform;
    places?: Partial<Places>;
    /** By full path; a program's content is of no matter. */
    files?: Record<string, string>;
    /** Where a link leads. */
    links?: Record<string, string>;
    /** By key, as `reg.exe` prints it. */
    registry?: Record<string, string>;
    /** Who signed a program, or `BROKEN`. One that is not here is not signed. */
    signed?: Record<string, string>;
    /** Signed with a certificate its signer made themselves: macOS. */
    ownCertificate?: boolean;
    /** The folders of PATH. */
    path?: string[];
    /** What a program answers when it is started; one that is not here says nothing and ends with 1. */
    answers?: Record<string, Partial<Answer>>;
    /** Folders that cannot be listed: the question fails. */
    broken?: string[];
}

export interface MadeUpMachine extends DiscoveryHost {
    /** Every program that was started, with its arguments. */
    readonly started: Array<{ program: string; args: readonly string[] }>;
    /** What was put in the environment of each. */
    readonly told: Array<Readonly<Record<string, string>>>;
}

export function madeUpMachine(m: MadeUp): MadeUpMachine {
    const p = pathsOf(m.platform);
    const key = (at: string) => fileKey(m.platform, p.normalize(at).replace(/(.)[\\/]$/, '$1'));
    const files = new Map(Object.entries(m.files ?? {}).map(([at, text]) => [key(at), { at: p.normalize(at), text }]));
    const links = new Map(Object.entries(m.links ?? {}).map(([from, to]) => [key(from), to]));
    const held = <T>(of: Record<string, T> | undefined, at: string): T | undefined => Object.entries(of ?? {}).find(([k]) => key(k) === key(at))?.[1];
    const under = (folder: string) => [...files.values()].filter((f) => key(f.at).startsWith(key(folder) + p.sep)).map((f) => f.at.slice(p.normalize(folder).replace(/(.)[\\/]$/, '$1').length + 1));
    const real = (at: string): string => (links.has(key(at)) ? real(links.get(key(at))!) : at);
    const started: MadeUpMachine['started'] = [];
    const told: MadeUpMachine['told'] = [];
    return {
        platform: m.platform,
        places: { home: null, appData: null, programData: null, programFiles: [], unityCliHome: null, ...m.places },
        started,
        told,
        async list(folder) {
            if (m.broken?.includes(folder)) throw new Error('the disk does not answer');
            return [...new Set(under(folder).map((rest) => rest.split(p.sep)[0]))].sort();
        },
        read: async (file) => files.get(key(real(file)))?.text ?? null,
        async where(at) {
            const to = real(at);
            const file = files.get(key(to));
            if (file) return { path: file.at, kind: 'FILE' };
            return under(to).length > 0 ? { path: p.normalize(to), kind: 'FOLDER' } : null;
        },
        registry: async (k) => held(m.registry, k) ?? null,
        async signature(file) {
            const by = held(m.signed, file);
            if (m.platform === 'win32') {
                const status = by === undefined ? 'NotSigned' : by === 'BROKEN' ? 'HashMismatch' : 'Valid';
                return { verified: true, trusted: true, text: JSON.stringify({ status, subject: by ? `CN="${by}", O="${by}", L=Somewhere, C=NL` : '' }) };
            }
            if (by === undefined) return { verified: false, trusted: false, text: `${file}: code object is not signed at all` };
            return { verified: by !== 'BROKEN', trusted: by !== 'BROKEN' && !m.ownCertificate, text: by === 'BROKEN' ? 'a sealed resource is missing or invalid' : `Executable=${file}\nAuthority=Developer ID Application: ${by} (AAAA111122)\nAuthority=Apple Root CA` };
        },
        searchPath: async () => m.path ?? [],
        async run(program, args, _timeMaxMs, variables = {}) {
            started.push({ program, args });
            told.push(variables);
            return { end: 'EXITED', exitCode: 1, text: '', cut: false, ...held(m.answers, program) };
        },
    };
}
