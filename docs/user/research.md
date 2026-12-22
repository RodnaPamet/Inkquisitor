# Research

The **Research** page asks an AI research agent a real-world question for your book (a profession, a period, how
something works) and fits what it finds to your bible. Every finding is quoted from a source you can open, and every
change it proposes waits for you to accept it.

## Writing a brief

**New research brief** asks for:

- **Question**: the real-world topic or question to research.
- **What it is for**: a character's profession, a setting's period, a world rule's plausibility, a historical event.
- **Bible entries it is about** (optional): findings are fitted to these entries and the ones related to them.
  Choose up to twelve. Typing searches every entry of the book; when more match than the list shows, it asks you to
  keep typing.
- **Manuscript chapters** (optional): the scenes of these chapters may get a note from a finding. Research never
  writes or changes your prose.
- **URLs to read** (optional), one per line, and files you attach afterwards: plain text, Markdown, PDF, Word (DOCX)
  or EPUB. Only the file's text is kept, never the file. A PDF of scanned pages has no text to read and is refused,
  and a long file is read from its start: the page says when only the opening of a file will be read. A web page that
  turns out to be a PDF is not read; download it and attach it instead. A workspace reads one uploaded file at a time
  (an attachment, a source or a manuscript import): send another once the first is done.
- **Depth**: how many searches and pages a run may use.

**Save brief** keeps it. **Run research** starts a run; **Run again** runs it later with the same brief. A workspace runs at most two long tasks at once: sources being read, research runs and stress tests, counted together across every book. Starting another while two are under way is refused; start it again when one finishes.

### What leaves your book

Searches are written from your question and what it is for, and nothing else: no text of your bible or manuscript is
sent to the search. A brief that quotes your own words about the book is refused, so they do not leak by accident:
the bible, the manuscript, your story maps' notes and labels, your interview answers, and your submission materials
(their answers, their drafts, a query letter's personal line to an agent, and your author bio). A collaborator's brief
is held to the same, except the author bio, which a collaborator is not shown.

Two kinds of text are not checked this way. Comments are a conversation with your collaborators, much of it in their
words. The files in your source library are what you read from, not what you are writing (even when one is an earlier
book of your own).

A book that holds more text than a brief can be checked against refuses every brief, whatever it says: rephrasing
will not change that, and the Research page says so. After each run, **What this run sent out** lists every search
and page address it sent, exactly as written.

Searches and page reads are made by the AI provider's web search and fetch tools; the **Sub-processors** page, linked
at the foot of the sign-in page, names who handles them.

## A run

A run goes through its steps (searching, reading sources, fitting findings to your bible) and shows its counts:
searches, pages fetched, sources read, findings and proposals. You can leave the page; the run carries on.

- **Findings** each quote the passage they rest on and link to the source. A finding can only quote a page the run
  actually read.
- **Proposals** fill or update fields of the entries in scope, or add a new entry, each citing the findings it came
  from. Accept or reject each one; accepting writes a new version of the entry, marked as research.
- A proposal for a scene adds to the scene's **note**, never to its text.

A run that found nothing says why. A source that carried text reading like an instruction to the model is flagged: it
was treated as data only.

## Cost

Each run counts against the workspace's monthly AI allowance, within the limit its depth sets. See
[Plans and usage](plans-and-usage.md).
