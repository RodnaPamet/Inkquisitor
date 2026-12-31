#!/usr/bin/env bash
#
# The automated restore drill (7.4, D47; docs/backup-restore.md, "The automated drill").
#
#   deploy/backup/restore-drill.sh [production|staging]      (default: production)
#
# Run on the VM, as root, by the VM apply workflow's `restore-drill` action or by hand. It takes the NEWEST backup of
# the environment from the remote (or the VM's own copies when no remote is configured), checks every file against
# the manifest's SHA-256, decrypts the database dump with the drill's age identity, restores it into a SCRATCH
# Postgres (the production image, its own internal network, an anonymous volume) and runs dist/restore-verify.mjs
# from the backup's own app image against it with the environment's DATA_ENCRYPTION_KEY: every counted table's row
# count equal to the dump's snapshot (the evidence room's tables are dumped without rows and counted by none), every
# migration there, every workspace's data key unwrapping and its audit chain verifying. Then everything it made is
# destroyed: the container, its volume, the network and the decrypted dump.
#
# WHY NOT INTO THE STAGING APP. Staging runs AI_RETENTION_MODE=standard-beta and other people's test accounts; a
# production backup restored into it would send real author text to the model under standard retention and show it
# to whoever can sign in there. The drill proves the backup on the same VM and the same images, and serves nothing.
#
# Output is step names, sizes, counts and timings; never a value, a row or a workspace id.
#
set -euo pipefail
umask 077

readonly INKQ_ROOT="${INKQ_ROOT:-/opt/inkquisitor}"
readonly BACKUP_ROOT="${BACKUP_ROOT:-/var/lib/inkquisitor/backups}"
readonly STATE_DIR="${STATE_DIR:-/var/lib/inkquisitor/state}"
readonly DRILL_ROOT="${DRILL_ROOT:-/var/lib/inkquisitor/drill}"
readonly POSTGRES_IMAGE="ghcr.io/rodnapamet/inkquisitor-postgres:16-alpine-pgvector0.8.7-20261211-9621d73f9@sha256:6c4741f7a85c34e6e96ff0531652530c89c5c6c95e050a112c5b16d8bb25357a"

