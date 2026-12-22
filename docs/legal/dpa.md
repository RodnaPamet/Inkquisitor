# Data processing agreement (DRAFT)

> **DRAFT — pending legal review. Not in force, not published, and not offered to anyone.** Written in 7.H-a (roadmap
> 7.H item 6) as the brief counsel starts from. Every passage marked **[COUNSEL]** is a question this draft does not
> answer; nothing here was invented to fill one. The facts it states are the product's as built, each with the file it
> is read from. The public privacy policy (`/privacy`, `messages/en.json` `legal.privacy`) and the public sub-processor
> list (`/sub-processors`, `src/lib/legal/sub-processors.ts`) are the documents authors see today; this draft must not
> contradict them, and where it seems to, that is a question for counsel, not a correction.

## 1. The parties

- **The processor**: Inflect EOOD (Инфлект ЕООД), a single-member limited liability company registered in Bulgaria,
  UIC 208694564, VAT BG208694564, Tsacho Shishkov St. 52, Ent. A, Fl. 6, Apt. 15, Lovech 5500, Bulgaria, operating
  Inkquisitor at prosveta.club. Contact for this agreement: privacy@prosveta.club. (Source: `OPERATOR` in
  `src/lib/legal/operator.ts`; that constant is the one statement of these facts, and this section must follow it.)
- **The controller**: the author (or the organisation an author writes for) who holds a workspace, as to the personal
  data in the content they put into it.

**[COUNSEL] The two roles.** The privacy policy names Inflect EOOD as the CONTROLLER of an author's own account data
(sign-in, sessions, billing, the activity log, emails). This agreement covers the other role: the personal data of
OTHER people that an author puts into their writing (a memoir's family, a real person in a non-fiction book, a
collaborator they invite, a source they upload). Counsel to confirm (a) that this split is right, (b) whether the
author is a controller at all where they write for purely personal or household purposes (Art. 2(2)(c) GDPR), and
(c) whether one document should carry both roles or this agreement should be an annex to the Terms.

## 2. Subject matter, duration, nature and purpose (Art. 28(3))

- **Subject matter**: hosting, storing and processing the content of a workspace so that Inkquisitor's features work
  on it: the book bible, interview answers, the manuscript, notes, uploaded sources, research briefs and findings,
  submission materials, comments, share links and the author bio.
- **Duration**: while the workspace exists, then until it is purged (section 8).
- **Nature**: storage (encrypted at rest under a key of the workspace's own), search, export, and sending the parts a
  feature needs to the model provider as data to read (section 6).
- **Purpose**: providing the Inkquisitor service to the controller, and nothing else. No content is used to train a
  model, sold, shown to advertisers or used for analytics (privacy policy, "Your writing and AI").

**[COUNSEL]** The categories of data subjects and of personal data are whatever the author writes about; the product
neither asks for nor detects them. Counsel to say how the agreement should describe categories the processor cannot
know, and whether special-category data (Art. 9) in a memoir needs its own clause.

## 3. Instructions

The processor processes the content only on the controller's documented instructions, which are the controller's own
use of the product: every model call is made by a feature the author or a collaborator they invited starts, or by the
automatic checks the product describes (the nightly continuity check and draft reading, fact extraction from saved
entries), each documented in `docs/sub-processors.md`.

**[COUNSEL]** Whether the automatic checks are "instructions" by the act of saving, or need an explicit setting; and
the wording of the processor's duty to say when it thinks an instruction infringes the GDPR (Art. 28(3) last
sub-paragraph).

## 4. Confidentiality

The operator is one company and today one person. Nobody else has access to the service's data.

**[COUNSEL]** The clause for persons authorised to process (Art. 28(3)(b)) once anyone else does.

## 5. Security (Art. 32)

What is built, each with its source:

- Author text is encrypted at rest field by field under a per-workspace data key, wrapped under a master key
  (`src/lib/security/encrypted-fields.ts`, `src/lib/security/encryption.ts`).
- Each workspace's rows are isolated by PostgreSQL row-level security that the database enforces
  (`docs/rls-workspace-isolation.md`).
- No author text is written to logs, traces, error reports, audit details, job payloads or the model-call record
  (`tests/integration/privacy-sinks.test.ts`).
- Sign-in is through Google, Microsoft or Apple only; no password is held; sessions are recorded and can be ended
  (`src/auth.ts`).
- Uploaded sources are virus-scanned and are not stored as files: only their text, as encrypted chunks
  (`src/lib/sources/`, `src/app-layer/usecases/source-library.ts`). Export covers and built export files ARE stored
  as files, each sealed under a key of its own (AES-256-GCM, the key in an encrypted column; `src/lib/export/file-seal.ts`)
  and virus-scanned before it is offered.
