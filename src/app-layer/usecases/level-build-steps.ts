/**
 * A GREY LEVEL, FROM THE TOOL HOST'S SIDE (Phase 14.3, D77). No route reaches this module.
 *
 *   levelDeskOf   what Blender's side asks: a layout by its document, where that level goes, and what its last build left
 *                 (`EngineReceipt`, one that was taken back is none). It remembers what the last read-back found
 *   landLevel     in the transaction that settles the call: the receipt, and "keep mine"
 *
 * KEEP MINE NEVER MOVES THE BIBLE, nor a pin. What stands where the author put it by hand in Blender becomes a PROPOSED pin
 * of the newest layout, saved as its next number: nothing is worked out again, the solver leaves it aside, and the author
 * accepts or rejects it on the Layout tab.
 */
import { BibleElementRepository } from '@/app-layer/repositories/bible.repository';
import { EngineReceiptRepository, GameDocumentRepository, ToolLocks } from '@/app-layer/repositories/tools.repository';
import { LAYOUT_FORMAT_VERSION, type LevelLayout } from '@/lib/game/layout/schema';
import { layoutText, readLayout } from '@/lib/game/layout/storage';
import { POSITION_DECIMALS, ROTATION_DECIMALS, roundTo } from '@/lib/game/transform';
import type { LevelBuilt, LevelDesk, MeasuredPlaces } from '@/lib/tools/adapters/blender/levels';
import type { ProjectPath, Sha256 } from '@/lib/tools/contract';
import { projectPathProblem } from '@/lib/tools/path-text';
import type { Landing } from './agent-run-common';
import { bookIsWritable } from './book-writability';
import { noteReceiptInTx } from './checkpoint-steps';
import { storeGameDocumentInTx } from './game-documents';
import { inHostScope } from './tool-call-steps';

/** Where our levels go in a linked folder. */
const LEVELS_FOLDER = 'Inkquisitor/levels';
/** More builds than this since another level was last built, and its folder is not known to be taken. */
const PLACES_READ_MAX = 500;

export interface HostLevelDesk extends LevelDesk {
    /** What the last read-back found, for the receipt: once, so that no other call gets it. */
    takeLanded(): LevelBuilt | null;
}

const places = (measured: unknown): MeasuredPlaces =>
    Object.fromEntries(Object.entries((measured ?? {}) as Record<string, unknown>).filter((e): e is [string, number[]] => Array.isArray(e[1]) && e[1].every((n) => typeof n === 'number')));

export function levelDeskOf({ workspaceId, bookId, projectLinkId }: { workspaceId: string; bookId: string; projectLinkId: string }): HostLevelDesk {
    let landed: LevelBuilt | null = null;
    /** The place each level was last built at. */
    const taken = async (db: Parameters<Parameters<typeof inHostScope>[1]>[0]): Promise<Map<string, string>> => {
        const newest = new Map<string, string>();
        for (const { enginePath, document } of await EngineReceiptRepository.levelPlaces(db, workspaceId, bookId, projectLinkId, PLACES_READ_MAX)) {
            if (document?.levelElementId && !newest.has(document.levelElementId)) newest.set(document.levelElementId, enginePath);
        }
        return newest;
    };
    return {
        takeLanded() {
            const one = landed;
            landed = null;
            return one;
        },
        built: (one) => {
            landed = one;
        },
        isBuilt: (file) => inHostScope(workspaceId, async (db) => [...(await taken(db)).values()].includes(file)),
        read: (documentId) =>
            inHostScope(workspaceId, async (db) => {
                const document = await GameDocumentRepository.findWithBody(db, workspaceId, bookId, documentId);
                const level = document?.kind === 'LAYOUT' && document.levelElementId ? await BibleElementRepository.find(db, workspaceId, bookId, document.levelElementId) : null;
                const layout = document && level ? readLayout(document.body) : null;
                if (!document || !level || !layout) return null;
                const last = await EngineReceiptRepository.newestOfLevel(db, workspaceId, bookId, projectLinkId, level.id);
                // The entry's own key, unless a disk could not hold it, or another level that had this key stands there.
                const plain = `${LEVELS_FOLDER}/${level.slug}`;
                const others = [...(await taken(db))].filter(([id]) => id !== level.id).map(([, at]) => at.toLowerCase());
                const free = projectPathProblem(level.slug) === null && !others.some((at) => at.startsWith(`${plain}/`.toLowerCase()));
                return {
                    layout,
                    sha256: document.sha256 as Sha256,
                    folder: free ? plain : `${plain}-${level.id.slice(-6)}`,
                    last: last && { id: last.id, enginePath: last.enginePath as ProjectPath, measured: places(last.measured) },
                };
            }),
    };
}

/** The newest layout, with the places somebody gave these things by hand waiting for the author beside them. */
function withProposed(layout: LevelLayout, built: LevelBuilt, receiptId: string): LevelLayout | null {
    let proposed = 0;
    const put = <T extends LevelLayout['pieces'][number] | LevelLayout['markers'][number]>(t: T): T => {
        const at = built.left.includes(t.id) ? built.measured[t.id] : undefined;
        if (!at) return t;
        proposed += 1;
        const [x, y, z, qx, qy, qz, qw] = at.map((n, i) => roundTo(n, i < 3 ? POSITION_DECIMALS : ROTATION_DECIMALS));
        return { ...t, proposedPin: { position: [x!, y!, z!], rotation: [qx!, qy!, qz!, qw!], receiptId } };
    };
    const next = { ...layout, layoutNumber: layout.layoutNumber + 1, pieces: layout.pieces.map(put), markers: layout.markers.map(put) };
    return proposed > 0 ? next : null;
}

export const landLevel =
    (built: LevelBuilt): Landing =>
    async (db, { workspaceId, bookId, projectLinkId, toolCallId, back }) => {
        const document = await GameDocumentRepository.findMeta(db, workspaceId, bookId, built.documentId);
        if (!document?.levelElementId) return []; // the level went meanwhile, and its layouts with it
        const receipt = await noteReceiptInTx(db, workspaceId, {
            bookId,
            projectLinkId,
            toolCallId,
            subject: 'LAYOUT',
            documentId: document.id,
            enginePath: built.enginePath,
            settingsSha256: document.sha256,
            measured: built.measured,
            verdict: back.verdict,
            stateSha256: back.stateSha256,
        });
        if (built.left.length === 0 || !(await bookIsWritable(db, workspaceId, bookId))) return [];
        await ToolLocks.documents(db, bookId);
        const newest = await GameDocumentRepository.newestWithBody(db, workspaceId, bookId, 'LAYOUT', document.levelElementId);
        const layout = newest && readLayout(newest.body);
        const next = layout && withProposed(layout, built, built.comparedWith ?? receipt.id);
        if (!newest || !next) return [];
        const body = layoutText({ ...next, layoutNumber: newest.number + 1 });
        const { document: saved } = await storeGameDocumentInTx(db, workspaceId, bookId, { kind: 'LAYOUT', levelElementId: document.levelElementId, formatVersion: LAYOUT_FORMAT_VERSION, body, baseNumber: newest.number });
        const details = { bookId, levelId: document.levelElementId, number: saved.number, state: next.solver.state, pieces: next.pieces.length, markers: next.markers.length, rules: next.rules.length, unmet: next.solver.unmet.length, proposed: built.left.length };
        return [{ action: 'GAME_LAYOUT_SAVED', entityType: 'GameDocument', entityId: saved.id, details }];
    };
