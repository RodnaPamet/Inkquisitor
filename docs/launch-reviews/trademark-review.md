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
possessives, accents, a trademark sign after the name). Each file is read as its reader sees it as well as it is
written: a JSON file's strings once parsed and a code file's strings with their escapes read (so an apostrophe written
`\u2019` is an apostrophe), strings joined with `+` read as the one string they make, JSX text as React renders it
(an element's text and its literal children, such as the `{' '}` a code formatter writes at a wrap, as one run; no
component file is in the scanned wording today, so this reading is for one that joins it), HTML character references
such as `&rsquo;` decoded, and a line wrap with the indentation after it read as one space (so a name split across two
lines of a help page's list item is found; a paragraph break is not a wrap). A name split by inline markup (a word in
italics or inside a tag of its own) is read as two words. A
name made of ordinary words is matched in its own wording only, so plain English passes ("a TV trope", "climbed 22
steps to the door"); "seven-point" is refused in any use, being the method's whole name. The list, and why each name is
on it, lives in `tests/helpers/banned-framework-terms.ts`.

What is scanned:

- every interview and craft pack (its guidance, evaluation cases and persona situations);
- every bible template (field labels, help, options);
- the readiness model: its items, their wording and the genre word ranges' labels and notes;
- the materials' interview questions, and the store limits they are checked against (`store-limits.json`);
- onboarding (`src/lib/onboarding`): the sample book (its premise, its entries and their fields) and the welcome's
  genre and audience choices;
- the questions the product words itself (`src/lib/interview/generators/wording.ts`: the deepening, pair, source and
  continuity questions an author is asked in code's words, not a model's);
- the whole message catalogue (`messages/en.json`, every string a page shows);
- the published help site: its pages (`docs/user/`), and the wording the site publishes beside them, its sidebar's
  section labels (`site/manifest.json`), its description (`site/astro.config.mjs`) and its title and landing label
  (`site/scripts/stage-docs.js`);
- from Phase 8, the pattern wording (`PATTERN_REVIEWED_PATHS` in `src/lib/launch/repo-facts.ts`): the pattern
  vocabulary and its reviewed tables now, and the built-in catalogue's patterns, the pattern message catalogue, the
  questions the pattern generator words, the model-label refusal list and the pattern help pages as later subphases
  build them. The scan reads each the day it lands; counsel reviews that wording in a brief of its own (below, "What
  this review does not cover").

The evaluation judge, which grades model-worded questions in the Evals workflow only, fails a question that names one
of the frameworks listed before Phase 8 (its own list, in `src/lib/evals/judge.ts`); D61's names are held by the scan.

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
| The Writer's Journey | Christopher Vogler's book and course adapting Campbell's structure for writers, sold under the title with its own stage and character labels. (D61) |
| The Pyramid Principle | Barbara Minto's method for structuring business writing: the title of her book and the name of the courses she teaches it in. (D61) |
| Minto | The same method under its author's name ("the Minto Pyramid", "the Minto method"). (D61) |
| SCQ(A) | Minto's Situation–Complication–Question(–Answer) opening, taught under its initials as part of her method. (D61) |
| TV Tropes | A wiki whose trope names and pages are its contributors' own, published under the site's name; the pattern work never seeds from it. (D61) |
| The Seven Basic Plots | Christopher Booker's book naming seven plots with its own labels, known by its title. (D61) |
| The Anatomy of Story | John Truby's book and the screenwriting courses he teaches under the title. (D61) |
| Truby's 22 Steps | Truby's twenty-two-step structure from the same book, taught under his name and as the 22 steps or building blocks. (D61) |
| Story Genius | Lisa Cron's book and the method and courses she teaches under its title. (D61) |
| Story Engineering | Larry Brooks's book and his structure taught under its title. (D61) |
| The Heroine's Journey | Maureen Murdock's book (and Gail Carriger's, later) answering Campbell's structure with stages of its own, known by the title. (D61) |

The rows marked D61 joined the list on 2026-12-27 (owner decision D61), with Phase 8: the pattern work recombines
story structure, so the frameworks it stands nearest to are held out of the product's wording before it ships. Phase 8
also adds a separate refusal list for the labels, definitions and glosses a model writes for a pattern
(`src/lib/patterns/label-refusals.ts`, 8.1): Campbell's and Vogler's stage names, Snyder's and Harmon's beat labels,
Booker's plot names, Propp's translated multi-word function names, and the number shapes of the tale-type and motif
indexes. Single common words ("depart", "return", "recognise") stay usable. That list is pattern wording, reviewed in
the pattern brief.

Not listed, by judgement: **Kishōtenketsu** (a four-part form of East Asian narrative, a genre term with no author or
brand, like "three-act structure"), and craft words in general use ("inciting incident", "midpoint", "climax").

None of the trademark statuses above has been verified; that is counsel's question.

## Names sent to counsel, not refused (D61)

D61 (2026-12-27) sends these to counsel rather than refusing them: each is close to a published method, and whether
the product may use it is counsel's question. The scan does not refuse them.

| Name | Whose, and why it is a question |
|---|---|
| Story Spine | Kenn Adams's improvisation exercise ("Once upon a time… Every day… But one day…"), widely taught under the name. Is the name his to keep out of a product's wording, and is the sequence itself free to use? |
| MICE Quotient | Orson Scott Card's four story elements (milieu, idea, character, event), known by the name. May the product use the four words as its own neutral labels, as long as it never uses the name? |
| They Say / I Say | Gerald Graff and Cathy Birkenstein's book on the moves of academic argument, which the expository work (8.7) stands near. Is the title, or its phrasing as a label, a problem? |
| Vogler's "Herald" and "Shapeshifter" | Two of the character labels in *The Writer's Journey* that are also ordinary English words. May a pattern role carry either word, or should the vocabulary avoid both? |
| Bare ATU or motif numbers | The tale-type numbers of the Aarne–Thompson–Uther index (such as "ATU 425") and the numbers of Thompson's motif index (such as "F81"). The pattern work never seeds from either index, and the label refusal list (8.1) refuses their number shapes in model-written labels. May the product show such a number at all, for example in a citation? |

None of these statuses has been verified either; that is counsel's question.

## Move labels that coincide with a framework's own (D61)

The pattern vocabulary (`src/lib/patterns/vocabulary.ts`) writes about forty moves in plain words of our own, each from
the passages of the two built-in works it names as its provenance. Some of its labels are ordinary words that a
framework also uses as, or inside, one of its own labels, and five come near the wording of motifs, or of a section
heading, in Thompson's *Motif-Index of Folk-Literature*, as the index is commonly cited (not checked against the index
itself). They are
listed here side by side, so counsel can say whether the product may keep each as its own neutral label. None of them
is a framework's name (the names are refused above), and no row gives a motif's number.
Three chapter headings of the *Motif-Index*, as it is commonly cited, also share a word with a label, and are listed
here rather than as rows because the shared word is the ordinary one and no label takes a heading's wording: "E. The
Dead" (`GO_DOWN_AMONG_THE_DEAD`, `CALL_UP_THE_DEAD`), "H. Tests" (`TEST`) and "Q. Rewards and Punishments"
(`PUNISH_TO_FIT_THE_FAULT`). Counsel may say whether any of them should be a row.

| Our code | Our label | The framework label it coincides with | Provenance (`vocabulary.ts`: the passages it was written from) |
|---|---|---|---|
| `DEPART` | depart | "Departure": the name of the first of the three parts of Campbell's monomyth, and a function label (XI) in the English translation of Propp's *Morphology of the Folktale* | Inf. 2.139–142; Inf. 26.90–102; Butler V ¶21 |
| `CROSS_A_THRESHOLD` | cross a threshold | A stage label in Campbell's and Vogler's structures ("the crossing of the first threshold", "crossing the first threshold"); "threshold guardian" is also a character label in Vogler's | Inf. 3.1–21; Purg. 9.127–132 |
| `GO_DOWN_AMONG_THE_DEAD` | go down among the dead | Near "a descent to the world of the dead", the wording of a motif in Thompson's *Motif-Index*; and "Go", the label of the third of the eight steps of Dan Harmon's story circle | Inf. 4.13–24 |
| `CALL_UP_THE_DEAD` | call the dead up from the threshold | "Threshold", as in `CROSS_A_THRESHOLD` above ("crossing the first threshold" in Campbell's and Vogler's structures, "threshold guardian" in Vogler's); and "call", the noun of Campbell's first stage label ("the call to adventure") and of Vogler's second ("call to adventure"); "refusal of the call" in both | Butler XI ¶2 |
| `GUIDE` | guide | "Guidance": the last word of a function label (XV, "spatial transference between two kingdoms, guidance") in the English translation of Propp | Inf. 1.112–117; Butler VII ¶2–5 |
| `HAND_ON_THE_CHARGE` | hand the guide's charge on | "Guidance", the same last word of Propp's function XV as `GUIDE` above, which this label's "guide" comes near | Par. 31.58–69 |
| `TEST` | test | A stage label in Vogler's structure ("tests, allies, enemies"); and "Testing", the one-word gloss commonly given to a function (XII, where the hero is tested; "the first function of the donor" in the English translation of Propp) | Butler XXIII ¶17–18; Par. 24.52–66 |
| `TEMPT` | tempt | A stage label in Campbell's structure ("woman as the temptress") | Butler V ¶17; Butler XII ¶15 |
| `HOLD_BACK_BY_SONG` | hold back by a song | "Back": the last word of a stage label in Vogler's structure ("the road back") | Purg. 2.112–123; Purg. 19.16–24 |
| `RETURN` | return | "Return": the name of the third part of Campbell's monomyth and the first word of Vogler's last stage label ("return with the elixir"); also a function label (XX) in the English translation of Propp, the label of the seventh step of Harmon's story circle, and the last word of "Voyage and Return", one of the plots of Booker's *The Seven Basic Plots* | Butler XIII ¶29; Inf. 34.133–139 |
| `RECOGNISE_BY_A_SIGN` | recognise by a sign | "Recognition": a function label (XXVII) in the English translation of Propp; and near "recognition by bodily marks or by tokens", the wording of motifs in Thompson's *Motif-Index* | Butler XIX ¶29; Purg. 23.40–48; Purg. 30.46–48 |
| `SEND_A_HELPER` | send a helper | "Helper": one of the parts a tale's people play in the English translation of Propp (beside "dispatcher", which its `sender` slot comes near); and "Helpers", the heading of a section of Thompson's *Motif-Index* | Inf. 2.52–72; Butler V ¶4 |
| `BREAK_A_BAN` | break a ban | Near "violation of interdiction", a function label (III) in the English translation of Propp; near the *Motif-Index*'s chapter on tabus; and "break", the first word of two of Blake Snyder's beat labels ("Break into Two", "Break into Three") | Butler XII ¶28–29; Inf. 26.106–126 |
| `FAIL_TO_RECOGNISE` | fail to recognise | Near "unrecognized arrival", a function label (XXIII) in the English translation of Propp | Butler XXIII ¶9; Butler XIII ¶19; Inf. 6.40–45 |
| `PUNISH_TO_FIT_THE_FAULT` | punish to fit the fault | "Punishment": a function label (XXX) in the English translation of Propp; and near "a punishment fitted to the crime", the wording of a motif in Thompson's *Motif-Index* | Inf. 28.139–142; Inf. 20.37–39 |
| `TELL_ONE_OWN_STORY` | tell one's own story inside the story | "Story": the second word of one of Blake Snyder's beat labels ("B Story") | Butler IX ¶1–2; Inf. 26.90–142; Inf. 5.121–138 |
| `WAKE_IN_A_STRANGE_PLACE` | wake in a strange place | Near "awakening", the first word of a stage label in Maureen Murdock's *The Heroine's Journey* ("awakening to feelings of spiritual aridity") | Inf. 4.1–9; Purg. 9.34–45; Butler XIII ¶19; Butler VI ¶10–11 |
| `BE_OVERCOME_BY_A_TALE` | be overcome by a tale | Near "overcoming", the first word of "Overcoming the Monster", one of the plots of Booker's *The Seven Basic Plots* | Butler VIII ¶47; Inf. 5.139–142 |

One tie label coincides the same way:

| Our tie code | Our label | The framework label it coincides with | Provenance (`vocabulary.ts`: the passages it was written from) |
|---|---|---|---|
| `GUIDANCE` | guidance | "Guidance": the same last word of Propp's function XV as `GUIDE` above | Inf. 2.139–140; Butler II ¶19 |

Both tables are held to the vocabulary by a test (`tests/unit/launch/repo-gates.test.ts`): a row whose code, label or
provenance differs from `vocabulary.ts` fails it, so a label or a passage changed before the vocabulary is frozen (8.1,
D67) is changed here too, and counsel reads what ships. The same test lists the framework words these rows name
(threshold, call, go, guide, break, back, story and the rest), each with the forms a label may hold it in ("returns" for
return, "guidance" for guide), and fails for a move or tie label holding one of them in any of those forms that has no
row here saying where the framework uses it. The rule finds the words it lists and no others: a label holding a word a
framework uses that no row here names is not found by it, and question 3 below asks counsel about our labels in
general.

The framework labels and the motifs' wording are given as the English editions of Campbell, Vogler and Propp, the books
of Snyder, Booker and Murdock, Harmon's story circle and the Motif-Index are commonly quoted; they were not checked
against the books for these tables. Our labels were written from
the passages in the last column, which were checked against the texts (Longfellow's *Divine Comedy*, cited by canto and
line; the *Odyssey* in Butler's 1922 edition, cited by book and paragraph), and their definitions are our own
sentences.

## What this review does not cover: the pattern wording

The pattern wording (`PATTERN_REVIEWED_PATHS` in `src/lib/launch/repo-facts.ts`) is excluded from this review, though
some of it lives in the message catalogue and the help site: `messages/patterns/en.json`, the pattern vocabulary and its
reviewed tables, the built-in catalogue's `patterns.json`, the pattern generator's wording, the model-label refusal
list, `docs/user/patterns.md` and the pattern how-tos (the files of `docs/user/how-to/` named `patterns-<topic>.md`).
Counsel signs it off in a brief of its own, `docs/launch-reviews/pattern-review.md`, and the pattern feature is released
only once that sign-off and this one both stand (D51, D65). A change to the pattern wording therefore never asks counsel
to review this brief again, and a change to the wording this brief covers never asks for the pattern brief again. The
framework-name list and its scan stay here: the scan reads the pattern wording too, by what `PATTERN_REVIEWED_PATHS`
covers, so a pattern file is scanned the day it lands with no edit to the scan. D61's names, the scan's reading of the
pattern wording, its reading of escaped text (a JSON or code escape, an HTML character reference) and its reading of
text as laid out (a line wrap, strings joined with `+`, JSX text as React renders it), its reading of the help site's
own navigation, description and title, and the coinciding labels' table above, all made in 8.0, are the only changes
Phase 8 makes to what this brief covers; the record of which pattern files are built yet is kept outside it
(`tests/unit/launch/repo-gates.test.ts`).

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
6. The names sent above, not refused (Story Spine, MICE Quotient, They Say / I Say, Vogler's "Herald" and
   "Shapeshifter", bare ATU or motif numbers): should any of them be refused, and in what form?
7. The move labels that coincide with a framework's own, or come near a motif's wording (the tables above): may the
   product use each as its own neutral label, with its provenance in the two works it was written from?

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
