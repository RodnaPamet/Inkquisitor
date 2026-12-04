# The prose-check usefulness corpus: provenance

Phase 5.H-b (roadmap 5.H item 3; D36). `tests/fixtures/prose-corpus/` holds excerpts of eight novels, one per genre,
over which the prose checks' findings are sampled and judged (`docs/prose-check-usefulness-rubric.md`).

| File | Novel | Author | First published | Genre | Project Gutenberg ebook |
| --- | --- | --- | --- | --- | --- |
| `hound.txt` | The Hound of the Baskervilles | Arthur Conan Doyle | 1902 | mystery | #2852 |
| `pride.txt` | Pride and Prejudice | Jane Austen | 1813 | romance | #1342 |
| `time-machine.txt` | The Time Machine | H. G. Wells | 1895 | science fiction | #35 |
| `dracula.txt` | Dracula | Bram Stoker | 1897 | horror | #345 |
| `treasure.txt` | Treasure Island | Robert Louis Stevenson | 1883 | adventure | #120 |
| `riders.txt` | Riders of the Purple Sage | Zane Grey | 1912 | western | #1300 |
| `call-wild.txt` | The Call of the Wild | Jack London | 1903 | animal adventure | #215 |
| `alice.txt` | Alice's Adventures in Wonderland | Lewis Carroll | 1865 | children's fantasy | #11 |

## Licence

Every work was first published before 1927 and is in the **public domain in the United States**. The texts were taken
from the Project Gutenberg plain-text editions (as mirrored by the GITenberg project) and **stripped of everything
Project Gutenberg adds**: the header and footer, the licence, the "Project Gutenberg" name and trademark, the
transcribers' notes. The Project Gutenberg licence binds only copies that carry its trademark; with it removed, the
public-domain text may be redistributed freely. `tests/unit/prose-checks/usefulness.test.ts` fails if the name, or a
START / END marker, survives in any file.

## How the files were made

`node scripts/prose-corpus/build-corpus.mjs <directory>` over the eight `<ebook>.txt` files (the script reads no
network): each text cut to what lies between Project Gutenberg's START and END lines, then from its first chapter's
first words; unwrapped into paragraphs (one per blank-line-separated block); chapter headings, titles in capitals,
illustration captions and scene breaks dropped; `--` written as an em dash; and taken whole paragraphs at a time to
about 20,000 words. `_underscores_` keep the source's italics, which the corpus reader turns into the editor's `<em>`.

`corpus.json` is written by hand: each book's style sheet as its own text keeps it (tense, person, spelling, speech
marks, tag punctuation — so a finding is a departure from the book's own conventions — and a short avoided-words list
and one swap, so the author's-list rule is measured too) and its main characters.

## The held-out excerpt (the 5.H-b review)

`held-out/<id>.txt` is the next whole paragraphs of each book after its main excerpt, to about 12,000 words (Alice's
Adventures in Wonderland ends after about 6,000), written by the same script from the same files and cleaned the same
way; the text ends at Project Gutenberg's END line or the "End of the Project Gutenberg…" line before it. Neither the
retune nor the rubric saw it: usefulness is pinned on it, labelled by hand (`held-out/labels.json`;
`docs/prose-check-usefulness-rubric.md`, "Held out"). The source files were the GITenberg mirror's (the same editions);
the build reproduces the committed main excerpts byte for byte.

## Size

About 1.4 MB in all (under the 2 MB the test allows): eight books of about 20,000 words, cut into 64 scenes of about
2,500 words, as the product reads a scene, and their held-out excerpts of about 12,000 words.
