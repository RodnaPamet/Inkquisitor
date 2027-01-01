# Planning a game

A project can be a **game** instead of a book. Its bible holds the story, with the same characters, settings and plot
beats a book has, and beside it the game: what the player does, the spaces they do it in, and what they find, earn and
fight there.

Games are still being built, and making one is not open to everyone yet. Where it is open, **Books → Book** asks
whether you are making a book or a game. That choice cannot be changed later. A game's text is called its **Script**.

## The game's page

The page shows two groups of cards.

**The game** holds these kinds. An empty one says what it is for.

| Kind | What it holds |
|---|---|
| Core loop | The short round of play the player repeats, why they repeat it and how long it takes |
| System | A set of rules the game runs all the time, such as crafting, weather or trade |
| Mechanic | One thing the player does and the rule that answers it |
| Resource | Something the player holds an amount of, gains and spends |
| Ability | Something the player can do once they have it |
| Item | A thing the player finds, carries or uses |
| Enemy | Something that fights or hinders the player: how it behaves and how to beat it |
| Level | A space the player plays through, its goal, its size and its place in the game |
| Encounter | One situation the player has to deal with inside a level |
| Quest | Something the player sets out to do, in steps |
| Asset | One thing to be made for the game: a model, a picture, a sound or an effect |

**The story** holds the kinds a book has. See [Your books and their bible](the-bible.md) for those, and for adding,
editing, linking, restoring, exporting and importing entries: all of it works the same way here.

## The game's entry and the story's

Some things are in both groups, and each has its own entry.

- An **item** is a thing as it is played with; an **object** is the thing as the story tells of it. Join them with
  **is in the story as**.
- A **level** is a space as it is played; a **setting** is the place as the story knows it. Join them with **set in**.
- An **enemy** is how it plays; a **character** is who it is. Join them with **is in the story as**.
- A **system** is how the game works; a **world rule** is a law the people in the story live by. A mechanic can
  **obey** a world rule.
- An **asset** is the thing that gets made. It **depicts** a character, a setting or an object.

You need both entries only when there is something to say on both sides.

## Doors, locks and what opens them

- **leads to** goes from one level to another, one way. A door used both ways is two links, one from each level.
- **What it needs**, on that link, is what this exact door needs: an item or a resource in hand, a quest finished, a
  level reached. Two doors side by side are one link; put what each needs under **Any of**.
- **opens** goes from an item, an ability, a resource or a level to a level or a quest. It means any way in, and does
  not say which door.
- A quest has its own **What it needs to start**.

If an entry a door needs is deleted, the door says so. It is never treated as open.

