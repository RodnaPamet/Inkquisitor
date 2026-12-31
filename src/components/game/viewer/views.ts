/**
 * WHERE THE VIEWER LOOKS FROM (Phase 14.5), as plain numbers: no three.js here, so that a test can hold them to places that
 * were worked out by hand. In our own frame (`lib/game/transform.ts`): +Y is up, +Z is the model's front, +X its own left.
 */
import type { PreviewBounds } from '@/lib/game/asset/preview-list';

export type Point = readonly [number, number, number];
/** Where the eye is about what it looks at: how far round from the front towards the model's left, how far down from straight above, how far off. */
export interface Eye {
    readonly round: number;
    readonly down: number;
    readonly away: number;
}

export const VIEWS = ['front', 'side', 'back', 'top'] as const;
export type View = (typeof VIEWS)[number];
const LEVEL = Math.PI / 2;
/** Not quite straight above: there is no "round" there, and the picture would not know which way up it is. */
const STRAIGHT = 1e-4;
const FROM: Readonly<Record<View, Omit<Eye, 'away'>>> = {
    front: { round: 0, down: LEVEL },
    side: { round: Math.PI / 2, down: LEVEL },
    back: { round: Math.PI, down: LEVEL },
    top: { round: 0, down: STRAIGHT },
};
/** What it opens on: from the front, a little to its left and a little above. */
const FIRST = { round: Math.PI / 5, down: 1.15 };

/** How high a picture reaches, in degrees. */
export const FIELD = 35;
/** One press of a button. */
export const TURN = Math.PI / 12;
export const STEP = 1.25;

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));

export const middleOf = ({ low, high }: PreviewBounds): Point => [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2];
/** Half the way from one corner to the other; never nothing, for a single flat triangle. */
export const reachOf = ({ low, high }: PreviewBounds): number => Math.max(1e-3, Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2);
export const together = (all: readonly PreviewBounds[]): PreviewBounds => ({
    low: [0, 1, 2].map((k) => Math.min(...all.map((b) => b.low[k]!))) as [number, number, number],
    high: [0, 1, 2].map((k) => Math.max(...all.map((b) => b.high[k]!))) as [number, number, number],
});

/** Far enough off that all of it is in the picture, from any side, with a little room round it. `aspect`: the picture's width to its height. */
export function awayFor(reach: number, aspect: number): number {
    const high = (FIELD * Math.PI) / 360;
    const wide = Math.atan(Math.tan(high) * aspect);
    return (reach / Math.sin(Math.min(high, wide))) * 1.15;
}
export const eyeFor = (view: View | null, away: number): Eye => ({ ...(view === null ? FIRST : FROM[view]), away });

/** As if the model were turned by hand: `left` moves its near side to the left, `up` moves it up. */
export const turned = (eye: Eye, left: number, up: number): Eye => ({ ...eye, round: eye.round + left, down: clamp(eye.down + up, STRAIGHT, Math.PI - STRAIGHT) });
export const nearer = (eye: Eye, by: number, reach: number): Eye => ({ ...eye, away: clamp(eye.away / by, nearest(reach), farthest(reach)) });
export const nearest = (reach: number): number => reach * 0.1;
/** Far enough to see the figure beside a coin as well. */
export const farthest = (reach: number): number => Math.max(reach * 40, 12);

export function placeOf({ round, down, away }: Eye, [x, y, z]: Point): Point {
    return [x + away * Math.sin(down) * Math.sin(round), y + away * Math.cos(down), z + away * Math.sin(down) * Math.cos(round)];
}
export function eyeAt(place: Point, middle: Point): Eye {
    const [x, y, z] = [0, 1, 2].map((k) => place[k]! - middle[k]!) as [number, number, number];
    const away = Math.hypot(x, y, z);
    return { round: Math.atan2(x, z), down: away > 0 ? Math.acos(clamp(y / away, -1, 1)) : LEVEL, away };
}
