-- Phase 6.2 (D39, owner decision 2026-12-04): the author's name as published.
--
--   Book.penName  the byline every export prints (the manuscript DOCX, the EPUB, the print interior, the bible's PDF
--                 and Markdown bundle). Author data: encrypted by the field-encryption extension (the manifest lists
--                 it), sanitised and bounded (120 characters) by the usecase. NULL: the export falls back to the
--                 workspace OWNER's account name. A new nullable column, so no row is rewritten; app_user's table
--                 grants already cover it.
ALTER TABLE "Book" ADD COLUMN "penName" TEXT;
