# Scholarly terms the pattern vocabulary stands near

*Developer documentation (Phase 8.1; D61). It is not published: the help site publishes `docs/user/` only
(`site/manifest.json`).*

The pattern vocabulary (`src/lib/patterns/vocabulary.ts`) is written in our own plain words. Eight terms of art from
the scholarship stand near it: katabasis, nekyia, nostos, xenia, contrapasso, type-scene, ring composition and frame
tale. D61 decides how they are used:

- none is ever a product label;
- a label or a definition a model writes is refused when it uses one, in any spelling that file lists
  (`src/lib/patterns/label-refusals.ts`, family `SCHOLARLY_TERM`);
- a gloss may use one;
- each is credited here, with the scholars' names and a work of theirs a reader can check.

Where no source attributes a term to a scholar, it is recorded here as a term no scholar coined, with the studies
where it is used named as such, never as its source (the owner's decision of 2026-12-28, 8.1 decision 8).

Each refusal entry for a scholarly term names its section here (`credit.anchor`, with `credit.status`, `CREDITED` or
`UNCOINED`, saying which part it is in). `tests/unit/patterns/label-refusals.test.ts` holds the two equal both ways:
every term the list refuses has a section, in the part its status names, and every section is a term the list refuses.

## How these credits were written

- **From the scholarship, never from memory.** Each claim names the source it was checked against.
- **Read through search extracts.** The sessions that wrote them could not open most publishers' or libraries' pages,
  and read them through a web search tool's extracts. A source read that way is marked *(search extract)*. Where two
  sources disagree (a date, the spelling of a title), both are given and the point is left open.
- **Who is credited.** A credit names who introduced or established the term, and a work of theirs. A study that only
  uses a term is not credited with it.
- **What is recorded as uncoined.** A term that no source we found attributes to a scholar is not credited. Its
  section says what the sources say and names the studies where the term is used, as studies of it, not as its source.
- **Terms, not patterns.** The terms are here as terms. The patterns are our own (`docs/patterns/ROADMAP.md`).

## Credited

### type-scene

**Credited to:** Walter Arend. He described the recurring scenes of Homer, told each time in much the same words and
the same order of steps, as *typische Scenen* ("typical scenes"); the English "type-scene" renders his term. Mark W.
Edwards surveyed the research that followed him in English. Robert Alter carried the idea to the Hebrew Bible.

**Works:**
- Walter Arend, *Die typischen Scenen bei Homer* (Berlin: Weidmann, 1933; Problemata 7; reprinted 1975).
- Milman Parry, a review of Arend's book, *Classical Philology* (1936).
- Mark W. Edwards, "Homer and Oral Tradition: The Type-Scene", *Oral Tradition* 7/2 (1992): 284–330.
- Robert Alter, *The Art of Biblical Narrative* (New York: Basic Books, 1981), chapter 3, "Biblical Type-Scenes and
  the Uses of Convention".

**Checked:**
- Arend's book: the Google Books record
  (https://books.google.com/books/about/Die_typischen_Scenen_bei_Homer.html?id=DZxfAAAAMAAJ) and HathiTrust's
  catalogue record (https://catalog.hathitrust.org/Record/001671311) *(search extract)*.
- That Arend coined the term: Yeshivat Har Etzion's study of type-scenes
  (https://etzion.org.il/en/tanakh/studies-tanakh/literary-readings-tanakh/type-scenes) *(search extract)*.
- That his book is the foundational analysis: the Wikipedia article "Type scene"
  (https://en.wikipedia.org/wiki/Type_scene) *(search extract)*.
- Parry's review: https://www.journals.uchicago.edu/doi/abs/10.1086/361967 *(search extract)*.
- Edwards: the article (https://journal.oraltradition.org/wp-content/uploads/files/articles/7ii/6_edwards.pdf) and the
  issue's contents (https://journal.oraltradition.org/wp-content/uploads/files/articles/7ii/7_2_complete.pdf)
  *(search extract)*.
- Alter: Kirkus Reviews' listing, release date 12 June 1981
  (https://kirkusreviews.com/book-reviews/a/robert-alter-5/the-art-of-biblical-narrative), and the University of
  Southern Indiana library record, New York, c1981 (https://library.usi.edu/record/33183) *(search extract)*.
- Alter's chapter number and title: the Har Etzion page above and a Sefaria source sheet
  (https://voices.sefaria.org/sheets/444704) *(search extract)*.

**Left open:**
- Whether the English compound was first written by Arend's reviewers or later. The sources credit Arend with the
  concept and its German name.
- Alter's chapter title, which is given both as "Convention" and as "Conventions".
- The volume and pages of Parry's review, which were not reached.

### ring composition

**Credited to:** W. A. A. van Otterlo, who introduced the term (*Ringkomposition*) for Greek literature in 1944: a
theme stated at the start of a passage and again at its end, framing it. Cedric H. Whitman read the whole *Iliad* as
built that way. Mary Douglas traced the form across literatures.

**Works:**
- W. A. A. van Otterlo, "Untersuchungen über Begriff, Anwendung und Entstehung der griechischen Ringkomposition",
  *Mededeelingen der Nederlandsche Akademie van Wetenschappen, Afdeeling Letterkunde*, Nieuwe Reeks 7, no. 3
  (Amsterdam: Noord-Hollandsche Uitgevers Maatschappij, 1944), 131–176.
- Cedric H. Whitman, *Homer and the Heroic Tradition* (Cambridge, Mass.: Harvard University Press, 1958), with its
  fold-out chart of the *Iliad*'s scenes.
- Mary Douglas, *Thinking in Circles: An Essay on Ring Composition* (New Haven: Yale University Press, 2007; the
  Terry Lectures).

**Checked:**
- That van Otterlo coined it, and the article's details: Simon Brodbeck's article in the *Journal of the American
  Oriental Society* 141.1 (2021), https://orca.cardiff.ac.uk/id/eprint/130022/8/JAOS%20141.1%20Brodbeck.pdf, which
  says van Otterlo coined the term in 1944 in connection with Greek literature *(search extract)*.
- The same, and his 1944 definition: the chapter "Remarques sur quelques usages des structures concentriques dans la
  poésie archaïque grecque" in *Destin des hommes et jeu des dieux* (Presses universitaires du Septentrion,
  https://books.openedition.org/septentrion/138810), which quotes the definition *(search extract)*.
- Whitman: De Gruyter Brill's listing (https://www.degruyterbrill.com/document/doi/10.4159/harvard.9780674862845/html)
  and a paper on the chart (https://philarchive.org/archive/KRETTW) *(search extract)*.
- Douglas: Yale University Press's page (https://yalebooks.yale.edu/9780300167856/thinking-in-circles), the review in
  *Bryn Mawr Classical Review* 2007.09.37 (https://bmcr.brynmawr.edu/?p=25349) and the College of the Holy Cross
  library record (https://library.holycross.edu/Record/b1534887/Description) *(search extract)*.

**Left open:**
- The name, which is printed both "van Otterlo" and "von Otterlo".
- One source's citations, which also name a second article of 1944, in *Mnemosyne*, and a further study of 1948, and
  set Fränkel (1924) beside him as a seminal study of the form. None of these was reached.

### contrapasso

**Credited to:** the word is Dante's own; the Latin it answers to is the schoolmen's; and Niccolò Tommaseo's note made
it the name of the law of the poem's punishments.
- Dante writes it once, at *Inferno* 28.142 ("Così s'osserva in me lo contrapasso"), in the mouth of Bertran de Born.
  Longfellow renders it "counterpoise" (`docs/patterns/research/two-works.md`; roadmap hazard 10).
- Thomas Aquinas asks in the *Summa Theologiae* whether the just is absolutely the same as retaliation
  (*contrapassum*), which "denotes equal passion repaid for previous action". The article's argument to the contrary
  cites Aristotle's *Ethics*, book 5, chapter 5.
- Tommaseo's note to that tercet, in his commentary on the *Commedia*, began the long tradition of reading the
  contrapasso as the general law of the punishments in Hell and the penances in Purgatory.

**Works:**
- Dante Alighieri, *Inferno*, canto 28, line 142.
- Thomas Aquinas, *Summa Theologiae*, II-II, question 61, article 4.
- Niccolò Tommaseo, the note to *Inferno* 28.142 in his commentary on the *Commedia* (dated 1837 by one source and
  1854 by another).
- Peter Armour, "Dante's Contrapasso: Context and Texts", *Italian Studies* 55 (2000): 1–20, a modern study of the
  term.

**Checked:**
- Aquinas: the English Dominican translation at the Christian Classics Ethereal Library
  (https://ccel.org/ccel/aquinas/summa/summa.SS_Q61_A4.html) and at New Advent
  (https://www.newadvent.org/summa/3061.htm), for the question, the definition and the citation of Aristotle
  *(search extract)*.
- Tommaseo: a *Project MUSE* article (https://muse.jhu.edu/article/472595), which dates the note 1837, and the
  University of Toronto's page on the contrapasso (https://dante.medieval.utoronto.ca/contrapasso/), which lists it
  among the main definitions as 1854 and says it established that tradition *(search extract)*.
- Armour: the Czech Academy of Sciences library's record
  (https://katalog.lib.cas.cz/KNAV/EdsRecord/edsair,edsair.doi...........ba26449ccb4772dd6f91785439fa3e8f) and the
  Princeton Dante bibliography (https://azdante.princeton.edu/etcdante/DanteBiblio.pdf) *(search extract)*.

**Left open:**
- The year of Tommaseo's note.
- Armour's title, which is printed both "Context and Texts" and "Contexts and Texts".
- Whether the medieval Latin *contrapassum* translates Aristotle's own word. Only weak sources (a dictionary wiki, a
  blog) say so, so it is not stated here as checked.

**Decided:** credited to a poet, a theologian and a commentator as above, with Armour's article as a modern study: the
owner's decision of 2026-12-28 (8.1 decision 8).

## Recorded as uncoined

No source we found attributes these five to a scholar. Four are Greek words from the poems' own culture; the fifth is
the English rendering of a German critical term. Each is recorded as a term no scholar coined. Its section says what
the sources say and names the studies where the term is used, as studies of it and never as its source (the owner's
decision of 2026-12-28, 8.1 decision 8).

### katabasis

**What the sources say:**
- The word is Greek, κατάβασις, "a going down" (κατά, "down", and βαίνω, "go"): a journey to the world of the dead.
- The sources distinguish it, the journey itself, from the nekyia, the rite of calling the dead up. A dissertation finds
  no true katabasis in the Homeric poems, only katabatic scenes.
- No source names a scholar who brought the word into use as a term.

**Studies where it is used:**
- Raymond J. Clark, *Catabasis: Vergil and the Wisdom-Tradition* (Amsterdam: B. R. Grüner, 1979).
- Bruce Louden, *Homer's Odyssey and the Near East* (Cambridge: Cambridge University Press, 2011), the chapter
  "Catabasis, consultation, and the vision" (numbered 9 by Cambridge Core and 10 by the German Archaeological
  Institute's catalogue).

**Checked:**
- The word and the distinction: the Wikipedia article "Katabasis" (https://en.wikipedia.org/wiki/Katabasis) and a
  dissertation at eScholarship (https://escholarship.org/content/qt9w9420m6/qt9w9420m6.pdf) *(search extract)*.
- Clark: the review in the *Journal of Roman Studies*
  (https://www.cambridge.org/core/journals/journal-of-roman-studies/article/r-j-clark-catabasis-vergil-and-the-wisdom-tradition-amsterdam-b-r-gruner-1979-pp-246-2-pls/F71F429BC5101AB32B7A3029201C6289)
  and the German Archaeological Institute's catalogue record (https://zenon.dainst.org/Record/000172075/Description)
  *(search extract)*.
- Louden: the chapter's page
  (https://www.cambridge.org/core/books/homers-odyssey-and-the-near-east/catabasis-consultation-and-the-vision/9EAA13FAD8B84717D71257E3AD753EC2),
  which numbers it 9, and *Bryn Mawr Classical Review* 2011.08.25 (https://bmcr.brynmawr.edu/?p=38998)
  *(search extract)*.
- Louden's chapter number 10: the German Archaeological Institute's catalogue record of the book, its table of
  contents (https://zenon.dainst.org/Record/001514957/TOC) *(search extract)*.

**Left open:**
- The number of Louden's chapter, which Cambridge Core gives as 9 and the German Archaeological Institute's catalogue
  as 10. The chapter is cited here by its title.

**Decided:** recorded as an ancient word no scholar coined, with these studies named as where it is used, not as its
source (the owner's decision of 2026-12-28, 8.1 decision 8).

### nekyia

**What the sources say:**
- The word is Greek, νέκυια, from νέκυς, "corpse": the rite of calling up the dead to consult them.
- In antiquity it was the name of the Odyssey's eleventh book. By late antiquity (Olympiodorus) it was used loosely of
  descents too.
- No source names a scholar who introduced it as a term, nor one who first drew the modern line between it and a
  katabasis.

**Studies where it is used:**
- Bruce Louden, *Homer's Odyssey and the Near East* (Cambridge: Cambridge University Press, 2011), the chapter
  "Catabasis, consultation, and the vision", which reads the Odyssey's eleventh book as descent, consultation and
  vision together.

**Checked:**
- The book's ancient name and Olympiodorus: the Wikipedia article "Nekyia" (https://en.wikipedia.org/wiki/Nekyia)
  *(search extract)*. The other pages the search found were not reliable enough to cite.
- Louden: as under katabasis.

**Left open:**
- The number of Louden's chapter, as under katabasis.

**Decided:** as for katabasis.

### nostos

**What the sources say:**
- The word is Greek, νόστος, "return home": the poems' own word for a hero's homecoming.
- Douglas Frame argues that its root, *nes-*, also gives *nóos*, "mind", and reads Odysseus's destiny as his return.
- No source names a scholar who brought the word into use as a term.

**Studies where it is used:**
- Douglas Frame, *The Myth of Return in Early Greek Epic* (New Haven and London: Yale University Press, 1978).

**Checked:**
- Frame: the Center for Hellenic Studies' online edition, its introduction
  (https://chs.harvard.edu/douglas-frame-the-myth-of-return-in-early-greek-epic-acknowledgments-intro/) and its
  interview with the author
  (https://chs.harvard.edu/minding-a-hidden-and-silent-muse-a-conversation-with-classicist-douglas-frame-2/).
- Frame: the review in the *Journal of Hellenic Studies*
  (https://www.cambridge.org/core/journals/journal-of-hellenic-studies/article/abs/d-frame-the-myth-of-return-in-early-greek-epic-new-haven-and-london-yale-university-press-1978-pp-xii-178-1080/66E00FF1B2290433014BB135BE8E0820)
  *(search extract)*.

**Decided:** as for katabasis.

### xenia

**What the sources say:**
- The word is Greek, ξενία: the bond between a guest and a host.
- Gabriel Herman introduced "ritualized friendship" as an English name for the institution. One source prefers that
  name to "the awkward neologism 'guest-friendship'".
- Butler's *Odyssey* never writes "xenia" (`docs/patterns/research/two-works.md`).
- No source names a scholar who brought "xenia" itself into use as a term.

**Studies where it is used:**
- Steve Reece, *The Stranger's Welcome: Oral Theory and the Aesthetics of the Homeric Hospitality Scene* (Ann Arbor:
  University of Michigan Press, 1993; Michigan Monographs in Classical Antiquity), on the hospitality type-scene.
- Gabriel Herman, *Ritualised Friendship and the Greek City* (Cambridge: Cambridge University Press, 1987).

**Checked:**
- Reece: *Bryn Mawr Classical Review* 1993.03.10 (https://bmcr.brynmawr.edu/?p=20154), the *Classical Review*'s notice
  (https://www.cambridge.org/core/journals/classical-review/article/homeric-hospitality-steve-reece-the-strangers-welcome-oral-theory-and-the-aesthetics-of-the-homeric-hospitality-scene-michigan-monographs-in-classical-antiquity-pp-vii264-ann-arbor-university-of-michigan-press-1993-cased-37/11976D6BACDD5A80B392917D4C240BC9)
  and the Texas A&M library record (https://libcat.library.tamu.edu/Record/in00001110106) *(search extract)*.
- Herman: the University of Canterbury library record (https://libcat.canterbury.ac.nz/Record/213633/Description) and
  the German Archaeological Institute's record (https://zenon.dainst.org/Record/000231282/Description)
  *(search extract)*.
- "Ritualized friendship" as Herman's term: a University of Vermont course page
  (https://www.uvm.edu/~jbailly/courses/CLAS1640TrojanWar/guestFriendshipTrojanWar.html) *(search extract)*.

**Decided:** as for katabasis. Herman's book is named as a study of the institution under his own English name for
it; he is not credited with the Greek word, which the list refuses.

### frame tale

**What the sources say:**
- The English "frame story" translates the German *Rahmenerzählung*.
- Merriam-Webster dates the English term's first recorded use to 1883. Beatrice Gründler and Johannes Stephan's
  introduction to the *Journal of Arabic and Islamic Studies*' issue on framing narratives dates it to about 1837,
  after an earlier French *cadre*.
- No source names who first used it.

**Studies where it is used:**
- Klaus Kanzog, the entry "Rahmenerzählung" (dated 1977, the year of the volume that holds it; the fascicle that
  printed it is dated earlier, 1966 or 1968), which Gründler and Stephan's introduction cites as a foundational study.

**Checked:**
- Merriam-Webster, "frame story" (https://www.merriam-webster.com/dictionary/frame%20story) *(search extract)*.
- Beatrice Gründler and Johannes Stephan, "From the Frame Tale to Framing Intertextuality: An Introduction", *Journal
  of Arabic and Islamic Studies* 24.1 (2024): 5–24 (https://journals.uio.no/JAIS/article/view/10119, and its download,
  https://journals.uio.no/JAIS/article/download/10119/8460/41458) *(search extract)*.

**Left open:**
- Where Kanzog's entry was printed. The introduction cites it as an entry in the reference work edited by Kohlschmidt
  and Mohr, and a German list of reference abbreviations gives the second edition of the *Reallexikon der deutschen
  Literaturgeschichte* as edited by Werner Kohlschmidt and Wolfgang Mohr (Berlin, 1958–1988), whose third volume
  De Gruyter's record lists as running from "Rahmenerzählung" to "Zwischenakt" *(search extract)*. That the entry is
  Kanzog's and is printed in that volume was not confirmed against the work itself.
- The year of Kanzog's entry. 1977 is the date of the volume; the volume came out in fascicles, and the one that
  printed the entry is given both as 1966 and as 1968. Neither date was checked against the work, and which year a
  citation should carry was not settled.
- The entry's pages, given as 321–343, which were not checked against the volume.

**Decided:** recorded as a critical term with no known coiner, with Kanzog's entry named as where it is studied, not
as its source (the owner's decision of 2026-12-28, 8.1 decision 8). The list also refuses the term's other English
names, "frame story" and "frame narrative", and the German original beside D61's "frame tale": they are one term of
criticism under its other names, and our vocabulary holds none of them (8.1's design).
