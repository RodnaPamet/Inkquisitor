# 2026-12-10 — The launch checklist, as code

## Design

The roadmap says "the launch checklist fails until …" five times (7.4's zero-retention gate; 7.H items 9, 10, 11,
12) and no checklist existed. This is it: a runnable gate the owner runs before public launch, and a document
generated from it. It is NOT a CI check and never becomes one: it fails until launch, by design.

```
npm run launch:check -- --env-file <production env, outside the repo>
        │
        ├─ env file ── envPathRefusal (tracked / not ignored → exit 2) ── parseEnvText (util.parseEnv; process.env untouched)
        ├─ repository ── gatherRepoFacts: every GATE_REPORTS gate and every pack (packMounts) in mode 'model'; the two briefs' text
        └─ launch record ── docs/launch-reviews/launch-record.json ── parseLaunchRecord (strict, per gate, a given "today")
        ▼
runChecklist (pure) ── LAUNCH_GATES: 12 CONFIG, 3 REPO, 20 RECORD ── PASS / FAIL (reasons) / NOT RECORDED / NOT CHECKED
        ▼
reportLines (grouped by kind; scrubValues on every line) ── exit 0 only when every gate passes
```

**Three kinds of gate.** CONFIG gates read presence and enumerated values of the env file and reuse the product's
own readings (`retentionMode`, `configuredSocialProviders`, `applePrivateKeyProblem`, `billingConfigProblems`,
`resolveEmbeddingConfig`, `cosineThresholdsFor`, `productionConfigProblems` with `NODE_ENV=production`), so the
checklist and a running production can never disagree about what a setting means; tests pin the agreement for
sign-in, billing and retention. REPO gates call the very functions production calls, in production's mode
(`'model'`): every `GATE_REPORTS` entry and every pack's mount verdict — the most valuable automatic check, since
today all 27 packs and all 11 feature gates hold structural records and production would refuse them. The two review
briefs stay the human record; the checklist reads only their tables. RECORD gates read
`docs/launch-reviews/launch-record.json` (committed empty).

**No value is ever printed.** No judge puts a configured value in a reason (they name variables and rules; a detail
is a name, a code or a count). As a second line, every printed line passes `scrubValues`, which withholds any value
of the env file of six characters or more, except the enumerated variables the checklist reasons about
(`AI_RETENTION_MODE`, `NODE_ENV`, …). A test plants values in every variable a failing judge reads, in the pure report
and through the real script.

**The shape of the act is the schema's; the outcome is the gate's.** A record that does not describe what the gate
asks for is refused by `record.ts` (a beta of 30 authors, or one whose retention target was agreed after it began, is
not "the closed beta"). A truthful record of an act that went badly (high or medium pen-test findings open, a missed
retention target, a red-team run that failed) is valid and FAILS its gate with the reason: recording it honestly is
never refused.

## Files

| File | Role |
|---|---|
| `src/lib/launch/checklist.ts` | `LAUNCH_GATES` (id, kind, stage, title, source, what you do, evidence), `REASON_TEXT`, the judges, `runChecklist` |
| `src/lib/launch/record.ts` | The launch record's strict schemas per gate, `parseLaunchRecord` (gate by gate), `ALLOWED_RECORD_SIGNERS` |
| `src/lib/launch/review-docs.ts` | Reads the output review's Findings and Sign-off tables and counsel's Sign-off |
| `src/lib/launch/repo-facts.ts` | Gathers the REPO facts with injectable gates (fixtures in tests, the real ones in the script) |
| `src/lib/launch/env-file.ts` | `parseEnvText` (no `process.env` side effect), `envPathRefusal` (git tracked / not ignored) |
| `src/lib/launch/render.ts` | The report, `scrubValues`, and the generated document |
| `src/lib/launch/dates.ts` | ISO dates, today passed in |
| `scripts/launch-checklist.ts` | `npm run launch:check`; `--write-doc` |
| `docs/launch-reviews/launch-record.json` | The record, committed empty |
| `docs/launch-reviews/launch-checklist.md` | Generated; held in sync by `tests/unit/launch/report-and-script.test.ts` |
| `docs/launch-reviews/{output,trademark}-review.md` | A paragraph each saying which table the checklist reads; prose unchanged |

