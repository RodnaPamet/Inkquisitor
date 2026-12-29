#!/usr/bin/env bash
# Local secret-detection scanner (lifted from inflect-compliance).
# Issue numbers (#NNNN) below refer to inflect-compliance, whose history this is.
#
# Run modes:
#
#   bash scripts/detect-secrets.sh
#       Scans every staged file (`git diff --cached --name-only`).
#       Used by .husky/pre-commit so a developer can't accidentally
#       commit credentials.
#
#   bash scripts/detect-secrets.sh path/to/file ...
#       Scans the explicit file list, relative or absolute paths (by
#       hand, or from a future hook that passes a file list).
#
#   bash scripts/detect-secrets.sh --all
#       Scans every tracked file. CI's Security job runs this on every
#       pull request and push to main; NOT used by the pre-commit hook.
#
# Exit codes:
#   0 — no findings (or only allowlisted lines)
#   1 — at least one finding; commit should be aborted
#   2 — invocation/usage error
#
# Allowlist:
#   Append `# pragma: allowlist secret` to the offending line to skip
#   it. Use sparingly — every allowlist needs a one-line justification
#   in the commit message or the surrounding comment.
#
# Maintainability:
#   Pattern set is intentionally narrow (high-signal classes). Adding a
#   new class is one line in PATTERNS below + a test case in
#   tests/unit/detect-secrets.test.ts.

set -uo pipefail

# ─── Colours (best-effort; no-op when stdout is not a TTY) ──────────
if [[ -t 1 ]]; then
    BOLD=$'\033[1m'; RED=$'\033[31m'; YELLOW=$'\033[33m'; DIM=$'\033[2m'; RESET=$'\033[0m'
else
    BOLD=""; RED=""; YELLOW=""; DIM=""; RESET=""
fi

# ─── Allowlist substring (line-level) ───────────────────────────────
ALLOWLIST_MARKER='pragma: allowlist secret'

# ─── Path-level skip globs ──────────────────────────────────────────
# Don't scan binaries, lockfiles, the build output, or large vendored
# dirs — they generate noise without catching real secrets.
# Names that may legitimately appear at ANY depth, because nothing in this
# repository is ever genuinely called them: a nested install, and the lockfile
# a nested package owns (`site/package-lock.json`).
SKIP_ANY_DEPTH=(
    'node_modules/'
    'package-lock.json' 'yarn.lock' 'pnpm-lock.yaml'
)

# Build output and fixed locations, matched ONLY at the repository root.
#
# Matched mid-path, `coverage/` is an ordinary word: in inflect-compliance it
# skipped every tenant coverage route and page (#5631), so a credential
# hard-coded into one passed this hook AND the CI guardrail and shipped. The
# same would skip, say, `src/app/api/w/[workspaceSlug]/coverage/route.ts`
# here. `public/`, `dist/`, `build/` and `test-results/` are the same
# ordinary words waiting for the same accident.
SKIP_PATHS=(
    '.next/' 'dist/' 'build/' 'coverage/' 'playwright-report/'
    'test-results/' '.git/' '.husky/_/'
    'prisma/migrations/' 'public/'
    'site/dist/' 'site/.astro/' 'site/node_modules/'
    # The scanner itself, the pattern source it reads, and the unit test
    # that exercises both — all contain secret-shaped strings on
    # purpose, so exempt them from self-scan. Each entry here must
    # EARN its place: if a listed file stops containing secret-shaped
    # content, delete the entry rather than leaving a standing hole in
    # the gate.
    'scripts/detect-secrets.sh'
    '.secret-patterns'
    'tests/unit/detect-secrets.test.ts'
    # `tests/fixtures/secrets/` is the canonical home for intentional
    # secret-shaped strings used by tests. Anything dropped here is
    # by definition not a real credential.
    'tests/fixtures/secrets/'
)

# The repository root, so a path can be reduced to the form the skips are
# written in. `pwd` is the fallback for a non-git checkout.
SKIP_REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"

