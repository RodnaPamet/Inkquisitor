/**
 * GAME PROJECTS ARE RELEASED ONLY WHERE THEIR RELEASE IS ALLOWED (Phase 12; D74). `GAME_RELEASED` turns true in a commit
 * of its own (12.H); this test fails that commit unless at it counsel's game sign-off stands over `GAME_REVIEWED_PATHS`,
 * the launch record holds a passing penetration test (7.H item 1) and counsel's launch sign-off stands in the trademark
 * brief (7.H item 12), each judged as the launch checklist judges it (`gameReleaseRefusals`). The pattern feature's
 * release is held the same way, and `tests/unit/patterns/release.test.ts` states what both ask of the release commit:
 * the full history in the checkout, and every later commit judged while the constant stays true.
 *
 * At HEAD the judgement takes "today" from HEAD's own commit time (UTC), never the clock. The planted cases build a
 * scratch repository with real git, so every answer below is git's own.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { GAME_RELEASED } from '@/lib/game/release';
import { GAME_RELEASE_GATES, gameReleaseRefusals, gameReleaseRefusalText } from '@/lib/launch/game-release';
import { LAUNCH_GATES, REASON_TEXT } from '@/lib/launch/checklist';
import { realGit } from '@/lib/launch/git';
import { utcToday } from '@/lib/launch/dates';
import { LAUNCH_RECORD_FORMAT } from '@/lib/launch/record';
import { LAUNCH_RECORD_PATH, GAME_REVIEW_PATH, TRADEMARK_REVIEW_PATH } from '@/lib/launch/repo-facts';
import { DONE_TRADEMARK_REVIEW, fullRecord, TEST_OWNER, TODAY } from '../../helpers/launch';
import { REPO_ROOT } from '../../helpers/repo-files';

describe('GAME_RELEASED at HEAD', () => {
    it('is true only where nothing refuses the release (every refusal is named when one stands)', async () => {
        // A shallow checkout holds no commit counsel signed off, so every sign-off would read "not a commit": say why first.
        const shallow = realGit(['rev-parse', '--is-shallow-repository'], REPO_ROOT).stdout.trim() === 'true';
        if (GAME_RELEASED) expect(shallow ? ['this checkout is shallow: the release is judged over the history back to counsel\'s sign-offs, so check out with fetch-depth: 0'] : []).toEqual([]);
        const committedAt = Number(realGit(['show', '-s', '--format=%ct', 'HEAD'], REPO_ROOT).stdout.trim());
        expect(Number.isInteger(committedAt) && committedAt > 0).toBe(true);
        const refusals = await gameReleaseRefusals(REPO_ROOT, { today: utcToday(new Date(committedAt * 1000)) });
        for (const r of refusals) {
            expect(GAME_RELEASE_GATES).toContain(r.gate);
            expect(REASON_TEXT[r.code]).toEqual(expect.any(String));
        }
        if (GAME_RELEASED) expect(refusals.map(gameReleaseRefusalText)).toEqual([]);
    });

    it('is a plain boolean constant in a module that imports nothing', () => {
        const source = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/game/release.ts'), 'utf8');
        expect(source).toMatch(/^export const GAME_RELEASED: boolean = (?:true|false);$/m);
        expect(source).not.toMatch(/^\s*import\b|\brequire\(|\bimport\(/m);
        expect(typeof GAME_RELEASED).toBe('boolean');
    });
});

/** A scratch repository where counsel has signed off both briefs and the penetration test is recorded and passing. */
function releasedRepo() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'game-release-'));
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
    for (const f of ['messages/en.json', 'messages/game/en.json', 'docs/user/index.md', 'docs/user/game.md', 'src/lib/game/wording.ts', 'src/lib/bible/templates/game/quest.json']) {
        write(f, 'the wording counsel read\n');
    }
    const reviewed = commit('the wording counsel reviewed');
    const signedOff = (title: string, sha: string) => DONE_TRADEMARK_REVIEW.replace('# Trademark review', `# ${title}`).replace('0123abc', sha);
    const penTest = fullRecord().gates['pen-test'] as Record<string, unknown>;
    const record = (gates: Record<string, unknown>) => JSON.stringify({ format: LAUNCH_RECORD_FORMAT, gates }, null, 4) + '\n';
    write(TRADEMARK_REVIEW_PATH, signedOff('Trademark review', reviewed));
    write(GAME_REVIEW_PATH, signedOff('Game review', reviewed));
    write(LAUNCH_RECORD_PATH, record({ 'pen-test': penTest }));
    commit('the sign-offs and the record');
    const refusals = () => gameReleaseRefusals(root, { today: TODAY, owner: TEST_OWNER });
    return { root, run, write, commit, reviewed, signedOff, penTest, record, refusals, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

describe('gameReleaseRefusals (a scratch repository, real git)', () => {
    let repo: ReturnType<typeof releasedRepo>;
    beforeEach(() => {
        repo = releasedRepo();
    });
    afterEach(() => repo.remove());

    it('with both sign-offs standing and the penetration test passing, nothing refuses', async () => {
        expect(await repo.refusals()).toEqual([]);
    });

    it('the game brief as committed here, unsigned, refuses; so does no brief at all', async () => {
        repo.write(GAME_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, GAME_REVIEW_PATH), 'utf8'));
        repo.commit('the brief as it stands');
        expect(await repo.refusals()).toEqual([{ gate: 'game-review', code: 'REVIEW_NOT_SIGNED_OFF', detail: 'counsel' }]);
        repo.run('rm', '-q', GAME_REVIEW_PATH);
        repo.commit('no brief');
        expect(await repo.refusals()).toEqual([{ gate: 'game-review', code: 'REVIEW_MISSING' }]);
    });

    it('a sign-off naming a commit off HEAD\'s history, or no commit at all, refuses', async () => {
        repo.run('checkout', '-q', '-b', 'elsewhere');
        repo.write('src/lib/game/wording.ts', 'a branch never merged\n');
        const offHistory = repo.commit('elsewhere');
        repo.run('checkout', '-q', '-');
        repo.write(GAME_REVIEW_PATH, repo.signedOff('Game review', offHistory));
        repo.commit('signed off a commit that does not ship');
        expect(await repo.refusals()).toEqual([{ gate: 'game-review', code: 'REVIEW_COMMIT_NOT_IN_HISTORY' }]);
        repo.write(GAME_REVIEW_PATH, repo.signedOff('Game review', '0000000deadbeef0000000000000000000000000'));
        repo.commit('signed off no commit');
        expect(await repo.refusals()).toEqual([{ gate: 'game-review', code: 'REVIEW_COMMIT_NOT_FOUND' }]);
    });

    it('game wording changed since the sign-off refuses the game brief alone; the launch\'s wording, the trademark one alone', async () => {
        repo.write('messages/game/en.json', 'reworded\n');
        repo.write('src/lib/bible/templates/game/quest.json', 'reworded\n');
        repo.commit('game wording changed');
        expect(await repo.refusals()).toEqual([{ gate: 'game-review', code: 'REVIEW_STALE', detail: '2 file(s) changed: messages/game/en.json, src/lib/bible/templates/game/quest.json' }]);
        repo.write('messages/game/en.json', 'the wording counsel read\n');
        repo.write('src/lib/bible/templates/game/quest.json', 'the wording counsel read\n');
        repo.write('messages/en.json', 'reworded\n');
        repo.commit('game wording put back; the launch wording changed');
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
        repo.write(GAME_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, GAME_REVIEW_PATH), 'utf8'));
        repo.write(LAUNCH_RECORD_PATH, repo.record({}));
        repo.commit('unsigned, unrecorded');
        repo.write(GAME_REVIEW_PATH, repo.signedOff('Game review', repo.reviewed));
        repo.write(LAUNCH_RECORD_PATH, repo.record({ 'pen-test': repo.penTest }));
        expect(await repo.refusals()).toEqual([
            { gate: 'game-review', code: 'REVIEW_NOT_SIGNED_OFF', detail: 'counsel' },
            { gate: 'pen-test', code: 'NOT_RECORDED' },
        ]);
        repo.commit('signed and recorded');
        expect(await repo.refusals()).toEqual([]);
    });

    it('a shallow checkout holds neither signed-off commit, so it refuses both briefs, never passes them (fails closed)', async () => {
        const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'game-release-shallow-'));
        try {
            execFileSync('git', ['clone', '-q', '--depth', '1', `file://${repo.root}`, clone], { stdio: 'ignore' });
            expect(realGit(['rev-parse', '--is-shallow-repository'], clone).stdout.trim()).toBe('true');
            expect(await gameReleaseRefusals(clone, { today: TODAY, owner: TEST_OWNER })).toEqual([
                { gate: 'game-review', code: 'REVIEW_COMMIT_NOT_FOUND' },
                { gate: 'trademark-review', code: 'REVIEW_COMMIT_NOT_FOUND' },
            ]);
        } finally {
            fs.rmSync(clone, { recursive: true, force: true });
        }
    });

    it('a refusal is worded in plain English, the missing game brief as the game brief\'s', () => {
        expect(gameReleaseRefusalText({ gate: 'game-review', code: 'REVIEW_MISSING' })).toBe(`game-review: REVIEW_MISSING: The game review brief (${GAME_REVIEW_PATH}) is not committed at HEAD.`);
        expect(gameReleaseRefusalText({ gate: 'trademark-review', code: 'REVIEW_MISSING' })).toBe(`trademark-review: REVIEW_MISSING: ${REASON_TEXT.REVIEW_MISSING}`);
        expect(gameReleaseRefusalText({ gate: 'pen-test', code: 'PEN_TEST_FINDINGS_OPEN', detail: '0 high, 1 medium open' })).toBe(`pen-test: PEN_TEST_FINDINGS_OPEN (0 high, 1 medium open): ${REASON_TEXT.PEN_TEST_FINDINGS_OPEN}`);
    });

    it('everything wrong at once is every refusal, in gate order', async () => {
        repo.write(GAME_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, GAME_REVIEW_PATH), 'utf8'));
        repo.write(TRADEMARK_REVIEW_PATH, fs.readFileSync(path.join(REPO_ROOT, TRADEMARK_REVIEW_PATH), 'utf8'));
        repo.write(LAUNCH_RECORD_PATH, repo.record({}));
        repo.commit('nothing done');
        expect((await repo.refusals()).map((r) => r.gate)).toEqual([...GAME_RELEASE_GATES]);
    });
});
