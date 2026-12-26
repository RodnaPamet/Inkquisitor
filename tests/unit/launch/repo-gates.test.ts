/**
 * The REPO gates read what production reads: each D11 gate's verdict in production's mode, through
 * `gatherRepoFacts`, with FIXTURE records (a structural one, a missing one), never the committed records; and the
 * trademark brief's Sign-off table.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as ts from 'typescript';
import { committedRegularFiles, DEPLOYMENT_TOOLING, deploymentFacts, gatherRepoFacts, LAUNCH_RECORD_MODE, readAtHead, RECORD_GATE_INPUT_PATHS, repoPathCommittedAt, TRADEMARK_REVIEWED_PATHS, trademarkCommitStanding, uncommittedUnder } from '@/lib/launch/repo-facts';
import { realGit, type GitRunner } from '@/lib/launch/git';
import { judgeGate, LAUNCH_GATES, type ChecklistInputs } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { judgeTrademarkReview, trademarkSignOffCommit } from '@/lib/launch/review-docs';
import { questionOrderGateVerdict } from '@/lib/interview/question-order/record-gate';
import { structuralQuestionOrderRecord } from '@/lib/interview/question-order/evals/evaluation';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import { DONE_TRADEMARK_REVIEW, fullRecord, passingEnv, TEST_OWNER, TODAY } from '../../helpers/launch';
import { REPO_ROOT, repoFiles, repoRelative } from '../../helpers/repo-files';
import { reachFrom } from '../../helpers/client-import-graph';
import { PACKS_DIR } from '@/lib/interview/packs';

/** Real git, but a working tree that matches HEAD: these tests judge fixtures, whatever this checkout holds uncommitted. */
const cleanTree: GitRunner = (args, cwd) => (args[0] === 'status' ? { code: 0, stdout: '' } : realGit(args, cwd));

/** A gate report built on the real tie-break gate's verdict over a FIXTURE record, as `questionOrderGateReport` builds its own. */
const reportOver = (record: unknown) => (mode: PackRecordMode) => {
    const v = questionOrderGateVerdict(record, mode);
    return v.mounted ? null : `the interview tie-break has no evaluation record this deployment accepts (${v.reason})`;
};

