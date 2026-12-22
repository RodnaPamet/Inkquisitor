/**
 * A purge's sweep round a ring of due ids from its cursor (A-65). The workspace and manuscript purges took a fixed
 * number of rows a day, oldest first, with no cursor: deletions due faster than that cap piled up for good, and rows
 * that failed every day kept the head of the list and every slot. A run now reaches EVERY row due, at most once each,
 * starting after the cursor and wrapping once, a page at a time, until its budget runs out; then the cursor names the
 * last row reached and the next run starts after it. Pure (the reads are stubs over a list).
 */
import { sweepRing, type RingBound } from '@/app-layer/repositories/job-cursor.repository';

const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

/** A ring over `due` (ids in order): what is still due, the rows a run reached in order, and the cursor it saved. */
function ring(due: string[], options: { fails?: ReadonlySet<string>; budget?: number } = {}) {
    const state = { due: [...due], reached: [] as string[], saved: [] as string[], reads: 0 };
    const read = async (bound: RingBound, take: number) => {
        state.reads++;
        return state.due.filter((id) => id > bound.after && (bound.upTo === undefined || id <= bound.upTo)).slice(0, take).map((id) => ({ id }));
    };
    const run = async (cursor: string, page: number) => {
        let handled = 0;
        return sweepRing({
            cursor,
            page,
            read,
            handle: async (row) => {
                handled++;
                state.reached.push(row.id);
                // A failing row stays due; every other is purged.
                if (!options.fails?.has(row.id)) state.due = state.due.filter((id) => id !== row.id);
            },
            save: async (c) => void state.saved.push(c),
            inBudget: () => options.budget === undefined || handled < options.budget,
        });
    };
    return { state, run };
}

it('reaches every due row in one run, however many pages, starting after the cursor and wrapping once', async () => {
    const r = ring(ids);
    expect(await r.run('e', 2)).toEqual({ reached: 10, more: false });
    expect(r.state.reached).toEqual(['f', 'g', 'h', 'i', 'j', 'a', 'b', 'c', 'd', 'e']);
    expect(r.state.due).toEqual([]);
    expect(r.state.saved.at(-1)).toBe('e');
});

it('with no cursor, reads from the start and never wraps', async () => {
    const r = ring(ids);
    expect(await r.run('', 3)).toEqual({ reached: 10, more: false });
    expect(r.state.reached).toEqual(ids);
});

it('a row that fails is tried once a run and passed: it holds no slot of the rows behind it', async () => {
    const fails = new Set(['a', 'b', 'c']);
    const r = ring(ids, { fails });
    expect(await r.run('', 2)).toEqual({ reached: 10, more: false });
    expect(r.state.reached).toEqual(ids);
    expect(r.state.due).toEqual(['a', 'b', 'c']);
    // The next run tries them once more, and stops.
    r.state.reached = [];
    expect(await r.run(r.state.saved.at(-1)!, 2)).toEqual({ reached: 3, more: false });
    expect(r.state.reached).toEqual(['a', 'b', 'c']);
});

it('a run its budget cuts short saves the last row it reached, says more is due, and the next run continues there', async () => {
    const r = ring(ids, { budget: 4 });
    expect(await r.run('', 3)).toEqual({ reached: 4, more: true });
    expect(r.state.reached).toEqual(['a', 'b', 'c', 'd']);
    expect(r.state.saved.at(-1)).toBe('d');
    const next = await r.run('d', 3);
    expect(next).toEqual({ reached: 4, more: true });
    expect(r.state.reached).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(await r.run(r.state.saved.at(-1)!, 3)).toEqual({ reached: 2, more: false });
    expect(r.state.due).toEqual([]);
});

it('a budget that ends exactly at the end of the due rows says nothing more is due', async () => {
    const r = ring(['b', 'd', 'f'], { budget: 3 });
    expect(await r.run('c', 3)).toEqual({ reached: 3, more: false });
    expect(r.state.reached).toEqual(['d', 'f', 'b']);
});

it('nothing due is nothing reached, nothing saved', async () => {
    const r = ring([]);
    expect(await r.run('e', 5)).toEqual({ reached: 0, more: false });
    expect(r.state.saved).toEqual([]);
});
