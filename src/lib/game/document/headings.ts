/**
 * THE WORDS OF A GAME'S DESIGN DOCUMENT (12.9, D74) that are ours: the headings of its sections and the few labels round
 * the author's own text. In one file, so counsel reviews them apart from the launch's (`GAME_REVIEWED_PATHS`). No logic
 * lives here, and no sentence beyond a label: everything else in the document is the author's, or a template's label.
 *
 * Plain words for what a section holds; none is a published framework's term.
 */
export const DOCUMENT_SECTION_IDS = [
    'WHAT_IT_IS',
    'LOOP',
    'SYSTEMS',
    'COUNTED',
    'ABILITIES_ITEMS',
    'ENEMIES',
    'PLACES',
    'ENCOUNTERS_QUESTS',
    'WORLD',
    'LOOK_SOUND',
    'TO_MAKE',
    'LIMITS',
    'STILL_OPEN',
] as const;
export type DocumentSectionId = (typeof DOCUMENT_SECTION_IDS)[number];

export const DOCUMENT_WORDS = {
    /** Under the game's title. */
    subtitle: 'Game design document',
    headings: {
        WHAT_IT_IS: 'What this game is',
        LOOP: 'What the player does again and again',
        SYSTEMS: 'Systems and rules',
        COUNTED: 'What is counted',
        ABILITIES_ITEMS: 'Abilities and items',
        ENEMIES: 'Enemies',
        PLACES: 'Places and the ways through',
        ENCOUNTERS_QUESTS: 'Encounters and quests',
        WORLD: 'The world and its people',
        LOOK_SOUND: 'How it looks and sounds',
        TO_MAKE: 'What must be made',
        LIMITS: 'Limits',
        STILL_OPEN: 'Still open',
    } satisfies Record<DocumentSectionId, string>,
    /** What a section with nothing in it says, in every form of the document. */
    notWritten: 'Not written yet',
    version: (n: number) => `version ${n}`,
    statuses: { DRAFT: 'Draft', IN_PROGRESS: 'In progress', SETTLED: 'Settled' },
    links: 'Links',
    /** A scale's figure, and what its two ends mean. */
    scale: (value: number, low: string, high: string) => `${value} of 5 (${low} to ${high})`,
    /** Under "Still open": the labels before what an entry lacks. */
    open: {
        emptyFields: 'Not written',
        notDecided: 'Not decided: how the things that open it combine',
        broken: 'Needs something that was deleted',
    },
    /** An entry of the author's own kind with no label of its own. */
    ownKind: 'Other',
} as const;
