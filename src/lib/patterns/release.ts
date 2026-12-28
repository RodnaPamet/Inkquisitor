/**
 * WHETHER THE PATTERN FEATURE IS RELEASED (Phase 8; D51, D65). A plain source constant, never configuration: the
 * feature is built dark, and D65's `PATTERNS` switch (8.2 adds it) may be on in production only while this is true, or
 * when APP_URL and NEXTAUTH_URL are both loopback (D13's rule, for E2E and DAST). It turns true only in a commit of its
 * own (8.H), which `tests/unit/patterns/release.test.ts` refuses unless, at that commit, counsel's pattern sign-off
 * stands (`docs/launch-reviews/pattern-review.md`), the launch record holds a passing penetration test (7.H item 1, its
 * `pen-test` entry) and counsel's launch sign-off stands in the trademark brief's Sign-off table (7.H item 12,
 * `docs/launch-reviews/trademark-review.md`, the `trademark-review` REPO gate: the launch record has no entry for it),
 * each judged as the launch checklist judges it (`patternReleaseRefusals` in `src/lib/launch/pattern-release.ts`).
 * While it stays true every later commit is judged the same way, and the judgement needs the history back to counsel's
 * sign-offs (the test's header says what each means for 8.H).
 *
 * This module imports nothing, so any module may read it.
 */
export const PATTERNS_RELEASED: boolean = false;
