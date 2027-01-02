#!/usr/bin/env bash
# Sign in to a LOOPBACK test server as a new author and give the DAST scan something to read (Phase 7.H-b, 7.H item 2).
#
#   .zap/sign-in-and-seed.sh <base-url> <out-dir>
#
# 1. Signs in through the TEST sign-in (AUTH_TEST_SIGN_IN=1, which a server registers only when its APP_URL and
#    NEXTAUTH_URL are loopback, D13): the CSRF token, then next-auth's test-sign-in callback. The first sign-in makes
#    the account and its workspace.
# 2. Creates a book, a character, a chapter and a scene with text, so the workspace pages and API reads have rows, and
#    a game with one level (12.6: the server runs with GAME=on) and one milestone (12.9), so a game's own pages are
#    read too.
# 3. Writes <out-dir>/zap-seeds.txt: .zap/seeds.txt with its placeholders filled, the URLs .zap/hooks.py requests.
# 4. Hands the session cookie to ZAP: on GitHub Actions it is masked and written to $GITHUB_ENV as
#    ZAP_AUTH_HEADER / ZAP_AUTH_HEADER_VALUE / ZAP_AUTH_HEADER_SITE (the variables the ZAP container reads); off
#    Actions it is written, mode 600, to <out-dir>/zap-auth.env for a local run. It is never printed.
# 5. Writes <out-dir>/zap-target.url (the spider's start: the workspace's books) and <out-dir>/zap-session-check.url,
#    a read the scan's last step asks again to prove the session held.
#
# Refuses any target that is not loopback: production is never scanned (owner decision, 2026-12-11).
set -euo pipefail

BASE="${1:?usage: sign-in-and-seed.sh <base-url> <out-dir>}"
OUT="${2:?usage: sign-in-and-seed.sh <base-url> <out-dir>}"
BASE="${BASE%/}"
case "$BASE" in
    http://127.0.0.1:* | http://localhost:*) ;;
    *)
        echo "sign-in-and-seed: refusing $BASE: the DAST scan runs against a loopback server only" >&2
        exit 2
        ;;
esac
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
JAR="$(mktemp)"
trap 'rm -f "$JAR"' EXIT

# The value at a dotted path of the JSON on stdin (empty when absent).
json() {
    node -e '
        let d = "";
        process.stdin.on("data", (c) => (d += c)).on("end", () => {
            let v = JSON.parse(d);
            for (const k of process.argv[1].split(".")) v = v == null ? undefined : v[k];
            process.stdout.write(v == null ? "" : String(v));
        });
    ' "$1"
}

send() { # method path json-body
    curl -fsS -b "$JAR" -c "$JAR" -X "$1" -H 'content-type: application/json' --data "$3" "$BASE$2"
}

csrf="$(curl -fsS -b "$JAR" -c "$JAR" "$BASE/api/auth/csrf" | json csrfToken)"
[ -n "$csrf" ] || { echo "sign-in-and-seed: no CSRF token" >&2; exit 1; }
email="dast-$(date +%s)-$RANDOM@example.test"
curl -fsS -b "$JAR" -c "$JAR" -o /dev/null -X POST "$BASE/api/auth/callback/test-sign-in" \
    -H 'content-type: application/x-www-form-urlencoded' \
    --data-urlencode "csrfToken=$csrf" \
    --data-urlencode "email=$email" \
    --data-urlencode "name=DAST Author" \
    --data-urlencode "callbackUrl=$BASE/" \
    --data-urlencode "json=true"

location="$(curl -sS -o /dev/null -b "$JAR" -w '%{redirect_url}' "$BASE/")"
slug="$(printf '%s' "$location" | sed -n 's|.*/w/\([a-z0-9-]*\).*|\1|p')"
[ -n "$slug" ] || { echo "sign-in-and-seed: the sign-in made no workspace" >&2; exit 1; }

