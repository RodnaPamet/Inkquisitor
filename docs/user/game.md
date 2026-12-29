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

## Finding, earning and paying

- **found in** is for things that lie in a level or an encounter.
- **earned from** is for what is paid out for winning or finishing. It can hold how many, and how often in every
  hundred times.
- **converts to** holds how much of the first makes one of the second.
- **pays for** holds the price.
- **Rarity** is how special an item should feel. It never sets how often one turns up.

A figure you have not decided stays empty. Empty means not decided; it is never read as zero.

## The words the player reads

**Name shown** and **Text shown** are the words a player reads on the screen. They are yours: nothing writes them for
you. An encounter's choices and a quest's steps are your notes, not words the player reads.

## The game spec, for the tools you build in

A game's **Exports** page has two exports a book has not, on the same plans as the EPUB and the print interior:

| Export | What you get |
|---|---|
| **Game spec (JSON)** | One file a tool can read: every entry of the game with its figures and choices, the words the player reads, the links between entries, and what each door or quest needs. |
| **Game spec (Markdown)** | The same spec as tables, for reading. A tool reads the JSON file, never this one. |

This is a **draft format**. It may still change, and nothing reads it yet.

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

## What does not work for a game yet

- **Interviews** ask about the story's entries only. An entry of the game has no **Enrich**, and its card no
  **Grill me**.
- **The stress test and the gap hunt** are not available for a game. Their page says so, and nothing is charged.
- **Research** can be about the story's entries, not the game's.
- **Facts** are read from the story's entries only.

A game has no Readiness page, no submission materials, no manuscript import and no prose checks.
