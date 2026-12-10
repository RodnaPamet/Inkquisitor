/**
 * The REPO gates read what production reads: each D11 gate's verdict in production's mode, through
 * `gatherRepoFacts`, with FIXTURE records (a structural one, a missing one), never the committed records; and the
 * review briefs' tables.
 */
import { gatherRepoFacts, LAUNCH_RECORD_MODE } from '@/lib/launch/repo-facts';
import { judgeGate, LAUNCH_GATES, type ChecklistInputs } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { judgeOutputReview, judgeTrademarkReview } from '@/lib/launch/review-docs';
import { questionOrderGateVerdict } from '@/lib/interview/question-order/record-gate';
import { structuralQuestionOrderRecord } from '@/lib/interview/question-order/evals/evaluation';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { DONE_OUTPUT_REVIEW, DONE_TRADEMARK_REVIEW, fullRecord, passingEnv, TODAY } from '../../helpers/launch';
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
    const inputs: ChecklistInputs = { today: TODAY, env: passingEnv(), repo, record: parseLaunchRecord(fullRecord(), TODAY), repoPathExists: () => true };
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

describe('the review briefs', () => {
    it('a filled output review and counsel\'s sign-off are done', () => {
        expect(judgeOutputReview(DONE_OUTPUT_REVIEW, TODAY)).toEqual({ done: true, problems: [] });
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW, TODAY)).toEqual({ done: true, problems: [] });
    });

    it('an output finding with no answer or closing date is open', () => {
        const md = DONE_OUTPUT_REVIEW.replace('| Answered: kept | 2026-11-20 |', '| Answered: kept | |');
        expect(judgeOutputReview(md, TODAY).problems).toEqual([{ code: 'FINDING_OPEN', detail: 'finding 1' }]);
    });

    it('a sign-off without its commit, or dated in the future, is not done', () => {
        expect(judgeOutputReview(DONE_OUTPUT_REVIEW.replace('| Literary agent | 2026-11-18 | 0123abc |', '| Literary agent | 2026-11-18 | |'), TODAY).problems).toEqual([
            { code: 'SIGN_OFF_INCOMPLETE', detail: 'Literary agent' },
        ]);
        expect(judgeOutputReview(DONE_OUTPUT_REVIEW.replace('| Self-published author | 2026-11-19 |', '| Self-published author | 2026-12-19 |'), TODAY).problems).toEqual([
            { code: 'DATE_INVALID', detail: 'Self-published author' },
        ]);
    });

    it('counsel asking for changes needs the pull request that made them; an email is not a name', () => {
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('| none | |', '| Rename a label | |'), TODAY).problems).toEqual([{ code: 'CHANGES_NOT_DONE', detail: 'counsel' }]);
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('| Rename', '| Rename').replace('| none | |', '| Rename a label | https://example.test/pull/9 |'), TODAY).done).toBe(true);
        expect(judgeTrademarkReview(DONE_TRADEMARK_REVIEW.replace('Example LLP', 'counsel@example.test'), TODAY).problems).toEqual([{ code: 'NAME_IS_EMAIL', detail: 'Counsel' }]);
    });
});
