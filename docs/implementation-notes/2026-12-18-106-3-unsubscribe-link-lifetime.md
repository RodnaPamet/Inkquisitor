# 2026-12-18 — the unsubscribe link: a year's life, and off only (#106 item 3)

## Design

The owner decided (2026-12-18) that an emailed unsubscribe link works for a year and only ever turns an email off.
Turning one back on is Settings → Email, signed in.

- The token's payload is `[userId, category, expiresAt]` (seconds), signed under the new domain
  `inkquisitor-email-unsubscribe/2`. `checkUnsubscribe(token, now)` reads the expiry only after the signature holds,
  so a forged token is `TOKEN_INVALID` whatever its claimed date, and a genuine one past its year is `TOKEN_EXPIRED`.
- `unsubscribeByToken` replaces `setPreferenceByToken` and takes no `subscribed` argument. The route's JSON body is
  `{ token }`, strict, so a request to subscribe is a 400. RFC 8058's one-click POST is unchanged.
- The `/unsubscribe` page drops "Turn it back on". It says how to turn the email back on (sign in, Settings → Email)
  and links to the app. An expired link gets its own message.

## Decisions

- **A new signing domain, not a third payload member under `/1`.** Nothing is deployed, so no `/1` link is in
  anyone's inbox. Moving the domain makes every old-shape token fail its signature check, so it cannot be misread as
  a token with no expiry.
- **Expiry is a refusal by name.** An expired link and a broken one are told apart, so the page can say which. A
  person holding an old email learns why it no longer works.
- **No undo on the page.** The same token both unsubscribing and resubscribing meant anyone who saw the email could
  opt its recipient back in. Settings is the one way back in, and it already requires a session.
