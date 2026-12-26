# Collaborators

You can invite other people to some of your books: a co-author who writes with you, an editor who questions you, or a
beta reader who reads and comments. Each person reaches only the books you choose, and never your other books, your
author bio, your workspace's settings, plan, usage or members. Collaborators are part of the **Pro** plan.

## The three roles

| | Co-author | Editor | Beta reader |
|---|---|---|---|
| Reads the books you choose | Yes | Yes | Yes |
| Edits their bible, answers interviews, writes in the manuscript | Yes | No | No |
| Comments | Yes, and resolves threads | Yes | Yes, but does not resolve threads |
| Adds their own questions to your interviews | Yes | Yes | No |
| Exports the books you choose (every kind, and the bible's Markdown and PDF) | Yes | No | No |
| Reads your series library | Yes (only you and your workspace's members change it) | No | No |
| Exports your whole workspace | No | No | No |
| Sees your other books, author bio, members, plan, usage or settings | No | No | No |

A collaborator's role is fixed when they accept. To change it, remove them and invite them again.

A co-author reads an interview question about a series fact (marked **Series fact**) but does not answer it: its answer
would decide that fact for every book in the series, so you or another member of your workspace answers it. When a
co-author finishes the round first, that question is left unanswered rather than skipped, and the fact waits on the
**Facts** page for you or another member to decide. An editor or a beta reader sees that such a question was asked,
without its wording. In the same way, where a stress test's weak point cites a fact or a passage from your series
library, an editor or a beta reader sees that the weak point exists and rests on the series library, and what else it
cites, but not its title, its questions or the cited words. This stays so after that series source is removed, also when
it is removed, or its fact rejected, while the stress test is running.

What is withheld is decided by what a weak point cites, never by its wording. The model writes a weak point's title and
questions, and the wording of interview questions, from everything the book draws on, your series sources included. So
a weak point that cites only your book's own bible and sources may put something from a series source in its own words,
and so may an interview question, in an interview started from a stress test's weak points too. An editor or a beta
reader reads those as they are.

Some weak points were found before Inkquisitor recorded where the facts and passages they cite came from: for those, the
cited facts and passages tell while they are in the book, and once one of them is gone, an editor or a beta reader sees
the weak point withheld in the same way, because where it came from can no longer be told. One found then that cites
nothing from your series library is shown as it is.

## Inviting someone

On **Settings → Collaborators**, the workspace's owner enters the person's email address, picks a role and at least one
book, and chooses how long the invitation lasts (at most 14 days).

- **The link is shown once.** Copy it then. If the workspace can send email, the person is emailed it too. The email
  says who invited them ("Ada Lovelace invited you to collaborate on Inkquisitor") and how to accept; it never names
  the book or the workspace.
- **One invitation an address.** Inviting an address that already has an invitation waiting replaces the old one: its
  link stops working and only the new link opens.
- **Only the invited address can accept.** The person opens the link and signs in with an account that uses that
  address, through a sign-in provider that confirms the address belongs to them. Anyone else who opens the link is
  told it is for another address, and the invitation stays open for the right person.
- **An invitation works once.** After it is accepted, revoked or expired, it opens nothing. You can revoke one that is
  still waiting from the same page.
- If the person has no account yet, signing in makes one, with an empty workspace of their own beside yours.

## Changing who reaches what

On **Settings → Collaborators** you can change a collaborator's books at any time; the change applies to their next
page or request. **Remove collaborator** takes away their access to every book at once (you have five seconds to undo).

If the workspace leaves the Pro plan, collaborators can no longer open it until it returns to Pro, and work they
started before (an export, a research run, reading an uploaded source) stops rather than finishing for them. Nothing
they wrote is lost, and the books you gave each of them are kept: when the workspace returns to Pro, they open the same
books as before. Collaborators are never shown plan names: where something isn't part of the workspace's plan, they
are told to ask you.

## Comments

Anyone who may comment (every role, beta readers included) can start a thread on a bible entry, a scene or a proposed
change from an interview, and reply to one. You edit only your own comments, and delete your own; the workspace's
owner may also delete anyone's comment (the deletion is recorded, without its words), and nobody else may. Deleting a
comment gives you a few seconds to undo it. The author, a co-author and other members who may edit resolve a thread; a
beta reader does not; a reply reopens it. A new comment rings the bell, in the app, for the people who wrote earlier
in its thread and for the workspace's owners, unless they turned comment notifications off (see
[Notifications](notifications.md)); nothing is sent by email. **Comments** on a book's page lists every thread on the
book, newest first.

Comments are kept encrypted, are never sent to an AI model, and go with what they are about: delete a bible entry or a
scene and its threads go too. They are in the workspace's full export.

A book that is read-only (the sample book, or a book past your plan's book limit) takes no new comments.

A thread holds up to 200 comments; when one is full, start a new thread to go on. A book holds up to 500 threads,
counting those on a recently deleted scene until it is gone for good; a thread goes when its last comment is deleted,
which makes room for a new one. A page with a great many comments shows each thread's newest and says "Only the newest
are shown"; a short thread is always shown whole.

## Editor questions

On an interview's page, an editor or a co-author can write their own question about one of the interview's entries and
one of its fields. It waits in a queue. The next time the author asks for a round, the queued questions are asked
first, exactly as written, in a round of their own; no AI rewords them, and they are marked **Editor question**. The
author answers them like any other question, and the answers are reconciled into proposed changes as usual.

- An editor question counts as one generated question against the plan's monthly allowance, when it is asked.
- A question already asked in the book, in the same words, is not asked again.
- An interview's own limits hold: an interview that has run all its rounds, or reached its number of questions, asks no
  more editor questions. They stay waiting, and the interview's page says how many; the author starts a new interview
  to ask them.
- A collaborator sees the questions they wrote; the author sees everyone's. Whoever wrote a question, or the author, can
  withdraw it while it waits.

## Emails to a collaborator

If a collaborator has turned on the session reminder or the weekly progress note, those emails are about the books
they were given only: the reminder names an entry of one of those books, and the weekly note counts their work there.

## Who else is here

When someone else has the same bible entry, scene or map open, its page says **Also here:** with their name. This is a
courtesy only: two people editing the same entry still meet the usual "this entry changed since you opened it" check,
and nothing is merged automatically.