- Every request is carried over an encrypted connection (Cloudflare's network on the current host; `docs/deployment.md`).
- **Backups are OFF** on the current host (`BACKUPS_IN_SERVICE = false`, `src/lib/legal/backups.ts`; D47). While
  that is so, the database is copied into the pre-migration dumps on the same machine: always age-encrypted, the newest
  `PRE_MIGRATION_DUMPS_KEPT` (3) kept, every one older than `PRE_MIGRATION_DUMP_MAX_AGE_DAYS` (35) days deleted at the
  next update (`deploy/vm-apply/remote.sh`).

**[COUNSEL]** Whether a list of measures belongs in the agreement or in an annex the operator may update; the
external penetration test (7.H item 1) is not yet done.

## 6. Sub-processors (Art. 28(2) and (4))

The current list is the public one, `/sub-processors`, generated from `SUB_PROCESSORS` in
`src/lib/legal/sub-processors.ts` (block in `docs/sub-processors.md`). Of them, these receive content an author wrote:

| Sub-processor | What of the content | Where |
| --- | --- | --- |
| Anthropic, PBC | the parts of the writing a feature needs, as data to read; never used to train; for research, the search queries and page addresses written from the author's brief (no manuscript or bible text), searched with a search provider Anthropic engages under its own terms | United States |
| Cloudflare, Inc. | every request and answer in transit | Cloudflare's network, nearest the visitor |
| The email delivery provider | at most one bible entry's name, in the optional reminder | **not yet chosen** |

The others (Stripe, the sign-in providers, Sentry, Upstash, tldraw) receive no writing. The research agent's web searches
run through Anthropic; the search provider Anthropic uses is not listed as a party of its own (owner decision
2026-12-12), and the public list links Anthropic's terms. **[COUNSEL]**: whether that is enough for Art. 28(2) and (4).

**[COUNSEL]** (a) General or specific written authorisation, and the notice period for a new sub-processor (and how it
is given: the list page, email). (b) The flow-down terms with each sub-processor: which provider agreements the operator
has accepted is not recorded in this repository, and the agreement cannot be finished without that list.
Zero-data-retention with Anthropic is a launch gate not yet met (D5: during the closed beta the provider's standard
retention may apply, and the privacy page states which mode is configured). (c) The two
providers not yet chosen or confirmed must be settled before this agreement can list them.

## 7. International transfers

Anthropic, Cloudflare, Sentry, and the sign-in providers are in or process data in the United States
(`legal.subProcessors.parties.*.where`). The privacy policy relies on an adequacy decision (the EU–US Data Privacy
Framework where the recipient is certified) or the European Commission's standard contractual clauses.

**[COUNSEL]** Which mechanism applies to each recipient (verify each certification), whether module 3 (processor to
processor) SCCs are needed, and the transfer impact assessment.

## 8. Deletion and return at the end (Art. 28(3)(g))

- **Return**: an OWNER can download the whole workspace at any time, as one AES-256 encrypted archive
  (Settings → Your data; `src/app-layer/usecases/workspace-export.ts`, `docs/your-data.md`).
- **Deletion**: a workspace deleted by its OWNER can be restored for `WORKSPACE_RESTORE_DAYS` (30) days
  (`src/lib/workspace/workspace-retention.ts`), then the daily `workspace-purge` job deletes every row, every stored
  file, its queued jobs and its activity log, keeping only a record that a workspace with that internal id was
  purged on that date (`PurgedWorkspace`). A deleted book, scene, chapter or part is restorable for 30 days, then
  purged.
- **Backups**: none while backups are off. Once on, each backup is kept at most `BACKUP_RETENTION_DAYS` (35) days
  (`src/lib/legal/backups.ts`), so deleted content leaves every backup within 35 days. While they are off, deleted
  content leaves every pre-migration dump once three more updates have been made, or at the first update more than
  35 days later, whichever comes first (`PRE_MIGRATION_DUMPS_KEPT`, `PRE_MIGRATION_DUMP_MAX_AGE_DAYS`).

**[COUNSEL]** Whether the 30-day restore window is compatible with an instruction to delete "without undue delay", and
whether the controller should be able to ask for an immediate purge.

## 9. Assistance (Art. 28(3)(e), (f))

Data subjects' rights over content an author wrote are exercised by the author in the product (edit, delete, export).
Requests that reach the processor go to privacy@prosveta.club.

**[COUNSEL]** The assistance clause with Arts. 32–36 (security, breach notification, DPIA, prior consultation), and
whether assistance is charged.

## 10. Breach notification (Art. 33(2))

The operator's incident procedure is `docs/operations/incident-response.md`.

**[COUNSEL]** The notification deadline to the controller ("without undue delay" and a stated maximum), what the notice
carries, and how a controller is reached (the workspace OWNER's sign-in address is the only contact the product holds).

## 11. Audits (Art. 28(3)(h))

**[COUNSEL]** How the processor makes information available and allows audits, proportionate to a one-person operator
(for example: this document's evidence files, the penetration test report once done, a questionnaire).

## 12. Liability, law and jurisdiction

**[COUNSEL]** Entirely: liability cap, governing law (presumably Bulgarian), courts, order of precedence with the
Terms.
