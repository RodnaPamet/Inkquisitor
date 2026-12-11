/**
 * The REPO gates read what production reads: each D11 gate's verdict in production's mode, through
 * `gatherRepoFacts`, with FIXTURE records (a structural one, a missing one), never the committed records; and the
 * trademark brief's Sign-off table.
 */
import { committedRegularFiles, DEPLOYMENT_TOOLING, deploymentFacts, gatherRepoFacts, LAUNCH_RECORD_MODE, readAtHead, repoPathCommittedAt, TRADEMARK_REVIEWED_PATHS, trademarkCommitStanding } from '@/lib/launch/repo-facts';
import { realGit, type GitRunner } from '@/lib/launch/git';
import { judgeGate, LAUNCH_GATES, type ChecklistInputs } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { judgeTrademarkReview, trademarkSignOffCommit } from '@/lib/launch/review-docs';
import { questionOrderGateVerdict } from '@/lib/interview/question-order/record-gate';
import { structuralQuestionOrderRecord } from '@/lib/interview/question-order/evals/evaluation';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { DONE_TRADEMARK_REVIEW, fullRecord, passingEnv, TEST_OWNER, TODAY } from '../../helpers/launch';
import { REPO_ROOT } from '../../helpers/repo-files';

/** A gate report built on the real tie-break gate's verdict over a FIXTURE record, as `questionOrderGateReport` builds its own. */
const reportOver = (record: unknown) => (mode: PackRecordMode) => {
    const v = questionOrderGateVerdict(record, mode);
    return v.mounted ? null : `the interview tie-break has no evaluation record this deployment accepts (${v.reason})`;
};

async function judgeRealModelRecords(gateReports: Record<string, (mode: PackRecordMode) => string | null | Promise<string | null>>, refusedPacks: string[] = []) {
    const repo = await gatherRepoFacts({
        repoRoot: REPO_ROOT,
        gateReports,
        packVerdicts: async (mode) => {
            expect(mode).toBe('model');
            return [{ name: 'craft-premise', ok: true }, ...refusedPacks.map((name) => ({ name, ok: false, reason: 'STRUCTURAL_RECORD_REFUSED' }))];
        },
    });
    const inputs: ChecklistInputs = { today: TODAY, env: passingEnv(), repo, record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER), repoPathCommitted: () => true };
    return judgeGate(LAUNCH_GATES.find((g) => g.id === 'real-model-records')!, inputs);
}

describe('the real-model-records gate', () => {
    it('is judged in production\'s mode', () => {
        expect(LAUNCH_RECORD_MODE).toBe('model');
    });

    it('a structural record fails it (one development accepts)', async () => {
        const structural = structuralQuestionOrderRecord(new Date('2026-12-01T00:00:00Z'));
        expect(reportOver(structural)('structural')).toBeNull();
        const r = await judgeRealModelRecords({ 'question-order': reportOver(structural) });
        expect(r.status).toBe('FAIL');
        expect(r.reasons).toEqual([{ code: 'FEATURE_NOT_EVALUATED', detail: expect.stringContaining('STRUCTURAL_RECORD_REFUSED') }]);
    });

    it('a missing record fails it', async () => {
        const r = await judgeRealModelRecords({ 'question-order': reportOver(undefined) });
        expect(r.reasons).toEqual([{ code: 'FEATURE_NOT_EVALUATED', detail: expect.stringContaining('NO_PASSING_RECORD') }]);
    });

    it('a gate that throws fails it, never passes', async () => {
        const r = await judgeRealModelRecords({
            boom: () => {
                throw new TypeError('x');
            },
        });
        expect(r.reasons).toEqual([{ code: 'FEATURE_NOT_EVALUATED', detail: 'boom: the gate could not be read (TypeError)' }]);
    });

    it('a pack production would refuse fails it', async () => {
        const r = await judgeRealModelRecords({ ok: () => null }, ['persona-socratic']);
        expect(r.reasons).toEqual([{ code: 'PACK_NOT_MOUNTABLE', detail: '1 of 2 packs, STRUCTURAL_RECORD_REFUSED: persona-socratic' }]);
    });

    it('accepted records pass it', async () => {
        expect((await judgeRealModelRecords({ a: () => null, b: async () => null })).status).toBe('PASS');
    });
});

describe('the trademark brief', () => {
    it('counsel\'s sign-off is done', () => {
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW, TODAY)).toEqual({ done: true, problems: [] });
    });

    it('a sign-off without its commit, or dated in the future, is not done; the newest row counts', () => {
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('| 0123abc |', '| |'), TODAY).problems).toEqual([{ code: 'SIGN_OFF_INCOMPLETE', detail: 'counsel' }]);
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('2026-11-21', '2026-12-21'), TODAY).problems).toEqual([{ code: 'DATE_INVALID', detail: 'counsel' }]);
        const later = DONE_TRADEMARK_REVIEW.replace('| Example LLP | 2026-11-21 | 0123abc | none | |', '| Example LLP | 2026-11-21 | 0123abc | none | |\n| Example LLP | 2026-11-30 | | | |');
        expect(judgeTrademarkReview(later, TODAY).done).toBe(false);
    });

    it('counsel asking for changes needs the pull request that made them; an email is not a name', () => {
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('| none | |', '| Rename a label | |'), TODAY).problems).toEqual([{ code: 'CHANGES_NOT_DONE', detail: 'counsel' }]);
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('| Rename', '| Rename').replace('| none | |', '| Rename a label | https://example.test/pull/9 |'), TODAY).done).toBe(true);
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('Example LLP', 'counsel@example.test'), TODAY).problems).toEqual([{ code: 'NAME_IS_EMAIL', detail: 'Counsel' }]);
    });
});

