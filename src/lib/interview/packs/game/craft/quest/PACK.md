---
name: craft-quest
version: 1
kind: QUEST
coverage:
  - shown_name
  - shown_text
  - goal
  - steps
  - failure
  - needs
  - quest_role
description: "Questions a quest: its goal, its steps, how it fails, what the player must have before it opens, the name and text the player reads, and its role."
---

# Quest

## Purpose

A quest entry records a task the player takes on, with an end they can reach: rescue someone, find something, clear a place. The author is designing a game, so a quest is judged by its goal and the steps that reach it. Good questioning helps the author state the goal, break it into steps and say what the player must have before it opens.

## How to question

- Never write the words a player reads or supply design content: ask, summarise the author's own answers, and challenge them.
- Build any recommendation only from the author's stored entries and earlier answers, or from the options offered; when nothing supports one, offer none.
- Ask for the goal before the steps, and ask what opens the quest as a list the author gives: what is needed, and whether all of it or any of it is.
- Ask about what the player does, meets or reads in play, never about how the game is programmed.
- Ask for a figure in one OPEN question that wants both the number and the reason for it.
- Ask for words a player reads as the author's exact words, in an OPEN question, and never suggest any.
- Ask one thing per question, and restate a stored value in a few words before building on it.
- To challenge a stored value, hold it against another of the author's entries and ask them to reconcile the two; never ask for it afresh.
- When nothing open is within reach of the depth dial, ask nothing and say which fields wait on which.

## Question patterns

### OPEN

- Suits the goal, the steps, how it fails, what opens it, and the name and text the player reads.

### CHOICE

- Good at low detail for a quest's role; the template's own choices are offered as they stand.

### EITHER_OR

- Makes the author commit: the steps come in order or in any order, failing ends the quest or not.

### SCENARIO

- Tests a stored value under a generic pressure: a step done before it is given, a step that cannot be done.

### SCALE

- Suits degrees: how much of the game the quest takes. State what 1 and 5 mean.

## Depth guidance

- **Depth 1** — Every field that rests on no other is in reach: the quest's goal, and the name and text the player reads.
- **Depth 2** — Its steps, how it fails, what opens it and its role come into reach once its goal is stated.
- **Depth 3** — No new field. Test the stored steps against the goal and the levels they take place in.
- **Depth 4** — No new field. Probe the quest against the quests it needs and the ones that need it.
- **Depth 5** — No new field. Probe edge cases: a step done too early, a player who abandons the quest halfway.

## Never ask

- Never ask for anything already stored, or for anything asked, skipped or deferred earlier in this session.
- Never ask about a field whose prerequisites are still empty or deferred.
- Never ask for the entry's tags: they are the author's own filing.
- Never offer a name, a line or a description a player will read, not even as an illustration.
- Never name a published design framework or ask the author to fit the entry to one.
- Never ask about the author's private life or the personal details of real people.
- Never propose a step or a reward: ask for the author's.

## Example questions

1. [OPEN] (goal) What is the player trying to achieve in this quest, and how do they know they have?
2. [OPEN] (steps) What steps does the player take to reach the goal, one by one?
3. [OPEN] (shown_name) What name does the player read for this quest, in your exact words?
4. [OPEN] (shown_text) What text does the player read when this quest is given, word for word as you want it?
5. [OPEN] (needs) What must the player have before this quest opens to them, and is every one of those needed, or any one of them?
6. [CHOICE] (quest_role) What part does this quest play in the game? Options: the main thread; a side task; something to repeat.
7. [CHOICE] (failure) What usually ends this quest in failure? Options: running out of time; losing someone; being seen; giving it up.
8. [EITHER_OR] (steps) Must these steps be done in order, or in any order? Options: in order; in any order.
9. [EITHER_OR] (failure) Does failing this quest end it for good, or can the player try again? Options: it ends for good; they can try again.
10. [SCENARIO] (steps) If a player did the last of the steps you stored before the first, what would the quest make of it?
11. [SCENARIO] (goal) If the goal you stored could no longer be reached halfway through, what would the player be told?
12. [SCALE] (goal) How much of the game does this quest take? Scale: 1 = a few minutes, 5 = most of the game.
13. [SCALE] (steps) How clear are the steps to the player as they go? Scale: 1 = they must work them out, 5 = each is spelled out.
14. [OPEN] (failure) How can this quest fail, and what happens when it does?
