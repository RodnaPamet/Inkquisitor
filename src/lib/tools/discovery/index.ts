/**
 * FINDING THE TOOLS OF THIS COMPUTER (Phase 13.4, D77, D79; `docs/game/tool-places.md`). Pure logic over a `DiscoveryHost`:
 * nothing here opens a file or starts a program itself.
 *
 * THE ORDER (`FOUND_BY`): what the author chose, the maker's own program, a file or a registry key, the default folder,
 * then PATH; and last the programs known from before, so that one is taken for gone only when its FILE is gone, never
 * because a shell was slow or a key was removed. Every one of them only names a place:
 *
 *   it is followed to the REAL file. Two ways to one file are one, and the first way is the one that is said
 *   its name and its place have to be that program's
 *   it may not lie in a folder of a linked project, whoever named it
 *
 * WHO MADE IT is asked of the system on Windows and macOS, for every one that is shown. ITS VERSION is read from files;
 * only `blender --version` is started for one, and only when the files do not have it whole (`start.ts` says when a
 * program may be).
 *
 * A place that cannot be looked at, a file that is no list, a program that hangs: each is a note and the next is tried,
 * so one tool never hides another. A missing file or key says nothing.
 */
import { TOOLS, type Tool } from '../contract';
import { cleanVersion, FOUND_PER_TOOL_MAX, UNKNOWN_VERSION, type FindProblem, type FoundBy, type LookNote } from '../found-vocabulary';
import { liesInside } from '../paths';
import { cleanRootPath } from '../root-path';
import { BLENDER, blenderSaid } from './blender';
import { onSearchPath, type Candidate, type Finding, type ToolFinder } from './finder';
import { fileKey, pathsOf, type DiscoveryHost } from './machine';
import { MAYA } from './maya';
import { signatureOf } from './signature';
import { startChecked } from './start';
import { UNITY } from './unity';
import { UNREAL } from './unreal';

const FINDERS: Readonly<Record<Tool, ToolFinder>> = { BLENDER, MAYA, UNITY, UNREAL };

/** A program from before: one the author chose, or one an earlier look found. */
export interface KnownProgram {
    readonly id: string;
    readonly tool: Tool;
    readonly executable: string;
    readonly foundBy: FoundBy;
    readonly chosenByAuthor: boolean;
}
export interface FoundProgram {
    readonly tool: Tool;
    /** Where it really is. */
    readonly executable: string;
    readonly toolVersion: string;
    readonly foundBy: FoundBy;
    readonly publisherChecked: boolean;
    readonly chosenByAuthor: boolean;
    /** It is there, and this is what stands in its way. */
    readonly problem: FindProblem | null;
    /** The programs from before that are this one. */
    readonly known: readonly string[];
}
export interface LookedAt {
    /** In the order of the tools, and of `FOUND_BY` within one. */
    readonly found: readonly FoundProgram[];
    /** The programs from before that are not there, and why. */
    readonly gone: ReadonlyArray<{ id: string; problem: FindProblem }>;
    readonly notes: readonly LookNote[];
}
export interface LookFor {
    readonly tools?: readonly Tool[];
    readonly known: readonly KnownProgram[];
    /** The folders of every linked project. */
    readonly apart: readonly string[];
}

const BLENDER_VERSION_MS = 15_000;

/** What stands at a candidate's place, judged. */
type Judged = { real: string } | { no: FindProblem };

