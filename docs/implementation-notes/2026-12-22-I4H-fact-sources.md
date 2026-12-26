# 2026-12-22 — I4.H: where each explained fact comes from

**Commit:** see the pull request (branch `claude/pensive-dirac-pp9s3j`).

## Design

The Continuity page's "Why these facts were checked together" (I4) showed each witness pair as its two facts' statements.
I4.H's remaining item was their sources. The page now says, under each fact, where it came from, linked where a page
exists:

| Fact kind | Shown as | Link |
| --- | --- | --- |
| `BIBLE_VERSION` | the bible entry's name | the element page |
| `RELATION_VERSION` | "the link between A and B" | the element page of the end that declares the relation |
| `SOURCE_CHUNK` | the source file's name, book or series | the book's Sources page (it lists the series sources it draws on) |
| `SCENE_TEXT` | the scene's title, or "an untitled scene" | the scene editor; a scene in Recently deleted is named, not linked |
| `AUTHOR_RESOLUTION` | "your explanation of a contradiction you resolved" | none |
| a source row gone, or a kind not known | "no longer in the book" | none |

The source comes from the read the page already made of the pair's facts: `ContinuityFactRepository.liveStatements`
now selects the fact's `element`, `relation` (with both ends' names), `source` (file name and library scope) and `scene`
relations beside the statement, and the pure `explanationSourceOf` maps the row to a tagged union
(`ExplanationFactSource`). The read stays bounded by the pair ids, adds no statement when nothing is explained, and adds
a fixed number of statements otherwise, so the continuity load test's equal statement counts at 1,000 and 2,000 facts
still hold.

## Files

| File | Role |
| --- | --- |
| `src/app-layer/repositories/continuity.repository.ts` | `ExplanationFactSource`, `explanationSourceOf`, `liveStatements` with its relations |
| `src/app-layer/usecases/continuity.ts` | `SelectionFactView.source` |
| `src/components/continuity/SelectionExplanation.tsx`, `ContinuityPage.tsx` | the source line under each fact, links through `APP_ROUTES` |
| `messages/en.json` | `continuity.selection.source.*` |
| `docs/user/continuity.md`, `docs/reasoning/ROADMAP.md`, `docs/reasoning/Review.csv` | the help paragraph; I4.H closed |

## Decisions

- **Names only.** The source line shows an entry's name, a relation's two end names, a file name and a scene title. No
  field value, quote or note: the pair already shows the statement, and a quote is the source text the page does not
  otherwise show here. The file name and scene title are encrypted at rest and are decrypted by the same extension that
  shows them on the Sources and manuscript pages.
- **Unknown is said, never guessed.** A fact whose source row is gone (a cascade normally takes the fact with it, so this
  is a guard, not an expected path) or whose kind is new reads "no longer in the book" rather than a default.
- **A deleted scene is not linked.** Its facts are kept for its restore, but its editor answers 404, so the link would
  lead nowhere. Since 24 December 2026 (K2) the fact's statement is withheld too until the scene is restored: this note
  had not considered that it still showed the deleted scene's words. The scene's name stays.
- **The relation links to its declaring end.** A relation has no page of its own; its fields are edited from either end's
  element page, and the declaring end is the one the bible stores it under.
- **Prefix and link, not rich text.** The line is a translated prefix and a `Link`, not one `t.rich` sentence: the
  rendered tests' next-intl mock strips rich-text tags, which would have hidden the links from the test that checks them.
- **Row-level security and the book scope apply unchanged.** The relations are read inside the same workspace
  transaction; another workspace, and a collaborator granted another book, read neither the facts nor their sources
  (`tests/integration/continuity-explanation-sources.test.ts`).
