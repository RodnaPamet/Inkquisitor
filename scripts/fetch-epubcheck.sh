#!/usr/bin/env bash
# Fetch EPUBCheck at its pinned release into <dir>, verifying the archive's
# SHA-256 before anything is unpacked (Phase 6.2, D39). The ONE place the
# version and checksum are written: the exporter image (deploy/exporter/
# Dockerfile) and CI's Test job both run this script, and
# tests/unit/export/epubcheck-pin.test.ts holds them to it.
#
#   bash scripts/fetch-epubcheck.sh <dir>   → <dir>/epubcheck.jar (and its lib/)
#
# Needs curl, unzip and sha256sum. A checksum mismatch exits non-zero and
# leaves nothing in <dir>.
set -euo pipefail

EPUBCHECK_VERSION=5.3.0
EPUBCHECK_SHA256=6c07e68584b2e2ce2f89fe06e1246dfead3eb36b46b340e7d93524f29dcff6c5

dest="${1:?usage: fetch-epubcheck.sh <dir>}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl -fsSL --retry 3 -o "$work/epubcheck.zip" \
  "https://github.com/w3c/epubcheck/releases/download/v${EPUBCHECK_VERSION}/epubcheck-${EPUBCHECK_VERSION}.zip"
echo "${EPUBCHECK_SHA256}  $work/epubcheck.zip" | sha256sum -c -
unzip -q "$work/epubcheck.zip" -d "$work/x"
test -f "$work/x/epubcheck-${EPUBCHECK_VERSION}/epubcheck.jar"
rm -rf "$dest"
mkdir -p "$(dirname "$dest")"
mv "$work/x/epubcheck-${EPUBCHECK_VERSION}" "$dest"
echo "EPUBCheck ${EPUBCHECK_VERSION} at $dest/epubcheck.jar"
