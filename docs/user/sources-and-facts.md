# Sources and facts

You may already have drafts, notes or earlier books. Upload them as **sources** and Inkquisitor reads them for facts
(a character's age, where someone lives, a rule of your world), each quoted from the passage it came from. You confirm
or reject every fact; a confirmed fact counts as answered, so interviews do not ask what your sources already settle.

**Nothing from a source changes your bible.** Facts are kept beside it, for you to decide.

## Uploading a source

On a book's **Sources** page, **Upload a source** takes a Word document (.docx), Markdown, plain text, an EPUB or a PDF
with a text layer, up to 20 MB.

- The file is virus-checked, read in the request, and kept only as encrypted passages, never as a file. Once a day
  the virus checker loads its new signatures and checks nothing for about a minute: a file sent then waits, and if
  the check has not answered within 30 seconds it is refused ("The virus scan is unavailable; try again shortly").
  Send it again a minute later.
- Uploading the same text twice is refused. Uploading a changed file under the same name makes a new version; facts
  that say the same thing as before keep the decision you made.
- A book holds up to 50 sources.
- A workspace reads one uploaded file at a time: sources, research attachments and manuscript imports together. If
  someone in the workspace is uploading a file while you send one, yours is refused ("Another file is being read just
  now"); send it again once theirs is done. The same refusal comes, rarely, when the service is reading several large
  files at once: try again in a moment.
- A file must keep arriving while it is sent, and be in within two minutes: one that comes in more slowly than about
  half a megabit a second, or a large one that would take longer than two minutes (a 20 MB file needs about 1.5
  megabits a second), is refused ("The file arrived too slowly"). Wait a few seconds, then send it again from a faster
  connection.

Uploading sends nothing to the AI model yet. **Read facts** shows what reading the source would cost, as an estimate
and an "at most" figure, and starts only when you confirm. Reading goes passage by passage; you can leave the page. If
it stops (the month's AI allowance is used up, or the service is busy), **Resume reading** goes on from where it
stopped. A workspace runs at most two long tasks at once: sources being read, research runs and stress tests, counted together across every book. Starting another while two are under way is refused; start it again when one finishes.

**Remove** takes a source and its facts away, with a few seconds to undo it.

## Deciding facts

The **Facts** page lists the facts read from the book's sources. Each shows the passage it quotes and the file it came
from. **Confirm** or **Reject** each one, or use **Confirm the … shown** (or a chapter's facts at once) for every fact on
screen. A fact flagged because it reads like an instruction to Inkquisitor is never confirmed in bulk. Each fact says
which field it would answer once confirmed.

Only a confirmed fact answers a field, and only for the fields it plainly settles.

The **Continuity** page also lists facts read from your saved bible entries, which need no decision: they are what you
wrote. See [Continuity](continuity.md).

## The series library

Some sources belong to more than one book, such as earlier books in a series. Put them in the **Series library**
(**Open the series library** on any book's **Sources** page) instead of a single book's sources.

- A book draws on a series source only when you choose **Draw on it** on that book's **Sources** page.
- Series facts are decided once, on **Series facts**, and count for every book that draws on them.
- **Replace for this book** gives a book its own answer in place of a confirmed series fact, without changing it for
  the others. **Use the series fact again** undoes it.

## What is sent to the AI model

Reading facts sends each passage to the AI model as data, to find the facts it states. Every fact must quote its
passage exactly, or it is refused. See [Your work, your data](your-data.md).
