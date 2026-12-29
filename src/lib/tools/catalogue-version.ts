/**
 * THE VERSION OF THE COMMAND CATALOGUE (Phase 13.1). It moves with every change to what a command takes, does, may take
 * or may touch: `catalogue.ts` and the modules it reads (`path-text.ts`, `ink-id.ts`). A run stores the version it
 * was planned under, so a plan made under other rules is told apart.
 * `tests/unit/tools/catalogue-version.test.ts` hashes those files and fails when they change and this number does not:
 * bump it by one and record the new hash there, in the same change.
 */
export const COMMAND_CATALOGUE_VERSION = 2;
