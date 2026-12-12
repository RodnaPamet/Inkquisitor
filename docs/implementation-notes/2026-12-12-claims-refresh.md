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
   throttled to once an age per browser in `localStorage`. On `/no-workspace`, when the database lists a live
   workspace for the person, it asks for an update at once, so "Home" reaches a workspace the claim merely had not
   caught up with. While the app is open the cookie's claims are at most about two ages old.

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
- **The no-workspace update only when the database lists a workspace.** A person with none (all deleted) gets the
  ordinary throttled read, so a restore clicked at once never races a mount-time update.
- **Inflect-compliance gates its re-read on the session row's `lastActiveAt` touch.** Here the session route is the
  only pass whose result persists, so the gate is the route itself; the row touch would let a server read spend the
  one read of the interval and leave the cookie stale.
