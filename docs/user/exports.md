# Exporting your book

Every book has an **Exports** page (on the book's home, **Exports**). From it you build your manuscript as a file to
send or publish, and your bible as a file to keep or share. Owners and editors of a workspace can build and download
exports; readers cannot.

## What you can export

| Export | What you get |
|---|---|
| **Manuscript (DOCX)** | Your manuscript in standard manuscript format, ready to send to an agent or an editor: a title page with your name and the word count, a running header (your surname, the short title in capitals, the page number), double spacing, a first-line indent, each chapter on a new page and a centred `#` between scenes. You choose the font: Times New Roman, Courier New or Garamond, 12 pt. The font is named in the file and not embedded, so the reader's own copy of it is used. |
| **EPUB** | An EPUB 3 ebook, with your book's cover when it has one. Its text is set in EB Garamond or Libre Baskerville, which are embedded in the file. Every EPUB is checked by EPUBCheck, the standard validator, and the page shows what it found. |
| **Print interior (PDF)** | A print-ready interior at a trim size: 5 × 8 in, 5.25 × 8 in, 5.5 × 8.5 in, 6 × 9 in or A5. It has running heads (the book's title on left-hand pages, the chapter's on right-hand pages), page numbers in the outer corner, a wider inside margin on the binding side, and each chapter starting on a right-hand page. Its text is set in EB Garamond or Libre Baskerville, embedded. |
| **Manuscript (Markdown)** | Your manuscript as one plain-text Markdown file, for another writing tool or your own records: the title and your name, part and chapter titles as headings, `* * *` between scenes, and italics, bold, quotes and lists as Markdown. It is built from the same version of your book as the other manuscript exports. |
| **Bible (PDF)** | Your book bible as one PDF. |
| **Bible (Markdown)** | Your book bible as a Markdown bundle (a .zip of plain-text files). The bible imports back into a book exactly as it was; the book's submission materials it also carries, in a `materials` folder, are there to read and are not imported. It does not carry your author bio: everyone who may export the book can download its exports, and the bio is the workspace's. **Export Markdown** on the book's page, and the export of your whole workspace, carry it for a member of the workspace. |

What goes into a manuscript export:

- Every scene, chapter and part in your outline, in order, with its text as you wrote it: italics, bold, quotes and
  lists are kept.
- **Not** your scene notes, story times, scene cards or anything you have deleted. A deleted scene, chapter or part is
  left out even while you can still restore it.
- **Not** footnotes or pictures: a scene holds text only, so text pasted in with footnote marks or images keeps its
  words and loses the rest (a footnote mark such as `[^1]` stays as the characters you typed). The cover is the only
  image in any export.

## Other alphabets and right-to-left text

EB Garamond and Libre Baskerville draw the Latin alphabet with its accents. When your book also holds Greek or
Cyrillic, Chinese, Japanese, Arabic, Hebrew or Devanagari, the EPUB and the print interior carry a matching Noto
Serif font for those characters, cut down to exactly the characters your book uses, so the file stays small. A
paragraph or heading that starts in Arabic or Hebrew is set right to left. The Manuscript (DOCX) embeds no font: it
keeps every character, and the reader's own fonts draw them.

If a character is not in any font the file carries (most emoji, and some rare characters), the export is still built,
and the page says how many such characters it found: a reader shows them in its own font or as an empty box.

Every export names you by your **pen name**, the "author name as published" you set in **Book details** at the foot of
the Readiness page. A book without one is credited to the name on the workspace owner's account. Scene titles are
not printed in any export; chapter and part titles are.

There must be something to export: a manuscript with no scene that has words, or a bible with no entries, is refused
and the page says so.

## Building an export

1. Choose **Export**.
2. Choose what to export and its options (the font, the trim size).
3. Choose **Build export**.

The export is built in the background; the page shows it as **Queued**, then **Building**, then **Ready**, and
updates by itself. A large book takes a few seconds. A book can have up to five exports waiting or being built at once,
and so can your whole workspace, across all its books: while either has five, a new request is refused, and you ask
again once one has finished.

When it is ready, choose **Download**. The download link is made for you alone and works for a few minutes; choose
**Download** again for a fresh one.

Every file is checked by a virus scan before it is offered for download. A file the scan flags is not kept.

The programs that check an EPUB and lay out the print interior each run shut away from everything else: they can read
your book and nothing more, reach no network, and are stopped if they use more memory or time than an export may. An
export stopped that way is marked **Failed** with the reason; if it happens again, tell the person who
runs your installation.

## The EPUB cover and "store-ready"

Upload a cover on the Exports page, under **EPUB cover**: a JPEG or PNG image of at most 10 MB. Stores recommend about
1600 × 2560 pixels. The page tells you whether your image meets each store's minimum size (Kindle, Apple Books,
Kobo and Google Play Books), as those stores published them on the date the page shows.

