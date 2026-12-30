#!/usr/bin/env bash
#
# The host side of deploy/apply.sh (7.4, D47): every WRITE to a host, from a fixed list of actions. On the VM it is
# piped to `sudo bash -s -- <action> …` over SSH; on the Mac Mini (DEPLOY_TARGET=mac) apply.sh pipes it to a local
# `bash -s` as the signed-in user, with INKQ_HOST=mac. Either way it comes from the commit being deployed (never a copy
# already on the host), so the script that acts is the one reviewed with the release.
#
#   preflight     <env> <commit> <release-tar> <sha256>   what an apply would do, and whether it can (changes nothing that runs)
#   apply         <env> <commit> <release-tar> <sha256>   backup → migrate → record the release → roll → verify readyz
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
# Layout (<root> is /opt/inkquisitor on the VM, ~/inkquisitor on the Mac Mini; never inside a git work tree):
#   <root>/env/<env>.env              the environment's env file (mode 600, the host user's; never in the repository)
#   <root>/releases/<commit>/         a release: exactly deploy/deploy-set.txt from that commit
#   <root>/<env>/current -> release   what the environment runs; current-commit, previous, previous-commit
#   <root>/<env>/mounts/              the files a container binds, copied from the running release (stage_mounts)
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

# THE DEPLOY ROOT IS NEVER INSIDE A GIT WORK TREE. The Mac Mini's default, ~/inkquisitor, IS the checkout that
# `git clone …/Inkquisitor` makes in the home directory on macOS's case-insensitive disk. There the env files, the
# tunnel's token and the pre-migration dumps would be untracked, unignored files in a public repository's working tree,
# one `git add -A` from being published and one `git clean -fdx` from being deleted. Refused before anything is
# written. The walk needs no git: a `.git` entry (a directory, or a worktree's file) in the root or above it refuses.
# It walks the path as the filesystem has it, not as it is spelled: the deepest directory of it that exists, every link
# in that resolved (`cd -P`; a root that is a link INTO a checkout is inside that checkout), then the part not made yet.
work_tree_holding() {
    local dir="$1" rest="" real
    [[ "$dir" == /* ]] || dir="${PWD}/${dir}"
    while [[ "$dir" != / && ! -d "$dir" ]]; do rest="/${dir##*/}${rest}"; dir="${dir%/*}"; dir="${dir:-/}"; done
    if real="$(cd -P -- "$dir" 2> /dev/null && pwd -P)"; then dir="${real%/}${rest}"; else dir="${dir%/}${rest}"; fi
    dir="${dir:-/}"
    while :; do
        if [[ -e "${dir}/.git" ]]; then printf '%s' "$dir"; return 0; fi
        if [[ "$dir" == / || -z "$dir" ]]; then return 1; fi
        dir="$(dirname "$dir")"
    done
}
if work_tree="$(work_tree_holding "$INKQ_ROOT")"; then
    die "the deploy root ${INKQ_ROOT} is inside the git work tree at ${work_tree}: its env files, tunnel token and dumps would sit in a checkout. Keep the checkout elsewhere (e.g. ~/src/Inkquisitor), or set INKQ_ROOT outside every checkout (docs/deployment.md, \"The Mac Mini\")"
fi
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

# THE FILES A CONTAINER BINDS, copied from the release to a path that is the same for every release. Compose hashes a
# bind mount's SOURCE PATH into the service's configuration, so a source under releases/<commit>/ changed every apply's
# hash: Postgres was recreated before the migration, under the old web tier, and on the VM Caddy was recreated,
# cutting both environments' connections. Each file is copied only when it differs from the release's, and IN PLACE
# (`cp -p` writes into an existing file, so a bound directory keeps its inode). tests/unit/deploy/deploy-scripts.test.ts
# holds this list equal to the compose file's `${INKQUISITOR_MOUNTS_DIR}` mounts.
#
# A RELEASE THAT SHIPS NO COPY OF A LISTED FILE is skipped for it. ACTION=rollback pipes the checkout's own remote.sh
# with the PREVIOUS release, which may predate a file this list gained (clamd.conf, owner decision 9): that release's
# compose files bind nothing of it, so the copy already under mounts is left as it is, never deleted. A rollback that
# fails part way leaves the newer containers running, still binding it; and Docker would make a missing bind source a
# directory. The next release that ships the file copies it again (vm-check's drift manifest skips such a copy too).
readonly MOUNTED_FILES=(prisma/init-roles.sh deploy/caddy/Caddyfile deploy/clamav/clamd.conf)
mounts_dir() { printf '%s/%s/mounts' "$INKQ_ROOT" "$1"; }
MOUNTS_CHANGED=()
# stage_mounts <env> <release> [missing]: copy every changed file (or, with `missing`, only the absent ones).
stage_mounts() {
    local env="$1" release="$2" only="${3:-}" dir rel
    dir="$(mounts_dir "$env")"
    MOUNTS_CHANGED=()
    for rel in "${MOUNTED_FILES[@]}"; do
        [[ -e "${release}/${rel}" ]] || continue
        if [[ "$only" == missing && -e "${dir}/${rel}" ]]; then continue; fi
        if ! cmp -s "${release}/${rel}" "${dir}/${rel}"; then
            mkdir -p "${dir}/$(dirname "$rel")"
            cp -p "${release}/${rel}" "${dir}/${rel}"
            MOUNTS_CHANGED+=("$rel")
        fi
    done
}
# Caddy reads its Caddyfile at start, and a changed one no longer recreates it (its bind path stays put): it is loaded
# by a graceful reload, which cuts no connection of either environment. The VM's production project only (Caddy runs
# nowhere else); a Caddyfile Caddy refuses leaves it serving the one before.
reload_caddy_if_changed() {
    local env="$1" release="$2" commit="$3" rel
    [[ "$INKQ_HOST" == vm && "$env" == production ]] || return 0
    for rel in "${MOUNTS_CHANGED[@]}"; do
        if [[ "$rel" == deploy/caddy/* ]]; then
            run compose_in "$env" "$release" "$commit" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile \
                || die "Caddy refused the new Caddyfile (it keeps serving the one before)"
            printf '    caddy: the changed Caddyfile reloaded\n'
            return 0
        fi
    done
}

# clamd reads its clamd.conf (the Mac Mini's, owner decision 9) only when it starts, and a changed one copied in place
# moves no bind path, so Compose does not recreate ClamAV for it. The roll does it then, unless the roll already
# recreated it (the container found before the roll is gone): ClamAV scans nothing while it loads its signatures.
# `before` is the clamav container that ran before the roll (empty: none ran, and the roll started it).
clamav_container() { compose_in "$1" "$2" "$3" ps -q clamav 2> /dev/null || true; }
recreate_clamav_if_conf_changed() {
    local env="$1" release="$2" commit="$3" before="$4" rel
    [[ "$INKQ_HOST" == mac && -n "$before" ]] || return 0
    for rel in "${MOUNTS_CHANGED[@]}"; do
        if [[ "$rel" == deploy/clamav/clamd.conf ]]; then
            [[ "$(clamav_container "$env" "$release" "$commit")" == "$before" ]] || return 0
            run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" --no-deps --force-recreate clamav \
                || die "ClamAV did not come back with the changed clamd.conf"
            printf '    clamav: recreated with the changed clamd.conf\n'
            return 0
        fi
    done
}

# docker compose for one environment, from one release directory.
compose_in() {
    local env="$1" release="$2" commit="$3"; shift 3
    local files=(--file "${release}/deploy/docker-compose.prod.yml") profiles=()
    # The Mac Mini: its differences (the tunnel, TEI's arm64 build) and no Caddy. The VM: Caddy with production.
    if [[ "$INKQ_HOST" == mac ]]; then files+=(--file "${release}/deploy/docker-compose.mac.yml")
    elif [[ "$env" == production ]]; then profiles=(--profile edge); fi
    DEPLOY_ENVIRONMENT="$env" INKQUISITOR_IMAGE_TAG="sha-${commit}" INKQUISITOR_ENV_FILE="$(env_file "$env")" \
        INKQUISITOR_TUNNEL_ENV_FILE="$(tunnel_env_file)" INKQUISITOR_MOUNTS_DIR="$(mounts_dir "$env")" \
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

# THE MAC MINI'S PRE-MIGRATION DUMP (owner decisions, 2026-12-11 and 2026-12-22). Not a backup policy
# (BACKUPS_IN_SERVICE stays false): a local `pg_dump` of the running database before each migration, kept under the
# deploy root, mode 600. ALWAYS encrypted with age to the key(s) in <root>/env/dump-recipients.txt: the preflight
# refuses an apply on the Mac Mini without that file, or without age, so no dump is ever written in plain. Each apply
# first deletes every dump older than DUMP_MAX_AGE_DAYS, then takes the new one, then keeps only the newest DUMPS_KEEP.
# The privacy policy states exactly that rule (legal.privacy.sections.retention.i11 in messages/en.json, its figures
# from src/lib/legal/backups.ts; tests/unit/launch/backups-in-service.test.ts holds them equal to these). A failed dump
# stops the apply before anything is migrated. THE EVIDENCE ROOM'S ROWS ARE LEFT OUT (17.1, D82): the dump keeps those
# tables' structure and none of their rows, so going back to it loses every study (and a restore says so).
readonly DUMPS_KEEP=3
# ONE argv word, exactly src/lib/game/evidence/room.ts's EVIDENCE_DUMP_EXCLUDE (tests/unit/deploy/deploy-scripts.test.ts
# holds the two equal): single-quoted here and double-quoted where it is passed, so no shell takes its quotes away or
# expands its star.
readonly EVIDENCE_DUMP_EXCLUDE='--exclude-table-data="Evidence"*'
readonly DUMP_MAX_AGE_DAYS=35
dump_recipients() { printf '%s/env/dump-recipients.txt' "$INKQ_ROOT"; }
check_dump_key() {
    [[ "$INKQ_HOST" == mac ]] || return 0
    local recipients
    recipients="$(dump_recipients)"
    [[ -s "$recipients" ]] || die "no ${recipients}: the pre-migration dump is always encrypted; put your age public key in it, one a line (docs/deployment.md, \"The pre-migration dump\")"
    command -v age > /dev/null || die "age is not installed (brew install age): the pre-migration dump is always encrypted to ${recipients}"
    age -R "$recipients" -o /dev/null < /dev/null > /dev/null 2>&1 || die "age refuses the key(s) in ${recipients}: each line must be an age public key (age1...)"
    printf '    pre-migration dump: encrypted to the key(s) in %s\n' "$recipients"
}
pre_migration_dump() {
    local env="$1" release="$2" commit="$3"
    local dir="${INKQ_ROOT}/dumps/${env}" recipients stamp out tmp old
    recipients="$(dump_recipients)"
    mkdir -p "$dir"; chmod 0700 "$dir"
    # Our own names only (a stamp, the commit, .dump.age). `-mmin`, never `-mtime`: BSD's find rounds a day up where
    # GNU's rounds it down, and the two agree on minutes. A partial file is a killed dump's (the lock is held).
    find "$dir" -maxdepth 1 -type f -name '*-before-*.partial' -delete
    find "$dir" -maxdepth 1 -type f \( -name '*-before-*.dump' -o -name '*-before-*.dump.age' \) -mmin "+$(( DUMP_MAX_AGE_DAYS * 1440 ))" -delete
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    out="${dir}/${stamp}-before-${commit:0:12}.dump.age"
    tmp="${out}.partial"
    if ! (
        umask 077
        compose_in "$env" "$release" "$commit" exec -T postgres pg_dump -U postgres --format=custom "$EVIDENCE_DUMP_EXCLUDE" inkquisitor | age -R "$recipients" -o "$tmp"
    ); then
        rm -f "${tmp:?}"
        die "the pre-migration dump failed: nothing was migrated or rolled"
    fi
    [[ -s "$tmp" ]] || { rm -f "${tmp:?}"; die "the pre-migration dump is empty: nothing was migrated or rolled"; }
    mv "$tmp" "$out"; chmod 0600 "$out"
    # A plain dump an earlier release left (before every dump was encrypted) goes once an encrypted one is kept.
    find "$dir" -maxdepth 1 -type f -name '*-before-*.dump' -delete
    # Newest first; all but the newest DUMPS_KEEP go.
    while read -r old; do
        rm -f "${old:?}"
    done < <(ls -1t -- "$dir"/*.dump.age 2> /dev/null | tail -n "+$((DUMPS_KEEP + 1))")
    printf '    pre-migration dump: kept, encrypted (the newest %s are kept; one older than %s days goes at the next apply)\n' "$DUMPS_KEEP" "$DUMP_MAX_AGE_DAYS"
}

# ONE ACTION AT A TIME on a host (7.4 review). The lock is a symbolic link whose target names its holder (`pid-<pid>`):
# `ln -sn` makes it atomically WITH its holder on both userlands (flock is not on macOS), so no lock is ever seen
# without one; a directory lock with its pid written afterwards was, and a second action read the empty pid as a dead
# holder and took the lock over. The target is a directory beside the lock holding the holder's `pid`, written BEFORE
# the link: an EARLIER release's remote.sh (an apply of an older commit pipes that commit's own) takes its lock with
# `mkdir .apply.lock`, then reads `.apply.lock/pid`, so through the link it reads a live holder and refuses, where a link
# to nothing read as a dead holder and was removed under a running action. `-n`: a link to a directory is never
# followed (ln would make the new link INSIDE the holder's directory); a real directory in the way (an earlier
# release's lock, taken in the moment before `ln`) gets the link inside it, which is not the lock: it is removed and
# the action refused. A live holder refuses. A dead holder's lock is taken over only under a second lock (the takeover
# directory, made atomically) and only while the link still names that same dead holder, so two takers can never
# remove each other's fresh lock. On exit a holder removes the lock only while it is still its own, then its directory.
readonly LOCK_PATH="${INKQ_ROOT}/.apply.lock"
readonly TAKEOVER_PATH="${INKQ_ROOT}/.apply.lock.takeover"
readonly LOCK_TARGET="pid-$$"
lock_holder() {
    local target
    target="$(readlink "$LOCK_PATH" 2> /dev/null)" || return 1
    [[ "$target" =~ ^pid-([0-9]+)$ ]] || { printf 'unknown'; return 0; }
    printf '%s' "${BASH_REMATCH[1]}"
}
release_lock() {
    if [[ "$(readlink "$LOCK_PATH" 2> /dev/null || true)" == "$LOCK_TARGET" ]]; then rm -f "$LOCK_PATH"; fi
    rm -rf "${INKQ_ROOT:?}/${LOCK_TARGET}"
}
refuse_earlier_release_lock() {
    if [[ -d "$LOCK_PATH" && ! -L "$LOCK_PATH" ]]; then
        die "an apply lock left by an earlier release is in the way (${LOCK_PATH}/): if no action is running on this host, remove it and run again"
    fi
}
# 0: the lock is ours. 1: something is in the way. A link made inside a real directory is removed again.
link_lock() {
    ln -sn "$LOCK_TARGET" "$LOCK_PATH" 2> /dev/null || return 1
    [[ "$(readlink "$LOCK_PATH" 2> /dev/null || true)" == "$LOCK_TARGET" ]] && return 0
    rm -f "${LOCK_PATH:?}/${LOCK_TARGET}"
    return 1
}
take_lock() {
    local holder now
    mkdir -p "$INKQ_ROOT"
    refuse_earlier_release_lock
    trap release_lock EXIT
    rm -rf "${INKQ_ROOT:?}/${LOCK_TARGET}"
    mkdir "${INKQ_ROOT}/${LOCK_TARGET}"
    printf '%s\n' "$$" > "${INKQ_ROOT}/${LOCK_TARGET}/pid"
    if ! link_lock; then
        refuse_earlier_release_lock
        holder="$(lock_holder || true)"
        [[ "$holder" != unknown ]] || die "${LOCK_PATH} names no holder: if no action is running on this host, remove it and run again"
        if [[ -n "$holder" ]] && kill -0 "$holder" 2> /dev/null; then die "another action is running on this host (pid ${holder}): wait for it to finish"; fi
        mkdir "$TAKEOVER_PATH" 2> /dev/null || die "another action is taking over a stale apply lock: try again in a moment (if none is, remove ${TAKEOVER_PATH})"
        now="$(lock_holder || true)"
        if [[ -n "$now" && ( "$now" != "$holder" || "$now" == unknown ) ]] || { [[ -n "$now" ]] && kill -0 "$now" 2> /dev/null; }; then
            rmdir "$TAKEOVER_PATH"
            die "another action is running on this host (pid ${now}): wait for it to finish"
        fi
        if [[ -n "$now" ]]; then rm -f "$LOCK_PATH"; rm -rf "${INKQ_ROOT:?}/pid-${now}"; fi
        if ! link_lock; then
            rmdir "$TAKEOVER_PATH"
            refuse_earlier_release_lock
            die "another action took the apply lock: wait for it to finish"
        fi
        rmdir "$TAKEOVER_PATH"
    fi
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
    check_dump_key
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

# THE BACKUP BEFORE A CHANGE runs the RUNNING release's backup.sh (current/, before anything moves it), never the
# release being applied or rolled back to. backup.sh's compose() reads the running release's compose file, and a
# script and its compose file change together (a variable the file requires is one the script sets: A-88's
# INKQUISITOR_MOUNTS_DIR). The target's script against the running file was refused by Compose on a rollback to a
# release older than such a change, and a refused rollback is the one that matters. The nightly timer runs the same
# script (deploy/backup/systemd/inkquisitor-backup@.service).
running_backup_script() { printf '%s/%s/current/deploy/backup/backup.sh' "$INKQ_ROOT" "$1"; }

apply() {
    local env="$1" commit="$2" tarball="$3" sha="$4" release clamav_before
    preflight "$env" "$commit" "$tarball" "$sha"
    release="${INKQ_ROOT}/releases/${commit}"
    step "apply: ${env} at ${commit}"
    docker network inspect "$EDGE_NETWORK" > /dev/null 2>&1 || run docker network create "$EDGE_NETWORK"
    step "pulling the images"
    run compose_in "$env" "$release" "$commit" pull --quiet
    if [[ -L "${INKQ_ROOT}/${env}/current" ]] && backups_on; then
        # A release is deployed, so there is a database to lose: only a backup that ran counts. backup.sh's exit 3
        # ("not running: nothing to back up", for the nightly timer before a stack exists) is a refusal here, never
        # a skip: a stopped database refuses the apply, and the operator starts it (or finds out why it stopped) and
        # applies again. The script is the RUNNING release's (running_backup_script), never the one being applied.
        step "backing up before the migration"
        run bash "$(running_backup_script "$env")" "$env" \
            || die "the backup did not complete (exit $?; 3 is a database that is not running): nothing was migrated or rolled"
    elif ! backups_on; then
        step "no backup before the migration: backups are off on this host (D47)"
        if [[ -L "${INKQ_ROOT}/${env}/current" ]]; then
            step "a local dump before the migration (not a backup: it stays on this disk)"
            pre_migration_dump "$env" "$release" "$commit"
        fi
    fi
    step "starting the data services"
    # Postgres's init script must be on its path before Postgres is first created; the rest is staged with the roll.
    stage_mounts "$env" "$release" missing
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" postgres pgbouncer redis
    step "migrating (forward-only: prisma migrate deploy)"
    run compose_in "$env" "$release" "$commit" --profile tools run --rm --no-deps migrate
    # RECORDED BEFORE THE ROLL: from here the new release's containers may be running, so a failure from now on (a
    # service that never turns healthy, readiness, the exposure check) leaves current naming what runs and previous the
    # release before it, and ACTION=rollback returns to that one, never two releases back.
    record_release "$env" "$release" "$commit"
    step "rolling the services"
    clamav_before="$(clamav_container "$env" "$release" "$commit")"
    stage_mounts "$env" "$release"
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" --remove-orphans
    reload_caddy_if_changed "$env" "$release" "$commit"
    recreate_clamav_if_conf_changed "$env" "$release" "$commit" "$clamav_before"
    step "verifying"
    wait_ready "$env" "$release" "$commit"
    check_not_exposed "$env"
    install_backups "$env" "$release"
    prune_releases
    step "applied: ${env} runs ${commit}"
}

rollback() {
    local env="$1"
    local dir="${INKQ_ROOT}/${env}" release commit clamav_before
    check_env_arg "$env"
    [[ -L "${dir}/previous" && -f "${dir}/previous-commit" ]] || die "${env} has no previous release to roll back to"
    release="$(readlink "${dir}/previous")"; commit="$(cat "${dir}/previous-commit")"
    check_commit_arg "$commit"
    step "rollback: ${env} to ${commit} (no migration: the schema stays where it is, forward-only)"
    check_env_file "$env" "$release"
    if backups_on; then
        # The release being left's script, not the target's: an older backup.sh cannot read a newer compose file.
        step "backing up first"
        run bash "$(running_backup_script "$env")" "$env" \
            || die "the backup did not complete (exit $?; 3 is a database that is not running): nothing was rolled back"
    fi
    clamav_before="$(clamav_container "$env" "$release" "$commit")"
    stage_mounts "$env" "$release"
    run compose_in "$env" "$release" "$commit" up -d --wait --wait-timeout "$READY_TIMEOUT_SECONDS" --remove-orphans
    reload_caddy_if_changed "$env" "$release" "$commit"
    recreate_clamav_if_conf_changed "$env" "$release" "$commit" "$clamav_before"
    wait_ready "$env" "$release" "$commit"
    # Recorded AFTER the roll, unlike an apply's: a rollback that fails part way leaves current naming the release it
    # left and previous the one it went for, so ACTION=rollback run again goes for the same release, never back.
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
