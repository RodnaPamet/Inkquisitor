# The SaaS surface: what a local edition keeps, switches off and replaces

*Researched 2026-12-28, then checked against the sources the same day (see "Verification" at the end). A dated record, not maintained.*

Read at commit `059862f`. Code facts name their file. Web facts name their URL. Nothing was built or run: a point that
needs a running build is marked UNVERIFIED. Other tracks own the database engine, the job queue and the shell choice.
This one says what they must not break.

## The answer in short

1. One codebase, two editions. Do not fork.
2. Add ONE runtime reading, `INKQUISITOR_EDITION` = `online` (default) or `local`. Not a build-time constant.
3. Most of the SaaS surface already switches off by configuration. Billing, Stripe, email, Sentry, OpenTelemetry and
   the operator page need no code.
4. Four things need real new code: sign-in, the way the window reaches the server, key custody, and the model key.
5. The local identity is one owner row with no password. The OS account is the boundary.
6. The window gets an ordinary session by presenting a one-time secret made for that launch.
7. Plan on one fixed loopback port, with a Host check and a token the shell adds to every request. Having no port at all is
   safer on paper, but Electron's interception has known faults with redirects, cookies and aborts. Try both in the spike.
8. Today nothing in the app checks the `Host` header. A rebound web page could read whatever needs no session. Today that is little: probes, sign-in pages, tldraw's static files.
9. Keep workspaces, memberships and row-level security. They cost nothing for one user, and removing them costs a lot.
10. Two owner decisions block the work: D44 (social sign-in only) and D5 (retention terms). The licence grant needs clearer words before a public build, but it blocks no code.
11. A trap: the code treats "production on a loopback address" as "a test server". A shipped local app is always that. See "The loopback trap".

## Concern by concern

KEEP = same code, same settings. OFF = existing configuration. OFF+ = needs the edition reading. REPLACE = new code.

| Concern | Verdict | Files | What to do |
|---|---|---|---|
| Social sign-in | REPLACE | `src/auth.ts`, `src/lib/auth/social-providers.ts`, `src/app/login`, `src/app/signup` | Register no social provider. Register `local-owner` instead. It must be let through in four places: the provider list, the `signIn` callback, `resolveSignInUserId`, and the `SignUpMethod` type. Production start-up refuses to run with no provider today, so the check needs a local arm |
| Test sign-in (`AUTH_TEST_SIGN_IN`) | KEEP for tests, never ship | `src/lib/auth/social-providers.ts` | It signs in whoever names an address, with no proof. Production allows it when both URLs are loopback, which a local app's always are. On a loopback app any local user could be the owner. The local edition must refuse to start with it on, except in the test lane |
| Sessions | KEEP | `src/lib/security/session-tracker.ts`, `src/app-layer/context.ts` | Same JWT, same `UserSession` row, same revocation. Hide the sessions panel |
| Workspaces, memberships | KEEP | `src/app-layer/usecases/sign-up.ts`, `src/app-layer/member-context.ts` | One workspace, one OWNER, made at first run by `provisionAccountWithWorkspace` |
| Row-level security, book scope | KEEP | `src/lib/db/`, `docs/rls-workspace-isolation.md` | 111 source files run inside `runInWorkspaceContext`. It works for one user unchanged |
| Plans | OFF, built | `src/lib/billing/billing-config.ts` | No `STRIPE_SECRET_KEY` means SELFHOSTED: every workspace is Pro (D43) |
| Stripe | OFF, built | `src/lib/stripe.ts`, webhook route | No Stripe call. The webhook answers 404 |
| AI spending ceiling | KEEP | `src/app-layer/usecases/workspace-ceiling.ts` | Falls back to `AI_MONTHLY_CEILING_USD_DEFAULT`. The user now pays the bill, so it needs a field in Settings |
| Email | OFF, built | `EMAILS=off` | Hide the email settings and `/unsubscribe` |
| Invitations, collaborators | OFF+ | `usecases/invites.ts`, `settings/collaborators`, `/invite` | SELFHOSTED gives Pro, and Pro includes `COLLABORATORS`, so they stay ON unless the edition says otherwise |
| Share links | OFF+ | `usecases/share-links.ts`, `/share`, `/api/share` | Same reason. A loopback link is useless to anyone else, and `/api/share` is public |
| Comments | Owner choice | `usecases/comments.ts` | Useful as the author's own notes. Otherwise hide the pages and keep the tables |
| Editor questions, presence | OFF+ | `usecases/{editor-questions,presence}.ts`, `presence-store.ts` | No second person exists. Presence reads Redis in production |
| Notifications | KEEP | `usecases/notifications.ts` | One kind still matters: BACKGROUND_REFUSED, the model declined part of a background pass |
| Rate limits | OFF, built | `RATE_LIMIT_ENABLED=0` | This also turns off the model-calls-a-minute guard (100 a minute). Keep that one: a loop would spend the user's own money. Simplest is to leave the limits ON: they are roomy for one person (60 changes and 120 reads a minute). Check them in the spike |
| Stream slots | KEEP | `src/lib/http/stream-capacity.ts` | 4 a workspace is right for one window |
| Upload admission | KEEP | `src/lib/sources/upload-admission.ts` | It bounds memory, not abuse. A laptop needs that more |
| Virus scan | OFF, built | `AV_SCAN_MODE=disabled` | The OS scanner covers the user's own files. Say so in the docs |
| Public pages | OFF+ | `src/app/(public)/`, `src/lib/legal/` | They describe a hosted service. They are untrue for a local app. Replace with a local privacy statement and an EULA |
| Landing, `/`, `/no-workspace` | OFF+ | `src/app/page.tsx`, `src/app/no-workspace` | `/` goes straight to the workspace |
| Launch checklist | KEEP for online | `src/lib/launch/checklist.ts` | 44 gates for a hosted launch. Write a separate local release checklist: signing, update, key recovery, licences |
| Retention, purges | KEEP, needs catch-up | `src/app-layer/jobs/schedules.ts` | Nightly jobs run between 02:23 and 03:53 UTC. A closed laptop never runs them. Run what is due at start |
| Audit trail | KEEP | `src/lib/audit/` | Extend it later with game-tool actions. It is the natural log of "what the AI did to my scene" |
| Encryption at rest | KEEP the code, REPLACE custody | `src/lib/security/{encryption,workspace-key-manager}.ts` | See "Key custody" |
| CSP nonce | KEEP | `src/lib/security/csp.ts`, `src/proxy.ts` | Drop `upgrade-insecure-requests` and HSTS in the local edition |
| Cross-origin check | KEEP | `src/lib/security/same-origin.ts` | Necessary, not enough. See "Reaching the server" |
| Host and loopback rules | REPLACE | none today | New listener rule |
| Operator page, Sentry, OTel | OFF, built | `usecases/operations.ts` | All need variables a local build never sets |
| Model key and retention mode | REPLACE | `src/lib/ai/config.ts`, `src/lib/ai/client.ts` | Production will not start with no key unless `AI_DISABLED=1`, and reads the environment once. A local user adds a key later, in the app. About twenty modules ask `aiUnavailableReason` before they work, and the worker is a second process, so changing `clientForRun` alone is not enough |
| Exporter's tool sandbox | REPLACE on Windows and macOS | `src/lib/startup-checks.ts` (`exporterSandboxCheck`), `src/lib/export/sandbox.ts` | Production refuses to start the exporter without bubblewrap, which is Linux only, and refuses `EXPORT_SANDBOX=off`. The jobs and shell tracks own the answer |

