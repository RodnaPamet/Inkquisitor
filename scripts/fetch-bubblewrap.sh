#!/usr/bin/env bash
# Fetch bubblewrap, the exporter's sandbox (6.H-b, owner decision D42), for an Ubuntu 24.04 (noble) amd64 machine
# without installing a package: CI's Test and E2E jobs run it, as they run fetch-epubcheck.sh, because an apt-get on
# the runner reaches Ubuntu's package index, whose timeouts have failed jobs before (tests/unit/ci-workflow.test.ts
# keeps apt-get out of them). The exporter IMAGE does not use this: it installs Alpine's bubblewrap with apk.
#
#   bash scripts/fetch-bubblewrap.sh <dir>   → <dir>/usr/bin/bwrap   (EXPORT_BWRAP_PATH names it)
#
# The .deb is PINNED by version and SHA-256 and verified before it is unpacked; any mismatch exits non-zero and leaves
# nothing in <dir>. It is fetched from the Ubuntu archive's pool, then, once a later update has moved it out of the
# pool, from Launchpad's permanent copy of the same file. bwrap links only libc, libcap and libselinux, which every
# Ubuntu runner carries. It is NOT setuid: it needs unprivileged user namespaces, which Ubuntu 24.04's AppArmor
# restricts by default (the jobs lift that with the kernel.apparmor_restrict_unprivileged_userns sysctl).
#
# Needs curl, dpkg-deb and sha256sum.
set -euo pipefail

BUBBLEWRAP_VERSION=0.9.0-1ubuntu0.3
BUBBLEWRAP_SHA256=2461f1beee9cb04c8942739fe1a2b37e7b7c2a3d518f0779dc75f9245baa3094
DEB="bubblewrap_${BUBBLEWRAP_VERSION}_amd64.deb"
SOURCES=(
  "https://archive.ubuntu.com/ubuntu/pool/main/b/bubblewrap/${DEB}"
  "https://launchpad.net/ubuntu/+archive/primary/+files/${DEB}"
)

dest="${1:?usage: fetch-bubblewrap.sh <dir>}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fetched=""
for url in "${SOURCES[@]}"; do
  if curl -fsSL --retry 6 --retry-max-time 300 --retry-all-errors -o "$work/$DEB" "$url"; then
    fetched="$url"
    break
  fi
done
if [ -z "$fetched" ]; then
  echo "fetch-bubblewrap: ${DEB} could not be fetched from any source" >&2
  exit 1
fi
echo "${BUBBLEWRAP_SHA256}  $work/$DEB" | sha256sum -c -
dpkg-deb -x "$work/$DEB" "$work/x"
test -x "$work/x/usr/bin/bwrap"

rm -rf "$dest"
mkdir -p "$(dirname "$dest")"
mv "$work/x" "$dest"
"$dest/usr/bin/bwrap" --version
