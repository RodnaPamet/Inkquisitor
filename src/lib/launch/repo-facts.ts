/**
 * What the repository answers for the launch checklist's REPO and RECORD gates (`checklist.ts`, `RepoFacts`): every
 * interview pack and every model feature's D11 gate judged by the very functions production calls, in PRODUCTION'S
 * mode (`'model'`: only a real model's record counts); the trademark brief and the launch record AS COMMITTED; and what
 * git says of the commit counsel signed off.
 *
 * READ FROM HEAD, never the working tree: the launch record and the review briefs are read with
 * `git cat-file blob HEAD:<path>`, and repository evidence counts only when it is a regular file in HEAD's tree (not
 * untracked, ignored, a directory or a symlink). A record or sign-off is therefore judged as it was reviewed and
 * merged; an edit not yet committed is not read, and the report says so when there is one.
 *
 * The packs and the D11 records are the exception that cannot be read at HEAD: the very functions production calls
 * import them from the working tree. So the real-model-records gate is judged only on a working tree that matches HEAD
 * where they and everything that judges them live (`RECORD_GATE_INPUT_PATHS`, audit A-94): an uncommitted record, pack
 * or prompt fails it by name, and git that cannot say fails it too.
 *
 * The gates, the pack judge and git are parameters so the tests hand in fixtures; the script passes the real ones.
 */
import type { GateReport } from '@/lib/evals/record-gate-reports';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import type { RepoFacts, TrademarkCommitStanding } from './checklist';
import { parseLaunchRecord, type ParsedLaunchRecord } from './record';
import { LAUNCH_RECORD_OWNER } from './owner';
import { APPLY_TIME_VARIABLES, COMPOSE_FILE, ComposeEnvError, composeServiceEnvironment } from './compose-env';
import { realGit, type GitRunner } from './git';
import { trademarkSignOffCommit } from './review-docs';
import { webMemoryBudget, WebMemoryReadError } from './web-memory-budget';

/** Production's mode, the one the checklist judges in (D11: never structural). */
export const LAUNCH_RECORD_MODE: PackRecordMode = 'model';

export const LAUNCH_RECORD_PATH = 'docs/launch-reviews/launch-record.json';
export const TRADEMARK_REVIEW_PATH = 'docs/launch-reviews/trademark-review.md';

/**
 * What counsel reviewed (D41): the framework-name list and its scan, and the wording that scan reads — the packs, the
 * bible templates, the readiness model, the materials' vocabulary, the sample book, the questions code words (the
 * generators' `wording.ts`: their other files score and select and hold no wording, so a change to the arithmetic never
 * asks counsel to read again; `tests/unit/launch/repo-gates.test.ts` fails if one of them gains a sentence), the message
 * catalogue and the help site. A change to any of them after the sign-off's commit means the sign-off no longer covers
 * what ships. The pattern wording inside `messages` and `docs/user` is not among them: it is `PATTERN_REVIEWED_PATHS`,
 * which counsel signs off in a brief of its own (Phase 8, D51); nor is a game project's, inside `messages`, the bible
 * templates, the packs and `docs/user`: `GAME_REVIEWED_PATHS` (Phase 12, D74).
 */
export const TRADEMARK_REVIEWED_PATHS: readonly string[] = [
    'tests/helpers/banned-framework-terms.ts',
    'tests/unit/framework-names.test.ts',
    'src/lib/interview/packs',
    'src/lib/bible/templates',
    'src/lib/readiness',
    'src/lib/materials/vocabulary.ts',
    'src/lib/materials/store-limits.json',
    'src/lib/onboarding',
    'src/lib/interview/generators/wording.ts',
    'messages',
    'docs/user',
    // The help site's own wording: its sidebar labels and its description (the site title is the product's name).
    'site/manifest.json',
    'site/astro.config.mjs',
];

/** Counsel's brief for the pattern wording (Phase 8; D51, D65): the trademark brief's shape, signed off apart from it. */
export const PATTERN_REVIEW_PATH = 'docs/launch-reviews/pattern-review.md';

