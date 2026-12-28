/**
 * WHAT STANDS BETWEEN THE PATTERN FEATURE AND ITS RELEASE (Phase 8; D51, D65): every refusal, by name, that must be
 * answered before a commit may set `PATTERNS_RELEASED` (`src/lib/patterns/release.ts`) true.
 * `tests/unit/patterns/release.test.ts` asks this at HEAD and fails a commit that sets it true while any refusal
 * stands. Three things must hold, each judged by the launch checklist's own code, never a copy of it:
 *
 *   pattern-review    Counsel's sign-off of the pattern wording (`docs/launch-reviews/pattern-review.md`), read with
 *                     the trademark gate's own rules: its Sign-off table as `judgeTrademarkReview` reads it, the
 *                     commit as `trademarkSignOffCommit` reads it, and git's answer about that commit
 *                     (`patternCommitStanding`, the same rules over `PATTERN_REVIEWED_PATHS`). The trademark gate's
 *                     own judge decides, handed the pattern brief and git's answer in place of the trademark ones, so
 *                     its reason codes (REVIEW_*) here speak of the pattern brief.
 *   pen-test          7.H item 1, the launch record's `pen-test` entry, judged by its RECORD gate.
 *   trademark-review  7.H item 12, counsel's launch sign-off, judged by its REPO gate.
 *
 * Everything is read AS COMMITTED at HEAD, as the checklist reads it (`repo-facts.ts`: the briefs and the launch
 * record with `git cat-file`, the repository facts by `gatherRepoFacts`): an uncommitted sign-off or record is not
 * read. `today` is passed in; nothing here reads a clock.
 */
import { judgeGate, LAUNCH_GATES, REASON_TEXT, type ChecklistInputs, type LaunchGate, type ReasonCode } from './checklist';
import { realGit, type GitRunner } from './git';
import { LAUNCH_RECORD_OWNER } from './owner';
import { gatherRepoFacts, patternCommitStanding, PATTERN_REVIEW_PATH, readAtHead, readLaunchRecordAtHead, repoPathCommittedAt } from './repo-facts';
import { trademarkSignOffCommit } from './review-docs';

/** The three things a release waits on, in the order they are reported. */
export const PATTERN_RELEASE_GATES = ['pattern-review', 'pen-test', 'trademark-review'] as const;
export type PatternReleaseGate = (typeof PATTERN_RELEASE_GATES)[number];

export interface PatternReleaseRefusal {
    gate: PatternReleaseGate;
    /** The launch checklist's reason, worded in its `REASON_TEXT`. */
    code: ReasonCode;
    /** Names, codes and counts only (the checklist's detail). */
    detail?: string;
}

export interface PatternReleaseOptions {
    /** Today as `YYYY-MM-DD` (UTC): what the record's dates and the pen test's age are judged against. */
    today: string;
    git?: GitRunner;
    /** Who signs a launch record (D45): the committed owner unless a test hands in its own. */
    owner?: string | null;
}

/**
 * A refusal in plain English: the checklist's own wording, but for the one reason it words for the trademark brief
 * alone (a missing brief), which here is the pattern brief's.
 */
export function patternReleaseRefusalText(r: PatternReleaseRefusal): string {
    const text = r.gate === 'pattern-review' && r.code === 'REVIEW_MISSING' ? `The pattern review brief (${PATTERN_REVIEW_PATH}) is not committed at HEAD.` : REASON_TEXT[r.code];
    return `${r.gate}: ${r.code}${r.detail === undefined ? '' : ` (${r.detail})`}: ${text}`;
}

/** One of the launch checklist's own gates, by id (a gate renamed there fails here by name, never silently). */
function launchGate(id: string): LaunchGate {
    const gate = LAUNCH_GATES.find((g) => g.id === id);
    if (!gate) throw new Error(`the launch checklist has no "${id}" gate: the pattern release cannot be judged`);
    return gate;
}

/**
 * Every refusal standing between the pattern feature and its release at `root`'s HEAD, in `PATTERN_RELEASE_GATES`
 * order; empty when the release is allowed.
 */
export async function patternReleaseRefusals(root: string, options: PatternReleaseOptions): Promise<PatternReleaseRefusal[]> {
    const git = options.git ?? realGit;
    const owner = options.owner === undefined ? LAUNCH_RECORD_OWNER : options.owner;
    // The repository facts as the checklist gathers them; the packs and D11 records are no part of this judgement.
    const repo = await gatherRepoFacts({ repoRoot: root, git, gateReports: {}, packVerdicts: async () => [] });
    const inputs: ChecklistInputs = {
        today: options.today,
        env: null,
        repo,
        record: readLaunchRecordAtHead(root, options.today, git, owner),
        repoPathCommitted: repoPathCommittedAt(root, git),
    };
    const brief = readAtHead(root, PATTERN_REVIEW_PATH, git);
    const sha = brief === null ? null : trademarkSignOffCommit(brief);
    const patternInputs: ChecklistInputs = {
        ...inputs,
        repo: { ...repo, trademarkReview: brief, trademarkCommit: sha === null ? null : patternCommitStanding(root, sha, git) },
    };
    const judged: ReadonlyArray<readonly [PatternReleaseGate, ReturnType<typeof judgeGate>]> = [
        ['pattern-review', judgeGate(launchGate('trademark-review'), patternInputs)],
        ['pen-test', judgeGate(launchGate('pen-test'), inputs)],
        ['trademark-review', judgeGate(launchGate('trademark-review'), inputs)],
    ];
    // A gate that does not pass always names its reasons (NOT RECORDED included), so every refusal is said.
    return judged.flatMap(([gate, result]) =>
        result.status === 'PASS' ? [] : result.reasons.map((r) => (r.detail === undefined ? { gate, code: r.code } : { gate, code: r.code, detail: r.detail })),
    );
}
