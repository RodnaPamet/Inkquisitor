/**
 * THE PATTERN FEATURE IS RELEASED ONLY WHERE ITS RELEASE IS ALLOWED (Phase 8; D51, D65). `PATTERNS_RELEASED` turns true
 * in a commit of its own (8.H); this test fails that commit unless at it counsel's pattern sign-off stands over
 * `PATTERN_REVIEWED_PATHS`, the launch record holds a passing penetration test (7.H item 1, its `pen-test` entry) and
 * counsel's launch sign-off stands in the trademark brief's Sign-off table (7.H item 12, the `trademark-review` REPO
 * gate, which the launch record holds no entry for), each judged as the launch checklist judges it
 * (`patternReleaseRefusals`).
 *
 * At HEAD the judgement takes "today" from HEAD's own commit time (UTC), never the clock: whether a commit may release
 * the feature is a fact about that commit, and running the test again later gives the same answer.
 *
 * TWO CONSEQUENCES 8.H must plan for, both stated here so neither is found at the release:
 *   - Git must hold the history back to the commit counsel signed off. A shallow checkout answers "not a commit" for
 *     both briefs (REVIEW_COMMIT_NOT_FOUND) and the test fails closed, and CI's checkouts are depth 1 today, so the Test
 *     job's checkout needs the full history (`fetch-depth: 0`, with the matching `ci-workflow.test.ts` change) before
 *     the release commit can pass. While the constant is true the HEAD test refuses a shallow checkout by that name.
 *   - The judgement is of every commit while the constant stays true, not of the release commit alone: a later commit
 *     whose launch record holds a penetration test older than the launch checklist's bound, or that changes wording
 *     either sign-off covers without a new sign-off, fails Test until it is answered. Whether that is wanted, or only a
 *     commit that changes the constant should be judged, is the owner's question.
 *
 * The planted cases build a scratch repository with real git, so every answer below is git's own: a sign-off missing,
 * naming a commit off the history or not a commit at all, the pattern wording changed since it, and each launch record
 * missing or failing, each refused by name; and with all of them in place, nothing.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PATTERNS_RELEASED } from '@/lib/patterns/release';
import { PATTERN_RELEASE_GATES, patternReleaseRefusals, patternReleaseRefusalText } from '@/lib/launch/pattern-release';
import { LAUNCH_GATES, REASON_TEXT } from '@/lib/launch/checklist';
import { realGit } from '@/lib/launch/git';
import { utcToday } from '@/lib/launch/dates';
import { LAUNCH_RECORD_FORMAT } from '@/lib/launch/record';
import { LAUNCH_RECORD_PATH, PATTERN_REVIEW_PATH, TRADEMARK_REVIEW_PATH } from '@/lib/launch/repo-facts';
import { DONE_TRADEMARK_REVIEW, fullRecord, TEST_OWNER, TODAY } from '../../helpers/launch';
import { REPO_ROOT } from '../../helpers/repo-files';

describe('PATTERNS_RELEASED at HEAD', () => {
    it('is true only where nothing refuses the release (every refusal is named when one stands)', async () => {
        // A shallow checkout holds no commit counsel signed off, so every sign-off would read "not a commit": say why first.
        const shallow = realGit(['rev-parse', '--is-shallow-repository'], REPO_ROOT).stdout.trim() === 'true';
        if (PATTERNS_RELEASED) expect(shallow ? ['this checkout is shallow: the release is judged over the history back to counsel\'s sign-offs, so check out with fetch-depth: 0'] : []).toEqual([]);
        const committedAt = Number(realGit(['show', '-s', '--format=%ct', 'HEAD'], REPO_ROOT).stdout.trim());
        expect(Number.isInteger(committedAt) && committedAt > 0).toBe(true);
        const refusals = await patternReleaseRefusals(REPO_ROOT, { today: utcToday(new Date(committedAt * 1000)) });
        for (const r of refusals) {
            expect(PATTERN_RELEASE_GATES).toContain(r.gate);
            expect(REASON_TEXT[r.code]).toEqual(expect.any(String));
        }
        if (PATTERNS_RELEASED) expect(refusals.map(patternReleaseRefusalText)).toEqual([]);
    });

    it('is a plain boolean constant in a module that imports nothing', () => {
        const source = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/patterns/release.ts'), 'utf8');
        expect(source).toMatch(/^export const PATTERNS_RELEASED: boolean = (?:true|false);$/m);
        expect(source).not.toMatch(/^\s*import\b|\brequire\(|\bimport\(/m);
        expect(typeof PATTERNS_RELEASED).toBe('boolean');
    });
});

/** A scratch repository where counsel has signed off both briefs and the penetration test is recorded and passing. */
function releasedRepo() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pattern-release-'));
    const run = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const write = (rel: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        fs.writeFileSync(path.join(root, rel), text);
    };
    const commit = (message: string) => {
        run('add', '-A');
        run('-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '--allow-empty', '-m', message);
        return run('rev-parse', 'HEAD');
    };
    run('init', '-q');
    run('config', 'user.email', 'release-test@example.invalid');
    run('config', 'user.name', 'Release test');
    for (const f of ['messages/en.json', 'messages/patterns/en.json', 'docs/user/index.md', 'docs/user/patterns.md', 'src/lib/patterns/vocabulary.ts', 'src/lib/patterns/relations/role-kinds.json']) {
        write(f, 'the wording counsel read\n');
    }
    const reviewed = commit('the wording counsel reviewed');
    const signedOff = (title: string, sha: string) => DONE_TRADEMARK_REVIEW.replace('# Trademark review', `# ${title}`).replace('0123abc', sha);
    const penTest = fullRecord().gates['pen-test'] as Record<string, unknown>;
    const record = (gates: Record<string, unknown>) => JSON.stringify({ format: LAUNCH_RECORD_FORMAT, gates }, null, 4) + '\n';
    write(TRADEMARK_REVIEW_PATH, signedOff('Trademark review', reviewed));
    write(PATTERN_REVIEW_PATH, signedOff('Pattern review', reviewed));
    write(LAUNCH_RECORD_PATH, record({ 'pen-test': penTest }));
    commit('the sign-offs and the record');
    const refusals = () => patternReleaseRefusals(root, { today: TODAY, owner: TEST_OWNER });
    return { root, run, write, commit, reviewed, signedOff, penTest, record, refusals, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

describe('patternReleaseRefusals (a scratch repository, real git)', () => {
    let repo: ReturnType<typeof releasedRepo>;
    beforeEach(() => {
        repo = releasedRepo();
    });
    afterEach(() => repo.remove());

    it('with both sign-offs standing and the penetration test passing, nothing refuses', async () => {
        expect(await repo.refusals()).toEqual([]);
    });

    it('the pattern brief as committed here, unsigned, refuses; so does no brief at all', async () => {
        repo.write(PATTERN_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, PATTERN_REVIEW_PATH), 'utf8'));
        repo.commit('the brief as it stands');
        expect(await repo.refusals()).toEqual([{ gate: 'pattern-review', code: 'REVIEW_NOT_SIGNED_OFF', detail: 'counsel' }]);
        repo.run('rm', '-q', PATTERN_REVIEW_PATH);
        repo.commit('no brief');
        expect(await repo.refusals()).toEqual([{ gate: 'pattern-review', code: 'REVIEW_MISSING' }]);
    });

    it('a sign-off naming a commit off HEAD\'s history, or no commit at all, refuses', async () => {
        repo.run('checkout', '-q', '-b', 'elsewhere');
        repo.write('src/lib/patterns/vocabulary.ts', 'a branch never merged\n');
        const offHistory = repo.commit('elsewhere');
        repo.run('checkout', '-q', '-');
        repo.write(PATTERN_REVIEW_PATH, repo.signedOff('Pattern review', offHistory));
        repo.commit('signed off a commit that does not ship');
        expect(await repo.refusals()).toEqual([{ gate: 'pattern-review', code: 'REVIEW_COMMIT_NOT_IN_HISTORY' }]);
        repo.write(PATTERN_REVIEW_PATH, repo.signedOff('Pattern review', '0000000deadbeef0000000000000000000000000'));
        repo.commit('signed off no commit');
        expect(await repo.refusals()).toEqual([{ gate: 'pattern-review', code: 'REVIEW_COMMIT_NOT_FOUND' }]);
    });

    it('pattern wording changed since the sign-off refuses the pattern brief alone; the launch\'s wording, the trademark one alone', async () => {
        repo.write('messages/patterns/en.json', 'reworded\n');
        repo.write('src/lib/patterns/relations/role-kinds.json', 'reworded\n');
        repo.commit('pattern wording changed');
        expect(await repo.refusals()).toEqual([{ gate: 'pattern-review', code: 'REVIEW_STALE', detail: '2 file(s) changed: messages/patterns/en.json, src/lib/patterns/relations/role-kinds.json' }]);
        repo.write('messages/patterns/en.json', 'the wording counsel read\n');
        repo.write('src/lib/patterns/relations/role-kinds.json', 'the wording counsel read\n');
        repo.write('messages/en.json', 'reworded\n');
        repo.commit('pattern wording put back; the launch wording changed');
        expect(await repo.refusals()).toEqual([{ gate: 'trademark-review', code: 'REVIEW_STALE', detail: '1 file(s) changed: messages/en.json' }]);
    });

    it('no penetration test recorded, or one with findings still open, refuses', async () => {
        repo.write(LAUNCH_RECORD_PATH, repo.record({}));
        repo.commit('no pen test');
        expect(await repo.refusals()).toEqual([{ gate: 'pen-test', code: 'NOT_RECORDED' }]);
        repo.write(LAUNCH_RECORD_PATH, repo.record({ 'pen-test': { ...repo.penTest, mediumOpen: 1 } }));
        repo.commit('a medium finding open');
        expect(await repo.refusals()).toEqual([{ gate: 'pen-test', code: 'PEN_TEST_FINDINGS_OPEN', detail: '0 high, 1 medium open' }]);
    });

    it('the penetration test is judged as the checklist judges it: its age, its signer, and a record file that reads', async () => {
        repo.write(LAUNCH_RECORD_PATH, repo.record({ 'pen-test': { ...repo.penTest, reportDate: '2025-11-20' } }));
        repo.commit('a year-old test');
        expect(await repo.refusals()).toEqual([{ gate: 'pen-test', code: 'STALE', detail: '385 days old; at most 365' }]);
        repo.write(LAUNCH_RECORD_PATH, repo.record({ 'pen-test': { ...repo.penTest, recordedBy: 'Somebody Else' } }));
        repo.commit('signed by another');
        expect((await repo.refusals()).map((r) => [r.gate, r.code])).toEqual([['pen-test', 'RECORD_INVALID']]);
        repo.write(LAUNCH_RECORD_PATH, '{ not json');
        repo.commit('not JSON');
        expect(await repo.refusals()).toEqual([{ gate: 'pen-test', code: 'RECORD_FILE_INVALID', detail: 'the launch record is not valid JSON' }]);
    });

    it('counsel\'s trademark sign-off missing refuses', async () => {
        repo.write(TRADEMARK_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, TRADEMARK_REVIEW_PATH), 'utf8'));
        repo.commit('the trademark brief as it stands');
        expect(await repo.refusals()).toEqual([{ gate: 'trademark-review', code: 'REVIEW_NOT_SIGNED_OFF', detail: 'counsel' }]);
        repo.run('rm', '-q', TRADEMARK_REVIEW_PATH);
        repo.commit('no trademark brief');
        expect(await repo.refusals()).toEqual([{ gate: 'trademark-review', code: 'REVIEW_MISSING' }]);
    });

    it('counsel\'s trademark sign-off is the brief\'s table, never a launch record entry: one written there makes the record invalid', async () => {
        expect(LAUNCH_GATES.filter((g) => g.id === 'pen-test' || g.id === 'trademark-review').map((g) => [g.id, g.kind])).toEqual([
            ['pen-test', 'RECORD'],
            ['trademark-review', 'REPO'],
        ]);
        const entry = { recordedBy: TEST_OWNER, recordedAt: TODAY, counsel: 'A. Counsel', commit: repo.reviewed };
        repo.write(LAUNCH_RECORD_PATH, repo.record({ 'pen-test': repo.penTest, 'trademark-review': entry }));
        repo.commit('a trademark-review entry in the launch record');
        expect(await repo.refusals()).toEqual([{ gate: 'pen-test', code: 'RECORD_FILE_INVALID', detail: expect.stringContaining('unknown gate id "trademark-review"') }]);
    });

    it('reads what is committed: an uncommitted sign-off or record counts for nothing', async () => {
        repo.write(PATTERN_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, PATTERN_REVIEW_PATH), 'utf8'));
        repo.write(LAUNCH_RECORD_PATH, repo.record({}));
        repo.commit('unsigned, unrecorded');
        repo.write(PATTERN_REVIEW_PATH, repo.signedOff('Pattern review', repo.reviewed));
        repo.write(LAUNCH_RECORD_PATH, repo.record({ 'pen-test': repo.penTest }));
        expect(await repo.refusals()).toEqual([
            { gate: 'pattern-review', code: 'REVIEW_NOT_SIGNED_OFF', detail: 'counsel' },
            { gate: 'pen-test', code: 'NOT_RECORDED' },
        ]);
        repo.commit('signed and recorded');
        expect(await repo.refusals()).toEqual([]);
    });

    it('a shallow checkout holds neither signed-off commit, so it refuses both briefs, never passes them (fails closed)', async () => {
        const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'pattern-release-shallow-'));
        try {
            execFileSync('git', ['clone', '-q', '--depth', '1', `file://${repo.root}`, clone], { stdio: 'ignore' });
            expect(realGit(['rev-parse', '--is-shallow-repository'], clone).stdout.trim()).toBe('true');
            expect(await patternReleaseRefusals(clone, { today: TODAY, owner: TEST_OWNER })).toEqual([
                { gate: 'pattern-review', code: 'REVIEW_COMMIT_NOT_FOUND' },
                { gate: 'trademark-review', code: 'REVIEW_COMMIT_NOT_FOUND' },
            ]);
        } finally {
            fs.rmSync(clone, { recursive: true, force: true });
        }
    });

    it('a refusal is worded in plain English, the missing pattern brief as the pattern brief\'s', () => {
        expect(patternReleaseRefusalText({ gate: 'pattern-review', code: 'REVIEW_MISSING' })).toBe(`pattern-review: REVIEW_MISSING: The pattern review brief (${PATTERN_REVIEW_PATH}) is not committed at HEAD.`);
        expect(patternReleaseRefusalText({ gate: 'trademark-review', code: 'REVIEW_MISSING' })).toBe(`trademark-review: REVIEW_MISSING: ${REASON_TEXT.REVIEW_MISSING}`);
        expect(patternReleaseRefusalText({ gate: 'pen-test', code: 'PEN_TEST_FINDINGS_OPEN', detail: '0 high, 1 medium open' })).toBe(`pen-test: PEN_TEST_FINDINGS_OPEN (0 high, 1 medium open): ${REASON_TEXT.PEN_TEST_FINDINGS_OPEN}`);
    });

    it('everything wrong at once is every refusal, in gate order', async () => {
        repo.write(PATTERN_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, PATTERN_REVIEW_PATH), 'utf8'));
        repo.write(TRADEMARK_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, TRADEMARK_REVIEW_PATH), 'utf8'));
        repo.write(LAUNCH_RECORD_PATH, repo.record({}));
        repo.commit('nothing done');
        expect((await repo.refusals()).map((r) => r.gate)).toEqual([...PATTERN_RELEASE_GATES]);
    });
});
