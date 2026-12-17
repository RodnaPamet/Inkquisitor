# 2026-12-13 — the typed history selector in shadow (reasoning I3)

## Design

```
continuity-check (night)
  live plan  ── planNight(subjects, newest-first cut) ──► model calls, charges, cursor   (unchanged)
  shadow     ── if CONTINUITY_SELECTOR_SHADOW=on:
                 compareShadowPlan(live, subjects, … selectHistory) ──► metrics.shadow   (counts only)
```

`compareShadowPlan` (`src/lib/continuity/shadow-plan.ts`) re-runs `planNight` over the same subjects with the
`selectOversized` hook set to `selectHistory`, then compares the two plans: subjects whose shown facts differ, witness
pairs the shadow calls hold together that no live call does, and live-shown facts the shadow drops. The shadow plan is
discarded; nothing is sent, charged or stored but the three counts.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/shadow-plan.ts` | The shadow plan and its comparison (pure) |
| `src/app-layer/usecases/continuity-check.ts` | The switch, `deps.selectorShadow` for tests, `metrics.shadow` |
| `src/env.ts`, `.env.example` | `CONTINUITY_SELECTOR_SHADOW` (on / off, off unless set) |
| `tests/unit/continuity/shadow-plan.test.ts`, `tests/integration/continuity-selector-shadow.test.ts` | Counts; parity of live calls |

## Decisions

- **Counts, never ids.** The run's metrics are read by the Continuity page and are not encrypted; a fact id or a
  statement there would be author data outside the field-encryption boundary.
- **A failing shadow never stops the night.** It is caught, logged by error name, and the metric is left out.
- **Off unless set, and no startup check.** Nothing depends on it; production turns it on to collect evidence for the
  roadmap's I5 pilot decision.
- **Same subjects, same budget function.** The shadow uses the live plan's inputs exactly, so a difference is the
  selector's alone.
