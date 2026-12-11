#!/usr/bin/env bash
#
# deploy/vm-check/check.sh <check> [env] — one of a host's READ-ONLY checks (deploy/vm-check/remote.sh). On the VM
# (DEPLOY_TARGET=vm, the default) over SSH: the VM check workflow runs it; so can an operator, with VM_SSH_TARGET and
# VM_SSH_OPTIONS as for deploy/apply.sh. On the Mac Mini (DEPLOY_TARGET=mac), locally, as its own user.
#
set -euo pipefail
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )) || { printf 'check: bash 4.4 or later is required (this is %s; on macOS: brew install bash)\n' "$BASH_VERSION" >&2; exit 1; }
cd "$(git rev-parse --show-toplevel)"
CHECK="${1:-}"; ENVIRONMENT="${2:-production}"; DEPLOY_TARGET="${DEPLOY_TARGET:-vm}"
case "$CHECK" in containers|health|release|backups|disk|versions|drift-manifest|embeddings|embedding-calibration) ;; *) echo "check: unknown check" >&2; exit 1 ;; esac
[[ "$ENVIRONMENT" == production || "$ENVIRONMENT" == staging ]] || { echo "check: the environment is production or staging" >&2; exit 1; }
if [[ "$DEPLOY_TARGET" == mac ]]; then
    INKQ_HOST=mac exec "$BASH" deploy/vm-check/remote.sh "$CHECK" "$ENVIRONMENT"
fi
[[ "$DEPLOY_TARGET" == vm ]] || { echo "check: DEPLOY_TARGET is mac or vm" >&2; exit 1; }
[[ -n "${VM_SSH_TARGET:-}" ]] || { echo "check: VM_SSH_TARGET (user@host) is required" >&2; exit 1; }
read -r -a SSH_OPTS <<< "${VM_SSH_OPTIONS:-}"
ssh "${SSH_OPTS[@]}" -o BatchMode=yes "$VM_SSH_TARGET" "sudo bash -s -- ${CHECK} ${ENVIRONMENT}" < deploy/vm-check/remote.sh
