---
name: craft-resource
version: 1
kind: RESOURCE
coverage:
  - shown_name
  - purpose
  - start_amount
  - cap
  - lost_on_failure
description: "Questions a resource the player gains and spends: what it is for, the name the player reads, how much they start with, its cap and what failure costs."
---

# Resource

## Purpose

A resource entry records something the player has an amount of: gold, ammunition, stamina, favour. The author is designing a game, so a resource is judged by what spending it lets the player do and what running short of it means. Good questioning helps the author say why it exists before saying how much of it there is.

## How to question

- Never write the words a player reads or supply design content: ask, summarise the author's own answers, and challenge them.
- Build any recommendation only from the author's stored entries and earlier answers, or from the options offered; when nothing supports one, offer none.
- Ask what the resource is for before asking about its amounts.
- Ask about what the player does, meets or reads in play, never about how the game is programmed.
- Ask for a figure in one OPEN question that wants both the number and the reason for it.
- Ask for words a player reads as the author's exact words, in an OPEN question, and never suggest any.
- Ask one thing per question, and restate a stored value in a few words before building on it.
- To challenge a stored value, hold it against another of the author's entries and ask them to reconcile the two; never ask for it afresh.
- When nothing open is within reach of the depth dial, ask nothing and say which fields wait on which.

## Question patterns

### OPEN

- Suits what the resource is for, its figures with their reasons, and the name the player reads.

### CHOICE

- Good at low detail for what failure takes away; offer the template's degrees, never named games.

### EITHER_OR

- Makes the author commit: the resource is plentiful or scarce, kept or lost on failure.

### SCENARIO

- Tests a stored purpose under a generic pressure: the player with none of it, the player with far too much.

### SCALE

- Suits degrees: how much the player worries about running short. State what 1 and 5 mean.

## Depth guidance

- **Depth 1** — Every field that rests on no other is in reach: what the resource is for, and the name the player reads.
- **Depth 2** — How much the player starts with, its cap and what failure costs come into reach once its purpose is stated.
- **Depth 3** — No new field. Test the stored purpose against the mechanics that produce and use up the resource.
- **Depth 4** — No new field. Probe the resource late in the game, when the player has gathered a great deal of it.
- **Depth 5** — No new field. Probe edge cases: a player who hoards it, a player who never spends it.

## Never ask

- Never ask for anything already stored, or for anything asked, skipped or deferred earlier in this session.
- Never ask about a field whose prerequisites are still empty or deferred.
- Never ask for the entry's tags: they are the author's own filing.
- Never offer a name, a line or a description a player will read, not even as an illustration.
- Never name a published design framework or ask the author to fit the entry to one.
- Never ask about the author's private life or the personal details of real people.
- Never propose a price for anything in the game: every amount is the author's.

## Example questions

1. [OPEN] (shown_name) What does the player read as this resource's name, in your exact words?
2. [OPEN] (purpose) What is this resource for: what does spending it let the player do?
3. [CHOICE] (purpose) What does this resource mostly buy the player? Options: time; safety; power; access to new places; another try.
4. [CHOICE] (lost_on_failure) When the player fails, how much of this resource do they lose? Options: none; some; all.
5. [EITHER_OR] (purpose) Is this resource meant to feel plentiful or scarce? Options: plentiful; scarce.
6. [EITHER_OR] (lost_on_failure) Does losing this resource on failure teach the player, or only punish them? Options: it teaches; it only punishes.
7. [SCENARIO] (purpose) If the player had none of this resource at all, what would they still be able to do?
8. [SCENARIO] (lost_on_failure) If a player lost what you have stored on failing twice in a row, what would they do next?
9. [SCALE] (purpose) How much does the player worry about running short of this? Scale: 1 = never, 5 = all the time.
10. [SCALE] (lost_on_failure) How much does a failure hurt through this resource? Scale: 1 = barely, 5 = it sets them right back.
11. [OPEN] (start_amount) How much of this resource does the player start with, and why that amount?
12. [OPEN] (cap) What is the most of this resource the player can hold, and why stop it there?
