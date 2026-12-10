#!/usr/bin/env bash
#
# The VM side of deploy/apply.sh (7.4, D47): every WRITE to the VM, from a fixed list of actions. Piped to
# `sudo bash -s -- <action> …` over SSH from the commit being deployed (never a copy already on the VM), so the
# script that acts is the one reviewed with the release.
#
#   preflight     <env> <commit> <release-tar> <sha256>   what an apply would do, and whether it can (changes nothing that runs)
#   apply         <env> <commit> <release-tar> <sha256>   backup → migrate → roll → verify readyz → record the release
#   rollback      <env>                                   the previous release again: no migration (forward-only)
#   backup-now    <env>                                   deploy/backup/backup.sh, now
#   restore-drill <env>                                   deploy/backup/restore-drill.sh (a scratch restore, verified)
#   retire-embeddings <env>                               delete every embedding revision but the current one, audited;
#                                                         refused until the backfill has verified every workspace
#
# Layout on the VM (docs/deployment.md, "The VM"):
#   /opt/inkquisitor/env/<env>.env             the environment's env file (0600 root; never in the repository)
#   /opt/inkquisitor/releases/<commit>/        a release: exactly deploy/deploy-set.txt from that commit
#   /opt/inkquisitor/<env>/current -> release  what the environment runs; current-commit, previous, previous-commit
#
# APPLY_PUBLIC_LOG=1 (the VM apply workflow, whose logs are public): every tool's own output goes to a root-only log
# under /var/log/inkquisitor/, and only step names, states and counts are printed.
#
set -euo pipefail
umask 027

readonly INKQ_ROOT=/opt/inkquisitor
readonly LOG_DIR=/var/log/inkquisitor
readonly EDGE_NETWORK=inkquisitor-edge
readonly KEEP_RELEASES=5
readonly READY_TIMEOUT_SECONDS=900
readonly PUBLIC_LOG="${APPLY_PUBLIC_LOG:-0}"

step() { printf '==> %s\n' "$*"; }
warn() { printf 'WARNING: %s\n' "$*" >&2; }
# To stderr: a refusal inside a command substitution must still reach the operator.
die() { printf 'REFUSED: %s\n' "$*" >&2; exit 1; }

mkdir -p "$LOG_DIR"; chmod 0700 "$LOG_DIR"
RUN_LOG="${LOG_DIR}/apply-$(date -u +%Y%m%dT%H%M%SZ).log"

# A tool's own output: to the terminal, or (public log) to the root-only log, with only its exit state printed.
run() {
    if [[ "$PUBLIC_LOG" == 1 ]]; then
        if "$@" >> "$RUN_LOG" 2>&1; then return 0; fi
        local code=$?
        printf '    failed (exit %s); the output is in %s on the VM\n' "$code" "$RUN_LOG"
        return "$code"
    fi
    "$@"
}

