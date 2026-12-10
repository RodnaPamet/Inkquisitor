#!/usr/bin/env bash
#
# The VM's READ-ONLY checks (7.4, D47), from a fixed list. Piped to `sudo bash -s -- <check> <env>` over SSH by
# deploy/vm-check/check.sh (the VM check workflow and an operator alike). The identity it runs with is root on the
# VM, and the workflow's logs are public, so every check prints names, states, counts, sizes and dates only: never
# an env file's value, a container's environment, a log line or a row. A check that is missing is a pull request to
# this file, never a free-text input.
#
#   containers <env>     each service: state and health
#   health <env>         /api/livez and /api/readyz from inside the web container (the probes' own words)
#   release <env>        the commit running and the previous one
#   backups <env>        the newest local backup, the last successful backup and the last restore drill
#   disk                 free space on / and the size of each volume
#   versions             docker, compose, age, rclone, jq
#   drift-manifest <env> SHA-256 of every file of the running release (deploy/check-drift.sh compares it to git)
#   embeddings <env>     the embedding backfill's status: the revision, workspaces verified, vectors per revision
#   embedding-calibration <env>   the embedding model's calibration report and query-latency gate (writes nothing)
#
set -euo pipefail

readonly INKQ_ROOT=/opt/inkquisitor
readonly STATE_DIR=/var/lib/inkquisitor/state
readonly BACKUP_ROOT=/var/lib/inkquisitor/backups

die() { printf 'REFUSED: %s\n' "$*" >&2; exit 1; }
# A bundled script in the environment's web container. The scripts print revisions, counts and figures; the app's
# logger is silenced so no log line (which may name a workspace id) reaches a public log.
web_script() {
    local env="$1" c; shift
    c="$(docker ps --filter "label=com.docker.compose.project=inkquisitor-${env}" --filter 'label=com.docker.compose.service=web' --format '{{.Names}}' | head -n 1)"
    [[ -n "$c" ]] || die "no web container in inkquisitor-${env}"
    docker exec -e LOG_LEVEL=silent "$c" node "dist/$1" "${@:2}"
}
env_arg() { [[ "${1:-}" == production || "${1:-}" == staging ]] || die "the environment is production or staging"; }

case "${1:-}" in
    containers)
        env_arg "${2:-}"
        docker ps -a --filter "label=com.docker.compose.project=inkquisitor-$2" \
            --format '{{.Label "com.docker.compose.service"}}\t{{.State}}\t{{.Status}}' | sort
        ;;
    health)
        env_arg "${2:-}"
        c="$(docker ps --filter "label=com.docker.compose.project=inkquisitor-$2" --filter 'label=com.docker.compose.service=web' --format '{{.Names}}' | head -n 1)"
        [[ -n "$c" ]] || die "no web container in inkquisitor-$2"
        for probe in livez readyz; do
            printf '%s: ' "$probe"
            docker exec "$c" wget -q -O - "http://127.0.0.1:3000/api/${probe}" 2>/dev/null | tr -cd '[:alnum:]{}":,_ -' | head -c 400 || printf 'no answer'
            printf '\n'
        done
        ;;
    release)
        env_arg "${2:-}"
        for f in current-commit previous-commit; do
            printf '%s: %s\n' "$f" "$(cat "${INKQ_ROOT}/$2/$f" 2>/dev/null | grep -E '^[0-9a-f]{40}$' || echo none)"
        done
        ;;
    backups)
        env_arg "${2:-}"
        newest="$(find "${BACKUP_ROOT}/$2" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' 2>/dev/null | sort | tail -n 1)"
        printf 'newest local backup: %s\n' "${newest:-none}"
        [[ -n "$newest" ]] && du -sh "${BACKUP_ROOT}/$2/${newest}" | cut -f1 | sed 's/^/size: /'
        printf 'last successful backup: %s\n' "$(cat "${STATE_DIR}/backup-$2.last" 2>/dev/null || echo never)"
        printf 'last restore drill: %s\n' "$(cut -d' ' -f1-4 "${STATE_DIR}/drill-$2.last" 2>/dev/null || echo never)"
        printf 'timer: %s\n' "$(systemctl is-active "inkquisitor-backup@$2.timer" 2>/dev/null || true)"
        ;;
    disk)
        df -h --output=target,size,used,avail,pcent / | sed 's/  */ /g'
        docker system df --format '{{.Type}}\t{{.Size}}\t{{.Reclaimable}}'
        ;;
    versions)
        docker version --format 'docker {{.Server.Version}}'
        docker compose version --short | sed 's/^/compose /'
        for t in age rclone jq; do printf '%s %s\n' "$t" "$(command -v "$t" > /dev/null && "$t" --version 2>&1 | head -n 1 | tr -cd '[:alnum:]. v-' || echo absent)"; done
        ;;
    drift-manifest)
        env_arg "${2:-}"
        dir="$(readlink -f "${INKQ_ROOT}/$2/current" 2>/dev/null || true)"
        [[ -n "$dir" && -d "$dir" ]] || die "$2 has no current release"
        printf 'commit %s\n' "$(cat "${INKQ_ROOT}/$2/current-commit")"
        (cd "$dir" && find . -type f -printf '%P\n' | LC_ALL=C sort | xargs -r sha256sum)
        ;;
    embeddings)
        env_arg "${2:-}"
        web_script "$2" embeddings-admin.mjs status
        ;;
    embedding-calibration)
        env_arg "${2:-}"
        web_script "$2" embedding-calibration.mjs
        ;;
    *)
        die "the check is one of: containers health release backups disk versions drift-manifest embeddings embedding-calibration"
        ;;
esac
