# 2026-12-19 — The egress tripwire reads disguised text (#41 item 2)

## Design

Research's egress check (`src/lib/research/query-egress.ts`) refuses a search
query, a fetch URL or a brief that quotes the book's stored text: a run of four
consecutive words, two of them content words, shared with the book. Three
spellings carried a quotation past it:

- a punycode host label (`xn--…`), which the URL parser leaves encoded;
- a camel-case run (`GyrfalconsInTheOldStoneMews`), read as one word;
- a short base64 run, below the length at which 2.1's secret scanner flags a
  high-entropy token.

`revealedForm` reads each of them. It decodes punycode labels with
`domainToUnicode`, splits camel-case joins, and appends each base64 run
(standard or URL-safe, with and without `/`) that decodes to readable UTF-8.
The check compares every form as written and every revealed form, so the
revealed form adds what it finds and hides nothing.

## Files

| File | Role |
| --- | --- |
| `src/lib/research/query-egress.ts` | `revealedForm`, `base64Text`; `outgoingTextRefusal` reads both forms |
| `tests/unit/research/query-egress.test.ts` | each disguise refused; a camel-cased product name, a hex id, binary base64 and a topic punycode host let through |

## Decisions

- It stays a tripwire. An encoding it does not read still passes, and D15's
  per-run list shows the author every query and URL sent. The brief gate and
  the gather request's contents are the guarantee.
- A decoded run counts as text only when 90 % of it is letters, digits, spaces
  or common punctuation and holds no replacement character. A hex id or binary
  data decodes to noise and adds nothing.
- A long base64 run was already refused, as `CARRIES_SECRET`, by the secret
  scanner's high-entropy rule. The decode covers the shorter runs that rule
  lets through.
