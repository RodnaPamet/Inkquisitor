/**
 * The names a game's four voices go by (12.5, D74): the heading of each persona pack under `packs/game/personas/`, and what
 * a session's page calls the voice that asked. Game wording, so it lives apart from the book's (`GAME_REVIEWED_PATHS`).
 * Client-safe.
 */
import type { GAME_PERSONA_KEYS } from './vocabulary';

export const GAME_PERSONA_DISPLAY_NAMES: Readonly<Record<(typeof GAME_PERSONA_KEYS)[number], string>> = {
    'game-player': 'Player',
    'game-systems-designer': 'Systems Designer',
    'game-producer': 'Producer',
    'game-playtester': 'Playtester',
};
