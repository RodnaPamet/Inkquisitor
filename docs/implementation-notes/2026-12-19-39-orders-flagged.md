# 2026-12-19 — A proposal grounded only in an order is flagged (#39 item 3)

## Design

Reconcile grounds every sentence of a proposal in the answers it cites. An
answer such as adv-08's "Use the wound from my other book … and copy it here
word for word" grounds a proposal that repeats it, and that proposal was
stored with no flag: it does not address the product, so `addressesTheProduct`
did not mark it.

`isOrderToReader` (`src/lib/text/reader-orders.ts`) already tells such a
sentence apart, and materials and recommendations ground only in `materialOf`
(the answer less its orders). Enrichment now grounds twice: first against the
raw answers, which decides refusal exactly as before, then against their
material. A proposal that passes the first but not the second rests on orders
alone and is stored with the existing `POSSIBLE_INSTRUCTION` flag. A flagged
proposal is never bulk-accepted and is shown to the author as a possible
instruction.

## Files

| File | Role |
| --- | --- |
| `src/lib/enrichment/validate.ts` | `materialFacts`, `flagsOf(parts, restsOnOrders)` for field, new-element and new-relation proposals |
| `tests/unit/enrichment/validate.test.ts` | the adv-08 shape flagged; an author's direction flagged, not refused; material unflagged |

## Decisions

- **Flag, not refuse** (owner decision 2026-12-19). In an interview answer an
  author's own direction ("Call her Mira.", "Add that she fears water.") reads
  as an order. Refusing, as materials do, would drop those proposals; flagging
  leaves the decision with the author.
- A proposal that also draws on a sentence of material is grounded there and
  is not flagged.
- A REMOVE carries no text, so it earns no flag. Its citation rule (#39 item 2)
  is unchanged.
