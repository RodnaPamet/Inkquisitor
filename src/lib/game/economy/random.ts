/**
 * THE ECONOMY'S OWN CHANCE (12.7): mulberry32, a public-domain generator of 32 bits, over a list of states so that every
 * run keeps its own. Whole numbers alone, so the same seed gives the same throws on every machine.
 */
export function nextUint32(states: Uint32Array, run: number): number {
    states[run] = states[run]! + 0x6d2b79f5;
    let t = states[run]!;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
}

/** A throw against a chance in tenths of a percent: 0 never, 1,000 always. */
export function comesUp(states: Uint32Array, run: number, tenths: number): boolean {
    return Math.floor((nextUint32(states, run) * 1000) / 2 ** 32) < tenths;
}
