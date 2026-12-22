/**
 * WHETHER BACKUPS ARE IN SERVICE, AND HOW LONG ONE IS KEPT (Phase 7.4; decision D47, owner decisions of 2026-12-11).
 *
 * While the service is self-hosted on the Mac Mini there are NO backups: the backup tooling stays in the repository
 * (deploy/backup/), but nothing schedules it and deploy/apply.sh refuses its actions on that host. That is the
 * owner's decision, with its consequence stated at the top of docs/deployment.md: one disk failure there can lose
 * every author's data.
 *
 *   BACKUPS_IN_SERVICE     false until the owner turns backups on, in a reviewed pull request; nothing else changes it,
 *                          and no environment variable can. The launch checklist's `backup-restore` gate reads it AT
 *                          HEAD (src/lib/launch/repo-facts.ts) and refuses (`BACKUPS_NOT_IN_SERVICE`) while it is false,
 *                          whatever its record says.
 *   BACKUP_RETENTION_DAYS  how long an off-site backup is kept once backups are on (35 days). The privacy policy names
 *                          this figure in a sentence true whether backups are on or off, and deploy/backup/backup.sh
 *                          refuses a configured retention above it, so the page can never understate it
 *                          (tests/unit/launch/backups-in-service.test.ts holds the two equal).
 *   PRE_MIGRATION_DUMPS_KEPT, PRE_MIGRATION_DUMP_MAX_AGE_DAYS
 *                          the Mac Mini's pre-migration dumps, which are NOT backups (owner decision, 2026-12-22): before
 *                          each software update a `pg_dump`, always age-encrypted (deploy/vm-apply/remote.sh refuses an
 *                          apply without the key), on the same machine; each update first deletes every dump older than
 *                          the age, then keeps the newest few. The privacy policy states that rule with these figures,
 *                          and the same test holds them equal to the script's DUMPS_KEEP and DUMP_MAX_AGE_DAYS.
 *
 * Client-safe: no imports.
 */
export const BACKUPS_IN_SERVICE: boolean = false;

export const BACKUP_RETENTION_DAYS = 35;

export const PRE_MIGRATION_DUMPS_KEPT = 3;
export const PRE_MIGRATION_DUMP_MAX_AGE_DAYS = 35;
