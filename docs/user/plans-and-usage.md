# Plans and usage

Each workspace is on one of three plans. The plan sets how many books the workspace holds, how many questions the
interviews may generate each month, how much the workspace may spend on AI each month, and which features it includes.
The workspace's owner sees the plan, this month's usage and the ways to change it on **Settings → Plan and billing**.

## The three plans

| | Free | Author | Pro |
|---|---|---|---|
| Books | 1 | 5 | Unlimited |
| Generated questions a month | 150 | 2,000 | Unlimited (within the AI limit) |
| AI spend a month | $2 | $25 | $100 |
| Exports | The manuscript and the bible as Markdown, and a game's design document as Markdown | Every export | Every export |
| Deep checks (the nightly deep continuity check, the synopsis draft) | No | Yes | Yes |
| The book stress test | No | No | Yes |
| The reader panel interview | No | No | Yes |
| Read-only share links | No | Yes | Yes |
| Collaborators | No | No | Yes |

The prices are the ones shown on the **Plan and billing** page, read from the payment provider; nothing on this page
fixes them.

## What counts

- **A month is a calendar month in UTC.** The figures start again on the first of each month.
- **Generated questions** are every question an interview round asks, whichever way it was worded, and every question
  you ask to have worded differently, including a collaborator's editor question. Questions you answer, skip or decide
  later all count once, when they are asked.
- **AI spend** is what the workspace's AI calls cost this month: interviews, reconciling your answers, research, the
  nightly checks, drafts of your materials. Calls still under way are shown beside it.
- **Deep sessions** are the runs that use the deepest checks: a stress test, a nightly deep continuity check, a
  synopsis draft.

## Before an interview starts

The interview setup shows this month's questions and AI spend against your plan, and what the session you are setting
up can use at most: how many questions it asks at most and the most it can spend on AI. If the month cannot take the
session, the setup says so before you start.

## When a limit is reached

- **Starting an interview** that would need more questions than the month has left is refused, and nothing is written.
- **An interview under way** asks only as many questions as the month has left. When the month's questions are used
  up, the session pauses and says so; it can be resumed next month, or as soon as the plan allows more.
- **Upgrading** to a paid plan while a payment page you opened earlier is still open takes you back to that same page,
  so one workspace is never charged twice; choosing a different plan replaces the old page with a new one.
- **A new book** past the plan's book limit is refused; so is restoring a deleted book past it.
- **AI spend** stops at the month's limit: work that needs a model pauses until the next month or a plan with a higher
  limit. The nightly checks spend at most a share of that limit each night.

## When a feature is not in your plan

A feature your plan does not include stays on the page, with a note naming the plan that includes it (**Needs the Pro
plan**). The owner's note links to **Plan and billing**. If you try it anyway, you are told which plan includes it;
nothing is written.

Scheduled work your plan does not include is skipped and recorded, never failed: on the Free plan the nightly
continuity check still runs its rule checks, and skips only the deep check.

## Changing plans

The owner chooses **Upgrade** on **Plan and billing**, pays on the payment provider's page, and the plan changes as soon
as the payment is confirmed. **Manage billing** opens the payment provider's page to change the plan, the payment
method, or end the subscription.

- **The AI limit moves at once.** Moving to a smaller plan lowers this month's limit straight away; what was already
  spent this month stands, and nothing is refunded or reset.
- **Ending a subscription** moves the workspace to the Free plan.
- **A stress test you started on Pro** and that runs after a move to a smaller plan stops before it starts, and costs
  nothing.

## When a payment does not go through

When a renewal payment fails, the owner sees a notice at the top of every workspace page with **Update payment
method**, which opens the payment provider's page. Nobody else in the workspace is shown it.

- **While the payment provider is still retrying**, the plan stays as it is: nothing is locked and nothing changes.
- **When the payment provider stops retrying**, the workspace moves to the Free plan until the payment is made. Nothing
  is deleted: books beyond the Free plan become read-only, exactly as below. Updating the card and paying the open
  invoice brings the plan back, and every book becomes writable again.
- **When the subscription is ended** instead, the workspace stays on the Free plan, and the owner can choose a plan
  again on **Plan and billing**.

## Refunds

When a refund is due (the terms say when), it is made by hand, never automatically, and a refund alone never changes
the workspace. Write to the address the terms give. When the subscription is to end as well, it is ended at the same
time, and the workspace then moves to the Free plan as above.

## More books than the plan holds

Moving to a smaller plan never deletes a book. When the workspace has more books than the new plan holds, the books
beyond it become **read-only**: each can still be read, searched, exported and deleted, and nothing in it can be
changed — its bible, its manuscript, its interviews, its materials. Every page of a read-only book says so, and the
book list marks it.

- **Making room inside a read-only book.** You can still delete its elements, relations, scenes, chapters and parts
  (the manuscript's go to **Recently deleted** for 30 days, as ever), and the workspace's owner a game's milestones.
  Restoring one of them waits until the book is writable again, and so does every other change, including **Check
  now** on a scene's prose notes and marking a milestone.
- **An interview under way** in a book that becomes read-only, or in a session the plan no longer covers (the panel,
  or questions from a stress test on a plan without the deep tier), pauses at its next round and says why. A round
  already being asked finishes. It resumes once the book is writable or the plan includes it again.

- **Which books stay writable** is the owner's choice: **Plan and billing** lists the books, and the owner picks up to
  the plan's number and saves. The choice can be changed at any time.
- **Until the owner chooses**, the books worked on most recently stay writable.
- **A larger plan** makes every book writable again at once. So does deleting books until the workspace is within its
  plan.
- **The nightly checks** skip a read-only book and say so on its Continuity page; nothing fails.

## Deleting the workspace

Asking to delete the workspace (**Settings → Your data**) also ends its subscription at the close of the period
already paid for, so it is not charged again. If the payment provider cannot be reached, the list of workspaces you
deleted says so and the cancellation is tried again every day; the deletion goes ahead either way.

Restoring the workspace within the 30 days brings it back as it was, and **Plan and billing** offers to keep the
subscription: nothing renews it unless the owner chooses **Keep my subscription**. When the workspace is finally
deleted, its record with the payment provider is deleted too.

## A self-hosted server

A server run without a payment provider has no plans to buy: every workspace has the Pro plan, and AI spend is held to
the server's own monthly limit.
