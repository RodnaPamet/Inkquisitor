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
# WHERE IT COMES FROM. Blender's own server first, then Blender's mirrors, in the order below: the server answers 403
# to a GitHub runner (seen 2026-12-30: the nightly job never got its Blender), and a mirror may be down on a given
# night. Which server answered changes nothing about what is taken: the one hash above the list is asked of every file,
# a file that does not match is removed and the next server is tried, and nothing is unpacked that did not match. Every
# address is HTTPS, a constant of this file, and the same path on each server.
#
# Needs curl, sha256sum, tar and xz. Unpacked it is 1.2 GB.
set -euo pipefail

BLENDER_VERSION=5.2.6
BLENDER_SHA256=cb46b4a3f2cb033e4a1813d024ca5b184bd8738194e5aca8e6d313cd8a4cde4e
ARCHIVE="blender-${BLENDER_VERSION}-linux-x64.tar.xz"
RELEASE_PATH="release/Blender${BLENDER_VERSION%.*}/${ARCHIVE}"
SERVERS=(
  https://download.blender.org
  https://mirrors.ocf.berkeley.edu/blender
  https://mirror.clarkson.edu/blender
  https://mirrors.dotsrc.org/blender
  https://ftp.halifax.rwth-aachen.de/blender
)

dest="${1:?usage: fetch-blender.sh <dir> [<downloads>]}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
kept="${2:-$work}"
mkdir -p "$kept" "$(dirname "$dest")"
matches() { echo "${BLENDER_SHA256}  $1" | sha256sum -c - >/dev/null 2>&1; }

if [ -f "$kept/$ARCHIVE" ] && ! matches "$kept/$ARCHIVE"; then
  rm -f "$kept/$ARCHIVE"
  echo "fetch-blender: the kept ${ARCHIVE} is not the file this script names; it was removed" >&2
fi
if [ ! -f "$kept/$ARCHIVE" ]; then
  for server in "${SERVERS[@]}"; do
    rm -f "$work/$ARCHIVE.part"
    if ! curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --retry-max-time 300 -o "$work/$ARCHIVE.part" "$server/$RELEASE_PATH"; then
      echo "fetch-blender: ${server} did not give the file" >&2
      continue
    fi
    if matches "$work/$ARCHIVE.part"; then
      mv "$work/$ARCHIVE.part" "$kept/$ARCHIVE"
      echo "fetch-blender: ${ARCHIVE} from ${server}"
      break
    fi
    rm -f "$work/$ARCHIVE.part"
    echo "fetch-blender: what ${server} gave is not the file this script names; it was removed" >&2
  done
fi
if [ ! -f "$kept/$ARCHIVE" ]; then
  echo "fetch-blender: no server gave ${ARCHIVE}" >&2
  exit 1
fi
# Asked once more of the file that is about to be unpacked, whichever way it came.
if ! echo "${BLENDER_SHA256}  $kept/$ARCHIVE" | sha256sum -c -; then
  rm -f "$kept/$ARCHIVE"
  echo "fetch-blender: ${ARCHIVE} is not the file this script names; it was removed" >&2
  exit 1
fi

rm -rf "$dest"
mkdir "$dest"
tar -xJf "$kept/$ARCHIVE" -C "$dest" --strip-components=1 --no-same-owner
test -x "$dest/blender"
