/**
 * Which kinds of entry a condition's atom may name (12.3, D74), as plain strings: the game kinds join the `BibleKind`
 * list with their templates (12.4), and a condition is judged the same before and after.
 *
 *   HAS      the player has it: an item, an ability or a resource
 *   DONE     the player finished it: a quest
 *   REACHED  the player got there: a level
 *
 * `COUNTED_KINDS` are the ones a player may hold several of, so only those take `atLeast` above 1.
 */
export const CONDITION_ATOM_KINDS: Readonly<Record<'HAS' | 'DONE' | 'REACHED', readonly string[]>> = Object.freeze({
    HAS: ['ITEM', 'ABILITY', 'RESOURCE'],
    DONE: ['QUEST'],
    REACHED: ['LEVEL'],
});

export const COUNTED_KINDS: readonly string[] = ['ITEM', 'RESOURCE'];
