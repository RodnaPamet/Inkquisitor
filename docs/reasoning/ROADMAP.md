# Inkquisitor · deep-check history selection roadmap (reviewed)

Reviewed adversarially on 13 December 2026 against `7727f44e9b` (the revision the plan was written against).
Supersedes the unreviewed "Tensor Logic implementation roadmap" (RodnaPamet reasoning roadmaps, I0–I5). Findings:
[REVIEW.md](REVIEW.md), section "Inkquisitor". This is a planning document for an experiment; the product's own
roadmap is [docs/ROADMAP.md](../ROADMAP.md).

## The question

When a subject holds more live facts than one deep continuity call carries, does the call still show an older fact
beside the new fact it matters to? The deep check is the model pass that judges what the code rules cannot
(`src/lib/continuity/rules.ts` header). It sees a subject's NEWEST 100 facts (`night-plan.ts`), two calls a night.

## Current state, measured (I0)

Limits: two deep calls a night, 100 facts a call, 10-fact minimum, a 4,000-fact read, $0.75 a call
(`src/lib/continuity/vocabulary.ts:153-158`, `prompt.ts:36`). The benchmark
(`src/lib/continuity/evals/selection/`, `npm run continuity:selection`) replays the shipped pipeline — read, rule
sweep, `planNight` night after night — over seeded fictional books, model-free. Its findings:

| Limit | Behaviour found | Cause the benchmark records |
|---|---|---|
| 4,000-fact read (`continuity.repository.ts:274`) | ordered subject, `statedAt` ASCENDING: a cut loses whole later subjects by id and the **newest** facts of the boundary subject | `READ_CAP` |
| rule sweep, 400 facts a subject (`rules.ts:370-392`) | compares the **oldest** 400; the run records `compared` and never the group cut (`continuity-check.ts:495-496`) | `RULE_GROUP_CAP` |
| oversized subject (`night-plan.ts:87-93`) | newest 100 by arrival; older facts never shown in the pass | `SUBJECT_CUT` |
| budget halving (`night-plan.ts:109-114`) | a subject that fits by count but not by budget keeps the front of its list — its **oldest** half — and drops the new facts | `HALVED_OLDEST` |

Two clocks: the read orders by `statedAt`, the planner by `arrivedAt` (`decidedAt` for a source fact,
`continuity-check.ts:222`). The replay uses both.

**Baseline** (cases digest `2012cc37…`): development 0/30 POSITIVE pairs and 15/15 IN_WINDOW pairs recovered, all 30
losses `SUBJECT_CUT`; holdout 0/60 and 30/30, all 60 `SUBJECT_CUT`. POSITIVE cases are built so newest-first cannot
show the pair; that zero is a property of the fixtures, not a finding. Every boundary case records exactly the cause
it was built for.

**How often it matters** (modelled book shapes — Zipf over subjects, twenty facts a subject on average; the product
has no measured books, so these are assumptions stated as such):

| Facts | Subjects | Zipf | Largest subject | Subjects > 100 | Facts outside the window | Facts the read never returns | Facts the rules never compare |
|---|---|---|---|---|---|---|---|
| 500 | 25 | 1.0 | 131 | 1 | 31 | 0 | 0 |
| 2,000 | 100 | 1.0 | 386 | 3 | 408 | 0 | 0 |
| 4,000 | 200 | 1.0 | 681 | 6 | 1,067 | 0 | 281 |
| 10,000 | 500 | 1.0 | 1,472 | 14 | 3,386 | 6,000 | 1,499 |
| 10,000 | 500 | 0.8 | 776 | 12 | 1,785 | 6,000 | 421 |

The window cut affects a handful of main characters from about 2,000 facts. Past 4,000 facts the read cap dominates:
at the load test's 10,000 facts, 60% of a book's facts reach neither the rules nor the deep check, and no change to
the planner can recover them.

## Plan

### I1 · Exact typed selector (first decision)

A pure selector for an oversized subject, behind an optional `planNight` hook production does not pass:
same subject ∧ live ∧ permitted provenance ∧ a **named predicate relation** ∧ a shared proposition word
(`propositionKey`, `rules.ts`) ∧ story positions not provably incomparable (`story-clock.ts`). Fill order: the new
facts, then their witnesses (pairs kept together), then the newest filler. "Exact" means the join over that relation;
the relation itself is a reviewed table, and the PARAPHRASE sub-family (pairs sharing no content word) is expected to
defeat it.

**Gate** · indexed join equals an exhaustive enumerator on small books; plans byte-identical without the hook;
recovered pairs on POSITIVE, losses on IN_WINDOW, displacement on CLEAN, all reported per family on development, then
once on the holdout; the result is read beside the prevalence table.

### Owner decisions before I2

1. **Fix the three baseline defects?** `READ_CAP` (read the newest facts per subject, or page the read), the silent
   rule-group cut, and the halving order. Each changes what production shows the model; each is its own pull request.
   At 10,000 facts the read cap dwarfs everything a selector can recover.
2. **Model-level evaluation.** Whether the deep check flags a recovered pair needs the Evals workflow on fictional
   books (real spend); the selection gate is model-free.

### Later (unchanged in intent, corrected in detail)

- **I2 semantic ranking.** Fact vectors already exist when an embedder is configured (Phase 4.1); the question is
  calibration per revision, not existence. Similarity ranks only among permitted candidates and never establishes
  truth, identity or chronology.
- **I3 shadow mode**, **I4 explanation on the Continuity page**, **I5 pilot** — as in the original plan, with every
  gate counted (facts sent, calls, proposals) and timing reported only.

## Rules this experiment keeps

No manuscript edits, no automatic canon changes, no model call on author data, no change to the deterministic rule
sweep, `CONTINUITY_PROMPT` unchanged (its D11 evaluation record stays valid). Fixtures are invented; nothing is timed.
