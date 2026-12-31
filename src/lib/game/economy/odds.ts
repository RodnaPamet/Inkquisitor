/**
 * THE EXACT CHANCE OF A REWARD (12.7), worked out and never played: the chance of missing it every time is the chance of
 * missing it once, multiplied by itself for each try. In whole numbers of any length, so no digit is lost, and rounded
 * down, so what is not certain never reads as a hundred in a hundred.
 */
export function chanceWithin(tenths: number, tries: number): number {
    const once = BigInt(1000 - tenths);
    const thousand = BigInt(1000);
    let missed = BigInt(1);
    let all = BigInt(1);
    for (let i = 0; i < tries; i += 1) {
        missed *= once;
        all *= thousand;
    }
    return Number(((all - missed) * thousand) / all);
}
