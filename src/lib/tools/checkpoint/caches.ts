/**
 * WHAT A CHECKPOINT LEAVES OUT (Phase 13.3, D78): folders a tool makes again by itself, our own notes, and what a
 * version-control system keeps for itself. Everything else in the project is read and copied, files that version control
 * ignores included.
 *
 * A name counts only where the tool puts it, at the top of the project, and only when it is a FOLDER: a link called
 * `Library` is a link like any other, and is recorded. When in doubt a thing is copied: a cache copied for nothing costs
 * room, and a file taken for a cache would be lost. The Unreal list is our own reading, and 15.1 checks it on a real
 * project; a plugin's own `Intermediate` is therefore copied for now.
 *
 * VERSION CONTROL. `.git` and its like are left out at every depth, as a folder and as the file a worktree or a
 * submodule has. A rollback that put `.git` back would undo the author's commits, and a commit made while a batch runs
 * would look like a write of the batch. So what a batch does in there is NOT seen and NOT put back; a plan that names a
 * file in there is refused (`store.ts`). THAT such a folder is there is noted (`manifest.ts`), so a batch that removes a
 * whole nested repository is named, and a rollback says that it cannot bring the history back. The other files of a
 * nested repository are project files like any.
 */
import type { Tool } from '../contract';
import type { CaseRule } from '../paths';
import { LOCAL_FOLDER } from '../plan-file';

const VERSION_CONTROL = ['.git', '.hg', '.svn', '.bzr', '.jj', '.plastic', '.lore', '.diversion'];

const CACHES: Readonly<Record<Tool, readonly string[]>> = {
    BLENDER: [],
    MAYA: [],
    UNITY: ['Library', 'Temp', 'Logs', 'obj'],
    UNREAL: ['Intermediate', 'DerivedDataCache', 'Saved'],
};
/** Kept, though it lies in a cache. */
const KEPT: Readonly<Partial<Record<Tool, readonly string[]>>> = { UNREAL: ['Saved/Config'] };

const foldedFor = (rule: CaseRule) => (p: string) => (rule === 'BLIND' ? p.normalize('NFC').toLowerCase() : p);

/** Whether the last part of a path is what a version-control system keeps for itself. */
export const isVersionControl = (relative: string, rule: CaseRule): boolean => VERSION_CONTROL.includes(foldedFor(rule)(relative.slice(relative.lastIndexOf('/') + 1)));

const under = (outer: string, inner: string): boolean => inner === outer || inner.startsWith(`${outer}/`);

/**
 * Whether the thing at `relative` is left out: READ goes on, SKIP does not look inside, and PASS looks inside for a part
 * that is kept without recording the folder itself.
 */
export function treatmentOf(tool: Tool, relative: string, isFolder: boolean, rule: CaseRule): 'READ' | 'SKIP' | 'PASS' {
    const as = foldedFor(rule);
    const here = as(relative);
    if (isVersionControl(relative, rule)) return 'SKIP';
    if (!isFolder) return 'READ';
    if (here === as(LOCAL_FOLDER)) return 'SKIP';
    if (!CACHES[tool].some((c) => under(as(c), here))) return 'READ';
    const kept = (KEPT[tool] ?? []).map(as);
    if (kept.some((k) => under(k, here))) return 'READ';
    return kept.some((k) => under(here, k)) ? 'PASS' : 'SKIP';
}

/** Whether a file at `relative` would be left out, asked of its folders too. */
export function isLeftOut(tool: Tool, relative: string, rule: CaseRule): boolean {
    const parts = relative.split('/');
    const folders = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
    if (treatmentOf(tool, relative, false, rule) !== 'READ') return true;
    const said = folders.map((f) => treatmentOf(tool, f, true, rule));
    return said.includes('SKIP') || said.at(-1) === 'PASS';
}
