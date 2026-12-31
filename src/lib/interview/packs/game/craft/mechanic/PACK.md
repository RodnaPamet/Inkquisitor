---
name: craft-mechanic
version: 1
kind: MECHANIC
coverage:
  - player_action
  - rule
  - feedback
  - failure
  - input_kind
  - duration_seconds
description: "Questions one mechanic: the action the player takes, the rule that answers it, how the player is told, how it fails, the input and how long it lasts."
---

# Mechanic

## Purpose

A mechanic entry records one thing a player can do and the rule that decides what comes of it: a jump, a trade, a parry. The author is designing a game, so a mechanic is judged by the action and its answer, not by how it is built. Good questioning helps the author pair each action with its rule and say how the player knows it worked.

## How to question

- Never write the words a player reads or supply design content: ask, summarise the author's own answers, and challenge them.
- Build any recommendation only from the author's stored entries and earlier answers, or from the options offered; when nothing supports one, offer none.
- Ask for the player's action first, then the rule that answers it.
- Ask about what the player does, meets or reads in play, never about how the game is programmed.
- Ask for a figure in one OPEN question that wants both the number and the reason for it.
- Ask for words a player reads as the author's exact words, in an OPEN question, and never suggest any.
- Ask one thing per question, and restate a stored value in a few words before building on it.
- To challenge a stored value, hold it against another of the author's entries and ask them to reconcile the two; never ask for it afresh.
- When nothing open is within reach of the depth dial, ask nothing and say which fields wait on which.

## Question patterns

### OPEN

- Suits the action, the rule and the feedback, in the author's words.

### CHOICE

- Good at low detail for the kind of input, or the kind of feedback; offer kinds, never named controls.

### EITHER_OR

- Makes the author commit: the action is quick or held, its result is certain or uncertain.

### SCENARIO

- Tests the stored rule under a generic pressure: the action done at the worst moment, done twice at once.

### SCALE

- Suits degrees: how hard the action is to do well. State what 1 and 5 mean.

## Depth guidance

- **Depth 1** — Every field that rests on no other is in reach: the action the player takes.
- **Depth 2** — The rule, the input and how long it lasts come into reach once the action is stated; feedback and failure once the rule is.
- **Depth 3** — No new field. Test the stored rule against the action and the other mechanics the author has stored.
- **Depth 4** — No new field. Probe the mechanic against the levels and encounters it is used in.
- **Depth 5** — No new field. Probe edge cases: the action done where it makes no sense, a rule that rewards misuse.

## Never ask

- Never ask for anything already stored, or for anything asked, skipped or deferred earlier in this session.
- Never ask about a field whose prerequisites are still empty or deferred.
- Never ask for the entry's tags: they are the author's own filing.
- Never offer a name, a line or a description a player will read, not even as an illustration.
- Never name a published design framework or ask the author to fit the entry to one.
- Never ask about the author's private life or the personal details of real people.
- Never ask which buttons or keys the action uses on a particular device.

## Example questions

1. [OPEN] (player_action) What does the player do to use this mechanic, described as they would do it?
2. [OPEN] (rule) When the player does that, what rule decides what happens next?
3. [CHOICE] (input_kind) How does the player take this action? Options: a single press; a hold; aiming; a choice from a list; movement alone.
4. [CHOICE] (feedback) How does the player mostly learn that it worked? Options: something they see; something they hear; something they feel in the controller; a change in a number.
5. [EITHER_OR] (rule) Is the result of this action certain, or does chance play a part? Options: always the same result; chance plays a part.
6. [EITHER_OR] (player_action) Is this something the player does at a moment of their choosing, or only when the game offers it? Options: whenever they choose; only when offered.
7. [SCENARIO] (rule) If the player took this action at the worst possible moment, what would the rule you stored make of it?
8. [SCENARIO] (failure) If the player tried this action twice in quick succession, would the second attempt fail, and how?
9. [SCALE] (player_action) How hard is this action to do well? Scale: 1 = anyone can, 5 = it takes real practice.
10. [SCALE] (feedback) How clearly does the player know the action worked? Scale: 1 = they have to guess, 5 = it is unmistakable.
11. [OPEN] (feedback) What does the player see or hear the instant this action works?
12. [OPEN] (failure) What happens when the player gets this action wrong, and what does it cost them?
13. [OPEN] (duration_seconds) How many seconds does this action last from start to finish, and why that length?
