#!/usr/bin/env bash
#
# The nightly backup of one environment (7.4, D47; docs/backup-restore.md, "Production backups").
#
#   deploy/backup/backup.sh <production|staging>
#
# Run on the VM, as root, by inkquisitor-backup@<env>.timer (deploy/backup/systemd/), and by deploy/apply.sh before
# every migration. It writes, under /var/lib/inkquisitor/backups/<env>/<UTC timestamp>/:
#
#   db.dump.age        pg_dump --format=custom of the database, encrypted with age to the recipients file
#   storage.tar.age    the stored objects (export files, covers: the `storage` volume), encrypted the same way
#   manifest.json      counts and hashes, no author text: the dump's snapshot's row count of every table (but the
#                      evidence room's, below) and its applied migrations (what the restore drill compares against),
#                      and each file's size and SHA-256
#
# then copies the directory to the S3-compatible remote with rclone, prunes the remote past BACKUP_RETENTION_DAYS and
# the local copies past BACKUP_LOCAL_KEEP, and, on success only, calls the heartbeat URL (the monitor that alerts
# when a night's backup is missing: docs/operations/monitoring.md).
#
# THE ROW COUNTS ARE THE DUMP'S. A session opens a REPEATABLE READ transaction and exports its snapshot; pg_dump reads
# under that snapshot (--snapshot) while the same session counts every table it holds rows of, so the counts are of
# exactly the rows the dump holds, whatever was written meanwhile.
#
# THE EVIDENCE ROOM'S ROWS ARE IN NO DUMP (17.1, D82): what an author recorded of a studied game is never backed up.
# pg_dump keeps those tables' structure and leaves their rows out (EVIDENCE_DUMP_EXCLUDE, below), and the counts leave
# the same tables out (`NOT LIKE 'Evidence%'`), so the manifest names no table the dump holds no rows of and the restore
# drill compares nothing it cannot find. The hosted edition refuses every study (STUDY_LOCAL_ONLY), so the tables hold
# no rows here: this is the second line.
#
# NOTHING SECRET IS PRINTED. Output is step names, sizes and counts; the env file's values are read only by Compose.
#
# Configuration: /opt/inkquisitor/env/backup.env (deploy/env/backup.env.example), Compose's format, read by this
# script's own reader (KEY=value lines; never `source`d, so a value is never executed).
#
set -euo pipefail
umask 077

readonly INKQ_ROOT="${INKQ_ROOT:-/opt/inkquisitor}"
readonly BACKUP_ROOT="${BACKUP_ROOT:-/var/lib/inkquisitor/backups}"
readonly STATE_DIR="${STATE_DIR:-/var/lib/inkquisitor/state}"
# The remote keeps this many days of nightly backups (owner decision, 2026-12-11, D47), and never more: the privacy
# policy names this figure (src/lib/legal/backups.ts, BACKUP_RETENTION_DAYS; tests/unit/legal/backups.test.ts).
readonly DEFAULT_BACKUP_RETENTION_DAYS=35
readonly MAX_BACKUP_RETENTION_DAYS=35
# The VM keeps this many local copies (the newest restore needs no download).
readonly DEFAULT_BACKUP_LOCAL_KEEP=3
# ONE argv word, exactly src/lib/game/evidence/room.ts's EVIDENCE_DUMP_EXCLUDE (tests/unit/deploy/deploy-scripts.test.ts
# holds the two equal): single-quoted here and double-quoted wherever it is passed, so no shell takes its quotes away
# or expands its star. `Evidence*` (folded to lower case) and `"Evidence*"` (the star a letter) match nothing, silently.
readonly EVIDENCE_DUMP_EXCLUDE='--exclude-table-data="Evidence"*'

