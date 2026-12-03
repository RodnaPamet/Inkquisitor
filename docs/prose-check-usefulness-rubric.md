# Prose-check usefulness: the rubric

Phase 5.H-b (roadmap 5.H item 3; decisions D36 and D37). This is how a prose-check finding is judged USEFUL or NOT
USEFUL when the checks are measured over the public-domain corpus (`docs/prose-check-corpus.md`). It is applied three
ways, in order of precedence:

1. **The owner's overrule** on the review page (Settings → Prose-check review, behind `PROSE_REVIEW`), exported to
   `tests/fixtures/prose-corpus/overrules.json` and committed.
2. **The rubric in code** (`src/lib/prose-checks/usefulness/rubric.ts`): the deterministic criteria below, each answer
   naming the criterion that decided it. Every finding gets a label; where no criterion decides, the rule's stated
   DEFAULT applies.
3. **The model judge**, in the Evals workflow only (`npm run packs:evaluate -- --generator model --prose-judge`): it
   reads this rubric's definition and each finding's paragraph, and reports where it disagrees with the code's labels.
   A report for the owner, never a gate, never committed, never in CI or a product path.

A rule is held to **70 % useful** (`USEFULNESS_BAR`) over the HELD-OUT labels (below); a rule under it is retuned or
made opt-in. A rule that raises nothing there is **not assessed** (rule 6), never 100 %: its near misses and its true
findings are held by its own unit tests, and its recall on real prose is unmeasured.

## The definition

A finding is **USEFUL** when an attentive editor, holding the book's style sheet, would want the author to look at that
spot for the reason the note gives.

It is **NOT USEFUL** when:

- **it misreads the text** — the words are speech, a quotation, a letter or a journal the rule should not read as
  narration; the word is not the part of speech, or not in the sense, the rule assumes ("the very edge", "a blow on the
  nose", "savage dogs");
- **the text follows a convention the rule does not know** — a first-person narrator's present ("I am afraid it was
  roughly done", "as I have said"), a generalisation ("It is a truth universally acknowledged"), a passage written in
  the other tense on purpose, a narrator's parenthesised aside;
- **no editor would change it** — an idiom ("as to", "on the other hand", "very well"), a topic word repeated in the
  scene about it ("the stick", "the window"), a character's sex, relation or title ("man", "mother", "Mrs.").

## The criteria, rule by rule

Each criterion is a function of the finding's paragraph alone. "In quotation" is the rubric's own lenient scan of both
mark styles (straight and curly, double and single), independent of the engine's dialogue detector, so a note the
detector let through because it misread a quotation is still labelled as being in one.

| Rule | NOT USEFUL when | DEFAULT |
| --- | --- | --- |
| filter-words | in quotation; a verb of knowing, thinking or seeming (`COGNITION`); "felt that", "felt as if" (`FELT_AS_BELIEF`); "wondered" not before a question word | USEFUL for a sense (`SENSORY_FILTER`), and "wondered if…", "realised" (`THOUGHT_FILTER`) |
| tense-slip | in quotation; in a paragraph whose narration holds more present than past verbs (`PRESENT_PASSAGE`); after a subordinator (`GENERIC_OR_FUTURE_CLAUSE`); a verb of state or telling after "I"/"we" (`NARRATOR_PRESENT`) or after "it"/"they"/"you" (`GENERAL_STATEMENT`); a contraction in first-person narration | USEFUL (`TENSE_SLIP`) |
| person-slip | in quotation; in parentheses (`NARRATOR_ASIDE`) | USEFUL (`PERSON_SLIP`) |
| intensifiers | in quotation; in capitals (`DELIBERATE_EMPHASIS`); after a negation (`LITOTES`); "very" as the adjective or before a quantifier, "quite" before a comparison or article (`FIXED_PHRASE`) | USEFUL (`INTENSIFIER_DEFAULT`) |
| wordy | in quotation; any phrase not on the rubric's circumlocution list (`IDIOM`) | USEFUL for a listed circumlocution ("in order to", "with the exception of", "of the fact that", …) |
| cliches | in quotation; a three-word prepositional phrase ("on the nose") (`LITERAL_PHRASE`) | USEFUL (`STOCK_PHRASE`) |
| repeated-openers | the opener is an article or conjunction (`FUNCTION_WORD`) | USEFUL (`MONOTONY`) |
| overused-words | a capitalised word inside a sentence (`PROPER_NOUN`); a word that is not a modifier by its suffix (`TOPIC_WORD`) | USEFUL for an -ly adverb or a descriptive adjective (`OVERUSED_MODIFIER`) |
| similar-names | a "sounds alike" pair with different first vowels (`NOT_ALIKE_TO_A_READER`) | USEFUL (`CONFUSABLE_NAMES`) |
| spelling-variant | a capitalised word inside a sentence (`PROPER_NOUN`) | USEFUL (`OTHER_VARIETY`) |
| banned-words | — | USEFUL: the author's own list (`AUTHOR_LIST`) |
| dialogue-tag-punctuation | no speech verb within three words after the mark (`NOT_A_SPEECH_TAG`) | USEFUL (`TAG_PUNCTUATION`) |
| inclusive-language | in quotation; any word not a slur or loaded term for a race, people or disability, or the generic masculine for humanity (`ORDINARY_IN_FICTION`) | USEFUL for a listed loaded term (`LOADED_TERM`) |
| repeated-words | a grammatical double ("had had", "that that") (`GRAMMATICAL_DOUBLE`) | USEFUL (`SLIP_OF_THE_KEYS`) |

## Limits

- The criteria read one paragraph. A letter or a journal entry spread over several paragraphs is seen only where its
  own paragraph shows it (a salutation, a present-tense passage); the owner's overrule is the correction.
- The corpus is edited, published prose: a rule that catches slips (tense, person, repeated words) finds few true ones
  there, so its measured usefulness is mostly a false-positive count. Its recall is held by its unit tests.
- The rubric's lists are its own, kept apart from the rules' lists on purpose: a change to a rule never changes the
  labels it is measured by.

## Held out (the 5.H-b review)

The rubric in code was written beside the retune, from the same 500 findings, and most of its criteria restate the
retuned rules (a filter word is USEFUL when it is a sense verb, which is what the retuned rule raises; an overused word
when it has a modifier's suffix, which is the rule's own test). So the "after" figures it gives over the main corpus
are high BY CONSTRUCTION and pin nothing. The pin is a held-out evaluation:

- **The text.** `tests/fixtures/prose-corpus/held-out/<id>.txt`: the next whole paragraphs of each novel after its main
  excerpt, to about 12,000 words (`build-corpus.mjs` writes both from the same source files; the test proves no
  held-out paragraph is in the main excerpt). Neither the retune nor the rubric saw it.
- **The labels.** `held-out/labels.json`: every finding the current rules raise there, labelled by hand, by THIS
  document's definition (would an attentive editor holding the book's sheet want the author to look here for the
  reason the note gives?), never by `rubric.ts`. A NOT_USEFUL label says why. The 5.H-b review's reviewer labelled
  them independently of the retune. A rule change that raises a new finding there fails the test until somebody reads
  it in its paragraph and labels it; a label whose finding is gone fails it until removed.
