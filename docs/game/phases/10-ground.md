# Phase 10 — Ground

*Status: 10.0, 10.1 and 10.3 are built (2026-12-29), and 10.4 (2026-12-31); the rest is planned. A launch check of `AI_MODEL_*` overrides is left for 10.H (owner, 2026-12-31). Part of [the game and desktop roadmap](../ROADMAP.md); where the two disagree that file wins, and `docs/ROADMAP.md`'s decisions win over both.*

**Goal.** Nothing new for an author yet. The owner's answers are on record, the slow letters are sent, the checks read every folder that will hold code, one code base can run as two editions, and the riskiest guess (a desktop window on our own server) has been tried on Windows and macOS.

**Depends on / Unblocks.** Nothing: the owner answered Q1 to Q4 on 2026-12-28 (D68, D69, D72, D73, D74). Unblocks Phase 11 (11.1 needs 10.2 and 10.3), 12.1 (needs 10.0), 13.1 (needs 10.1), 13.2 and 17.1 (need 10.3), 11.4, 12.5, 13.5 and 19.4 (need 10.4). The letters gate 16.1, 16.2 onward, and the releases of 15 and 18.

**Exit test.**
- *Code proves:* a planted model call in `desktop/` fails three guards; the hosted edition passes every test it passed before; the local edition refuses the stub model, the test sign-in, unevaluated packs and unreleased switches on a loopback address; every evaluation record names its provider and its models, and vouches for no other.
- *A person must see:* the ten transport checks and the Windows and macOS list of 10.2, on two real machines.

## What is reused, ported and avoided

| Repo or package | Licence | Verdict | Where here | Report |
|---|---|---|---|---|
| Electron | MIT | DEPEND, spike only | 10.2 | [desktop-shell](../research/desktop-shell.md) |
| Next.js, at the pinned version | MIT | in use | 10.2 | [desktop-transport-spike](../research/desktop-transport-spike.md) |
| Presenton, `electron/` | Apache-2.0 | INSPIRE here, PORT in 11.5 | 10.2 | [desktop-shell](../research/desktop-shell.md) |
| `@anthropic-ai/sdk` | as in the lock today | in use, one version bump | 10.4 | [model-layer](../research/model-layer.md) |
| Mastra, the Vercel AI SDK, LiteLLM | see the report | AVOID | 10.4 | [model-layer](../research/model-layer.md) |
| Tauri, Bun, Deno desktop | see the report | AVOID | 10.2 | [desktop-shell](../research/desktop-shell.md) |

## Subphases

### 10.0 Decisions, counsel's brief, three letters, the accounts (D68 to D87)

