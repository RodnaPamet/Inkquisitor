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
| Exports | The manuscript and the bible as Markdown | Every export | Every export |
| Deep checks (the nightly deep continuity check, the synopsis draft) | No | Yes | Yes |
| The book stress test | No | No | Yes |
| The reader panel interview | No | No | Yes |

The prices are the ones shown on the **Plan and billing** page, read from the payment provider; nothing on this page
fixes them.

## What counts

- **A month is a calendar month in UTC.** The figures start again on the first of each month.
- **Generated questions** are every question an interview round asks, whichever way it was worded, and every question
  you ask to have worded differently. Questions you answer, skip or decide later all count once, when they are asked.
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

## A self-hosted server

A server run without a payment provider has no plans to buy: every workspace has the Pro plan, and AI spend is held to
the server's own monthly limit.
