# Game study review: the rights matrix, cell by cell

Phase 17, as proposed in D81 and D82 (2026-12-28). An author may study a game to learn how its rules work. Whether an
act is open to them is one table in code: five grounds by nine acts, 45 cells. This file is where counsel signs the
cells that wait for counsel, ONE ROW A CELL. It is internal and is never published on the help site. Where it states the
law, it states our reading, which is not advice.

The questions themselves are in `docs/launch-reviews/game-review.md`, group 1, and the sources are section 3 of
`docs/game/research/re-rights-lanes-settlement.md`. Nothing here repeats them.

*A skeleton: no cell is signed. Written in 17.1, before any tool reads a file.*

## What a row opens, and what it does not

- The table is `RIGHTS_MATRIX` in `src/lib/game/evidence/rights.ts`. Every cell is ALLOW, OWNER, COUNSEL or REFUSE, and
  names the row of the research it comes from.
- **COUNSEL**: refused (`RIGHTS_AWAITS_COUNSEL`) until counsel's row for that cell stands below. A row opens that one
  cell and no other; there is no sign-off for the table as a whole.
- **OWNER**: refused (`RIGHTS_AWAITS_OWNER`) until the owner widens D81. Counsel's answer is asked for, and opens
  nothing by itself.
- **REFUSE**: always refused, with no switch. No row here opens one.
- A row does not release the feature. Studying games stays unreleased (`GAME_STUDIES_RELEASED`) until the game review
  and the launch's own gates stand.

## The cells that wait for counsel

All five are on the ground "someone else's commercial game" (`OBSERVE_ONLY`). Until its row stands, each is refused, and
on that ground an author may only play and write notes.

| Cell | The act, in words | Question in the game review |
|---|---|---|
| `OBSERVE_ONLY / SCREEN_CAPTURE` | keep screenshots or clips as private evidence | 1.6 |
| `OBSERVE_ONLY / PLAIN_FILES` | read loose, unprotected plain-text files | 1.9, 1.10, 1.11 |
| `OBSERVE_ONLY / MOD_KIT_DATA` | use an official mod kit, editor or data dump | 1.12 |
| `OBSERVE_ONLY / CONTAINER_DATA` | read unencrypted container data | 1.9, 1.17 |
| `OBSERVE_ONLY / SAVE_FILES` | open the author's own saved game | 1.13 |

## What counsel reviews

A cell's sign-off names a commit. It covers the rules every cell is judged by and the codes an author is refused by:

- `src/lib/game/evidence/acts.ts`: the one function that answers whether an act may be done, the order of its
  questions, and the five rules above the table (the strictest cell counts; online play is out; no tool where there is
  anti-cheat; a duty not to look overrides everything; an own game held by someone else is no own game).
- `src/lib/game/evidence/vocabulary.ts`: what an author is asked, the answers they may give, and the refusal codes.

Beside rule 2, the owner made a terms bar a refusal (2026-12-30): when the author says the game's terms bar analysis,
every act but playing and writing notes, the same acts rule 2 covers, is refused `TERMS_BAR_ANALYSIS`; an answer of no
or not stated changes nothing.

The sentence each refusal is worded in is in `messages/game/en.json` (`game.study.refusals`), which counsel reads under
the game review's own sign-off (`docs/launch-reviews/game-review.md`), not under a row here.

A change to either file after the commit a row names means that row no longer covers what ships, and the cell closes
until counsel reviews again. The table itself is not in the list: opening a cell is the edit a row allows.

## Sign-off

The study rights test reads this table AS COMMITTED (at HEAD, never an uncommitted edit), with the launch checklist's
rules for the trademark brief: counsel's name (never an email address), the date (`YYYY-MM-DD`), the commit reviewed (a
git hash), the changes asked for (`none` when none) and, when changes were asked, the pull request that made them (an
https URL). The commit must be in the history of what ships. For a cell signed more than once, the last row counts.
Keep the column order, and write a cell's name exactly as above.

| Cell | Counsel | Date | Commit reviewed | Changes asked for | Done (pull request) |
|---|---|---|---|---|---|
| `OBSERVE_ONLY / SCREEN_CAPTURE` | | | | | |
| `OBSERVE_ONLY / PLAIN_FILES` | | | | | |
| `OBSERVE_ONLY / MOD_KIT_DATA` | | | | | |
| `OBSERVE_ONLY / CONTAINER_DATA` | | | | | |
| `OBSERVE_ONLY / SAVE_FILES` | | | | | |
