/**
 * A SMALL LEVEL WE KNOW (Phase 14.3): a room, a crate, a spawn, a viewpoint, and the marker model at (2, 0, 3) turned +30
 * degrees, which no mirrored or changed-over axis leaves where it is. A record's throwaway project builds it, and the suites
 * do. With a desk that lives in memory, for whoever has no database behind them.
 */
import { LAYOUT_FORMAT, LAYOUT_FORMAT_VERSION, type LayoutPart, type LayoutPlace, type LevelLayout } from '@/lib/game/layout/schema';
import { LAYOUT_SOLVER_VERSION, solveLayout } from '@/lib/game/layout/solve';
import { startOf } from '@/lib/game/layout/start';
import { layoutText } from '@/lib/game/layout/storage';
import { MARKER_SIZE } from '@/lib/game/marker-model';
import { OUR_FRAME, turnAboutUp } from '@/lib/game/transform';
import { sha256Of } from '../../command';
import type { ProjectPath } from '../../contract';
import type { LevelBuilt, LevelDesk, LevelReceipt } from './levels';

const LEVEL_ID = 'checklevel000001';
export const MARKER_PIECE = 'checkmarker00001';
export const CRATE = 'checkcrate000001';
export const SPAWN = 'checkspawn000001';

const at = (x: number, y: number, z: number, degrees = 0): LayoutPlace => {
    const { qx, qy, qz, qw } = turnAboutUp(degrees);
    return { position: [x, y, z], rotation: [qx, qy, qz, qw], scale: [1, 1, 1] };
};
const row = { solved: null, proposedPin: null };

export const checkPart = (): LayoutPart => ({
    pieces: [
        ...startOf({ levelId: LEVEL_ID, size: { width: 10, length: 12, height: 3 }, markers: [] }, { width: 10, length: 12, height: 3 }).pieces,
        { id: MARKER_PIECE, what: { shape: 'MARKER_MODEL' }, size: [MARKER_SIZE.x, MARKER_SIZE.y, MARKER_SIZE.z], ...row, pin: at(2, 0, 3, 30) },
        { id: CRATE, what: { shape: 'BOX' }, size: [1, 0.8, 1.2], ...row, pin: at(-3, 0, -2, 15) },
    ],
    markers: [
        { id: SPAWN, type: 'SPAWN', elementId: null, relationId: null, radius: 0, ...row, pin: at(-3, 0, 4, 90) },
        { id: 'checkview0000001', type: 'VIEWPOINT', elementId: null, relationId: null, radius: 0, ...row, pin: at(0, 1.6, -5) },
    ],
    rules: [],
    seed: 1,
});

/** Worked out by the product's own solver, as a save does. */
export function checkLayout(part: LayoutPart = checkPart(), layoutNumber = 1): LevelLayout {
    const { pieces, markers, state, unmet } = solveLayout(part);
    return {
        format: LAYOUT_FORMAT,
        formatVersion: LAYOUT_FORMAT_VERSION,
        bookId: 'checkbook0000001',
        levelId: LEVEL_ID,
        layoutNumber,
        specSha256: sha256Of('no spec'),
        frame: OUR_FRAME,
        pieces,
        markers,
        rules: part.rules,
        solver: { version: LAYOUT_SOLVER_VERSION, seed: part.seed, inputSha256: sha256Of('no bible'), state, unmet },
    };
}

export interface MemoryDesk extends LevelDesk {
    readonly layouts: Map<string, LevelLayout>;
    /** Every build that was read back, oldest first. The last one is the level's receipt. */
    readonly builds: LevelBuilt[];
}
/** One level's layouts by their documents' ids, and what was built from them. */
export function memoryDesk(layouts: Readonly<Record<string, LevelLayout>>, folder = 'Inkquisitor/levels/check'): MemoryDesk {
    const [held, builds] = [new Map(Object.entries(layouts)), [] as LevelBuilt[]];
    const last = (): LevelReceipt | null => {
        const newest = builds.at(-1);
        return newest ? { id: `checkreceipt${String(builds.length).padStart(4, '0')}`, enginePath: newest.enginePath, measured: newest.measured } : null;
    };
    return {
        layouts: held,
        builds,
        read: async (id) => {
            const layout = held.get(id);
            return layout ? { layout, sha256: sha256Of(layoutText(layout)), folder: folder as ProjectPath, last: last() } : null;
        },
        isBuilt: async (file) => last()?.enginePath === file,
        built: (one) => void builds.push(one),
    };
}