An EPUB is marked **Store-ready** only when all of these are true:

- EPUBCheck found no errors;
- it has a cover;
- the cover meets every store's minimum.

Otherwise it is marked **Not store-ready**, with the reasons. Without a cover the EPUB still works: it opens on a
typeset title page. Choose **Validation** on an EPUB to read what EPUBCheck reported.

A cover you replace or remove stays with the EPUBs already requested with it: rebuilding one of them uses the cover it
was built with. A cover no EPUB was requested with is deleted when you replace or remove it.

Removed covers are not kept for ever:

- A book keeps at most **20 covers**, the current one included. When you upload a 21st, the oldest cover you removed
  is deleted (never the current cover, and never one an EPUB being built right now uses).
- A removed cover is also deleted once none of the EPUBs that carried it can be rebuilt any more, that is, once each
  one's recorded version is gone (see below).

An EPUB whose cover was deleted keeps its row, and its file while the file is kept, but it can no longer be rebuilt
exactly: the page says so and offers no **Rebuild** for it (a rebuild asked for anyway is marked **Failed** with that
reason). Build a new EPUB instead.

## How long files are kept

- The **newest** ready file of each kind for a book is kept for **30 days**.
- When you build a newer file of the same kind, the older one is deleted. For a game, a spec made from a milestone
  counts apart: it replaces only an older spec made from the same milestone, and a spec of the game as it stands
  replaces only an older one of the game as it stands.
- After 30 days the file is deleted. The row stays, marked **Expired**.

Every export records the exact version of the book it was built from. **Rebuild** makes the same file again from that
version, even after the file was deleted and even if you have changed the book since.

That recorded version is kept for **one year** from when an export **last used** it, and the page shows, for each
export, the date its exact version is kept until at least. Building an export of a book you have not changed since,
or choosing **Rebuild**, uses the version again and starts its year again. After that date, once no export that is
waiting, building or still downloadable uses it, the version is deleted, and the export can **no longer be rebuilt
exactly**: the page says so, and you build a new export from the book as it stands. The same happens sooner if a
scene the version held is deleted for good (30 days after you deleted it).

## Your text stays yours

No AI model is involved in an export: your text is laid out as you wrote it, word for word. The files and the
versions they were built from are stored encrypted, and nothing of your text is written to logs.

## The AI-use record

Below the list of exports, **AI-use record** downloads a short Markdown file you can show a publisher or an agent. It
records, for this book:

- **The manuscript**: how many versions of its scenes were saved, and how each was made (typed or pasted by you,
  restored from your own earlier version, or imported from a file you chose). None is ever written by an AI model.
- **The book bible**: how many versions of its entries came from each source (typed by you, accepted from an
  interview, accepted from research, saved from your manuscript, or imported), and for each kind of entry how many
  carry a version of each source.
- **Submission materials**: which were drafted from your interview answers and which you edited since.
- **AI model calls**: how many calls each feature made for the book, at which tier and with what outcome, by date.
  Calls are kept for a limited time (the record says how long), so older calls are not counted.

It holds **no text of your book**: no title, entry, answer, scene or material, only counts and dates. It names the book
by a reference number. If you would like the book's title on it, tick **Include the book's title** before you download;
it is off unless you tick it, and only the title is added. Nothing is stored when you download it, and two downloads of an unchanged book are the same
file. Anyone who can export the book can download its record; it is free on every plan.
