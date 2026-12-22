# Your work, your data

## How Inkquisitor uses AI

No AI model writes or rewrites your manuscript. Every word of your scenes is yours.

- A scene's text changes only when you type, paste, import a file you chose, accept a margin suggestion, or restore
  one of your own earlier versions.
- Margin notes and their suggestions come from fixed rules, not a model, and nothing changes until you accept one.
- A research finding reaches a scene only as a note beside it, never in its text.
- This is checked automatically: the product's build fails if any path would let a model's output reach a scene's
  text.

Inkquisitor's models ask you questions, summarise your own answers into your book bible when you accept them, and
point out what is missing or does not fit. You can read this in the product too, under **Settings → How Inkquisitor
uses AI**, and on the public **How we use AI** page. For a single book, the **AI-use record** on its **Exports** page
counts what the AI did and where every saved change came from; see [Exporting your book](exports.md).

The **Privacy** page says what personal data Inkquisitor keeps, why, for how long and what your rights are; the
**Sub-processors** page names every company that handles it for us. Both are linked at the foot of the sign-in page.

## Your account

You sign in with Google, Microsoft or Apple; Inkquisitor holds **no password** for you. From the provider it keeps
your email address (as that provider confirmed it), your name and profile picture's address if the provider gave them,
and the provider's own identifier for you, so that the next sign-in finds the same account. It asks the provider for
nothing else and never reads your mail, contacts or files.

## Text you have not saved yet

While you write, Inkquisitor saves your scene as you go. If the connection drops, or your browser closes before a save
lands, the text you typed is kept on this device, in your browser's own storage, until it is saved. When you open the
scene again, the editor offers it back: **Restore my unsaved text** puts it in the scene and saves it; **Discard it**
goes on from the saved text. If the scene was saved somewhere else in the meantime, you choose which text to keep, as
you do whenever two saves cross.

This kept text stays on this device only and is deleted as soon as it is saved, or when you sign out. Anyone who can use
this device's browser profile could read it, so on a shared computer, sign out when you leave.

## Recently deleted

When you delete a scene, a chapter or a part, it goes to your manuscript's **Recently deleted** list for 30 days, with
everything in it. Restore it from there and it comes back whole: a scene with its text, its note, its card, its links and
its whole history; a chapter with its scenes; a part with its chapters and scenes. It goes back to its old place, or to
the end if something else has taken that place. After 30 days it is deleted for good.

Deleting a chapter happens at once, with a moment to undo it. Deleting a part that holds scenes asks you first and tells
you how many scenes go with it.

If you deleted a scene on its own and later delete its chapter, restoring the chapter brings back only the scenes the
chapter took with it: the scene you deleted yourself stays in Recently deleted, where you can still restore it until its
own 30 days are up.

## Export everything

An owner of a workspace can download everything in it — every book's bible, manuscript (as a Word document and as
Markdown), interviews, sources, research, and every version and decision you made — in one archive, under
**Settings → Your data → Export everything**.

The archive is encrypted with AES-256 under a passphrase you choose when you download it. Choose one you will
remember, at least 12 characters long: Inkquisitor never keeps it and cannot recover it. Any zip tool that reads
AES-encrypted archives opens it, such as 7-Zip, WinZip, Keka or The Unarchiver. Inside, a README describes every file.
The format encrypts what each file holds but not its name, so the names say nothing about your books: each book's
folder is named by its number alone, and the README says which book it holds.

## Deleting your workspace

An owner can delete the whole workspace under **Settings → Your data → Delete workspace**, typing its name to confirm.
You can also ask for your account to be deleted with it, when it is your only workspace.
Once asked, that request stands: if you accept an invitation to another workspace before the deletion, your account is
kept while it belongs to a workspace and deleted once it belongs to none (the invitation page reminds you). Restoring
the workspace you deleted cancels the request.

The workspace closes at once for everyone in it. Nobody is signed out: the workspace simply disappears from their pages,
and any other workspace they belong to works as before. For 30 days an owner can restore it, whole: the page that says
you have no workspace lists it with a **Restore** button. After 30 days it is deleted for good, with every book, every
version, your sources, its activity log and your account if you asked. All Inkquisitor keeps is a note that a workspace
with that internal number was deleted on that date: no name, none of your writing, no one's email.

If the workspace has a paid plan, deleting it also ends the subscription at the close of the period already paid for,
and deleting it for good deletes its record with the payment provider (see **Plans and usage**).
