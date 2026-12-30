/**
 * AN ASSET'S FILES, FROM THE TOOL HOST'S SIDE (Phase 14.1): the jobs, and what is done with what a host that died left.
 *
 *   asset-file    copy the files the author named into the game's own folder and make one version of them. All of them, or
 *                 none: what was copied for a version that is then refused is taken away again
 *   asset-check   measure every GLB of one version, each in a worker of its own, judge them, and settle the version. A file
 *                 that was made here beside a GLB (`prepared.beside`, by its hash) is measured with that GLB, and nothing
 *                 opens it; any other that is no GLB is not read, and holds its version back
 *   asset-preview make what the page shows of one file (14.5), unless it is there, whole. Never part of the version
 *
 * A log line carries ids, counts and codes: never a path, a name of a part, or a figure of the author's.
 */
import { closeSync, constants, openSync } from 'node:fs';
import type { AssetCheckPayload, AssetFilePayload, AssetPreviewPayload } from '@/app-layer/jobs/types';
import { enqueue } from '@/app-layer/jobs/queue';
import { servedWorkspace } from '@/app-layer/jobs/workspace-isolation';
import { GameAssetRepository } from '@/app-layer/repositories/game-asset.repository';
import { withoutDeletedWorkspaces } from '@/app-layer/repositories/workspace.repository';
import { cameFromKey, filesOfGame, giveBackAssetCheck, refuseAssetFiles, registerAssetFiles, settleAssetCheck, settleAssetsLeftBehind, takeAssetCheck, takeAssetFiles, takeAssetPreview, type CopiedFile } from '@/app-layer/usecases/asset-file-steps';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { representationPaths, type AskReason } from '@/lib/game/asset/ask';
import { blobPath, clearStaging, dropBlobs, takeIn, type Expected, type TakenIn } from '@/lib/game/asset/blobs';
import { redeemFileHandle, sweepFileHandles } from '@/lib/game/asset/intake/file-handle';
import { sweepErrands } from '@/lib/game/asset/intake/errands';
import { intakeKindOf, type IntakeFormat } from '@/lib/game/asset/intake/kinds';
import { preReadLoose, type PreRead } from '@/lib/game/asset/intake/pre-read';
import { openedFile } from '@/lib/game/asset/opened-file';
import { PREFILTER_BOUNDS } from '@/lib/game/asset/check-limits';
import { LOOSE_ROLE, type AssetFileKind } from '@/lib/game/asset/vocabulary';
import { cleanAuthor } from '@/lib/game/asset/storage';
import { notMeasured } from '@/lib/game/asset/checks/facts';
import { judgeAsset, levelOf, type JudgedFile } from '@/lib/game/asset/checks/judge';
import { LICENCES } from '@/lib/game/asset/licences';
import { clearPreviewStaging, keepPreview } from '@/lib/game/asset/preview-keep';
import { previewStands } from '@/lib/game/asset/preview-store';
import type { AssetRepresentation } from '@/lib/game/asset/schema';
import { logger } from '@/lib/observability/logger';
import type { ToolHostDeps } from './deps';

export type AssetDeps = Pick<ToolHostDeps, 'appData' | 'signal' | 'measure' | 'show' | 'sendCheck'>;
type Outcome = { ran: boolean; outcome: string };

const said = (job: 'asset-file' | 'asset-check' | 'asset-preview', ids: Record<string, string>, r: Outcome, counts: Record<string, number> = {}): Outcome => {
    logger.info('tool_host.asset', { component: 'tool-host', job, ...ids, outcome: r.outcome, ...counts });
    return r;
};

