/**
 * Backups and the launch checklist (D47, owner decisions of 2026-12-11): there are no backups while the service is
 * self-hosted on the Mac Mini, so while `BACKUPS_IN_SERVICE` is false AS COMMITTED the `backup-restore` gate fails
 * `BACKUPS_NOT_IN_SERVICE` whatever its record says; a switch the reader cannot read is "off" (fail closed). And the
 * retention the privacy policy names is the one the backup script enforces as its ceiling; the pre-migration dumps it
 * describes while backups are off are the ones the host script keeps (owner decision, 2026-12-22).
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT } from '../../helpers/repo-files';
import { fullRecord, passingEnv, passingRepo, TEST_OWNER, TODAY } from '../../helpers/launch';
import { judgeGate, LAUNCH_GATES, type ChecklistInputs } from '@/lib/launch/checklist';
import { parseLaunchRecord } from '@/lib/launch/record';
import { BACKUPS_STATUS_PATH, backupsInServiceIn, repoPathCommittedAt } from '@/lib/launch/repo-facts';
import { BACKUP_RETENTION_DAYS, BACKUPS_IN_SERVICE, PRE_MIGRATION_DUMP_MAX_AGE_DAYS, PRE_MIGRATION_DUMPS_KEPT } from '@/lib/legal/backups';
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

    it('the privacy policy\'s sentence holds whether backups are on or off, and names the figures only as placeholders', () => {
        const en = JSON.parse(readFileSync(path.join(REPO_ROOT, 'messages/en.json'), 'utf8'));
        const i11: string = en.legal.privacy.sections.retention.i11;
        expect(i11).toContain('{backupRetentionDays} days');
        expect(i11).toMatch(/if we keep them/);
        // While backups are off it states the dump rule, never that no copy exists: the Mac Mini keeps dumps.
        expect(i11).not.toMatch(/no copy of the database/);
        expect(i11).toMatch(/While backups are off, none is kept\. Instead, before each software update a dump of the database is taken on the same machine, always encrypted/);
        expect(i11).toContain('at most the newest {dumpsKept} are kept, and each update first deletes every dump older than {dumpMaxAgeDays} days');
        expect(i11).not.toMatch(/\b(35|3)\b/);
    });

    it('the dump rule the sentence states is the one the host script keeps: its count, its age, always encrypted', () => {
        const script = readFileSync(path.join(REPO_ROOT, 'deploy/vm-apply/remote.sh'), 'utf8');
        expect(/^readonly DUMPS_KEEP=(\d+)$/m.exec(script)?.[1]).toBe(String(PRE_MIGRATION_DUMPS_KEPT));
        expect(/^readonly DUMP_MAX_AGE_DAYS=(\d+)$/m.exec(script)?.[1]).toBe(String(PRE_MIGRATION_DUMP_MAX_AGE_DAYS));
        expect(legalValues(400)).toMatchObject({ dumpsKept: PRE_MIGRATION_DUMPS_KEPT, dumpMaxAgeDays: PRE_MIGRATION_DUMP_MAX_AGE_DAYS });
        // The preflight refuses an apply without the key; no plain dump is written anywhere.
        expect(script).toMatch(/^\s+check_dump_key$/m);
        expect(script).not.toMatch(/pg_dump[^\n|]*> "\$tmp"/);
    });
});
