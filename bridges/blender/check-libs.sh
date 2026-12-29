#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Does this machine have the shared libraries Blender's main library needs? Names each one that is missing, and fails.
#
#   bash bridges/blender/check-libs.sh <the blender program, or the wheel's bpy/__init__.so>
#
# A Linux without a desktop may lack libX11, libXrender, libXfixes, libXi, libxkbcommon, libGL, libICE or libSM, and
# Blender then ends before its first line with one name at a time. Only the MAIN library is asked. The libraries beside
# it that talk to a graphics card are loaded when one is used, and this runner never uses one.
set -euo pipefail

main="${1:?usage: check-libs.sh <blender, or bpy/__init__.so>}"
[ -f "$main" ] || { echo "check-libs: there is no $main" >&2; exit 2; }

found="$(LC_ALL=C ldd "$main")"
missing="$(awk '$2 == "=>" && $3 == "not" { print $1 }' <<<"$found" \
  | grep -Ev '^lib(ze_loader|cuda|nvidia|OpenCL|amdhip64|hiprt|sycl|vulkan)' || true)"
if [ -n "$missing" ]; then
  echo "check-libs: Blender cannot start here. Missing:" >&2
  while read -r name; do echo "  $name" >&2; done <<<"$missing"
  exit 1
fi
echo "check-libs: every library Blender needs to start is here"
