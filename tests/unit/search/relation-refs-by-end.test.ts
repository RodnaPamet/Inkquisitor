/**
 * Word search groups a book's relation notes and fields by the element at each end (`relationRefsByEnd`), and that
 * grouping is LINEAR in the relations (#55 item 3). It used to copy an end's whole list for every relation added, so
 * an element with n relations cost about n²/2 element copies. The work is COUNTED, never timed: every array element
 * visited through the iteration protocol (a spread, `for…of`, a Set built from an array) is counted while the grouping
 * runs, and held to a small multiple of the relations.
 */
import { relationRefsByEnd } from '@/app-layer/usecases/book-search';

/** Every `next()` of an array iterator during `fn`: the elements visited by spreads, `for…of` and the like. */
function arrayElementsVisited(fn: () => void): number {
    const original = Array.prototype[Symbol.iterator];
    let visited = 0;
    // Restored in `finally`: the count is the test.
    Array.prototype[Symbol.iterator] = function counted(this: unknown[]) {
        const it = original.call(this);
        return {
            next() {
                visited += 1;
                return it.next();
            },
            [Symbol.iterator]() {
                return this;
            },
        } as ReturnType<typeof original>;
    };
    try {
        fn();
    } finally {
        Array.prototype[Symbol.iterator] = original;
    }
    return visited;
}

const ref = (i: number, from: string, to: string) => ({ ref: `note:r${i}`, fromElementId: from, toElementId: to });

describe('relationRefsByEnd', () => {
    it('lists a relation under each searched end, a self relation once, an unsearched end under neither, in order', () => {
        const refs = [ref(1, 'a', 'b'), ref(2, 'a', 'a'), ref(3, 'b', 'x'), ref(4, 'x', 'y'), ref(5, 'b', 'a')];
        const byEnd = relationRefsByEnd(refs, new Map([['a', 'A'], ['b', 'B']]));
        expect([...byEnd.keys()].sort()).toEqual(['a', 'b']);
        expect(byEnd.get('a')!.map((r) => r.ref)).toEqual(['note:r1', 'note:r2', 'note:r5']);
        expect(byEnd.get('b')!.map((r) => r.ref)).toEqual(['note:r1', 'note:r3', 'note:r5']);
    });

    it('does work linear in the relations: one hub element with a few thousand relations is not their square', () => {
        const workFor = (n: number) => {
            const searched = new Map<string, string>([['hub', 'Hub']]);
            const refs = Array.from({ length: n }, (_, i) => {
                searched.set(`e${i}`, `E${i}`);
                return ref(i, 'hub', `e${i}`);
            });
            let byEnd: Map<string, unknown[]> = new Map();
            const visited = arrayElementsVisited(() => {
                byEnd = relationRefsByEnd(refs, searched);
            });
            expect(byEnd.get('hub')).toHaveLength(n);
            return visited;
        };
        const small = workFor(1_500);
        const large = workFor(3_000);
        // A bounded number of visits per relation, and twice the relations is twice the work (never four times).
        expect(large).toBeLessThanOrEqual(4 * 3_000);
        expect(large / small).toBeLessThanOrEqual(2.1);
    });
});
