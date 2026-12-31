# The built-in catalogue's texts: where they come from

Internal provenance for the texts of the story-pattern catalogue (Phase 8.2; D53, D54). The roadmap's 8.2 "TEXTS
(D53)" is the specification. This file sits outside `src`, the deploy set, the image and the help site (which
publishes `docs/user/` alone), because it names the archive the texts were taken from; nothing under
`src/lib/patterns/catalogue/` does, and `tests/unit/patterns/catalogue/catalogue-texts.test.ts` fails if anything there,
in `messages/` or in `docs/user/` does.

## The two sources

Both texts are in the public domain: Henry Wadsworth Longfellow's translation of Dante's *Divine Comedy* (1867;
Longfellow died in 1882) and Samuel Butler's prose translation of Homer's *Odyssey* (1900, here its second edition of
1922; Butler died in 1902). They are read from the GITenberg mirrors of Project Gutenberg's plain-text editions, each
at a pinned commit, and refused unless their bytes have the pinned SHA-256 (`SOURCES` in
`scripts/patterns/build-gold-excerpts.js`, the one place the pins are written):

| work | ebook | file | commit | SHA-256 |
|---|---|---|---|---|
| The Divine Comedy (Longfellow) | #1004 | `1004.txt` | `b8c141a2936da33a2cce3e47fbd7827bc5297958` | `1027a101aebb0902ce1a767267e5ee4090549042cc8ccce810762ec379b431ad` |
| The Odyssey (Butler, 1922) | #1727 | `1727.txt` | `e8bd1a3c58a5833f2a0deeb9aa9ed8e307511d53` | `e8adbea2fc5284d1eeb338bc2fa2b937084608700f0058b69fe03feef23fb568` |

Repositories: `GITenberg/Divine-Comedy-Longfellow-s-Translation-Complete_1004` and
`GITenberg/The-Odyssey--13-Rendered-into-English-prose-for-the-use-of-those-who-cannot-read-the-original_1727`.

The whole files are never kept. What is kept is one file a unit under `src/lib/patterns/catalogue/works/<work>/text/`,
cut by `scripts/patterns/build-catalogue-texts.js --from <directory>` (no network), and pinned by its SHA-256 in
`src/lib/patterns/catalogue/texts.json` and in the work's `WORK.md`. Never edit a text by hand: run the builder again.

## The strip

The builder uses the strip the gold report's excerpts are cut with (`stripCommedia` and `stripOdyssey` in
`scripts/patterns/build-gold-excerpts.js`, whose header is the specification), so the catalogue's units, the gold
excerpts and the units the offline reading sends (`scripts/patterns-dissect.ts`) are one text. Both files are CRLF, and
every line ending is made LF first.

**The Divine Comedy** (old format, with no START line):

- cut through the line `*END*THE SMALL PRINT! FOR PUBLIC DOMAIN ETEXTS*Ver.04.29.93*END*` and before the closing line
  "End of the Project Gutenberg Etext of The Divine Comedy of Dante";
- keep only the cantos, each from its heading (`Inferno: Canto I` and so on) to the next, the last ending at the
  APPENDIX line. That drops by construction both "This etext was prepared by" lines, the CREDITS block, the CONTENTS
  block (canto summaries of unstated authorship), the volunteer's note, Longfellow's six appended sonnets, the closing
  essay, the TECHNICAL NOTES block and everything from the closing line on;
- drop the cantica header that closes the last canto of the Inferno and of the Purgatorio: its title, its translator
  line, its "(e-text courtesy ILT's Digital Dante Project)" line and the next cantica's name; such a line anywhere
  else is refused. The courtesy line appears three times in the body, and each is in one of these headers or before
  the first canto;
- drop the one translator's footnote (Purgatorio 26, Arnaut's Provençal rendered in English), from its line opening
  "* " to the canto's end, with the "*" that marks its place;
- a canto is its non-blank lines, each trimmed, joined by one line break, with no break at its end.

**The Odyssey** (modern format):

- cut between its START and END lines;
- keep only the books, each from its heading (`Book I` and so on) to the next, the last ending at the FOOTNOTES heading.
  That drops "Produced by …", Butler's and Jones's prefaces and the FOOTNOTES block by construction, and with them the
  73 `[Greek]` placeholders (on 57 lines, all in the prefaces and the FOOTNOTES block);
- remove every `{n}` footnote marker;
- remove Butler's editorial square brackets and keep the words inside them: the brackets around words he supplied, and
  around lines he took for an interpolation (one opens in Book XI ¶8 and closes in ¶9). Every `[` and `]` in the books
  goes;
- a book is its paragraphs (blank-line separated, whitespace collapsed to one space), joined by one blank line; the
  book's argument line is ¶0.

What is kept is held to the remnant list (the archive's name and domain, "etext", the small print, the start and end
markers, "produced by", "prepared by", the Digital Dante courtesy and its institute, the volunteers' names, `[Greek]`
placeholders, `{n}` markers), and every canto's lines and every book's paragraphs are counted against the vocabulary's
`CANTO_LINES` (Inferno 1 is 136 lines; the poem is 14,233) and `BUTLER_PARAGRAPHS`. A text that strips or counts
otherwise writes nothing.

## What the texts are, and what they are not

- **The Divine Comedy's base text is Digital Dante's** (Columbia University, 1997), transcribed from a printing of
  Longfellow's translation that the file does not state. Its italics are transcribed as single quotes, and its
  extended characters as 7-bit ASCII (an accented letter is written without its accent). A quote is found in a canto
  by the verse fold, which joins a line break and its indent into one space and ignores those single quotes (8.2,
  "THE MOUNT GATE").
- **Longfellow keeps the Italian's lines**, canto for canto, so a canto passage is cited by cantica, canto and line,
  counted among the canto's non-blank lines.
- **The Odyssey is Butler's second edition (1922)**, edited by Henry Festing Jones (died 1928), with the help of A. T.
  Bartholomew and Donald S. Robertson (died 1961), whom Jones's preface thanks for seeing the works through the press
  and for checking and correcting the quotations from and references to the Iliad and the Odyssey. Why the edition is
  used all the same (hazard 6): the translation is Butler's, and the contributions of the three are the edition's
  apparatus, the prefaces, the footnotes and the checking of references, all of which the strip drops; what remains
  is Butler's narrative text with his own bracketed insertions, the brackets removed. Whether a corrector's work on the
  references of a text gives a right of its own in any member state is a question for counsel, raised in
  `docs/launch-reviews/pattern-review.md`, and no catalogue page is released until counsel's pattern sign-off stands
  (D51, D65).
- **No Greek line numbers** (D53): an Odyssey passage is cited by book and Butler's paragraph, never by a line of the
  Greek, since the prose has none.

## Licensing

The catalogue's texts are in the public domain and are outside the Licensed Work's grant (`LICENSING.md`); `NOTICE`
credits Longfellow and Butler without naming the archive. The archive's own licence asks that every reference to it be
removed from a copy that is not distributed under its trademark; the strip does that, and this file, which names it, is
never deployed or published.
