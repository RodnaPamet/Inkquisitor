#!/usr/bin/env bash
#
# The host side of deploy/apply.sh (7.4, D47): every WRITE to a host, from a fixed list of actions. On the VM it is
# piped to `sudo bash -s -- <action> …` over SSH; on the Mac Mini (DEPLOY_TARGET=mac) apply.sh pipes it to a local
# `bash -s` as the signed-in user, with INKQ_HOST=mac. Either way it comes from the commit being deployed (never a copy
# already on the host), so the script that acts is the one reviewed with the release.
#
#   preflight     <env> <commit> <release-tar> <sha256>   what an apply would do, and whether it can (changes nothing that runs)
#   apply         <env> <commit> <release-tar> <sha256>   backup → migrate → roll → verify readyz → record the release
#   rollback      <env>                                   the previous release again: no migration (forward-only)
#   backup-now    <env>                                   deploy/backup/backup.sh, now (the VM only)
#   restore-drill <env>                                   deploy/backup/restore-drill.sh, a scratch restore, verified (the VM only)
#   retire-embeddings <env>                               delete every embedding revision but the current one, audited;
#                                                         refused until the backfill has verified every workspace
#
# THE TWO HOSTS (INKQ_HOST; docs/deployment.md):
#   vm   /opt/inkquisitor, as root; Caddy in front; production and staging; nightly backups by systemd timer
#   mac  ~/inkquisitor, as the signed-in user (OrbStack's Docker is theirs); production only; the Cloudflare Tunnel in
#        front (deploy/docker-compose.mac.yml); NO backups while self-hosted (D47: no timer, no heartbeat, no backup
#        before a migration). macOS's userland is BSD's, so this file uses no GNU-only flag (no `stat -c` alone, no
#        `sha256sum` alone, no `df --output`, no `find -printf`, no `readlink -f`, no `sed -i`) and needs bash 4.4 or
#        later (macOS ships 3.2: `brew install bash`). tests/unit/deploy/deploy-scripts.test.ts holds both.
#
# Layout (<root> is /opt/inkquisitor on the VM, ~/inkquisitor on the Mac Mini):
#   <root>/env/<env>.env              the environment's env file (mode 600, the host user's; never in the repository)
#   <root>/releases/<commit>/         a release: exactly deploy/deploy-set.txt from that commit
#   <root>/<env>/current -> release   what the environment runs; current-commit, previous, previous-commit
#
# APPLY_PUBLIC_LOG=1 (the VM apply workflow, whose logs are public): every tool's own output goes to a root-only log
# under /var/log/inkquisitor/, and only step names, states and counts are printed.
#
set -euo pipefail
umask 027

# To stderr: a refusal inside a command substitution must still reach the operator.
die() { printf 'REFUSED: %s\n' "$*" >&2; exit 1; }

(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )) || die "bash 4.4 or later is required (this is ${BASH_VERSION}; on macOS: brew install bash)"

readonly INKQ_HOST="${INKQ_HOST:-vm}"
case "$INKQ_HOST" in
    vm)  INKQ_ROOT=/opt/inkquisitor; LOG_DIR=/var/log/inkquisitor ;;
    mac) INKQ_ROOT="${INKQ_ROOT:-${HOME:?HOME is not set}/inkquisitor}"; LOG_DIR="${INKQ_ROOT}/log" ;;
    *) die "INKQ_HOST is vm or mac" ;;
esac
readonly INKQ_ROOT LOG_DIR
readonly EDGE_NETWORK=inkquisitor-edge
readonly KEEP_RELEASES=5
readonly READY_TIMEOUT_SECONDS=900
readonly PUBLIC_LOG="${APPLY_PUBLIC_LOG:-0}"

# The VM acts as root. The Mac Mini acts as whoever runs it, and its env file must be that user's (check_env_file), so
# the user OrbStack's Docker belongs to is the one that deploys.
if [[ "$INKQ_HOST" == vm ]]; then [[ "$(id -u)" == 0 ]] || die "run as root (sudo)"; fi