## The smallest seam

### Runtime, not build time

- Read `INKQUISITOR_EDITION` once, in a new pure module, `src/lib/edition.ts`. Default `online`. Unknown value: refuse to start.
- That module exports one capability table. Example keys: `signIn`, `collaboration`, `shareLinks`, `email`, `publicPages`,
  `sharedStore` (Redis or memory), `transportSecurity` (HSTS, upgrade), `modelKeySource`, `testSignIn`.
- No other module compares the edition by name. A guard test holds that, as other single-seam rules are held here.
- A build-time constant would need two builds, two bundle budgets and two E2E runs of one commit. The bundles are already
  split by route, so little is saved. A `NEXT_PUBLIC_` value is build-time, so pass the edition to the browser as a prop
  from the workspace layout, the way `ViewerScopeProvider` works now.

### `NODE_ENV === 'production'` means "SaaS" in about twenty places

A desktop build is a production build. It is not a hosted service. These readings mix the two and must ask the edition:

`src/lib/redis.ts`, `src/lib/collaboration/presence-store.ts`, `src/lib/security/prose-check-rate-limit.ts`
(`sharedWindowStoreKind`), `src/lib/operations/switch-lock.ts`, `src/lib/startup-checks.ts`, `src/lib/ai/config.ts`,
`src/lib/auth/social-providers.ts`, `src/proxy.ts` and `next.config.mjs` (HSTS), `src/env-schema.ts` (REDIS_URL).
Also `src/lib/mailer.ts`, `src/lib/storage/index.ts` and `src/app-layer/usecases/prose-usefulness-review.ts` read it: check
each. Redis needs a URL with a password in production today, in both the schema and the start-up check.

These must stay strict in both editions: `encryption.ts`, `auth-secret.ts`, `pack-records-config.ts` (D11),
`embeddings/config.ts` (never the stub), `model-stub.ts`, the kitchen sink. The third and the last-but-one are NOT strict on a
loopback address today: see "The loopback trap".

Never ship with `NODE_ENV=development` to pass the checks: it allows fallback secrets, the stub embedder and the test sign-in.

### The loopback trap

