# Records of processing activities (Art. 30 GDPR) — DRAFT

> **DRAFT — pending legal review.** Written in 7.H-a (roadmap 7.H item 6) from the product as built. Each lawful basis
> below is the one the public privacy policy states today (`messages/en.json` `legal.privacy.sections.purposes`), and
> each is marked **[COUNSEL]** to be confirmed; nothing was invented to fill a gap. Retention figures cite the constant
> that sets them, so a change to the constant is a change to this record. Not published on the help site.

## Controller

Inflect EOOD (Инфлект ЕООД), UIC 208694564, VAT BG208694564, Tsacho Shishkov St. 52, Ent. A, Fl. 6, Apt. 15, Lovech
5500, Bulgaria. Contact: privacy@prosveta.club (`OPERATOR`, `src/lib/legal/operator.ts`).

**[COUNSEL]** Whether a data protection officer is required (Art. 37) and whether an EU representative question arises
(it should not: the controller is established in the EU). For the content of a workspace the operator is a PROCESSOR
for the author (`docs/legal/dpa.md`); Art. 30(2) then asks for a separate, shorter record of that role, which is
section B.

## A. Processing as controller

Every recipient named here is a row of the public sub-processor list (`src/lib/legal/sub-processors.ts`, rendered at
`/sub-processors`). "Deleted with the workspace" means by the `workspace-purge` job after the
`WORKSPACE_RESTORE_DAYS` (30) day restore window (`src/lib/workspace/workspace-retention.ts`). Backups: OFF on the
current host (`BACKUPS_IN_SERVICE = false`, `src/lib/legal/backups.ts`); once on, every category below is also held in
backups for at most `BACKUP_RETENTION_DAYS` (35) days. While they are off, every category below is also held in the
pre-migration dumps on the same machine (owner decision 2026-12-22; `deploy/vm-apply/remote.sh`): one taken before
each software update, always age-encrypted; each update first deletes every dump older than
`PRE_MIGRATION_DUMP_MAX_AGE_DAYS` (35) days and then keeps only the newest `PRE_MIGRATION_DUMPS_KEPT` (3), so a dump
outlives 35 days only until the next update (privacy policy, retention i11). **[COUNSEL]**: whether an age bound that
is enforced only at the next update is enough, or the dumps need a schedule of their own.

