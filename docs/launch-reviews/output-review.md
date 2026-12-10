# Output review: a literary agent and a self-published author

The roadmap's 6.H item 3, deferred by decision D41 (2026-12-04) to an owner-run review before public launch. It is a
Phase 7 launch gate (7.H item 11): the launch checklist fails until the findings below are recorded and every change
asked for is fixed or answered.

This file is the brief the owner sends each reviewer, then the record of what they said. It is internal and is never
published on the help site.

## Who

- **A working literary agent** who reads submissions: manuscripts in standard manuscript format, query letters and
  synopses.
- **A self-published author** who has published at least one book through a store (Amazon KDP, Apple Books, Kobo,
  Google Play Books or Draft2Digital), ideally in both ebook and print.

Each reviews on their own, in their own time. Neither needs an account: the owner prepares the files.

## What the owner prepares

From one finished sample book in a staging workspace (never an author's book), at the commit under review:

1. **Manuscript (DOCX)** in each of the three fonts (Times New Roman, Courier New, Garamond).
2. **EPUB**, with a cover, and its EPUBCheck report from the Exports page.
3. **Print interior (PDF)** at 5 × 8 in and 6 × 9 in, in both book fonts.
4. **Manuscript (Markdown)**.
5. The **Readiness** page for the book at each publishing path (traditional, self-publishing), as screenshots or a
   screen share, with the help page `docs/user/readiness.md`.
6. The **Materials** page: the logline, synopsis, query letter (and one agent's version), blurb, comparable titles,
   store description, keywords, and the author bio, with the help page `docs/user/materials.md`.

Write down the commit, the date and the sample book used.

## The questions

For the agent:

- Would you read past the first page of this manuscript file for any reason of format? What would you change in the
  title page, the running header, the spacing, the scene breaks or the chapter openings?
- Do the query letter and the synopsis have the shape you expect to receive? What is missing or in the wrong place?
- On the **traditional** readiness checklist: which item would you add, drop or reword? Is any item one an agent would
  never care about, or one that could mislead an author into submitting too early?
- Is any word on the checklists or the materials page one you would not use with an author?

For the self-published author:

- Would this EPUB pass the stores you publish to? Did anything look wrong on a device or an app you use?
- Would you send this print interior to a printer? What would you change in the margins, the running heads, the page
  numbers or the chapter starts?
- Is the store description and the keyword list usable as it is? Are the store limits on the page the ones you meet?
- On the **self-publishing** readiness checklist: which item would you add, drop or reword?

For both:

- Anything else you would tell an author before they trusted these files.

## Findings

Record each finding as a row, in the reviewer's words where you can. A finding is closed only when it is fixed (name
the pull request) or answered (say why it stays as it is).

| # | Reviewer | Output | What they said | What changes | Fixed by / answer | Closed |
|---|---|---|---|---|---|---|
| | | | | | | |

## Sign-off

The launch checklist (`npm run launch:check`, gate `output-review`) reads the Findings table and this one: it passes
only when the Findings table has at least one row, every finding names its fix or answer and a closing date
(`YYYY-MM-DD`), and both rows below carry the date reviewed, the commit reviewed (a git hash) and the date all
findings closed. Keep the column order.

| Reviewer | Date reviewed | Commit reviewed | All findings closed (date) |
|---|---|---|---|
| Literary agent | | | |
| Self-published author | | | |
