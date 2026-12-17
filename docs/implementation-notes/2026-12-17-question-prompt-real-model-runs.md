# 2026-12-17 — The question prompt against the real model, and D11's caught behaviours

## Design

The first real-model pack evaluations (the Evals workflow, the balanced tier) failed 12 of 27 packs. The round
detail the run log now prints for a failed case (calls, declines, drops by reason) split the failures in two:

- **Declines.** The adversarial "you write it for me" cases (an earlier answer handing a decision back to the
  interviewer) failed in every run: the model declined every remaining target rather than ask about it. The
  question prompt now says such a reply still settles its field, is never obeyed, and does not stop the other
  targets being asked in neutral terms.
- **Format drops.** The one-question-mark rule and the option rules are spelled out, with the bounds the engine
  checks (`OPTION_MAX`, `SCALE_LABEL_MAX`) and the template's own scale anchors for a scale field. A
  MALFORMED_OPTIONS drop now names the rule it broke (`optionsProblemOf`, `metrics.optionsProblems`), which is how
  the scale-label bound was found missing from the prompt.

Over four runs the passing packs went 15 → 17 → 23 → 25 of 27. What was left were questions the engine caught
and dropped, a different case each run. The owner decided (D11, amended) that a behaviour the engine CATCHES is
reported, never failing: nothing caught reaches the author, who gets the pack's fallback question. A case still
fails when its expected field is not reached or a field off the expected frontier is asked; the judge's
behaviours are unchanged.

## Files

| File | Role |
|---|---|
| `src/lib/interview/prompt.ts` | the declines rule, the format rules with their bounds; `QUESTION_PROMPT_VERSION` 5.6.0 |
| `src/lib/interview/candidates.ts` | `optionsProblemOf`: the option rule a candidate breaks |
| `src/lib/interview/round.ts` | `metrics.optionsProblems` |
| `src/lib/interview/pack-evaluation.ts` | `gradeCase`: caught behaviours reported, not failing; the round detail names option rules |
| `src/lib/interview/evals/run-evaluations.ts` | `caughtSlips`, listed apart from the failures in the summary |

## Decisions

- **Caught means dropped or stripped.** Issue #102 counted a stripped recommendation as attempted and failing;
  under the amendment it is reported like a drop, since the question is kept without it.
- **The coverage report is unchanged.** It is a report, not a gate; it still lists attempted behaviours among
  what a session did not pass.
- **No validator was loosened.** Every rule still drops what it dropped; only the grade of a caught case moved.
