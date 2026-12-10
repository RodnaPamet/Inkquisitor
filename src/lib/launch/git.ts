/**
 * How the launch checklist asks git (`env-file.ts`, `repo-facts.ts`). Every call names its pathspecs LITERALLY
 * (`--literal-pathspecs`, so a `*` or a `:(magic)` in a file name is a name) — but `check-ignore`, which takes
 * pathnames rather than pathspecs and refuses the flag — runs with `execFileSync` and an argv array (never a shell),
 * and answers the exit code and stdout — never stderr, which can quote a path back.
 */
import { execFileSync } from 'node:child_process';

export interface GitAnswer {
    /** The exit code: 0 yes, 1 no for the predicates the checklist asks; anything else, git could not answer. */
    code: number;
    stdout: string;
}

/** A seam for the tests. */
export type GitRunner = (args: readonly string[], cwd: string) => GitAnswer;

export const realGit: GitRunner = (args, cwd) => {
    try {
        const literal = args[0] === 'check-ignore' ? [] : ['--literal-pathspecs'];
        const stdout = execFileSync('git', [...literal, ...args], { cwd, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        return { code: 0, stdout };
    } catch (err) {
        const e = err as { status?: number | null; stdout?: string };
        return { code: typeof e.status === 'number' ? e.status : -1, stdout: typeof e.stdout === 'string' ? e.stdout : '' };
    }
};
