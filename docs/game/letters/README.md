# The three letters

Unity, Autodesk and Epic are asked, in writing, whether we may build and release the part of Inkquisitor that works
inside their tool. The letters are drafts for the owner to send:

- [unity.md](unity.md)
- [autodesk.md](autodesk.md)
- [epic.md](epic.md)

Each opens with a note to the owner: which page of the maker's terms was read, on what day, and what could not be read.
The text to send starts under the line. Replace `[sender]`, `[company]` and `[contact]` when sending, never in the file:
this folder is in a public repository. Read the maker's terms again on the day you send, since they change.

## Where each stands

| Maker | Sent on | Channel | Answered on | Outcome | Conditions | Gates |
|---|---|---|---|---|---|---|
| Unity | | | | NOT_SENT | | 16.2 onward and any release of Phase 16; 16.1 as well, unless the owner's acceptance of the risk is written below |
| Autodesk | | | | NOT_SENT | | The release of Phase 18; building it does not wait |
| Epic | | | | NOT_SENT | | The release of Phase 15; building it does not wait |

**How to fill it.** Dates are `YYYY-MM-DD`. The channel is a kind ("web form", "partner programme"), never an address.
The outcome is exactly one of these words, because later subphases read it by code:

- `NOT_SENT`: the letter has not gone out.
- `SENT`: it has gone out and there is no answer. "Sent on" is filled.
- `ALLOWED`: the maker said yes, with nothing attached.
- `ALLOWED_WITH_CONDITIONS`: the maker said yes, with conditions. They are given in one line. A yes that leaves out part
  of what the letter describes (the play kit, the code a model writes) is this one too, and the line says which part.
- `REFUSED`: the maker said no.
- `WITHDRAWN`: the maker said yes and has taken it back. "Answered on" is the day they did.

The four answers need both dates. An automatic reply, or a general "third-party tools are welcome", is not an answer:
leave the word at `SENT`.

**The answer itself is not committed.** It may be confidential. Record the word, the dates and the conditions in one line
of our own, and keep the original with the company's papers. If the conditions themselves are confidential, write "see
the company's papers".

**The app does not read this file.** It reads a constant, `src/lib/tools/vendor-standing.ts` (15.1), which a test holds
to this table. So a change here is a change there, in the same pull request.

**Read the conditions before 16.7.** Unity's letter also asks about the play kit, code of ours that goes into the
author's finished game. An answer that covers typed commands alone does not cover it.

## The owner's acceptance of the risk for 16.1

Unity's clause 17.2(gg) names developing and using an integration, not only distributing one. So even the private trial
of 16.1 waits for Unity's answer, unless the owner accepts the risk here, with a date. It would cover 16.1 only.

None recorded.
