/**
 * BUILDING A LEVEL, FROM THE AUTHOR'S SIDE (Phase 14.3, D77): what the Layout tab shows of the grey levels in Blender, and
 * the run it asks for. The tool host does the building (`level-build-steps.ts`); its plan is said yes to on the Engine page.
 *
 *   getLevelBuilds     each linked Blender folder: what was last built there, how the last run stands, and what somebody
 *                      moved by hand, if that is what stopped it
 *   startLevelBuild    a run for one layout, the newest, in one folder. A layout with a rule that must hold and does not is
 *                      built only with `buildPartly`: this layout, and no later one
 *
 * `game.run` throughout, a GAME's LEVEL only; the 404 of a missing page while the tools are not offered.
 */
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { AgentRunRepository, AgentToolCallRepository, EngineReceiptRepository, GameDocumentRepository, GameProjectLinkRepository, ToolLocks, type AgentRunRow } from '@/app-layer/repositories/tools.repository';
import { LevelBuildInput } from '@/app-layer/schemas/layouts';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError } from '@/lib/errors/types';
import { buildRefusal } from '@/lib/game/layout/check';
import { readLayout } from '@/lib/game/layout/storage';
import type { Change } from '@/lib/tools/contract';
import { runAskedSchema, type AskedFor } from '@/lib/tools/run-asked';
import { PROJECT_LINKS_LISTED_MAX, type LinkState, type Verdict } from '@/lib/tools/run-vocabulary';
import { assertToolsOffered, mayNeedSettling, storedDryRun } from './agent-run-common';
import { startRun, summaryOf, type RunDeps, type RunSummary } from './agent-runs';
import { requireElement, requireGame } from './bible-common';
import { documentConflict } from './game-documents';
import { settleProjects } from './game-projects';

export interface LevelBuildPlace {
    readonly projectLinkId: string;
    readonly rootPath: string;
    readonly state: LinkState;
    /** The last build that was not taken back, and the layout it was built from. */
    readonly last: { readonly number: number | null; readonly at: string; readonly verdict: Verdict; readonly file: string } | null;
    /** The last run that was asked for this level. */
    readonly run: (RunSummary & { /** Why it stopped, where a code says more than the run. */ readonly errorCode: string | null; readonly detail: string | null }) | null;
    /** What somebody changed in Blender since, when that is what stopped it. Each needs the author's word. */
    readonly handEdits: readonly Pick<Change, 'op' | 'inkId' | 'where' | 'fields'>[];
    /** What the author had already said for that run, which the next one has to be told again. */
    readonly answered: AskedFor<'GREYBOX'>['handEdits'];
}
export interface LevelBuildsView {
    readonly places: readonly LevelBuildPlace[];
}

async function requireLevel(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, levelId: string): Promise<void> {
    await requireGame(db, ctx, bookId);
    if ((await requireElement(db, ctx, bookId, levelId)).kind !== 'LEVEL') throw new NotFoundError('Element not found.');
}

/** Why the newest call of a run stopped, as `tool-call-steps.ts` keeps it and as a failed call or a look says it: a code of ours, before any words of the tool's. */
export function detailOf(result: string | null): string | null {
    if (!result) return null;
    const { refused, said, looked } = JSON.parse(result) as { refused?: { detail?: unknown }; said?: { error?: { detail?: unknown } }; looked?: { error?: { detail?: unknown } } };
    const detail = refused?.detail ?? said?.error?.detail ?? looked?.error?.detail;
    return typeof detail === 'string' ? (/^[A-Z][A-Z0-9_]*/.exec(detail)?.[0] ?? null) : null;
}

