# 2026-12-12 — Membership claims refresh (issue #12) and the restore bug

## Design

The proxy's workspace gate reads the JWT's `memberships[]` claim and nothing else. The claim was read at sign-in and
on an explicit session update only, so:

- **The restore bug.** Sign-in claims leave deleted workspaces out. Restoring a deleted workspace in a session started
  after the deletion navigated into `/w/<slug>` with a claim that did not list it: the gate sent the author back to
  `/no-workspace`, and only signing out and in again opened it. The E2E restored in the same session, whose claim still
  listed the workspace, so it never saw this.
- **Issue #12.** A workspace joined or restored on another device never reached a session's claim, and a removed
  membership stayed in it, until the next sign-in.

Three parts:

1. **Restore refreshes before it navigates.** `refreshSessionWorkspaces` (an explicit update: CSRF token, then `POST
   /api/auth/session`) moved from the collaboration API client to `src/lib/auth/session-refresh.ts`; the invitation
   redemption and `RestorableWorkspaces` (on `/no-workspace` and on Settings) both call it, then navigate.
2. **The claims expire.** `MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS` (5 min, `claims-age.ts`); the token carries
   `claimsReadAt`. `refreshMembershipClaims` (`membership-claims.ts`) re-reads on an update, or once stale.
3. **Something has to read the session route.** In the App Router a server read of the session (`auth()`) runs the
   `jwt` callback but never writes the cookie back — next-auth hands the RSC form a no-op `setCookie` — and the app
   mounts no `<SessionProvider>`. So a stale re-read is done ONLY on NextAuth's own route (`runWritingSessionCookie`
   around the handler, `passWritesSessionCookie()` in the callback; `claims-refresh.ts`), and `SessionClaimsKeeper`
   (in `WorkspaceAppShell`) reads that route on mount, on focus or visibility and once an age while a page is open,
   throttled to once an age per browser in `localStorage`. On `/no-workspace`, when the person holds a membership the
   workspace layout would admit (`holdsAdmittedWorkspace`: a live workspace, and a collaborator only while the plan
   includes collaborators — the layout's own `assertCollaboratorPlan`), it asks for an update at once, so "Home"
   reaches a workspace the claim merely had not caught up with. While the app is open the cookie's claims are at most about two ages old.

## Files

| File | Role |
| --- | --- |
| `src/lib/auth/claims-age.ts` | the age constant and `claimsAreStale` (leaf, client-safe) |
| `src/lib/auth/claims-refresh.ts` | the AsyncLocalStorage marking the passes that write the cookie (server only) |
| `src/lib/auth/membership-claims.ts` | `claimsReadAt` at sign-in; `refreshMembershipClaims` |
| `src/auth.ts`, `src/app/api/auth/[...nextauth]/route.ts` | the callback's refresh; the route runs NextAuth inside the marker |
| `src/lib/auth/session-refresh.ts` | `refreshSessionWorkspaces`, `keepSessionClaimsFresh`, one call at a time |
| `src/components/auth/SessionClaimsKeeper.tsx` | the browser's cadence; mounted in `WorkspaceAppShell` and on `/no-workspace` |
| `src/components/settings/RestorableWorkspaces.tsx`, `src/components/collaboration/InviteRedeem.tsx` | refresh, then navigate |

## Decisions

- **No re-read on a server read.** A stale claim re-read during `auth()` would be thrown away with the unwritten cookie,
  and, the cookie staying stale, repeated on every request after it. Nothing server-side reads the claims (the session
  callback exposes only id, email, name and image; `getWorkspaceCtx` asks the database), so nothing is lost.
- **The refresh keeps the sign-in rules and refuses by throwing.** Same read (`readMembershipClaims`: deleted workspaces
  out, capped at 50, `membershipsTruncated`). A user gone is `session_missing`; a `sessionVersion` above the token's
  (a revocation landing between `verifySession` and the read) is `session_version_bumped`. The refresh never adopts a
  stored version: an explicit update used to overwrite it.
- **A failed read fails open.** The claims and their read time stand and the next pass tries again, as `verifySession`
  lets a database blip through. An explicit update used to throw on a failed read, which signed the browser out.
- **Session-route calls are serialised in the page.** Each response rewrites the whole cookie, so a read that answers
  after a later update would put the older claims back.
- **The no-workspace update only for a workspace the layout would admit.** A person with none (all deleted) gets the
  ordinary throttled read, so a restore clicked at once never races a mount-time update; and a collaborator past a
  plan downgrade, whom the layout refuses, does not send an explicit update on every visit.
- **Clock skew.** A read time up to `CLAIMS_CLOCK_SKEW_TOLERANCE_SECONDS` (60 s) in the future is fresh, so a web
  process whose clock is a little behind the one that stamped the token does not re-read on every session-route pass;
  further ahead is stale (a clock moved back).
- **Inflect-compliance gates its re-read on the session row's `lastActiveAt` touch.** Here the session route is the
  only pass whose result persists, so the gate is the route itself; the row touch would let a server read spend the
  one read of the interval and leave the cookie stale.

## Limits

- **The cross-tab race.** Session-route calls are serialised within one page only. A plain read from another tab that
  left with the old cookie can answer after this tab's explicit update and rewrite the cookie with the older claims
  (each response sets the whole cookie). It heals on the next update or the next stale read, at most an age later; the
  database check in the layout and `getWorkspaceCtx` is unaffected.
- **Non-browser clients.** Nothing runs `SessionClaimsKeeper` for a client that is not a page of the app, so a removed
  member's JWT keeps the slug until it expires. The proxy's pre-filter then passes the slug and `getWorkspaceCtx`
  refuses it (404): the database stays the authority, as it was before #12.