`isLoopbackUrl` (`src/lib/ai/model-stub.ts`) means "this is a test server". A production build whose `APP_URL` and
`NEXTAUTH_URL` are both loopback is allowed three things that a real host is refused:

- the test sign-in (`social-providers.ts`);
- the stubbed model and, with it, interview packs that passed no real-model evaluation (`model-stub.ts`, `pack-records-config.ts`; D13, D11);
- by D65, story patterns before counsel has signed them off. 8.2 will build that switch. It is not in the code yet.

A shipped local app always has two loopback addresses. So these rules stop protecting anything there. The local edition must
refuse all three outside its own test lane, whatever the address. Settle it with whoever builds 8.2.

### Refusing the collaboration features in one place

`assertFeature` and `featureAllowed` in `src/app-layer/usecases/entitlements.ts` already guard invitation creation and
redemption, every collaborator request, share-link creation and share-link opening. Add the edition check there. The
server side of "off" for invitations and share links is then two functions, not twenty routes. It needs a refusal reason of its
own: today both answer `PLAN_FEATURE_REQUIRED` and name the plan to buy. It does NOT cover comments, the editor-question queue
or presence, which ask no plan feature: refuse those in their own usecases, or leave them unreachable. The pages and nav entries still need hiding. The public routes (`/api/share`, `/api/stripe/webhook`, `/api/email/unsubscribe`) are
best refused by the listener.

### Start-up rules, both ways

| Edition | Refuses to start when |
|---|---|
| `local` | bound to a non-loopback address; no launch secret; any social provider, Stripe key or SMTP host set; test sign-in on outside the test lane |
| `online` | a launch secret or the `local-owner` provider is configured; everything it refuses today |

### Versus a hard fork

| | One codebase, edition | Hard fork |
|---|---|---|
| Existing tests | Stay green: the default is `online` | By file name, about 60 of 773 test files are about auth, billing, collaboration, launch, legal or email. Most go or get rewritten |
| Security fixes | One place | Carried twice, by hand |
| Phase 8 (story patterns, in progress) | Arrives in both | Must be merged across |
| Guards | A few new listed entries | Many break: route classes, RLS coverage, message namespaces, CI step tables |
| Cost | A discipline: every new feature states its edition | Low on day one, then grows |

D6 (copy, never share a package) is about inflect-compliance. It asks for no fork here. Fork only if the online product stops.

## Guards and tests an edition change trips

None of these needs weakening. Each needs a listed entry, or a case for the local arm.

| Change | Fails until updated |
|---|---|
| New env variable | `tests/unit/env-example.test.ts`; schema and `runtimeEnv` in `src/env.ts` |
| New sign-in provider | `tests/unit/auth/{auth-config,social-sign-in}.test.ts`, `tests/unit/platform/startup-checks.test.ts`, `tests/e2e/production-refusal.spec.ts` |
| New route outside `/api/w` and `/api/account` | `tests/guards/api-route-authorization.test.ts` (closed `PUBLIC_ROUTES` list) |
| Token or Host check in the proxy | `proxy-imports-no-node-only-module`: Web Crypto only. `proxy-matcher` and `proxy-body-clone` hold the matcher |
| CSP or HSTS change | `tests/unit/security/csp.test.ts`, `tests/e2e/security-headers.spec.ts` (two copies of the header list) |
| Edition value read in the browser | `client-reachable-modules-import-no-server-env`, `client-message-namespaces` |
| New local settings page | `tests/unit/help-site-page-guides.test.ts`, bundle budget, the axe list |
| Local legal text | `tests/unit/legal/*`, `tests/rendered/legal-pages.test.tsx` |
| A new CI job for the local build | `tests/unit/ci-workflow.test.ts`; a new dependency also moves `scripts/check-lock.js` tables |
| Skipping RLS or the database swap | `rls-migration-coverage`, `book-scope-construction`, the integration RLS suites. These SHOULD fail |

## The local identity

- Exactly one owner. Made at first run, in one transaction, by `provisionAccountWithWorkspace`. That gives a user, a
  workspace with its data key, an OWNER membership and audit rows.
- `User.email` is required and unique. Store a fixed address that cannot be routed, `owner@local.invalid`. Do not ask for a
  real one. Ask for a display name, since exports print a byline.
- No password. A password on a machine whose data key sits in the OS keychain adds a step and little safety. The OS account
  is the boundary. Offer an app lock later if users ask.
- Mint an ORDINARY session: a NextAuth credentials provider, `local-owner`, whose `authorize` takes the launch secret. It
  returns the one owner. A `UserSession` row and an HttpOnly cookie follow as usual.
- Past `src/auth.ts` itself, nothing downstream changes. `src/app-layer/context.ts` still reads the session and still checks the membership in
  the database. Only four files import `@/auth`.
- Do not bypass sign-in with a hard-coded context. `book-scope-construction` forbids it, and every permission test would stop meaning anything.
- Several games are several projects in the one workspace. Several OS users means several data directories.