async function lastRunOf(db: PrismaTx, ctx: WorkspaceRequestContext, run: AgentRunRow | null): Promise<Pick<LevelBuildPlace, 'run' | 'handEdits' | 'answered'>> {
    if (!run) return { run: null, handEdits: [], answered: [] };
    const call = await AgentToolCallRepository.newestIn(db, ctx.workspaceId, run.id, ['PROPOSED', 'APPROVED', 'REFUSED', 'INTENDED', 'EXECUTED', 'PARTIAL', 'FAILED', 'UNKNOWN']);
    const handEdits = call?.errorCode === 'EDITED_BY_HAND' ? (storedDryRun(call)?.changes ?? []).filter((c) => c.editedByHand).map(({ op, inkId, where, fields }) => ({ op, inkId, where, fields })) : [];
    const asked = handEdits.length > 0 ? runAskedSchema.safeParse(await AgentRunRepository.askedOf(db, ctx.workspaceId, run.id)).data : null;
    return { run: { ...summaryOf(run), errorCode: call?.errorCode ?? null, detail: call ? detailOf(call.result) : null }, handEdits, answered: asked?.do === 'GREYBOX' ? asked.handEdits : [] };
}

export async function getLevelBuilds(ctx: WorkspaceRequestContext, bookId: string, levelId: string): Promise<LevelBuildsView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const linked = (db: PrismaTx) => GameProjectLinkRepository.listLive(db, ctx.workspaceId, bookId, PROJECT_LINKS_LISTED_MAX).then((all) => all.filter((l) => l.tool === 'BLENDER'));
    const waiting = await runInWorkspaceContext(ctx, async (db) => {
        await requireLevel(db, ctx, bookId, levelId);
        const now = await ToolLocks.now(db);
        const here = new Set((await linked(db)).map((l) => l.id));
        return (await AgentRunRepository.liveOfBook(db, ctx.workspaceId, bookId, PROJECT_LINKS_LISTED_MAX)).filter((r) => here.has(r.projectLinkId) && mayNeedSettling(r, now)).map((r) => r.projectLinkId);
    });
    await settleProjects(ctx, waiting);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireLevel(db, ctx, bookId, levelId);
        const places: LevelBuildPlace[] = [];
        for (const link of await linked(db)) {
            const last = await EngineReceiptRepository.lastBuiltOfLevel(db, ctx.workspaceId, bookId, link.id, levelId);
            places.push({
                projectLinkId: link.id,
                rootPath: link.rootPath,
                state: link.state as LinkState,
                last: last && { number: last.document?.number ?? null, at: last.createdAt.toISOString(), verdict: last.verdict as Verdict, file: last.enginePath },
                ...(await lastRunOf(db, ctx, await AgentRunRepository.newestForLevel(db, ctx.workspaceId, bookId, link.id, levelId))),
            });
        }
        return { places };
    });
}

export async function startLevelBuild(ctx: WorkspaceRequestContext, bookId: string, levelId: string, input: unknown, deps: RunDeps = {}): Promise<RunSummary> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const { projectLinkId, documentId, buildPartly, handEdits } = LevelBuildInput.parse(input);
    await runInWorkspaceContext(ctx, async (db) => {
        await requireLevel(db, ctx, bookId, levelId);
        const link = await GameProjectLinkRepository.find(db, ctx.workspaceId, bookId, projectLinkId);
        if (!link || link.state === 'UNLINKED' || link.tool !== 'BLENDER') throw new NotFoundError('Linked folder not found.');
        const newest = await GameDocumentRepository.newestWithBody(db, ctx.workspaceId, bookId, 'LAYOUT', levelId);
        const asked = newest?.id === documentId ? newest : await GameDocumentRepository.findMeta(db, ctx.workspaceId, bookId, documentId);
        if (!newest || !asked || asked.kind !== 'LAYOUT' || asked.levelElementId !== levelId) throw new NotFoundError('Layout not found.');
        // Somebody saved another one since the page was read: what would be built is not what the author sees.
        if (asked.id !== newest.id) throw documentConflict(newest.number, asked.number);
        const layout = readLayout(newest.body);
        const no = layout ? buildRefusal(layout, buildPartly) : 'NOT_ASSESSED';
        if (no) throw new ConflictError('This layout is not built as it stands.', { reason: no === 'PARTLY_SOLVED' ? 'LAYOUT_PARTLY_SOLVED' : 'LAYOUT_NOT_ASSESSED' });
    });
    return startRun(ctx, bookId, { projectLinkId, changes: true, asked: { do: 'GREYBOX', levelId, documentId, buildPartly, handEdits } }, deps);
}
