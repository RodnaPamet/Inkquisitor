# Interviews

Inkquisitor builds your bible by asking. An **interview** is a set of rounds of questions about part of your book; your
answers are kept as you give them, and when a round ends Inkquisitor proposes changes to your bible drawn from them.
Nothing reaches the bible until you accept it: see [Reviewing proposed changes](reviewing-proposals.md).

## Starting an interview

You can start one from several places, each asking about something different:

| Where | Button | What it asks about |
|---|---|---|
| An entry's page | **Enrich** | That entry alone |
| A card on the book's page | **Grill me on** a kind | Every entry of that kind |
| The book's page | **Grill me** | The whole book |
| A map | **Grill this** | The entries and links you selected |
| The plot board | **What happens between…** | A new beat between two beats side by side in an act |
| A scene's **Card** tab | **Grill me on this scene** | What the scene is for |
| The **Continuity** page | **Grill me on what changed** | An entry whose answers rested on something you changed |
| The **Interrogate** page | Several | Weak points, gaps, or the whole book with the panel |

Each opens the same set of options. Every option has a sensible default; you can start straight away.

An interview link you open from outside Inkquisitor (an email, a bookmark, another site) does not start the
interview by itself: the page says the interview has not started and offers **Start interview**. Nothing is asked,
and nothing of your AI allowance is used, until you choose it.

- **Depth**: how far the questions go, from foundations only to consistency with related entries and edge cases. At
  the deeper settings a question may test what you already wrote, quoting it.
- **Detail**: how specific a question is and how long an answer it invites, from a pick or a number to several
  paragraphs. It also sets how many questions a round holds.
- **Interviewer**: who asks, and in what manner (for example a gentle mentor, a ruthless editor or a devil's advocate).
  Choose up to three; they take turns.
- **Length**: a number of rounds, a number of questions, or **Until I stop**.
- **Kinds of question**: empty fields, follow-ups on what you have answered, relationships between entries, facts from
  your uploaded sources, and continuity questions. Each round asks what would add most, whichever kind it is.
- **Offer a recommended answer** and **Multiple choice where possible**.

A book and a workspace can keep their own defaults for these, so you set them once.

## Answering

Each question is a card. Depending on its kind you pick an option, choose on a scale, or write in your own words.

- **Your answer is saved as you give it**: a pick at once, written text when you press **Save answer**, Ctrl+Enter, or
  leave the box. If a save fails, your answer stays in the box until it is saved.
- **Use the suggestion** takes a suggested answer, where the question offers one. A suggestion is drawn from what you
  already wrote, never invented.
- **Skip** leaves a question unanswered. **Decide later** marks it as something to come back to; it is listed on the
  book's **Continuity** page while the field is still empty.
- **Ask me this differently** rewords a question you would rather answer another way.
- You can change an answer while its round is open.

Inkquisitor never asks what your bible already answers. A question about a field you fill in meanwhile is dropped.

## Rounds

**Finish round** closes the round. Inkquisitor then reads your answers and proposes changes; **Review proposed changes**
opens them. **Next round** asks the next questions.

An interview ends when there is nothing left to ask at its depth, when it reaches its length, or when you choose **Stop
interview**. It pauses, and says why, when it cannot go on for now: the AI allowance for the month is used up, the
questions left would add little, or proposals are waiting for your decision before follow-ups make sense. Every answer
you gave is kept either way.

## The interviews list

**Interviews** on the book's page lists every interview: what it asked about, its status (active, paused, completed or
stopped), its rounds, why it stopped, and how many proposed changes wait for you. **Resume** goes on with one.

## What is sent to the AI model

To word the questions, Inkquisitor sends the model the entries in the interview's scope and your answers, marked as
data. The model words the questions; Inkquisitor checks each one before it reaches you, and drops any that would repeat
a question already asked in the book. The model never writes your manuscript. See
[Your work, your data](your-data.md).

Each question counts against your plan's monthly questions; see [Plans and usage](plans-and-usage.md).