D44 says sign-in is social only, "self-hosted included". The local owner is a new decision that amends it, not a detail.

## Reaching the server

### Who can attack a local server

| Attacker | Can reach a loopback TCP port? | Stopped by |
|---|---|---|
| A web page in any browser | Yes, by cross-site request or DNS rebinding | Exact Host allowlist, launch token, same-origin check |
| Another user of the same machine | Yes. Loopback is shared by all accounts | Launch token on every request, or no port at all |
| Another machine | Only if bound to all interfaces | Bind loopback, refuse otherwise |
| Malware running as the same user | Yes, and it can read files and memory too | Out of scope. Say so plainly |

This is not theory:

- MCP TypeScript SDK before 1.24.0 had no DNS rebinding protection by default, so a website could call a local unauthenticated server. https://github.com/modelcontextprotocol/typescript-sdk/security/advisories/GHSA-w48q-cv73-mx4w
- OpenCode before 1.0.216 opened an unauthenticated local HTTP server. Any local process, or a website through loose CORS, could run shell commands (CVE-2026-22812). https://www.tenable.com/cve/CVE-2026-22812
- MCP Inspector before 0.14.1 allowed remote code execution because its proxy had no authentication (CVE-2025-49596). https://www.tenable.com/cve/CVE-2025-49596 (search summary; the NVD page would not load)
- The MCP specification says servers MUST validate `Origin`, SHOULD bind to localhost only, and SHOULD authenticate every connection. The current revision is 2026-07-28. https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http The 2025-11-25 revision says the same.

The owner's reference roadmap runs several local MCP bridges into Maya, Blender, Unity and Unreal, and says nothing about
any of this. Those bridges run code inside the user's tools. They need the same rules as the app server.

### What the app does today

- No code checks `Host`. Caddy and the tunnel fixed it.
- DNS rebinding is partly covered. The rebound page holds no session cookie, so workspace data is closed to it. Its writes
  carry its own `Origin`, which `same-origin.ts` compares with `APP_URL` when `Sec-Fetch-Site` is absent. Browsers leave
  that header out for plain-http names. https://www.w3.org/TR/fetch-metadata/ GETs are not checked at all.
- A request with neither header passes by design. That is curl, or any local program.
- So one unauthenticated GET, or one helper added later, is the hole. The Host check closes the class.
- The proxy (`src/proxy.ts`) skips the eight upload routes and the static files. A token check placed only there misses them.
  Next.js has also had an authorization bypass in this very layer (CVE-2025-29927, fixed in 15.2.3 and 14.2.25; this repository runs 16.4.6). https://github.com/vercel/next.js/security/advisories/GHSA-f82v-jwr5-mffw
  So the check belongs in the listener, before Next.js.
- Binding `next start -H 127.0.0.1` breaks the proxy's own rewrites. `/` then answers 404. `src/proxy.ts` and
  `tests/e2e/dast-launch.spec.ts` record it. Bind by the name `localhost`, checked to be loopback only. A custom server takes `hostname` and `port` options: set both, and test `/`.

### Which one: B first, A only if it passes

The first draft recommended A. The check found reasons to build B first:

| | A: intercept, no port | B: fixed loopback port, shell adds the token |
|---|---|---|
| Redirects | Open bug: a redirect fetched inside the handler shows as 200 and the address does not change. Confirmed by a maintainer, reported on Electron 30, still open 2026-12-27. https://github.com/electron/electron/issues/42219 Our `/` and sign-in answer 307 | Real HTTP |
| Cookies | `Set-Cookie` on a handler's response was not stored on Electron 25. https://gist.github.com/XieJiSS/470b405869692f85972ee14f11d28133 `next-electron-rsc` copies each one by hand | Real HTTP |
| A closed page stopping a paid model call | No abort signal arrives (`desktop-shell.md`) | Real HTTP |
| `Origin`, `Sec-Fetch-Site` | UNVERIFIED | Real |
| Adding the token | In the handler | `session.webRequest.onBeforeSendHeaders`, a documented call. https://www.electronjs.org/docs/latest/api/web-request |
| Another user of the machine | No port to reach (Unix). On Windows a pipe still needs the token | Stopped by the token |
| Someone takes the port first | Cannot happen | Must be handled (below) |

Electron's page on `protocol.handle` gives `https` as an example scheme. It does not promise that `http://localhost` behaves as
a real server would. `desktop-shell.md` still says it agrees with A: read it with this table.

### Option A: no TCP port

1. The shell makes a 256-bit secret and a private socket path. The server listens on a Unix socket in a 0700 directory, or
   a Windows named pipe. Next.js's custom server hands us Node's own HTTP server, which can listen on either; its page does not mention sockets. Next's page says a custom server and standalone output "cannot be used together"; `desktop-shell.md` has the way round. https://nextjs.org/docs/app/guides/custom-server
