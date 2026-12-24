/**
 * The pilot report's read (reasoning roadmap I5.1; package KC2): the operator's, run by `scripts/continuity-report.ts`
 * and reached by no route. READ-ONLY and COUNTS ONLY: finished runs (counts, codes, cost), how many proposals of each
 * status a run holds, and how many explanations each book has dismissed. No encrypted column is selected, so no
 * workspace key is unwrapped, and no id leaves `pilotReport`. One workspace, or every live one; never the sample book.
 * Reading a real author's figures needs the owner's permission (docs/reasoning/ROADMAP.md, "The pilot report").
 */
import { ContinuityReportReads } from '@/app-layer/repositories/continuity.repository';
import { pilotReport, type PilotReport } from '@/lib/continuity/pilot-report';
import { runWithoutRls } from '@/lib/db/rls-middleware';

/** The most runs one report reads, newest first; past it the report says it was cut. */
export const REPORT_RUNS_MAX = 20_000;

export async function readPilotReport(scope: { workspaceId: string | null }, limits: { runs?: number } = {}): Promise<PilotReport> {
    const max = limits.runs ?? REPORT_RUNS_MAX;
    return runWithoutRls({ reason: 'continuity-report' }, async (db) => {
        const runs = await ContinuityReportReads.finishedRuns(db, scope.workspaceId, max + 1);
        const read = runs.slice(0, max);
        const proposals = await ContinuityReportReads.proposalsByRun(db, read.map((r) => r.id));
        const dismissals = await ContinuityReportReads.dismissalsByBook(db, [...new Set(read.map((r) => r.bookId))]);
        return pilotReport({
            runs: read.map((r) => ({ bookKey: r.bookId, runId: r.id, outcome: r.outcome, createdAt: r.createdAt, factsRead: r.factsRead, subjectsCovered: r.subjectsCovered, callsMade: r.callsMade, costMicroUsd: Number(r.costMicroUsd), metrics: r.metrics })),
            proposals,
            dismissals,
            truncated: runs.length > max,
        });
    });
}
