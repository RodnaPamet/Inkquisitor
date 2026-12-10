/**
 * The two launch-review briefs as the launch checklist reads them (D41; roadmap 7.H items 11 and 12). The files stay
 * the human record — `docs/launch-reviews/output-review.md` and `trademark-review.md`, prose and all — and this reads
 * only their tables: the output review's Findings and Sign-off, the trademark review's Sign-off. Pure: it is handed
 * the text and today's date.
 *
 * What counts as DONE:
 *
 *   output review     both reviewers (the literary agent and the self-published author) have a Sign-off row with the
 *                     date they reviewed, the commit they reviewed and the date all their findings closed; the
 *                     Findings table holds at least one finding (zero is never complete: a reviewer who changed
 *                     nothing writes a row saying so), and every finding names its fix or answer and when it closed.
 *   trademark review  a Sign-off row names counsel, the date, the commit reviewed and the changes asked for ("none"
 *                     when none), and when changes were asked, the pull request that made them.
 */
import { isIsoDate } from './dates';

export const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/;
export const OUTPUT_REVIEWERS = ['Literary agent', 'Self-published author'] as const;

/** Why a review is not recorded as done (worded in `checklist.ts`). */
export type ReviewProblem =
    | 'TABLE_MISSING'
    | 'NO_FINDINGS'
    | 'FINDING_OPEN'
    | 'NOT_SIGNED_OFF'
    | 'SIGN_OFF_INCOMPLETE'
    | 'DATE_INVALID'
    | 'COMMIT_INVALID'
    | 'CHANGES_NOT_DONE'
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

export function judgeOutputReview(markdown: string, today: string): ReviewVerdict {
    const problems: ReviewVerdict['problems'] = [];
    const findings = tableAfterHeading(markdown, 'Findings');
    const signOff = tableAfterHeading(markdown, 'Sign-off');
    if (!findings || !signOff) return { done: false, problems: [{ code: 'TABLE_MISSING', detail: !findings ? 'Findings' : 'Sign-off' }] };

    if (findings.length === 0) problems.push({ code: 'NO_FINDINGS' });
    findings.forEach((row) => {
        // | # | Reviewer | Output | What they said | What changes | Fixed by / answer | Closed |
        const id = row[0] || '?';
        if (!row[5] || !row[6]) problems.push({ code: 'FINDING_OPEN', detail: `finding ${id}` });
        else if (!dateOk(row[6], today)) problems.push({ code: 'DATE_INVALID', detail: `finding ${id}, Closed` });
    });

    for (const reviewer of OUTPUT_REVIEWERS) {
        // | Reviewer | Date reviewed | Commit reviewed | All findings closed (date) |
        const row = signOff.find((r) => r[0] === reviewer);
        if (!row || row.slice(1).every((c) => c === '')) {
            problems.push({ code: 'NOT_SIGNED_OFF', detail: reviewer });
            continue;
        }
        if (!row[1] || !row[2] || !row[3]) {
            problems.push({ code: 'SIGN_OFF_INCOMPLETE', detail: reviewer });
            continue;
        }
        if (!dateOk(row[1], today) || !dateOk(row[3], today) || row[3] < row[1]) problems.push({ code: 'DATE_INVALID', detail: reviewer });
        if (!COMMIT_PATTERN.test(row[2])) problems.push({ code: 'COMMIT_INVALID', detail: reviewer });
    }
    return { done: problems.length === 0, problems };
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
    return { done: problems.length === 0, problems };
}