Four maps draw all of this: [Use a game's maps](how-to/game-maps.md).

To see whether every level can be reached, and whether a key lies behind its own door, open **Does it hang together** on
the game's page. See [Check that a game hangs together](how-to/game-structure.md).

## Finding, earning and paying

- **found in** is for things that lie in a level or an encounter.
- **earned from** is for what is paid out for winning or finishing. It can hold how many, and how often in every
  hundred times.
- **converts to** holds how much of the first makes one of the second.
- **pays for** holds the price.
- **Rarity** is how special an item should feel. It never sets how often one turns up.

A figure you have not decided stays empty. Empty means not decided; it is never read as zero.

To see what these figures come to over many rounds, and whether anything can never be paid for, look under **Does the
money add up** on the **Does it hang together** page. See [Check that a game hangs
together](how-to/game-structure.md).

## The words the player reads

**Name shown** and **Text shown** are the words a player reads on the screen. They are yours: nothing writes them for
you. An encounter's choices and a quest's steps are your notes, not words the player reads. The one place the choices are
written out is [your script as ink source](#the-script-as-ink-source), as you wrote them.

## The game spec, for the tools you build in

A game's **Exports** page has two exports a book has not, on the same plans as the EPUB and the print interior:

| Export | What you get |
|---|---|
| **Game spec (JSON)** | One file a tool can read: every entry of the game with its figures and choices, the words the player reads, the links between entries, and what each door or quest needs. |
| **Game spec (Markdown)** | The same spec as tables, for reading. A tool reads the JSON file, never this one. |

This is **version 1** of the format, and it no longer changes: a tool written against it keeps working. Anything that has
to change later will be a version 2, beside this one. A later release may still add a new kind of entry or of link. A tool
should leave out the rows of a kind it does not know, say how many it left out, and go on.

When you choose one, you also choose:

- **Language of the words players read**, as a short code such as `en`, `de` or `pt-BR`. It says what language you
  wrote them in. Nothing is translated.
- **Design notes**: leave them out, which is what the page starts with, or put them in. They are the text you wrote for
  yourself, such as how an enemy behaves or why a door matters.

**This file holds your names and the words players read. In a public repository, everyone can read them.** The page says
so, and asks you once for each game to say you have read it.

What the file does with what you have not written, and with what it leaves out:

- An empty field is in the file as `null`. It means not decided. It never means zero, and never means open.
- Summaries, links that only say **related to**, entries of your own kind and story entries that no game entry points at
  are left out. So are design notes, unless you put them in. The file counts each.
- Your script, interviews, comments, sources and people's names are never in it.

If a door, a quest or an exit needs an entry you deleted, no spec is made. The page names each one, with a link to where
you change it.

Exporting the same game twice, with the same choices, gives the same file. The file's name carries the start of its
fingerprint, so two files with the same name are the same spec. If you rename an entry, its id in the file stays, so a
tool can tell it is the same thing.

## How far the design is, and milestones

A game's **Readiness** page lists, stage by stage, what the design holds and what it still lacks: Concept, Systems,
Content, Production and Vertical slice. It is worked out from the bible each time you open it, with no score. Under it you
can **mark a milestone**, which records the whole design as it stands and later shows what changed since.
[See how far a game's design is](how-to/game-readiness.md) says what each item means.

## The design document

On the **Exports** page a game has a **Design document**, as Markdown, as a Word file or as a PDF. It is your bible
printed in order, never a second document to keep in step:

What this game is · What the player does again and again · Systems and rules · What is counted · Abilities and items ·
Enemies · Places and the ways through · Encounters and quests · The world and its people · How it looks and sounds · What
must be made · Limits · Still open.

- Every section is always there. One with nothing in it says "Not written yet".
- Every entry carries its kind, its state and its version. Figures carry their units. What a link needs is written with
  the names of the entries, as they were when the document was made.
- **Still open** lists the core fields that are empty, the entries opened by more than one thing where you have not said
  how they combine, and anything that needs an entry that was deleted.
- The only words in it that are not yours are the headings and the labels of the fields.
- All three forms are made from one recorded version of the game, so they hold the same entries.

A game with no entry of its own has no design document yet. The Markdown form is on every plan, as a novel's Markdown
is; the Word and PDF forms are on the same plans as the game spec.

## The script as ink source

A game's **Exports** page can also write your script as **ink source**: a zip of `.ink` files you can open in an ink
editor and go on writing. Ink is a scripting language for branching stories.

- There is one knot for each **encounter**. Its name is made from the encounter's id, so renaming the encounter never
  changes it.
- An encounter's lines are the scenes of your script that are linked to a beat the encounter **plays out**, in the order
  of the script, one line for each paragraph.
- A paragraph that begins with a character's exact name and a colon, such as `Mara: Open up.`, is marked as that
  character's line. The name stays in the line. A name two characters share marks nobody.
- So is a paragraph that begins with an @-mention of a character and a colon, such as `@Mara: Open up.`. The mention
  knows which character it is, so it marks that one even when two share the name, and still does after the character is
  renamed. The `@Mara` stays in the line. A mention of anything that is not a character marks nobody, and so does a
  mention later in the paragraph or one with no colon straight after it.
- The encounter's **choices** become the choices, in your words.
- Nothing is written for you. What comes after a choice is a marked blank, such as `[to be written: after choice 2]`, and
  an encounter no scene plays opens with `[to be written: what happens]`. The Exports page says how many blanks the file
  holds.
- Encounters that **serve** a quest are in that quest's file. The others are in `encounters.ink`, and `main.ink` brings
  them all together.
- A quest's file is named by the quest's **address**, made from its name when it was created and shown under its summary
  on the quest's page, where you can change it (small letters, digits and single hyphens). Windows keeps a few names for
  its devices (`con`, `prn`, `aux`, `nul`, `com1` to `com9`, `lpt1` to `lpt9`), and cannot open a file called, for
  example, `quests/con.ink`. Such a file is written all the same, and the Exports page names the file and the quest it
  belongs to. Changing the quest's address on its page and exporting again fixes it. Renaming the quest does not change
  its address.

Your words are never changed to fit. Where a line holds something ink would read as its own, such as an arrow, a brace or
a web address, it is written so that ink prints it as you wrote it. Every export is compiled and played back to prove
that, before the file is kept. Two things ink does by itself: it prints a run of spaces as one space, and it has no bold
or italics, so those marks are left out and their words kept.

A game with no encounter has no ink source yet. Each choice must be one line. A script of more than about 5,000 lines
cannot be played back in one check, and is not exported.

The file is made from a recorded version of the game and of the scenes it holds, so it can be made again, the same, for as
long as that version is kept. Once a scene in it has been deleted and has left **Recently deleted**, it cannot be made
again from that version: export it anew.

The ink source is on the same plans as the game spec.

## Starting a game from a novel

A book's bible can be copied into a game, once, while the game holds no entry yet.

1. On the book's page, export the bible as Markdown.
2. On the new game's page, choose **Import** and give it that file.

Characters, settings, factions, world rules, the timeline and every other entry arrive as new entries of the game, with
their fields and their relations. The book's target length and the author name as published are left out, because a game
has neither, and the import says so. The manuscript does not come.

**This is a copy. Later changes in the book do not follow.** The book itself is not changed. A game that already holds an
entry refuses the file and nothing is written, and a game's bible never imports into a book.

## Linking your engine's project folder

**This is not open yet.** It comes with the desktop version. This is what will happen in the folder, so that you can
decide with your eyes open.

Before a step changes your project, Inkquisitor makes a copy of it, so that you can go back. Every file is copied unless
you say otherwise.

If the project is in Git, you are asked one question: **I trust the files of this project**. Until you say yes, Git is
never started on it, and everything is copied. With a yes:

- Git is asked what changed since your last commit.
- A file that is exactly as your last commit has it, and that the step does not plan to change, may stay in Git instead of
  being copied.
- For that, **a small mark is written into the project's `.git`**: a reference named `refs/inkquisitor/pin/`, followed by
  the copy's number. It makes Git keep that commit, even if you rewrite or delete it afterwards. Your branches, your
  stashes, what you staged and your files stay as they are.
- The mark is taken away when its copy is deleted. If you say no again, everything a copy still needs is copied out of Git
  first, and then the mark goes. If you let the folder go, or delete the game for good, it goes within the hour, or when
  the app next starts.
- `git push --mirror` sends every reference, this one too. An ordinary `git push` does not.

If you move or delete `.git`, the old content of a file that was left there may be gone with it. You are then told which
files cannot come back. All the others still can.

### When a going back was cut off and its copies are gone

If the app stops while your project is being put back, it finishes that the next time it starts. It needs the copies for
it. If they are on a disk that is not connected, connect it, then choose **Look again**.

If the copies are gone for good, it cannot be finished, and nothing new starts on that folder. This is the way out:

1. Close every program that has the project open, and rename the project's folder.
2. Choose **Look again**. The folder is now shown as not found.
3. Choose **Let go**.
4. Link the folder again, under its new name.

The project is then as it was left: part of its files are back, and others are not. Files that were being moved are inside
it, in `.inkquisitor/local`, in a folder whose name begins with `rollback-`. They are not deleted.

## Interviews about a game

Every entry of a game can be asked about, its own kinds as well as the story's: **Enrich** on an entry, **Grill me** on
a card and **Grill this** on a map. The questions are made for a game. For a figure they ask for the number and why it is
that number; for what opens a way they ask what the player must have, and whether all of it is needed or any one of it;
for a name or a line the player reads they ask for your exact words and never suggest any.

A game is questioned by its own four interviewers, the **Player**, the **Systems Designer**, the **Producer** and the
**Playtester**, and by the **Socratic** one. The book interviewers and the panel are a book's, and a game is not offered
them; an interviewer your workspace starts every book with is left out of a game's interview.

On this server a game's interviews may not be available yet: each kind's questions are checked before they are offered,
and until they have passed the interview says it cannot start.

## What does not work for a game yet

- **Answers about the game's own entries** are kept, but not yet turned into proposed changes: the review page says the
  round was not reconciled, and it can be asked for again later. Answers about the story's entries are turned into
  proposals as in a book.
- **The stress test and the gap hunt** are not available for a game. Their page says so, and nothing is charged.
- **Research** can be about the story's entries, not the game's.
- **Facts** are read from the story's entries only.

A game has no submission materials, no manuscript import and no prose checks.
