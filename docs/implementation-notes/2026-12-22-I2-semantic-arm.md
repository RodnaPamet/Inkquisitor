# 2026-12-22 — I2: the semantic ranking arm (benchmark only)

## Design

The reasoning roadmap's I2 asks whether similarity can order an oversized subject's history better than recency.
The owner decided on 2026-12-22 that the first step is a benchmark arm only: the production selector
(`src/lib/continuity/history-select.ts`) and the nightly check are untouched.

The arm, `SEMANTIC`, starts from exactly what `selectHistory` (TYPED) places. It keeps every new fact of the pass and
every witness of a pair, in TYPED's order. It drops only the older facts TYPED's newest-first fill added, and fills
their room with the older facts that are most similar to the pass's new facts: each older fact's highest cosine
similarity to any of them. Ties go to the newest, then the id. Similarity never adds a pair, never removes a fact the
typed part placed, and never changes the call's size.

The similarities are not computed in the test run. They are a fixture made once, outside the repository, with the
production embedding model:

- the model was nomic-embed-text-v1.5 at a pinned Hub revision, with Inkquisitor's passage prefix `search_document: `;
- it ran in a scratch TEI at Inkquisitor's production image digest, on the agrent VM, with its own network;
- every container and file was deleted afterwards.

The fixture holds each case's per-fact score (cosine × 1000, -1 for a new fact), and it names the model, revision,
image, case-set digest and statements digest. `assertScoresCurrent` refuses it when either digest no longer matches,
so an edited case is never scored with stale similarities.

A control answers the question the raw comparison cannot. It is the same arm with each case's older-fact scores
shuffled among themselves (`shuffledScores`, seeded). Any order other than newest-first reaches older facts that
newest-first never shows, so part of what SEMANTIC recovers is owed to leaving recency at all. The control measures
that part.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/evals/selection/semantic.ts` | The arm, the fixture check, the shuffled control |
| `tests/fixtures/selection-semantic/scores.json` | The pinned similarities and their calibration reading |
| `tests/unit/continuity/selection-semantic.test.ts` | Fixture refusal, the typed part kept, the pinned figures, twenty shuffles |
| `docs/reasoning/ROADMAP.md`, `docs/reasoning/Review.csv` | The I2 line and the I2.H row |

## Results

Development and the one holdout run, against TYPED's frozen figures:

| Split | Arm | Seeded pairs shown | In-window kept | Paraphrases | Target facts displaced |
|---|---|---|---|---|---|
| Development | TYPED | 22 / 30 | 15 / 15 | 2 / 5 | 84 |
| Development | SEMANTIC | 30 / 30 | 15 / 15 | 5 / 5 | 2,665 |
| Holdout | TYPED | 44 / 60 | 30 / 30 | 2 / 10 | 141 |
| Holdout | SEMANTIC | 60 / 60 | 30 / 30 | 10 / 10 | 5,026 |
| Holdout | control, 20 seeds | 51–56 / 60 | 25–29 / 30 | 4–9 / 10 | 5,044–5,177 |

Facts sent are unchanged (6,759 and 13,753).

Calibration, as a reading only:
- a seeded older fact scores 792 / 840 / 908 (10th / 50th / 90th percentile);
- the filler older facts score 708 at the median, 759 at the 90th percentile and 812 at the 99th;
- 133 of the 135 seeded older facts rank in the top tenth of their own case's older facts.

The two distributions overlap, so a fixed threshold would not separate them. Ranking within a case does.

## Decisions

- **A benchmark arm, not a production change** (owner). Making similarity the live order would need the I2.H gate's
  production scenarios first: opposite negation, a changed embedding revision, missing vectors and a provider outage.
  The fixture covers only a changed case set.
- **The arm was added after the frozen arms**, and its holdout figures were read once and pinned. Nothing was tuned
  on them.
- **A scratch embedding run, not a runtime dependency.** The benchmark stays deterministic and offline, as the other
  arms are. A new model revision means a new fixture, made the same way. (24 December 2026: by `npm run continuity:embeddings`; the program that made this one was not
  kept.)
- **The control is reported beside the arm.** Without it, the jump from 44 to 60 would read as all similarity's
  doing. Most of it comes from leaving newest-first, and similarity adds the rest. It is the only order tested that
  keeps every in-window pair. (Corrected 24 December 2026: only because plain word overlap, the baseline I2.1 asked for,
  had not been run. It keeps them all too, equals this arm on development, 30 of 30, and shows 55 of 60 on the holdout,
  which this run was the third to use. By I2.3's rule the arm is not promoted; see `docs/reasoning/ROADMAP.md`.)
- **The control's result belongs to these fixtures' sizes** (added 24 December 2026). The holdout's target entries hold
  106 to 270 facts, so a random fill of about 99 places includes any one older fact 37 to 94% of the time. At 386 facts
  it would be 26%, and at 1,472 facts 7%. "Most of it comes from leaving newest-first" does not carry to larger entries.
- **The cost is named.** The arm displaces far more of the older facts newest-first would have sent: 5,026 against
  TYPED's 141. This benchmark grades seeded pairs, not the context those facts carried.
- **The cases are synthetic.** A seeded witness is written from a template and may sit closer to its new fact in
  embedding space than real prose would. The figures are an upper bound on what similarity does here.
- **Added 31 December 2026.** On the fresh holdout the arm shows 47 of 60 pairs against TYPED's 36, on entries of up to 1,500
  facts. The figures, the control and the cost are in `docs/reasoning/ROADMAP.md`.

## Found on the way

The scratch TEI at the production image (`cpu-1.10.1`, amd64, ONNX) was killed by the kernel while warming up with
`--max-batch-tokens 8192`, at a 2 GB cap and again at 3 GB. It became ready in 41 s with `--max-batch-tokens 1024`.
The benchmark's facts are single sentences, so the lower cap changes no vector.

Inkquisitor's VM service in `deploy/docker-compose.prod.yml` runs this image at `mem_limit: 3072m` with TEI's default
batch tokens, which is larger still. That configuration may not survive warm-up when the VM deployment is brought up.
The Mac Mini runs the arm64 image, which this run did not exercise. That is a deploy question, not changed here.
(24 December 2026: still not measured on either host's image; `docs/deployment.md`, "Memory", now says so.)
