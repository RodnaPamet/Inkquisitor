/**
 * The two walks (12.7): the same answer as the logic engine's on every node of 500 small seeded games, and work that grows
 * in step with the game, whatever its depth. The engine is the oracle here and nothing else: on a request it would stop
 * after 25 rounds, and a line of 27 rooms would read "unknown".
 */
import { structureGraph } from '@/lib/game/structure/graph';
import { pathTo, walk, walkFindings } from '@/lib/game/structure/walk';
import { compile, evaluate, type BodyItem, type Program } from '@/lib/tensor-logic';
import { rng } from '../../../helpers/random-graph';
import { ENDING, gameOf, START, type EntrySpec, type LinkSpec } from '../../../helpers/structure-games';

const atom = (rel: string, ...args: string[]): BodyItem & { kind: 'ATOM' } => ({ kind: 'ATOM', rel, args: args.map((v) => ({ var: v })) });
const not = (rel: string, v: string): BodyItem => ({ kind: 'NOT', items: [atom(rel, v)] });
const ORACLE: Program = {
    version: 1,
    inputs: [
        ...['Place', 'Start', 'Ending'].map((name) => ({ name, columns: ['place'], kind: 'CLOSED' as const })),
        ...['Way', 'Back'].map((name) => ({ name, columns: ['place', 'place'], kind: 'CLOSED' as const })),
    ],
    rules: [
        { head: { rel: 'Reached', args: ['p'] }, body: [atom('Start', 'p')] },
        { head: { rel: 'Reached', args: ['p'] }, body: [atom('Start', 's'), { kind: 'CLOSURE', rel: 'Way', from: 's', to: 'p' }] },
        { head: { rel: 'CanEnd', args: ['p'] }, body: [atom('Ending', 'p')] },
        { head: { rel: 'CanEnd', args: ['p'] }, body: [atom('Ending', 'e'), { kind: 'CLOSURE', rel: 'Back', from: 'e', to: 'p' }] },
        { head: { rel: 'WayOut', args: ['p'] }, body: [atom('Way', 'p', 'q')] },
        { head: { rel: 'Unreachable', args: ['p'] }, body: [atom('Place', 'p'), not('Reached', 'p')] },
        { head: { rel: 'DeadEnd', args: ['p'] }, body: [atom('Reached', 'p'), not('WayOut', 'p'), not('Ending', 'p')] },
        { head: { rel: 'Trap', args: ['p'] }, body: [atom('Reached', 'p'), atom('WayOut', 'p'), not('CanEnd', 'p')] },
    ],
};

it('agrees with the logic engine on every place of 500 seeded games of at most 20 places', () => {
    const compiled = compile(ORACLE);
    if (!compiled.ok) throw new Error(JSON.stringify(compiled));
    const seen = { unreachable: 0, deadEnds: 0, traps: 0 };
    for (let seed = 1; seed <= 500; seed += 1) {
        const next = rng(seed);
        const n = 1 + Math.floor(next() * 20);
        const entries: EntrySpec[] = Array.from({ length: n }, (_, i) => {
            const role = next();
            return [`p${i}`, 'LEVEL', role < 0.15 ? START : role < 0.3 ? ENDING : {}];
        });
        const density = next() * 0.2;
        const links: LinkSpec[] = [];
        for (let a = 0; a < n; a += 1) for (let b = 0; b < n; b += 1) if (a !== b && next() < density) links.push([`p${a}`, 'leads_to', `p${b}`]);
        const { places } = structureGraph(gameOf(entries, links));
        const walks = walk(places);
        const mine = walkFindings(places, walks);
        const ids = (list: readonly number[]) => list.map((i) => places.places[i]!).sort();

        const e = evaluate(compiled.program, {
            relations: {
                Place: { tuples: places.places.map((p) => [p]) },
                Start: { tuples: ids(places.starts).map((p) => [p]) },
                Ending: { tuples: ids(places.endings).map((p) => [p]) },
                Way: { tuples: links.map(([a, , b]) => [a, b]) },
                Back: { tuples: links.map(([a, , b]) => [b, a]) },
            },
        });
        expect(e.truncated).toBe(false);
        const theirs = (head: string) => e.heads.find((h) => h.name === head)!.tuples.map((t) => t.keys[0]!).sort();
        expect({ seed, unreachable: ids(mine.unreachable), deadEnds: ids(mine.deadEnds), traps: ids(mine.traps) }).toEqual({ seed, unreachable: theirs('Unreachable'), deadEnds: theirs('DeadEnd'), traps: theirs('Trap') });
        for (const k of ['unreachable', 'deadEnds', 'traps'] as const) seen[k] += mine[k].length;

        // The path shown for a reached place is one the player could take, from a start.
        const ways = new Set(links.map(([a, , b]) => `${a}>${b}`));
        for (let i = 0; i < n; i += 1) {
            const path = pathTo(walks, i).map((p) => places.places[p]!);
            if (walks.reachedFrom[i] === -1) expect(path).toEqual([]);
            else expect([places.starts.map((s) => places.places[s]).includes(path[0]!), path.at(-1), path.slice(1).every((p, at) => ways.has(`${path[at]}>${p}`))]).toEqual([true, `p${i}`, true]);
        }
    }
    // Not one of the three was only ever absent.
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(100);
});

it('walks a line of 100,000 places, looking at each way twice and no more', () => {
    const line = (n: number) => {
        const places = Array.from({ length: n }, (_, i) => `p${i}`);
        const near = (step: number) => places.map((_, i) => (i + step >= 0 && i + step < n ? [i + step] : []));
        return { places, out: near(1), in: near(-1), starts: [0], endings: [n - 1] };
    };
    const steps = [1_000, 10_000, 100_000].map((n) => {
        const graph = line(n);
        const walks = walk(graph);
        expect(walkFindings(graph, walks)).toEqual({ unreachable: [], deadEnds: [], traps: [] });
        expect(pathTo(walks, n - 1)).toHaveLength(n);
        return walks.steps;
    });
    expect(steps).toEqual([2 * 999, 2 * 9_999, 2 * 99_999]);
});
