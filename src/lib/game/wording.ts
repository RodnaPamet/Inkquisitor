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

/** The words of a spec's readable copy (`game-spec.md`, 12.4), around the author's own. */
export const SPEC_WORDS = {
    title: 'Game spec',
    intro: 'A copy of the game spec for reading. A tool reads the JSON file, never this one.',
    draft: 'Draft format',
    format: 'Format version',
    language: 'Language',
    detail: 'Holds',
    details: { DATA_ONLY: 'Names, figures and the words players read', WITH_DESIGN_TEXT: 'Names, figures, the words players read and design notes' },
    fingerprint: 'SHA-256 of the JSON file',
    /** Under the tables: what the empty mark means. */
    empty: 'means not decided, or nothing written yet. It never means zero, and never means open.',
    /** A scale's figure, and what its two ends mean. */
    scale: (value: string, low: string, high: string) => `${value} of 5 (${low} to ${high})`,
    columns: { name: 'Name', key: 'Key', id: 'Id', status: 'Status', version: 'Version', tags: 'Engine tags', from: 'From', type: 'Link', to: 'To', holds: 'What it holds', kind: 'Kind' },
    statuses: { DRAFT: 'Draft', IN_PROGRESS: 'In progress', SETTLED: 'Settled' },
    links: 'Links',
    refs: 'Story entries the game points at',
    leftOut: 'Left out of this file',
    leftOutLines: {
        CUSTOM_ENTRY: 'Entries of your own kind',
        DESIGN_TEXT: 'Design notes',
        NOT_KNOWN: 'Entries and links this version does not know',
        RELATED_LINK: 'Links that only say “related to”',
        SUMMARY: 'Summaries',
        UNLINKED_STORY_ENTRY: 'Story entries no game entry points at',
        UNWRITABLE_TAG: 'Tags with no letter from a to z and no digit',
    },
} as const;
