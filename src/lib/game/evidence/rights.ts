/**
 * WHICH ACT IS ALLOWED ON WHICH GAME (Phase 17.1; D81, Q30): ONE typed constant, `RIGHTS_MATRIX[basis][act]`, five
 * bases by nine acts, 45 cells, each a state and where it comes from. The cells are section 3 of
 * `docs/game/research/re-rights-lanes-settlement.md`, with one change: the research has ALLOW in the public-domain
 * column; here every act there but playing and the protected one is OWNER, screen capture included, because D81 opens
 * files of the author's own games only.
 *
 *   ALLOW    may be done once Phase 17 is released
 *   OWNER    refused until the owner widens D81
 *   COUNSEL  refused until counsel signs off that cell
 *   REFUSE   always refused; there is no switch
 *
 * A CELL'S STATE IS THIS CONSTANT AND NOTHING ELSE: never a variable, a setting, or a file on the author's disk. An
 * installed application has no git history and no `docs/` folder, so it could not read a sign-off if it wanted to.
 * Opening a COUNSEL cell is therefore a reviewed code change to this file, and `tests/unit/game/study-rights.test.ts`
 * refuses that change unless `docs/launch-reviews/game-study-review.md`, read as committed, holds counsel's sign-off
 * for that cell and nothing counsel reviewed has changed since (`src/lib/launch/study-rights.ts`). The same test holds
 * all 45 cells to a table written out in it.
 *
 * THE RULES THAT STAND ABOVE THE TABLE, and the one function every act calls, are `acts.ts`. This module imports
 * nothing and is client-safe. It never says that something is allowed by law: it says what this product does.
 */

/** On what ground the author studies the game. No "other", and no free text that unlocks anything. */
export const STUDY_BASES = ['OWN_WORK', 'WRITTEN_PERMISSION', 'OPEN_SOURCE', 'PUBLIC_DOMAIN', 'OBSERVE_ONLY'] as const;
export type StudyBasis = (typeof STUDY_BASES)[number];

/** What may be done to a game being studied. */
export const STUDY_ACTS = ['PLAY_NOTES', 'SCREEN_CAPTURE', 'PLAIN_FILES', 'MOD_KIT_DATA', 'CONTAINER_DATA', 'METADATA_NAMES', 'DECOMPILED_CODE', 'SAVE_FILES', 'PROTECTED_CONTENT'] as const;
export type StudyAct = (typeof STUDY_ACTS)[number];

/** From the mildest to the strictest: for a mixed target the strictest cell wins. */
export const CELL_STATES = ['ALLOW', 'OWNER', 'COUNSEL', 'REFUSE'] as const;
export type CellState = (typeof CELL_STATES)[number];

/**
 * Where a cell comes from: a footnote of the settlement's section 3 (`a` to `j`), the plain row of the author's own
 * game (`own`), the owner's decision that keeps tools to the author's own games (`D81`), or the question that would
 * open a permitted or an open-source game (`Q30`).
 */
export const CELL_SOURCES = ['a', 'b', 'c', 'd', 'g', 'h', 'i', 'j', 'own', 'D81', 'Q30'] as const;
export type CellSource = (typeof CELL_SOURCES)[number];

export interface RightsCell {
    readonly state: CellState;
    readonly source: CellSource;
}

const cell = (state: CellState, source: CellSource): RightsCell => Object.freeze({ state, source });
/** Playing and writing notes: allowed on every ground. */
const PLAY = cell('ALLOW', 'a');
/** Anything encrypted or protected: refused on every ground, the author's own game included. The app has no field for a key. */
const PROTECTED = cell('REFUSE', 'j');
/** A permitted or an open-source game: the law looks workable, and D81 as written does not open it (Q30). */
const AWAITS_Q30 = cell('OWNER', 'Q30');
/** The public domain: the research allows it, and D81 opens files of the author's own games only. */
const AWAITS_D81 = cell('OWNER', 'D81');
const OWN = cell('ALLOW', 'own');

const row = (others: RightsCell, over: Partial<Record<StudyAct, RightsCell>> = {}): Readonly<Record<StudyAct, RightsCell>> =>
    Object.freeze({
        PLAY_NOTES: PLAY,
        SCREEN_CAPTURE: others,
        PLAIN_FILES: others,
        MOD_KIT_DATA: others,
        CONTAINER_DATA: others,
        METADATA_NAMES: others,
        DECOMPILED_CODE: others,
        SAVE_FILES: others,
        PROTECTED_CONTENT: PROTECTED,
        ...over,
    });

export const RIGHTS_MATRIX: Readonly<Record<StudyBasis, Readonly<Record<StudyAct, RightsCell>>>> = Object.freeze({
    OWN_WORK: row(OWN, { DECOMPILED_CODE: cell('ALLOW', 'h') }),
    WRITTEN_PERMISSION: row(AWAITS_Q30),
    OPEN_SOURCE: row(AWAITS_Q30),
    PUBLIC_DOMAIN: row(AWAITS_D81),
    // A game someone else sells.
    OBSERVE_ONLY: row(cell('COUNSEL', 'c'), {
        SCREEN_CAPTURE: cell('COUNSEL', 'b'),
        MOD_KIT_DATA: cell('COUNSEL', 'd'),
        METADATA_NAMES: cell('REFUSE', 'g'),
        DECOMPILED_CODE: cell('REFUSE', 'g'),
        SAVE_FILES: cell('COUNSEL', 'i'),
    }),
});

/** A cell by its two names, as the sign-off table of counsel's brief writes it: `OBSERVE_ONLY / PLAIN_FILES`. */
export const cellName = (basis: StudyBasis, act: StudyAct): string => `${basis} / ${act}`;

/** The strictest of several states (rule 1: a game that mixes grounds). */
export function strictest(states: readonly CellState[]): CellState {
    return states.reduce<CellState>((worst, s) => (CELL_STATES.indexOf(s) > CELL_STATES.indexOf(worst) ? s : worst), 'ALLOW');
}
