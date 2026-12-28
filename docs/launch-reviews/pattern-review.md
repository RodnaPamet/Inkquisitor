# Pattern review: the story-pattern wording

Phase 8, as decided in D51, D61 and D65 (2026-12-27). Inkquisitor's story-pattern feature is built dark and released
only once counsel has signed off its wording below, 7.H items 1 (the penetration test) and 12 (counsel's trademark
sign-off, `docs/launch-reviews/trademark-review.md`) are recorded, and 8.H has closed.

This file is the brief for counsel and the record of their answer. It is internal and is never published on the help
site.

## What the feature does

The pattern feature breaks works of fiction into reusable building blocks: roles (who or what takes part), moves (what
happens, each a typed event with named parts), ties (kin, a guest bond, an oath, a debt, …) and constraints (this
before that, these two different, this inside a told story). Every occurrence cites the passage it was read from. An
author can then recombine blocks from several works into their own book's structure, as proposals they accept one by
one. The built-in catalogue is read from two works, the *Odyssey* and the *Divine Comedy*, in the translations its
provenance names.

Every label and definition in its vocabulary is written by us in neutral words, and none is taken from a published
framework, a motif or tale-type index, or a site's trope names. What a model writes about a passage (a gloss), and the
labels and definitions it proposes for a pattern, are held to `src/lib/patterns/label-refusals.ts` (8.1). That list
refuses:

- a tag the model was shown, the prompt's own record of an entity or an occurrence;
- the framework names the launch's brief lists;
- the multi-word stage, beat and plot labels of named methods;
- the multi-word function names of the English translation of Propp;
- the number shapes of the tale-type and motif indexes;
- in a label or a definition only, the scholarly terms of question 3.

The framework names themselves are applied through a copy of the launch's list (`src/lib/patterns/framework-names.ts`)
that a test holds equal to it, so counsel reads the names once, in the launch's brief; `label-refusals.ts` spells none
of them. It also lists, with why, the single common words and ordinary renderings it leaves usable (review finding 3
of `docs/patterns/ROADMAP.md`), Harmon's eight single-word steps among them. A gloss is held to the list as question 5
describes. Our own pattern wording is held to the same names, D61's among them: `tests/unit/framework-names.test.ts`
scans every file below the day it lands.

## What counsel reviews

The pattern wording is `PATTERN_REVIEWED_PATHS` in `src/lib/launch/repo-facts.ts`, kept apart from the launch's
trademark review so that each sign-off covers its own wording:

- `messages/patterns/en.json`: every string a pattern page shows (8.2);
- `src/lib/patterns/vocabulary.ts`: the role kinds, the move codes with their labels, definitions and provenance, the
  tie codes and the constraint kinds (8.0);
- `src/lib/patterns/relations/`: the reviewed tables that join the vocabulary to the book bible's kinds, fields and
  relation types (8.0, and later subphases' own tables);
- `src/lib/patterns/catalogue/patterns.json`: the built-in catalogue's patterns (8.2);
- `src/lib/patterns/wording.ts`: the questions the pattern generator words itself (8.4);
- `src/lib/patterns/label-refusals.ts`: the labels, definitions and glosses refused in what a model writes (8.1);
- `docs/user/patterns.md` and the pattern how-tos, the files of `docs/user/how-to/` named `patterns-<topic>.md`: the
  help guide (8.H).

The pattern sections of the public pages (the privacy page, the terms and the AI-use page, written in 8.5b and signed
off in 8.H) are kept in `messages/patterns/en.json`, so counsel reviews them with this brief.

The launch's trademark brief also carries, for counsel, the names D61 sends to counsel rather than refusing (Story
Spine, MICE Quotient, They Say / I Say, Vogler's "Herald" and "Shapeshifter", bare ATU or motif numbers) and the table
of move labels that coincide with a framework's own.

## The release waits for this sign-off

`PATTERNS_RELEASED` in `src/lib/patterns/release.ts` is false. A test, `tests/unit/patterns/release.test.ts`, refuses
any commit that sets it true unless, at that commit (`patternReleaseRefusals` in `src/lib/launch/pattern-release.ts`):

1. the newest row of the Sign-off table below names counsel, the date, the commit reviewed and the changes asked for,
   and, when changes were asked, the pull request that made them;
2. that commit is in the history of the commit being released, and nothing in `PATTERN_REVIEWED_PATHS` has changed
   since it;
3. the launch record holds a passing penetration test (7.H item 1) and counsel's trademark sign-off stands in the
   Sign-off table of `docs/launch-reviews/trademark-review.md` (7.H item 12, which the launch record holds no entry
   for), each judged as the launch checklist judges it.

## Questions for counsel

1. Is any move, role, tie or constraint label close enough to a published framework's own labels to be a problem, even
   without its name? The trademark brief's table lists the labels that coincide.
2. The catalogue cites passages of two public-domain works in named translations: is anything needed beyond naming the
   translator and the citation beside each passage?
3. The scholarly terms the vocabulary stands near (katabasis, nekyia, nostos, xenia, contrapasso, type-scene, ring
   composition, frame tale) are never product labels; a model may use one in a gloss but never in a label or a
   definition (`label-refusals.ts`). D61 also has each credited in the developer documentation with the scholars'
   names. `docs/patterns/scholarly-terms.md` credits each term a source attributes to a scholar: type-scene, ring
   composition and contrapasso. It records the other five as terms no scholar coined, naming the studies where each
   is used and never as its source: katabasis, nekyia, nostos and xenia, Greek words of the poems' own culture, and
   frame tale, the English rendering of a German critical term (the owner's decision of 2026-12-28). Is that enough?
4. Anything for the terms of service, the privacy policy or the help site.
5. A gloss describes a passage in plain English, so the refusal list holds it less tightly than a label or a
   definition (`GLOSS_STRICTNESS` in `label-refusals.ts`, set by the owner's decision of 2026-12-28). In a gloss the
   list leaves alone words the quoted passage itself holds (a framework name, a stage or translator phrase, an index
   number the passage says), never a tag the model was shown. It also counts an ordinary English phrase that a method
   uses as a stage name ("the road back", "all is lost", "a difficult task") only when the phrase is written as a
   name, in quotation marks or in Title Case. Labels and definitions are held strictly. Is that enough?

## Sign-off

The pattern release test reads the last row of this table AS COMMITTED (at HEAD, never an uncommitted edit), with the
launch checklist's rules for the trademark brief: counsel's name (never an email address), the date (`YYYY-MM-DD`), the
commit reviewed (a git hash), the changes asked for (`none` when none) and, when changes were asked, the pull request
that made them (an https URL). The commit must be in the history of what ships, and nothing counsel reviewed (the files
listed above) may change after it: a later change means the sign-off no longer covers what ships, and counsel reviews
again. Keep the column order.

| Counsel | Date | Commit reviewed | Changes asked for | Done (pull request) |
|---|---|---|---|---|
| | | | | |
