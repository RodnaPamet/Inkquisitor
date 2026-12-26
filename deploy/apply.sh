#!/usr/bin/env bash
#
# deploy/apply.sh — put a commit on a host (7.4, D47). PREFLIGHT BY DEFAULT; CONFIRM=1 acts.
#
# THE MAC MINI (the primary host, DEPLOY_TARGET=mac): run on the Mac Mini itself, from a checkout, as its own user.
# GitHub's runners cannot reach the Mac Mini (it accepts no inbound connection), so there is no workflow for it and no SSH: the release is unpacked
# and the host script run locally, with the same preflight, migrations, roll and checks as on the VM.
#
#   DEPLOY_TARGET=mac ENVIRONMENT=production deploy/apply.sh                             # preflight HEAD's commit
#   DEPLOY_TARGET=mac ENVIRONMENT=production CONFIRM=1 deploy/apply.sh                   # apply it
#   DEPLOY_TARGET=mac ENVIRONMENT=production ACTION=rollback CONFIRM=1 deploy/apply.sh
#
# THE VM (the later target, DEPLOY_TARGET=vm, the default): over SSH, or the VM apply workflow.
#
#   ENVIRONMENT=staging    VM_SSH_TARGET=deploy@<vm> deploy/apply.sh                      # preflight HEAD's commit
#   ENVIRONMENT=staging    VM_SSH_TARGET=deploy@<vm> CONFIRM=1 deploy/apply.sh            # apply it
#   ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> COMMIT=<sha> CONFIRM=1 deploy/apply.sh
#   ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> ACTION=rollback CONFIRM=1 deploy/apply.sh
#
# ACTION is one of the host's fixed list (deploy/vm-apply/remote.sh): apply (the default), rollback, backup-now,
# restore-drill, retire-embeddings (the two backup actions are the VM's: backups are off on the Mac Mini, D47). Without
# CONFIRM=1 an apply is its preflight and every other action is refused. DRY_RUN=1 prints the commands and runs none.
# Bash 4.4 or later (macOS ships 3.2: `brew install bash`); BSD tools are enough. Variables:
#
#   DEPLOY_TARGET      mac | vm (default vm)
#   ENVIRONMENT        production | staging (required; production only on the Mac Mini)
#   COMMIT             the commit to deploy (default: HEAD); it must be on origin/main, whose commits alone have
#                      published images (the App images workflow)
#   VM_SSH_TARGET      the VM only: user@host for ssh (required); the user needs sudo on the VM (root-equivalent: docker)
#   VM_SSH_OPTIONS     the VM only: extra ssh options, e.g. "-i ~/.ssh/inkquisitor -o UserKnownHostsFile=…" (word-split)
#   APPLY_PUBLIC_LOG=1 the VM prints step names and states only (the VM apply workflow, whose log is public)
#
# What an apply does, in order (docs/deployment.md, "Deploying"): ship the release (exactly the COMMIT's own
# deploy/deploy-set.txt, from the commit, by `git archive`; its SHA-256 checked on the host), preflight (env file,
# images and their architecture, configuration), pull, back up the database (the VM; an encrypted local dump on the
# Mac Mini), start the data services, `prisma migrate deploy` (forward-only, before any new app container starts),
# record the release (keeping the previous one for a rollback), roll every service with `up --wait`, then verify
# /api/readyz inside the container and from outside (through Caddy on the VM, through the tunnel on the Mac Mini).
#
set -euo pipefail
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )) || { printf 'apply: bash 4.4 or later is required (this is %s; on macOS: brew install bash)\n' "$BASH_VERSION" >&2; exit 1; }

cd "$(git rev-parse --show-toplevel)"

DEPLOY_TARGET="${DEPLOY_TARGET:-vm}"
ENVIRONMENT="${ENVIRONMENT:-}"
ACTION="${ACTION:-apply}"
CONFIRM="${CONFIRM:-0}"
DRY_RUN="${DRY_RUN:-0}"
APPLY_PUBLIC_LOG="${APPLY_PUBLIC_LOG:-0}"
VM_SSH_TARGET="${VM_SSH_TARGET:-}"
read -r -a SSH_OPTS <<< "${VM_SSH_OPTIONS:-}"
SSH_OPTS+=(-o BatchMode=yes -o ServerAliveInterval=30)

die() { printf 'apply: %s\n' "$*" >&2; exit 1; }

[[ "$DEPLOY_TARGET" == mac || "$DEPLOY_TARGET" == vm ]] || die "DEPLOY_TARGET must be mac or vm"
[[ "$ENVIRONMENT" == production || "$ENVIRONMENT" == staging ]] || die "ENVIRONMENT must be production or staging"
[[ "$DEPLOY_TARGET" == vm || "$ENVIRONMENT" == production ]] || die "there is no staging on the Mac Mini (D47): ENVIRONMENT must be production"
case "$ACTION" in apply|rollback|backup-now|restore-drill|retire-embeddings) ;; *) die "ACTION must be apply, rollback, backup-now, restore-drill or retire-embeddings" ;; esac
[[ "$DEPLOY_TARGET" == mac || -n "$VM_SSH_TARGET" || "$DRY_RUN" == 1 ]] || die "VM_SSH_TARGET (user@host) is required"

