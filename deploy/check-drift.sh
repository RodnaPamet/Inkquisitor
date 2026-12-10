#!/usr/bin/env bash
#
# deploy/check-drift.sh — is the VM running what git says? (7.4, D47)
#
#   ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> deploy/check-drift.sh
#
# Reads the running release's file hashes from the VM (the read-only `drift-manifest` check) and compares them with
# the same files at the commit the VM says it runs (deploy/deploy-set.txt, from git). Then says how that commit
# stands against origin/main, and which deployed files main has changed since.
#
#   exit 0  the VM runs its commit's files exactly (whether or not main has moved on)
#   exit 1  DRIFT: a file on the VM differs from its commit, is missing, or is extra (someone edited the host copy)
#   exit 2  it could not tell (no SSH, no release, a commit git does not have)
#
# Nothing on the VM is changed and no file content is printed: names and hashes only. The fix for drift is never to
# edit the host copy back: it is a pull request to the repository file, then deploy/apply.sh.
#
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
ENVIRONMENT="${ENVIRONMENT:-production}"
[[ "$ENVIRONMENT" == production || "$ENVIRONMENT" == staging ]] || { echo "drift: ENVIRONMENT is production or staging" >&2; exit 2; }

MANIFEST="$(mktemp)"; EXPECTED="$(mktemp)"; WORK="$(mktemp -d)"
trap 'rm -rf "$MANIFEST" "$EXPECTED" "$WORK"' EXIT

if [[ -n "${DRIFT_MANIFEST_FILE:-}" ]]; then
    cp "$DRIFT_MANIFEST_FILE" "$MANIFEST"          # a manifest read earlier (the VM check workflow's output, a test)
else
    bash deploy/vm-check/check.sh drift-manifest "$ENVIRONMENT" > "$MANIFEST" || { echo "drift: could not read the VM's manifest" >&2; exit 2; }
fi
COMMIT="$(sed -n 's/^commit \([0-9a-f]\{40\}\)$/\1/p' "$MANIFEST")"
[[ -n "$COMMIT" ]] || { echo "drift: the manifest names no commit" >&2; exit 2; }
git cat-file -e "${COMMIT}^{commit}" 2>/dev/null || git fetch --quiet origin main || true
git cat-file -e "${COMMIT}^{commit}" 2>/dev/null || { echo "drift: git does not have ${COMMIT}" >&2; exit 2; }

mapfile -t SET < <(grep -Ev '^\s*(#|$)' deploy/deploy-set.txt)
git archive --format=tar "$COMMIT" -- "${SET[@]}" | tar -xf - -C "$WORK"
(cd "$WORK" && find . -type f -printf '%P\n' | LC_ALL=C sort | xargs -r sha256sum) > "$EXPECTED"

echo "${ENVIRONMENT} runs ${COMMIT}"
DRIFT=0
if ! diff <(grep -v '^commit ' "$MANIFEST") "$EXPECTED" > /dev/null; then
    DRIFT=1
    echo "DRIFT: the VM's release files differ from ${COMMIT}:"
    join -j 2 -a 1 -a 2 -e MISSING -o 0,1.1,2.1 <(grep -v '^commit ' "$MANIFEST" | sort -k2) <(sort -k2 "$EXPECTED") \
        | awk '$2 != $3 { state = ($2 == "MISSING") ? "missing on the VM" : ($3 == "MISSING") ? "extra on the VM" : "changed on the VM"; print "  " $1 ": " state }'
else
    echo "the VM's release files are exactly ${COMMIT}'s"
fi

if git rev-parse --verify --quiet origin/main > /dev/null; then
    MAIN="$(git rev-parse origin/main)"
    if [[ "$MAIN" == "$COMMIT" ]]; then
        echo "origin/main is the same commit"
    elif git merge-base --is-ancestor "$COMMIT" "$MAIN"; then
        echo "origin/main is $(git rev-list --count "${COMMIT}..${MAIN}") commits ahead; deployed files main has changed since:"
        git diff --name-only "$COMMIT" "$MAIN" -- "${SET[@]}" | sed 's/^/  /'
    else
        echo "WARNING: ${COMMIT} is not on origin/main"
    fi
fi
exit "$DRIFT"