/**
 * What counsel reviews in the pattern wording (Phase 8; D51, D61; `docs/launch-reviews/pattern-review.md`): the pattern
 * message catalogue, the vocabulary, the reviewed tables (every file in `src/lib/patterns/relations/`, so a loader lives
 * outside it), the built-in catalogue's patterns, the PATTERNS generator's wording, the model-label refusal list, and
 * the help guide with the pattern how-tos. An entry is a file, a directory (every file under it), or the one glob: the
 * pattern how-tos are the files of `docs/user/how-to/` named `patterns-<topic>.md`, the convention 8.H names them by
 * (`*` stands for one or more characters of one path segment), so a how-to named otherwise would be the launch's to
 * review; `tests/unit/launch/repo-gates.test.ts` refuses a help page that reads as a pattern page and is not covered.
 *
 * EXCLUDED FROM `TRADEMARK_REVIEWED_PATHS`, though `messages` and `docs/user` hold some of them: each sign-off covers its
 * own wording, so a change to the pattern wording never asks counsel to review the launch's again, and the reverse
 * (`trademarkCommitStanding`, `patternCommitStanding`). Most of these are built by later subphases:
 * `tests/unit/framework-names.test.ts` scans each one the day it lands (it reads `isPatternReviewedPath`, so it is never
 * edited for one), and `tests/unit/launch/repo-gates.test.ts`, which neither sign-off covers, lists which are built yet.
 */
export const PATTERN_REVIEWED_PATHS: readonly string[] = [
    'messages/patterns/en.json',
    'src/lib/patterns/vocabulary.ts',
    'src/lib/patterns/relations',
    'src/lib/patterns/catalogue/patterns.json',
    // Each catalogue work's WORK.md: the translator, the translation's publication and the claim that the text is in the
    // public domain and outside the Licensed Work's grant (8.2). The texts beside it are the works' own words, not ours.
    'src/lib/patterns/catalogue/works/commedia/WORK.md',
    'src/lib/patterns/catalogue/works/odyssey/WORK.md',
    // Each catalogue work's reading and the owner's review of it (8.2): the patterns page shows the glosses of the moves
    // the owner kept, in the reading's words or the review's rewording, so they are our wording an author reads.
    'src/lib/patterns/catalogue/works/commedia/candidate.json',
    'src/lib/patterns/catalogue/works/commedia/review.json',
    'src/lib/patterns/catalogue/works/odyssey/candidate.json',
    'src/lib/patterns/catalogue/works/odyssey/review.json',
    'src/lib/patterns/wording.ts',
    'src/lib/patterns/label-refusals.ts',
    'docs/user/patterns.md',
    'docs/user/how-to/patterns-*.md',
];

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A glob entry as a pattern over whole paths: each `*` is one or more characters of one path segment. */
const globPattern = (entry: string): RegExp => new RegExp('^' + entry.split('*').map(escapeRegExp).join('[^/]+') + '$');

/** Whether a repository path is covered by a reviewed-path entry (a file, a directory, or a one-segment glob). */
export function reviewedPathCovers(entry: string, file: string): boolean {
    if (entry.includes('*')) return globPattern(entry).test(file);
    return file === entry || file.startsWith(`${entry}/`);
}

/** Whether a repository path is pattern wording counsel reviews apart from the launch's (`PATTERN_REVIEWED_PATHS`). */
export function isPatternReviewedPath(file: string): boolean {
    return PATTERN_REVIEWED_PATHS.some((entry) => reviewedPathCovers(entry, file));
}

/** Counsel's brief for a game project's wording (D74): the pattern brief's shape, signed off apart from both others. */
export const GAME_REVIEW_PATH = 'docs/launch-reviews/game-review.md';

/**
 * What counsel reviews in a game project's wording (12.1, D74; `docs/launch-reviews/game-review.md`): the game message
 * catalogue, the game kinds' templates and craft packs, the game's own checklist, the headings of its document, the
 * wording code gives, and the help guide with the game how-tos (named `game-<topic>.md`, the pattern how-tos'
 * convention). An entry is a file, a directory (every file under it) or that one glob. Several sit INSIDE the launch's
 * own reviewed directories (`src/lib/bible/templates`, `src/lib/interview/packs`, `messages`, `docs/user`), so they are
 * EXCLUDED from `TRADEMARK_REVIEWED_PATHS` as the pattern paths are: a game template never reopens the launch's
 * sign-off, and a changed STORY template still does. Most are built by later subphases of Phase 12:
 * `tests/unit/framework-names.test.ts` scans each the day it lands (it reads `isGameReviewedPath`), and
 * `tests/unit/launch/repo-gates.test.ts` lists which are built yet.
 */
