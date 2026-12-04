#!/usr/bin/env bash
# Fetch EPUBCheck at its pinned release into <dir>, verifying the archive's
# SHA-256 before anything is unpacked (Phase 6.2, D39). The ONE place the
# version and checksums are written: the exporter image (deploy/exporter/
# Dockerfile), CI's Test and E2E jobs all run this script, and
# tests/unit/export/epubcheck-pin.test.ts holds them to it.
#
#   bash scripts/fetch-epubcheck.sh <dir>   → <dir>/epubcheck.jar and <dir>/lib/
#
# PATCHED LIBRARIES (review of 6.2): EPUBCheck 5.4.0 still bundles jars with
# fixed HIGH CVEs (jackson-core and -databind 2.18.8/9, guava 33.4.8-jre,
# httpcore5 and httpcore5-h2 5.1.3), which the exporter image's Trivy gate
# refuses. Each is REPLACED in lib/ by a fixed release from Maven Central,
# pinned below by version and SHA-256 (verified before it is moved into lib/),
# and the old jar is deleted, so neither the scanner nor the classpath sees it.
# httpclient5 moves with httpcore5 (5.6.4 is built against core 5.4.3), and
# jackson-annotations with jackson. epubcheck.jar's manifest Class-Path still
# names the old file names, so the jar is NOT run with `java -jar`: the runner
# (src/lib/export/epubcheck.ts) and the image's check put `epubcheck.jar` and
# `lib/*` on `-cp` and name the main class, EPUBCHECK_MAIN_CLASS below.
#
# Needs curl, unzip and sha256sum. Any checksum mismatch exits non-zero and
# leaves nothing in <dir>.
set -euo pipefail

EPUBCHECK_VERSION=5.4.0
EPUBCHECK_SHA256=33350c61038e71dfb3d45a76aed04bf5481e6d5500cb780f6e98db8bbd15a28c
EPUBCHECK_MAIN_CLASS=com.adobe.epubcheck.tool.Checker

MAVEN_CENTRAL=https://repo1.maven.org/maven2

# <artifact in lib/>|<Maven Central path of the replacement>|<its SHA-256>
# The artifact name matches the bundled jar as `<artifact>-<digit>*.jar`.
PATCHED_JARS=(
  "jackson-core|com/fasterxml/jackson/core/jackson-core/2.18.11/jackson-core-2.18.11.jar|825fa72dfb9e2f8a642322f1390dbac22c30d15ebd6dc6b3772158821ee124eb"
  "jackson-databind|com/fasterxml/jackson/core/jackson-databind/2.18.11/jackson-databind-2.18.11.jar|075ad94a76c3edf83e1972dc26f476361eb6b9d0e260d93fc11105509bc79cab"
  "jackson-annotations|com/fasterxml/jackson/core/jackson-annotations/2.18.11/jackson-annotations-2.18.11.jar|9eab0d36da981645392427eedcb087e13be542488e37f935723dc0be50d18a53"
  "guava|com/google/guava/guava/33.8.0-jre/guava-33.8.0-jre.jar|97b79ec3f2c0a6313a0c2df51ce1abdf8907e6531803467b81efcaaf99b35161"
  "httpcore5|org/apache/httpcomponents/core5/httpcore5/5.4.3/httpcore5-5.4.3.jar|18bfbbabb478dfb67f31aeaf428c387f3c3df654582e1309f708ee1f3086830a"
  "httpcore5-h2|org/apache/httpcomponents/core5/httpcore5-h2/5.4.3/httpcore5-h2-5.4.3.jar|c7db7026b8e2dea39132b04a6069f6671e2858309b20a146ec5c7dd6ed73a0b6"
  "httpclient5|org/apache/httpcomponents/client5/httpclient5/5.6.4/httpclient5-5.6.4.jar|bdef5f8841145cd76c4c605ff301bc840eea0d5292332b7b892a93316c0d8ee1"
)

dest="${1:?usage: fetch-epubcheck.sh <dir>}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Maven Central rate-limits (429): curl retries that, and any other failure, backing off exponentially (or as a
# Retry-After header asks), for at most ten minutes a file.
fetch() {
  curl -fsSL --retry 12 --retry-max-time 600 --retry-all-errors -o "$2" "$1"
}

fetch "https://github.com/w3c/epubcheck/releases/download/v${EPUBCHECK_VERSION}/epubcheck-${EPUBCHECK_VERSION}.zip" "$work/epubcheck.zip"
echo "${EPUBCHECK_SHA256}  $work/epubcheck.zip" | sha256sum -c -
unzip -q "$work/epubcheck.zip" -d "$work/x"
unpacked="$work/x/epubcheck-${EPUBCHECK_VERSION}"
test -f "$unpacked/epubcheck.jar"

mkdir -p "$work/jars"
for entry in "${PATCHED_JARS[@]}"; do
  IFS='|' read -r artifact jarpath sha <<<"$entry"
  file="$(basename "$jarpath")"
  fetch "${MAVEN_CENTRAL}/${jarpath}" "$work/jars/$file"
  echo "${sha}  $work/jars/$file" | sha256sum -c -
  # Exactly one bundled jar of the artifact is replaced (httpcore5-[0-9]* never matches httpcore5-h2).
  shopt -s nullglob
  old=("$unpacked/lib/${artifact}-"[0-9]*.jar)
  shopt -u nullglob
  if [ "${#old[@]}" -ne 1 ]; then
    echo "fetch-epubcheck: expected one bundled ${artifact} jar, found ${#old[@]}" >&2
    exit 1
  fi
  rm -f "${old[0]}"
  mv "$work/jars/$file" "$unpacked/lib/$file"
done

rm -rf "$dest"
mkdir -p "$(dirname "$dest")"
mv "$unpacked" "$dest"
echo "EPUBCheck ${EPUBCHECK_VERSION} at $dest/epubcheck.jar (main class ${EPUBCHECK_MAIN_CLASS}; ${#PATCHED_JARS[@]} libraries patched)"