export async function executeAssetFile(of: AssetFilePayload, deps: AssetDeps): Promise<Outcome> {
    const ids = { workspaceId: of.workspaceId, assetId: of.assetId };
    const errand = await takeAssetFiles(of);
    if (!errand.ok) return said('asset-file', ids, { ran: false, outcome: errand.why });
    const { bookId, ask } = errand;
    const copied: CopiedFile[] = [];
    const added: string[] = [];
    const refuse = async (reason: AskReason, file: number | null = null): Promise<Outcome> => {
        await refuseAssetFiles(of, reason, file);
        await dropBlobs(deps.appData, bookId, added);
        return said('asset-file', ids, { ran: false, outcome: reason }, { files: ask.files.length });
    };
    try {
        const taken: Array<Extract<TakenIn, { ok: true }>> = [];
        const names: string[] = [];
        for (const [i, file] of ask.files.entries()) {
            let from: string;
            let expected: Expected | null;
            if ('handle' in file) {
                // What the shell's dialog gave, once (14.6). Nothing of it is in the row but its name.
                const chosen = await redeemFileHandle(deps.appData, file.handle);
                if (!chosen.ok) return await refuse(chosen.reason, i);
                if (chosen.chosen.is !== 'FILE') return await refuse('NOT_A_HANDLE_FOR_A_FILE', i);
                [from, expected] = [chosen.chosen.path, chosen.chosen];
            } else [from, expected] = [file.path, file.expect ?? null];
            const named = intakeKindOf(from);
            if (!named.ok) return await refuse(named.reason, i);
            if (named.kind.is !== 'MODEL' && file.role !== LOOSE_ROLE) return await refuse('ROLE_NOT_FOR_FILE', i);
            const one = await takeIn(deps.appData, bookId, from, deps.signal, expected);
            if (!one.ok) return await refuse(one.reason, i);
            if (one.isNew) added.push(one.sha256);
            taken.push(one);
            names.push(from);
        }
        // A file that is in this game already makes no new version (14.6): all of them known, and nothing is registered.
        // BUT FOR A CORRECTION: what a version says of where it came from never changes, so the same file with another
        // licence, maker or address is how a wrong record, or "I don't know", is put right, and that is a version.
        const { held, recorded } = await filesOfGame(of.workspaceId, bookId);
        const says = ask.origin === 'EDITED' ? null : cameFromKey({ licence: ask.licence, author: cleanAuthor(ask.author), sourceUrl: ask.sourceUrl });
        if (taken.every((t) => held.has(t.sha256) && (says === null || recorded.get(t.sha256)?.has(says) === true))) {
            // A version names every one of them. One that was copied anew was gone from the disk, and is back: it stays.
            added.length = 0;
            return await refuse('ALREADY_HERE');
        }
        const paths = representationPaths(errand.key, ask.files, names);
        for (const [i, t] of taken.entries()) copied.push({ path: paths[i]!, sha256: t.sha256, bytes: t.bytes, format: t.kind.format });
        const models = taken.filter((t) => t.facts !== null);
        const kind: AssetFileKind = models.length === 0 ? 'TEXTURE_SET' : models.some((t) => t.facts!.skinned) ? 'SKINNED_MESH' : 'STATIC_MESH';
        const registered = await registerAssetFiles(of, errand, copied, kind);
        if ('no' in registered) return await refuse(registered.no);
        // The version stands whatever becomes of this: the page offers to check one that waits.
        const payload: AssetCheckPayload = { workspaceId: of.workspaceId, bookId, versionId: registered.versionId, userId: of.userId };
        await (deps.sendCheck ?? ((p: AssetCheckPayload) => enqueue('asset-check', p)))(payload).catch(() => logger.error('tool_host.asset_check_not_sent', { component: 'tool-host', ...ids, versionId: registered.versionId }));
        return said('asset-file', ids, { ran: true, outcome: 'REGISTERED' }, { files: copied.length });
    } catch (err) {
        // Called off with the host, or the database went away: the author is told, and their files are where they were.
        await refuse('HOST_STOPPED').catch(() => undefined);
        if (deps.signal.aborted) return { ran: false, outcome: 'HOST_STOPPED' };
        throw err;
    }
}

const isLooseFormat = (format: string): format is Exclude<IntakeFormat, 'glb'> => format === 'png' || format === 'jpg' || format === 'hdr' || format === 'exr';
/** What a loose picture or a sky kept here says of itself now: read again, from the file under its hash. One that is gone cannot be read. */
function looseClaims(file: string, format: Exclude<IntakeFormat, 'glb'>): PreRead {
    let fd: number;
    try {
        fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    } catch {
        return { ok: false, reason: 'PICTURE_UNREADABLE', found: null };
    }
    try {
        return preReadLoose(openedFile(fd), format, PREFILTER_BOUNDS);
    } finally {
        closeSync(fd);
    }
}

