# Game review: the game wording, the desktop product and the tools it drives

Phases 10 to 19, as decided in D68 to D87 (2026-12-28). Inkquisitor's game side and its desktop edition are built dark.
Nothing of them is released until counsel has answered the questions below that gate it and has signed off the wording,
and 7.H items 1 (the penetration test) and 12 (counsel's trademark sign-off, `docs/launch-reviews/trademark-review.md`)
are recorded.

This file is the brief for counsel and the record of their answer. It is internal and is never published on the help
site. Where it states the law, it states our reading, which is not legal advice.

*Written before the wording exists. Send questions in groups 1 to 7 now. Ask for the sign-off at the end only once the
files named under "What counsel reviews" are written.*

## What the feature does

An author plans a game the way they plan a book: the product asks questions, the author answers, and the answers become
the game's design bible. Code turns that bible into one file, the game spec. Small add-ons of ours, one each for
Blender, Unreal, Unity and Maya, read that file and, after the author has approved a plan, make grey-box levels, data
tables and checked models in the author's own copy of the tool. The author can undo a run. For Unreal and Unity there is
also a small, fixed play kit: code of ours, the same for every author, that goes into the author's finished game so that
a level can be played from its start to an ending (15.7, 16.7).

For Unreal and Unity an author may also switch on one thing that is off at first: a model writes a small piece of game
code for one rule of the game (15.5, 16.5). Our code screens it. The author reads it and approves it before it runs,
first in a scratch project, where our code builds and tests it, and then in their own. No model writes dialogue, quest
text, item text or interface text (D75).

It ships as a desktop application for Windows and macOS, beside the hosted product, which does not change (D69). It runs
on the author's own machine, with the author's own key for the model (D71).

An author can also study a game they may play, to learn how its rules work. They play it and write notes. The notes
become short concept cards in our own neutral words, and a card becomes a question about the author's own game, never
content in it. A tool that reads program files (REA) may be used on the author's own game only (D81, D83).

Every label and question is written by us in neutral words. None is taken from a published design method.
`tests/unit/framework-names.test.ts` scans the wording for such names in the files below as well.

## What counsel reviews

The game wording has files of its own, so that it does not reopen the launch's trademark review and each sign-off covers
its own wording. The list is `GAME_REVIEWED_PATHS` in `src/lib/launch/repo-facts.ts`, and that list is what counts. Most
of these files are still to be written; the subphase that writes each is named:

- `messages/game/en.json`: every string a game page shows (made in 12.1, added to by each later subphase with a page);
- `src/lib/bible/templates/game`: the game kinds, their fields and their relations (12.4, 12.8);
- `src/lib/interview/packs/game`: the interview guidance and its example questions (12.5, 12.8);
- `src/lib/interview/game-personas.ts`: the names of a game's four interviewers (12.5);
- `src/lib/game/readiness`: the labels of a game's own checklist (12.9);
- `src/lib/game/document/headings.ts`: the headings of the design document (12.9);
- `src/lib/game/ink/wording.ts`: the words of ours in a script exported as ink source, which are the blanks left to be
  written and one line saying how many there are (12.9);
- `src/lib/game/wording.ts`: the game wording code gives itself (12.3: the words a condition's sentence is made of);
- `src/lib/game/asset/licences.json`: what each licence an asset may come under allows, in plain words (14.1; its facts are
  for counsel to confirm too);
- `src/lib/game/asset/credits.ts`: the sentences of the `CREDITS.md` file an author downloads for a game (14.6: what was
  recorded of each approved asset; it says nothing of who owns what);
- `src/lib/game/dissection/vocabulary.ts`: the words a studied game is described in (17.1: what a thing is in a game,
  what happens in one and how two things are tied, each with a one-sentence definition of our own);
- `src/lib/game/dissection/role-kinds.json`: which kinds of the author's own bible each of those may stand for, each
  with its reason (17.1);
- `src/lib/game/evidence/play-questions.json`: the questions the play interview asks an author about a game they played
  (17.2: what they did, what it cost and gave, what they felt), with what each may lead to;
- `docs/user/game.md` and the game how-tos, the files of `docs/user/how-to/` named `game-<topic>.md`: the help guides
  (each written by the subphase that builds what it explains).

Two claims in those files are for counsel to read in particular (owner's answer, 2026-12-30): what the Assets page
(`messages/game/en.json`, `assets.bring.library` and `tools.library`) and the guide `docs/user/how-to/game-bring-in-a-model.md`
say of the free library's CC0 files, that they "may be used for anything, and no credit is asked", and the line every
result carries, "From Poly Haven, CC0".

Later subphases add their own files to the list and to this section: the study vocabulary and questions (17.1, 17.2), the
patterns we write (17.7) and the play-test questions (19.1).

Studying games also has a sign-off file of its own, `docs/launch-reviews/game-study-review.md`, whose skeleton 17.1
writes: counsel's answers on what may be opened go there, cell by cell.

Counsel also reads the three letters in `docs/game/letters/` with group 4, and the marking table of 19.3 with group 5.

## The release waits for this sign-off

`GAME_RELEASED` in `src/lib/game/release.ts` is false. A test, `tests/unit/game/release.test.ts`, refuses any commit
that sets it true unless, at that commit (`gameReleaseRefusals` in `src/lib/launch/game-release.ts`):

1. the newest row of the Sign-off table below names counsel, the date, the commit reviewed and the changes asked for,
   and, when changes were asked, the pull request that made them;
2. that commit is in the history of the commit being released, and nothing in `GAME_REVIEWED_PATHS` has changed since;
3. the penetration test (7.H item 1) and counsel's trademark sign-off (7.H item 12) stand.

A question group may gate less than the whole. An answer is needed before:

| Group | Gates |
|---|---|
| 1 Studying games | the release of Phase 17, which also has a sign-off of its own, cell by cell (`docs/launch-reviews/game-study-review.md`, made in 17.1) |
| 2 The desktop product's papers | the first public desktop build |
| 3 The sentence about the author's own model key | the release of 11.4 |
| 4 The makers' clauses | what each letter gates (`docs/game/letters/README.md`) |
| 5 Marks on generated assets | 19.3 |
| 6 Security reports | the release of 11.8 |
| 7 The canvas library's licence | the first public desktop build |
| 8 The game wording | this file's sign-off |

## Questions for counsel

Each is a yes or no question unless it says otherwise. "Until answered" is what the product does meanwhile.

### 1. Studying games (D81, D83; before the release of Phase 17)

The rule table, with its sources, is section 3 of `docs/game/research/re-rights-lanes-settlement.md`. The product's
position: anyone may study a game by playing it and writing notes; files are opened only for the author's own game; a
protected file is never opened, whoever owns it. The table has 45 cells: nine acts by five grounds. This is the table as
17.1 builds it:

| Act | The author's own game | With written permission | Open source | Public domain | Someone else's commercial game |
|---|---|---|---|---|---|
| Play and take notes | ALLOW | ALLOW | ALLOW | ALLOW | ALLOW |
| Screenshots and video | ALLOW | OWNER | OWNER | OWNER | COUNSEL |
| Loose plain-text files | ALLOW | OWNER | OWNER | OWNER | COUNSEL |
| Official mod kit, editor or data dump | ALLOW | OWNER | OWNER | OWNER | COUNSEL |
| Unencrypted container data | ALLOW | OWNER | OWNER | OWNER | COUNSEL |
| Names and strings in compiled files | ALLOW | OWNER | OWNER | OWNER | REFUSE |
| Decompiled code | ALLOW | OWNER | OWNER | OWNER | REFUSE |
| Saved games | ALLOW | OWNER | OWNER | OWNER | COUNSEL |
| Encrypted or protected files | REFUSE | REFUSE | REFUSE | REFUSE | REFUSE |

ALLOW: may be done once Phase 17 is released. OWNER: refused until the owner widens D81. COUNSEL: refused until counsel
signs off that cell. REFUSE: always refused, with no switch.

**The table as a whole**

1. Is each of the 45 cells right? Please answer cell by cell: a yes opens nothing by itself, since a cell waiting for
   counsel opens only through the sign-off file of 17.1. The research says ALLOW in the public domain column; the
   product is stricter there, because D81 opens files of the author's own games only. *Until answered: every cell marked
   COUNSEL or OWNER is refused.*
2. The research puts five rules above the table. Are they right? The strictest cell counts when a game mixes grounds (a
   paid plug-in inside the author's own game). Online play, servers and other people's data are out. No tool runs on a
   game with anti-cheat. A duty not to look (a job, a confidentiality agreement) overrides every ALLOW. An employee's
   game is the employer's, so it counts as written permission and not as an own game. *That is what the product does.*

**Playing and writing notes**

3. May an author study a bought commercial game by playing it and writing notes, for a commercial product of their own,
   when the game's licence says "personal, non-commercial use"? We rely on the Software Directive 2009/24, Article 5(3),
   the Bulgarian Copyright Act, Article 71(2), and *SAS Institute* (C-406/10). *Until answered: built, not released.*
4. Is that also true for the parts of a game that are not a program: its story, its levels, its look? *Until answered: a
   card holds ideas and structure only, never expression.*
5. May we offer it to an author in the United States, or under a licence governed by United States law, after *SAS v
   World Programming* (4th Circuit, 2017)? *Until answered: offered outside the EU only with a notice.* If yes, please
   write the notice. Until then the page says: "The rules where you live may differ. Ask someone who knows them."
6. May an author keep screenshots or clips of a commercial game as private evidence? *Until answered: refused. A note
   may only point at a picture that stays where it is.*

**Files of the author's own game**

7. Is a build the author made, or that their company owns, enough ground to open its files and read its own compiled
   code? *Until answered: allowed for the author's own code only.*
8. Must the engine, paid plug-ins and other people's code inside that build be left out? *Until answered: left out.*

**Files of other people's games**

9. May the app read a commercial game's plain, unprotected data files when its licence does not forbid data mining?
   *Until answered: refused.*
10. Are item and number tables that a studio invented outside the database right (Directive 96/9; *British Horseracing
    Board*, C-203/02), and may the licence then forbid copying them (*Ryanair*, C-30/14)? *Until answered: no table is
    read, and a card may say how costs grow but never hold the numbers.*
11. Is a sentence in a licence a valid reservation against data mining under Directive 2019/790, Article 4(3)? *Until
    answered: every ban, and silence, counts as one.*
12. May an official mod kit be used for commercial design study without the owner's consent? *Until answered: refused.*
13. May an author open their own saved game from a commercial game? *Until answered: refused.*
14. May files be opened with the owner's written permission, or when code and artwork are under an open licence? *Until
    answered: refused, and it also needs an owner decision that widens D81.*
15. Are we right to refuse the names, strings and decompiled code of a commercial game always, with no switch? *That is
    what the product does.*

**Protected files and tools**

16. Are we right to refuse an encrypted or protected file for every game, the author's own included, and to offer no
    field for a key? *That is what the product does.*
17. Does an unusual but unencrypted packing count as protection? *Until answered: treated as protected.*
18. Is offering the author a download of REA, a public tool that reads program files, from its own public registry,
    "providing" a tool in the sense of Directive 2001/29, Article 6(2), or of the Bulgarian Act, Article 97(7)? *Until
    answered: offered only on the page for the author's own game.*
19. Does any act we allow, or our company as the supplier, fall under Articles 172a, 319a or 319b of the Bulgarian
    Criminal Code? *Until answered: every act waiting for counsel stays shut.*

**What we keep and what we say**

20. Is it enough that what an author learns about someone else's game is kept in its own tables, under its own key, in
    the same database, and never reaches the model calls that work on their own game? *Until answered: built so, and
    described as a wall inside one database, never as a "clean room".*
21. Is the author's own statement about their right to study the game enough for us to rely on? What would prove "my own
    game" or "written permission", and does a false statement protect us? How long should we keep it? *Until answered:
    kept until the study is deleted, with the line "Inkquisitor records your answer. It cannot check it."*
22. May we show an author that a game mechanic may be under a patent? *Until answered: no patent notice of any kind.*

### 2. The desktop product's papers (D85)

1. Please draft the licence words, the end-user terms and the options for the seller and the price. The owner picks.

### 3. The sentence about the author's own model key (D71)

In the desktop edition the author brings their own key for the model provider. The app shows this where the key is
entered and at the first interview:

> What you send to the model goes to the provider under your own account and your own terms with them.

1. May the app rely on this sentence, or must it say more: how long the provider keeps the text, whether it may train on
   it, who is the controller of any personal data in it?
2. Does our privacy page need a section for the desktop edition?

*Until answered: the sentence is a draft, and the desktop edition is not released.*

### 4. The makers' clauses (D77, D79, D80)

The letters ask each maker. These are the same points for counsel, who should read the original pages. We could not open
Autodesk's.

1. Unity, Terms of Service 17.2(gg): is Unity's own documentation page on shipping commands inside a package the "prior
   written authorization" the clause asks for? The clause accepts authorisation given "through ... Documentation".
2. Unity, 17.2(ff) and the definition of "Authorized Agentic Access" in section 26: is a run that a model planned, the
   author approved and our app started through the author's own Unity CLI an agent "that you operate"?
3. Unity, 17.2(p) and (q): is a product that plans a game with its author, and prepares a first level in Unity, "similar
   to" or in competition with a Unity offering?
4. Unity, 17.2(gg) again: does a private trial on our own machine already need the authorisation? The clause says
   "develop, distribute, or use".
5. Autodesk, General Terms 8.3: does a Maya module and a batch worker, sold with a commercial product, need a separate
   developer licence?
6. Epic, Unreal Engine EULA section 7: is our plug-in, in Python, with none of Epic's code, an "Engine Product"? Is our
   desktop app one? If so, must either say it is "a fork of Unreal Engine"?
7. Epic, section 7 again: is the play kit for Unreal an "Engine Product"? It is our own C++ source under the MIT
   licence. It uses the engine's headers, and it is copied into the author's project and compiled there. So are the
   table definitions of 15.5.
8. Unity: does an answer about typed commands in the Editor also cover the play kit for Unity, which runs inside the
   author's finished game?
9. Are the folder licences right (D80): GPL-3.0-or-later for the Blender part, which runs as a separate program and
   shares only files with ours, and MIT for the parts that go into an Unreal, Unity or Maya project, the play kits
   included?
10. Unity and Epic: does it change any answer here that a model may write a small piece of game code, which the author
    reads and approves (15.5, 16.5), and that names, compiler messages and test results from the project are then sent
    to the author's model provider?

*Until answered: see `docs/game/letters/README.md`.*

### 5. Marks and disclosure on generated assets (D87; before 19.3)

Our reading of the duty to mark what a model made is the table below, which 19.3 puts into code with a source for each
row. The mark is a hidden one in the picture, and a signed record in the file where the format can hold one.

| Row | What a model made | Do we mark it? |
|---|---|---|
| a | A finished picture, concept art, a texture | Yes |
| b | A texture inside a model file (Q16) | Yes, until counsel says otherwise |
| c | Sound, voice (none is made in this version) | Yes, when a later subphase makes any |
| d | The shape of a model alone | No duty as we read it; a note in the file |
| e | Code, settings, layout data, labels | No |
| f | A graphic of icon size: 128 pixels or less on its longer side | No |
| g | A picture taken in the engine or rendered from the scene (no model made it) | No |

1. Is each row right? *Until answered: built as in the table.*
2. Row b: must a texture carry a mark when it sits inside a model file, which cannot hold a signed record? Row f: is 128
   pixels a safe limit for an icon? No text gives a number; it is our own reading.
3. May a map that an engine reads as numbers (a normal map, a mask) go unmarked inside when the mark changes the
   numbers, with a note in the model file instead?
4. Is our duty met by the files we hand over, when an engine's import then removes the mark?
5. Is the statement for a game store, which the app builds from the record of where each asset came from, one an author
   may rely on?
6. An author may bring in a model that somebody else made under a share-alike licence (Creative Commons
   Attribution-ShareAlike). Before they approve it the app asks them to tick one sentence: "If you change this asset and
   give the changed copy to anyone, that copy may have to carry the same licence." What does such a licence mean for the
   whole game that the model is in, sold as one product? Is the sentence enough, and may the app say more? Until counsel
   answers, no page says anything about the whole game.

### 6. Reports of security holes (Regulation (EU) 2024/2847; before the release of 11.8)

The desktop edition is a product with digital elements that people install.

1. Do our two dates hold: the duty to report has applied since 2026-09-11, and the rest applies from 2027-12-11?
2. Who must report, and may the person who files a report act through a deputy?
3. Does the first report have to be made within 24 hours of learning that a hole is being exploited? What has to follow
   it, and when?
4. What must the public contact page say, and in which languages?
5. Is it enough to state one support period of five years, with free security fixes?
6. Is the product in the ordinary class, though it contains a browser engine?
7. Does adding a tool bridge, or REA, to a released app make it a new product under the Regulation?

### 7. The canvas library's licence (D1)

The story maps use tldraw 3.x under its own licence, with its watermark left on. That licence allows it to be bundled
with our product and asks for "a verbatim copy of this License in any distribution of the Software".

1. In an installed desktop program, is anything needed beyond the word-for-word copy in the installer and the visible
   watermark?
2. Must the end-user terms repeat any of its conditions?

### 8. The game wording

1. Is any kind, field, relation or question close enough to a published game-design method's own labels to be a problem,
   even without its name?
2. The product names Blender, Unreal, Unity and Maya in its own text and says it is not connected with their makers. Is
   that enough, with no logo used?
3. Is anything needed in the terms of service, the privacy policy or the help site?

## Sign-off

The game release test reads the last row of this table AS COMMITTED (at HEAD, never an uncommitted edit),
with the launch checklist's rules for the trademark brief: counsel's name (never an email address), the date
(`YYYY-MM-DD`), the commit reviewed (a git hash), the changes asked for (`none` when none) and, when changes were asked,
the pull request that made them (an https URL). The commit must be in the history of what ships, and nothing counsel
reviewed (the files listed above) may change after it: a later change means the sign-off no longer covers what ships,
and counsel reviews again. Keep the column order.

| Counsel | Date | Commit reviewed | Changes asked for | Done (pull request) |
|---|---|---|---|---|
| | | | | |