2. The window loads `http://localhost:<fixed>`. The shell intercepts that origin and forwards each request down the
   socket. No program is listening on that port. Electron documents `protocol.handle` for this, returning a `Response`.
   https://www.electronjs.org/docs/latest/api/protocol
3. `next-electron-rsc` proves the shape: it handles `http` for one localhost origin, answers 403 to any other plain-http
   request, and lists "No open ports in production mode". https://github.com/kirill-konshin/next-electron-rsc
4. A fixed origin keeps IndexedDB (the draft buffer), local storage and cookies across launches. A random port would orphan
   unsaved drafts every time.
5. The first request carries the secret in a header the shell adds. The server swaps it for the session and burns it.
   The shell keeps adding a per-launch header to every forwarded request, and the listener demands it.

Limits to test in a spike:

- That package runs Next.js inside the shell's main process and buffers each request body whole. Do neither. Keep the server in its own process and stream.
- Neither its repository nor its published tarball has a LICENSE file, only `"license": "MIT"` in `package.json`. Read it, do not port it.
- It registers `http` as a privileged scheme and answers every other plain-http request 403 for that whole session.
- Forward with Node's `http.request({ socketPath })` and pass a 307 back unfollowed. That may avoid the redirect bug. UNVERIFIED.
- Whether an intercepted request carries `Origin` and `Sec-Fetch-Site` is UNVERIFIED. Set them in the shell if not.
- Socket paths are short: about 107 bytes on Linux and 103 on macOS. https://nodejs.org/docs/latest-v24.x/api/net.html
- A named pipe's default rights give full control to the creator and administrators, and READ to Everyone. https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights
  So the header token is still needed on Windows.

### Option B, build first: a loopback port

A plain-browser mode could reuse it later, but a browser cannot add our header, so that mode needs a sign-in step of its own. All of these, at the listener:

1. Bind `localhost`. Refuse to start if the bound address is not loopback.
2. Exact Host allowlist: `localhost:<port>` only. Anything else is 403. Jupyter Server does this by default: a Host must be
   in `local_hostnames` or be a loopback IP. https://github.com/jupyter-server/jupyter_server/blob/main/jupyter_server/base/handlers.py
3. A per-launch token on every request, uploads and static files included. Compare in constant time.
4. Never put the token in `argv` (other users can list processes), in a log, or in a query string. Pass it by stdin or an
   inherited pipe. Jupyter accepts `?token=` in the URL. Do not copy that part. https://jupyter-server.readthedocs.io/en/latest/operators/security.html
5. Keep one stable port. If it is taken, say so. Do not move silently.
6. Prove whose port it is. Another program could hold the port before us and receive the token. The shell loads the window only
   after its own child says, through the inherited pipe, that it is listening. `localhost` is both `127.0.0.1` and `::1`: bind
   both, or make sure nothing else holds the other one.
7. Use a dedicated webview profile. "Cookies do not provide isolation by port", so any other local server would get ours in a
   shared browser. https://www.rfc-editor.org/rfc/rfc6265.txt

Chrome (from 142) asks before a site may reach loopback. https://developer.chrome.com/blog/local-network-access That is a help, not a control: other browsers and local programs are not covered.

### Shell notes