| # | Activity | Data subjects | Personal data | Purpose | Lawful basis (privacy policy) | Recipients | Retention (and its source) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | Accounts and sign-in | authors, collaborators | email address the provider vouches for, name, picture address, the provider's subject id (`User`, `Account`) | the account the service runs for | contract, Art. 6(1)(b) [COUNSEL] | Google, Microsoft, Apple (the one the person chooses); Cloudflare in transit | until the account is deleted. When the person asked for it (`User.deletionRequestedAt`): once it holds no membership, by the purge of its last workspace or, when its last membership ends otherwise (the person removed from it), normally by the next daily `data-retention` job (#79); accepting an invitation delays it and does not cancel it (owner decision 2026-12-12) |
| A2 | Sessions | signed-in people | network address, browser description, last-used time (`UserSession`) | security; letting a person see and end sessions | legitimate interest, Art. 6(1)(f) [COUNSEL] | none beyond hosting | while the session lasts, then `ENDED_SESSION_RETENTION_DAYS` (90) days after it was revoked or expired, deleted by the daily `data-retention` job (`src/lib/data-retention.ts`; owner decision 2026-12-12, #115); all with the account (privacy policy, retention i7). **[COUNSEL]**: confirm the period |
| A3 | Sign-up throttling (7.H-a) | anyone creating an account | the client network address (IPv6 shortened to its /64), as a rate-limit key, no account linked | stopping mass account creation | legitimate interest, Art. 6(1)(f) [COUNSEL] | Upstash when the operator turns it on, else the service's own Redis | one hour (`SIGN_UP_LIMIT.windowMs`, `src/lib/security/sign-up-rate-limit.ts`); the key expires with its window |
| A4 | Other rate limiting | every visitor | the shortened network address as a key | protecting the service | legitimate interest, Art. 6(1)(f) [COUNSEL] | Upstash when turned on | the length of each limit's window (seconds to an hour; `src/lib/security/rate-limit.ts`) |
| A5 | Activity log | members of a workspace | account id, action and entity codes, ids, request id (`AuditLog`); never author text or an email | security and accountability | legitimate interest, Art. 6(1)(f) [COUNSEL] | none | deleted with the workspace (D36 addendum A); kept for the workspace's life otherwise. **[COUNSEL]**: no shorter period is set |
| A6 | Record of AI model calls | authors | workspace and book ids, feature, tier, tokens, cost, outcome codes (`AiCallLog`); never text | cost control and the monthly ceiling | legitimate interest, Art. 6(1)(f) [COUNSEL] | none | `AI_CALL_LOG_RETENTION_DAYS`, default 400 days, floor 365 (`src/lib/ai/call-log-retention.ts`, enforced by trigger) |
| A7 | Billing | workspace OWNERs who subscribe | plan, status, the Stripe customer and subscription ids, period end (`BillingAccount`); Stripe event ids (`StripeEvent`); card and billing details only at Stripe | taking payment; accounting | contract, Art. 6(1)(b); legal obligation, Art. 6(1)(c) for accounting records [COUNSEL] | Stripe Payments Europe (Ireland; United States) | `BillingAccount` with the workspace; the Stripe customer is deleted at Stripe when the workspace is purged (`StripeCustomerCleanup`). **[COUNSEL]**: the accounting retention Bulgarian law requires, and that Stripe keeps its own records; `StripeEvent` ids are deleted `STRIPE_EVENT_RETENTION_DAYS` (90) days after processing (`src/lib/data-retention.ts`; owner decision 2026-12-12, #123) |
| A8 | Emails | account holders, invited people | email address, the email (`LifecycleEmail` ledger, one row a person, workspace, category and period: category, period, status and reason; it records each reminder and weekly note claimed for sending, and also, for a person who chose the weekly note, each week found to hold none of their activity, as a row marked SKIPPED, NO_ACTIVITY, for which no email is sent; `EmailPreference`) | the welcome email and invitations (service); the reminder and weekly progress (opt-in) | contract, Art. 6(1)(b), and consent, Art. 6(1)(a) for the optional emails [COUNSEL] | the email delivery provider (**not yet chosen**) | ledger rows with the workspace; preferences with the account |
| A9 | Collaboration | invited people | the invited address, the collaborator kind, the books shared (`WorkspaceInvite`, `MembershipBookGrant`); share links hold no personal data beyond who made them | the collaboration the OWNER sets up | contract, Art. 6(1)(b) [COUNSEL] | the email provider (the invitation) | an invitation until it is used, revoked or expires (at most `INVITE_TTL_DAYS_MAX`, 14 days), then its row, with the address, `ENDED_INVITE_RETENTION_DAYS` (30) days more; a share link at most `SHARE_LINK_TTL_DAYS_MAX` (30) days of use, then its row `ENDED_SHARE_LINK_RETENTION_DAYS` (30) days more; both deleted by the daily `data-retention` job (`src/lib/data-retention.ts`; owner decision 2026-12-12, #123), and with the workspace in any case (privacy policy, retention i8). **[COUNSEL]**: confirm the periods |
| A10 | Presence | members viewing a book | membership id and the page's subject id, in Redis | showing who else is here | legitimate interest, Art. 6(1)(f) [COUNSEL] | none | `PRESENCE_TTL_MS` (45 seconds; `src/lib/collaboration/vocabulary.ts`) |
| A11 | Error reports | anyone whose request errs | ids, codes, stack locations, no query strings or author text | keeping the service working | legitimate interest, Art. 6(1)(f) [COUNSEL] | Sentry, when the operator turns it on (United States) | Sentry's own retention. **[COUNSEL]**: confirm and state it |
| A12 | Network transit | every visitor | network address and every request in transit | carrying requests to the service | legitimate interest, Art. 6(1)(f) [COUNSEL] | Cloudflare (worldwide network) | Cloudflare's own retention. **[COUNSEL]**: confirm and state it |
| A13 | Deleted-workspace record | none (an internal id) | the purged workspace's id and date (`PurgedWorkspace`) | proving a purge happened | legal obligation / legitimate interest [COUNSEL] | none | kept, by owner decision (2026-12-12, #123): an id and a date, no personal data about anyone. **[COUNSEL]**: confirm |

## B. Processing as processor, for authors (Art. 30(2))

| Item | Record |
| --- | --- |
| Controllers | each workspace's author (or the organisation they write for); contact: the workspace OWNER's sign-in address |
| Categories of processing | storage (encrypted per workspace), search, export, and sending the parts a feature needs to the model provider as data to read (`docs/sub-processors.md`) |
| Personal data | whatever third-party personal data an author writes into the bible, interview answers, manuscript, notes, uploaded sources, research, materials, comments or the bio; not known to the processor |
| Sub-processors | Anthropic (the writing a feature needs; United States), Cloudflare (all of it in transit), the email provider (one entry name, in the optional reminder; **not yet chosen**), research web searches run through Anthropic, whose own search provider is not listed separately (owner decision 2026-12-12; the public list links Anthropic's terms) |
| Transfers | the United States (Anthropic, Cloudflare): an adequacy decision where the recipient is certified, or the Commission's standard contractual clauses (privacy policy, "Transfers"). **[COUNSEL]**: verify per recipient |
| Retention | while the workspace holds it; a deleted book, scene, chapter or part 30 days (`BOOK_RESTORE_DAYS`, `SCENE_RESTORE_DAYS`); a workspace 30 days after its deletion (`WORKSPACE_RESTORE_DAYS`); a built export file `EXPORT_RETENTION_DAYS` (30) days; the recorded version an export was built from `EXPORT_SNAPSHOT_RETENTION_DAYS` (365) days after its last use (`src/lib/export/options.ts`); at the model provider, per its terms and the configured retention mode (D5; zero retention is a launch gate) |
| Security measures | `docs/legal/dpa.md`, section 5 |

## Open items for counsel

1. Every lawful basis above (taken from the privacy policy, not decided here).
2. The two-role split (controller for accounts, processor for content) and the household exemption.
3. Retention: the activity log (A5) has no end set; the periods the owner set on 2026-12-12 for ended sessions (A2),
   Stripe event ids (A7), ended invitations and share links (A9) and the kept purged-workspace record (A13) are to be
   confirmed; and whether the search provider Anthropic uses must be listed as a sub-processor of its own (B).
4. Accounting retention (A7) and the third parties' own retention (A11, A12).
5. The email delivery provider, not yet chosen (A8).
