#!/usr/bin/env bash
#
# deploy/check-drift.sh — is the host running what git says? (7.4, D47)
#
#   DEPLOY_TARGET=mac deploy/check-drift.sh                                    # on the Mac Mini, from a checkout
#   ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> deploy/check-drift.sh     # the VM, over SSH
#
# Reads the running release's file hashes from the host (the read-only `drift-manifest` check: locally on the Mac
# Mini, over SSH on the VM) and compares them with the same files at the commit the host says it runs
# (deploy/deploy-set.txt, from git). Then says how that commit stands against origin/main, and which deployed files
# main has changed since. Bash 4.4 or later; BSD tools are enough (macOS: `brew install bash`).
#
#   exit 0  the host runs its commit's files exactly (whether or not main has moved on)
#   exit 1  DRIFT: a file on the host differs from its commit, is missing, or is extra (someone edited the host copy)
#   exit 2  it could not tell (no SSH, no release, a commit git does not have)
#
# Nothing on the host is changed and no file content is printed: names and hashes only. The fix for drift is never to
# edit the host copy back: it is a pull request to the repository file, then deploy/apply.sh.
#
set -euo pipefail
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )) || { printf 'drift: bash 4.4 or later is required (this is %s; on macOS: brew install bash)\n' "$BASH_VERSION" >&2; exit 2; }
cd "$(git rev-parse --show-toplevel)"
DEPLOY_TARGET="${DEPLOY_TARGET:-vm}"
ENVIRONMENT="${ENVIRONMENT:-production}"
[[ "$DEPLOY_TARGET" == mac || "$DEPLOY_TARGET" == vm ]] || { echo "drift: DEPLOY_TARGET is mac or vm" >&2; exit 2; }
[[ "$ENVIRONMENT" == production || "$ENVIRONMENT" == staging ]] || { echo "drift: ENVIRONMENT is production or staging" >&2; exit 2; }

# A template every time: BSD's mktemp is not held to take none.
MANIFEST="$(mktemp "${TMPDIR:-/tmp}/inkquisitor-drift.XXXXXX")"; EXPECTED="$(mktemp "${TMPDIR:-/tmp}/inkquisitor-drift.XXXXXX")"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/inkquisitor-drift.XXXXXX")"
trap 'rm -rf "$MANIFEST" "$EXPECTED" "$WORK"' EXIT

if [[ -n "${DRIFT_MANIFEST_FILE:-}" ]]; then
    cp "$DRIFT_MANIFEST_FILE" "$MANIFEST"          # a manifest read earlier (the VM check workflow's output, a test)
else
    DEPLOY_TARGET="$DEPLOY_TARGET" "$BASH" deploy/vm-check/check.sh drift-manifest "$ENVIRONMENT" > "$MANIFEST" || { echo "drift: could not read the host's manifest" >&2; exit 2; }
fi
COMMIT="$(sed -n 's/^commit \([0-9a-f]\{40\}\)$/\1/p' "$MANIFEST")"
[[ -n "$COMMIT" ]] || { echo "drift: the manifest names no commit" >&2; exit 2; }
git cat-file -e "${COMMIT}^{commit}" 2>/dev/null || git fetch --quiet origin main || true
git cat-file -e "${COMMIT}^{commit}" 2>/dev/null || { echo "drift: git does not have ${COMMIT}" >&2; exit 2; }

# The set as the HOST'S commit lists it, never the checkout's: a file the set gained since is not in that commit, and
# one it lost since is still in the release the host runs.
set_of() { git show "${1}:deploy/deploy-set.txt" | grep -Ev '^[[:space:]]*(#|$)'; }
SET_TEXT="$(set_of "$COMMIT")" || { echo "drift: ${COMMIT} has no deploy/deploy-set.txt" >&2; exit 2; }
mapfile -t SET <<< "$SET_TEXT"
git archive --format=tar "$COMMIT" -- "${SET[@]}" | tar -xf - -C "$WORK" || { echo "drift: could not unpack ${COMMIT}'s deploy set" >&2; exit 2; }
# `hash  path` per file, as sha256sum and `shasum -a 256` both write it; no GNU-only `find -printf` or `xargs -r`.
sha256_lines() { if command -v sha256sum > /dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
(cd "$WORK" && find . -type f | sed 's#^\./##' | LC_ALL=C sort | while IFS= read -r f; do sha256_lines "$f"; done) > "$EXPECTED"

echo "${ENVIRONMENT} runs ${COMMIT}"
DRIFT=0
if ! diff <(grep -v '^commit ' "$MANIFEST") "$EXPECTED" > /dev/null; then
    DRIFT=1
    echo "DRIFT: the host's release files differ from ${COMMIT}:"
    join -j 2 -a 1 -a 2 -e MISSING -o 0,1.1,2.1 <(grep -v '^commit ' "$MANIFEST" | sort -k2) <(sort -k2 "$EXPECTED") \
        | awk '$2 != $3 { state = ($1 ~ /^mounts\//) ? "differs from the release (the copy a container binds)" : ($2 == "MISSING") ? "missing on the host" : ($3 == "MISSING") ? "extra on the host" : "changed on the host"; print "  " $1 ": " state }'
else
    echo "the host's release files are exactly ${COMMIT}'s"
fi

if git rev-parse --verify --quiet origin/main > /dev/null; then
    MAIN="$(git rev-parse origin/main)"
    if [[ "$MAIN" == "$COMMIT" ]]; then
        echo "origin/main is the same commit"
    elif git merge-base --is-ancestor "$COMMIT" "$MAIN"; then
        echo "origin/main is $(git rev-list --count "${COMMIT}..${MAIN}") commits ahead; deployed files main has changed since:"
        # The files either commit deploys: what runs now, and what an apply of main would ship.
        mapfile -t MAIN_SET < <(set_of "$MAIN" || true)
        git diff --name-only "$COMMIT" "$MAIN" -- "${SET[@]}" "${MAIN_SET[@]}" | sed 's/^/  /'
    else
        echo "WARNING: ${COMMIT} is not on origin/main"
    fi
fi
exit "$DRIFT"
