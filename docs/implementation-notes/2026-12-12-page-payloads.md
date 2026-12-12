# 2026-12-12 — Page payloads: each client tree's own messages, and bare entry redirects (#120, #121)

## Design

**Messages (#120).** The root layout handed `NextIntlClientProvider` the whole of `messages/en.json`. React
serialises a client provider's props into the RSC payload, so every page — and every redirect, below — carried
the catalogue (about 260 KB) whether or not its client components read a word of it.

Now the root provider is given `messages={{}}` and each segment wraps what it renders in
`<ClientMessages namespaces={[…]}>` (`src/lib/i18n/client-messages.tsx`, a server component). It picks those
paths out of `getMessages()` (`pickMessages`) and hands them to `MergeMessages` (`merge-messages.tsx`, a client
component), which deep-merges them over what an enclosing layout already passed (`mergeMessages`). The merge is
needed because a nested next-intl provider replaces its parent's messages rather than adding to them. Server
components keep the full catalogue: `getTranslations` reads it on the server and nothing of it is serialised.

The lists are not chosen by hand. `tests/helpers/client-namespaces.ts` walks each segment file's import graph
(`tests/helpers/client-import-graph.ts`'s walk, which flips to the client side at `'use client'`). It reads every
`useTranslations('…')` / `useMessages()` bound from next-intl or use-intl, aliases included. A template-literal
namespace counts up to its last static dot. The paths are then reduced to the shortest covering set. A segment
must declare exactly the paths its client tree reads that no enclosing layout already passes. It must declare no
more, so a list cannot rot into "everything". A read the walk cannot analyse fails rather than being skipped.

Sonner's `toast.custom(…)` content renders under the root `<Toaster>`, not under the page that called it, so
those modules count towards the root layout's list.

**Entry redirects (#121).** A signed-in viewer's `/`, `/login`, `/signup` and `/w/<slug>` redirected from
inside a page render. Next answers a `redirect()` thrown during render with an error shell whose body inlines
the main render's flight data. Each 307 therefore carried about 220 KB (the layout shell plus the catalogue),
which is what DAST's Big Redirect Detected (10044) kept seeing.

Now the proxy recognises those four GETs (`entryTargetOf`: exact paths, GET or HEAD, document requests only). For a
session-token holder it rewrites them to `/api/entry`, a public route handler that answers a bare 307 with an
empty body and `Cache-Control: private, no-store`. The target travels in a request header the proxy sets
(`x-inkquisitor-entry`) and strips from every client request. It does not travel in the rewrite's query string,
because a route handler reached by a rewrite sees the ORIGINAL URL (measured: the query was lost and `/`
answered `Location: /`).

The handler asks the same usecases the pages ask (`entry-redirect.ts`: `homePathFor`, `workspaceHomePath`,
`loginPathFor`), behind the same database checks (`admitWorkspacePage` is `getWorkspacePageCtx`'s admission
without the redirect). So the proxy decides nothing about authority. A JWT the database no longer honours (a
revoked session, or a workspace the viewer has left) gets no path. The handler then sends the browser back to
the page it asked for with a marker in the query (`?entry=page`), and that page renders as before. The proxy
never rewrites a marked request, so there is no loop. The marker was first a 30-second cookie; review found that
a client that stores no cookie (curl with a fixed `-b`, ZAP replaying one Cookie header after a mid-scan
revocation) looped 307 → page → 307 for ever, so it moved into the URL, which every client sends back. A read
that fails (the database down) is answered the same way, so a document request gets the page, which renders or
fails as it did before, rather than the route's JSON 500. The route does not clear the session cookie: next-auth
returns no session for an outage inside the `jwt` callback as well as for a revocation, and clearing it would sign
a person out during an outage. The pages keep their
own `redirect()` as the backstop for RSC navigations and anything the proxy does not see. `/w/<slug>` is
rewritten only after the workspace gate has passed, so a signed-out request or a non-member still gets the
gate's redirect.

## Files

| File | Role |
|---|---|
| `src/lib/i18n/{pick-messages.ts,merge-messages.tsx,client-messages.tsx}` | Pick, merge and provide a segment's catalogue paths |
| `src/app/layout.tsx` | Root provider with `{}`; the root's own `commandPalette`, `common`, `shortcuts` |
| `src/app/**/{page,layout}.tsx` | Every segment whose client tree reads messages wraps its render in `<ClientMessages>` with its derived list |
| `src/lib/bible/{book-areas.ts,book-area-labels.ts}`, `BookBoard.tsx` | The board's links named by each page's title, read on the server |
| `src/lib/text/html-lines.ts` | `htmlToLines` and friends, moved out of `'use client'` `VersionDiff.tsx` |
| `src/lib/auth/entry-redirect.ts` | Pure, proxy-safe: which requests are entry redirects, the header, the `?entry=page` marker |
| `src/proxy.ts` | The rewrite to `/api/entry`; the header stripped from client requests; the marker |
| `src/app/api/entry/route.ts` | The bare 307 (public route class) |
| `src/app-layer/usecases/entry-redirect.ts`, `src/app-layer/context.ts` | The redirect targets; `admitWorkspacePage` |
| `tests/helpers/client-namespaces.ts`, `tests/guards/client-message-namespaces.test.ts` | The derived namespace rule |
| `tests/unit/auth/proxy-entry-redirect.test.ts`, `tests/unit/i18n/pick-messages.test.ts` | The proxy's rewrite rules; the pick and merge |
| `tests/e2e/page-payloads.spec.ts` | Redirect bodies, the stale-session fallback, the books page's size |
| `.zap/rules.tsv`, `docs/operations/dast.md` | 10044 removed from the allowlist |

## Decisions

- **The same sizes, measured.** These are a production build on loopback, HTML bytes / gzip:

  | Page | Before | After |
  |---|---|---|
  | `/login` (signed out) | 233,282 / 67,505 | 24,539 / 6,989 |
  | signed-in `/`, `/login`, `/signup`, `/w/<slug>` (307) | 221,501–223,924 / ~65,400 | 0 / 22 |
  | welcome | 261,959 / 72,004 | 57,045 / 12,548 |
  | books list | 253,145 / 71,015 | 64,326 / 16,680 |
  | book board | 323,689 / 76,407 | 146,198 / 25,541 |
  | manuscript | 249,036 / 70,536 | 56,691 / 14,661 |

  First-load JS is down on 44 of 46 routes against main's own build (up to 5.4 KB gzipped); the other two are
  +153 B (`/share`) and +2 B (`/no-workspace`), the merge component.
- **The bundle budget file was not re-recorded.** Against main's own build, re-recording would lower 30 budgets
  and raise none. But main's routes have grown since the file was last recorded (7.4), so against the committed
  file 40 budgets would rise. Main's own build would record 45 rises. That growth is not this change's to sign
  off, and every route is inside the committed budgets. Re-record it in its own change.
- **A guard that requires equality, not a subset.** "At least what it reads" would pass a page declaring
  everything, which is the defect this fixes. An exact list makes a component that stops reading a namespace
  fail too. That is the cheap moment to drop the namespace.
- **The board's page titles are props.** The board read `title` from seven page namespaces (about 60 KB). The
  server page reads them (`bookAreaLabels`) from the same keys, so the catalogue keeps one source for each title.
- **Why the proxy does not decide the redirect.** It could read the JWT's memberships. But the authority is the
  database (a revoked session, a removed membership, a collaborator past a downgrade), and the welcome
  decision is a database read. So the proxy only chooses the cheaper response path. A refusal falls back to
  rendering the page.
- **"Document request" is read from `Sec-Fetch-Dest`, not from `rsc`.** Next strips the `rsc` header and the
  `_rsc` parameter from the request before the proxy runs. So the first version, which skipped requests with an
  `rsc` header, rewrote the sign-up's router fetch of `/`. The fetch followed the bare 307, and the browser moved
  it to an https address the server does not answer. The full-suite E2E run caught this: the story map's
  same-origin check. `isDocumentRequest` now refuses anything carrying a router header Next leaves in place
  (`Next-Url`) or a `Sec-Fetch-Dest` other than `document`. A client that sends neither (curl, a scanner) is
  treated like an address bar.
- **`htmlToLines` moved, as hygiene.** `snapshot-text.ts` (a server module; `field-coercion.ts` reaches it for
  `escapeHtml` only) imported it from the `'use client'` `VersionDiff.tsx`. No call broke, but the import put a
  client module in server graphs, and the namespace walk followed it (it made redirect-only pages "need"
  `approval`).
- **What still redirects in a render.** These still carry a (now small) shell:
  - a collaborator's `/w/<slug>/welcome`;
  - `interviews/new` with unusable parameters;
  - a signed-out `/signout`;
  - the layouts' refusals.

  The scan's author reaches none of them by a link. If one fires 10044, it is to be fixed the same way.
