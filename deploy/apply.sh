#!/usr/bin/env bash
#
# deploy/apply.sh — put a commit on the VM (7.4, D47). PREFLIGHT BY DEFAULT; CONFIRM=1 acts.
#
#   ENVIRONMENT=staging    VM_SSH_TARGET=deploy@<vm> deploy/apply.sh                      # preflight HEAD's commit
#   ENVIRONMENT=staging    VM_SSH_TARGET=deploy@<vm> CONFIRM=1 deploy/apply.sh            # apply it
#   ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> COMMIT=<sha> CONFIRM=1 deploy/apply.sh
#   ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> ACTION=rollback CONFIRM=1 deploy/apply.sh
#
# ACTION is one of the VM's fixed list (deploy/vm-apply/remote.sh): apply (the default), rollback, backup-now,
# restore-drill, retire-embeddings. Without CONFIRM=1 an apply is its preflight and every other action is refused. DRY_RUN=1 prints the
# commands and runs none. Variables:
#
#   ENVIRONMENT        production | staging (required)
#   COMMIT             the commit to deploy (default: HEAD); it must be on origin/main, whose commits alone have
#                      published images (the App images workflow)
#   VM_SSH_TARGET      user@host for ssh (required); the user needs sudo on the VM (root-equivalent: docker)
#   VM_SSH_OPTIONS     extra ssh options, e.g. "-i ~/.ssh/inkquisitor -o UserKnownHostsFile=…" (word-split)
#   APPLY_PUBLIC_LOG=1 the VM prints step names and states only (the VM apply workflow, whose log is public)
#
# What an apply does, in order (docs/deployment.md, "Deploying"): ship the release (exactly deploy/deploy-set.txt,
# from the commit, by `git archive`; its SHA-256 checked on the VM), preflight (env file, images, configuration),
# pull, back up the database, start the data services, `prisma migrate deploy` (forward-only, before any new app
# container starts), roll every service with `up --wait`, verify /api/readyz inside the container and through Caddy,
# then record the release and keep the previous one for a rollback.
#
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

ENVIRONMENT="${ENVIRONMENT:-}"
ACTION="${ACTION:-apply}"
CONFIRM="${CONFIRM:-0}"
DRY_RUN="${DRY_RUN:-0}"
APPLY_PUBLIC_LOG="${APPLY_PUBLIC_LOG:-0}"
VM_SSH_TARGET="${VM_SSH_TARGET:-}"
read -r -a SSH_OPTS <<< "${VM_SSH_OPTIONS:-}"
SSH_OPTS+=(-o BatchMode=yes -o ServerAliveInterval=30)

die() { printf 'apply: %s\n' "$*" >&2; exit 1; }

[[ "$ENVIRONMENT" == production || "$ENVIRONMENT" == staging ]] || die "ENVIRONMENT must be production or staging"
case "$ACTION" in apply|rollback|backup-now|restore-drill|retire-embeddings) ;; *) die "ACTION must be apply, rollback, backup-now, restore-drill or retire-embeddings" ;; esac
[[ -n "$VM_SSH_TARGET" || "$DRY_RUN" == 1 ]] || die "VM_SSH_TARGET (user@host) is required"

COMMIT="$(git rev-parse --verify "${COMMIT:-HEAD}^{commit}")" || die "COMMIT does not name a commit"
INKQUISITOR_IMAGE_TAG="sha-${COMMIT}"

remote_script() { git show "${COMMIT}:deploy/vm-apply/remote.sh"; }
on_vm() {
    # The script that acts is the deployed commit's own, piped in: never a copy already on the VM.
    if [[ "$DRY_RUN" == 1 ]]; then printf 'would run on the VM: sudo bash -s -- %s\n' "$*"; return 0; fi
    remote_script | ssh "${SSH_OPTS[@]}" "$VM_SSH_TARGET" "sudo APPLY_PUBLIC_LOG=${APPLY_PUBLIC_LOG} bash -s -- $*"
}

if [[ "$ACTION" == apply ]]; then
    if [[ "$DRY_RUN" != 1 ]]; then git fetch --quiet origin main; fi
    git merge-base --is-ancestor "$COMMIT" origin/main || die "${COMMIT} is not on origin/main: only main's commits have published images"
    printf 'apply: %s %s, images %s\n' "$ENVIRONMENT" "$( [[ "$CONFIRM" == 1 ]] && echo APPLY || echo PREFLIGHT )" "$INKQUISITOR_IMAGE_TAG"

    # The release: exactly the deploy set, from the commit.
    mapfile -t SET < <(grep -Ev '^\s*(#|$)' deploy/deploy-set.txt)
    TARBALL="$(mktemp -t inkquisitor-release.XXXXXX.tar)"
    trap 'rm -f "$TARBALL"' EXIT
    git archive --format=tar -o "$TARBALL" "$COMMIT" -- "${SET[@]}"
    SHA="$(sha256sum "$TARBALL" | cut -d' ' -f1)"
    REMOTE_TAR="inkquisitor-release-${COMMIT}.tar"
    if [[ "$DRY_RUN" == 1 ]]; then
        printf 'would upload %s (%s files, sha256 %s) to ~/%s\n' "$TARBALL" "${#SET[@]}" "$SHA" "$REMOTE_TAR"
    else
        ssh "${SSH_OPTS[@]}" "$VM_SSH_TARGET" "umask 077; cat > ${REMOTE_TAR}" < "$TARBALL"
    fi
    # Expanded by the ssh user's own shell on the VM, before sudo: the tarball is in that user's home.
    REMOTE_PATH='"$HOME/'"${REMOTE_TAR}"'"'
    if [[ "$CONFIRM" == 1 ]]; then
        on_vm apply "$ENVIRONMENT" "$COMMIT" "$REMOTE_PATH" "$SHA"
    else
        on_vm preflight "$ENVIRONMENT" "$COMMIT" "$REMOTE_PATH" "$SHA"
        printf 'apply: preflight only. Run again with CONFIRM=1 to apply.\n'
    fi
    exit 0
fi

[[ "$CONFIRM" == 1 ]] || die "${ACTION} changes the VM: run it with CONFIRM=1 (there is no preflight of it)"
on_vm "$ACTION" "$ENVIRONMENT"
