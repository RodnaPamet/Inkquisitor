/**
 * Where the cards of "Add everything one step away" go (12.6): the free places nearest the card they came from, on a grid
 * round it, ring after ring, so nothing lands on a card the author has placed and nothing has to be searched for off the
 * screen. The author then moves them, or presses Arrange.
 *
 * Pure: cards in, corners out, the same for the same map. The work is counted (`RINGS_MAX`), never open-ended: on a map
 * where every place in reach is taken, the rest go one under another below everything.
 */
import { NODE_DEFAULT_H, NODE_DEFAULT_W } from './limits';

export interface PlacedBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** The space between two places. */
const GAP_X = 120;
const GAP_Y = 72;
/** Rings looked through round the card: 49 by 49 places. */
const RINGS_MAX = 24;

const overlaps = (a: PlacedBox, b: PlacedBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The corners of `count` new cards round `from`; `taken` are the cards already there (`from` may be among them). */
export function placesAround(from: PlacedBox, taken: readonly PlacedBox[], count: number): Array<{ x: number; y: number }> {
    const w = NODE_DEFAULT_W;
    const h = NODE_DEFAULT_H;
    const stepX = Math.max(from.w, w) + GAP_X;
    const stepY = Math.max(from.h, h) + GAP_Y;
    const all = [from, ...taken];
    const out: Array<{ x: number; y: number }> = [];
    for (let ring = 1; ring <= RINGS_MAX && out.length < count; ring++) {
        for (let row = -ring; row <= ring && out.length < count; row++) {
            // Inside the ring's first and last row only its two ends are new.
            const step = Math.abs(row) === ring ? 1 : 2 * ring;
            for (let col = -ring; col <= ring && out.length < count; col += step) {
                const at = { x: Math.round(from.x + col * stepX), y: Math.round(from.y + row * stepY), w, h };
                if (!all.some((b) => overlaps(at, b))) out.push({ x: at.x, y: at.y });
            }
        }
    }
    let below = Math.max(...all.map((b) => b.y + b.h)) + GAP_Y;
    while (out.length < count) {
        out.push({ x: Math.round(from.x), y: Math.round(below) });
        below += h + GAP_Y;
    }
    return out;
}
