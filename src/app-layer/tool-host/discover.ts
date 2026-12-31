/**
 * LOOKING FOR THE PROGRAMS OF THIS COMPUTER (Phase 13.4): the job `tools-discover`, which the Tools page asks for when it
 * is opened and when the author says so, and the same look for one tool when a run needs it. Never on a timer.
 *
 * The rules of the finding are `src/lib/tools/discovery/`; the rows are `tool-call-steps.ts`'s. What came of it is on the
 * rows and in `ToolLook`; a log line carries counts and codes, never a path.
 */
import type { ToolsDiscoverPayload } from '@/app-layer/jobs/types';
import { failLook, lookErrandOfRun, recordToolsFound, takeLookErrand } from '@/app-layer/usecases/tool-call-steps';
import { logger } from '@/lib/observability/logger';
import type { Installation, Tool } from '@/lib/tools/contract';
import { lookForTools } from '@/lib/tools/discovery';
import { thisComputer } from '@/lib/tools/discovery/host';
import { mayStartNow } from '@/lib/tools/discovery/start';
import type { ToolHostDeps } from './deps';

const computerOf = (deps: ToolHostDeps, apart: readonly string[], signal: AbortSignal) => (deps.computer ?? thisComputer)({ appData: deps.appData, lock: deps.lock, signal, apart });

export async function executeToolsDiscover(of: ToolsDiscoverPayload, deps: ToolHostDeps): Promise<{ ran: boolean; outcome: string }> {
    const said = (r: { ran: boolean; outcome: string }, counts: Record<string, unknown> = {}) => {
        logger.info('tool_host.look', { component: 'tool-host', workspaceId: of.workspaceId, outcome: r.outcome, ...counts });
        return r;
    };
    const errand = await takeLookErrand(of);
    if (!errand.ok) return said({ ran: false, outcome: errand.why });
    try {
        const looked = await lookForTools(computerOf(deps, errand.apart, deps.signal), errand);
        // What a look that was called off did not get to is not gone.
        deps.signal.throwIfAborted();
        await recordToolsFound(of.workspaceId, looked, { askedAt: errand.askedAt });
        return said({ ran: true, outcome: 'LOOKED' }, { found: looked.found.length, gone: looked.gone.length, notes: looked.notes });
    } catch (err) {
        await failLook(of.workspaceId, errand.askedAt);
        throw err;
    }
}

/** What may be driven now: there, made by its maker or chosen by the author, and not turned off. */
export async function findInstalled(deps: ToolHostDeps, workspaceId: string, tool: Tool, signal: AbortSignal): Promise<Installation[]> {
    const errand = await lookErrandOfRun(workspaceId, tool);
    const computer = computerOf(deps, errand.apart, signal);
    const looked = await lookForTools(computer, { ...errand, tools: [tool] });
    signal.throwIfAborted();
    const states = await recordToolsFound(workspaceId, looked, { askedAt: null });
    return looked.found.flatMap((f) => {
        const mayStart = f.problem !== 'SIGNATURE_BROKEN' && f.problem !== 'NOT_SIGNED' && (f.publisherChecked || f.chosenByAuthor || computer.platform === 'linux');
        return mayStart && states.get(f.executable) !== 'OFF' ? [{ tool, toolVersion: f.toolVersion, executable: f.executable, supported: 'UNTESTED' as const }] : [];
    });
}

/** Asked right before a start. The author's own choice is read again too: they may have taken it back meanwhile. */
export async function mayStartHere(deps: ToolHostDeps, workspaceId: string, tool: Tool, executable: string, signal: AbortSignal): Promise<boolean> {
    const errand = await lookErrandOfRun(workspaceId, tool);
    const chosenByAuthor = errand.known.some((k) => k.executable === executable && k.chosenByAuthor);
    return (await mayStartNow(computerOf(deps, errand.apart, signal), { tool, realPath: executable, chosenByAuthor })).ok;
}
