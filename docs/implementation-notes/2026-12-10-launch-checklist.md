# 2026-12-10 — The launch checklist, as code

## Design

The roadmap says "the launch checklist fails until …" in several places (7.4's zero-retention gate; 7.H items 9, 10,
11, 12) and no checklist existed. This is it: a runnable gate the owner runs before public launch, a document generated
from it, and a dispatch-only workflow that runs the half of it GitHub can judge. Neither is a required check: the
checklist fails until launch, by design. The owner's answers of 2026-12-10 are decision D45 (`docs/ROADMAP.md`).

```
npm run launch:check -- --env-file <production env, outside the repo>        (or -- --no-config)
        │
        ├─ env file ── envPathRefusal (real path; tracked / not ignored → exit 2) ── parseEnvText (Docker's format; strict)
        ├─ repository ── gatherRepoFacts: every GATE_REPORTS gate and every pack (packMounts) in mode 'model';
        │                the trademark brief AT HEAD, and git on its sign-off's commit
        └─ launch record ── git cat-file blob HEAD:docs/launch-reviews/launch-record.json ── parseLaunchRecord
        ▼
runChecklist (pure) ── LAUNCH_GATES: CONFIG, REPO, RECORD ── PASS / FAIL (reasons) / NOT RECORDED / NOT CHECKED
        ▼
reportLines (grouped by kind; free text withheld whole if it holds a value) ── exit 0 only when every gate passes
```

**Three kinds of gate.** CONFIG gates read presence and enumerated values of the env file and reuse the product's own
readings (`retentionMode`, `configuredSocialProviders`, `applePrivateKeyProblem`, `billingConfigProblems`,
`resolveEmbeddingConfig`, `cosineThresholdsFor`, `productionConfigProblems` and `exporterConfigProblems`), so the
checklist and production cannot disagree about what a setting means. The safety switches whose readers take no env
object (`RATE_LIMIT_ENABLED`, `AV_SCAN_MODE`, `EMAILS`, `PROSE_CHECKS`) are judged by the enumeration `src/env.ts`
declares: unset or the safe value passes, the other declared value fails by name, an undeclared one fails
`SWITCH_INVALID`. REPO gates call the functions production calls, in production's mode (`'model'`); today all 27 packs
and all 11 feature gates hold structural records and production would refuse them, so `real-model-records` fails.
RECORD gates read the launch record (committed empty).

**Read as committed.** The launch record and the trademark brief are read at HEAD (`git cat-file blob HEAD:<path>`),
never the working copy; repository evidence counts only as a regular file in HEAD's tree (`git ls-tree -r`: not
untracked, ignored, a directory, a symlink or a submodule). A record is judged as it was reviewed and merged, and the
report says when the working copy differs. `--record` was dropped: the record is that one committed file.

**The trademark sign-off is asked of git.** Its newest row's commit must be a commit (`cat-file -e <sha>^{commit}`), an
ancestor of HEAD (`merge-base --is-ancestor`), and nothing counsel reviewed may have changed since
(`diff --name-only <sha> HEAD -- <TRADEMARK_REVIEWED_PATHS>`): the framework-name list and its scan, and the wording
that scan reads (packs, bible templates, readiness model, materials vocabulary, sample book, message catalogue, help
site). A change there fails `REVIEW_STALE`: the sign-off no longer covers what ships. The workflow fetches the whole
history so the ancestry can be answered; a shallow clone fails `REVIEW_COMMIT_UNANSWERED`, never passes.

**No value is ever printed.** No judge puts a configured value in a reason; as a second line, a FREE-TEXT detail or
note that holds a value of the env file (six characters or more, enumerated variables aside) is withheld whole. The
fixed wording is never edited: replacing a value inside a line garbled the gate ids when a weak secret was a word of
them, and showed where it matched.

**The owner alone signs** (D45). `recordedBy` must equal `LAUNCH_RECORD_OWNER` (`src/lib/launch/owner.ts`), a name
configured once in the repository; it is `null` until the owner writes it, and while null every record is refused.

## Files

