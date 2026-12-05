-- Phase 6.H-b (owner decision D42): an export says what its file could not do, beside a READY status, without failing.
--
-- `warnings` holds codes (`EXPORT_WARNINGS` in src/lib/export/options.ts); today one, GLYPHS_NOT_COVERED: the book
-- holds characters no embedded font draws (neither the chosen book font nor a fallback Noto face), so a reader shows
-- its own font or a box for them. `uncoveredGlyphs` is how many distinct characters (grapheme clusters) that is —
-- a count, never the characters themselves, which are the author's text.

-- AlterTable
ALTER TABLE "Export" ADD COLUMN "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
                     ADD COLUMN "uncoveredGlyphs" INTEGER;

ALTER TABLE "Export" ADD CONSTRAINT "Export_warnings_bounded" CHECK (cardinality("warnings") <= 10);
ALTER TABLE "Export" ADD CONSTRAINT "Export_uncovered_glyphs_named" CHECK (
    ("uncoveredGlyphs" IS NULL AND NOT ('GLYPHS_NOT_COVERED' = ANY (coalesce("warnings", ARRAY[]::TEXT[]))))
    OR ("uncoveredGlyphs" > 0 AND 'GLYPHS_NOT_COVERED' = ANY ("warnings"))
);
