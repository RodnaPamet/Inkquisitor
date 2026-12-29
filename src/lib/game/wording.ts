/**
 * The game wording code gives (12.3, D74): plain words, in one file, so counsel reviews it apart from the launch's
 * (`GAME_REVIEWED_PATHS`). No logic lives here.
 */

/** The words a condition's sentence is made of (`conditionSentence`, src/lib/bible/condition.ts). */
export const CONDITION_WORDS = {
    /** An atom whose entry was deleted. Never read as met. */
    gone: 'something that was deleted',
    has: (name: string, atLeast: number) => (atLeast > 1 ? `${name} (at least ${atLeast})` : name),
    done: (name: string) => `${name} finished`,
    reached: (name: string) => `${name} reached`,
    and: 'and',
    or: 'or',
    /** Before a group of two, and of more, inside another group. */
    bothOf: 'both',
    allOf: 'all of',
    eitherOf: 'either',
    anyOf: 'any of',
} as const;
