#!/usr/bin/env bash
#
# A host's READ-ONLY checks (7.4, D47), from a fixed list. On the VM, piped to `sudo bash -s -- <check> <env>` over SSH
# by deploy/vm-check/check.sh (the VM check workflow and an operator alike); on the Mac Mini, run locally by the same
# script with INKQ_HOST=mac, as its own user (BSD tools, bash 4.4 or later). The identity it runs with is root on the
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
#   drift-manifest <env> SHA-256 of every file of the running release (deploy/check-drift.sh compares it to git), and
#                        of each copy a container binds (<root>/<env>/mounts/) that differs from the release's own
#   embeddings <env>     the embedding backfill's status: the revision, workspaces verified, vectors per revision
#   embedding-calibration <env>   the embedding model's calibration report and query-latency gate (writes nothing)
#
set -euo pipefail

die() { printf 'REFUSED: %s\n' "$*" >&2; exit 1; }
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )) || die "bash 4.4 or later is required (this is ${BASH_VERSION}; on macOS: brew install bash)"

readonly INKQ_HOST="${INKQ_HOST:-vm}"
case "$INKQ_HOST" in
    vm)  INKQ_ROOT=/opt/inkquisitor ;;
    mac) INKQ_ROOT="${INKQ_ROOT:-${HOME:?HOME is not set}/inkquisitor}" ;;
    *) die "INKQ_HOST is vm or mac" ;;
esac
readonly INKQ_ROOT
readonly STATE_DIR=/var/lib/inkquisitor/state
readonly BACKUP_ROOT=/var/lib/inkquisitor/backups

# Portable between GNU (the VM) and BSD (macOS) userlands: `hash  path`, as both tools write it.
sha256_lines() { if command -v sha256sum > /dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
# A bundled script in the environment's web container. The scripts print revisions, counts and figures; the app's
# logger is silenced so no log line (which may name a workspace id) reaches a public log.
web_script() {
    local env="$1" c; shift
    c="$(docker ps --filter "label=com.docker.compose.project=inkquisitor-${env}" --filter 'label=com.docker.compose.service=web' --format '{{.Names}}' | head -n 1)"
    [[ -n "$c" ]] || die "no web container in inkquisitor-${env}"
    docker exec -e LOG_LEVEL=silent "$c" node "dist/$1" "${@:2}"
}
# release_binds <release>: the paths under <root>/<env>/mounts that the release's compose files bind, one a line, a
# file or a directory (`${INKQUISITOR_MOUNTS_DIR:?…}/<path>:<target>`). Every compose file the release ships is read,
# the Mac Mini's beside the VM's: a bind counted that this host does not use only keeps a copy reported.
release_binds() {
    local c
    for c in "$1"/deploy/docker-compose*.yml; do
        [[ -f "$c" ]] || continue
        sed -n 's#.*[$]{INKQUISITOR_MOUNTS_DIR[^}]*}/\([^:]*\):.*#\1#p' "$c"
    done
}
# left_by_newer_release <release> <path under mounts> <binds>: true only for a copy nothing the running release starts
# can read (the drift-manifest check, below, says why).
left_by_newer_release() {
    local release="$1" f="$2" b
    [[ -e "${release}/${f}" || -d "${release}/$(dirname "$f")" ]] && return 1
    while IFS= read -r b; do
        [[ -n "$b" ]] || continue
        [[ "$f" == "$b" || "$f" == "${b%/}/"* ]] && return 1
    done <<< "$3"
    return 0
}
env_arg() {
    [[ "${1:-}" == production || "${1:-}" == staging ]] || die "the environment is production or staging"
    [[ "$1" == production || "$INKQ_HOST" == vm ]] || die "there is no staging on the Mac Mini (D47)"
}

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
        if [[ "$INKQ_HOST" == mac ]]; then printf 'backups: off on this host (D47): none is taken, scheduled or checked\n'; exit 0; fi
        newest="$(find "${BACKUP_ROOT}/$2" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' 2>/dev/null | sort | tail -n 1)"
        printf 'newest local backup: %s\n' "${newest:-none}"
        [[ -n "$newest" ]] && du -sh "${BACKUP_ROOT}/$2/${newest}" | cut -f1 | sed 's/^/size: /'
        printf 'last successful backup: %s\n' "$(cat "${STATE_DIR}/backup-$2.last" 2>/dev/null || echo never)"
        printf 'last restore drill: %s\n' "$(cut -d' ' -f1-4 "${STATE_DIR}/drill-$2.last" 2>/dev/null || echo never)"
        printf 'timer: %s\n' "$(systemctl is-active "inkquisitor-backup@$2.timer" 2>/dev/null || true)"
        ;;
    disk)
        df -Pk "$INKQ_ROOT" 2> /dev/null | awk 'NR == 2 { printf "free %.1f GiB of %.1f GiB (%s used) where the releases live\n", $4 / 1048576, $2 / 1048576, $5 }'
        docker system df --format '{{.Type}}\t{{.Size}}\t{{.Reclaimable}}'
        ;;
    versions)
        docker version --format 'docker {{.Server.Version}}'
        docker compose version --short | sed 's/^/compose /'
        for t in $([[ "$INKQ_HOST" == vm ]] && echo age rclone jq || echo curl); do printf '%s %s\n' "$t" "$(command -v "$t" > /dev/null && "$t" --version 2>&1 | head -n 1 | tr -cd '[:alnum:]. v-' || echo absent)"; done
        ;;
    drift-manifest)
        env_arg "${2:-}"
        [[ -d "${INKQ_ROOT}/$2/current" ]] || die "$2 has no current release"
        # `cd -P` resolves the link with any userland (no `readlink -f`); no `find -printf` or `xargs -r` either.
        dir="$(cd -P "${INKQ_ROOT}/$2/current" && pwd)"
        printf 'commit %s\n' "$(cat "${INKQ_ROOT}/$2/current-commit")"
        (cd "$dir" && find . -type f | sed 's#^\./##' | LC_ALL=C sort | while IFS= read -r f; do sha256_lines "$f"; done)
        # The copies a container binds (deploy/vm-apply/remote.sh, stage_mounts) are the release's files at a path that
        # never changes: one that differs from the release's own is listed as `mounts/<path>`, which no commit holds,
        # so check-drift.sh reports it. A hand edit there is drift like any other, and so is a file added by hand,
        # inside a bound directory (Caddy binds all of deploy/caddy) or anywhere else.
        #
        # ONE COPY IS SKIPPED: one left by a newer release after a rollback to a release before that file
        # (stage_mounts). It is skipped only when the running release ships no such file, NO BIND of the running
        # release's compose files names it or a directory holding it, and the running release has no directory where
        # it sits (clamd.conf, rolled back to a release with no deploy/clamav). Nothing the running release starts
        # can read such a copy. Each condition alone hid too much: the first hid every file added to a bound directory.
        if [[ -d "${INKQ_ROOT}/$2/mounts" ]]; then
            binds="$(release_binds "$dir")"
            (cd "${INKQ_ROOT}/$2/mounts" && find . -type f | sed 's#^\./##' | LC_ALL=C sort | while IFS= read -r f; do
                left_by_newer_release "$dir" "$f" "$binds" && continue
                cmp -s "$f" "${dir}/${f}" || sha256_lines "$f" | sed 's#  #  mounts/#'
            done)
        fi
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
