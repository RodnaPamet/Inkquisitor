/**
 * WHAT STANDS BETWEEN A CELL OF THE RIGHTS MATRIX AND ITS OPENING (Phase 17.1; D81). The matrix
 * (`src/lib/game/evidence/rights.ts`) is five grounds by nine acts; a cell that waits for counsel is opened only by
 * counsel's own row for THAT cell in `docs/launch-reviews/game-study-review.md`, never by a decision of ours and never
 * by one sign-off for the whole table. `tests/unit/game/study-rights.test.ts` asks this at HEAD and fails a commit that
 * opens such a cell while its row does not stand.
 *
 * A row is read with the trademark brief's own rules (`judgeTrademarkReview`: counsel's name and never an address, the
 * date, the commit reviewed, the changes asked for and the pull request that made them), and its commit is asked of git
 * with the same standing (`studyCommitStanding`: a commit, in HEAD's history, and nothing of the rules counsel read
 * changed since). Everything is read AS COMMITTED at HEAD; `today` is passed in; nothing here reads a clock.
 *
 * A CELL THE OWNER OPENS (D81's and Q30's, `OWNER` in the matrix) has no file to sign: it is opened by the owner's
 * recorded decision, in a reviewed change that edits the matrix and the test's written-out table together.
 */
import { cellName, RIGHTS_MATRIX, STUDY_ACTS, STUDY_BASES, type CellState, type RightsCell, type StudyAct, type StudyBasis } from '@/lib/game/evidence/rights';
import { realGit, type GitRunner } from './git';
import { readAtHead, STUDY_REVIEW_PATH, studyCommitStanding } from './repo-facts';
import { judgeTrademarkReview, tableAfterHeading, trademarkSignOffCommit } from './review-docs';

/**
 * THE CELLS COUNSEL MUST SIGN before any of them may be ALLOW: written out here, not read off the matrix, because a
 * cell that was opened no longer says in the matrix that it once waited. A new COUNSEL cell joins this list (the test
 * holds the matrix's COUNSEL cells to be among them), and none ever leaves it.
 */
export const COUNSEL_CELLS: ReadonlyArray<readonly [StudyBasis, StudyAct]> = [
    ['OBSERVE_ONLY', 'SCREEN_CAPTURE'],
    ['OBSERVE_ONLY', 'PLAIN_FILES'],
    ['OBSERVE_ONLY', 'MOD_KIT_DATA'],
    ['OBSERVE_ONLY', 'CONTAINER_DATA'],
    ['OBSERVE_ONLY', 'SAVE_FILES'],
];

export type StudyCellRefusalCode =
    | 'BRIEF_MISSING'
    | 'TABLE_MISSING'
    | 'CELL_NOT_SIGNED'
    | 'SIGN_OFF_INCOMPLETE'
    | 'NAME_IS_EMAIL'
    | 'DATE_INVALID'
    | 'COMMIT_INVALID'
    | 'CHANGES_NOT_DONE'
    | 'PULL_REQUEST_INVALID'
    | 'NOT_A_COMMIT'
    | 'NOT_IN_HISTORY'
    | 'UNANSWERED'
    | 'REVIEWED_PATHS_CHANGED';

export interface StudyCellRefusal {
    /** `cellName`: "OBSERVE_ONLY / PLAIN_FILES". */
    cell: string;
    code: StudyCellRefusalCode;
}

export interface StudyCellOptions {
    today: string;
    git?: GitRunner;
    /** The matrix judged: the product's own unless a test hands in one with a cell opened. */
    matrix?: Readonly<Record<StudyBasis, Readonly<Record<StudyAct, RightsCell>>>>;
}

/** The newest row the brief holds for a cell, without the cell's own column; null when it holds none that says anything. */
function rowFor(rows: string[][], cell: string): string[] | null {
    const mine = rows.filter((r) => (r[0] ?? '').replace(/`/g, '').trim() === cell);
    const last = mine[mine.length - 1];
    return last && last.slice(1).some((c) => c.trim() !== '') ? last.slice(1) : null;
}

/** One cell's row as a Sign-off table of its own, so that the trademark brief's judge reads it by its own rules. */
const asSignOff = (row: readonly string[]): string => `## Sign-off\n\n| Counsel | Date | Commit reviewed | Changes asked for | Done (pull request) |\n|---|---|---|---|---|\n| ${row.join(' | ')} |\n`;

/**
 * Every refusal standing between an OPENED cell of `COUNSEL_CELLS` and its opening, at `root`'s HEAD; empty when every
 * such cell that is ALLOW has its row, and always empty while none is.
 */
export function studyCellRefusals(root: string, options: StudyCellOptions): StudyCellRefusal[] {
    const git = options.git ?? realGit;
    const matrix = options.matrix ?? RIGHTS_MATRIX;
    const opened = COUNSEL_CELLS.filter(([basis, act]) => matrix[basis][act].state === 'ALLOW');
    if (opened.length === 0) return [];
    const brief = readAtHead(root, STUDY_REVIEW_PATH, git);
    const rows = brief === null ? null : tableAfterHeading(brief, 'Sign-off');
    const out: StudyCellRefusal[] = [];
    for (const [basis, act] of opened) {
        const cell = cellName(basis, act);
        if (brief === null) out.push({ cell, code: 'BRIEF_MISSING' });
        else if (rows === null) out.push({ cell, code: 'TABLE_MISSING' });
        else {
            const row = rowFor(rows, cell);
            if (row === null) {
                out.push({ cell, code: 'CELL_NOT_SIGNED' });
                continue;
            }
            const signOff = asSignOff(row);
            const verdict = judgeTrademarkReview(signOff, options.today);
            for (const problem of verdict.problems) out.push({ cell, code: problem.code === 'NOT_SIGNED_OFF' ? 'CELL_NOT_SIGNED' : (problem.code as StudyCellRefusalCode) });
            const sha = trademarkSignOffCommit(signOff);
            if (!verdict.done || sha === null) continue;
            const standing = studyCommitStanding(root, sha, git).standing;
            if (standing !== 'COVERS') out.push({ cell, code: standing });
        }
    }
    return out;
}

/** Every cell of the matrix in one state, by name: what the brief and the tests list. */
export function cellsIn(state: CellState, matrix: StudyCellOptions['matrix'] = RIGHTS_MATRIX): string[] {
    return STUDY_BASES.flatMap((basis) => STUDY_ACTS.filter((act) => matrix[basis][act].state === state).map((act) => cellName(basis, act)));
}