## Decisions

- **The briefs are REPO gates, not RECORD gates.** They already are the human record (D41); a second record in JSON
  would be a copy that drifts. The checklist parses their tables and asks: at least one finding (zero is never
  complete — a reviewer who changed nothing gets a row saying so), every finding fixed or answered with a closing
  date, both reviewers signed off with the commit; counsel's newest row complete, with the pull request when changes
  were asked.
- **The embedding gate checks what exists and names 7.4's work.** `embeddings-production` (CONFIG) asks for TEI on
  `nomic-ai/nomic-embed-text-v1.5`, 768 dimensions, its two prefixes, and calibrated thresholds for that revision
  (`PRODUCTION_EMBEDDING_REVISION`); `embeddings-switch` (RECORD) records the rebuild, the deleted old revision, the
  re-tuned thresholds and the latency, and must name the same revision. Both fail today, as they should.
- **`production-starts` judges the env as `NODE_ENV=production`**, since the images set it and an operator's env file
  usually does not; an env file that sets another value fails `NODE_ENV_NOT_PRODUCTION`. The exporter's own paths
  (`EPUBCHECK_JAR`, …) are left to its image, which sets them; `EXPORT_SANDBOX` is judged.
- **A Stripe test key fails `billing-live`.** Its prefix is read to tell live from test; the key is never printed.
- **The env file is refused inside the repository unless git ignores it**, not only when tracked: an untracked,
  unignored file is one `git add -A` from being committed.
- **No staleness on most records.** Only acts that drift carry a maximum age (`RECORD_MAX_AGE_DAYS`): the pen test
  365 days, the load test 180, the restore drill, the test alert, Stripe's live webhook and the provider sign-ins 90,
  the red-team run 7.
- **Rephrase has no gate here**: D17 runs it in production without a real-model record, and it is not in
  `GATE_REPORTS`.

## Owner questions

Each has a conservative default in code, behind a named constant.

1. **Who may sign a RECORD gate** (`ALLOWED_RECORD_SIGNERS`, today `null`: any named person, never an email). Options:
   anyone named; the owner alone; the owner plus a second person for the security gates (pen test, DAST, incident
   response). Recommendation: the owner alone, with a second signer for the pen test.
2. **Should the checklist also run in a dispatch-only workflow against staging?** Not built: it would need staging's
   env file as a secret, and its CONFIG gates are about production. Options: no workflow (today); a dispatch-only
   `Launch checklist` workflow that runs the REPO and RECORD gates only (no env, so it always fails NOT CHECKED); one
   with a staging env secret. Recommendation: a dispatch-only workflow for REPO and RECORD only, closer to launch.
3. **How stale a record may be** (`RECORD_MAX_AGE_DAYS`). Recommendation: as set; add `dast-and-scans` (30 days)
   if the DAST workflow is not guarded elsewhere.
4. **The trial's five friction points** are exactly five (`AUTHOR_TRIAL_FRICTION_POINTS`). If the trial surfaces
   fewer than five real ones, should fewer be accepted? Recommendation: keep five; "none further" is an answer row.
5. **The output review needs at least one finding.** Accept an empty Findings table with both sign-offs?
   Recommendation: no (rule 6); a reviewer who changed nothing gets a row "no changes".
6. **The load test's multiple** (`LOAD_TEST_MIN_MULTIPLE`, 10) is against "expected launch traffic", which nobody
   has written down. Recommendation: record the expected figure in the load-test record's notes, or add a field.
7. **Pen test retest.** The gate requires no open high or medium; should it also require the tester's written
   retest as separate evidence? Recommendation: yes, before launch (a field `retestEvidence`).
