# 2026-12-25 — Repairs from the final review of the nightly check

The last review of the reasoning work confirmed thirteen defects. This note covers the repairs. No model was asked and no
money was spent. The frozen case sets, the 60 clean cases and the rule that will judge them (`clean-false-alarms.ts`) are byte for
byte as they were.

## Design

- **The cut read on the page.** "This book holds more facts than one night's check reads" took its number from the last
  finished run. After a skipped or lost night that number was 0. The page now has `factsCutRead`, from the run that was cut. The
  total is gone from the sentence: it counted other facts than the read does.
- **One answer counts once in the pilot report.** Setting a fact aside closes every other open proposal about it, with the same
  person and time on the row. The audit row of a decision names the one proposal that was answered, so the report asks the audit
  trail. The others are `SETTLED_WITH_ANOTHER`. No schema change.
- **Pairs shown, not planned.** A run now stores the pairs its answered calls held. The report counts pairs and cut entries
  only from nights that made a call.
- **An open draft mismatch after a re-read.** An edited scene is read again and the same claim gets a new fact id. The
  exclusion now matches by bible fact, scene and claim, the key the database itself holds. It is still one read a night. This is
  the only change to what a night may choose, and it can only free a place.
- **A test that was missing.** The pairs of a new fact held past the new facts' share are listed; a test now holds it.

## Decisions

- **A capped night with no call still counts as a night of its pass.** The author waited for it. The roadmap now says so.
- **The facts of a restored scene** are not new to the deep check. This is written on the help page and not changed in code: the
  setting is off by default, and the fixed rules still compare them.
- **Kept as planned:** the count of facts cut from entries. It says how much an entry holds beyond one call.
- **Corrected in the documents:** the owner is named by role; the recovery drill says that `9724de05` has no published image; the
  advisor's switch is gone; eleven cases sent the same facts, not eight.

## Risk and rollback

Low. The page and the report only read. In the nightly check, one read asks one more thing, and fewer pairs that would have been
refused take a place. The report reads the audit trail of the workspaces it covers, once. To roll back, revert the commit: no
migration, and nothing stored needs undoing. Runs stored before this keep the planned number of pairs.
