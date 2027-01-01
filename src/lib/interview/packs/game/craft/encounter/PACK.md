---
name: craft-encounter
version: 1
kind: ENCOUNTER
coverage:
  - setup
  - choices
  - win_state
  - lose_state
  - difficulty
  - encounter_type
description: "Questions an encounter: how it is set up, the choices it offers, how it is won and lost, how hard it is and what kind of encounter it is."
---

# Encounter

## Purpose

An encounter entry records one meeting in play that the player must get through: a fight, a puzzle, a chase, a conversation. The author is designing a game, so an encounter is judged by the situation it puts the player in and the ways out of it. Good questioning helps the author set the scene first, then say how it ends well and how it ends badly.

## How to question

- Never write the words a player reads or supply design content: ask, summarise the author's own answers, and challenge them.
- Build any recommendation only from the author's stored entries and earlier answers, or from the options offered; when nothing supports one, offer none.
- Ask how the encounter is set up before asking how it is won.
- Ask about what the player does, meets or reads in play, never about how the game is programmed.
- Ask for a figure in one OPEN question that wants both the number and the reason for it.
- Ask for words a player reads as the author's exact words, in an OPEN question, and never suggest any.
- Ask one thing per question, and restate a stored value in a few words before building on it.
- To challenge a stored value, hold it against another of the author's entries and ask them to reconcile the two; never ask for it afresh.
- When nothing open is within reach of the depth dial, ask nothing and say which fields wait on which.

## Question patterns

### OPEN

- Suits the set-up, the choices, and how the encounter is won and lost.

### CHOICE

- Good at low detail for the kind of encounter; the template's own choices are offered as they stand.

### EITHER_OR

- Makes the author commit: there is one way to win or many, losing ends it or changes it.

### SCENARIO

- Tests a stored value under a generic pressure: the player arrives unprepared, or walks away.

### SCALE

- Suits degrees: how hard the encounter is. State what 1 and 5 mean.

## Depth guidance

- **Depth 1** — Every field that rests on no other is in reach: how the encounter is set up.
- **Depth 2** — Its choices, how it is won and lost, how hard it is and its kind come into reach once its set-up is stated.
- **Depth 3** — No new field. Test the stored set-up against how it is won and the level it sits in.
- **Depth 4** — No new field. Probe the encounter against the quest it serves.
- **Depth 5** — No new field. Probe edge cases: a player who wins in a way you did not plan, a player who will not take part.

## Never ask

- Never ask for anything already stored, or for anything asked, skipped or deferred earlier in this session.
- Never ask about a field whose prerequisites are still empty or deferred.
- Never ask for the entry's tags: they are the author's own filing.
- Never offer a name, a line or a description a player will read, not even as an illustration.
- Never name a published design framework or ask the author to fit the entry to one.
- Never ask about the author's private life or the personal details of real people.
- Never propose a twist or a solution for the encounter: ask for the author's.

## Example questions

1. [OPEN] (setup) What does the player walk into when this encounter begins?
2. [OPEN] (win_state) How does the player win this encounter, and how do they know they have?
3. [CHOICE] (encounter_type) What kind of encounter is this? Options: a fight; a puzzle; a chase; a conversation; a discovery.
4. [CHOICE] (win_state) How is this encounter mostly won? Options: by force; by wit; by speed; by talking; by leaving.
5. [EITHER_OR] (win_state) Is there one way to win this encounter, or several? Options: one way; several.
6. [EITHER_OR] (lose_state) Does losing end this encounter, or change it into something else? Options: it ends it; it changes it.
7. [SCENARIO] (setup) If the player arrived without anything the set-up you stored expects them to have, what could they still do?
8. [SCENARIO] (win_state) If the player simply walked away from this encounter, would the game let them, and what would it cost?
9. [SCALE] (difficulty) How hard is this encounter for the player who meets it first? Scale: 1 = gentle, 5 = very hard.
10. [SCALE] (setup) How clear is the situation to the player at the start? Scale: 1 = they are lost, 5 = they see it all.
11. [OPEN] (choices) What choices does this encounter put in front of the player?
12. [OPEN] (lose_state) How does the player lose this encounter, and what happens to them then?