export async function lookForTools(host: DiscoveryHost, what: LookFor): Promise<LookedAt> {
    const p = pathsOf(host.platform);
    const notes = new Set<LookNote>();
    const finding: Finding = { host, note: (n) => void notes.add(n) };
    const apart = (await Promise.all(what.apart.map((folder) => host.where(folder)))).flatMap((f) => (f ? [f.path] : []));

    const judge = async (finder: ToolFinder, file: string): Promise<Judged> => {
        if (!p.isAbsolute(file)) return { no: 'NOT_THERE' };
        const at = await host.where(file);
        if (!at) return { no: 'NOT_THERE' };
        if (at.kind !== 'FILE' || !finder.fits(at.path, host.platform) || !cleanRootPath(at.path).ok) return { no: 'NOT_THAT_PROGRAM' };
        // Judged as the more careful of two disks would: where names may meet, they do.
        const rule = host.platform === 'linux' ? 'AWARE' : 'BLIND';
        return apart.some((folder) => liesInside(folder, at.path, rule, p.sep)) ? { no: 'INSIDE_A_PROJECT' } : { real: at.path };
    };

    const found: FoundProgram[] = [];
    const gone: Array<{ id: string; problem: FindProblem }> = [];
    for (const tool of what.tools ?? TOOLS) {
        const finder = FINDERS[tool];
        const hits = new Map<string, { real: string; by: FoundBy; claimed: string | null; chosen: boolean; known: string[] }>();
        const take = async (c: Candidate, from: KnownProgram | null): Promise<void> => {
            const judged = await judge(finder, c.file);
            if ('no' in judged) {
                if (from) gone.push({ id: from.id, problem: judged.no });
                return;
            }
            const key = fileKey(host.platform, judged.real);
            const hit = hits.get(key);
            if (!hit) hits.set(key, { real: judged.real, by: c.by, claimed: cleanVersion(c.version), chosen: from?.chosenByAuthor ?? false, known: from ? [from.id] : [] });
            else {
                hit.claimed ??= cleanVersion(c.version);
                if (from) hit.known.push(from.id);
            }
        };
        const known = what.known.filter((k) => k.tool === tool);
        const step = async (find: () => Promise<Candidate[]>): Promise<void> => {
            try {
                for (const c of await find()) await take(c, null);
            } catch {
                notes.add(`${tool}_PLACE_FAILED`);
            }
        };
        for (const k of known) if (k.chosenByAuthor) await take({ file: k.executable, by: 'AUTHOR' }, k);
        for (const find of finder.steps) await step(() => find(finding));
        await step(async () => (await onSearchPath(host, finder.onPath)).map((file) => ({ file, by: 'PATH' })));
        for (const k of known) if (!k.chosenByAuthor) await take({ file: k.executable, by: k.foundBy }, k);

        // One known from before is never what is left out.
        const all = [...hits.values()];
        const kept = [...all.filter((h) => h.known.length > 0), ...all.filter((h) => h.known.length === 0)].slice(0, FOUND_PER_TOOL_MAX);
        if (all.length > kept.length) notes.add(`${tool}_CUT`);
        for (const hit of all.filter((h) => kept.includes(h))) found.push(await describe(host, finder, hit));
    }
    return { found, gone, notes: [...notes] };
}

async function describe(host: DiscoveryHost, finder: ToolFinder, hit: { real: string; by: FoundBy; claimed: string | null; chosen: boolean; known: string[] }): Promise<FoundProgram> {
    const { tool } = finder;
    const said = await finder.version(host, hit.real, hit.claimed).catch(() => ({ version: hit.claimed, exact: false }));
    let version = said.version;
    let problem: FindProblem | null = null;
    let signature: Awaited<ReturnType<typeof signatureOf>>;
    if (tool === 'BLENDER' && !said.exact) {
        const { check, answer } = await startChecked(host, { tool, realPath: hit.real, chosenByAuthor: hit.chosen }, ['--version'], BLENDER_VERSION_MS);
        signature = check.signature;
        const asked = answer?.end === 'EXITED' ? blenderSaid(answer.text) : null;
        version = asked ?? version;
        problem = !check.ok ? check.why : asked ? null : 'NO_ANSWER';
    } else {
        signature = await signatureOf(host, tool, hit.real);
        problem = signature === 'BROKEN' ? 'SIGNATURE_BROKEN' : null;
    }
    return { tool, executable: hit.real, toolVersion: cleanVersion(version) ?? UNKNOWN_VERSION, foundBy: hit.by, publisherChecked: signature === 'MAKER', chosenByAuthor: hit.chosen, problem, known: hit.known };
}