log() { printf '%s backup: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "FAILED: $*"; exit 1; }

# KEY=value from a Compose-format file, unquoted or single-quoted, without executing anything.
config_value() {
    local file="$1" key="$2" line value
    line="$(grep -E "^${key}=" "$file" | tail -n 1 || true)"
    value="${line#*=}"
    if [[ "$value" == \'*\' ]]; then value="${value:1:${#value}-2}"; fi
    printf '%s' "$value"
}

compose() {
    local env="$1"; shift
    local release="${INKQ_ROOT}/${env}/current"
    [[ -d "$release" ]] || die "no current release for ${env} (${release})"
    DEPLOY_ENVIRONMENT="$env" \
    INKQUISITOR_IMAGE_TAG="sha-$(cat "${INKQ_ROOT}/${env}/current-commit")" \
    INKQUISITOR_ENV_FILE="${INKQ_ROOT}/env/${env}.env" \
    INKQUISITOR_MOUNTS_DIR="${INKQ_ROOT}/${env}/mounts" \
        docker compose --project-name "inkquisitor-${env}" --project-directory "${release}/deploy" \
            --env-file "${INKQ_ROOT}/env/${env}.env" --file "${release}/deploy/docker-compose.prod.yml" "$@"
}

# The database tools, inside the environment's own Postgres container (exactly the server's version).
db_psql() { compose "$ENVIRONMENT" exec -T postgres psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d inkquisitor; }
db_pg_dump() { compose "$ENVIRONMENT" exec -T postgres pg_dump --format=custom --no-password -U postgres -d inkquisitor "$@"; }
storage_tar() { compose "$ENVIRONMENT" exec -T web tar -C /data/storage -cf - .; }

# Dump under an exported snapshot and count every table in the same snapshot. Writes the plain dump to $1 and the
# counts (`table<TAB>rows` lines, then `migrations<TAB>n`) to $2.
snapshot_dump() {
    local dump="$1" counts="$2" snapshot line session_pid to_db from_db
    coproc SESSION { db_psql; }
    # The session's ends and its pid, copied at once: once psql exits (at the `\q` below, or sooner) bash closes
    # SESSION's descriptors and unsets SESSION and SESSION_PID, and the lines psql wrote before it went were then unread
    # (`SESSION[0]: unbound variable` under `set -u`). A descriptor of our own stays open until we close it.
    session_pid="$SESSION_PID"
    exec {to_db}>&"${SESSION[1]}" {from_db}<&"${SESSION[0]}"
    printf '%s\n' "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;" "SELECT pg_export_snapshot();" >&"$to_db"
    IFS= read -r -t 60 snapshot <&"$from_db" || die "could not export a snapshot"
    [[ "$snapshot" =~ ^[0-9A-F-]+$ ]] || die "unexpected snapshot id"
    db_pg_dump --snapshot="$snapshot" "$EVIDENCE_DUMP_EXCLUDE" > "$dump" || die "pg_dump failed"
    # One query: every ordinary table of the public schema but the evidence room's (whose rows the dump leaves out),
    # counted exactly, then the applied migrations.
    printf '%s\n' "SELECT string_agg(format('SELECT %L || chr(9) || count(*) FROM %I.%I', c.relname, n.nspname, c.relname), ' UNION ALL ' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname NOT LIKE 'Evidence%' \\gexec" \
        "SELECT 'migrations' || chr(9) || count(*) FROM \"_prisma_migrations\" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;" \
        "\\echo __END__" "COMMIT;" "\\q" >&"$to_db"
    : > "$counts"
    while IFS= read -r -t 600 line <&"$from_db"; do
        [[ "$line" == "__END__" ]] && break
        [[ -n "$line" ]] && printf '%s\n' "$line" >> "$counts"
    done
    exec {to_db}>&- {from_db}<&-
    wait "$session_pid" 2>/dev/null || true
    grep -q $'^migrations\t[0-9]\+$' "$counts" || die "the counts did not complete"
}

sha256_of() { sha256sum "$1" | cut -d' ' -f1; }
size_of() { stat -c %s "$1"; }

write_manifest() {
    local dir="$1" counts="$2" commit="$3" storage_state="$4"
    {
        printf '{\n  "format": "inkquisitor-backup/1",\n  "environment": "%s",\n  "createdAt": "%s",\n  "commit": "%s",\n' "$ENVIRONMENT" "$STAMP" "$commit"
        printf '  "migrations": %s,\n  "tables": {' "$(awk -F'\t' '$1=="migrations"{print $2}' "$counts")"
        awk -F'\t' 'BEGIN{sep=""} $1!="migrations"{printf "%s\n    \"%s\": %s", sep, $1, $2; sep=","}' "$counts"
        printf '\n  },\n  "storage": "%s",\n  "files": [' "$storage_state"
        local sep="" f
        for f in db.dump.age storage.tar.age; do
            [[ -f "${dir}/${f}" ]] || continue
            printf '%s\n    { "name": "%s", "bytes": %s, "sha256": "%s" }' "$sep" "$f" "$(size_of "${dir}/${f}")" "$(sha256_of "${dir}/${f}")"
            sep=","
        done
        printf '\n  ]\n}\n'
    } > "${dir}/manifest.json"
}

main() {
    ENVIRONMENT="${1:-}"
    [[ "$ENVIRONMENT" == production || "$ENVIRONMENT" == staging ]] || die "usage: backup.sh <production|staging>"
    local config="${INKQ_ROOT}/env/backup.env"
    [[ -f "$config" ]] || die "no ${config} (deploy/env/backup.env.example)"
    local recipients remote rclone_conf retention keep heartbeat
    recipients="$(config_value "$config" BACKUP_AGE_RECIPIENTS_FILE)"
    remote="$(config_value "$config" BACKUP_REMOTE)"
    rclone_conf="$(config_value "$config" BACKUP_RCLONE_CONFIG)"
    retention="$(config_value "$config" BACKUP_RETENTION_DAYS)"; retention="${retention:-$DEFAULT_BACKUP_RETENTION_DAYS}"
    keep="$(config_value "$config" BACKUP_LOCAL_KEEP)"; keep="${keep:-$DEFAULT_BACKUP_LOCAL_KEEP}"
    heartbeat="$(config_value "$config" "BACKUP_HEARTBEAT_URL_$(tr '[:lower:]' '[:upper:]' <<< "$ENVIRONMENT")")"
    [[ -s "$recipients" ]] || die "no age recipients file"
    [[ "$retention" =~ ^[0-9]+$ && "$retention" -ge 7 && "$retention" -le "$MAX_BACKUP_RETENTION_DAYS" ]] || die "BACKUP_RETENTION_DAYS must be a whole number of days, from 7 to ${MAX_BACKUP_RETENTION_DAYS} (the privacy policy names ${MAX_BACKUP_RETENTION_DAYS})"
    [[ "$keep" =~ ^[0-9]+$ && "$keep" -ge 1 ]] || die "BACKUP_LOCAL_KEEP must be at least 1"
    command -v age >/dev/null || die "age is not installed"
    if [[ -n "$remote" ]]; then command -v rclone >/dev/null || die "rclone is not installed"; [[ -f "$rclone_conf" ]] || die "no rclone config"; fi

    # Exit 3 means ONE thing: Compose read the stack and its database is not running (a stack not yet started). A
    # Compose that cannot read the current release (an env file missing a variable that release requires, a daemon out
    # of reach) is a FAILURE, never "nothing to back up": the apply would otherwise migrate with no backup. Compose's
    # own words are not printed (a public log: they can quote a line of the env file).
    local running
    running="$(compose "$ENVIRONMENT" ps --status running --services 2>/dev/null)" \
        || die "Compose could not read the ${ENVIRONMENT} stack (its current release, with today's env file): nothing was backed up"
    if ! grep -qx postgres <<< "$running"; then
        log "the ${ENVIRONMENT} database is not running: nothing to back up"
        exit 3
    fi

    STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
    local dir="${BACKUP_ROOT}/${ENVIRONMENT}/${STAMP}" work
    mkdir -p "$dir" "$STATE_DIR"
    work="$(mktemp -d "${BACKUP_ROOT}/.work.XXXXXX")"
    trap 'rm -rf "$work"' EXIT

    log "dumping ${ENVIRONMENT} under one snapshot"
    snapshot_dump "${work}/db.dump" "${work}/counts.tsv"
    age -R "$recipients" -o "${dir}/db.dump.age" "${work}/db.dump"
    rm -f "${work}/db.dump"
    log "database: $(size_of "${dir}/db.dump.age") bytes encrypted, $(($(wc -l < "${work}/counts.tsv") - 1)) tables counted"

    local storage_state=BACKED_UP
    if grep -qx web <<< "$running"; then
        storage_tar | age -R "$recipients" -o "${dir}/storage.tar.age" || die "the storage archive failed"
        log "stored objects: $(size_of "${dir}/storage.tar.age") bytes encrypted"
    else
        storage_state=SKIPPED_WEB_NOT_RUNNING
        log "stored objects: SKIPPED (the web service is not running)"
    fi
    write_manifest "$dir" "${work}/counts.tsv" "$(cat "${INKQ_ROOT}/${ENVIRONMENT}/current-commit")" "$storage_state"

    if [[ -n "$remote" ]]; then
        log "copying to the remote"
        rclone --config "$rclone_conf" copy --immutable "$dir" "${remote}/${ENVIRONMENT}/${STAMP}"
        log "pruning the remote past ${retention} days"
        rclone --config "$rclone_conf" delete --min-age "${retention}d" "${remote}/${ENVIRONMENT}"
        rclone --config "$rclone_conf" rmdirs --leave-root "${remote}/${ENVIRONMENT}" || true
    else
        log "WARNING: BACKUP_REMOTE is empty: this backup stays on the VM only"
    fi
    # Local copies: the newest $keep.
    find "${BACKUP_ROOT}/${ENVIRONMENT}" -mindepth 1 -maxdepth 1 -type d -name '20*' | sort | head -n "-${keep}" | xargs -r rm -rf
    date -u +%FT%TZ > "${STATE_DIR}/backup-${ENVIRONMENT}.last"
    if [[ -n "$heartbeat" && -n "$remote" ]]; then curl -fsS -m 10 -o /dev/null "$heartbeat" || log "WARNING: the heartbeat could not be reached"; fi
    log "done: ${STAMP}"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
