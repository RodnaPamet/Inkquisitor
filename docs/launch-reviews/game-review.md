# Game review: the game wording

Phase 12, as decided in D74 (2026-12-28). Inkquisitor's game projects are built dark and released only once counsel has
signed off their wording below and 7.H items 1 (the penetration test) and 12 (counsel's trademark sign-off,
`docs/launch-reviews/trademark-review.md`) are recorded.

This file is the brief for counsel and the record of their answer. It is internal and is never published on the help
site.

## What counsel reviews

The game wording is `GAME_REVIEWED_PATHS` in `src/lib/launch/repo-facts.ts`, kept apart from the launch's trademark
review so that each sign-off covers its own wording:

- `messages/game/en.json`: every string a game page shows (12.1, added to by each later subphase with a page);
- `src/lib/bible/templates/game`: the game kinds, their fields and their relations (12.4, 12.8);
- `src/lib/interview/packs/game`: the interview guidance and its example questions (12.5, 12.8);
- `src/lib/game/readiness`: the labels of a game's own checklist (12.9);
- `src/lib/game/document/headings.ts`: the headings of the design document (12.9);
- `src/lib/game/wording.ts`: the game wording code gives itself (a later subphase of Phase 12);
- `docs/user/game.md` and the game how-tos, the files of `docs/user/how-to/` named `game-<topic>.md`: the help guides.

## The release waits for this sign-off

`GAME_RELEASED` in `src/lib/game/release.ts` is false. A test, `tests/unit/game/release.test.ts`, refuses any commit
that sets it true unless, at that commit (`gameReleaseRefusals` in `src/lib/launch/game-release.ts`):

1. the newest row of the Sign-off table below names counsel, the date, the commit reviewed and the changes asked for,
   and, when changes were asked, the pull request that made them;
2. that commit is in the history of the commit being released, and nothing in `GAME_REVIEWED_PATHS` has changed since;
3. the launch record holds a passing penetration test (7.H item 1) and counsel's trademark sign-off stands (7.H item
   12), each judged as the launch checklist judges it.

## Sign-off

The game release test reads the last row of this table AS COMMITTED (at HEAD, never an uncommitted edit), with the
launch checklist's rules for the trademark brief: counsel's name (never an email address), the date (`YYYY-MM-DD`), the
commit reviewed (a git hash), the changes asked for (`none` when none) and, when changes were asked, the pull request
that made them (an https URL). The commit must be in the history of what ships, and nothing counsel reviewed (the files
listed above) may change after it: a later change means the sign-off no longer covers what ships, and counsel reviews
again. Keep the column order.

| Counsel | Date | Commit reviewed | Changes asked for | Done (pull request) |
|---|---|---|---|---|
| | | | | |
