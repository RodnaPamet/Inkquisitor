/**
 * A run carried out by the test in place of the tool host (Phase 13.2): the steps of `tool-call-steps.ts` in the order
 * their header gives, with the fake tool on a real folder between them. The host does the same in a process of its own.
 */
import { AgentRunRepository, type AgentToolCallRow } from '@/app-layer/repositories/tools.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createAgentRun, decideToolCall, getAgentRun, type AgentRunInput, type RunView } from '@/app-layer/usecases/agent-runs';
import { createBook } from '@/app-layer/usecases/books';
import { linkGameProject } from '@/app-layer/usecases/game-projects';
import {
    claimAgentRun,
    intendToolCall,
    proposeToolCall,
    recheckApprovedCall,
    recordProjectFound,
    recordToolConnection,
    settleToolCall,
    type HeldRun,
    type Proposal,
    type ProposalResult,
    type SeenNow,
    type Settled,
} from '@/app-layer/usecases/tool-call-steps';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import type { CheckpointRequest, CheckpointStore } from '@/lib/tools/checkpoint-slot';
import type { ApplyOutcome, Command, ReadBack, Session } from '@/lib/tools/contract';
import { aCall, connected, dryRunOf, planned } from './adapter-contract';
import type { FakeSubject } from './fake-tool';

/** A store that keeps nothing: it counts what it was asked for. 13.3 brings the real one. */
export function countingCheckpoints(): CheckpointStore & { readonly asked: CheckpointRequest[] } {
    const asked: CheckpointRequest[] = [];
    return { asked, take: async (r) => (asked.push(r), { ok: true, checkpointId: `checkpoint-${asked.length}` }) };
}

/** No tool host listens here: what would be sent to it is dropped, or kept by a suite that asks what it was. */
const send = async (): Promise<void> => undefined;

export const makeGame = async (ctx: WorkspaceRequestContext, title = 'The Drowned Tower'): Promise<string> => (await createBook(ctx, { title, medium: 'GAME' })).id;
export const linkFolder = async (ctx: WorkspaceRequestContext, bookId: string, rootPath: string): Promise<string> => (await linkGameProject(ctx, bookId, { tool: 'BLENDER', rootPath }, { send })).project.id;
export const makeRun = async (ctx: WorkspaceRequestContext, bookId: string, projectLinkId: string, over: Partial<AgentRunInput> = {}): Promise<string> => (await createAgentRun(ctx, bookId, { projectLinkId, changes: true, ...over })).id;

/** What the author does with the newest plan: exactly what the page shows. */
export async function decide(ctx: WorkspaceRequestContext, bookId: string, runId: string, over: { decision?: 'APPROVED' | 'REFUSED'; forRun?: boolean } = {}): Promise<RunView> {
    const call = (await getAgentRun(ctx, bookId, runId)).calls.at(-1)!;
    return decideToolCall(ctx, bookId, runId, call.id, { decision: over.decision ?? 'APPROVED', commandSha256: call.commandSha256, stateSha256: call.stateSha256, ...(over.forRun ? { forRun: true } : {}) }, { send });
}

export class TestHost {
    constructor(
        readonly subject: FakeSubject,
        readonly session: Session,
        readonly checkpoints: (CheckpointStore & { readonly asked: CheckpointRequest[] }) | null,
    ) {}

    static async on(subject: FakeSubject, checkpoints: TestHost['checkpoints'] = countingCheckpoints()): Promise<TestHost> {
        return new TestHost(subject, await connected(subject), checkpoints);
    }

    /** Take the run, and say what was found: the tool, and the project in its folder. */
    async claim(workspaceId: string, runId: string): Promise<{ held: HeldRun; approved: AgentToolCallRow | null }> {
        const taken = await claimAgentRun({ workspaceId, runId });
        if (!taken.claimed) throw new Error(`not claimed: ${taken.why}`);
        const s = this.session;
        const connection = await recordToolConnection(workspaceId, { tool: s.tool, toolVersion: s.toolVersion, executable: '/opt/fake/tool', adapterVersion: s.adapterVersion, toolListSha256: s.toolListSha256, supported: true, trusted: true });
        await recordProjectFound(taken.held, { state: 'LINKED', connectionId: connection.id, engineVersion: s.toolVersion, projectFileId: null });
        return taken;
    }