- **The bar.** Every rule held to it is at least 70 % useful there. The rules under it are OPT-IN (computed, shown
  only once the author turns them on for a book), and the test requires the opt-in set to be exactly the rules under
  the bar — so a rule that falls under it is noticed, and one lifted over it may be turned back on.
- **The slip rules** (person, tense, repeated words) catch an author's slip, which edited, published prose does not
  hold: every finding they raise there is a false note, and a rate is no measure. They are held to the count of false
  notes recorded there (each labelled) and to a positive each must still raise.
- **Never tune on it.** A change informed by a held-out finding makes that text training data: say so, and draw a
  fresh excerpt for the next measurement.

Figures (the 5.H-b review, rules v3; `npm run prose:usefulness` prints them with the rubric's agreement):

| Rule | Held out: useful (n) | The rubric agrees | Decision |
| --- | --- | --- | --- |
| banned-words | 100 % (70) | 100 % | on |
| spelling-variant | 96.4 % (28) | 96.4 % | on |
| intensifiers | 94.0 % (116) | 92.2 % | on |
| repeated-openers | 100 % (11) | 100 % | on |
| inclusive-language | 100 % (5) | 100 % | on when the book turns it on (D34) |
| overused-words | 100 % (3) | 100 % | on (low n) |
| filter-words | 54.0 % (113) | 54.0 % | OPT-IN: feelings, idioms ("saw to", "see about it"), inference and load-bearing perception |
| wordy | 56.3 % (16) | 81.3 % | OPT-IN: litotes ("not unlike"), idiom ("pass away the time"), deliberate formality |
| cliches | 57.1 % (7) | 57.1 % | OPT-IN: a literal phrase ("up the creek bed", "back against the wall", "put in a word") |
| person-slip | 0 % (4) | 0 % | a slip rule: four false notes, a poem quoted at a trial (open owner decision) |
| tense-slip, similar-names, dialogue-tag-punctuation, repeated-words | — (0) | — | not assessed; held by their unit positives |