send POST "/api/w/$slug/onboarding/skip" '{}' >/dev/null
book="$(send POST "/api/w/$slug/books" '{"title":"The Salt Roads","logline":"A ferrywoman crosses a drowned country."}' | json book.id)"
element="$(send POST "/api/w/$slug/books/$book/elements" '{"kind":"CHARACTER","name":"Mara Quell","summary":"A ferrywoman who never crosses at night."}' | json element.id)"
chapter="$(send POST "/api/w/$slug/books/$book/manuscript/chapters" '{"title":"One"}' | json id)"
scene="$(send POST "/api/w/$slug/books/$book/manuscript/scenes" "{\"chapterId\":\"$chapter\"}" | json id)"
plan="$(send POST "/api/w/$slug/books/$book/patterns/plans" '{"title":"The crossing"}' | json plan.id)"
send PUT "/api/w/$slug/books/$book/manuscript/scenes/$scene/text" '{"html":"<p>Mara waited at the landing until the tide turned.</p>","baseRevision":0}' >/dev/null
game="$(send POST "/api/w/$slug/books" '{"title":"The Drowned Bell","medium":"GAME"}' | json book.id)"
level="$(send POST "/api/w/$slug/books/$game/elements" '{"kind":"LEVEL","name":"The Drowned Vault"}' | json element.id)"
milestone="$(send POST "/api/w/$slug/books/$game/milestones" '{"stage":"CONCEPT","title":"First drawing"}' | json milestone.id)"
for v in book element chapter scene plan game level milestone; do
    [ -n "${!v}" ] || { echo "sign-in-and-seed: could not create the $v" >&2; exit 1; }
done

grep -v '^#' "$HERE/seeds.txt" | grep -v '^[[:space:]]*$' |
    sed -e "s|{slug}|$slug|g" -e "s|{book}|$book|g" -e "s|{element}|$element|g" -e "s|{chapter}|$chapter|g" -e "s|{scene}|$scene|g" -e "s|{plan}|$plan|g" -e "s|{game}|$game|g" -e "s|{level}|$level|g" -e "s|{milestone}|$milestone|g" -e "s|^|$BASE|" \
        >"$OUT/zap-seeds.txt"
printf '%s\n' "$BASE/api/w/$slug/books" >"$OUT/zap-session-check.url"
printf '%s\n' "$BASE/w/$slug/books" >"$OUT/zap-target.url"

# next-auth's session cookie, chunked (`.0`, `.1`, …) when it is long.
cookie="$(awk '$6 ~ /^next-auth\.session-token(\.[0-9]+)?$/ { printf "%s%s=%s", sep, $6, $7; sep = "; " }' "$JAR")"
[ -n "$cookie" ] || { echo "sign-in-and-seed: no session cookie" >&2; exit 1; }
status="$(curl -sS -o /dev/null -w '%{http_code}' -H "Cookie: $cookie" "$BASE/api/w/$slug/books")"
[ "$status" = 200 ] || { echo "sign-in-and-seed: the session cookie does not authenticate a read (HTTP $status)" >&2; exit 1; }

# ZAP matches ZAP_AUTH_HEADER_SITE against the request's HOST alone: with the port in it no request matched, and the
# scan ran signed out (found by running it, 7.H-b). So the host, without the port.
site="${BASE#http://}"
site="${site%%:*}"
if [ -n "${GITHUB_ENV:-}" ]; then
    echo "::add-mask::$cookie"
    {
        echo "ZAP_AUTH_HEADER=Cookie"
        echo "ZAP_AUTH_HEADER_VALUE=$cookie"
        echo "ZAP_AUTH_HEADER_SITE=$site"
    } >>"$GITHUB_ENV"
else
    (umask 077 && printf 'ZAP_AUTH_HEADER=Cookie\nZAP_AUTH_HEADER_VALUE=%s\nZAP_AUTH_HEADER_SITE=%s\n' "$cookie" "$site" >"$OUT/zap-auth.env")
fi
echo "sign-in-and-seed: signed in, $(wc -l <"$OUT/zap-seeds.txt") URLs seeded"
