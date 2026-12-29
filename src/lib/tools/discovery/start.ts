/**
 * THE ONE WAY A FOUND PROGRAM IS STARTED TO ASK IT SOMETHING (Phase 13.4), and the check every later start makes too.
 *
 * `mayStartNow` asks who signed the file AT THIS MOMENT, on its real path: what was true when it was found may be another
 * file by now. A real adapter calls it right before `launchTool` (14.2, 15.1, 16.2, 18.1).
 */
import type { Tool } from '../contract';
import type { Answer, DiscoveryHost } from './machine';
import { maySignedStart, signatureOf, type Signature } from './signature';

export interface ProgramToStart {
    tool: Tool;
    /** Where it really is. */
    realPath: string;
    chosenByAuthor: boolean;
}
/** Said to a program that would otherwise report our asking to its maker: opening a page of ours is not the author's use of it. */
const QUIET: Partial<Record<Tool, Readonly<Record<string, string>>>> = { UNITY: { UNITY_NO_CLI_INVOKED_TELEMETRY: '1', UNITY_NO_CRASH_REPORT: '1', UNITY_NO_CLOUD: '1' } };
export type StartCheck = { ok: true; signature: Signature } | { ok: false; signature: Signature; why: 'NOT_SIGNED' | 'SIGNATURE_BROKEN' };

export async function mayStartNow(host: DiscoveryHost, p: ProgramToStart): Promise<StartCheck> {
    const signature = await signatureOf(host, p.tool, p.realPath);
    if (maySignedStart(host.platform, signature, p.chosenByAuthor)) return { ok: true, signature };
    return { ok: false, signature, why: signature === 'BROKEN' ? 'SIGNATURE_BROKEN' : 'NOT_SIGNED' };
}

export async function startChecked(host: DiscoveryHost, p: ProgramToStart, args: readonly string[], timeMaxMs: number): Promise<{ check: StartCheck; answer: Answer | null }> {
    const check = await mayStartNow(host, p);
    return { check, answer: check.ok ? await host.run(p.realPath, args, timeMaxMs, QUIET[p.tool]).catch(() => ({ end: 'NOT_STARTED' as const, exitCode: null, text: '', cut: false })) : null };
}
