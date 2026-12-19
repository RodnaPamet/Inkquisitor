# 2026-12-19 — Research briefs read PDF, DOCX and EPUB files (#41 item 4)

## Design

A research brief accepted only plain-text and Markdown attachments. By owner decision (2026-12-19), it now also
accepts PDF, DOCX and EPUB.

These are read to text by the source library's reader, `parseSource` from Phase 4.0. It sniffs the format from the
bytes, reads ZIPs through `readZip`, runs mammoth and the PDF reader in their bounded workers, and does no OCR. The
claimed media type only chooses the reader: the bytes must sniff as that format, or the file is refused
`SOURCE_TYPE`. The reader's blocks become one text (`blocksAsText`), each heading and paragraph a paragraph of its
own, so a finding's quote never runs across two blocks. Only that text is stored, as for a text file.

The stored text is cut at `SOURCE_TEXT_MAX_CHARS` (30,000), what the findings call is shown. That cut was always
there and was silent. The attach response now says `truncated`, and the page tells the author that only the opening
will be read.

The second decision: a PDF fetched during the web gather still stops the request (`NON_TEXT_FETCH`). A fetched PDF
is not bound by the fetch limit, so its cost could pass the reservation. The author can download it and attach it.

## Files

| File | Role |
| --- | --- |
| `src/lib/research/file-text.ts` | the media types (client-safe), the extension mapping, `blocksAsText`, the text bound |
| `src/app-layer/usecases/research-briefs.ts` | `attachResearchSource`: text decoded as before, documents through `parseSource` |
| `src/lib/research/storage.ts` | `sanitiseSourceForStorage` reports `truncated` |
| `src/app-layer/schemas/research.ts`, the sources route | the route reads up to the source library's 20 MB |
| `prisma/migrations/20261219200000_research_document_sources` | `ResearchSource_shape` widened to the five types |
| `src/components/research/ResearchPage.tsx`, `src/lib/research/api-client.ts`, `messages/en.json` | the picker, the type sent, the wording |
| `docs/user/research.md` | what an author may attach, and what is read |

## Decisions

- **The source library's reader, not a second one.** Its limits, refusals and tests already hold. A research file is
  never chunked or embedded: it is shown to the findings call as one text.
- **Two size bounds.** The route reads up to 20 MB, the source library's bound, because a PDF or EPUB is often past
  1 MiB. A text file keeps the 1 MiB bound it always had (`SOURCE_TOO_LARGE`). Raising it would only buy a longer
  text that is cut at 30,000 characters anyway.
- **The stored type is the claimed type, and a mismatch is refused.** Since the bytes must match the claim, the two
  are the same, and the column records a format the bytes were proved to be.
- **The CHECK is widened in one deploy.** The previous release writes only the two text types, so it runs against
  the wider CHECK unchanged, and a rollback needs no migration.
- **No new model surface.** The extracted text reaches the findings call exactly as a text file's did: fenced and
  guard-scanned, never part of the gather request.
