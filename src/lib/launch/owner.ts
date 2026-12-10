/**
 * THE ONE PERSON WHO SIGNS A LAUNCH RECORD (owner decision 2026-12-10, D45): the owner, on every RECORD gate, the
 * penetration test included. `recordedBy` in `docs/launch-reviews/launch-record.json` must be exactly this name; any
 * other is refused by name. A NAME, never an email address, and never read from the environment: it is configured
 * here and nowhere else, by a reviewed change.
 *
 * Were it null, every record would be refused ("the owner's name is not configured"), so no gate could pass on a
 * record nobody may sign. Set by the owner on 2026-12-10.
 */
export const LAUNCH_RECORD_OWNER: string | null = 'Ivaylo Ivanov';