async function judgeRealModelRecords(gateReports: Record<string, (mode: PackRecordMode) => string | null | Promise<string | null>>, refusedPacks: string[] = []) {
    const repo = await gatherRepoFacts({
        repoRoot: REPO_ROOT,
        git: cleanTree,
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

describe('the real-model-records gate reads the packs and records as committed (A-94)', () => {
    it('fails while the working tree differs from HEAD where they live, naming the paths, and when git cannot say', async () => {
        const dirty: GitRunner = (args, cwd) =>
            args[0] === 'status' ? { code: 0, stdout: ' M src/lib/enrichment/evals/evaluation-record.json\0?? src/lib/interview/packs/x/evaluation-record.json\0' } : realGit(args, cwd);
        const repo = await gatherRepoFacts({ repoRoot: REPO_ROOT, git: dirty, gateReports: { ok: () => null }, packVerdicts: async () => [{ name: 'p', ok: true }] });
        expect(repo.recordInputsUncommitted).toEqual(['src/lib/enrichment/evals/evaluation-record.json', 'src/lib/interview/packs/x/evaluation-record.json']);
        const inputs: ChecklistInputs = { today: TODAY, env: passingEnv(), repo, record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER), repoPathCommitted: () => true };
        const gate = LAUNCH_GATES.find((g) => g.id === 'real-model-records')!;
        expect(judgeGate(gate, inputs).reasons).toEqual([{ code: 'RECORDS_NOT_AS_COMMITTED', detail: expect.stringContaining('2 path(s) differ from HEAD: src/lib/enrichment/evals/evaluation-record.json') }]);
        expect(judgeGate(gate, { ...inputs, repo: { ...repo, recordInputsUncommitted: null } }).status).toBe('FAIL');
        expect(judgeGate(gate, { ...inputs, repo: { ...repo, recordInputsUncommitted: [] } }).status).toBe('PASS');
    });

    it('asks real git: a changed, a staged and an untracked file under the paths count; an ignored one and one elsewhere do not', () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-records-'));
        try {
            const run = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
            run('init', '-q');
            run('config', 'user.email', 'launch-test@example.invalid');
            run('config', 'user.name', 'Launch test');
            fs.mkdirSync(path.join(root, 'src/lib/x'), { recursive: true });
            fs.writeFileSync(path.join(root, 'src/lib/x/evaluation-record.json'), '{}\n');
            fs.writeFileSync(path.join(root, 'src/lib/x/staged.json'), '{}\n');
            fs.writeFileSync(path.join(root, '.gitignore'), 'src/lib/x/ignored.json\n');
            run('add', '.');
            run('-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-m', 'records');
            expect(uncommittedUnder(root, RECORD_GATE_INPUT_PATHS)).toEqual([]);
            fs.writeFileSync(path.join(root, 'src/lib/x/evaluation-record.json'), '{"changed":true}\n');
            fs.writeFileSync(path.join(root, 'src/lib/x/staged.json'), '{"staged":true}\n');
            run('add', 'src/lib/x/staged.json');
            fs.writeFileSync(path.join(root, 'src/lib/x/new-record.json'), '{}\n');
            fs.writeFileSync(path.join(root, 'src/lib/x/ignored.json'), '{}\n');
            fs.writeFileSync(path.join(root, 'elsewhere.json'), '{}\n');
            expect(uncommittedUnder(root, RECORD_GATE_INPUT_PATHS)!.sort()).toEqual(['src/lib/x/evaluation-record.json', 'src/lib/x/new-record.json', 'src/lib/x/staged.json']);
            expect(uncommittedUnder(path.join(root, 'no-such-dir'), RECORD_GATE_INPUT_PATHS)).toBeNull();
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('the paths hold everything the pack and record judges read: their whole import closure and the packs', () => {
        const roots = ['src/lib/evals/record-gate-reports.ts', 'src/lib/interview/packs.ts', 'src/lib/interview/pack-mount.ts'].map((p) => path.join(REPO_ROOT, p));
        const { reached } = reachFrom(roots);
        expect(reached.size).toBeGreaterThan(50);
        const inside = (abs: string) => {
            const rel = path.relative(REPO_ROOT, abs).split(path.sep).join('/');
            return RECORD_GATE_INPUT_PATHS.some((p) => rel === p || rel.startsWith(`${p}/`));
        };
        expect([...reached.keys()].filter((f) => !inside(f)).map((f) => path.relative(REPO_ROOT, f))).toEqual([]);
        expect(inside(PACKS_DIR)).toBe(true);
        expect([...reached.keys()].some((f) => f.endsWith('evaluation-record.json'))).toBe(true);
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
        for (const p of ['tests/helpers/banned-framework-terms.ts', 'tests/unit/framework-names.test.ts', 'src/lib/interview/generators/wording.ts', 'messages', 'docs/user']) expect(TRADEMARK_REVIEWED_PATHS).toContain(p);
    });

    it('names the generators\' wording alone, and every generators file that holds a sentence is named (round 2)', () => {
        // Scoring and selection code (index, select, value, ladder-depth) holds no wording, so changing its arithmetic
        // must not mark counsel's sign-off as no longer covering what ships; a file there that gains a sentence must.
        const covered = (file: string) => TRADEMARK_REVIEWED_PATHS.some((p) => file === p || file.startsWith(`${p}/`));
        expect(TRADEMARK_REVIEWED_PATHS).not.toContain('src/lib/interview/generators');
        const sentenceIn = (file: string): boolean => {
            const sf = ts.createSourceFile(file, fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true);
            let found = false;
            const visit = (n: ts.Node) => {
                const text = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) ? n.text : null;
                if (text !== null && /\p{L}{2,}\s+\p{L}{2,}/u.test(text)) found = true;
                ts.forEachChild(n, visit);
            };
            visit(sf);
            return found;
        };
        const files = repoFiles({ under: 'src/lib/interview/generators', extensions: ['.ts'] }).map(repoRelative);
        expect(files).toEqual(expect.arrayContaining(['src/lib/interview/generators/index.ts', 'src/lib/interview/generators/select.ts', 'src/lib/interview/generators/wording.ts']));
        const worded = files.filter(sentenceIn);
        expect(worded).toEqual(['src/lib/interview/generators/wording.ts']);
        expect(worded.filter((f) => !covered(f))).toEqual([]);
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