# Reduce a path to REPO-RELATIVE before matching.
#
# An explicit file list may name files by ABSOLUTE path, while the script's
# own listings (`git diff --cached --name-only`, `git ls-files`) are relative.
# In inflect-compliance, whose lint-staged task passed absolute paths, the
# root anchoring of #5631 without this made the hook stop skipping its OWN
# fixture file. Normalising here means every invocation skips the same set.
rel_path() {
    local f="$1"
    f="${f#./}"
    case "$f" in
        "$SKIP_REPO_ROOT"/*) f="${f#"$SKIP_REPO_ROOT"/}";;
    esac
    printf '%s' "$f"
}

is_skipped() {
    local file
    file="$(rel_path "$1")"
    for skip in "${SKIP_ANY_DEPTH[@]}"; do
        case "$file" in
            "$skip"*|*"/$skip"*) return 0;;
        esac
    done
    # ROOT-ANCHORED. The `*"/$skip"*` arm that used to apply here is what made
    # `coverage/` match a source directory (#5631).
    for skip in "${SKIP_PATHS[@]}"; do
        case "$file" in
            "$skip"*) return 0;;
        esac
    done
    # Skip non-text / binary files — `git check-attr -z binary` is the
    # most reliable check, but a cheap MIME-type sniff via `file` is
    # plenty for our use case. Uses the ORIGINAL argument, not the
    # repo-relative form: only the skip patterns needed normalising, and a
    # relative path is not resolvable from an arbitrary cwd.
    if [[ -f "$1" ]]; then
        local mime
        mime=$(file --mime-type --brief "$1" 2>/dev/null || echo "")
        case "$mime" in
            text/*|application/json|application/javascript|application/x-shellscript|application/xml|inode/x-empty|"")
                return 1;;
            *)
                return 0;;
        esac
    fi
    return 1
}

# ─── Pattern table ──────────────────────────────────────────────────
# Loaded from `.secret-patterns` at the repo root so this scanner and
# the CI guardrail (`tests/guards/no-secrets.test.ts`) share a
# single source of truth. See that file for the line-format spec and
# maintenance notes.

PATTERN_FILE="${PATTERN_FILE:-$(cd "$(dirname "$0")/.." && pwd)/.secret-patterns}"
if [[ ! -f "$PATTERN_FILE" ]]; then
    echo "${RED}ERROR${RESET}: pattern file not found at $PATTERN_FILE" >&2
    exit 2
fi

PATTERNS=()
while IFS= read -r raw_line; do
    # Strip trailing CR (in case the file was edited on Windows)
    raw_line="${raw_line%$'\r'}"
    # Skip blank + comment lines
    [[ -z "${raw_line// }" ]] && continue
    [[ "${raw_line# }" == \#* ]] && continue
    # Split on the FIRST `|` so regexes containing `|` survive intact.
    name="${raw_line%%|*}"
    regex="${raw_line#*|}"
    # Trim leading/trailing whitespace from the name + regex.
    name="${name#"${name%%[![:space:]]*}"}"; name="${name%"${name##*[![:space:]]}"}"
    regex="${regex#"${regex%%[![:space:]]*}"}"; regex="${regex%"${regex##*[![:space:]]}"}"
    # A line without `|` would round-trip name=regex; treat that as an
    # invalid line and warn loudly so a malformed pattern can't ship.
    if [[ "$name" == "$regex" ]]; then
        echo "${YELLOW}WARN${RESET}: ignoring malformed pattern line: $raw_line" >&2
        continue
    fi
    PATTERNS+=("$name|$regex")
done < "$PATTERN_FILE"

if [[ ${#PATTERNS[@]} -eq 0 ]]; then
    echo "${RED}ERROR${RESET}: no patterns loaded from $PATTERN_FILE" >&2
    exit 2
fi

# ─── File-list resolution ───────────────────────────────────────────

resolve_files() {
    if [[ "${1:-}" == "--all" ]]; then
        git ls-files -z | tr '\0' '\n'
        return
    fi
    if [[ $# -gt 0 ]]; then
        printf '%s\n' "$@"
        return
    fi
    # Pre-commit invocation: only added/modified/copied/renamed files.
    git diff --cached --name-only --diff-filter=ACMR -z | tr '\0' '\n'
}

# ─── Scan loop ──────────────────────────────────────────────────────

# Capture findings as "file\tline\tpattern\texcerpt" so we can render
# all of them at the end (rather than dumping mid-stream).
findings=()

# Lengths in the patterns (`{16,}`) are CHARACTERS, as they are in the CI
# guardrail's JavaScript regexes. `grep -P` counts characters only in a UTF-8
# locale; under POSIX or C it counts bytes, so a masked placeholder of eight
# '•' (three bytes each) read as 24 and was refused here while CI accepted it.
# So the matcher runs in a UTF-8 locale whatever the caller's is: the
# caller's own if it is one, else the first the host has.
utf8_locale() {
    case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
        *[Uu][Tt][Ff]-8|*[Uu][Tt][Ff]8|*[Uu][Tt][Ff]-8@*|*[Uu][Tt][Ff]8@*)
            echo "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}"; return 0;;
    esac
    locale -a 2>/dev/null | grep -m1 -iE '^(c|en_us)\.utf-?8$'
}
MATCH_LOCALE=$(utf8_locale || true)
if [[ -z "$MATCH_LOCALE" ]]; then
    echo "${YELLOW}WARN${RESET}: no UTF-8 locale found; lengths are counted in bytes, so non-ASCII placeholders may be flagged." >&2
    MATCH_LOCALE="${LC_ALL:-C}"
fi

# Bash 4 doesn't ship with PCRE, so the patterns above use an inline
# `(?i)` that grep -P handles. Verify grep supports -P; fall back to
# `pcre2grep` if available, else case-fold once via tr in a sub-shell.
# `-a`: every file reaching the matcher passed the text check above, and a
# UTF-8 locale must not turn one with a stray invalid byte into "Binary file
# matches", which carries no line to report.
if echo abc | grep -qP 'a' 2>/dev/null; then
    GREP_CMD=(grep -anP)
elif command -v pcre2grep >/dev/null 2>&1; then
    GREP_CMD=(pcre2grep -n)
else
    echo "${RED}ERROR${RESET}: secret scanner needs PCRE — install GNU grep or pcre2grep." >&2
    exit 2
fi

scan_file() {
    local file="$1"
    [[ -r "$file" ]] || return 0

    for entry in "${PATTERNS[@]}"; do
        local name="${entry%%|*}"
        local regex="${entry#*|}"
        # `|| true` — `grep -P` exits 1 when no match; that's the
        # happy path here, so don't propagate the non-zero exit.
        local hits
        hits=$(LC_ALL="$MATCH_LOCALE" "${GREP_CMD[@]}" -- "$regex" "$file" 2>/dev/null || true)
        [[ -z "$hits" ]] && continue
        while IFS= read -r line; do
            # Allowlist: skip lines that explicitly opt out.
            if printf '%s' "$line" | grep -qF "$ALLOWLIST_MARKER"; then
                continue
            fi
            local lineno="${line%%:*}"
            local excerpt="${line#*:}"
            # Trim long lines so terminal output stays readable.
            if [[ ${#excerpt} -gt 200 ]]; then
                excerpt="${excerpt:0:200}…"
            fi
            findings+=("$file"$'\t'"$lineno"$'\t'"$name"$'\t'"$excerpt")
        done <<<"$hits"
    done
}

## ─── Env-file filename guard ───────────────────────────────────────
#
# Refuses to commit a `.env` file (or any `.env.<name>` variant), or a
# `<name>.env` file (the deployment's own: production.env, cloudflared.env,
# backup.env), by filename, REGARDLESS of content. Defense-in-depth on top of three
# existing layers:
#
#   1. .gitignore covers the common .env variants — primary
#      gate against accidental `git add`.
#   2. The pattern-based content scan below catches real secret
#      payloads inside a force-staged file.
#   3. The CI guardrail at tests/guards/no-secrets.test.ts re-runs
#      the same content scan repository-wide.
#
# This filename guard catches the remaining hole: someone deliberately
# `git add -f .env` with placeholder-only content that doesn't trip
# any secret pattern. Such a file should never be committed regardless
# of what's inside.
#
# Allowed filenames (for templates committed for developer onboarding):
#   .env.example, .env.local.example, .env.<env>.example,
#   deploy/env/<name>.env.example, etc.
#
# Detection: basename matches `.env`, `.env.<name>` or `<name>.env` AND does
# NOT end in `.example`.

env_reject_findings=()

is_forbidden_env_file() {
    local file="$1"
    local base="${file##*/}"
    case "$base" in
        # Allow templates first.
        *.example) return 1;;
        # Reject .env, .env.<name> and <name>.env.
        .env|.env.*|*.env) return 0;;
        *) return 1;;
    esac
}