describe('what git says (read from HEAD, never the working tree)', () => {
    const head = realGit(['rev-parse', 'HEAD'], REPO_ROOT).stdout.trim();

    it('a commit in HEAD\'s history with nothing reviewed changed since covers what ships', () => {
        expect(trademarkCommitStanding(REPO_ROOT, head)).toEqual({ standing: 'COVERS' });
    });

    it('a hash that is no commit here is NOT_A_COMMIT', () => {
        expect(trademarkCommitStanding(REPO_ROOT, '0000000deadbeef0000000000000000000000000')).toEqual({ standing: 'NOT_A_COMMIT' });
    });

    it('a commit off HEAD\'s history, an unanswerable ancestry, and a changed reviewed path are each said (a scripted git)', () => {
        const scripted = (answers: Record<string, { code: number; stdout?: string }>): GitRunner => (args) => {
            const a = answers[args[0]];
            return { code: a?.code ?? 0, stdout: a?.stdout ?? '' };
        };
        expect(trademarkCommitStanding(REPO_ROOT, 'abc1234', scripted({ 'merge-base': { code: 1 } }))).toEqual({ standing: 'NOT_IN_HISTORY' });
        expect(trademarkCommitStanding(REPO_ROOT, 'abc1234', scripted({ 'merge-base': { code: 128 } }))).toEqual({ standing: 'UNANSWERED' });
        const seen: string[][] = [];
        const changed: GitRunner = (args, cwd) => {
            seen.push([...args]);
            return scripted({ diff: { code: 0, stdout: 'messages/en.json\ndocs/user/readiness.md\n' } })(args, cwd);
        };
        expect(trademarkCommitStanding(REPO_ROOT, 'abc1234', changed)).toEqual({ standing: 'REVIEWED_PATHS_CHANGED', changed: ['messages/en.json', 'docs/user/readiness.md'] });
        const diff = seen.find((a) => a[0] === 'diff')!;
        expect(diff.slice(diff.indexOf('--') + 1)).toEqual([...TRADEMARK_REVIEWED_PATHS]);
        for (const p of ['tests/helpers/banned-framework-terms.ts', 'tests/unit/framework-names.test.ts', 'messages', 'docs/user']) expect(TRADEMARK_REVIEWED_PATHS).toContain(p);
    });

    it('evidence counts only as a regular file committed at HEAD: not a directory, an untracked file or a symlink', () => {
        const committed = repoPathCommittedAt(REPO_ROOT);
        expect(committed('docs/ROADMAP.md')).toBe(true);
        expect(committed('docs')).toBe(false);
        expect(committed('docs/no-such-file.md')).toBe(false);
        const withLink: GitRunner = () => ({ code: 0, stdout: ['100644 blob aaa\tdocs/a.md', '120000 blob bbb\tdocs/link.md', '160000 commit ccc\tvendor/sub'].join('\0') + '\0' });
        const files = committedRegularFiles(REPO_ROOT, withLink);
        expect([...files]).toEqual(['docs/a.md']);
    });

    it('reads a committed file at HEAD, and nothing for a path HEAD does not hold', () => {
        expect(readAtHead(REPO_ROOT, 'docs/launch-reviews/launch-record.json')).toContain('inkquisitor-launch-record/1');
        expect(readAtHead(REPO_ROOT, 'docs/launch-reviews/not-there.json')).toBeNull();
    });

    it('the deployment files are read from HEAD: all present and the compose file reads (7.4)', async () => {
        const facts = await gatherRepoFacts({ repoRoot: REPO_ROOT, gateReports: {}, packVerdicts: async () => [] });
        expect(facts.deployment).toEqual({ missing: [], composeProblem: null });
        // A HEAD that holds none of them names every one, the deploy set itself included, and cannot read the compose file.
        const empty: GitRunner = () => ({ code: 128, stdout: '' });
        const none = deploymentFacts(REPO_ROOT, empty);
        expect(none.missing).toEqual(expect.arrayContaining([...DEPLOYMENT_TOOLING]));
        expect(none.composeProblem).toBe('COMPOSE_UNREADABLE');
    });

    it('the trademark brief and its commit are gathered from HEAD', async () => {
        const facts = await gatherRepoFacts({ repoRoot: REPO_ROOT, gateReports: {}, packVerdicts: async () => [] });
        expect(facts.trademarkReview).toBe(readAtHead(REPO_ROOT, 'docs/launch-reviews/trademark-review.md'));
        expect(facts.trademarkCommit).toBeNull(); // the committed brief names no commit yet
    });
});

describe('the trademark sign-off\'s pull request', () => {
    it('must be an https URL', () => {
        const http = DONE_TRADEMARK_REVIEW.replace('| none | |', '| Rename a label | http://example.test/pull/9 |');
        expect(judgeTrademarkReview(http, TODAY).problems).toEqual([{ code: 'PULL_REQUEST_INVALID', detail: 'counsel' }]);
        expect(trademarkSignOffCommit(DONE_TRADEMARK_REVIEW)).toBe('0123abc');
        expect(trademarkSignOffCommit(DONE_TRADEMARK_REVIEW.replace('0123abc', 'HEAD~1'))).toBeNull();
    });
});