export async function executeAssetCheck(of: AssetCheckPayload, deps: AssetDeps): Promise<Outcome> {
    const ids = { workspaceId: of.workspaceId, versionId: of.versionId };
    const errand = await takeAssetCheck(of);
    if (!errand.ok) return said('asset-check', ids, { ran: false, outcome: errand.why });
    const { claim } = errand;
    const { manifest } = claim;
    try {
        const files: JudgedFile[] = [];
        const held = (r: AssetRepresentation) => ({ path: blobPath(deps.appData, of.bookId, r.sha256), sha256: r.sha256 });
        /** What a file of one level of detail was made from: the same engine's own file without a level. */
        const modelOf = (r: AssetRepresentation) => {
            if (!levelOf(r.path)) return {};
            const model = manifest.representations.find((m) => m.role === r.role && m.format === 'glb' && !levelOf(m.path));
            return { against: model ? held(model) : null };
        };
        for (const r of manifest.representations) {
            const beside = manifest.prepared?.beside.find((b) => b.file === r.path && b.sha256 === r.sha256);
            const loose = !beside && isLooseFormat(r.format) ? looseClaims(held(r).path, r.format) : undefined;
            const measured = r.format === 'glb' ? await deps.measure({ ...held(r), ...modelOf(r) }) : notMeasured('FORMAT_NOT_READ');
            if (deps.signal.aborted) {
                await giveBackAssetCheck(of.workspaceId, claim);
                return said('asset-check', ids, { ran: false, outcome: 'HOST_STOPPED' });
            }
            files.push({ file: r, measured, ...(beside && r.format !== 'glb' ? { beside } : {}), ...(loose ? { loose } : {}) });
        }
        const { targetProfiles, budgetClass, solid, assetType, brief } = claim;
        const judged = judgeAsset({ files, assetType, targetProfiles, budgetClass, solid, unwrapped: manifest.prepared?.uvs === 'MADE', brief, origin: manifest, creditAsked: LICENCES.find(manifest.licence)?.attribution.required === true });
        const state = await settleAssetCheck(of.workspaceId, claim, judged);
        return said('asset-check', ids, { ran: state !== null, outcome: state ?? 'CLAIM_LOST' }, { files: files.length, failed: judged.results.filter((r) => r.verdict === 'FAIL').length });
    } catch (err) {
        await giveBackAssetCheck(of.workspaceId, claim).catch(() => undefined);
        throw err;
    }
}

export async function executeAssetPreview(of: AssetPreviewPayload, deps: AssetDeps): Promise<Outcome> {
    const { bookId, sha256 } = of;
    const ids = { workspaceId: of.workspaceId, versionId: of.versionId };
    const errand = await takeAssetPreview(of);
    if (!errand.ok) return said('asset-preview', ids, { ran: false, outcome: errand.why });
    if (await previewStands(deps.appData, bookId, sha256)) return said('asset-preview', ids, { ran: false, outcome: 'ALREADY_THERE' });
    try {
        const outcome = await keepPreview(deps.appData, bookId, sha256, (folder) => deps.show({ path: blobPath(deps.appData, bookId, sha256), sha256, folder }), deps.signal);
        return said('asset-preview', ids, { ran: outcome === 'READY', outcome });
    } catch (err) {
        // Called off with the host: nothing is in its place, and the next one who asks has it made.
        if (deps.signal.aborted) return said('asset-preview', ids, { ran: false, outcome: 'HOST_STOPPED' });
        throw err;
    }
}

const WORKSPACES_AT_A_START = 100;

/** As a host starts, before it takes a job. How much a host that is gone had left. */
export async function settleAssetWorkLeftBehind(appData: string): Promise<number> {
    await clearStaging(appData);
    await clearPreviewStaging(appData);
    await sweepFileHandles(appData);
    await sweepErrands(appData);
    const found = await runWithoutRls({ reason: 'tool-run-discovery' }, async (db) => withoutDeletedWorkspaces(db, (await GameAssetRepository.workspacesWithHeldAssets(db, WORKSPACES_AT_A_START)).map((workspaceId) => ({ workspaceId }))));
    let ended = 0;
    for (const { workspaceId } of found) ended += (await servedWorkspace('asset-check', { workspaceId }, () => settleAssetsLeftBehind(workspaceId))) ?? 0;
    return ended;
}
