# 2026-12-24 — KS: the run over 60 clean cases, prepared, and the sheets two readers fill in

Two things the reasoning roadmap listed as work an engineer could do without asking anybody. No model was asked, no workflow
was started and no money was spent. Nothing on a product path changed: `CONTINUITY_PROMPT`, its schema, its record and the live
selector are as they were.

## Fixed before the run

The owner approved one paid run: does the typed selector raise more false flags than newest-first over 60 clean cases? This
section, `clean-false-alarms.ts` and its tests were written before any model saw the sample. A change to the rule after the
run is a new question and needs a new run.

**The sample (CLEAN60, `cleanDetectionSample`).** The fresh holdout's 30 CLEAN cases and 30 more from the same generator, with
new names, numbers and seeds (`moreCleanCases`, ids `fresh-clean-030` to `059`). 60 cases,
digest `sha256:ac1df84ea85d6f77b9df3e07bf9cc13e2dc7f871b5c3041d8cb42f46ec2d5e1a`. The FIRST and FRESH samples, their digests and the committed record
are untouched.

| | CLEAN60 | The first holdout's 30, not used |
|---|---|---|
| Cases with a real contradiction in a call | 0 of 60 | 24 of 30 |
| Cases with an arguable pair in a call | 1 of 60 (`fresh-clean-049`, the same pair in both arms' calls) | 30 of 30 |
| Cases whose two calls hold different facts | 59 of 60 | the calls differ by three facts at most |
| Facts one call holds and the other does not | median 30, from 2 to 72 | up to 3 |

The first holdout's filler contradicts itself by accident (two markets on one named day, a price remembered two ways), so a flag there is
often right. And where the calls hardly differ, a run measures the model's own variation: 87 of the 95 pairs between the arms last
time came from such cases. The 30 new cases carry 6, 25 or 60 new facts, never one, for the same reason.

- **Clean** is worked out in code, not assumed: every fact of a target entry is an errand (`errandOf`), no errand denies another, and
  the two ways a pair can be questioned (`labelErrandPair`: hoping for what one has; asking a price one remembers) are counted
  apart from the clear false alarms.
- **The statistic.** For each case, TYPED's clear false alarms less NEWEST_FIRST's. The mean, with `pairedComparison`'s 95% bootstrap interval over
  cases. Compared are the cases whose calls hold different facts and that both arms answered; `fresh-clean-006` sends the same facts
  in another order and is left out.
- **FAIL**: the whole interval is above zero. **PASS**: it does not go above zero, and none at all in either arm is a PASS.
  **INCONCLUSIVE**: anything else, or fewer than 50 cases compared. Flags in TYPED alone make a FAIL from the fourth case; one,
  two or three leave it open.
- **An identical call is asked once** (as since K3.1). None of the 60 pairs of calls is identical, so 120 calls.

**What a PASS will not say.** With none in 59 cases, up to 5% of such cases could still get a flag (exact, one-sided 95%). A
model that never flags anything passes: the sample holds nothing to find, and finding is the other samples' question. The interval
holds the choice of cases, not the model's variation from one asking to the next. Errands are easier to tell apart than a real entry.
Five of the 60 are also among the FRESH sample's five clean cases; neither has been run.

## The price

From the product's price table and the rule its ledger reserves by (`detection-cost.ts`), printed by the script before
anything else and written on the workflow's input (a test holds the two together).

| | CLEAN60 | FRESH |
|---|---|---|
| Calls | 120 | 101 |
| Expected (whole output budget used) | $10.96 | $9.21 |
| At most, no call repaired | $19.98 | $16.77 |
| At most, every call repaired | $83.27 | |
| Least budget accepted | $20.68 | $17.48 |

The dearest call is $0.70 at its worst, inside the product's $0.75. The run's cap is $25. Every call repaired would pass it, and
no cap a run may have holds that; the ledger then stops the run at $25, the report says INCOMPLETE, and what was answered is
kept. What the cap does hold is every call once and one repair in hand, so a lower budget than that is refused before a database is opened.

## Starting it

Actions → Evals → Run workflow, on `main`: `selection_detection: CLEAN60`, `budget_usd: 25`, everything else as it stands. The
sample runs alone: no pack, no set and neither judge, which used to run beside every dispatch and would have spent from the same
cap. Asking for another set with it is refused. The verdict is in the job's log and summary; the record, saved after every
case, is in the artifact. From a checkout, `npm run packs:evaluate -- --no-packs --selection-detection=CLEAN60` runs the same thing with no
model and says NO VERDICT.

## The readers' sheets

`docs/reasoning/labelling/`: `pairs-reader-a.csv`, `pairs-reader-b.csv`, `kinds-of-note.csv` and a page of instructions for each kind of sheet.

- The 397 pairs the run proposed that no case expects and the 40 the cases plant come to **135** distinct pairs of notes: 97 unexpected
  (the rubric calls 16 real and 81 arguable) and 38 planted. A reader judges a pair of notes once; the scorer counts it again
  for each time an arm raised it.
- Numbers, the order of the rows for each reader, and which note stands first are drawn from fixed seeds. A sheet has two notes, an
  answer and a comment: no arm, case, rubric, planting or hint.
- **The question is a reader's**: could both notes be true? `yes`, `no`, `depends`. They stand for the rubric's COMPATIBLE, REAL and ARGUABLE.
- **The key is not beside the sheets**: `tests/fixtures/selection-detection/labelling-key.json`. The page tells the reader that a computer's
  answers exist, are kept elsewhere on purpose, and would spoil theirs. The repository is not hidden from a reader who looks, so
  send files, not a link.
- `npm run continuity:labels -- score` reads what any spreadsheet saves (comma, semicolon or tab, rows in any order), names every row it
  cannot use, and gives Cohen's kappa with its count, the table behind it, the pairs to settle as a sheet, and the settled labels beside the rubric's.
- The editor's sheet is the twelve pairs of `PREDICATE_RELATION` in plain words, with room for an example and for kinds that are missing.

**Limits.** Planted pairs are worded unlike the filler and a careful reader may spot them. Many of the 97 are one sentence with
other names in it, so kappa over 135 pairs is worth less than over 135 different ones. The editor's twelve have no decoys: a
"yes" to all of them shows less than a "no" to one.

**Not checked.** The sheets come from the committed copy of the run's record. The copy was to be compared with the run's own
artifact once more, and the download was refused from this machine (the storage host is not on its network's list). The copy
replays to the published figures.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/evals/selection/{fresh-cases,detection}.ts` | The 30 new cases, the CLEAN60 sample, records saved as they grow |
| `…/selection/clean-false-alarms.ts` | The rubric for errands, the statistic, the verdict |
| `…/selection/detection-cost.ts` | What a sample costs |
| `…/selection/labelling.ts`, `scripts/selection-labels.ts` | The sheets, the key, the scorer |
| `src/lib/interview/evals/run-evaluations.ts`, `scripts/evaluate-packs.ts` | `--selection-detection=<sample>`, the budget check, the month hold |
| `.github/workflows/evals.yml` | The choice input, alone, four hours |
| `docs/reasoning/{ROADMAP.md,Review.csv,labelling/}`, `CLAUDE.md` | What is ready and what waits |

## Decisions

- **New clean cases rather than the first holdout's.** Both would make 60. Only one of them would measure false flags.
- **The bootstrap already in use, not a new test.** One statistic across the roadmap's paired figures. Its weakness at zero is covered by the
  highest likely share, printed beside it.
- **PASS needs an interval that does not go above zero.** The plan said "no more false flags", so one flag in the typed call alone
  withholds a PASS. It is strict on purpose, and "inconclusive" is an answer.
- **A choice, not three switches.** One run, one sample, one price; the old boolean could not say which.
- **A call of the next month is refused.** The cap is a monthly ceiling, and a long run started late on the 31st would have had two.

## Risk assessment and rollback

No schema, authorization, prompt or product change. The Evals workflow is dispatched by hand and has no push rights. What can go
wrong is money: the cap is unchanged at $25 a run, the ledger still enforces it, and the check before the run only ever
refuses. Reverting the commit restores the boolean input and removes the sheets; a record written by a CLEAN60 run would then name a
sample the older code does not know and be refused, not misread.