step() { printf '==> %s\n' "$*"; }
warn() { printf 'WARNING: %s\n' "$*" >&2; }

mkdir -p "$LOG_DIR"; chmod 0700 "$LOG_DIR"
RUN_LOG="${LOG_DIR}/apply-$(date -u +%Y%m%dT%H%M%SZ).log"

# A tool's own output: to the terminal, or (public log) to the root-only log, with only its exit state printed.
# The failure's own exit status is returned: `$?` read after an `if` with no branch taken is the if's 0, which once
# let a failed migration roll the app on (7.4 review; tests/unit/deploy/mac-host.test.ts holds it).
run() {
    if [[ "$PUBLIC_LOG" == 1 ]]; then
        "$@" >> "$RUN_LOG" 2>&1 || {
            local code=$?
            printf '    failed (exit %s); the output is in %s on the host\n' "$code" "$RUN_LOG"
            return "$code"
        }
        return 0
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
# The Mac Mini's tunnel token, in a file of its own (7.4 review): only cloudflared reads it, so no app container
# (web, worker, exporter, migrate) ever holds the credential that serves the site.
tunnel_env_file() { printf '%s/env/cloudflared.env' "$INKQ_ROOT"; }

# Portable between GNU (the VM) and BSD (macOS) userlands.
sha256_of() { if command -v sha256sum > /dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
owner_and_mode() { stat -c '%U %a' "$1" 2> /dev/null || stat -f '%Su %Lp' "$1"; }
free_space() { df -Pk "$1" | awk 'NR == 2 { printf "%.1f GiB", $4 / 1048576 }'; }

# Backups run on the VM; on the Mac Mini they are OFF while the service is self-hosted (D47).
backups_on() { [[ "$INKQ_HOST" == vm ]]; }
# The user the env file belongs to: root on the VM, whoever runs Docker on the Mac Mini.
env_file_owner() { if [[ "$INKQ_HOST" == vm ]]; then printf root; else id -un; fi; }

# docker compose for one environment, from one release directory.
compose_in() {
    local env="$1" release="$2" commit="$3"; shift 3
    local files=(--file "${release}/deploy/docker-compose.prod.yml") profiles=()
    # The Mac Mini: its differences (the tunnel, TEI's arm64 build) and no Caddy. The VM: Caddy with production.
    if [[ "$INKQ_HOST" == mac ]]; then files+=(--file "${release}/deploy/docker-compose.mac.yml")
    elif [[ "$env" == production ]]; then profiles=(--profile edge); fi
    DEPLOY_ENVIRONMENT="$env" INKQUISITOR_IMAGE_TAG="sha-${commit}" INKQUISITOR_ENV_FILE="$(env_file "$env")" \
        INKQUISITOR_TUNNEL_ENV_FILE="$(tunnel_env_file)" \
        docker compose --project-name "inkquisitor-${env}" --project-directory "${release}/deploy" \
            --env-file "$(env_file "$env")" "${files[@]}" "${profiles[@]}" "$@"
}

check_env_arg() {
    [[ "$1" == production || "$1" == staging ]] || die "the environment is production or staging"
    [[ "$1" == production || "$INKQ_HOST" == vm ]] || die "there is no staging on the Mac Mini (D47): staging runs only on the VM"
}
check_commit_arg() { [[ "$1" =~ ^[0-9a-f]{40}$ ]] || die "the commit is 40 lowercase hex characters"; }

# The env file: present, root's alone, and every name the example lists set (names only are printed).
check_env_file() {
    local env="$1" release="$2" file missing=() name
    file="$(env_file "$env")"
    [[ -f "$file" ]] || die "no env file for ${env} (${file}); copy deploy/env/${env}.env.example and fill it"
    [[ "$(owner_and_mode "$file")" == "$(env_file_owner) 600" ]] || die "${file} must be owned by $(env_file_owner), mode 600"
    while IFS= read -r name; do
        [[ -n "$(config_value "$file" "$name")" ]] || missing+=("$name")
    done < <(grep -E '^[A-Z][A-Z0-9_]*=' "${release}/deploy/env/${env}.env.example" | cut -d= -f1)
    if (( ${#missing[@]} )); then die "the ${env} env file leaves unset: ${missing[*]}"; fi
    if [[ "$INKQ_HOST" == mac ]]; then
        # The tunnel's token lives in its own file, read by cloudflared alone; never in the app's env file.
        if grep -qE '^(CLOUDFLARE_TUNNEL_TOKEN|TUNNEL_TOKEN)=' "$file"; then die "${file} holds the tunnel token: move it to $(tunnel_env_file) (TUNNEL_TOKEN=...), so no app container holds it"; fi
        local tunnel
        tunnel="$(tunnel_env_file)"
        [[ -f "$tunnel" ]] || die "no ${tunnel}: copy deploy/env/cloudflared.env.example and put the tunnel's token in it"
        [[ "$(owner_and_mode "$tunnel")" == "$(env_file_owner) 600" ]] || die "${tunnel} must be owned by $(env_file_owner), mode 600"
        [[ -n "$(config_value "$tunnel" TUNNEL_TOKEN)" ]] || die "${tunnel} leaves unset: TUNNEL_TOKEN"
    fi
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
    # One `local` per name: a later word of one `local` is expanded before the earlier is set, so under `set -u` it
    # read the CALLER's variable or died (SC2318; 7.4 review).
    local commit="$1" tarball="$2" sha="$3"
    local release="${INKQ_ROOT}/releases/${commit}"
    [[ -f "$tarball" ]] || die "the release tarball was not uploaded"
    [[ "$(sha256_of "$tarball")" == "$sha" ]] || die "the release tarball's SHA-256 is not the one apply.sh sent"
    # The listing is read whole first: `tar | grep | grep -q` under pipefail lets an early `grep -q` SIGPIPE the
    # writer, and the pipeline's 141 then read as "no path outside the set" (7.4 review).
    local listing outside
    listing="$(tar -tf "$tarball")" || die "the release tarball cannot be listed"
    outside="$(grep -Ev '^(deploy/|prisma/init-roles\.sh$|prisma/$)' <<< "$listing" || true)"
    [[ -z "$outside" ]] || die "the release tarball holds a path outside the deploy set"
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

# The architectures an image is published for, read from its config(s) in the registry (none when it cannot say).
# `docker buildx imagetools`, never `docker manifest inspect`, which refuses an OCI image manifest ("unsupported
# manifest format") and would call a published image unpublished: for a single image `.Image` is its config, for a
# multi-platform index a map of every platform's config, and both carry "architecture".
image_arches() {
    docker buildx imagetools inspect --format '{{json .Image}}' "$1" 2> /dev/null | grep -oE '"architecture": *"[a-z0-9]+"' \
        | sed -E 's/.*"([a-z0-9]+)"$/\1/' | grep -vx unknown | sort -u || true
}

# Nothing must stand in the way of the images: both of ours published, every other one pinned in the compose file,
# and each published for this host's architecture.
# Every image is pinned to exactly one build: ours by the commit's tag, every other by its digest (7.4 review).
image_pinned() {
    local image="$1" commit="$2"
    [[ "$image" == "ghcr.io/rodnapamet/inkquisitor:sha-${commit}" || "$image" == "ghcr.io/rodnapamet/inkquisitor-exporter:sha-${commit}" ]] && return 0
    [[ "$image" =~ :[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}$ ]]
}

check_images() {
    local env="$1" release="$2" commit="$3" image arch arches out names
    for image in "ghcr.io/rodnapamet/inkquisitor:sha-${commit}" "ghcr.io/rodnapamet/inkquisitor-exporter:sha-${commit}"; do
        docker buildx imagetools inspect "$image" > /dev/null 2>&1 || die "${image} is not published (the App images workflow publishes main's commits)"
    done
    if ! out="$(compose_in "$env" "$release" "$commit" config --quiet 2>&1)"; then
        if [[ "$PUBLIC_LOG" == 1 ]]; then
            # A public log gets the SHAPE only: the names Compose found unset, never a line of its configuration.
            printf '%s\n' "$out" >> "$RUN_LOG"
            names="$(grep -oE 'required variable [A-Z][A-Z0-9_]*' <<< "$out" | awk '{print $3}' | sort -u | tr '\n' ' ' || true)"
            die "Compose refuses the configuration (unset: ${names:-none named}; the whole message is in ${RUN_LOG} on the host)"
        fi
        printf '%s\n' "$out" >&2
        die "Compose refuses the configuration (the lines above name what is missing)"
    fi
    arch="$(docker version --format '{{.Server.Arch}}')"
    while IFS= read -r image; do
        [[ -n "$image" ]] || continue
        image_pinned "$image" "$commit" || die "${image} is not pinned to one build (a version and its @sha256 digest, or our sha-<commit> tag)"
        arches="$(image_arches "$image")"
        # Unreadable is refused, never waved through: an image the registry cannot describe may be the wrong one.
        [[ -n "$arches" ]] || die "the registry did not say which architectures ${image} is built for: refused (is it published, and readable?)"
        grep -qx "$arch" <<< "$arches" || die "${image} has no ${arch} build (it has: $(tr '\n' ' ' <<< "$arches")); docs/deployment.md, \"Images\""
    done < <(compose_in "$env" "$release" "$commit" config --images | sort -u)
    printf '    images: published, each pinned and built for %s; configuration: accepted\n' "$arch"
}

# THE MAC MINI'S EXPOSURE CHECK (7.4 review). OrbStack, by default, lets the Mac reach every container directly: by its
# IP and as <service>.<project>.orb.local. That bypasses the tunnel: the web service with a forged X-Forwarded-For,
# TEI and ClamAV with no authentication at all. The owner turns it off in OrbStack (docs/deployment.md, "OrbStack's
# container access"); this probes, from the Mac, every running service's port by both routes, and refuses if any
# answers. A probe rather than a read of OrbStack's settings: it tests the effect, whatever the setting is called.
service_port() {
    case "$1" in web) echo 3000 ;; tei) echo 8080 ;; clamav) echo 3310 ;; postgres|pgbouncer) echo 5432 ;; redis) echo 6379 ;; *) echo '' ;; esac
}
check_not_exposed() {
    local env="$1"
    local project="inkquisitor-${env}" name service ip port target running=0 open=()
    [[ "$INKQ_HOST" == mac ]] || return 0
    while read -r name service; do
        [[ -n "$name" ]] || continue
        running=1
        port="$(service_port "$service")"
        [[ -n "$port" ]] || continue
        ip="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$name" 2> /dev/null | awk '{print $1}')"
        for target in ${ip:+"$ip"} "${service}.${project}.orb.local" "${name}.orb.local"; do
            if nc -z -w 2 "$target" "$port" > /dev/null 2>&1; then
                if [[ "$target" == "$ip" ]]; then open+=("${service}:${port} by its container IP"); else open+=("${service}:${port} as an .orb.local name"); fi
            fi
        done
    done < <(docker ps --filter "label=com.docker.compose.project=${project}" --format '{{.Names}} {{.Label "com.docker.compose.service"}}')
    if (( ${#open[@]} )); then
        die "the Mac reaches the stack around the tunnel: ${open[*]}. Turn off OrbStack's container domains and IP access (docs/deployment.md, \"OrbStack's container access\")"
    fi
    if (( running )); then printf '    exposure: no container answers from the Mac except through the tunnel\n'
    else printf '    exposure: nothing running yet (checked again after the roll)\n'; fi
}

# THE MAC MINI'S PRE-MIGRATION DUMP (owner decision, 2026-12-11). Not a backup policy (BACKUPS_IN_SERVICE stays false):
# a local `pg_dump` of the running database before each migration, kept under the deploy root, mode 600, the newest
# three. Encrypted with age to the owner's key when <root>/env/dump-recipients.txt exists (age must then be
# installed: a configured key never silently falls back to plain); otherwise plain, and said so. A failed dump stops
# the apply before anything is migrated.
readonly DUMPS_KEEP=3
pre_migration_dump() {
    local env="$1" release="$2" commit="$3"
    local dir="${INKQ_ROOT}/dumps/${env}"
    local recipients="${INKQ_ROOT}/env/dump-recipients.txt" stamp out tmp old
    mkdir -p "$dir"; chmod 0700 "$dir"
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    out="${dir}/${stamp}-before-${commit:0:12}.dump"
    if [[ -f "$recipients" ]]; then
        command -v age > /dev/null || die "${recipients} names a key, but age is not installed (brew install age): nothing was migrated"
        out="${out}.age"
    fi
    tmp="${out}.partial"
    if ! (
        umask 077
        if [[ -f "$recipients" ]]; then
            compose_in "$env" "$release" "$commit" exec -T postgres pg_dump -U postgres --format=custom inkquisitor | age -R "$recipients" -o "$tmp"
        else
            compose_in "$env" "$release" "$commit" exec -T postgres pg_dump -U postgres --format=custom inkquisitor > "$tmp"
        fi
    ); then
        rm -f "${tmp:?}"
        die "the pre-migration dump failed: nothing was migrated or rolled"
    fi
    [[ -s "$tmp" ]] || { rm -f "${tmp:?}"; die "the pre-migration dump is empty: nothing was migrated or rolled"; }
    mv "$tmp" "$out"; chmod 0600 "$out"
    # Our own names only (a stamp, the commit, .dump or .dump.age): newest first, all but the newest DUMPS_KEEP go.
    while read -r old; do
        rm -f "${old:?}"
    done < <(ls -1t -- "$dir"/*.dump "$dir"/*.dump.age 2> /dev/null | tail -n "+$((DUMPS_KEEP + 1))")
    if [[ -f "$recipients" ]]; then printf '    pre-migration dump: kept, encrypted to the key in %s (the newest %s are kept)\n' "$recipients" "$DUMPS_KEEP"
    else printf '    pre-migration dump: kept, NOT encrypted by us (no %s; mode 600; the newest %s are kept)\n' "$recipients" "$DUMPS_KEEP"; fi
}

# ONE ACTION AT A TIME on a host (7.4 review): a directory made atomically (mkdir works on both userlands, where
# flock is not on macOS). A lock whose process is gone is taken over; a live one refuses.
take_lock() {
    local lock="${INKQ_ROOT}/.apply.lock" holder
    mkdir -p "$INKQ_ROOT"
    if ! mkdir "$lock" 2> /dev/null; then
        holder="$(cat "${lock}/pid" 2> /dev/null || true)"
        if [[ -n "$holder" ]] && kill -0 "$holder" 2> /dev/null; then die "another action is running on this host (pid ${holder}): wait for it to finish"; fi
        rm -rf "${lock:?}"
        mkdir "$lock" 2> /dev/null || die "could not take the apply lock (${lock})"
    fi
    printf '%s\n' "$$" > "${lock}/pid"
    trap 'rm -rf "${INKQ_ROOT:?}/.apply.lock"' EXIT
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
    if [[ "$INKQ_HOST" == mac ]]; then
        # Through the tunnel, as a visitor reaches it: Cloudflare's edge, then cloudflared, then the web service.
        deadline=$(( $(date +%s) + 180 ))
        until curl -fsS -o /dev/null --max-time 10 "https://${host}/api/readyz"; do
            (( $(date +%s) < deadline )) || die "${host} did not answer ready through the Cloudflare Tunnel (is the tunnel's hostname routed to http://web:3000?)"
            sleep 3
        done
        printf '    https://%s/api/readyz: ready through the Cloudflare Tunnel\n' "$host"
    elif docker ps --format '{{.Names}}' | grep -q '^inkquisitor-production-caddy-'; then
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
    local env="$1" release="$2" commit="$3"
    local dir="${INKQ_ROOT}/${env}"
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
    if ! backups_on; then printf '    backups: off on this host (D47): no schedule, no heartbeat\n'; return 0; fi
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
    local tools=(docker curl)
    if [[ "$INKQ_HOST" == vm ]]; then tools+=(age jq sha256sum); else tools+=(nc); fi
    for tool in "${tools[@]}"; do command -v "$tool" > /dev/null || die "${tool} is not installed on the host"; done
    docker compose version > /dev/null 2>&1 || die "the docker compose plugin is not installed"
    docker buildx version > /dev/null 2>&1 || die "the docker buildx plugin is not installed (the preflight reads the registry with it)"
    release="$(install_release "$commit" "$tarball" "$sha")"
    check_env_file "$env" "$release"
    check_images "$env" "$release" "$commit"
    check_not_exposed "$env"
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
    printf '    disk free where the releases live: %s\n' "$(free_space "$INKQ_ROOT")"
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
    if [[ -L "${INKQ_ROOT}/${env}/current" ]] && backups_on; then
        step "backing up before the migration"
        local code=0
        run bash "${release}/deploy/backup/backup.sh" "$env" || code=$?
        [[ "$code" == 0 || "$code" == 3 ]] || die "the backup failed: nothing was migrated or rolled"
    elif ! backups_on; then
        step "no backup before the migration: backups are off on this host (D47)"
        if [[ -L "${INKQ_ROOT}/${env}/current" ]]; then
            step "a local dump before the migration (not a backup: it stays on this disk)"
            pre_migration_dump "$env" "$release" "$commit"
        fi
    fi
    step "starting the data services"
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" postgres pgbouncer redis
    step "migrating (forward-only: prisma migrate deploy)"
    run compose_in "$env" "$release" "$commit" --profile tools run --rm --no-deps migrate
    step "rolling the services"
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" --remove-orphans
    step "verifying"
    wait_ready "$env" "$release" "$commit"
    check_not_exposed "$env"
    record_release "$env" "$release" "$commit"
    install_backups "$env" "$release"
    prune_releases
    step "applied: ${env} runs ${commit}"
}

rollback() {
    local env="$1"
    local dir="${INKQ_ROOT}/${env}" release commit
    check_env_arg "$env"
    [[ -L "${dir}/previous" && -f "${dir}/previous-commit" ]] || die "${env} has no previous release to roll back to"
    release="$(readlink "${dir}/previous")"; commit="$(cat "${dir}/previous-commit")"
    check_commit_arg "$commit"
    step "rollback: ${env} to ${commit} (no migration: the schema stays where it is, forward-only)"
    check_env_file "$env" "$release"
    if backups_on; then
        step "backing up first"
        local code=0
        run bash "${release}/deploy/backup/backup.sh" "$env" || code=$?
        [[ "$code" == 0 || "$code" == 3 ]] || die "the backup failed: nothing was rolled back"
    fi
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" --remove-orphans
    wait_ready "$env" "$release" "$commit"
    record_release "$env" "$release" "$commit"
    step "rolled back: ${env} runs ${commit}"
}

backups_off_here() { die "backups are off while the service is self-hosted on the Mac Mini (D47): docs/backup-restore.md"; }

backup_now() {
    local env="$1"; check_env_arg "$env"
    backups_on || backups_off_here
    [[ -L "${INKQ_ROOT}/${env}/current" ]] || die "${env} has no current release"
    step "backup: ${env}"
    bash "${INKQ_ROOT}/${env}/current/deploy/backup/backup.sh" "$env"
}

restore_drill() {
    local env="$1"; check_env_arg "$env"
    backups_on || backups_off_here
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

action="${1:-}"; shift || true
case "$action" in preflight|apply|rollback|backup-now|restore-drill|retire-embeddings) take_lock ;; esac
case "$action" in
    preflight) preflight "$@" ;;
    apply) apply "$@" ;;
    rollback) rollback "$@" ;;
    backup-now) backup_now "$@" ;;
    restore-drill) restore_drill "$@" ;;
    retire-embeddings) retire_embeddings "$@" ;;
    *) die "the action is one of: preflight apply rollback backup-now restore-drill retire-embeddings" ;;
esac