log() { printf '%s drill: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "FAILED: $*"; exit 1; }

config_value() {
    local file="$1" key="$2" line value
    line="$(grep -E "^${key}=" "$file" | tail -n 1 || true)"
    value="${line#*=}"
    if [[ "$value" == \'*\' ]]; then value="${value:1:${#value}-2}"; fi
    printf '%s' "$value"
}

main() {
    local env="${1:-production}"
    [[ "$env" == production || "$env" == staging ]] || die "usage: restore-drill.sh [production|staging]"
    local config="${INKQ_ROOT}/env/backup.env"
    [[ -f "$config" ]] || die "no ${config}"
    local identity remote rclone_conf heartbeat
    identity="$(config_value "$config" BACKUP_DRILL_IDENTITY_FILE)"
    remote="$(config_value "$config" BACKUP_REMOTE)"
    rclone_conf="$(config_value "$config" BACKUP_RCLONE_CONFIG)"
    heartbeat="$(config_value "$config" BACKUP_DRILL_HEARTBEAT_URL)"
    [[ -s "$identity" ]] || die "no drill identity (BACKUP_DRILL_IDENTITY_FILE)"
    for tool in age jq docker sha256sum; do command -v "$tool" >/dev/null || die "${tool} is not installed"; done

    local started work name pg net password stamp source_desc
    started="$(date +%s)"
    mkdir -p "$DRILL_ROOT" "$STATE_DIR"
    work="$(mktemp -d "${DRILL_ROOT}/run.XXXXXX")"
    name="inkquisitor-drill-$(date -u +%Y%m%d%H%M%S)"
    pg="${name}-pg"; net="${name}-net"
    cleanup() {
        docker rm -f -v "$pg" >/dev/null 2>&1 || true
        docker network rm "$net" >/dev/null 2>&1 || true
        rm -rf "$work"
    }
    trap cleanup EXIT

    # ── 1. The newest backup ──
    if [[ -n "$remote" ]]; then
        command -v rclone >/dev/null || die "rclone is not installed"
        stamp="$(rclone --config "$rclone_conf" lsf --dirs-only "${remote}/${env}/" | sed 's#/$##' | grep -E '^20[0-9]{6}T[0-9]{6}Z$' | sort | tail -n 1)"
        [[ -n "$stamp" ]] || die "no backup of ${env} on the remote"
        rclone --config "$rclone_conf" copy "${remote}/${env}/${stamp}" "${work}/backup"
        source_desc="remote"
    else
        stamp="$(find "${BACKUP_ROOT}/${env}" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort | tail -n 1)"
        [[ -n "$stamp" ]] || die "no backup of ${env} on the VM"
        cp -a "${BACKUP_ROOT}/${env}/${stamp}" "${work}/backup"
        source_desc="local"
    fi
    local manifest="${work}/backup/manifest.json"
    [[ -f "$manifest" ]] || die "the backup has no manifest"
    local age_hours
    age_hours=$(( ( $(date +%s) - $(date -u -d "$(sed -E 's/^(....)(..)(..)T(..)(..)(..)Z$/\1-\2-\3 \4:\5:\6/' <<< "$stamp")" +%s) ) / 3600 ))
    log "backup ${stamp} (${source_desc}), ${age_hours} hours old"

    # ── 2. Every file as the manifest says ──
    local f want got
    while IFS=$'\t' read -r f want; do
        got="$(sha256sum "${work}/backup/${f}" | cut -d' ' -f1)"
        [[ "$got" == "$want" ]] || die "${f} does not match the manifest's SHA-256"
    done < <(jq -r '.files[] | [.name, .sha256] | @tsv' "$manifest")
    age -d -i "$identity" -o "${work}/db.dump" "${work}/backup/db.dump.age"
    if [[ -f "${work}/backup/storage.tar.age" ]]; then
        age -d -i "$identity" "${work}/backup/storage.tar.age" | tar -tf - > "${work}/storage.list"
        log "stored objects: $(grep -vc '/$' "${work}/storage.list" || true) files readable"
    fi

    # ── 3. A scratch Postgres, restored ──
    local commit release
    commit="$(jq -r '.commit' "$manifest")"
    [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || die "the manifest names no commit"
    release="${INKQ_ROOT}/releases/${commit}"
    [[ -f "${release}/prisma/init-roles.sh" ]] || release="${INKQ_ROOT}/${env}/current"
    password="$(openssl rand -hex 24)"
    docker network create --internal "$net" >/dev/null
    POSTGRES_PASSWORD="$password" docker run -d --name "$pg" --network "$net" --memory 3g \
        -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD -e POSTGRES_DB=inkquisitor \
        -v "${release}/prisma/init-roles.sh:/docker-entrypoint-initdb.d/01-init-roles.sh:ro" \
        "$POSTGRES_IMAGE" >/dev/null
    for _ in $(seq 1 120); do
        docker exec "$pg" pg_isready -U postgres -d inkquisitor >/dev/null 2>&1 && break
        sleep 1
    done
    docker exec "$pg" pg_isready -U postgres -d inkquisitor >/dev/null 2>&1 || die "the scratch Postgres did not start"
    # The init script runs before the server accepts connections on its socket for good; wait for the role it makes.
    for _ in $(seq 1 60); do
        [[ "$(docker exec "$pg" psql -XAt -U postgres -d inkquisitor -c "SELECT count(*) FROM pg_roles WHERE rolname = 'app_user'" 2>/dev/null)" == 1 ]] && break
        sleep 1
    done
    local restore_started
    restore_started="$(date +%s)"
    docker exec -i "$pg" pg_restore --exit-on-error --no-password -U postgres -d inkquisitor < "${work}/db.dump" || die "pg_restore failed"
    rm -f "${work}/db.dump"
    log "restored in $(( $(date +%s) - restore_started )) s"

    # ── 4. Read it back through the product ──
    local app_image="ghcr.io/rodnapamet/inkquisitor:sha-${commit}"
    docker image inspect "$app_image" >/dev/null 2>&1 || docker pull -q "$app_image" >/dev/null || die "the backup's app image is not available"
    local key previous
    key="$(config_value "${INKQ_ROOT}/env/${env}.env" DATA_ENCRYPTION_KEY)"
    previous="$(config_value "${INKQ_ROOT}/env/${env}.env" DATA_ENCRYPTION_KEY_PREVIOUS)"
    [[ -n "$key" ]] || die "the ${env} env file holds no DATA_ENCRYPTION_KEY"
    local verdict=0
    DATA_ENCRYPTION_KEY="$key" DATA_ENCRYPTION_KEY_PREVIOUS="$previous" \
    DATABASE_URL="postgresql://postgres:${password}@${pg}:5432/inkquisitor?schema=public" \
    RESTORE_EXPECTED_COUNTS="$(jq -c '{migrations, tables}' "$manifest")" \
        docker run --rm --network "$net" --memory 1g \
            -e DATA_ENCRYPTION_KEY -e DATA_ENCRYPTION_KEY_PREVIOUS -e DATABASE_URL -e RESTORE_EXPECTED_COUNTS \
            -e NODE_ENV=production -e SKIP_ENV_VALIDATION=1 -e LOG_LEVEL=warn \
            --entrypoint node "$app_image" dist/restore-verify.mjs || verdict=$?

    local took=$(( $(date +%s) - started ))
    if [[ "$verdict" -ne 0 ]]; then
        printf '%s FAILED %s %s\n' "$(date -u +%FT%TZ)" "$env" "$stamp" > "${STATE_DIR}/drill-${env}.last"
        die "the restored copy did not verify (${took} s)"
    fi
    printf '%s PASSED %s %s %ss\n' "$(date -u +%FT%TZ)" "$env" "$stamp" "$took" > "${STATE_DIR}/drill-${env}.last"
    if [[ -n "$heartbeat" ]]; then curl -fsS -m 10 -o /dev/null "$heartbeat" || log "WARNING: the heartbeat could not be reached"; fi
    log "PASSED: backup ${stamp} of ${env}, ${age_hours} hours old, restored and verified in ${took} s"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
