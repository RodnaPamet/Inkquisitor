/** What the finder of one tool is made of (Phase 13.4), and the two things all four do alike. */
import type { Tool } from '../contract';
import { cleanVersion, type FoundBy, type LookNote } from '../found-vocabulary';
import type { HostPlatform } from '../host/processes';
import { pathsOf, type DiscoveryHost } from './machine';

/** A file somebody says is the program. Nothing is known of it yet, not even that it is there. */
export interface Candidate {
    file: string;
    by: FoundBy;
    /** The version whoever named it gave it. */
    version?: string | null;
}
export interface Finding {
    readonly host: DiscoveryHost;
    /** Something could not be read. The next place is tried all the same. */
    note(what: LookNote): void;
}
export interface ToolFinder {
    readonly tool: Tool;
    /** The places in their order (`FOUND_BY`); PATH is asked after them, by these names. */
    readonly steps: ReadonlyArray<(f: Finding) => Promise<Candidate[]>>;
    readonly onPath: readonly string[];
    /** Whether a real file is that program, by its name and its place. */
    fits(realPath: string, platform: HostPlatform): boolean;
    /** What the files say of its version. `exact`: there is nothing left to ask the program. */
    version(host: DiscoveryHost, realPath: string, claimed: string | null): Promise<{ version: string | null; exact: boolean }>;
}

const EXTENSION = (platform: HostPlatform): string => (platform === 'win32' ? '.exe' : '');

/** Every place on PATH where a program of one of these names would be. */
export async function onSearchPath(host: DiscoveryHost, names: readonly string[]): Promise<string[]> {
    const p = pathsOf(host.platform);
    return (await host.searchPath()).flatMap((folder) => names.map((name) => p.join(folder, name + EXTENSION(host.platform))));
}

/** `<string>` after `<key>` in an application's `Info.plist`, when that is text; null for the binary kind. */
export async function plistValue(host: DiscoveryHost, realPath: string, key: string): Promise<string | null> {
    const at = realPath.lastIndexOf('.app/Contents/');
    if (at < 0) return null;
    const text = await host.read(`${realPath.slice(0, at)}.app/Contents/Info.plist`);
    const from = text?.indexOf(`<key>${key}</key>`) ?? -1;
    if (!text || from < 0) return null;
    const open = text.indexOf('<string>', from);
    const close = text.indexOf('</string>', open);
    // The next key's text is another's.
    if (open < 0 || close < 0 || text.slice(from + key.length + 11, open).trim() !== '') return null;
    return text.slice(open + '<string>'.length, close);
}

/** The text of a JSON file, read; a file that is there and is no JSON is noted, and one that is not there says nothing. */
export async function jsonFile(f: Finding, file: string, unreadable: LookNote): Promise<unknown> {
    const text = await f.host.read(file);
    if (text === null) return null;
    try {
        return JSON.parse(text) as unknown;
    } catch {
        f.note(unreadable);
        return null;
    }
}

export { cleanVersion };
