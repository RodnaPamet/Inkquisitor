/**
 * WHAT STANDS BETWEEN THE PATTERN FEATURE AND ITS RELEASE (Phase 8; D51, D65): every refusal, by name, that must be
 * answered before a commit may set `PATTERNS_RELEASED` (`src/lib/patterns/release.ts`) true.
 * `tests/unit/patterns/release.test.ts` asks this at HEAD and fails a commit that sets it true while any refusal
 * stands: counsel's sign-off of the pattern wording (`docs/launch-reviews/pattern-review.md`, over
 * `PATTERN_REVIEWED_PATHS`), the penetration test (7.H item 1) and counsel's launch sign-off (7.H item 12). How each is
 * judged is `dark-release.ts`, which game projects share.
 */
import { releaseRefusals, releaseRefusalText, type DarkFeature, type ReleaseOptions, type ReleaseRefusal } from './dark-release';
import { patternCommitStanding, PATTERN_REVIEW_PATH } from './repo-facts';

/** The three things a release waits on, in the order they are reported. */
export const PATTERN_RELEASE_GATES = ['pattern-review', 'pen-test', 'trademark-review'] as const;
export type PatternReleaseGate = (typeof PATTERN_RELEASE_GATES)[number];
export type PatternReleaseRefusal = ReleaseRefusal<'pattern-review'>;
export type PatternReleaseOptions = ReleaseOptions;

const PATTERNS: DarkFeature<'pattern-review'> = { gate: 'pattern-review', briefPath: PATTERN_REVIEW_PATH, briefName: 'The pattern review brief', standing: patternCommitStanding };

/** A refusal in plain English (`releaseRefusalText`). */
export const patternReleaseRefusalText = (r: PatternReleaseRefusal): string => releaseRefusalText(PATTERNS, r);

/** Every refusal at `root`'s HEAD, in `PATTERN_RELEASE_GATES` order; empty when the release is allowed. */
export const patternReleaseRefusals = (root: string, options: PatternReleaseOptions): Promise<PatternReleaseRefusal[]> => releaseRefusals(PATTERNS, root, options);
