/**
 * THE FILE OF A PLAN (Phase 13.1): a write's arguments as they will be sent, in `.inkquisitor/local/plans/`, the part of
 * our folder in a project that is never committed. The command names the file and its hash, so the arguments the tool
 * reads are the ones the author approved. Node only.
 */
import { planText, sha256Of } from './command';
import type { Command, ProjectPath, Result } from './contract';
import { refused } from './contract';
import { writeProjectFile } from './paths';

/** What a tool leaves out of its state: our own notes in the project. */
export const LOCAL_FOLDER = '.inkquisitor/local';
export const PLAN_MAX_BYTES = 4 * 1_024 * 1_024;

/** The same command with its plan, written. The name is the plan's own hash, so the same plan is the same file. */
export async function writePlan<C extends Command>(projectRoot: string, c: C): Promise<Result<C>> {
    const text = planText(c);
    const sha256 = sha256Of(text);
    const path = `${LOCAL_FOLDER}/plans/${sha256.slice(0, 32)}.json` as ProjectPath;
    const rule = { extensions: ['.json'], maxBytes: PLAN_MAX_BYTES, text: true };
    const written = await writeProjectFile(projectRoot, path, Buffer.from(text), { rule, expected: null });
    // STATE_CHANGED: the file is there. It is this plan, or somebody changed it, which the tool's own look finds.
    return written.ok || written.error.code === 'STATE_CHANGED' ? { ok: true, value: { ...c, plan: { path, sha256 } } } : refused(written.error.code, written.error.detail);
}
