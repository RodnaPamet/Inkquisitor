/**
 * The trademark review brief as the launch checklist reads it (D41; roadmap 7.H item 12). The file stays the human
 * record — `docs/launch-reviews/trademark-review.md`, prose and all — and this reads only its Sign-off table. Pure: it
 * is handed the text and today's date. (The output review, item 11, was replaced by the owner's own test, D45: its
 * brief stays as a guide and no gate reads it.)
 *
 * What counts as DONE: the newest Sign-off row names counsel, the date, the commit reviewed and the changes asked for
 * ("none" when none), and when changes were asked, the pull request that made them (an https URL). Whether that
 * commit is in this repository's history, and whether what counsel reviewed has changed since, is git's to answer:
 * `repo-facts.ts` asks it of `trademarkSignOffCommit`, and the checklist judges the answer.
 */
import { isIsoDate } from './dates';

export const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/;

/** Why a review is not recorded as done (worded in `checklist.ts`). */
export type ReviewProblem =
    | 'TABLE_MISSING'
    | 'NOT_SIGNED_OFF'
    | 'SIGN_OFF_INCOMPLETE'
    | 'DATE_INVALID'
    | 'COMMIT_INVALID'
    | 'CHANGES_NOT_DONE'
    | 'PULL_REQUEST_INVALID'
    | 'NAME_IS_EMAIL';

export interface ReviewVerdict {
    done: boolean;
    problems: Array<{ code: ReviewProblem; detail?: string }>;
}

/** The rows of the first Markdown table after the `## <heading>` line, header and separator dropped, blank rows too. */
export function tableAfterHeading(markdown: string, heading: string): string[][] | null {
    const lines = markdown.split(/\r?\n/);
    const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
    if (start < 0) return null;
    const rows: string[][] = [];
    let inTable = false;
    for (let i = start + 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith('## ')) break;
        if (!line.startsWith('|')) {
            if (inTable) break;
            continue;
        }
        inTable = true;
        rows.push(line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
    }
    if (rows.length < 2) return null;
    return rows.slice(2).filter((r) => r.some((c) => c !== ''));
}

const dateOk = (s: string, today: string) => isIsoDate(s) && s <= today;

function isHttpsUrl(s: string): boolean {
    try {
        const u = new URL(s);
        return u.protocol === 'https:' && u.username === '' && u.password === '';
    } catch {
        return false;
    }
}

/** The newest Sign-off row of the trademark brief, or null when there is none. */
function newestSignOff(markdown: string): string[] | null {
    const signOff = tableAfterHeading(markdown, 'Sign-off');
    return signOff && signOff.length ? signOff[signOff.length - 1] : null;
}

/** The commit the newest trademark sign-off names, when it is shaped like a commit hash (else null). */
export function trademarkSignOffCommit(markdown: string): string | null {
    const row = newestSignOff(markdown);
    return row && COMMIT_PATTERN.test(row[2] ?? '') ? row[2] : null;
}

export function judgeTrademarkReview(markdown: string, today: string): ReviewVerdict {
    const signOff = tableAfterHeading(markdown, 'Sign-off');
    if (!signOff) return { done: false, problems: [{ code: 'TABLE_MISSING', detail: 'Sign-off' }] };
    if (signOff.length === 0) return { done: false, problems: [{ code: 'NOT_SIGNED_OFF', detail: 'counsel' }] };
    // | Counsel | Date | Commit reviewed | Changes asked for | Done (pull request) |
    // The newest row (the last) is the sign-off that counts: a later review supersedes an earlier one.
    const row = signOff[signOff.length - 1];
    const problems: ReviewVerdict['problems'] = [];
    if (!row[0] || !row[1] || !row[2] || !row[3]) return { done: false, problems: [{ code: 'SIGN_OFF_INCOMPLETE', detail: 'counsel' }] };
    if (row[0].includes('@')) problems.push({ code: 'NAME_IS_EMAIL', detail: 'Counsel' });
    if (!dateOk(row[1], today)) problems.push({ code: 'DATE_INVALID', detail: 'counsel' });
    if (!COMMIT_PATTERN.test(row[2])) problems.push({ code: 'COMMIT_INVALID', detail: 'counsel' });
    if (row[3].toLowerCase() !== 'none' && !row[4]) problems.push({ code: 'CHANGES_NOT_DONE', detail: 'counsel' });
    else if (row[4] && !isHttpsUrl(row[4])) problems.push({ code: 'PULL_REQUEST_INVALID', detail: 'counsel' });
    return { done: problems.length === 0, problems };
}