COMMIT="$(git rev-parse --verify "${COMMIT:-HEAD}^{commit}")" || die "COMMIT does not name a commit"
INKQUISITOR_IMAGE_TAG="sha-${COMMIT}"

remote_script() { git show "${COMMIT}:deploy/vm-apply/remote.sh"; }
on_host() {
    # The script that acts is the deployed commit's own, piped in: never a copy already on the host.
    if [[ "$DEPLOY_TARGET" == mac ]]; then
        if [[ "$DRY_RUN" == 1 ]]; then printf 'would run on this Mac: INKQ_HOST=mac bash -s -- %s\n' "$*"; return 0; fi
        # The same bash that runs this script (4.4 or later), never macOS's /bin/bash 3.2.
        remote_script | INKQ_HOST=mac APPLY_PUBLIC_LOG=0 "$BASH" -s -- "$@"
        return
    fi
    if [[ "$DRY_RUN" == 1 ]]; then printf 'would run on the VM: sudo bash -s -- %s\n' "$*"; return 0; fi
    remote_script | ssh "${SSH_OPTS[@]}" "$VM_SSH_TARGET" "sudo APPLY_PUBLIC_LOG=${APPLY_PUBLIC_LOG} bash -s -- $*"
}
sha256_of() { if command -v sha256sum > /dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

if [[ "$ACTION" == apply ]]; then
    if [[ "$DRY_RUN" != 1 ]]; then git fetch --quiet origin main; fi
    git merge-base --is-ancestor "$COMMIT" origin/main || die "${COMMIT} is not on origin/main: only main's commits have published images"
    printf 'apply: %s %s %s, images %s\n' "$DEPLOY_TARGET" "$ENVIRONMENT" "$( [[ "$CONFIRM" == 1 ]] && echo APPLY || echo PREFLIGHT )" "$INKQUISITOR_IMAGE_TAG"

    # The release: exactly the deploy set, from the commit, as that commit lists it (never the checkout's list: a file
    # the set gained since is not in an older commit, and one it lost since is still one the older release needs).
    SET_TEXT="$(git show "${COMMIT}:deploy/deploy-set.txt")" || die "${COMMIT} has no deploy/deploy-set.txt"
    mapfile -t SET < <(grep -Ev '^[[:space:]]*(#|$)' <<< "$SET_TEXT")
    (( ${#SET[@]} )) || die "${COMMIT}'s deploy/deploy-set.txt lists no file"
    TARBALL="$(mktemp "${TMPDIR:-/tmp}/inkquisitor-release.XXXXXX")"
    trap 'rm -f "$TARBALL"' EXIT
    git archive --format=tar -o "$TARBALL" "$COMMIT" -- "${SET[@]}"
    SHA="$(sha256_of "$TARBALL")"
    REMOTE_TAR="inkquisitor-release-${COMMIT}.tar"
    if [[ "$DEPLOY_TARGET" == mac ]]; then
        # On this Mac: the host script reads the tarball where it is (and removes it once unpacked).
        printf 'apply: the release: %s files, sha256 %s\n' "${#SET[@]}" "$SHA"
        REMOTE_PATH="$TARBALL"
    else
        if [[ "$DRY_RUN" == 1 ]]; then
            printf 'would upload %s (%s files, sha256 %s) to ~/%s\n' "$TARBALL" "${#SET[@]}" "$SHA" "$REMOTE_TAR"
        else
            ssh "${SSH_OPTS[@]}" "$VM_SSH_TARGET" "umask 077; cat > ${REMOTE_TAR}" < "$TARBALL"
        fi
        # Expanded by the ssh user's own shell on the VM, before sudo: the tarball is in that user's home.
        REMOTE_PATH='"$HOME/'"${REMOTE_TAR}"'"'
    fi
    if [[ "$CONFIRM" == 1 ]]; then
        on_host apply "$ENVIRONMENT" "$COMMIT" "$REMOTE_PATH" "$SHA"
    else
        on_host preflight "$ENVIRONMENT" "$COMMIT" "$REMOTE_PATH" "$SHA"
        printf 'apply: preflight only. Run again with CONFIRM=1 to apply.\n'
    fi
    exit 0
fi

[[ "$CONFIRM" == 1 ]] || die "${ACTION} changes the host: run it with CONFIRM=1 (there is no preflight of it)"
on_host "$ACTION" "$ENVIRONMENT"
