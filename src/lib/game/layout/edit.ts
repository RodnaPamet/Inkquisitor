/**
 * WHAT AN AUTHOR DOES TO A LAYOUT (Phase 14.3), as plain changes to its rows. Each answers a new one and leaves the old alone.
 * Nothing here works out a place: the save does. Pure and client-safe.
 */
import { MODEL_BESIDE_M, MODEL_WIDTH_OF_HEIGHT, PIECE_SIDE_MIN_M } from './limits';
import { newLayoutId, type LayoutPart, type LayoutPiece, type LayoutPlace } from './schema';
import { POSITION_DECIMALS, ROTATION_DECIMALS, roundTo, SCALE_DECIMALS } from '@/lib/game/transform';

type Body = Pick<LayoutPart, 'pieces' | 'markers' | 'rules'>;
export type PinDecision = 'ACCEPT' | 'REJECT';

/**
 * One place somebody gave a thing by hand, decided. Accepted, it is the author's pin, with the scale the thing had: a tool's
 * read-back tells where a thing is and not how large it was made. Null when nothing is proposed for it.
 */
export function decideProposedPin<T extends Body>(layout: T, id: string, decision: PinDecision): T | null {
    let decided = false;
    const row = <R extends LayoutPiece | LayoutPart['markers'][number]>(t: R): R => {
        if (t.id !== id || !t.proposedPin) return t;
        decided = true;
        const { position, rotation } = t.proposedPin;
        return { ...t, proposedPin: null, ...(decision === 'ACCEPT' ? { pin: { position, rotation, scale: t.pin?.scale ?? [1, 1, 1] } } : {}) };
    };
    const next = { ...layout, pieces: layout.pieces.map(row), markers: layout.markers.map(row) };
    return decided ? next : null;
}

/** "Put its model here": a piece of the asset, as high as its entry says, asked to stand beside the marker. */
export function withModelBeside<T extends Body>(layout: T, markerId: string, asset: { assetId: string; heightMetres: number }, random: (bytes: Uint8Array) => Uint8Array): T {
    const across = Math.max(PIECE_SIDE_MIN_M, Math.round(asset.heightMetres * MODEL_WIDTH_OF_HEIGHT * 100) / 100);
    const piece: LayoutPiece = { id: newLayoutId(random), what: { assetId: asset.assetId }, size: [across, asset.heightMetres, across], pin: null, solved: null, proposedPin: null };
    return { ...layout, pieces: [...layout.pieces, piece], rules: [...layout.rules, { id: newLayoutId(random), rule: 'NEXT_TO', a: piece.id, b: markerId, value: MODEL_BESIDE_M, must: true }] };
}

/** A thing taken out, and every rule about it. */
export function withoutThing<T extends Body>(layout: T, id: string): T {
    return { ...layout, pieces: layout.pieces.filter((p) => p.id !== id), markers: layout.markers.filter((m) => m.id !== id), rules: layout.rules.filter((r) => r.a !== id && r.b !== id) };
}

const tidyPlace = (p: LayoutPlace): LayoutPlace => ({
    position: p.position.map((n) => roundTo(n, POSITION_DECIMALS)),
    rotation: p.rotation.map((n) => roundTo(n, ROTATION_DECIMALS)),
    scale: p.scale.map((n) => Math.max(0.000001, roundTo(n, SCALE_DECIMALS))),
});

/** The author's figures as the file holds them: a tenth of a millimetre, six decimals of a turn. Before they are hashed. */
export function tidied<T extends Body>(layout: T): T {
    const pin = <R extends { pin: LayoutPlace | null }>(t: R): R => ({ ...t, pin: t.pin && tidyPlace(t.pin) });
    return {
        ...layout,
        pieces: layout.pieces.map((p) => ({ ...pin(p), size: p.size.map((n) => Math.max(0.0001, roundTo(n, POSITION_DECIMALS))) })),
        markers: layout.markers.map((m) => ({ ...pin(m), radius: roundTo(m.radius, POSITION_DECIMALS) })),
        rules: layout.rules.map((r) => ({ ...r, value: r.value === null ? null : roundTo(r.value, POSITION_DECIMALS) })),
    };
}