export const GAME_REVIEWED_PATHS: readonly string[] = [
    'messages/game/en.json',
    'src/lib/bible/templates/game',
    'src/lib/interview/packs/game',
    // 12.5: the names of a game's four voices.
    'src/lib/interview/game-personas.ts',
    'src/lib/game/readiness',
    'src/lib/game/document/headings.ts',
    'src/lib/game/ink/wording.ts',
    'src/lib/game/wording.ts',
    'src/lib/game/asset/licences.json',
    // 14.6: the sentences of `CREDITS.md`, which an author hands on with a game.
    'src/lib/game/asset/credits.ts',
    'src/lib/game/dissection/vocabulary.ts',
    'src/lib/game/dissection/role-kinds.json',
    'src/lib/game/evidence/play-questions.json',
    'docs/user/game.md',
    'docs/user/how-to/game-*.md',
];

/** Whether a repository path is game wording counsel reviews apart from the launch's (`GAME_REVIEWED_PATHS`). */
export function isGameReviewedPath(file: string): boolean {
    return GAME_REVIEWED_PATHS.some((entry) => reviewedPathCovers(entry, file));
}

/**
 * The pathspecs git is asked with for the pattern wording. Git is asked with LITERAL pathspecs (`git.ts`), which turn
 * globs and pathspec magic off, so a glob entry is asked as the directory that holds it and the answer is narrowed to
 * `isPatternReviewedPath`; for the same reason the trademark diff's exclusion is made on git's answer, not in its
 * arguments (an `:(exclude)` would be read as a file name).
 */
export const PATTERN_REVIEWED_PATHSPECS: readonly string[] = PATTERN_REVIEWED_PATHS.map(literalPathspec);

/** The game wording's pathspecs, by the same rule. */
export const GAME_REVIEWED_PATHSPECS: readonly string[] = GAME_REVIEWED_PATHS.map(literalPathspec);

function literalPathspec(entry: string): string {
    return entry.includes('*') ? entry.slice(0, entry.lastIndexOf('/', entry.indexOf('*'))) : entry;
}

/** The deploy set (7.4): the files a release puts on the VM, one path a line. */
export const DEPLOY_SET_PATH = 'deploy/deploy-set.txt';
/**
 * What a release needs beyond the deploy set: the scripts run from a checkout and the three dispatch workflows
 * (publish the images, read the VM, change the VM).
 */
export const DEPLOYMENT_TOOLING: readonly string[] = [
    DEPLOY_SET_PATH,
    'deploy/apply.sh',
    'deploy/check-drift.sh',
    'deploy/vm-check/check.sh',
    '.github/workflows/app-images.yml',
    '.github/workflows/vm-check.yml',
    '.github/workflows/vm-apply.yml',
];

/** The Mac Mini's override of the compose file (7.4, D47): deploy/apply.sh adds it there. */
export const MAC_COMPOSE_FILE = 'deploy/docker-compose.mac.yml';

/**
 * The web container's memory on each host with the source readers at their worst (A-40's review), from the compose
 * files AS COMMITTED at HEAD and this code's reader bounds (`web-memory-budget.ts`).
 */
export function webMemoryFacts(root: string, git: GitRunner = realGit): RepoFacts['webMemory'] {
    const base = readAtHead(root, COMPOSE_FILE, git);
    const mac = readAtHead(root, MAC_COMPOSE_FILE, git);
    if (base === null || mac === null) return { problem: `${base === null ? COMPOSE_FILE : MAC_COMPOSE_FILE} is not committed at HEAD` };
    try {
        return { hosts: webMemoryBudget(base, mac) };
    } catch (err) {
        if (err instanceof WebMemoryReadError) return { problem: err.code };
        throw err;
    }
}