*Needs: nothing (Q1 to Q4 are answered) · Documents only · Reads: decision-ledger-and-phase-order (sections 4 to 6), unity, maya, unreal, re-rights-lanes-settlement, desktop-shell.*
*[Built 2026-12-29: #212]*

```text
Write the documents the game and desktop work waits on. No product code changes. Decision rows D68 to D87 are already in docs/ROADMAP.md section 2, and hazards 13 to 24 in its section 1.3: read them first.

FOUR ANSWERS ARE IN. The owner took the recommended default for these on 2026-12-28, and their rows read Decided. Do not ask again; build on them.
- Q1, D68: Phases 10 to 19 may be built while 7.H items 1 and 12 and Phase 8 are open, and are not released. The go-ahead covers, with no further question, the unpaid subphases up to the first slice in Blender: Phase 10, 12.1 to 12.4, 13.1 to 13.4, 13.6 and 14.1 to 14.3. Anything past it, all of Phase 11 included, is asked first.
- Q2, D69: the hosted product goes on; one code base, two editions.
- Q3, D72 and D73: Electron, and a bundled PostgreSQL 18. The hosted database moves on a day of its own.
- Q4, D74: a project is a book or a game for good, fixed at creation.
Every other row keeps "Open: the recommended default stands" until the subphase its Status names. Do not answer one for the owner. A rule in docs/ROADMAP.md section 3 changes only when its decision is answered; docs/game/ROADMAP.md, "How the house rules hold", lists which.

COUNSEL'S BRIEF. Create docs/launch-reviews/game-review.md in the shape of docs/launch-reviews/pattern-review.md: what the feature does; what counsel reviews; what waits for the sign-off; questions; and a Sign-off table with exactly that file's five columns (Counsel, Date, Commit reviewed, Changes asked for, Done (pull request)), empty. "What counsel reviews" names the places game wording will live, each with the subphase that writes it: messages/game/en.json, src/lib/bible/templates/game/, src/lib/interview/packs/game/, src/lib/game/ (its wording files) and docs/user/how-to/game-<topic>.md. 12.1 turns them into GAME_REVIEWED_PATHS and corrects this list. Studying games gets a sign-off file of its own, docs/launch-reviews/game-study-review.md, whose skeleton 17.1 writes. The questions, in groups:
1. Studying games (D81, D83, before 17's release): the lanes and refusals in docs/game/research/re-rights-lanes-settlement.md, each as a yes or no question, the 45 cells of its rights table included; and the words of the notice an author outside the EU is shown (17.2).
2. The desktop product's licence words, end-user terms, seller and price (D85). Counsel drafts, the owner picks. Say no more than that here.
3. The sentence shown to an author who brings a model key: what is sent follows the author's own terms with the provider (D71, before 11.4's release).
4. The three makers' clauses below.
5. Marks and disclosure on generated assets (before 19.3): the marking table of 19.3 row by row, the reading that a graphic of 128 px or less is an icon, and textures inside a model file (Q16).
6. The duty to receive and report security holes in a product sold in the EU: who reports, and what the public contact page must say (before 11.8's release).
7. The canvas library's licence text, which an installer must carry word for word: is anything else needed in a desktop program (D1)?

THREE LETTERS. Create docs/game/letters/unity.md, autodesk.md and epic.md: text the owner can send. Each says in plain words what Inkquisitor is, what our part does in the maker's tool, that it calls only documented interfaces, that nothing of the tool is shipped with ours, and who starts it. Name no person, address, email or price; write [sender], [company], [contact]. Open the live terms the day you write. If a page cannot be opened, or its words differ from the ones below, say so at the top of the letter.
- Unity: Terms of Service 17.2(gg) (written authorisation for an integration that interfaces with an Offering, and it names developing as well as distributing), 17.2(ff) (automated callers only by an authorised route), 17.2(p) and (q) (competing products). Ask: may we develop and ship a package of our own, with typed commands, driven through the author's own Unity CLI? Does an AI-planned, author-approved run count as authorised access? May the package also hold a small runtime kit of ours that goes into the author's finished game (16.7)? May it run with no window on Personal and Pro seats? Point to Unity's own documentation page on shipping commands inside a package.
- Autodesk: General Terms 8.3. Ask whether a Maya module and a batch worker that use Maya's Python interface, sold with a commercial product, need a separate developer licence, and which one.
- Epic: is our plugin, which is our own source and holds none of Epic's code, an "Engine Product"? Is a small kit of our own C++ source, MIT, which uses the engine's headers and is copied into the author's project and compiled there (15.5's row structs, 15.7)? If so, does the wording about a fork of the engine apply to it?
Create docs/game/letters/README.md with a table: maker, sent on, channel, answered on, outcome (NOT_SENT, SENT, ALLOWED, ALLOWED_WITH_CONDITIONS, REFUSED, WITHDRAWN), conditions in one line, what it gates. The gates: Unity gates 16.2 onward and any release of 16, and 16.1 as well unless this file holds the owner's written acceptance of the risk, with its date; Autodesk gates 18's release; Epic gates 15's release. An answer itself is not committed: it may be confidential.

THE ACCOUNTS. Create docs/game/accounts.md: Windows signing (the report recommends Microsoft's hosted signing service, which checks the company and names a person, 1 to 30 business days), the Apple developer programme, and the company number both ask for. For each: what is needed, asked for on, granted on, who by role, and which subphase waits (11.8). Never a number, a login or a key.

THE SECURITY DUTY. In the same file, ask the owner Q19: five years of free security fixes, and a person and a deputy who can report within 24 hours. The ledger records that the reporting duty is in force since 2026-09-11 and the rest from 2027-12-11; counsel confirms both dates.

OUTCOMES ARE READ BY CODE LATER. A subphase whose work is gated reads the outcome word in docs/game/letters/README.md. Keep the words exact. The app itself reads a constant, src/lib/tools/vendor-standing.ts (15.1), which a test holds to this table.

LEFT FOR LATER: GAME_REVIEWED_PATHS and src/lib/game/release.ts (12.1); the release test that reads this brief; the desktop column of the launch checklist (11.8).

TESTS (tests/unit/launch/game-review.test.ts), each failing when the behaviour regresses:
- the Sign-off table parses with tableAfterHeading (src/lib/launch/review-docs.ts) and has the five columns in order;
- a filled row with an email address in place of a name is refused by the rules judgeTrademarkReview applies;
- each letter file exists, names its clause numbers and holds no email address, phone number or price;
- the letters table holds exactly three makers, and each outcome is one of the six words;
- the row for a maker marked SENT or later carries a date;
- docs/ROADMAP.md holds each of D68 to D87 once, in order, and the Status of D68, D69, D72, D73 and D74 starts with "Decided (" and a date;
- no file under docs/game/letters/ or docs/game/accounts.md is published by site/manifest.json.
```

### 10.1 The checks read every folder with code (D68, D80)

*Needs: 10.0 · Reads: test-ci-gates.*
*[Built 2026-12-29: #213]*

```text
Make the repository's checks ready for code outside src/ and scripts/, before any such code exists. Today most guards read those two folders only, so a desktop/ or bridges/ folder would sit outside the model seam, the ledger and the logging rule with every check green. No product behaviour changes, and no check is added to the ruleset.

LINE ENDINGS. Add .gitattributes: `* text=auto eol=lf`, then `binary` for every extension in BINARY_EXTENSIONS (tests/helpers/binary-extensions.ts), to which add .glb, .hdr, .exr, .fbx, .blend, .usdc, .uasset, .umap, .mb and .p12, .pfx. Migrations are checked by hash on the desktop (11.1), so `*.sql text eol=lf` is stated on its own line. Every tracked text file has LF today: the change must rewrite none (`git add --renormalize .` leaves the tree clean). Prove it in a small workflow, .github/workflows/windows-checkout.yml (windows-latest, contents: read, not required, its own workflow test), which checks out, runs tests/unit/licence.test.ts, which pins bytes, and compares every migration's SHA-256 with git's own blob. Desktop (11.5) takes it over.

CODE ROOTS. In tests/helpers/repo-files.ts export:
- FIRST_PARTY_ROOTS: src, packages/ui/src, scripts, desktop, bridges, each with a one-line note of what runs there;
- CODE_FREE_OR_EXCUSED: every other top-level folder git lists, each with a reason (tests and __mocks__ are test code; eslint-rules, site, release and deploy are tooling with their own checks; the rest hold no code);
- firstPartyFiles({ extensions }), over repoRelativeFiles(), which skips a root that does not exist yet.
A test fails when git lists a top-level folder in neither list, and when an excused folder said to hold no code gains a code module (isCodeModule).

WIDEN THESE GUARDS to firstPartyFiles, keeping each rule and each allowlist as it is: model-calls-pass-the-ledger, model-provider-host-single-seam, judge-stays-in-evals, no-module-scope-timers, no-tag-stripping-pattern, book-scope-construction, find-many-bounded, encrypted-field-sanitiser-coverage, evaluation-records-current, schema-index-coverage and comments-stay-off-the-model-path (all in tests/guards/). scene-text-stays-off-the-model-path and cross-origin-exemptions already read codeModuleFiles(): leave them. model-provider-host-single-seam also reads Python, C# and C++ files. In eslint.config.mjs widen the blocks for no-console, local/anthropic-client-single-seam and local/no-raw-prompt-logging to desktop/**. For each guard, first read what its population was for: where a rule cannot apply to a shell (no Prisma there), the wider population simply finds nothing, and that is the point.

THE SECOND LOCK. scripts/check-lock.js checks one package-lock.json. Teach it a named list, CHECKED_LOCKS: the root, and desktop/. Each entry has its own held tables (bins, aliases, install scripts, lifecycle scripts, held keys file). An entry whose folder has neither package.json nor lock is skipped; one with only one of the two fails. `site/` stays outside, as today: do not copy that exception, since the desktop job will hold signing rights. This moves the script's hash in STEP_SCRIPTS (tests/unit/ci-workflow.test.ts). desktop/ is never an npm workspace: the root's `packages/*` must not match it.

FOLDERS UNDER ANOTHER LICENCE. tests/helpers/bridge-folders.ts exports BRIDGE_FOLDERS, a closed table: bridges/blender GPL-3.0-or-later; bridges/unreal, bridges/unity and bridges/maya MIT (D80). A guard, tests/guards/bridge-folders.test.ts, fails on a folder under bridges/ not in the table, on one with no LICENSE of its own, on a LICENSE whose text is not the one named (compare a whitespace-normalised hash), and on any import, in either direction, between bridges/blender and the rest of the repository.

RULES FOR CODE NOT WRITTEN YET. Two guards, each proven on in-memory plants because their folders are empty:
- tests/guards/desktop-imports.test.ts: `electron` is loaded only under desktop/; nothing in src/, packages/ or scripts/ imports from desktop/; desktop/ imports repository code only from DESKTOP_SHARED_PATHS (a list in the test, starting with scripts/local/ and src/lib/edition.ts, each with a reason).
- tests/guards/bridges-run-typed-commands.test.ts: `bpy` only under bridges/blender; no eval, exec, compile, os.system or shell=True in a bridge's Python, and no script or assembly loading from a string in its C# or C++. A process is started with an argument list, never a shell line.
Resolve specifiers with resolveSpecifier (tests/helpers/client-import-graph.ts).

KEEP THEM OUT OF THE SERVER. Add desktop/ and bridges/ to .dockerignore, so no GPL file reaches an image. Exclude desktop from the root tsconfig.json: Electron is not installed there, and `next build` type-checks everything the file includes.

SECRETS. Extend the file-name guard in scripts/detect-secrets.sh from .env files to *.p12, *.pfx, *.p8 and *.ulf, and the same names in tests/guards/no-secrets.test.ts. Their cases join tests/fixtures/secrets/deployment-credentials.json.

ROOM IN CI. The report measured Test at up to 31.8 of its 45 minutes and Docker at up to 26.0 of 30. Read the last 20 runs again. If Docker is still over 80 % of its limit, find the slow step and shorten it, or ask the owner to raise the limit; never raise it unasked.

LEFT FOR LATER: the workflows themselves (local-edition.yml in 10.3, postgres-desktop.yml in 11.1, desktop.yml in 11.5, desktop-release.yml in 11.8, bridges.yml and blender.yml in 14.2); CodeQL for Python and C# (with the first bridge, 14.2 and 16.2).

TESTS, each failing when the behaviour regresses:
- a planted desktop/x.ts that imports the model SDK, one that names the provider's host and one that calls a model core each fail their own guard, by file name;
- a new top-level folder with a code file and no entry fails;
- no guard in the list above still names 'src' or 'scripts' as its whole population;
- check-lock.js fails on desktop/package.json without a lock, on a desktop lock entry fetched from Git, and on a desktop install script not in its table;
- an extra folder under bridges/, a missing LICENSE and an MIT text in bridges/blender each fail;
- a planted import of bpy outside bridges/blender fails; a planted `electron` import in src/ fails;
- .dockerignore excludes both folders, and the root tsconfig excludes desktop;
- a staged file named signing.p12 is refused by the pre-commit hook;
- a Windows checkout leaves every migration's SHA-256 as Linux has it.
```

### 10.2 The window and the server: a spike, thrown away (D72)

*Needs: 10.0 · Real · Reads: desktop-transport-spike, desktop-shell.*

```text
Find out, on a real Windows 11 machine and a real Apple silicon Mac, whether an Electron window can run this product from a server on one fixed loopback port. It worked on Linux. Nothing here is merged except the written result. Work on a branch named spike/10.2-shell; build no feature on it.

BUILD, OUTSIDE THE PRODUCT.
- The product as `next build` makes it, with `output: 'standalone'` set on the branch only. Copy in what tracing leaves out: .next/static, public, node_modules/@tldraw/assets, scripts/{pdf,docx}-text-worker.mjs with unpdf and mammoth, assets/fonts, fonts, src/lib/interview/packs. Keep the process's working directory at that folder: many modules read from process.cwd().
- A database and Redis as docker compose runs them, or a PostgreSQL 18 with pgvector installed by hand. 11.1 builds ours.
- The settings a production build on loopback asks for: APP_URL and NEXTAUTH_URL on http://localhost:<port>, DATABASE_URL, REDIS_URL with a password (production refuses one without), AUTH_SECRET, DATA_ENCRYPTION_KEY, AUTH_TEST_SIGN_IN=1, AI_MODEL_STUB=1 with no ANTHROPIC_API_KEY beside it, AV_SCAN_MODE=disabled, TRUSTED_PROXY_HOPS=0, FILE_STORAGE_ROOT. The worker takes the same DATA_ENCRYPTION_KEY: with another its jobs fail.
- Drop upgrade-insecure-requests from src/lib/security/csp.ts on the branch. With it a redirected fetch fails on localhost; 10.3 makes that lasting.
- spike-server.cjs, run by stock Node 24, never by Electron's own Node. It reads one JSON line from stdin, `{ port, token, env }`, puts env into process.env, then loads Next with `next({ dev: false, dir: process.cwd(), hostname: 'localhost', port, httpServer })`, where httpServer is an unused http.Server that takes Next's upgrade listener. It first sets __NEXT_PRIVATE_STANDALONE_CONFIG to JSON.stringify of the `config` member of .next/required-server-files.json. The real server, before Next sees anything: compare Host exactly with `localhost:<port>`; compare the header x-inkq-launch with the token by timingSafeEqual over SHA-256 digests; answer 403 `forbidden` with `connection: close` otherwise; then delete the header from req.headers and from req.rawHeaders. Destroy every upgrade (no page needs one). Listen on { host: '127.0.0.1', port, exclusive: true }. Print READY, or ERROR and a code. Exit when stdin ends.
- Never give Next a literal address as its hostname: its proxy rewrites then fail with 404. Start Node with --dns-result-order=ipv4first.
- spike-main.cjs, Electron's newest stable major. Make a 32-byte token; append the switch host-resolver-rules `MAP localhost 127.0.0.1`; use one session partition; add the token header in webRequest.onBeforeSendHeaders for our origin only; start the server; open the window when it says READY. sandbox and contextIsolation on, nodeIntegration off.

THE TEN CHECKS, on each machine. The stub model answers.
1. An interview round streams piece by piece, not all at once.
2. (a) Abort, (b) leave the page and (c) close the window while it streams: the call ends ABORTED in AiCallLog. (d) Abort a rephrase before its answer starts: the same.
3. Opening `/` signed in reaches the workspace through the entry redirect.
4. Quit and start again: still signed in.
5. A POST from the page carries Origin and Sec-Fetch-Site.
6. A 20 MB source uploads, with its content-length.
7. A walk through every page shows no content-security-policy violation.
8. A story map opens, draws, shows the canvas library's watermark, and saves.
9. A draft typed with the server stopped is offered back after a restart.
10. curl with no token, a wrong token, the wrong Host, and an ordinary browser each get 403.

WHAT ONLY THESE TWO SYSTEMS CAN ANSWER, each with a written result:
- does a firewall or local-network prompt appear when the server starts or the window connects?
- the chosen port inside a range Windows has reserved, or taken by another program: what error, and how fast?
- another program listening on [::1] with the same port: does the window ever reach it?
- a second user signed in on the same machine: can they reach the port, and are they refused?
- sleep for ten minutes in the middle of a stream, then wake;
- end the shell from the task manager: do the server and its children go?
- the Chromium sandbox is on (the Linux run had it off);
- does the token header follow a redirect to another site? The Linux run did not settle this. If it does, the header must be removed in onBeforeRedirect or the redirect refused;
- kill the server while a page is open, let another program take the port: does any request carry the token to it?
- memory at rest of the window, the server, the worker and the database. The exporter refuses production without bubblewrap, so measure it with NODE_ENV=development and EXPORT_SANDBOX=off, and say so.

IF A CHECK FAILS. 1, 2, 3 or 6 on either system: stop and tell the owner; Phase 11 rests on them. A prompt from the firewall: record the exact words and whether binding to 127.0.0.1 alone avoids it. Token leaks: record the case, since 11.3 and 11.5 must close it. Memory: record it; the target is 900 MB for everything and it was about 1,230 MB on Linux.

BY HAND. The owner or a person they name runs this on Windows 11 x64 and on macOS on Apple silicon, and records the system version, the Electron, Chromium and Node versions, and PASS or FAIL for each check in one line of words. If only one machine can be had, say so: the other stays NOT_RUN and 11.H repeats it.

THE RESULT. One reviewed pull request adds docs/game/research/shell-spike-results.md: the two tables, the choice of port, what 11.3 and 11.5 must do differently, and whether the next Electron major (planned for 2027-01-05) is already the better start. Name no person. Then delete the branch.

WAITS: everything lasting. The listener is 11.3, the shell 11.5, the database 11.1.

TESTS. Spike code has none. The result file is held by tests/unit/shell-spike-results.test.ts: each of the ten checks has PASS, FAIL or NOT_RUN for each of the two systems; every FAIL and NOT_RUN names the subphase that takes it up; and no file named spike-* is tracked by git.
```

### 10.3 The edition seam (D69, D70)

*Needs: 10.1 · Reads: local-auth-saas, decision-ledger-and-phase-order (section 3c).*
*[Built 2026-12-29: #217]*

```text
Give the product one switch, INKQUISITOR_EDITION, and one module that reads it. The hosted edition must behave exactly as before. The local edition starts, refuses what it must refuse, and stops acting as a hosted service. Signing in as the local owner is 11.3; dropping Redis is 11.2.

THE MODULE, src/lib/edition.ts. Pure, no Node-only import (src/proxy.ts reads it), each function taking an environment record that defaults to process.env, as packRecordModeOf(process.env) is called today.
- editionVariables(e): the record of INKQUISITOR_EDITION, INKQUISITOR_LOCAL_TEST_LANE and INKQUISITOR_PACKAGED alone, for callers that build a record by hand.
- edition(e): 'online' when INKQUISITOR_EDITION is unset or `online`; 'local' for `local`. Any other value is a start-up refusal, never a guess.
- isLocalEdition(e).
- isTestServer(e): the ONE answer to "may the stub model, the test sign-in, structural pack records and unreleased switches run here?" Online: true outside production, or in production when APP_URL and NEXTAUTH_URL are both loopback (the rule D13 has today). Local: true only when INKQUISITOR_LOCAL_TEST_LANE=1 and INKQUISITOR_PACKAGED is not 1, whatever NODE_ENV and the addresses say. A desktop app is always on loopback, so there the address proves nothing.
- capabilities(e): one table, EDITION_CAPABILITIES, with a row an edition: signIn (SOCIAL, LOCAL_OWNER), collaboration, shareLinks, email, billing, publicPages, operations, sharedStore (SHARED, PROCESS), transportSecurity, modelKeySource (ENVIRONMENT, KEYCHAIN), launchGate. Code asks a capability, never the edition's name.
Move isLoopbackUrl out of src/lib/ai/model-stub.ts into src/lib/http/loopback.ts, so that edition.ts and model-stub.ts do not import each other; keep a re-export for its callers.

THE FOUR TRAPS. Each of these allows something on loopback today. Make each ask isTestServer:
- src/lib/ai/model-stub.ts: loopbackStubMode, and stubModelProblems' production rule; src/lib/ai/config.ts: stubModelActive;
- src/lib/interview/pack-records-config.ts: packRecordModeOf (in the local edition it is `model` even with NODE_ENV=development), and the check beside it in src/lib/startup-checks.ts;
- src/lib/auth/social-providers.ts: testSignInEnabled;
- the PATTERNS switch of 8.2 (D65), if 8.2 has landed. If not, its prompt already says to call this function.
A RECORD BUILT BY HAND OPENS THEM AGAIN. Several callers copy named fields out of `env` before they ask: authEnv in src/auth.ts, deploymentPackRecordMode in src/app-layer/usecases/interview-packs.ts, src/lib/ai/embeddings/select.ts. One that forgets the edition reads as online. So make the three edition keys REQUIRED members (their values may be undefined) of AiEnvRecord, PackEnvRecord, AuthEnvRecord and the embedding record, spread editionVariables(env) at each, and let tsc find the rest.
tests/helpers and the E2E servers keep working: they run the online edition.

PRODUCTION IS NOT THE SAME AS HOSTED. A packaged desktop app runs with NODE_ENV=production, always. Read every use of NODE_ENV in src/ and next.config.mjs and sort it:
- ask a capability: src/lib/redis.ts, src/lib/collaboration/presence-store.ts, src/lib/operations/switch-lock.ts, sharedWindowStoreKind in src/lib/security/prose-check-rate-limit.ts (memory in local), the sign-in and mail rules, and HSTS in src/proxy.ts;
- strict in both editions: src/lib/security/encryption.ts, src/lib/auth/auth-secret.ts, src/lib/ai/embeddings/config.ts, the kitchen sink page, src/app-layer/usecases/prose-usefulness-review.ts;
- anything else: decide, and write the reason in the pull request.
Rate limits stay on in the local edition, in memory.

TRANSPORT. With transportSecurity false, buildCspHeader leaves out upgrade-insecure-requests: on http://localhost it turns a redirected fetch into an https request that fails. applySecurityHeaders leaves out HSTS. Every other header and directive is unchanged. next.config.mjs is fixed at build time and keeps its own HSTS line for static files; say why in a comment. src/lib/security/same-origin.ts does not change.

START-UP REFUSALS, in src/lib/startup-checks.ts, by name and rule, never a value. productionConfigProblems answers nothing outside production, so the edition's refusals are a function of their own, editionConfigProblems, asked by the web server, the worker and the exporter whatever NODE_ENV says.
- local refuses: any social provider variable, STRIPE_SECRET_KEY, SMTP_HOST or UPSTASH_*; a TRUSTED_PROXY_HOPS other than 0 (unset is 0 here and 1 online: src/env-schema.ts has a fixed default of 1, so the default must ask the edition there); AUTH_TEST_SIGN_IN=1 or AI_MODEL_STUB=1 outside the test lane; the test lane in a packaged build; an APP_URL or NEXTAUTH_URL that is not http://localhost:<port>.
- local does not require: a sign-in provider, a model key, AI_RETENTION_MODE, CLAMAV_HOST. It still requires AUTH_SECRET and DATA_ENCRYPTION_KEY, and REDIS_URL until 11.2.
- online refuses INKQUISITOR_LOCAL_TEST_LANE and INKQUISITOR_PACKAGED. Its other rules are unchanged.
The container's environment is judged by the same functions (src/lib/launch/checklist.ts, production-starts): it asks edition() of the environment it judges, so a hosted deployment set to `local` fails that gate.

THE BROWSER. The workspace layout passes the capabilities a page needs through a small provider, src/lib/workspace/edition-scope.tsx, beside ViewerScopeProvider. No NEXT_PUBLIC_ variable: one build serves both. No screen changes yet (11.6).

RUNNING IT. `npm run local` runs the local edition from source, for now against docker compose; 11.1 to 11.3 replace what is under it. Add .github/workflows/local-edition.yml, name Local: Linux, production build, INKQUISITOR_EDITION=local with the test lane, tests under tests/local/ (a fourth Jest project, `local`, in jest.config.js, with a script test:local; no project reads that folder today), and the integration files that depend on the edition. contents: read, no secrets, not required. It gets its own workflow test in the shape of tests/unit/evals-workflow.test.ts.

LEFT FOR LATER: the local owner and the launch secret (11.3), the keychain (11.4), hosted screens (11.6).

TESTS, each failing when the behaviour regresses:
- no module but src/lib/edition.ts and the two env files names INKQUISITOR_EDITION, and none compares edition() with a literal outside it (a guard, tests/guards/edition-single-reading.test.ts);
- with both addresses on loopback and NODE_ENV=production, the local edition refuses the stub model, the test sign-in and structural records, asked through authEnv and deploymentPackRecordMode as well as directly, and the online edition still allows them;
- the local edition with NODE_ENV=development reads packRecordModeOf as `model`;
- INKQUISITOR_LOCAL_TEST_LANE=1 with INKQUISITOR_PACKAGED=1 refuses to start;
- an unknown edition refuses to start, and so does online with the test lane set; a local refusal holds with NODE_ENV=development too;
- the local policy has no upgrade-insecure-requests and no HSTS, and equals the online one otherwise, directive by directive;
- the local edition with no model key and no provider starts, and /api/readyz answers;
- presence, the sign-up budget and the prose budget use memory in local production and Redis in online production;
- every existing test of startup-checks, social-sign-in, csp and production-refusal passes unchanged.
```

### 10.4 One interface for model providers, and records that say what they vouch for (D76)

*Needs: 10.1 · Reads: model-layer.*

```text
Put the one hosted model provider behind an interface, and make every evaluation record name the provider and the models it was made with. No second provider is added, no prompt changes and no evaluation run is bought. D76 amends rule 3; if the owner has not confirmed it, ask before starting.

THE INTERFACE, src/lib/ai/providers/types.ts. ModelProvider: id; inspectRequest (refuses a body it may not send); capabilities(model); schemaFor(zod); countBound(request); price(model); retention; classifyError; and the streamed call itself. src/lib/ai/providers/registry.ts holds PROVIDER_SEAMS, a closed list with one entry, `anthropic`: its file, the SDK package it may load and the hosts it may name. providerForRun(choice) is the only way to get one. It is ASYNC, though nothing awaits yet: 11.4 fetches the author's key for each call.
- Move src/lib/ai/client.ts to src/lib/ai/providers/anthropic.ts whole: clientForRun, inspectRequest, the permitted lists, jsonSchemaFor, classifySdkError. model-capabilities.ts and pricing.ts become that provider's tables. Grep for the old path and correct each living use: guards, eslint-rules, eslint.config.mjs, CLAUDE.md, docs/sub-processors.md, docs/carve-manifest.md. Leave dated implementation notes and research reports as they were written.
- src/lib/ai/call-structured.ts and server-tool-loop.ts speak to the interface. The usecase wrapper in src/app-layer/usecases/model-calls.ts is unchanged for its callers. A web-tools run asks the provider whether it has server tools; this one has.
- A run keeps the provider and the model it started with. Nothing falls back from one provider to another.
- TIER_DEFAULTS in src/lib/ai/tiers.ts becomes one map a provider.
Add no AI framework library.

RULE 3, REWORDED once D76 is confirmed, in docs/ROADMAP.md section 3 and in CLAUDE.md: "One file per provider loads that provider's SDK or speaks to its address. They live in `src/lib/ai/providers/` and nowhere else. Only `providerForRun` hands one out."
- The lint rule local/anthropic-client-single-seam and tests/guards/model-provider-host-single-seam.test.ts read PROVIDER_SEAMS: one file for each provider's SDK and hosts, every other file refused. tests/guards/model-calls-pass-the-ledger.test.ts allows providerForRun where it allowed clientForRun, and nowhere else.
- A provider in the list with no file, and a file in the folder with no entry, both fail.

THE CALL LOG. AiCallLog gains `provider`, TEXT with the default 'anthropic' and a CHECK of shape ^[a-z][a-z0-9-]{1,39}$. The default stays for one release, because the release before this one writes no provider while a roll is under way. AiCallRecord and safeCallRecord carry it. A later provider that costs nothing is priced by an explicit zero row; an unknown model is still priced at the dearest row.

MODEL NAMES. The pattern stands in four places: src/lib/ai/tiers.ts, three lines of src/env-schema.ts, the fallback in call-structured.ts and the CHECK AiCallLog_model_shape. Make one constant in src/lib/ai/model-id.ts (side-effect free, since env-schema.ts imports it) and widen it to the shapes other providers use: an optional `org/` before the name and an optional `:tag` after it, lower case, at most 100 characters, matched in linear time. The CHECK is replaced NOT VALID and validated in a migration of its own. A test compares the CHECK in the database with the constant.

THE RECORDS. 39 evaluation-record files name only `evals-run:<run id>`. Give `generator` two more members, `provider` and `models` (each tier the feature uses, with its model id), through one shared module, src/lib/evals/record-generator.ts, read by every grader: the packs, rephrase, compaction, question order, reconcile, research, sources, bible facts, continuity, stress test, gap hunt, draft reading and materials.
- BACKFILL, with no new spend. The records come from nine runs: 50264399240, 50268147308, 50269743473, 50271266828, 50276215184, 50282689228, 50299338151 (all 27 pack records), 50324910815 and 51005189083. For each: read the commit it ran on, confirm that .github/workflows/evals.yml at that commit sets no AI_MODEL_*, and take the tier defaults of src/lib/ai/tiers.ts at that commit. Put the table of run, commit and tiers in the pull request, so a reviewer can check it. If a run's commit can no longer be read, use the merge that landed the record and say so.
- THE GATE. A model record vouches only for the provider and model each of its tiers resolves to now. Another provider, or an AI_MODEL_* override to another model, refuses the feature with RECORD_FOR_ANOTHER_MODEL, exactly as a missing record does, and prints a start-up warning naming the feature. Say in the pull request that a deployment with an override loses its gated features until it has a record. A MODEL record with no provider is refused; a structural one names none and is judged as today. The verdicts kept in processSharedMap take the resolved provider and models into their key, or one outlives the setting it was made under.
- npm run packs:evaluate writes both members from the calls it made, never from a setting.
- Do not move the pins: promptContentHash, the packs' hashes and promptFrameHash stay byte-equal. Moving the frame would mean re-running every record.

THE SDK. Move @anthropic-ai/sdk from 1.11.0 to 1.25.0, exact, in a commit of its own. The report read in its notes that a stream silent for five minutes now ends, and that a new stop reason, `schema_enforcement_failed`, exists: check both in the package itself. Discard such an answer and count it as an invalid output, within today's one repair. Then bring the price and capability tables up to date from the provider's own pages: the one-hour cache-write price is missing, PRICES_READ_ON moves, and a model that requires retention is not ZDR_ELIGIBLE. The tiers' models do not change; a newer deep model is the owner's decision and needs a paid run.

LEFT FOR LATER: a local text model (19.4), the tool loop with a frame of its own (13.5), the key from the keychain (11.4).

TESTS, each failing when the behaviour regresses:
- every test of client, call-structured, server-tool-loop and the ledger passes, with only import paths changed;
- a planted second SDK load, and a planted provider host outside its file, each fail their guard;
- providerForRun refuses an id not in the list;
- a call writes its provider to AiCallLog; a row written with no provider reads as the default;
- the widened pattern takes `name:tag` and `org/name`, refuses a space, a quote, `..` and 101 characters, and equals the database's CHECK;
- each of the 39 records names a provider and a model for every tier its feature uses;
- with AI_MODEL_DEEP set to another model the stress test's gate refuses RECORD_FOR_ANOTHER_MODEL, and the fast features still mount;
- a structural record still mounts only where isTestServer (10.3) allows, or, if 10.3 has not landed, where packRecordModeOf does today;
- promptFrameHash and every record's prompt hash are unchanged by this change;
- a scripted `schema_enforcement_failed` turn is never shown as an answer, and its tokens are charged.
```

### 10.H Harden Phase 10

```text
Harden Phase 10. It adds no feature.

FROM THE SHARED HARDENING LIST. H12 and H13 apply in full, H10 and H14 in part. H1 to H9 have nothing to act on yet, except where an item below names them.
- H12: list every top-level folder and every code file extension git knows, and say which guard reads each. A Python, C# or PowerShell file at the root must be read by at least the model-host guard.
- H13: report the slowest and median time of each required check over the last 20 runs against its limit, and the count of green runs of the workflow named Local. It becomes required only by the owner's decision, after about 20 green runs.

THIS PHASE'S OWN ITEMS.
1. Two editions, one suite. Run the whole unit and integration suite once with INKQUISITOR_EDITION=local and the test lane on. Every failure is either a real assumption that production means hosted (fix it) or a test of a hosted feature (name it in a list with its reason). No test is skipped silently.
2. The sorting of NODE_ENV holds. A guard lists every module that reads it, with the reason. A new one fails until it is listed.
3. The four loopback traps, tried from outside: a production build in the local edition, on localhost, with each switch set in the environment, exits 1 and names the variable. The same four in the online edition behave as before 10.3.
4. A hosted deployment cannot be made local by accident: with INKQUISITOR_EDITION=local in its env file it exits at start, since its addresses are not http://localhost, and the launch checklist fails production-starts.
5. Records. Change one tier's default to another model on a branch: every GATED feature that uses the tier refuses, and no other does ("Ask me this differently" has a record but no gate, D17, and goes on). Put it back.
6. A roll and a rollback of 10.4: the release before it runs against the migrated database, writes a call record, and the new release reads it.
7. The guards widened in 10.1 still refuse what they refused: for each, plant its old bad case in src/ and its new one in desktop/.
8. The spike's branch is gone. Its result file says, for each FAIL and NOT_RUN, which later subphase takes it up, and those prompts say so too. Correct them if they do not.
9. Letters and accounts. Read the outcome words in docs/game/letters/README.md. If a letter has not gone out, say so to the owner at the top of the report. If one has been answered, check that the subphases it gates say what the answer allows.
10. The documents agree. docs/ROADMAP.md, docs/game/ROADMAP.md, docs/patterns/ROADMAP.md and CLAUDE.md state rules 3 and 9, D13, D44 and D65 in the same words wherever a decision has been answered, and none of them states a rule as changed whose decision is open.
11. No cost online: every route stays within its recorded budget, and an interview round sends the same number of statements as before.

Report what you could not verify.
```

## Open questions and risks of this phase

- **Q1 to Q4** are answered (2026-12-28). What is left of Q1 is its limit: the go-ahead ends at the first slice in Blender, so Phase 11 and every paid subphase is asked first.
- **Q10, Q11, Q12**: Unity's answer is the slowest thing in the plan and may be no. Phase 16 is written so that nothing else waits for it.
- **Q19**: a person and a deputy for security reports. It is a duty, not a preference, once a build is public.
- **Q23**: the machines for 10.2. Without a Mac or a Windows computer, half of this phase's proof is missing.
- **Two editions double the ways to be wrong.** The capability table is the defence. A module that asks "am I local?" by name is the first sign of rot.
- **A model override online** loses its gated features after 10.4. That is what D76 says, but an operator may meet it by surprise.
