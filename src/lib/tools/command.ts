/**
 * ONE CALL, CHECKED BEFORE ANY TOOL SEES IT (Phase 13.1). Three questions every adapter asks, written once: is this a
 * command we know with arguments it takes (`checkCommand`), what is its hash (`commandSha256`, which the author's
 * approval names), and does the capability fit exactly this call (`capabilityProblem`).
 *
 * A capability is made from an approval by the tool host (13.2), under a key it makes at each start. Here is only its
 * text (`capabilityText`) and the check; an adapter is handed a `verifyMac` and never the key.
 *
 * Node: it hashes.
 */
import { createHash } from 'node:crypto';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import type { CommandCatalogue, CatalogueEntry } from './catalogue';
import { adapterError, isProjectPath, isSha256, refused, type AdapterError, type Capability, type Command, type ProjectPath, type Result, type Sha256, type Tool } from './contract';
import { effectsWhenStarting, isExactlyRead, isSwitchedOff, needsCheckpoint, type Effect } from './effects';

export const sha256Of = (data: string | Uint8Array): Sha256 => createHash('sha256').update(data).digest('hex') as Sha256;

/** The text of a plan's file: the command it stands for, and nothing else. The plan names no path of its own, and no approval. */
export const planText = (c: Pick<Command, 'id' | 'version' | 'args'>): string => `${canonicalJsonStringify({ id: c.id, version: c.version, args: c.args })}\n`;

/** What an approval names: the command, its version, its arguments and its plan. */
export const commandSha256 = (c: Command): Sha256 => sha256Of(canonicalJsonStringify({ id: c.id, version: c.version, args: c.args, plan: c.plan }));

/** A call's id is also the name of its job folder. */
export const isCallId = (text: string): boolean => /^[A-Za-z0-9_-]{8,64}$/.test(text);

/**
 * The entry and the effects of a command that may go on. UNSUPPORTED_COMMAND for an id the catalogue lacks, one whose
 * arguments are not written yet, or another version; INVALID_ARGS for arguments its schema refuses, and for a plan that
 * is missing (or there on a READ). The refusal names no value. `starting`: the adapter would have to start the engine on
 * the project to run it, which makes it BUILD too.
 */
export function checkCommand(catalogue: CommandCatalogue, tool: Tool, c: Command, starting = false): Result<{ entry: CatalogueEntry; effects: readonly Effect[] }> {
    const entry = Object.hasOwn(catalogue, c.id) ? catalogue[c.id] : undefined;
    if (!entry || entry.args === 'LATER') return refused('UNSUPPORTED_COMMAND');
    if (c.version !== entry.version) return refused('UNSUPPORTED_COMMAND', 'VERSION');
    if (!entry.args.safeParse(c.args).success) return refused('INVALID_ARGS', 'ARGS');
    const declared = entry.effectsOf(tool, c.args);
    const effects = starting ? effectsWhenStarting(tool, declared) : declared;
    if (isExactlyRead(effects) !== (c.plan === null)) return refused('INVALID_ARGS', 'PLAN');
    if (c.plan && !(isProjectPath(c.plan.path) && isSha256(c.plan.sha256))) return refused('INVALID_ARGS', 'PLAN');
    return { ok: true, value: { entry, effects } };
}

/** The text a capability's `mac` is made over: every member but the mac. */
export function capabilityText(cap: Omit<Capability, 'mac'>): string {
    const { callId, instanceId, commandSha256: command, stateSha256, checkpointId, effects, writes, expiresAt } = cap;
    return canonicalJsonStringify({ callId, instanceId, commandSha256: command, stateSha256, checkpointId, effects: [...effects], writes: [...writes], expiresAt });
}

/** What a call is, for the check of its capability. */
export interface CallFacts {
    callId: string;
    instanceId: string;
    command: Command;
    now: Date;
    verifyMac: (cap: Capability) => boolean;
}

/** Why this capability does not fit this call, before the tool is asked anything. */
export function capabilityProblem(cap: Capability, call: CallFacts): AdapterError | null {
    const no = (detail: string) => adapterError('CAPABILITY_REFUSED', detail);
    if (!call.verifyMac(cap)) return no('MAC');
    if (cap.callId !== call.callId) return no('CALL');
    if (cap.instanceId !== call.instanceId) return no('INSTANCE');
    if (cap.commandSha256 !== commandSha256(call.command)) return no('COMMAND');
    const expires = Date.parse(cap.expiresAt);
    if (!(expires > call.now.getTime())) return no('EXPIRED'); // an unreadable time is expired
    if (isSwitchedOff(cap.effects)) return no('SWITCHED_OFF');
    if (needsCheckpoint(cap.effects) && !cap.checkpointId) return adapterError('CHECKPOINT_REQUIRED');
    return null;
}

/** Why what the tool now finds is more than the capability allows. Asked inside the tool, right before the change. */
export function capabilityExceeded(cap: Capability, found: { effects: readonly Effect[]; writes: readonly ProjectPath[] }): AdapterError | null {
    if (found.effects.some((e) => !cap.effects.includes(e))) return adapterError('CAPABILITY_REFUSED', 'EFFECTS');
    if (found.writes.some((p) => !cap.writes.includes(p))) return adapterError('CAPABILITY_REFUSED', 'WRITES');
    return null;
}
