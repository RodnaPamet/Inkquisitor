# Trademark review: craft-framework names

The roadmap's 6.H item 5 and hazard 3, as decided in D41 (2026-12-04). The automated half runs in CI now; counsel's
sign-off is a Phase 7 launch gate (7.H item 12): the launch checklist fails until it is recorded below.

This file is the brief for counsel and the record of their answer. It is internal and is never published on the help
site.

## What the product does today

Inkquisitor interviews an author about their book. Its questions, bible templates, readiness checklist and help pages
use neutral craft words of our own ("what does the character want", "turning point", "the plot beats"). Structure
ideas are free to use; a published framework's name, beat labels and worksheets are its author's, and some may be
trademarks.

A test, `tests/unit/framework-names.test.ts`, scans everything the product shows or asks with and fails the build when
it finds one of the names below, case-insensitively and in its common variants (spacing, hyphens, apostrophes,
possessives, accents). The list, and why each name is on it, lives in `tests/helpers/banned-framework-terms.ts`. What is
scanned:

- every interview and craft pack (its guidance, evaluation cases and persona situations);
- every bible template (field labels, help, options);
- the readiness model: its items, their wording and the genre word ranges' labels and notes;
- the materials' interview questions;
- the whole message catalogue (`messages/en.json`, every string a page shows);
- the published help site (`docs/user/`).

The evaluation judge, which grades model-worded questions in the Evals workflow only, fails a question that names one
of the same frameworks.

## The names refused

| Name | Why it is listed |
|---|---|
| Save the Cat | Blake Snyder's screenwriting method and its beat sheet, sold as books, software and courses under the name. |
| Hero's Journey (and "monomyth") | Joseph Campbell's monomyth as Christopher Vogler adapted it; the name of books and courses with their own stage labels. |
| Snowflake Method | Randy Ingermanson's novel-planning method, sold as books and software under the name. |
| Story Grid | Shawn Coyne's editing method, and the name of his company and its courses. |
| Seven-Point Story Structure | Dan Wells's plotting method, taught under the name. |
| Dan Harmon's Story Circle | Dan Harmon's eight-step structure, known by his name and as the story circle. |
| Freytag's Pyramid | Gustav Freytag's five-part analysis of drama, taught under his name with its own labels. |
| Fichtean Curve | John Gardner's named shape (after Fichte), taught under the name with its own labels. |
| Dramatica | A story theory sold as commercial software under the name; named in roadmap hazard 3. |

Not listed, by judgement: **Kishōtenketsu** (a four-part form of East Asian narrative, a genre term with no author or
brand, like "three-act structure"), and craft words in general use ("inciting incident", "midpoint", "climax").

None of the trademark statuses above has been verified; that is counsel's question.

## Questions for counsel

1. Is any name above a registered or unregistered trademark in the markets we launch in (UK, EU, US), and does any of
   them need more than "do not use the name in the product"?
2. Should any name be added, or removed (for example a name now generic)? Is Kishōtenketsu right to leave off?
3. Are any of our neutral labels close enough to a framework's own beat labels or worksheet wording to be a problem,
   even without its name? The owner supplies the current pack and template wording as an export.
4. May the product answer an author who names a framework themselves (an author writes "my Save the Cat beats" in an
   answer)? Today the author's own text is stored and shown back to them as written, and the product's wording never
   names one.
5. Anything for the terms of service or the help site.

## Sign-off

The launch checklist (`npm run launch:check`, gate `trademark-review`) reads the last row of this table AS COMMITTED
(at HEAD, never an uncommitted edit): counsel's name (never an email address), the date (`YYYY-MM-DD`), the commit
reviewed (a git hash), the changes asked for (`none` when none) and, when changes were asked, the pull request that
made them (an https URL). The commit must be in the history of what ships, and nothing counsel reviewed (the
framework-name list and its scan, the packs, bible templates, readiness model, materials vocabulary, sample book,
the questions code words, message catalogue and help site) may change after it: a later change means the sign-off no longer covers what ships,
and counsel reviews again. Keep the column order.

| Counsel | Date | Commit reviewed | Changes asked for | Done (pull request) |
|---|---|---|---|---|
| | | | | |