/** The deployment files committed at HEAD (7.4): which are missing, and whether the compose file reads. */
export function deploymentFacts(root: string, git: GitRunner = realGit): RepoFacts['deployment'] {
    const committed = committedRegularFiles(root, git);
    const set = readAtHead(root, DEPLOY_SET_PATH, git);
    const listed = set === null ? [] : set.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));
    const wanted = [...new Set([...DEPLOYMENT_TOOLING, ...listed])];
    // A listed directory takes every file under it: it is present when HEAD holds at least one file there.
    const present = (rel: string) => committed.has(rel) || [...committed].some((f) => f.startsWith(`${rel.replace(/\/$/, '')}/`));
    const missing = wanted.filter((rel) => !present(rel));
    let composeProblem: string | null = null;
    const compose = readAtHead(root, COMPOSE_FILE, git);
    if (compose === null) composeProblem = 'COMPOSE_UNREADABLE';
    else {
        try {
            composeServiceEnvironment(compose, { ...APPLY_TIME_VARIABLES });
        } catch (err) {
            composeProblem = err instanceof ComposeEnvError ? err.code : 'COMPOSE_UNREADABLE';
        }
    }
    return { missing, composeProblem };
}

/**
 * Where the interview packs, the D11 evaluation records and every module that judges them live: the import closure of
 * `GATE_REPORTS`, `getPacks` and `packMounts` (a test walks it and holds it inside these paths), with the packs' files.
 */
export const RECORD_GATE_INPUT_PATHS: readonly string[] = ['src/lib', 'src/env.ts', 'src/env-schema.ts'];

/**
 * The paths under `paths` whose working copy differs from HEAD — modified, staged, deleted, or untracked and not
 * ignored — or null when git cannot say (fail closed). Names only.
 */
export function uncommittedUnder(root: string, paths: readonly string[], git: GitRunner = realGit): string[] | null {
    const r = git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--', ...paths], root);
    if (r.code !== 0) return null;
    return r.stdout.split('\0').filter((e) => e.length > 3).map((e) => e.slice(3));
}

export interface RepoFactSources {
    repoRoot: string;
    gateReports: Readonly<Record<string, GateReport>>;
    /** Every pack's verdict under a mode: `{ name, ok, reason? }`. */
    packVerdicts: (mode: PackRecordMode) => Promise<Array<{ name: string; ok: boolean; reason?: string }>>;
    git?: GitRunner;
}

/** A committed file's text at HEAD, or null when HEAD holds no such file. */
export function readAtHead(root: string, rel: string, git: GitRunner = realGit): string | null {
    const r = git(['cat-file', 'blob', `HEAD:${rel}`], root);
    return r.code === 0 ? r.stdout : null;
}

/** Whether the working tree's copy of a committed file differs from HEAD's (an edit the checklist does not read). */
export function differsFromHead(root: string, rel: string, git: GitRunner = realGit): boolean {
    return git(['diff', '--quiet', 'HEAD', '--', rel], root).code !== 0;
}

/** The regular files of HEAD's tree (symlinks, which have mode 120000, and submodules are not among them). */
export function committedRegularFiles(root: string, git: GitRunner = realGit): ReadonlySet<string> {
    const r = git(['ls-tree', '-r', '-z', 'HEAD'], root);
    if (r.code !== 0) return new Set();
    const files = new Set<string>();
    for (const entry of r.stdout.split('\0')) {
        const tab = entry.indexOf('\t');
        if (tab < 0) continue;
        const [mode, type] = entry.slice(0, tab).split(' ');
        if (type === 'blob' && (mode === '100644' || mode === '100755')) files.add(entry.slice(tab + 1));
    }
    return files;
}

/** Whether a record's repository-path evidence is a regular file committed at HEAD. */
export function repoPathCommittedAt(root: string, git: GitRunner = realGit): (rel: string) => boolean {
    let files: ReadonlySet<string> | null = null;
    return (rel) => {
        files ??= committedRegularFiles(root, git);
        return files.has(rel);
    };
}

