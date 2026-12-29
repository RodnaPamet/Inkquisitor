/**
 * THE FIGURES OF THE CHECKPOINT STORE (Phase 13.3, D78, Q25), in one file. The days, the sizes and the spare room are
 * first guesses: the owner took them as recommended, and nothing has measured them yet.
 */

/** How long a checkpoint is kept, past the newest few. */
export const CHECKPOINT_DAYS = 14;
/** The most a project's checkpoints may weigh together, past the newest few. */
export const CHECKPOINT_MAX_BYTES = 20 * 1_024 ** 3;
/** The newest ones, kept whatever they weigh and however old they are. */
export const CHECKPOINT_KEEP_MIN = 5;
/** Room that has to be left on a disk once the copy is on it. */
export const CHECKPOINT_SPARE_BYTES = 1_024 ** 3;
/** How often the project is copied again when it moves under the copy, before the batch is blocked. */
export const COPY_TRIES = 3;
/** Files, links and folders one project may hold. A folder past it is most likely not a project. */
export const PROJECT_ENTRIES_MAX = 1_000_000;
/** Files hashed or copied side by side. */
export const FILES_AT_ONCE = 4;
/**
 * A file that changed this shortly before it was hashed is hashed again the next time, whatever its times say: a disk
 * that keeps whole or double seconds cannot tell two changes inside one apart.
 */
export const JUST_CHANGED_MS = 3_000;
