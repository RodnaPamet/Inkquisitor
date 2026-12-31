#!/usr/bin/env bash
# Fetch Blender as a Python module, `bpy`, for the pull request checks of bridges/blender (14.2; blender.yml's first job).
# It needs Python 3.13 exactly, and what bridges/blender/requirements.lock names.
#
#   bash scripts/fetch-bpy.sh <dir>   → <dir>/bpy-5.2.6-cp313-cp313-manylinux_2_28_x86_64.whl
#   pip install --no-deps --no-index <dir>/bpy-*.whl
#
# The wheel is PINNED by version and SHA-256, from PyPI's own file host. One that is already in <dir> (CI keeps it in a
# cache) is checked again and used; any mismatch removes it and exits non-zero. The version is the program's in
# fetch-blender.sh, and the two move together.
#
# Needs curl and sha256sum.
set -euo pipefail

BPY_VERSION=5.2.6
BPY_SHA256=8b84fe817b768d90c6065fdb89d6010807e50094b90d6ced3cb863b9567f7cbf
WHEEL="bpy-${BPY_VERSION}-cp313-cp313-manylinux_2_28_x86_64.whl"
URL="https://files.pythonhosted.org/packages/fa/b8/56a2ec1c27bed448bfb7b4ed12f47b4d0afa52d8e016a0491e48f7d11223/${WHEEL}"

dest="${1:?usage: fetch-bpy.sh <dir>}"
mkdir -p "$dest"
if [ ! -f "$dest/$WHEEL" ]; then
  trap 'rm -f "$dest/$WHEEL.part"' EXIT
  curl -fsSL --retry 6 --retry-max-time 900 --retry-all-errors -o "$dest/$WHEEL.part" "$URL"
  mv "$dest/$WHEEL.part" "$dest/$WHEEL"
fi
if ! echo "${BPY_SHA256}  $dest/$WHEEL" | sha256sum -c -; then
  rm -f "$dest/$WHEEL"
  echo "fetch-bpy: ${WHEEL} is not the file this script names; it was removed" >&2
  exit 1
fi