# ─── Signing-key filename guard (Phase 10.1) ────────────────────────
#
# The desktop application is signed with a certificate and the bridges are
# built with licence files. A certificate container is bytes, which the
# content scan below skips, and a licence file holds nothing a pattern would
# know. They are refused by name, in any case, wherever they sit:
#
#   *.p12, *.pfx   a certificate with its private key (PKCS#12)
#   *.p8           a private key (App Store Connect, notarisation)
#   *.ulf          a Unity licence file
#
# A test that needs one generates it. .gitignore names the same four.

key_reject_findings=()

is_forbidden_key_file() {
    case "${1##*/}" in
        *.[pP]12|*.[pP][fF][xX]|*.[pP]8|*.[uU][lL][fF]) return 0;;
        *) return 1;;
    esac
}

main() {
    local files
    files=$(resolve_files "$@")
    if [[ -z "$files" ]]; then
        # No staged files; nothing to do. Don't fail — that would block
        # commits that only touch e.g. submodule pointers.
        exit 0
    fi

    # Filename guard runs BEFORE content scanning. A forbidden .env
    # file is a structural mistake; we want to surface it cleanly with
    # an actionable message rather than potentially mask it under a
    # secret-pattern hit (or worse, miss it entirely if the placeholders
    # don't match any pattern).
    while IFS= read -r f; do
        [[ -z "$f" ]] && continue
        if is_forbidden_env_file "$f"; then
            env_reject_findings+=("$f")
        fi
        if is_forbidden_key_file "$f"; then
            key_reject_findings+=("$f")
        fi
    done <<<"$files"

    if [[ ${#key_reject_findings[@]} -gt 0 ]]; then
        echo
        echo "${BOLD}${RED}✖ Refusing to commit signing key or licence file(s)${RESET}"
        echo "${DIM}  scanned by scripts/detect-secrets.sh (signing-key filename guard)${RESET}"
        echo
        for f in "${key_reject_findings[@]}"; do
            echo "  ${BOLD}${f}${RESET}"
        done
        cat <<-EOF

${BOLD}How to proceed:${RESET}
  Unstage it and keep it outside the repository (a CI secret, or the
  signing service). If it was ever pushed, revoke it at its issuer.
EOF
    fi

    if [[ ${#env_reject_findings[@]} -gt 0 ]]; then
        echo
        echo "${BOLD}${RED}✖ Refusing to commit env file(s)${RESET}"
        echo "${DIM}  scanned by scripts/detect-secrets.sh (env-file filename guard)${RESET}"
        echo
        for f in "${env_reject_findings[@]}"; do
            echo "  ${BOLD}${f}${RESET}"
        done
        cat <<-EOF

${BOLD}How to proceed:${RESET}
  1. ${BOLD}If this is a real env file${RESET} — remove it from the
     working tree (and rotate any credentials it carried at the
     issuer). Add the path to .gitignore if it isn't already.
  2. ${BOLD}If this is a template${RESET} — rename to ${YELLOW}.env.<name>.example${RESET}.
     The .example suffix is the convention for committed templates.
  3. As a last resort (review first!) bypass the hook:
       ${DIM}git commit --no-verify${RESET}
EOF
        exit 1
    fi
    [[ ${#key_reject_findings[@]} -gt 0 ]] && exit 1

    while IFS= read -r f; do
        [[ -z "$f" ]] && continue
        is_skipped "$f" && continue
        [[ -f "$f" ]] || continue
        scan_file "$f"
    done <<<"$files"

    if [[ ${#findings[@]} -eq 0 ]]; then
        exit 0
    fi

    echo
    echo "${BOLD}${RED}✖ Possible secrets detected in staged changes${RESET}"
    echo "${DIM}  scanned by scripts/detect-secrets.sh${RESET}"
    echo
    for f in "${findings[@]}"; do
        IFS=$'\t' read -r file lineno name excerpt <<<"$f"
        echo "  ${BOLD}${file}:${lineno}${RESET}"
        echo "    ${YELLOW}${name}${RESET}"
        echo "    ${DIM}${excerpt}${RESET}"
        echo
    done
    cat <<-EOF
${BOLD}How to proceed:${RESET}
  1. ${BOLD}If this is a real secret${RESET} — remove it, rotate it
     immediately at the issuer, and stage the cleaned file.
  2. ${BOLD}If this is a sample / fixture / unit-test input${RESET} —
     move it under tests/fixtures/secrets/ (auto-skipped) or append
     ${YELLOW}# pragma: allowlist secret${RESET} to the line with a
     short comment explaining why it's safe.
  3. To rerun the scan after fixing:
       ${DIM}npm run secret-scan${RESET}
  4. As a last resort (review first!) bypass the hook:
       ${DIM}git commit --no-verify${RESET}
EOF
    exit 1
}

main "$@"
