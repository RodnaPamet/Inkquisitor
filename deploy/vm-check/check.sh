#!/usr/bin/env bash
#
# deploy/vm-check/check.sh <check> [env] — one of the VM's READ-ONLY checks (deploy/vm-check/remote.sh), over SSH.
# The VM check workflow runs it; so can an operator. VM_SSH_TARGET and VM_SSH_OPTIONS as for deploy/apply.sh.
#
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
CHECK="${1:-}"; ENVIRONMENT="${2:-production}"
case "$CHECK" in containers|health|release|backups|disk|versions|drift-manifest) ;; *) echo "check: unknown check" >&2; exit 1 ;; esac
[[ "$ENVIRONMENT" == production || "$ENVIRONMENT" == staging ]] || { echo "check: the environment is production or staging" >&2; exit 1; }
[[ -n "${VM_SSH_TARGET:-}" ]] || { echo "check: VM_SSH_TARGET (user@host) is required" >&2; exit 1; }
read -r -a SSH_OPTS <<< "${VM_SSH_OPTIONS:-}"
ssh "${SSH_OPTS[@]}" -o BatchMode=yes "$VM_SSH_TARGET" "sudo bash -s -- ${CHECK} ${ENVIRONMENT}" < deploy/vm-check/remote.sh
