/**
 * A benchmark call as the deep check's prompt shows it (`continuityBlocks`): what the detection evaluation sends and
 * what `real-cost.ts` prices, so the two are one request. Pure.
 */
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { continuityBlocks, type CheckedFactLine } from '../../prompt';
import type { SelectionFact } from './cases';

/** Every statement begins with its subject's name (the case builders' shape): the name the production line carries. */
export const subjectNameOf = (f: SelectionFact): string => f.statement.split(' ')[0];

export function callLines(facts: readonly SelectionFact[]): CheckedFactLine[] {
    return facts.map((f) => ({ predicate: f.predicate, subjectName: subjectNameOf(f), statement: f.statement, storyTimeFrom: f.storyTimeFrom, storyTimeTo: f.storyTimeTo, at: f.at ?? null }));
}

/** The call's data blocks, with the story order of the elements its facts are placed at (as production names them). */
export function callBlocks(facts: readonly SelectionFact[]): AuthorDataBlock[] {
    const orders = new Map<string, Map<number, string>>();
    for (const { at } of facts) {
        if (!at) continue;
        const named = orders.get(at.order) ?? new Map<number, string>();
        orders.set(at.order, named.set(at.position, at.element));
    }
    return continuityBlocks({
        facts: callLines(facts),
        orders: [...orders].map(([order, named]) => ({ order, names: [...named].sort(([a], [b]) => a - b).map(([position, name]) => `${name} (position ${position})`) })),
    });
}
