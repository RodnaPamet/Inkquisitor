/**
 * THE AUTHOR'S OWN SEARCH PATH (Phase 13.4). An application that was started from the Dock, or from a Linux menu, gets the
 * session's PATH, without what the author's shell adds to it. So their interactive login shell is asked, once a look:
 * `printenv PATH`, which every shell prints the same way (`echo $PATH` is a list in fish).
 *
 * Ported from Goose's `loginShellPath.ts` (Apache-2.0, see `NOTICE`): the shell, its options, the five seconds, and the
 * last line of what it says, because a profile may print before it. Ours differs in two things: the shell gets the
 * environment of a tool (`launchEnvironment`) and not this process's, whose keys a profile could read; and it is
 * started and ended by the caller's `ask`, with everything its profile started.
 *
 * IT IS USED ONLY TO FIND A TOOL. No child of ours is given it.
 */
import type { HostPlatform } from '../host/processes';

export const LOGIN_PATH_MS = 5_000;
export const LOGIN_PATH_ARGS = ['-l', '-i', '-c', 'printenv PATH'] as const;

/** The folders of a PATH that are full paths on this computer, each once. */
export function foldersOf(text: string, platform: HostPlatform): string[] {
    const windows = platform === 'win32';
    const folders = text.split(windows ? ';' : ':').map((f) => f.trim().replace(/^"|"$/g, ''));
    return [...new Set(folders.filter((f) => (windows ? /^[A-Za-z]:[\\/]/.test(f) : f.startsWith('/') && !f.startsWith('//'))))];
}

/** Null on Windows, whose programs have the author's PATH anyway, and when the shell does not say it. */
export async function loginShellPath(
    platform: HostPlatform,
    shell: string | null,
    ask: (program: string, args: readonly string[], timeMaxMs: number) => Promise<{ end: string; exitCode: number | null; text: string }>,
): Promise<string | null> {
    if (platform === 'win32' || !shell?.startsWith('/')) return null;
    try {
        const said = await ask(shell, LOGIN_PATH_ARGS, LOGIN_PATH_MS);
        const last = said.text.trim().split('\n').at(-1)?.trim();
        return said.end === 'EXITED' && said.exitCode === 0 && last ? last : null;
    } catch {
        return null;
    }
}
