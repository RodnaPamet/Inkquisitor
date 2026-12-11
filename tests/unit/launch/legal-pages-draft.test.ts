/**
 * The public pages' draft marker and the launch checklist (Phase 7.4): while `LEGAL_PAGES_DRAFT` is true AS COMMITTED,
 * the `public-pages` gate fails `LEGAL_PAGES_DRAFT` whatever its record says; a status file the reader cannot read is a
 * draft (fail closed).
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';
import { fullRecord, passingEnv, passingRepo, TEST_OWNER, TODAY } from '../../helpers/launch';
import { judgeGate, LAUNCH_GATES, type ChecklistInputs } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { LEGAL_STATUS_PATH, legalPagesDraftIn, repoPathCommittedAt } from '@/lib/launch/repo-facts';
import { LEGAL_PAGES_DRAFT } from '@/lib/legal/status';

function publicPages(draft: boolean) {
    const inputs: ChecklistInputs = {
        today: TODAY,
        env: passingEnv(),
        repo: { ...passingRepo(), legalPagesDraft: draft },
        record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER),
        repoPathCommitted: repoPathCommittedAt(REPO_ROOT),
    };
    return judgeGate(LAUNCH_GATES.find((g) => g.id === 'public-pages')!, inputs);
}

describe('the public-pages gate and the draft marker', () => {
    it('fails LEGAL_PAGES_DRAFT while the pages are drafts, even with a full record', () => {
        expect(publicPages(true)).toMatchObject({ status: 'FAIL', reasons: [{ code: 'LEGAL_PAGES_DRAFT' }] });
        expect(publicPages(false).status).toBe('PASS');
    });

    it('reads the switch as committed, and fails closed', () => {
        const real = readFileSync(path.join(REPO_ROOT, LEGAL_STATUS_PATH), 'utf8');
        expect(legalPagesDraftIn(real)).toBe(LEGAL_PAGES_DRAFT);
        expect(legalPagesDraftIn(real.replace(/LEGAL_PAGES_DRAFT: boolean = true;/, 'LEGAL_PAGES_DRAFT: boolean = false;'))).toBe(false);
        expect(legalPagesDraftIn(null)).toBe(true);
        expect(legalPagesDraftIn('export const LEGAL_PAGES_DRAFT = process.env.X === "1";')).toBe(true);
    });
});