    async propose(held: HeldRun, wanted: Command, over: Partial<Proposal> = {}): Promise<ProposalResult> {
        // A look has no plan and no dry run.
        const look = over.dryRun === null;
        const command = look ? wanted : await planned(this.subject, wanted);
        return proposeToolCall(held, { command, dryRun: look ? null : await dryRunOf(this.subject, this.session, command), engine: { fake: true }, toolListSha256: this.session.toolListSha256, starting: false, checkpoints: this.checkpoints, ...over });
    }

    async seen(command: Command): Promise<SeenNow> {
        return { dryRun: await dryRunOf(this.subject, this.session, command), toolListSha256: this.session.toolListSha256 };
    }

    /** From the yes to the answer. `stopAfter: 'INTENDED'`: the machine goes off there. */
    async carryOut(held: HeldRun, call: AgentToolCallRow, o: { stopAfter?: 'INTENDED' } = {}): Promise<{ refused: string } | { intended: true } | { said: ApplyOutcome; back: ReadBack | null; settled: Settled }> {
        const { args, plan } = JSON.parse(call.args) as Pick<Command, 'args' | 'plan'>;
        const command = { id: call.commandId, version: call.commandVersion, args, plan } as Command;
        const before = await recheckApprovedCall(held, call.id, await this.seen(command));
        if (!before.ok) return { refused: before.code };
        const { signal } = new AbortController();
        const taken = this.checkpoints ? await this.checkpoints.take({ ...held, toolCallId: call.id, projectRoot: this.subject.projectRoot, writes: [] }, signal) : null;
        const intended = await intendToolCall(held, call.id, await this.seen(command), taken);
        if (!intended.ok) return { refused: intended.code };
        if (o.stopAfter) return { intended: true };
        const options = aCall({ callId: call.id });
        const capability = this.subject.sign({
            callId: call.id,
            instanceId: this.session.instanceId,
            commandSha256: intended.commandSha256,
            stateSha256: intended.stateSha256,
            checkpointId: intended.checkpointId,
            effects: intended.effects,
            writes: intended.writes,
            expiresAt: intended.expiresAt.toISOString(),
        });
        const said = await this.subject.adapter.apply(this.session, intended.command, capability, options);
        const back = said.outcome === 'EXECUTED' ? await this.subject.adapter.readBack(this.session, intended.command, aCall()) : null;
        const readBack = back?.ok ? back.value : null;
        return { said, back: readBack, settled: await settleToolCall(held, call.id, said, readBack) };
    }

    /** Plan one command, have the author approve it, and take the run again: ready to be carried out. */
    async approved(ctx: WorkspaceRequestContext, bookId: string, runId: string, command: Command): Promise<{ held: HeldRun; call: AgentToolCallRow }> {
        const first = await this.claim(ctx.workspaceId, runId);
        const proposed = await this.propose(first.held, command);
        if (!proposed.ok || proposed.next !== 'WAIT') throw new Error(`not waiting for the author: ${JSON.stringify(proposed)}`);
        return this.afterYes(ctx, bookId, runId);
    }

    /** The author says yes to the newest plan, and the run is taken again. */
    async afterYes(ctx: WorkspaceRequestContext, bookId: string, runId: string): Promise<{ held: HeldRun; call: AgentToolCallRow }> {
        await decide(ctx, bookId, runId);
        const again = await this.claim(ctx.workspaceId, runId);
        if (!again.approved) throw new Error('no approved call');
        return { held: again.held, call: again.approved };
    }
}

/** Every worker of this run went silent that long ago. */
export async function silence(ctx: WorkspaceRequestContext, runId: string, forMs: number): Promise<void> {
    await runInWorkspaceContext(ctx, async (db) => {
        const run = (await AgentRunRepository.find(db, ctx.workspaceId, runId))!;
        await AgentRunRepository.heartbeat(db, ctx.workspaceId, runId, run.startedAt!, new Date(Date.now() - forMs));
    });
}
