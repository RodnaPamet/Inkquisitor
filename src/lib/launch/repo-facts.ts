/**
 * What the repository answers for the launch checklist's REPO and RECORD gates (`checklist.ts`, `RepoFacts`): every
 * interview pack and every model feature's D11 gate judged by the very functions production calls, in PRODUCTION'S
 * mode (`'model'`: only a real model's record counts); the trademark brief and the launch record AS COMMITTED; and what
 * git says of the commit counsel signed off.
 *
 * READ FROM HEAD, never the working tree: the launch record and the trademark brief are read with
 * `git cat-file blob HEAD:<path>`, and repository evidence counts only when it is a regular file in HEAD's tree (not
 * untracked, ignored, a directory or a symlink). A record or sign-off is therefore judged as it was reviewed and
 * merged; an edit not yet committed is not read, and the report says so when there is one.
 *
 * The gates, the pack judge and git are parameters so the tests hand in fixtures; the script passes the real ones.
 */
import type { GateReport } from '@/lib/evals/record-gate-reports';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import type { RepoFacts, TrademarkCommitStanding } from './checklist';
import { APPLY_TIME_VARIABLES, COMPOSE_FILE, ComposeEnvError, composeServiceEnvironment } from './compose-env';
import { realGit, type GitRunner } from './git';
import { trademarkSignOffCommit } from './review-docs';

/** Production's mode, the one the checklist judges in (D11: never structural). */
export const LAUNCH_RECORD_MODE: PackRecordMode = 'model';

export const LAUNCH_RECORD_PATH = 'docs/launch-reviews/launch-record.json';
export const TRADEMARK_REVIEW_PATH = 'docs/launch-reviews/trademark-review.md';

/**
 * What counsel reviewed (D41): the framework-name list and its scan, and the wording that scan reads — the packs, the
 * bible templates, the readiness model, the materials' vocabulary, the sample book, the message catalogue and the help
 * site. A change to any of them after the sign-off's commit means the sign-off no longer covers what ships.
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
    'messages',
    'docs/user',
];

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

/** What git says of the commit the trademark sign-off names. */
export function trademarkCommitStanding(root: string, sha: string, git: GitRunner = realGit): TrademarkCommitStanding {
    if (git(['cat-file', '-e', `${sha}^{commit}`], root).code !== 0) return { standing: 'NOT_A_COMMIT' };
    const ancestor = git(['merge-base', '--is-ancestor', sha, 'HEAD'], root).code;
    if (ancestor === 1) return { standing: 'NOT_IN_HISTORY' };
    if (ancestor !== 0) return { standing: 'UNANSWERED' };
    const diff = git(['diff', '--name-only', '--no-renames', sha, 'HEAD', '--', ...TRADEMARK_REVIEWED_PATHS], root);
    if (diff.code !== 0) return { standing: 'UNANSWERED' };
    const changed = diff.stdout.split('\n').filter(Boolean);
    return changed.length ? { standing: 'REVIEWED_PATHS_CHANGED', changed } : { standing: 'COVERS' };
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
    const trademarkReview = readAtHead(src.repoRoot, TRADEMARK_REVIEW_PATH, git);
    const legalPagesDraft = legalPagesDraftIn(readAtHead(src.repoRoot, LEGAL_STATUS_PATH, git));
    const backupsInService = backupsInServiceIn(readAtHead(src.repoRoot, BACKUPS_STATUS_PATH, git));
    const sha = trademarkReview === null ? null : trademarkSignOffCommit(trademarkReview);
    return {
        packs,
        featureGates,
        trademarkReview,
        trademarkCommit: sha === null ? null : trademarkCommitStanding(src.repoRoot, sha, git),
        deployment: deploymentFacts(src.repoRoot, git),
        legalPagesDraft,
        backupsInService,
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
