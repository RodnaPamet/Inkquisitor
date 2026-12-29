/**
 * WHAT STANDS BETWEEN A FEATURE BUILT DARK AND ITS RELEASE: one judgement for each of them (the pattern feature,
 * `pattern-release.ts`; game projects, `game-release.ts`), so the two can never come to differ. Three things must hold,
 * each judged by the launch checklist's own code, never a copy of it:
 *
 *   <the feature's brief>  Counsel's sign-off of the feature's own wording, read with the trademark gate's own rules:
 *                          its Sign-off table as `judgeTrademarkReview` reads it, the commit as `trademarkSignOffCommit`
 *                          reads it, and git's answer about that commit over the feature's own reviewed paths. The
 *                          trademark gate's own judge decides, handed that brief and git's answer in place of the
 *                          trademark ones, so its reason codes (REVIEW_*) here speak of the feature's brief.
 *   pen-test               7.H item 1, the launch record's `pen-test` entry, judged by its RECORD gate.
 *   trademark-review       7.H item 12, counsel's launch sign-off, judged by its REPO gate.
 *
 * Everything is read AS COMMITTED at HEAD, as the checklist reads it (`repo-facts.ts`: the briefs and the launch record
 * with `git cat-file`, the repository facts by `gatherRepoFacts`): an uncommitted sign-off or record is not read.
 * `today` is passed in; nothing here reads a clock.
 */
import { judgeGate, LAUNCH_GATES, REASON_TEXT, type ChecklistInputs, type LaunchGate, type ReasonCode, type TrademarkCommitStanding } from './checklist';
import { realGit, type GitRunner } from './git';
import { LAUNCH_RECORD_OWNER } from './owner';
import { gatherRepoFacts, readAtHead, readLaunchRecordAtHead, repoPathCommittedAt } from './repo-facts';
import { trademarkSignOffCommit } from './review-docs';

/** A feature's own brief: the gate it is reported under, where it is, what to call it, and git's answer over its paths. */
export interface DarkFeature<Gate extends string> {
    readonly gate: Gate;
    readonly briefPath: string;
    /** How a missing brief is named in a refusal ("The pattern review brief"). */
    readonly briefName: string;
    readonly standing: (root: string, sha: string, git: GitRunner) => TrademarkCommitStanding;
}

export interface ReleaseRefusal<Gate extends string> {
    gate: Gate | 'pen-test' | 'trademark-review';
    /** The launch checklist's reason, worded in its `REASON_TEXT`. */
    code: ReasonCode;
    /** Names, codes and counts only (the checklist's detail). */
    detail?: string;
}

export interface ReleaseOptions {
    /** Today as `YYYY-MM-DD` (UTC): what the record's dates and the pen test's age are judged against. */
    today: string;
    git?: GitRunner;
    /** Who signs a launch record (D45): the committed owner unless a test hands in its own. */
    owner?: string | null;
}

/**
 * A refusal in plain English: the checklist's own wording, but for the one reason it words for the trademark brief
 * alone (a missing brief), which here is the feature's own.
 */
export function releaseRefusalText<Gate extends string>(feature: DarkFeature<Gate>, r: ReleaseRefusal<Gate>): string {
    const text = r.gate === feature.gate && r.code === 'REVIEW_MISSING' ? `${feature.briefName} (${feature.briefPath}) is not committed at HEAD.` : REASON_TEXT[r.code];
    return `${r.gate}: ${r.code}${r.detail === undefined ? '' : ` (${r.detail})`}: ${text}`;
}

/** One of the launch checklist's own gates, by id (a gate renamed there fails here by name, never silently). */
function launchGate(id: string): LaunchGate {
    const gate = LAUNCH_GATES.find((g) => g.id === id);
    if (!gate) throw new Error(`the launch checklist has no "${id}" gate: the release cannot be judged`);
    return gate;
}

/**
 * Every refusal standing between the feature and its release at `root`'s HEAD: its own brief's, the penetration test's,
 * the trademark brief's, in that order; empty when the release is allowed.
 */
export async function releaseRefusals<Gate extends string>(feature: DarkFeature<Gate>, root: string, options: ReleaseOptions): Promise<Array<ReleaseRefusal<Gate>>> {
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
    const brief = readAtHead(root, feature.briefPath, git);
    const sha = brief === null ? null : trademarkSignOffCommit(brief);
    const featureInputs: ChecklistInputs = {
        ...inputs,
        repo: { ...repo, trademarkReview: brief, trademarkCommit: sha === null ? null : feature.standing(root, sha, git) },
    };
    const judged: ReadonlyArray<readonly [ReleaseRefusal<Gate>['gate'], ReturnType<typeof judgeGate>]> = [
        [feature.gate, judgeGate(launchGate('trademark-review'), featureInputs)],
        ['pen-test', judgeGate(launchGate('pen-test'), inputs)],
        ['trademark-review', judgeGate(launchGate('trademark-review'), inputs)],
    ];
    // A gate that does not pass always names its reasons (NOT RECORDED included), so every refusal is said.
    return judged.flatMap(([gate, result]) =>
        result.status === 'PASS' ? [] : result.reasons.map((r) => (r.detail === undefined ? { gate, code: r.code } : { gate, code: r.code, detail: r.detail })),
    );
}
