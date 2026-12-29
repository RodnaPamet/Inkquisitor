/**
 * WHAT A COMMAND DOES TO THE AUTHOR'S PROJECT (Phase 13.1, D77). Eight classes, ours: a server's own label ("read
 * only", "destructive") counts for nothing. A command carries a SET of them and the strictest decides.
 *
 * `EFFECTS` is ordered, mildest first, and that order is what `strictestOf` uses. The set is worked out for a tool and
 * its arguments (`effectsOf` in `catalogue.ts`): `asset.import` changes the open scene in Maya and a file in Unity. A dry
 * run may ADD a class it finds (a file that would be replaced is DESTROY) and never takes one away (`mergeEffects`).
 *
 * Where the lines are:
 *   - a file inside the call's own job folder is not WRITE_FILE: the project does not change;
 *   - a source file, or anything else an engine loads as code, written into the project is EXEC_CODE: Unity compiles a
 *     `.cs` and runs it (`effectsOfWrites`);
 *   - a command that has to START an engine on the project is BUILD as well, `project.check` included: opening a Unity
 *     project runs its code. Blender started with `--disable-autoexec` runs none, so it is not (`effectsWhenStarting`).
 *
 * Pure, and with no Node-only import. A change here is a change of contract: it stales every engine record.
 */
import type { Tool } from './contract';

export type Effect = 'READ' | 'WRITE_SCENE' | 'WRITE_FILE' | 'BUILD' | 'NETWORK' | 'DESTROY' | 'EXEC_CODE' | 'PUBLISH';

/** Who has to say yes: nobody; once for the plan; once, which may hold for one run; every time; or it is off. */
export type Approval = 'NONE' | 'PLAN' | 'RUN' | 'ALWAYS' | 'OFF';

export interface EffectRule {
    readonly effect: Effect;
    readonly approval: Approval;
    /** Whether a checkpoint has to stand before the first change. */
    readonly checkpoint: boolean;
    /** What the approval shows, one by one. */
    readonly lists: 'NOTHING' | 'CHANGES' | 'FILES' | 'HOSTS';
    /** The rule in words. */
    readonly rule: string;
}

/** Mildest first. */
export const EFFECTS: readonly EffectRule[] = [
    { effect: 'READ', approval: 'NONE', checkpoint: false, lists: 'NOTHING', rule: 'Looks and changes nothing in the project. It runs without asking. What comes back is not trusted.' },
    { effect: 'WRITE_SCENE', approval: 'PLAN', checkpoint: true, lists: 'CHANGES', rule: 'Changes the open scene. One approval for the plan, and a checkpoint first.' },
    { effect: 'WRITE_FILE', approval: 'PLAN', checkpoint: true, lists: 'FILES', rule: 'Adds or changes files in the project. One approval for the plan, with the list of files, and a checkpoint first.' },
    { effect: 'BUILD', approval: 'RUN', checkpoint: false, lists: 'NOTHING', rule: 'Compiles, plays or tests code that is already in the project. An approval, which may hold for one run.' },
    { effect: 'NETWORK', approval: 'ALWAYS', checkpoint: false, lists: 'HOSTS', rule: 'Leaves this computer. Named hosts only, and asked each time.' },
    { effect: 'DESTROY', approval: 'ALWAYS', checkpoint: true, lists: 'CHANGES', rule: 'Removes, replaces or empties something. Always asked, with each thing listed, and a checkpoint first.' },
    { effect: 'EXEC_CODE', approval: 'OFF', checkpoint: true, lists: 'FILES', rule: 'Brings new code into the project. Off for every command. Only a named act carries it: installing our own bridge, and the reviewed code loop.' },
    { effect: 'PUBLISH', approval: 'OFF', checkpoint: false, lists: 'NOTHING', rule: 'Sends something to a store or another repository. Nothing does this.' },
];

/** The classes in order, for a schema. */
export const EFFECT_IDS = EFFECTS.map((r) => r.effect) as [Effect, ...Effect[]];

const orderOf = (effect: Effect): number => EFFECT_IDS.indexOf(effect);
export const effectRule = (effect: Effect): EffectRule => EFFECTS[orderOf(effect)];

/** The strictest class of a set, or null for an empty one: a command with no class is a mistake, never a READ. */
export function strictestOf(effects: readonly Effect[]): Effect | null {
    return effects.reduce<Effect | null>((worst, e) => (worst === null || orderOf(e) > orderOf(worst) ? e : worst), null);
}

/** Whether a set is READ and nothing else. An empty set is not. */
export const isExactlyRead = (effects: readonly Effect[]): boolean => effects.length > 0 && effects.every((e) => e === 'READ');

/** Every class of either set, once each, mildest first: what a dry run found is added to what the catalogue says, and nothing is dropped. */
export function mergeEffects(declared: readonly Effect[], found: readonly Effect[]): readonly Effect[] {
    return EFFECT_IDS.filter((e) => declared.includes(e) || found.includes(e));
}

export const needsCheckpoint = (effects: readonly Effect[]): boolean => effects.some((e) => effectRule(e).checkpoint);
/** Whether a set holds a class no command may carry. */
export const isSwitchedOff = (effects: readonly Effect[]): boolean => effects.some((e) => effectRule(e).approval === 'OFF');

/** The set of a command whose adapter has to start the engine on the author's project to run it. */
export function effectsWhenStarting(tool: Tool, effects: readonly Effect[]): readonly Effect[] {
    return tool === 'BLENDER' ? effects : mergeEffects(effects, ['BUILD']);
}

/**
 * Endings an engine loads as code: source it compiles or interprets, a compiled library, and the files that make an
 * engine load one (a plugin or assembly description, a package).
 */
export const CODE_EXTENSIONS: readonly string[] = [
    '.cs', '.asmdef', '.asmref', '.rsp', '.unitypackage',
    '.cpp', '.cc', '.cxx', '.c', '.h', '.hpp', '.hh', '.inl', '.uplugin', '.uproject',
    '.py', '.pyc', '.pyd', '.pyw', '.pth', '.mel', '.mod', '.mll',
    '.dll', '.so', '.dylib', '.exe', '.bat', '.cmd', '.ps1', '.sh', '.js', '.lua',
    '.a', '.lib', '.bundle', '.jar', '.aar', '.java', '.kt', '.m', '.mm', '.jslib',
];
/** Files that hold no code and still bring some in: Unity fetches and compiles every package they name. */
const CODE_LISTS = /(?:^|\/)packages\/(?:manifest|packages-lock)\.json$/i;

/** The class of writing these project paths. We cannot know every folder an engine loads, so a code file counts anywhere in the project. */
export function effectsOfWrites(paths: readonly string[]): readonly Effect[] {
    if (paths.length === 0) return [];
    return paths.some((p) => CODE_LISTS.test(p) || CODE_EXTENSIONS.some((ext) => p.toLowerCase().endsWith(ext))) ? ['WRITE_FILE', 'EXEC_CODE'] : ['WRITE_FILE'];
}
