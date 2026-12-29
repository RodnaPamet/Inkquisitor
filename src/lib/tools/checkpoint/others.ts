/**
 * OTHER PROGRAMS' UNDO COPIES (Phase 13.3): Unity's assistant takes checkpoints of its own, and Unreal's File Sandbox
 * holds changes back. Two such systems on one project confuse the author, so the page names what is found. We leave them
 * alone: nothing here is written, opened beyond its name, or turned off. Both signs are read from the makers' own pages
 * (`docs/game/research/playtest-vcs.md`, 4.4 and 4.6) and are still to be seen on a real project.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { ProjectPath, Tool } from '../contract';
import { readProjectFile, resolveProjectPath } from '../paths';

export type OtherUndo = 'UNITY_ASSISTANT' | 'UNREAL_FILE_SANDBOX';

const PACKAGES_MAX_BYTES = 1_024 * 1_024;

export async function otherUndoSystems(projectRoot: string, tool: Tool): Promise<OtherUndo[]> {
    if (tool === 'UNITY') {
        const read = await readProjectFile(projectRoot, 'Packages/manifest.json' as ProjectPath, { maxBytes: PACKAGES_MAX_BYTES });
        return read.ok && read.value.bytes.includes('"com.unity.ai.assistant"') ? ['UNITY_ASSISTANT'] : [];
    }
    if (tool === 'UNREAL') {
        const folder = await resolveProjectPath(projectRoot, 'Intermediate/Sandboxes');
        if (!folder.ok || folder.value.kind !== 'FOLDER') return [];
        const there = await readdir(path.join(folder.value.absolute)).catch(() => []);
        return there.length > 0 ? ['UNREAL_FILE_SANDBOX'] : [];
    }
    return [];
}
