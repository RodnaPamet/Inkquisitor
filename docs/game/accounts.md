# Accounts and duties the desktop release waits for

The first public desktop build (11.8) needs three things that take weeks and are not code. Start them in the first week:
nothing else waits for them until 11.8. This file records where each stands and nothing private. This repository is
public, so never write a registration number, a login, a key, a name or a price here. People are named by role. Dates are
`YYYY-MM-DD`.

## The accounts

| Account | Asked for on | Granted on | Who, by role | Waits for it |
|---|---|---|---|---|
| Company number (D-U-N-S), asked for first | not yet | not yet | The owner | The Apple account; 11.8 |
| Apple Developer Program, as an organisation | not yet | not yet | The owner | 11.8 |
| Windows signing: Microsoft Artifact Signing, as an organisation | not yet | not yet | The owner | 11.8 |

### The company number

Apple asks an organisation for a D-U-N-S Number, to check who it is and that it is a legal entity
([Apple, enrolment](https://developer.apple.com/support/enrollment/), opened 2026-12-28). Microsoft asks for "a business
identifier for the legal business entity" and does not say it must be this one, so the company's own registration number
may do there. That corrects the plan, which says both ask for the same number.

Needed: the company's exact legal name and address as registered. The company may already have a number: look it up before
asking for one.

### The Apple Developer Program

Needed, from the same page:

- a legal entity: a trade name or a branch is refused;
- the D-U-N-S Number;
- a person with the authority to bind the company: its owner, or an employee it has authorised;
- a work email address on the company's own domain;
- a public, working website on that domain. A page with minimal content is refused.

It gives the Developer ID that signs the app and its notarisation. Without them macOS stops the app at its first start.

### Windows signing

The research recommends Microsoft's hosted service, [Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart)
(page of 2026-11-20, opened 2026-12-28). An organisation in the European Union may use it; an individual there may not. So
the company applies.

Needed:

- an Azure subscription and a Microsoft Entra tenant of the company's;
- the legal name, address, website and business identifier, the same as in the public records;
- a primary email address of one person, not a shared mailbox, on a domain the company owns, and a second address on the
  same domain;
- one named person who proves their identity with a government document. The person's role goes in the table, never their
  name.

Microsoft says it takes 1 to 30 business days, longer if it asks for more papers. Papers must be less than twelve months
old. A wrong detail means starting again, so check the public records first.

Two notes for 11.8. A newly signed app still shows a Windows warning at first, until it has a reputation: keep one
signing identity for good. And if Microsoft refuses the company, the fallback is an ordinary certificate from another
issuer, whose key must sit in hardware or a hosted key store.

## The security duty (owner question Q19)

A desktop app sold in the EU brings its maker a duty to report security holes. It holds once a build is public, whatever
its version number. Our record says the reporting duty has applied since 2026-09-11 and the rest applies from 2027-12-11.
The [European Commission's page](https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act), opened
2026-12-28, gives the same two dates. Counsel confirms both, and what they mean for us
(`docs/launch-reviews/game-review.md`, group 6).

**The question for the owner.** Will you:

1. promise five years of free security fixes for each desktop version sold, and
2. name one person and one deputy who can each send a report within 24 hours of learning that a hole is being exploited,
   weekends and holidays included?

The recommended answer is yes, with a deputy. Until it is given, no build goes to anyone outside.

| Point | Answer | Answered on |
|---|---|---|
| Five years of free security fixes | not answered | |
| Who reports, by role | not answered | |
| The deputy, by role | not answered | |
