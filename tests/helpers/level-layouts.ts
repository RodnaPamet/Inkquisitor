/** A layout file with one of everything, for the suites that ask about its shape (14.3). */
import { LAYOUT_FORMAT, LAYOUT_FORMAT_VERSION, type LevelLayout } from '@/lib/game/layout/schema';
import { LAYOUT_SOLVER_VERSION, solveLayout } from '@/lib/game/layout/solve';
import { OUR_FRAME } from '@/lib/game/transform';
import { marker, piece, placed, roomPieces, rule } from './random-layouts';

export const LEVEL = 'cklevl0000000000000000001';

export function fullLayout(): LevelLayout {
    const part = {
        pieces: [
            ...roomPieces(18, 12, 4),
            piece('oiljar001', [0.6, 1, 0.6], { what: { shape: 'CYLINDER' }, proposedPin: { position: [2, 0, 3], rotation: [0, 0, 0, 1], receiptId: 'ckrcpt0000000000000000001' } }),
            piece('lamp00001', [0.5, 2, 0.5], { what: { assetId: 'ckasst0000000000000000001' }, pin: placed(4, 0, 4, 90) }),
        ],
        markers: [marker('door00001', 'EXIT', { elementId: 'cklevl0000000000000000002', relationId: 'ckrel00000000000000000001' }), marker('start0001', 'PLAYER_START', { radius: 1 })],
        rules: [rule('rule00001', 'NEAR', 'oiljar001', 'door00001', 3), rule('rule00002', 'REACHABLE_FROM', 'door00001', 'start0001', null, false)],
        seed: 7,
    };
    const { pieces, markers, state, unmet } = solveLayout(part);
    return {
        format: LAYOUT_FORMAT,
        formatVersion: LAYOUT_FORMAT_VERSION,
        bookId: 'ckbook0000000000000000001',
        levelId: LEVEL,
        layoutNumber: 2,
        specSha256: 'a'.repeat(64),
        frame: OUR_FRAME,
        pieces,
        markers,
        rules: part.rules,
        solver: { version: LAYOUT_SOLVER_VERSION, seed: 7, inputSha256: 'b'.repeat(64), state, unmet },
    };
}
