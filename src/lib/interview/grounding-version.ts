/**
 * THE GROUNDING RULES' VERSION (D104, 2026-12-29).
 *
 * A name that changes whenever what the shared grounding test can decide changes: `groundSentence` and `grounded`
 * with the normalisation, tokeniser and light stemmer they read (`./text.ts`), the irregular verb fold both sides of
 * a comparison pass through (`./irregular-verbs.ts`), and the polarity check every validator runs beside grounding
 * (`@/lib/text/negation`, `polarityKept` and D105's `polarityFlippedByFold`). Every record whose grader reaches
 * grounding was graded through these modules, so a change to them can move a committed record's verdict with no change
 * to the record itself: the record still pins its prompt's and set's hashes, which did not move.
 *
 * `tests/unit/interview/grounding-rules-version.test.ts` hashes those files (and holds the list to their import
 * graph) and fails when they change without this name moving: bump it, record the new hash beside it there, and run
 * the committed re-grade (`npm run records:regrade`) over every record, saying in the pull request which verdicts and
 * figures moved. Nothing reads it at run time; it is the name the re-grade and the pull request cite.
 *
 * ANY CHANGE TO A GRADER, not only to these files (a validator a feature's grader replays, D106's anchor), can move a
 * verdict no pinned hash shows: run `npm run records:regrade` at the commit before the change and with it, and compare
 * the lines. At the previous commit: `git worktree add <dir> <commit>`, link the checkout's `node_modules` into it
 * (`ln -s "$PWD/node_modules" <dir>/node_modules`), and run it from `<dir>`. At a commit older than the script, copy in
 * the script as 5f408504 first wrote it and the version module it reads (`git show 5f408504:scripts/regrade-records.ts`
 * and `git show 5f408504:src/lib/interview/grounding-version.ts`, each written to its own path under `<dir>`): that is
 * how 7b001929, the commit before the fold, was re-graded. Not the current script, which also imports
 * `src/lib/edition.ts` and `scripts/regrade-records-failure.ts`, files such a commit may lack. It exits 0 when a
 * record FAILS to mount (a failing record is a line, not an error) unless `--strict` is given (exit 1 when a
 * production-gated record fails to mount), and 3 when a record or a gate was left ungraded.
 */
export const GROUNDING_RULES_VERSION = 'grounding-1';
