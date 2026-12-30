# DAST: the nightly authenticated ZAP scan

Subphase 7.H-b (7.H item 2; owner decision 2026-12-11: DAST runs in CI with the app booted; production is never
touched). The launch checklist's `dast-and-scans` gate records it, beside the dependency and container scans.

## What runs

`.github/workflows/dast.yml` (**DAST**), every night and on dispatch. It is not a required check and changes no check
of `ci.yml`.

1. Builds this commit's production app, Postgres from `deploy/postgres/Dockerfile` (never pulled) and a
   password-protected Redis, on the runner; applies the migrations.
2. Starts `next start` on `127.0.0.1:3100` with `APP_URL` and `NEXTAUTH_URL` loopback, the **test sign-in** and the
   **stubbed model** (both registered only on such a server, D13), random per-run secrets, and the rate limits off
   (the scan is one client; the limits are covered by their own tests). It binds by NAME, `-H localhost` with
   `NODE_OPTIONS=--dns-result-order=ipv4first`, and checks it listens on `127.0.0.1:3100` alone. Never `-H 127.0.0.1`:
   Next writes any loopback host in the proxy's URLs as `localhost`, so under a literal bind every rewrite the proxy
   makes names another origin than the server's, and Next proxies it back to itself over HTTP as a new request. The
   entry rewrite (#121) then reached `/api/entry` without its header and every signed-in `/` was a 404: from #139
   until the bind changed, every nightly run stopped at "the sign-in made no workspace".
   `tests/e2e/dast-launch.spec.ts` starts a server as this step does and runs step 3 against it.
3. `.zap/sign-in-and-seed.sh` signs in as a new author, creates a book, a character, a chapter and a scene with text,
   and a game with one level, writes `zap-seeds.txt` from `.zap/seeds.txt`, and hands ZAP the session cookie, masked, through the
   `ZAP_AUTH_HEADER*` variables. ZAP adds that header to every request whose HOST is `ZAP_AUTH_HEADER_SITE`: the
   host, never `host:port`, which matches nothing (found by running it).
4. ZAP 2.17.1 (by digest) runs `zap-baseline.py` from the workspace's books page, through
   `zaproxy/action-baseline` (by commit). `.zap/hooks.py` first requests every seeded URL (the workspace pages and the
   API's reads, which the spider cannot find because the pages' scripts make them) and keeps the spider off sign-out
   and sign-in. The passive rules read every response.
5. The gates, each `if: always()`:
   - `fail_action: true` fails on any alert `.zap/rules.tsv` does not list;
   - `.zap/assert-no-high-risk.mjs` fails on any **High**, listed or not, and on a missing or empty report;
   - every seeded URL answered 200 (`zap-seed-status.txt`), so the scan was signed in;
   - the session cookie still reads after the scan, so it stayed signed in.
6. The HTML, JSON and Markdown reports and the seed statuses are kept as the `zap-baseline-report` artifact.

## Triaging a finding

- **A High**: fix the product. An IGNORE line does not clear a High.
- **A Medium or below**: fix the product where it can be fixed. The first local scan raised Application Error
  Disclosure (90022) on every page because a reconcile message read "an internal error"; the message was reworded,
  and the rule stays live. Otherwise add the rule to `.zap/rules.tsv` with the alert seen and why it is not a
  vulnerability here, in a reviewed pull request. A pluginId covers every alert its rule raises, so keep the reason
  specific.

zap-baseline reads `.zap/rules.tsv` by pluginId alone and cannot name one alert of a rule (an alertRef). Where a
pluginId raises several alerts, `NARROWED_IGNORES` in `.zap/assert-no-high-risk.mjs` holds its IGNORE to the
alertRefs it was written for, and the gate fails on any other alert of it, allowlisted or not.

The first nightly finding (run 48904506506 on `be28a02`, 2026-12-12): Cross-Origin-Embedder-Policy Header Missing or
Invalid (90004, WARN-NEW, 12 pages: the books page, a book, an element, the manuscript, a scene). Fixed, not listed:
every response now sends `Cross-Origin-Embedder-Policy: require-corp` (`SECURITY_HEADERS` and next.config.mjs's
static copy), so with COOP `same-origin` every page is cross-origin isolated. Nothing a page embeds is cross-origin
(the CSP admits `'self'`, `data:` and `blob:` only), and tldraw's one cross-origin request is a CORS `fetch`, which COEP
does not govern, so `credentialless` was not needed.

The allowlist today: the CSP's deliberate `style-src 'unsafe-inline'` (10055, alertRef 10055-6 only: script-src
`unsafe-inline` or `unsafe-eval`, a wildcard or a missing directive still fail the run) and the viewer's own record
times in JSON (10096). Big Redirect Detected (10044) was listed until issue #121: a signed-in viewer's redirects from
`/`, `/login`, `/signup` and `/w/<slug>` were answered by Next with the page shell and the whole message catalogue in
the body. They are now answered before any page renders (the proxy hands them to `/api/entry`, a bare 307 with no
body), so the line was removed rather than kept as headroom; a redirect thrown during a render still carries a shell,
and if the scan meets one the alert is a finding to fix the same way.

## Running it locally

With Docker, a production build and a server started as in step 2:

```bash
bash .zap/sign-in-and-seed.sh http://127.0.0.1:3100 <scratch>   # writes <scratch>/zap-auth.env (mode 600), not GITHUB_ENV
cp -r .zap <scratch>/ && chmod a+w <scratch> && set -a && . <scratch>/zap-auth.env && set +a
docker run --rm -v <scratch>:/zap/wrk/:rw --network=host -e ZAP_AUTH_HEADER -e ZAP_AUTH_HEADER_VALUE -e ZAP_AUTH_HEADER_SITE \
  ghcr.io/zaproxy/zaproxy@sha256:<the workflow's digest> zap-baseline.py -t "$(cat <scratch>/zap-target.url)" \
  -J report_json.json -r report_html.html -m 3 --hook=/zap/wrk/.zap/hooks.py -c .zap/rules.tsv
```

The 7.H-b local run: 121 URLs, all 66 seeds 200 as the author, no High, no unlisted alert, the session reading after.

## Dependency and container scans

Already blocking, in `ci.yml`: **Security** runs `npm audit --omit=dev --audit-level=moderate`, and **Docker** gates
the app, Postgres and exporter images with Trivy (CRITICAL and HIGH, fixable). `tests/unit/ci-workflow.test.ts`
holds both gates.
