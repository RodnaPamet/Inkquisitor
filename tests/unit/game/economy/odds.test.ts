/** The exact chance of a reward within a number of tries (12.7): repeated multiplication in whole numbers, rounded down. */
import { chanceWithin } from '@/lib/game/economy/odds';

it('is what arithmetic says it is, to the tenth of a percent', () => {
    // One in ten: 0.1, then 1 - 0.9^5 = 0.40951, then 1 - 0.9^10 = 0.6513…
    expect([1, 5, 10].map((n) => chanceWithin(100, n))).toEqual([100, 409, 651]);
    // Half: 1 - 0.5^2, 1 - 0.5^3.
    expect([1, 2, 3].map((n) => chanceWithin(500, n))).toEqual([500, 750, 875]);
});

it('one try is the chance itself, whatever it is', () => {
    for (let tenths = 0; tenths <= 1000; tenths += 1) expect(chanceWithin(tenths, 1)).toBe(tenths);
});

it('never says never of what may come, nor always of what may not', () => {
    expect(chanceWithin(0, 100)).toBe(0);
    expect(chanceWithin(1000, 1)).toBe(1000);
    // 0.5^100 is a miss nobody will live to see, and still one.
    expect(chanceWithin(500, 100)).toBe(999);
    expect(chanceWithin(999, 100)).toBe(999);
});

it('never falls as the tries go up', () => {
    for (const tenths of [1, 7, 50, 333, 990]) {
        const line = Array.from({ length: 100 }, (_, i) => chanceWithin(tenths, i + 1));
        expect(line).toEqual([...line].sort((a, b) => a - b));
    }
});