- Tauri warns that its localhost plugin "brings considerable security risks" and says to prefer the custom protocol. https://v2.tauri.app/plugin/localhost/ The reference roadmap's "Tauri plus a Node sidecar" lands on exactly this plugin's problem.
- WebKit applies `upgrade-insecure-requests` to localhost (bug 250776, filed 2023, still NEW with no fix shown). https://bugs.webkit.org/show_bug.cgi?id=250776 Our production CSP sends it. On a WebKit webview, which Tauri uses on macOS and Linux, scripts could fail to load. Drop the directive locally either way.
- Electron: context isolation on, sandbox on, Node integration off, navigation and new windows denied, every IPC sender checked, never `shell.openExternal` on author or model text. https://www.electronjs.org/docs/latest/tutorial/security
- Turn off the `runAsNode`, `nodeOptions` and `nodeCliInspect` fuses, all on by default. Turn on ASAR integrity (macOS and Windows only: https://www.electronjs.org/docs/latest/tutorial/asar-integrity ) with `onlyLoadAppFromAsar`, and `cookieEncryption`, both off by default. Cookie encryption cannot be turned off again later. https://www.electronjs.org/docs/latest/tutorial/fuses With `runAsNode` off, `child_process.fork` throws, so ship a real Node or use a utility process.
- Bundled Postgres and Redis are local servers too. A Postgres on 127.0.0.1 with `trust` gives every local user the
  database, and with it every policy bypass. Use its Unix socket with peer access, or SCRAM with a generated password.

### tldraw in a desktop app

- Read in `@tldraw/editor` 3.15.6, `LicenseManager`: on `localhost`, or any scheme but `https:` and `vscode-webview:`, it counts as development. The watermark still shows with no key, and the watermark tracking request is NOT made. So the canvas works offline and D1 still holds.
- The 3.15.6 licence allows bundling with your own projects, commercial included, and forbids hiding the watermark. https://github.com/tldraw/tldraw/blob/v3.15.6/LICENSE.md
- An installer hands tldraw's code to the user, which a website does less plainly. So the installer must carry a word-for-word copy of that licence. tldraw may be shipped only as part of our app, never alone.
- Production use has needed a key since 4.0 (announced 2025-09-18). https://tldraw.dev/blog/tldraw-sdk-4-0 The licence on the main branch says so. https://github.com/tldraw/tldraw/blob/main/LICENSE.md npm's latest is 5.7.0. A hobby licence exists, for non-commercial work, case by case. https://tldraw.dev/sdk-features/license-key So the local app is held on 3.x, with no free upgrade for a commercial product. Those pages say nothing about desktop apps: ask before relying on "localhost needs no key" in a newer version.

## Key custody

Today `DATA_ENCRYPTION_KEY` comes from an env file. It wraps each workspace's data key. Lose it and every text is gone.

| Step | Rule |
|---|---|
| Make | At first run: `DATA_ENCRYPTION_KEY`, `AUTH_SECRET`, the database password. One install, one set |
| Keep | In the OS keychain, through the shell. Never in a file beside the database |
| Hand over | To the server by stdin or an inherited pipe at start. Avoid env where a child process would inherit it: a DCC tool started by us must not receive it. The code reads `env.DATA_ENCRYPTION_KEY`, filled from `process.env` when `src/env.ts` loads, so a small starter must read the pipe and set it before anything else is imported. The worker and the exporter need the same key |
| Recover | Show a recovery key once, at first run, and make the user confirm it. A new computer has no keychain entry |
| Back up | A backup without the key is unreadable. The existing passphrase export is the plain-language answer. A restore path for it does not exist yet |

What the keychain gives, from https://www.electronjs.org/docs/latest/api/safe-storage :

- macOS: other users are kept out, and other apps unless the user allows them. Windows: other users are, other apps of the same user are NOT.
- Linux: depends on a secret store. With none, it falls back to a fixed password, which is no protection. Detect `basic_text` and tell the user.
- The synchronous calls are deprecated and go in Electron 46. Version 46 is in beta now. Write against the async ones.

Be honest in the product: encryption at rest protects a stolen disk image, a synced folder or a copied database. It does not protect against software running as the user.

## What the decisions and rules imply

| Item | For a local edition |
|---|---|
| D3, no AI manuscript prose | Unchanged. It is a promise about the product, not the server. Game text (barks, item text, quest logs) and engine code are not manuscript prose, so they need their OWN decision before any prompt is written |
| D4, one workspace, RLS from day one | Unchanged. One workspace, one OWNER. The reference roadmap's SQLite would drop RLS, triggers, `SECURITY DEFINER` functions, advisory locks and pgvector, across about 93 migrations. Do not |
| D5, zero retention | Must be amended. Zero retention is enabled per organization by the provider's own team. The page now calls it Legacy ZDR and lists a second kind, EFS ZDR, in beta. https://platform.claude.com/docs/en/manage-claude/api-and-data-retention A user's own key follows the user's own terms. We cannot claim `zdr`. Add a mode such as `user-key` that states this and is refused online |
| D10, $50 ceiling | Keep as a default. The user sets it |
| D11, real-model records | Unchanged, and it limits "bring any model". A record is made for a real model. Ollama or another provider has none, so every gated feature would refuse. Any second provider needs its own Evals runs |
| D43, self-hosted | Reused as is |
| D44, social sign-in only | Amended by a new decision |
| Rule 1, the author decides | Applies to tool actions too: propose, preview, accept |
| Rule 3, one file loads the SDK | Unchanged. The reference roadmap's Vercel AI SDK and Mastra would break it. The SDK stays in that one file. The key's SOURCE must change where the configuration is read (`aiUnavailableReason`), so that every feature and the worker see the same answer |
| Rule 4, author text is private and untrusted | Also covers crash reports, logs in the user's folder, and text sent to DCC tools. Text coming back from a tool is untrusted as well |
| Rule 6, zero is never complete | A disconnected tool reads "not connected", never "no problems" |
| Rule 7, licence hygiene | Every shell or bridge port goes in `docs/carve-manifest.md` and `NOTICE` |
| Rules 2, 5 and 8 | Unchanged |
| Rule 9, evaluation set per model feature | Unchanged. Records ship inside the app |

Next free decision number: D68.

## Licence of our own product

- `LICENSE` is BUSL-1.1. Its grant opens broadly: "You may make production use of the Licensed Work". The one limit is on giving third parties a hosted, managed, embedded or SaaS product "that competes with any product or service offered by the Licensor". A studio making its own commercial game does not look barred by those words. But the examples named are "your own writing" and "your own organization's internal editorial work", so a studio may doubt it. Add game development by name before a public build. Only the Parameters block may change, and only by the owner (`tests/unit/licence.test.ts`).
- An "embedded" product for third parties is barred only when it competes with ours. Counsel should say if a studio's modding kit could.
- The source is readable. A licence-key check in the desktop app is therefore a courtesy, not a lock. The reference roadmap's "licence seats" should be read that way.

## Repositories and packages

Versions and dates from the npm registry, read 2026-12-28. Stars only where a page showed them.

| Name | URL | Licence | File opened | Latest | Class | Use |
|---|---|---|---|---|---|---|
| Electron | https://github.com/electron/electron | MIT | Yes (tarball) | 45.8.2, 2026-12-18 | DEPEND | Shell with `protocol.handle`, `safeStorage`, fuses, one browser engine on every platform |
| @electron/fuses | https://github.com/electron/fuses | MIT | Yes (tarball) | 2.1.3, 2026-06-29 | DEPEND | Hardening at package time |
| Tauri (CLI) | https://github.com/tauri-apps/tauri | Apache-2.0 OR MIT | Yes (tarball) | 2.13.1, 2026-12-12 | INSPIRE | Its capability model. As a shell it still needs a Node server and WebKit |
| @napi-rs/keyring | https://github.com/Brooooooklyn/keyring-node | MIT | Yes | 2.1.3, 2026-12-14 | DEPEND | Keychain access if the shell is not Electron, or for a headless helper |
| node-keytar | https://github.com/atom/node-keytar | MIT | Yes (tarball) | 7.9.0 | AVOID | Archived 2022-12-15 |
| next-electron-rsc | https://github.com/kirill-konshin/next-electron-rsc | MIT claimed in `package.json` only | No, none found | 0.6.0, 2026-11-14 (131 stars) | INSPIRE | The no-port interception and cookie mirroring. Small project. Its code reaches into Next.js internals |
| jupyter_server | https://github.com/jupyter-server/jupyter_server | BSD-3-Clause | Yes | 2.21.3, 18 December | INSPIRE | Host check and token-for-cookie exchange. Python, so nothing to copy |
| @modelcontextprotocol/server, /client (SDK v2) | https://github.com/modelcontextprotocol/typescript-sdk | Apache-2.0, some older parts still MIT | Yes (server tarball) | 2.6.0, 2026-12-17 | DEPEND | The stable line, for the 2026-07-28 specification. Use it for new code. Prefer stdio |
| @modelcontextprotocol/sdk (v1) | same repository | MIT | Yes (tarball) | 1.32.3, 2026-12-17 | DEPEND only where a bridge needs it | Maintenance only. Fixes are promised "for at least six months" after 2026-07-27, so the promise can end in January 2027. No support for the new specification. Never below 1.24.0. Its `hostHeaderValidation` checks the name, not the port |
| next-auth 4 | https://github.com/nextauthjs/next-auth | ISC | Yes (v4 branch) | 4.24.15 | DEPEND | Already in use. Add one credentials provider |
| tldraw 3.x | https://github.com/tldraw/tldraw | tldraw licence, not open source | Yes | pinned 3.15.6; latest 5.7.0 | DEPEND | Already in use. Stay on 3.x |
| AFFiNE | https://github.com/toeverything/AFFiNE | Mixed: MIT, except backend and native | Yes (root) | UNVERIFIED (83.4k stars) | INSPIRE | A web and Electron product with a self-hosted edition. Do not copy from `packages/backend` or `packages/common/native` |
| VS Code Server | https://code.visualstudio.com/docs/remote/vscode-server | Proprietary server licence | No | n/a | AVOID | Its licence forbids hosting it as a service. Nothing here needs it |

## What this means for the roadmap

Order matters. The first item is a day of owner decisions. The second is a spike that can sink the plan.

1. **Decide first.** Local owner sign-in (amends D44), `user-key` retention (amends D5), what loopback means in a local edition (D13, D65), clearer licence words, comments on or off. One pull request on `docs/ROADMAP.md`.
2. **Spike the transport, one platform each.** Prove, on Option B and then on A: streaming answers (SSE), that closing a page stops the model call, a 20 MB upload, cookies, redirects, the `/` rewrite, tldraw, IndexedDB surviving a restart. Exit: a written yes or no for Windows, macOS and Linux.
3. **The edition seam.** `src/lib/edition.ts`, the capability table, both start-up arms, the guard. No behaviour change online. Every existing test unchanged.
4. **The local owner and the launch handshake.** First-run provisioning, `local-owner`, one-time secret, listener with Host and token checks.
5. **Switch off the hosted surface.** Entitlements check, hidden pages and nav, local settings page, local privacy text.
6. **Key custody and recovery.** Keychain, recovery key, first-run confirmation, restore on a second machine.
7. **The model key in the app.** Start with no key. Add, test and remove a key without a restart. Ceiling in Settings.
8. **Catch-up for due jobs at start.** With the jobs track.
9. **Hardening.** A hostile web page, a second OS user, a rebound host name, a stolen database folder, a lost keychain. Each is a test or a written drill.

Hardening tests by name: a wrong Host is 403 on a page, an API GET, an upload route and a static file. No token is 403 on
the same four. The launch secret works once. `ps` and the log hold no secret. A spawned tool's environment holds no key.
`online` refuses `local-owner`, and `local` refuses a public bind. `local`, on its loopback addresses, refuses the test sign-in, the
stubbed model, unevaluated packs and unreleased patterns. A foreign program already on the port never receives the token.

### Effort

Working days for one experienced engineer, reviews included. Rough: no code was tried. Doubt is highest on the transport.

| Area | Days | Confidence |
|---|---|---|
| Decisions and roadmap text | 1–2, plus counsel's time | Medium |
| Transport spike, three platforms | 4–7 | Low |
| Edition seam and start-up arms | 3–5 | High |
| Local owner, handshake, listener checks | 5–9 | Medium |
| Hosted surface off, in server and UI | 4–6 | High |
| Key custody and recovery | 4–7 | Medium |
| Model key at run time, retention mode | 3–5 | Medium |
| Local legal text and release checklist | 2–4, plus counsel | Medium |
| Local E2E lane in CI and hardening | 5–8 | Medium |
| **Total for this track** | **31–53** | Medium to low |

Not in it: the database and queue packaging, installers, signing, updates, any game tool.

A hard fork saves perhaps 5 days at the start. It then costs a merge for every later fix.

## Could not verify

- That an intercepted `http://localhost` request in Electron carries `Origin`, `Sec-Fetch-Site` and cookies as a real one does.
- That Next.js 16's proxy rewrites work over a Unix socket or named pipe. The known failure with `-H 127.0.0.1` says to test early.
- How WKWebView and WebKitGTK behave with `upgrade-insecure-requests` on localhost. The bug is open; nobody ran it here.
- Whether Electron 45 still has the redirect and cookie faults above. The reports name Electron 30 and 25.
- The licence text of `next-electron-rsc`: no LICENSE file in the repository or the tarball.
- The licence text of AFFiNE's `packages/backend/server` (the root LICENSE points to it), its latest release, and whether one codebase truly makes all its editions.
- The rights Node gives a Windows named pipe in practice. The default above is Windows' own.
- The NVD text for CVE-2025-49596 (the page would not load). A search summary of other advisories agrees with what is said here.
- The about-60 test-file figure is a count of file names by keyword, with possible overlap, not a run.

## Verification

Checked 2026-12-28, by a second pass that tried to break the report. Nothing was built or run.

**Changed**

- Transport: the first choice is now a fixed loopback port with a token added by the shell. Interception has an open redirect bug, a reported cookie fault and no abort signal.
- New: the loopback trap (D13, D65). The first draft said `model-stub.ts` and the pack gate stay strict in a local edition. On a loopback address they do not.
- New: the exporter will not start without Linux's bubblewrap.
- Licence of our product: the first draft left out the "that competes with" limit and the broad opening sentence. It is a wording task, not a blocker.
- MCP: the current specification is 2026-07-28, and SDK v1 is in maintenance. The row now points to v2.
- Model key: `clientForRun` is not the only place to change. The availability check and the worker matter too.
- `assertFeature` covers invitations and share links, not comments, editor questions or presence. Its refusal names a plan to buy.
- Sign-in: `local-owner` must also pass two callbacks and one type in the existing code.
- tldraw: keys needed since 4.0. The installer must carry the 3.x licence text.
- Small: WebKit bug is still open; ASAR integrity is not on Linux; Chrome 142; about 60 test files, not 65.

**Checked and correct**

- Repository: 111 files use `runInWorkspaceContext`; four import `@/auth`; 93 migrations; 44 launch gates; the eight upload routes; job times 02:23 to 03:53 UTC; D67 is the last decision, so D68 is free; no `Host` check anywhere; self-hosted gives Pro; every test file named in "Guards and tests" exists.
- Versions and dates on npm and PyPI for every package row. LICENSE files opened in the tarballs of Electron, @electron/fuses, Tauri's CLI, @napi-rs/keyring, keytar and both MCP lines, and on the web for next-auth v4, tldraw 3.15.6 and main, and AFFiNE's root.
- tldraw 3.15.6 `LicenseManager`: on `localhost` it counts as development and makes no tracking request.
- safeStorage wording and the Electron 46 removal; fuse defaults; Tauri's caution; the named-pipe default rights; Node's socket path lengths; Jupyter's Host check; RFC 6265; OpenCode, MCP SDK and Next.js advisories; keytar's archive date.
- jupyter_server's licence was read from PyPI's metadata this time, not from its repository.

**Not checked again:** Tauri's and VS Code Server's licence terms beyond what is quoted, star counts except those shown, and the effort table, which is judgement.
