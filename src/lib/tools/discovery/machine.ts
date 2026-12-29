/**
 * THE COMPUTER, AS THE FINDER SEES IT (Phase 13.4): the only things it may ask. The real one is `host.ts`; a test makes
 * one up (`tests/helpers/made-up-machine.ts`), for a system nobody here has.
 *
 * Nothing it answers is believed. A registry entry, a file of a vendor's and a line on PATH are claims any program of
 * this user can write, the publisher's name in them too.
 */
import path from 'node:path';
import type { HostPlatform } from '../host/processes';

/** The folders the system names. Null where it has none. */
export interface Places {
    home: string | null;
    /** `%APPDATA%`, `%ProgramData%`, `%ProgramFiles%`: Windows alone. */
    appData: string | null;
    programData: string | null;
    programFiles: readonly string[];
    unityCliHome: string | null;
}

export interface Answer {
    end: 'EXITED' | 'TOO_LONG' | 'NOT_STARTED';
    exitCode: number | null;
    text: string;
    cut: boolean;
}

/** `verified`: the file is what was signed. `trusted`: a macOS signature whose certificate Apple stands behind. */
export interface SignatureSaid {
    verified: boolean;
    trusted: boolean;
    text: string;
}

export interface DiscoveryHost {
    readonly platform: HostPlatform;
    readonly places: Places;
    /** The names in a folder, sorted; none when it is not there. */
    list(folder: string): Promise<string[]>;
    /** A small file as text; null when it is not there. */
    read(file: string): Promise<string | null>;
    /** Where a path really leads, and to what; null when to nothing. */
    where(at: string): Promise<{ path: string; kind: 'FILE' | 'FOLDER' } | null>;
    /** What `reg.exe query <key> /s` prints; null when there is no such key. Windows alone. */
    registry(key: string): Promise<string | null>;
    /** What the system's own program says of a file's signature (`signature.ts` reads it); null when it could not be asked. */
    signature(file: string): Promise<SignatureSaid | null>;
    /** The folders programs are looked for in, first the ones of the author's own shell. */
    searchPath(): Promise<readonly string[]>;
    /** Start a tool's program to ask it something. Only `startChecked` (`start.ts`) calls it. */
    run(program: string, args: readonly string[], timeMaxMs: number, variables?: Readonly<Record<string, string>>): Promise<Answer>;
}

export const pathsOf = (platform: HostPlatform): typeof path.posix => (platform === 'win32' ? path.win32 : path.posix);

/** How a file is told from another on this system, where two texts may name one. */
export const fileKey = (platform: HostPlatform, file: string): string => (platform === 'linux' ? file : file.normalize('NFC').toLowerCase());
