/**
 * EVERY WORD OF OURS IN A GAME'S INK SOURCE (12.9, D75): the two blanks and the first line of `main.ink`. Counsel reviews
 * this file with the game's other wording (`GAME_REVIEWED_PATHS`).
 *
 * A blank says that something is to be written and where. It is never a line of the story: nothing is filled in. Pure and
 * client-safe.
 */

/** What an encounter with no script opens with. */
export const INK_BLANK_OPENING = '[to be written: what happens]';

/** What follows the author's choice number `n` (from 1). */
export function inkBlankAfterChoice(n: number): string {
    return `[to be written: after choice ${n}]`;
}

/** The comment `main.ink` opens with: where the file is from and how many blanks it holds. */
export function inkHeader(blanks: number): string {
    return `Ink source from Inkquisitor. The words are the author's own; blanks left to be written: ${blanks}.`;
}
