/**
 * THE WINDOWS REGISTRY, AS `reg.exe query <key> /s` PRINTS IT (Phase 13.4). No native package: the program is the
 * system's own and is started with an argument array (`host.ts`).
 *
 *   HKEY_LOCAL_MACHINE\SOFTWARE\EpicGames\Unreal Engine\5.9
 *       InstalledDirectory    REG_SZ    C:\Program Files\Epic Games\UE_5.9
 *
 * A name and a value may hold spaces. What stands for the unnamed value is translated ("(Default)", "(Standard)"), so
 * any name in brackets is the empty one. A path whose letters the program could not print does not exist as printed, so
 * it is missed and nothing worse (`docs/game/tool-places.md`).
 */

export interface RegistryKey {
    /** In full, as it was printed. */
    path: string;
    /** By name, in small letters; the unnamed value as `''`. */
    values: ReadonlyMap<string, string>;
}

const GAP = '    ';
const KEYS_MAX = 5_000;

export function parseRegistry(text: string): RegistryKey[] {
    const keys: Array<{ path: string; values: Map<string, string> }> = [];
    for (const raw of text.split('\n')) {
        const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
        if (line.startsWith('HKEY_')) {
            if (keys.length === KEYS_MAX) break;
            keys.push({ path: line, values: new Map() });
            continue;
        }
        const key = keys.at(-1);
        const type = line.indexOf(`${GAP}REG_`, GAP.length);
        if (!key || !line.startsWith(GAP) || type < 0) continue;
        const name = line.slice(GAP.length, type);
        const after = line.indexOf(GAP, type + GAP.length);
        key.values.set(/^\([^()]*\)$/.test(name) ? '' : name.toLowerCase(), after < 0 ? '' : line.slice(after + GAP.length));
    }
    return keys;
}

/** The last part of a key's path. */
export const keyName = (key: RegistryKey): string => key.path.slice(key.path.lastIndexOf('\\') + 1);

/** The program a "open with" command starts: `"C:\…\blender-launcher.exe" "%1"`. */
export function commandProgram(command: string): string | null {
    const quoted = /^\s*"([^"]+)"/.exec(command);
    return quoted ? quoted[1] : (/^\s*(\S+)/.exec(command)?.[1] ?? null);
}
