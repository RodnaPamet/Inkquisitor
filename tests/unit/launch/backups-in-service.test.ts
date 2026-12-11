/**
 * Backups and the launch checklist (D47, owner decisions of 2026-12-11): there are no backups while the service is
 * self-hosted on the Mac Mini, so while `BACKUPS_IN_SERVICE` is false AS COMMITTED the `backup-restore` gate fails
 * `BACKUPS_NOT_IN_SERVICE` whatever its record says; a switch the reader cannot read is "off" (fail closed). And the
 * retention the privacy policy names is the one the backup script enforces as its ceiling.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';
import { fullRecord, passingEnv, passingRepo, TEST_OWNER, TODAY } from '../../helpers/launch';
import { judgeGate, LAUNCH_GATES, type ChecklistInputs } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { BACKUPS_STATUS_PATH, backupsInServiceIn, repoPathCommittedAt } from '@/lib/launch/repo-facts';
import { BACKUP_RETENTION_DAYS, BACKUPS_IN_SERVICE } from '@/lib/legal/backups';
import { legalValues } from '@/lib/legal/documents';

function backupGate(inService: boolean) {
    const inputs: ChecklistInputs = {
        today: TODAY,
        env: passingEnv(),
        repo: { ...passingRepo(), backupsInService: inService },
        record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER),
        repoPathCommitted: repoPathCommittedAt(REPO_ROOT),
    };
    return judgeGate(LAUNCH_GATES.find((g) => g.id === 'backup-restore')!, inputs);
}

describe('the backup-restore gate and BACKUPS_IN_SERVICE', () => {
    it('fails BACKUPS_NOT_IN_SERVICE while backups are off, even with a full record', () => {
        expect(backupGate(false)).toMatchObject({ status: 'FAIL', reasons: [{ code: 'BACKUPS_NOT_IN_SERVICE' }] });
        expect(backupGate(true).status).toBe('PASS');
    });

    it('reads the switch as committed (off today, D47), and fails closed', () => {
        const real = readFileSync(path.join(REPO_ROOT, BACKUPS_STATUS_PATH), 'utf8');
        expect(BACKUPS_IN_SERVICE).toBe(false);
        expect(backupsInServiceIn(real)).toBe(BACKUPS_IN_SERVICE);
        expect(backupsInServiceIn(real.replace(/BACKUPS_IN_SERVICE: boolean = false;/, 'BACKUPS_IN_SERVICE: boolean = true;'))).toBe(true);
        expect(backupsInServiceIn(null)).toBe(false);
        expect(backupsInServiceIn('export const BACKUPS_IN_SERVICE = process.env.X === "1";')).toBe(false);
    });
});

describe('the retention the privacy policy names', () => {
    it('is 35 days, the backup script\'s default and its ceiling', () => {
        expect(BACKUP_RETENTION_DAYS).toBe(35);
        const script = readFileSync(path.join(REPO_ROOT, 'deploy/backup/backup.sh'), 'utf8');
        expect(/^readonly DEFAULT_BACKUP_RETENTION_DAYS=(\d+)$/m.exec(script)?.[1]).toBe(String(BACKUP_RETENTION_DAYS));
        expect(/^readonly MAX_BACKUP_RETENTION_DAYS=(\d+)$/m.exec(script)?.[1]).toBe(String(BACKUP_RETENTION_DAYS));
        expect(script).toContain('-le "$MAX_BACKUP_RETENTION_DAYS"');
        expect(legalValues(400).backupRetentionDays).toBe(BACKUP_RETENTION_DAYS);
    });

    it('the privacy policy\'s sentence holds whether backups are on or off, and names the figure only as a placeholder', () => {
        const en = JSON.parse(readFileSync(path.join(REPO_ROOT, 'messages/en.json'), 'utf8'));
        const i11: string = en.legal.privacy.sections.retention.i11;
        expect(i11).toContain('{backupRetentionDays} days');
        expect(i11).toMatch(/if we keep them/);
        expect(i11).toMatch(/While backups are off, no copy of the database is kept anywhere else/);
        expect(i11).not.toMatch(/\b35\b/);
    });
});