/**
 * What git says of a reviewed commit: whether it is a commit, in HEAD's history, and which of the reviewed files have
 * changed between it and HEAD (asked of `pathspecs`, then narrowed to the files `counts`).
 *
 * The names are asked NUL-terminated (`-z`), so each is the file's own name: without it git prints a name holding a
 * non-ASCII byte, a quote, a backslash or a control character C-quoted (`"docs/user/how-to/patterns-caf\303\251.md"`),
 * which `counts` would judge as some other path, and the narrowing would then drop a changed pattern file (a COVERS
 * that is false) and hand it to the launch's standing instead.
 */
function reviewedCommitStanding(root: string, sha: string, pathspecs: readonly string[], counts: (file: string) => boolean, git: GitRunner): TrademarkCommitStanding {
    if (git(['cat-file', '-e', `${sha}^{commit}`], root).code !== 0) return { standing: 'NOT_A_COMMIT' };
    const ancestor = git(['merge-base', '--is-ancestor', sha, 'HEAD'], root).code;
    if (ancestor === 1) return { standing: 'NOT_IN_HISTORY' };
    if (ancestor !== 0) return { standing: 'UNANSWERED' };
    const diff = git(['diff', '--name-only', '-z', '--no-renames', sha, 'HEAD', '--', ...pathspecs], root);
    if (diff.code !== 0) return { standing: 'UNANSWERED' };
    const changed = diff.stdout.split('\0').filter(Boolean).filter(counts);
    return changed.length ? { standing: 'REVIEWED_PATHS_CHANGED', changed } : { standing: 'COVERS' };
}

/**
 * Studying games (Phase 17.1; D81): counsel signs the rights matrix CELL BY CELL, in a brief of its own. What a cell's
 * sign-off covers is the RULES a cell is judged by and the codes an author is refused by (their wording is
 * `messages/game/en.json`, under the game review's sign-off, `GAME_REVIEWED_PATHS`), never the matrix itself
 * (`src/lib/game/evidence/rights.ts`): opening a cell is an edit of that file made AFTER the commit counsel read, so
 * were it listed here no sign-off could ever stand. `src/lib/launch/study-rights.ts` judges each cell.
 */
export const STUDY_REVIEW_PATH = 'docs/launch-reviews/game-study-review.md';
export const STUDY_REVIEWED_PATHS: readonly string[] = ['src/lib/game/evidence/acts.ts', 'src/lib/game/evidence/vocabulary.ts'];

/** What git says of the commit a cell's sign-off names (`STUDY_REVIEWED_PATHS`): the trademark sign-off's own rules. */
export function studyCommitStanding(root: string, sha: string, git: GitRunner = realGit): TrademarkCommitStanding {
    return reviewedCommitStanding(root, sha, STUDY_REVIEWED_PATHS, (file) => STUDY_REVIEWED_PATHS.includes(file), git);
}

/** What git says of the commit the trademark sign-off names: neither the pattern wording (D51) nor a game's (D74) is the launch's. */
export function trademarkCommitStanding(root: string, sha: string, git: GitRunner = realGit): TrademarkCommitStanding {
    return reviewedCommitStanding(root, sha, TRADEMARK_REVIEWED_PATHS, (file) => !isPatternReviewedPath(file) && !isGameReviewedPath(file), git);
}

/** What git says of the commit counsel's pattern sign-off names (`PATTERN_REVIEWED_PATHS`, D51, D65): the same rules. */
export function patternCommitStanding(root: string, sha: string, git: GitRunner = realGit): TrademarkCommitStanding {
    return reviewedCommitStanding(root, sha, PATTERN_REVIEWED_PATHSPECS, isPatternReviewedPath, git);
}

/** What git says of the commit counsel's game sign-off names (`GAME_REVIEWED_PATHS`, D74): the same rules. */
export function gameCommitStanding(root: string, sha: string, git: GitRunner = realGit): TrademarkCommitStanding {
    return reviewedCommitStanding(root, sha, GAME_REVIEWED_PATHSPECS, isGameReviewedPath, git);
}