config_value() {
    local file="$1" key="$2" line value
    line="$(grep -E "^${key}=" "$file" | tail -n 1 || true)"
    value="${line#*=}"
    if [[ "$value" == \'*\' ]]; then value="${value:1:${#value}-2}"; fi
    printf '%s' "$value"
}

env_file() { printf '%s/env/%s.env' "$INKQ_ROOT" "$1"; }

# docker compose for one environment, from one release directory.
compose_in() {
    local env="$1" release="$2" commit="$3"; shift 3
    local profiles=()
    [[ "$env" == production ]] && profiles=(--profile edge)
    DEPLOY_ENVIRONMENT="$env" INKQUISITOR_IMAGE_TAG="sha-${commit}" INKQUISITOR_ENV_FILE="$(env_file "$env")" \
        docker compose --project-name "inkquisitor-${env}" --project-directory "${release}/deploy" \
            --env-file "$(env_file "$env")" --file "${release}/deploy/docker-compose.prod.yml" "${profiles[@]}" "$@"
}

check_env_arg() { [[ "$1" == production || "$1" == staging ]] || die "the environment is production or staging"; }
check_commit_arg() { [[ "$1" =~ ^[0-9a-f]{40}$ ]] || die "the commit is 40 lowercase hex characters"; }

# The env file: present, root's alone, and every name the example lists set (names only are printed).
check_env_file() {
    local env="$1" release="$2" file missing=() name
    file="$(env_file "$env")"
    [[ -f "$file" ]] || die "no env file for ${env} (${file}); copy deploy/env/${env}.env.example and fill it"
    [[ "$(stat -c '%U %a' "$file")" == "root 600" ]] || die "${file} must be owned by root, mode 600"
    while IFS= read -r name; do
        [[ -n "$(config_value "$file" "$name")" ]] || missing+=("$name")
    done < <(grep -E '^[A-Z][A-Z0-9_]*=' "${release}/deploy/env/${env}.env.example" | cut -d= -f1)
    if (( ${#missing[@]} )); then die "the ${env} env file leaves unset: ${missing[*]}"; fi
    if grep -qE "^[A-Z][A-Z0-9_]*=CHANGE_ME$" "$file"; then die "the ${env} env file still holds a CHANGE_ME placeholder"; fi
    local mode
    mode="$(config_value "$file" AI_RETENTION_MODE)"
    if [[ "$env" == production && "$mode" == standard-beta ]]; then
        warn "production runs AI_RETENTION_MODE=standard-beta: allowed for the closed beta only (D5); the launch checklist refuses it"
    fi
    printf '    env file: %s names set\n' "$(grep -cE '^[A-Z][A-Z0-9_]*=' "$file")"
}

# A release tarball: its checksum, then only deploy-set paths, extracted once (a release directory never changes).
install_release() {
    local commit="$1" tarball="$2" sha="$3" release="${INKQ_ROOT}/releases/${commit}"
    [[ -f "$tarball" ]] || die "the release tarball was not uploaded"
    [[ "$(sha256sum "$tarball" | cut -d' ' -f1)" == "$sha" ]] || die "the release tarball's SHA-256 is not the one apply.sh sent"
    if tar -tf "$tarball" | grep -Ev '^(deploy/|prisma/init-roles\.sh$|prisma/$)' | grep -q .; then die "the release tarball holds a path outside the deploy set"; fi
    if [[ ! -d "$release" ]]; then
        local tmp="${release}.partial"
        rm -rf "$tmp"; mkdir -p "$tmp"
        tar -xf "$tarball" -C "$tmp" --no-same-owner
        chmod -R go-w "$tmp"
        mv "$tmp" "$release"
    fi
    rm -f "$tarball"
    printf '%s' "$release"
}

# Nothing must stand in the way of the images: both published, every other one pinned in the compose file.
check_images() {
    local env="$1" release="$2" commit="$3" image
    for image in "ghcr.io/rodnapamet/inkquisitor:sha-${commit}" "ghcr.io/rodnapamet/inkquisitor-exporter:sha-${commit}"; do
        docker manifest inspect "$image" > /dev/null 2>&1 || die "${image} is not published (the App images workflow publishes main's commits)"
    done
    compose_in "$env" "$release" "$commit" config --quiet 2>&1 || die "Compose refuses the configuration (the line above names what is missing)"
    printf '    images: published; configuration: accepted\n'
}

wait_ready() {
    local env="$1" release="$2" commit="$3" host deadline
    host="$(config_value "$(env_file "$env")" APP_URL)"; host="${host#https://}"; host="${host%%/*}"
    deadline=$(( $(date +%s) + 180 ))
    until compose_in "$env" "$release" "$commit" exec -T web wget -q -O /dev/null http://127.0.0.1:3000/api/readyz 2>/dev/null; do
        (( $(date +%s) < deadline )) || die "${env}'s web service did not report ready"
        sleep 3
    done
    printf '    /api/readyz: ready inside the container\n'
    if docker ps --format '{{.Names}}' | grep -q '^inkquisitor-production-caddy-'; then
        deadline=$(( $(date +%s) + 120 ))
        until curl -fsS -o /dev/null --max-time 10 --resolve "${host}:443:127.0.0.1" "https://${host}/api/readyz"; do
            (( $(date +%s) < deadline )) || die "${host} did not answer ready through Caddy"
            sleep 3
        done
        printf '    https://%s/api/readyz: ready through Caddy\n' "$host"
    else
        warn "Caddy is not running (apply production to start it): ${host} was not checked from outside"
    fi
}

record_release() {
    local env="$1" release="$2" commit="$3" dir="${INKQ_ROOT}/${env}"
    mkdir -p "$dir"
    if [[ -L "${dir}/current" && "$(readlink "${dir}/current")" != "$release" ]]; then
        ln -sfn "$(readlink "${dir}/current")" "${dir}/previous"
        cp "${dir}/current-commit" "${dir}/previous-commit"
    fi
    ln -sfn "$release" "${dir}/current"
    printf '%s\n' "$commit" > "${dir}/current-commit"
}

install_backups() {
    local env="$1" release="$2"
    install -m 0644 "${release}/deploy/backup/systemd/inkquisitor-backup@.service" /etc/systemd/system/
    install -m 0644 "${release}/deploy/backup/systemd/inkquisitor-backup@.timer" /etc/systemd/system/
    if [[ "$env" == staging ]]; then
        # Staging's backup an hour after production's, so the two never compete for the disk.
        mkdir -p /etc/systemd/system/inkquisitor-backup@staging.timer.d
        printf '[Timer]\nOnCalendar=\nOnCalendar=*-*-* 02:41:00 UTC\n' > /etc/systemd/system/inkquisitor-backup@staging.timer.d/hour.conf
    fi
    systemctl daemon-reload
    if [[ -f "${INKQ_ROOT}/env/backup.env" ]]; then
        systemctl enable --now "inkquisitor-backup@${env}.timer" > /dev/null 2>&1
        printf '    nightly backup timer: enabled\n'
    else
        warn "no ${INKQ_ROOT}/env/backup.env: the nightly backup is NOT scheduled (deploy/env/backup.env.example)"
    fi
}

prune_releases() {
    local keep=() r
    for r in "${INKQ_ROOT}"/{production,staging}/{current,previous}; do [[ -L "$r" ]] && keep+=("$(readlink "$r")"); done
    ls -1dt "${INKQ_ROOT}"/releases/*/ 2>/dev/null | sed 's#/$##' | tail -n "+$((KEEP_RELEASES + 1))" | while read -r r; do
        printf '%s\n' "${keep[@]}" | grep -qx "$r" || rm -rf "$r"
    done
}

preflight() {
    local env="$1" commit="$2" tarball="$3" sha="$4" release
    check_env_arg "$env"; check_commit_arg "$commit"
    step "preflight: ${env} at ${commit}"
    for tool in docker curl age jq sha256sum; do command -v "$tool" > /dev/null || die "${tool} is not installed on the VM"; done
    docker compose version > /dev/null 2>&1 || die "the docker compose plugin is not installed"
    release="$(install_release "$commit" "$tarball" "$sha")"
    check_env_file "$env" "$release"
    check_images "$env" "$release" "$commit"
    local current="none"
    [[ -f "${INKQ_ROOT}/${env}/current-commit" ]] && current="$(cat "${INKQ_ROOT}/${env}/current-commit")"
    printf '    running: %s\n    would run: %s\n' "$current" "$commit"
    if [[ "$current" != none && -f "${INKQ_ROOT}/releases/${current}/deploy/docker-compose.prod.yml" ]]; then
        if diff -q "${INKQ_ROOT}/releases/${current}/deploy/docker-compose.prod.yml" "${release}/deploy/docker-compose.prod.yml" > /dev/null; then
            printf '    compose file: unchanged\n'
        else
            printf '    compose file: CHANGED (the diff is the pull request'"'"'s; check-drift.sh shows it)\n'
        fi
    fi
    printf '    disk free on /: %s\n' "$(df -h --output=avail / | tail -n 1 | tr -d ' ')"
    docker network inspect "$EDGE_NETWORK" > /dev/null 2>&1 || printf '    edge network: absent (apply creates it)\n'
    step "preflight passed: nothing running was changed (the release files are unpacked, inert)"
}

apply() {
    local env="$1" commit="$2" tarball="$3" sha="$4" release
    preflight "$env" "$commit" "$tarball" "$sha"
    release="${INKQ_ROOT}/releases/${commit}"
    step "apply: ${env} at ${commit}"
    docker network inspect "$EDGE_NETWORK" > /dev/null 2>&1 || run docker network create "$EDGE_NETWORK"
    step "pulling the images"
    run compose_in "$env" "$release" "$commit" pull --quiet
    if [[ -L "${INKQ_ROOT}/${env}/current" ]]; then
        step "backing up before the migration"
        local code=0
        run bash "${release}/deploy/backup/backup.sh" "$env" || code=$?
        [[ "$code" == 0 || "$code" == 3 ]] || die "the backup failed: nothing was migrated or rolled"
    fi
    step "starting the data services"
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" postgres pgbouncer redis
    step "migrating (forward-only: prisma migrate deploy)"
    run compose_in "$env" "$release" "$commit" --profile tools run --rm --no-deps migrate
    step "rolling the services"
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" --remove-orphans
    step "verifying"
    wait_ready "$env" "$release" "$commit"
    record_release "$env" "$release" "$commit"
    install_backups "$env" "$release"
    prune_releases
    step "applied: ${env} runs ${commit}"
}

rollback() {
    local env="$1" dir="${INKQ_ROOT}/${env}" release commit
    check_env_arg "$env"
    [[ -L "${dir}/previous" && -f "${dir}/previous-commit" ]] || die "${env} has no previous release to roll back to"
    release="$(readlink "${dir}/previous")"; commit="$(cat "${dir}/previous-commit")"
    check_commit_arg "$commit"
    step "rollback: ${env} to ${commit} (no migration: the schema stays where it is, forward-only)"
    check_env_file "$env" "$release"
    step "backing up first"
    local code=0
    run bash "${release}/deploy/backup/backup.sh" "$env" || code=$?
    [[ "$code" == 0 || "$code" == 3 ]] || die "the backup failed: nothing was rolled back"
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" --remove-orphans
    wait_ready "$env" "$release" "$commit"
    record_release "$env" "$release" "$commit"
    step "rolled back: ${env} runs ${commit}"
}

backup_now() {
    local env="$1"; check_env_arg "$env"
    [[ -L "${INKQ_ROOT}/${env}/current" ]] || die "${env} has no current release"
    step "backup: ${env}"
    bash "${INKQ_ROOT}/${env}/current/deploy/backup/backup.sh" "$env"
}

restore_drill() {
    local env="$1"; check_env_arg "$env"
    [[ -L "${INKQ_ROOT}/${env}/current" ]] || die "${env} has no current release"
    step "restore drill: the newest ${env} backup, into a scratch database"
    bash "${INKQ_ROOT}/${env}/current/deploy/backup/restore-drill.sh" "$env"
}

retire_embeddings() {
    local env="$1" c; check_env_arg "$env"
    c="$(docker ps --filter "label=com.docker.compose.project=inkquisitor-${env}" --filter 'label=com.docker.compose.service=web' --format '{{.Names}}' | head -n 1)"
    [[ -n "$c" ]] || die "no web container in inkquisitor-${env}"
    step "retiring every embedding revision but the current one (refused unless the backfill verified every workspace)"
    # Revisions and counts only; the app's logger is silenced so no log line reaches a public log.
    docker exec -e LOG_LEVEL=silent "$c" node dist/embeddings-admin.mjs retire-others --confirm
}

[[ "$(id -u)" == 0 ]] || die "run as root (sudo)"
action="${1:-}"; shift || true
case "$action" in
    preflight) preflight "$@" ;;
    apply) apply "$@" ;;
    rollback) rollback "$@" ;;
    backup-now) backup_now "$@" ;;
    restore-drill) restore_drill "$@" ;;
    retire-embeddings) retire_embeddings "$@" ;;
    *) die "the action is one of: preflight apply rollback backup-now restore-drill retire-embeddings" ;;
esac
