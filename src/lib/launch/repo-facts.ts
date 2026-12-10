/**
 * What the repository answers for the launch checklist's REPO gates (`checklist.ts`, `RepoFacts`): every interview
 * pack and every model feature's D11 gate judged by the very functions production calls, in PRODUCTION'S mode
 * (`'model'`: only a real model's record counts), and the two review briefs' text.
 *
 * The gates and the pack judge are parameters so the tests hand in fixtures (a structural record, a missing one)
 * rather than replaying the committed records; the script passes the real ones.
 */
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import type { GateReport } from '@/lib/evals/record-gate-reports';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import type { RepoFacts } from './checklist';

/** Production's mode, the one the checklist judges in (D11: never structural). */
export const LAUNCH_RECORD_MODE: PackRecordMode = 'model';

export const OUTPUT_REVIEW_PATH = 'docs/launch-reviews/output-review.md';
export const TRADEMARK_REVIEW_PATH = 'docs/launch-reviews/trademark-review.md';

export interface RepoFactSources {
    repoRoot: string;
    gateReports: Readonly<Record<string, GateReport>>;
    /** Every pack's verdict under a mode: `{ name, ok, reason? }`. */
    packVerdicts: (mode: PackRecordMode) => Promise<Array<{ name: string; ok: boolean; reason?: string }>>;
}

function readIfExists(root: string, rel: string): string | null {
    const file = path.join(root, rel);
    return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

export async function gatherRepoFacts(src: RepoFactSources): Promise<RepoFacts> {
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
    return {
        packs,
        featureGates,
        outputReview: readIfExists(src.repoRoot, OUTPUT_REVIEW_PATH),
        trademarkReview: readIfExists(src.repoRoot, TRADEMARK_REVIEW_PATH),
    };
}

/** Whether a repository-relative path exists under `repoRoot` (never outside it). */
export function repoPathExistsUnder(repoRoot: string): (rel: string) => boolean {
    const root = path.resolve(repoRoot);
    return (rel) => {
        const abs = path.resolve(root, rel);
        return abs.startsWith(root + path.sep) && existsSync(abs);
    };
}