/** The trademark brief as committed at HEAD, and what git says of the commit its newest sign-off names. */
export function trademarkFacts(root: string, git: GitRunner = realGit): Pick<RepoFacts, 'trademarkReview' | 'trademarkCommit'> {
    const trademarkReview = readAtHead(root, TRADEMARK_REVIEW_PATH, git);
    const sha = trademarkReview === null ? null : trademarkSignOffCommit(trademarkReview);
    return { trademarkReview, trademarkCommit: sha === null ? null : trademarkCommitStanding(root, sha, git) };
}

/**
 * The launch record as committed at HEAD, parsed for `today` as the checklist parses it: a record HEAD does not hold,
 * or that is not JSON, is a file problem that fails every RECORD gate.
 */
export function readLaunchRecordAtHead(root: string, today: string, git: GitRunner = realGit, owner: string | null = LAUNCH_RECORD_OWNER): ParsedLaunchRecord {
    const text = readAtHead(root, LAUNCH_RECORD_PATH, git);
    let raw: unknown;
    try {
        if (text === null) throw new Error('absent');
        raw = JSON.parse(text);
    } catch (err) {
        const why = text === null ? 'is not committed at HEAD' : err instanceof SyntaxError ? 'is not valid JSON' : 'cannot be read';
        return { ...parseLaunchRecord(null, today, owner), fileProblems: [`the launch record ${why}`] };
    }
    return parseLaunchRecord(raw, today, owner);
}

export async function gatherRepoFacts(src: RepoFactSources): Promise<RepoFacts> {
    const git = src.git ?? realGit;
    let packs: RepoFacts['packs'];
    try {
        const verdicts = await src.packVerdicts(LAUNCH_RECORD_MODE);
        packs = { total: verdicts.length, refused: verdicts.filter((v) => !v.ok).map((v) => ({ name: v.name, reason: v.reason ?? 'REFUSED' })) };
    } catch (err) {
        packs = { unreadable: err instanceof Error ? err.name : 'Error' };
    }
    const featureGates: RepoFacts['featureGates'] = [];
    for (const [feature, report] of Object.entries(src.gateReports)) {
        try {
            featureGates.push({ feature, report: await report(LAUNCH_RECORD_MODE) });
        } catch (err) {
            featureGates.push({ feature, report: `the gate could not be read (${err instanceof Error ? err.name : 'Error'})` });
        }
    }
    const legalPagesDraft = legalPagesDraftIn(readAtHead(src.repoRoot, LEGAL_STATUS_PATH, git));
    const backupsInService = backupsInServiceIn(readAtHead(src.repoRoot, BACKUPS_STATUS_PATH, git));
    return {
        packs,
        featureGates,
        ...trademarkFacts(src.repoRoot, git),
        deployment: deploymentFacts(src.repoRoot, git),
        recordInputsUncommitted: uncommittedUnder(src.repoRoot, RECORD_GATE_INPUT_PATHS, git),
        legalPagesDraft,
        backupsInService,
        webMemory: webMemoryFacts(src.repoRoot, git),
    };
}

/** Where the backups switch is committed (D47). */
export const BACKUPS_STATUS_PATH = 'src/lib/legal/backups.ts';

/**
 * Whether backups are in service, as COMMITTED at HEAD (`BACKUPS_IN_SERVICE`, D47). Fails closed: a missing file or a
 * line this cannot read is "not in service".
 */
export function backupsInServiceIn(source: string | null): boolean {
    const m = source === null ? null : /^export const BACKUPS_IN_SERVICE(?:: boolean)? = (true|false);$/m.exec(source);
    return m ? m[1] === 'true' : false;
}

/** Where the public pages' draft switch is committed (Phase 7.4). */
export const LEGAL_STATUS_PATH = 'src/lib/legal/status.ts';

/**
 * Whether the public pages are still drafts, as COMMITTED at HEAD (`LEGAL_PAGES_DRAFT`, Phase 7.4). Fails closed: a
 * missing file or a line this cannot read is a draft.
 */
export function legalPagesDraftIn(source: string | null): boolean {
    const m = source === null ? null : /^export const LEGAL_PAGES_DRAFT(?:: boolean)? = (true|false);$/m.exec(source);
    return m ? m[1] !== 'false' : true;
}
