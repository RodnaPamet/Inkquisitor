# 2026-12-24 — REG: the register and the documents say what happened

Documents, and one test over the register. No product code.

## Design

`docs/reasoning/Review.csv` read PASS on nine rows with nobody named as the reader. A review and an audit on 24 December 2026
then found real defects behind several of them. This package decides every row again, corrects the three documents beside the
register, and says plainly what is left.

**The rule a row is now held to.** PASS needs a merge commit, tests that exist and ran, and a recorded reader who did not
write the work. A measurement that was never made is BLOCKED, with the thing it waits for in brackets, or OPEN when
nothing stands in its way. An old decision is not
erased: the cell says what it was and when it changed.

| Row | Was | Is |
|---|---|---|
| I0.H, FIX.H | PASS | PASS, decided again: the scenarios that were missing ran in #195 and #198 |
| I4.H | PASS | PASS, decided again after #196 and #199 |
| PORT.H | PASS, with a gap | PASS for pairs and support; not met for witnesses, closed by the owner |
| I1.H | PASS | OPEN: the paid run over 60 clean cases is approved and not made yet; PASS at the selection level |
| I2.H | PASS | BLOCKED on the embedding service and a paid run; not promoted |
| I3.H | PASS | SUPERSEDED: the owner went live without a shadow, and the two tests it cited were deleted |
| I5.H | UNRUN | BLOCKED on live books |
| DETECT.H | PASS | BLOCKED on two readers, and on the owner's word for the 101-call run |
| LIVE.H | PASS | BLOCKED on the owner's answer; the selector stays live meanwhile |
| KC1.H, KC2.H | (new) | PASS |

`tests/unit/reasoning/review-register.test.ts` holds the parts a machine can: no branch as a revision, no cited file that is
gone, no passed row without a reader, no blocked row without a reason. The old register fails four of its six tests.

## Files

| File | Role |
|---|---|
| `docs/reasoning/Review.csv` | Every row: decision, merge commits, environment, cost, reader, rollback |
| `docs/reasoning/ROADMAP.md` | "Now" first; "What was replaced, and who agreed"; "Where it stands" in three lists |
| `docs/reasoning/REVIEW.md` | Seven claims corrected in place, with one list of what they said |
| `docs/reasoning/DECISION.md` | The decision rests on the contracts, not on a size that was never true; I2's result |
| `CLAUDE.md` | THE BOUNDED READ, as one rule |
| The I0 and I1 notes | The check that was not run, and why |
| `tests/unit/reasoning/review-register.test.ts` | The register's rule |

## Decisions

- **"Independent" means another agent, and the cells say so.** K1, K2, K3, KC1 and KC2 were each read, before they merged, by
  an agent that had not written them: 4, 2, 1, 4 and 6 issues, all repaired first. No person read them. Those readers'
  records belong to the workflow that ran them and are not in this repository; what is here is the commit that repaired
  each. For the shadow mode, no reader is recorded, and the row says that.
- **The first image with the selector is dated 22 December, not 19 December.** The build of `c804e1b3` is listed as a run of
  19 December that succeeded. Its first attempt failed that morning; the attempt that published ran three days later. The
  row gives both, and says nothing about what a host runs.
- **LIVE.H is BLOCKED although its defects are repaired.** The owner decided on figures that were weaker than they looked.
  The question is the owner's, in `DECISION.md`, and this package does not answer it.
- **Four requirements were replaced without asking the owner.** For one, the 60 clean cases, the owner has since asked for the plan's
  own measurement. The roadmap lists the other three as the owner's to accept or refuse: the two readers, the timed gates, and the
  arms and cases never put to a model.
- **The owner's approval to spend is recorded as given, and no wider.** On 24 December 2026: up to $50 in total, shared with
  Agrent, each run once on the repaired code, published whatever it shows; for Inkquisitor, false alarms on 60 clean cases. The
  plan the owner approved on 25 December repeats it. The prepared 101-call sample asks something else, so it stays the owner's to name even if
  the $50 would cover it. The first version of this package missed the approval and listed the 60 cases as blocked on the owner.
- **The register's hashes are not checked by the test.** CI clones one commit and cannot resolve them. They were checked by
  hand, with each commit's checks, on 25 December 2026.
- **The other repositories' records are theirs.** What `REVIEW.md` says of them is the audit's reading, and is marked so
  where it was not checked again. Not in this repository, so not done here: the shared backlog, README, prompts and PDF of
  the roadmap set, and Inflect's and Agrent's own registers and copies of the review.