| File | Role |
|---|---|
| `src/lib/launch/checklist.ts` | `LAUNCH_GATES`, `REASON_TEXT`, the judges, `runChecklist`, `repoAndRecordStanding`, `EXPORTER_IMAGE_ENV` |
| `src/lib/launch/record.ts` | The launch record's strict schemas per gate, `parseLaunchRecord` (gate by gate, the owner as signer) |
| `src/lib/launch/owner.ts` | `LAUNCH_RECORD_OWNER`, the one name that signs |
| `src/lib/launch/review-docs.ts` | Counsel's Sign-off table, `trademarkSignOffCommit` |
| `src/lib/launch/repo-facts.ts` | Reads at HEAD, committed evidence, the sign-off commit's standing, the REPO facts |
| `src/lib/launch/git.ts` | The git seam: argv, `--literal-pathspecs`, exit code and stdout |
| `src/lib/launch/env-file.ts` | `parseEnvText` (Docker's format, strict), `envPathRefusal` (real paths) |
| `src/lib/launch/render.ts` | The report, `freeText`, and the generated document |
| `src/lib/launch/dates.ts` | ISO dates, today passed in |
| `scripts/launch-checklist.ts` | `npm run launch:check`; `--env-file`, `--no-config`, `--write-doc` |
| `.github/workflows/launch-check.yml` | **Launch check**: dispatch only, `contents: read`, no secrets, `--no-config` |
| `docs/launch-reviews/launch-record.json` | The record, committed empty |
| `docs/launch-reviews/launch-checklist.md` | Generated; held in sync by `tests/unit/launch/report-and-script.test.ts` |
| `docs/launch-reviews/output-review.md` | A line at the top: its gate was replaced by the owner's own test (D45) |
| `docs/launch-reviews/trademark-review.md` | Its Sign-off paragraph says what the checklist reads and asks of git |

## Decisions

- **D45, the owner's answers.** The owner alone signs every record. The owner's own end-to-end test (`owner-test`:
  exports and readiness checklists tested, issues optional, no minimum count) replaces the closed beta, the author
  trial and the output review; counsel's trademark review stays. The DAST and scans record goes stale after 30 days.
  No load-test baseline and no pen-test retest field.
- **`--no-config` never says ready for launch.** It judges REPO and RECORD only; a RECORD gate whose only open
  question is the env file's (`sign-in-providers-live`: which providers to verify) is NOT CHECKED there rather than
  FAIL, and exit 0 means every gate that run can judge passes. The report's last line says CONFIG was not checked.
- **The env file format is Docker's `--env-file`**, values literal (the TEI prefixes end in a space), because 7.4 has
  not settled the deployment format. What a dotenv reader would read differently is refused by line and name: a
  quoted value, an inline ` #` comment, whitespace after `=`, `export `, a bare name, a repeated key. A value ENDING in
  whitespace still differs between the two (dotenv trims it) and cannot be written for both; 7.4 decides.
- **The env file's place is judged by its real path**, both sides through `realpathSync.native`, with
  `rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)` as "outside" (so `<repo>/..prod.env` is inside),
  git's own tracked list compared exactly, and case-folded where the file system ignores case (probed by asking for
  the file under its swapped-case name). Untracked and not ignored is refused too: one `git add -A` from a commit.
- **The npm script ends in `--`.** Node scans every argument after the script for `--env-file`, its own flag, and
  exits 9 when the file is missing before the script runs; the `--` stops the scan.
- **The exporter is judged over its image's own `ENV`** (`EXPORTER_IMAGE_ENV`, held equal to the runner stage of
  `deploy/exporter/Dockerfile` by a test), so the env file is judged as the container sees it.
- **Forward-only migrations went into the release-procedure gate** (renamed from `two-deploy-enum-rule`): one
  document, two required statements. `help-site` and `ai-use-record` (90 days fresh) are RECORD gates for 7.4's
  items a repository cannot judge.
- **`production-starts` judges the env as `NODE_ENV=production`**, since the images set it; an env file that sets
  another value fails `NODE_ENV_NOT_PRODUCTION`.
- **Rephrase has no gate here**: D17 runs it in production without a real-model record.

## Owner questions

1. **Your name for `LAUNCH_RECORD_OWNER`.** Answered 2026-12-10: the owner's name is set in `src/lib/launch/owner.ts`
   (were it `null`, every record would be refused).
2. **7.4's env-file format.** Docker's `--env-file` or a dotenv file (Compose `env_file:`)? The checklist reads
   Docker's and refuses what the two read differently; the TEI prefixes end in a space, which only Docker's keeps.
   Answered 2026-12-10: decided in 7.4 with the deployment; the checklist keeps Docker's format until then.
