#!/usr/bin/env bash
# Fetch Blender for Linux x64 for the nightly check of bridges/blender (14.2; blender.yml's second job), which runs the
# program itself in bubblewrap. Inkquisitor ships no Blender: a person installs their own.
#
#   bash scripts/fetch-blender.sh <dir> [<downloads>]   → <dir>/blender
#
# The archive is PINNED by version and SHA-256, and checked BEFORE it is unpacked. With <downloads> it is kept there
# (CI keeps that folder in a cache), checked again each time, and removed where it does not match. The version is the
# wheel's in fetch-bpy.sh, and the two move together.
#
# Needs curl, sha256sum, tar and xz. Unpacked it is 1.2 GB.
set -euo pipefail

BLENDER_VERSION=5.2.6
BLENDER_SHA256=cb46b4a3f2cb033e4a1813d024ca5b184bd8738194e5aca8e6d313cd8a4cde4e
ARCHIVE="blender-${BLENDER_VERSION}-linux-x64.tar.xz"
URL="https://download.blender.org/release/Blender${BLENDER_VERSION%.*}/${ARCHIVE}"

dest="${1:?usage: fetch-blender.sh <dir> [<downloads>]}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
kept="${2:-$work}"
mkdir -p "$kept" "$(dirname "$dest")"
if [ ! -f "$kept/$ARCHIVE" ]; then
  curl -fsSL --retry 6 --retry-max-time 900 --retry-all-errors -o "$work/$ARCHIVE.part" "$URL"
  mv "$work/$ARCHIVE.part" "$kept/$ARCHIVE"
fi
if ! echo "${BLENDER_SHA256}  $kept/$ARCHIVE" | sha256sum -c -; then
  rm -f "$kept/$ARCHIVE"
  echo "fetch-blender: ${ARCHIVE} is not the file this script names; it was removed" >&2
  exit 1
fi

rm -rf "$dest"
mkdir "$dest"
tar -xJf "$kept/$ARCHIVE" -C "$dest" --strip-components=1 --no-same-owner
test -x "$dest/blender"
