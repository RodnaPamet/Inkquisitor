-- Phase 12.9, the owner's answer of 2026-12-30: a quest whose file in a game's ink source has a name Windows keeps for a
-- device (`quests/con.ink`, `quests/lpt1.ink`; Microsoft's "Naming Files, Paths, and Namespaces") is said on the Exports
-- page, the file kept as it is. The export carries the non-failing warning WINDOWS_RESERVED_NAME and the quests, by id.
--
-- A column with a constant default, so no row is rewritten, and the release before reads every row as it did: it selects
-- neither the column nor a warning it does not know (its page shows only the warnings of its own list).

ALTER TABLE "Export" ADD COLUMN "windowsReservedQuestIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Slugs are unique in a game and lower case: 22 of Windows' names can be a slug (`WINDOWS_RESERVED_SLUGS_MAX`).
ALTER TABLE "Export" ADD CONSTRAINT "Export_windows_reserved_bounded" CHECK (cardinality("windowsReservedQuestIds") <= 22);
-- An ink source's alone, and named by the warning exactly when it holds a quest.
ALTER TABLE "Export" ADD CONSTRAINT "Export_windows_reserved_named" CHECK (
    (coalesce(cardinality("windowsReservedQuestIds"), 0) = 0 AND NOT ('WINDOWS_RESERVED_NAME' = ANY (coalesce("warnings", ARRAY[]::TEXT[]))))
    OR (cardinality("windowsReservedQuestIds") > 0 AND 'WINDOWS_RESERVED_NAME' = ANY ("warnings") AND "kind"::text = 'INK_SOURCE')
);

-- The warnings an export may carry, as `EXPORT_WARNINGS` in src/lib/export/options.ts lists them: a new one widens this in
-- the change that adds it. Every row written so far holds GLYPHS_NOT_COVERED or nothing (the only warning there was).
ALTER TABLE "Export" ADD CONSTRAINT "Export_warnings_known" CHECK ("warnings" <@ ARRAY['GLYPHS_NOT_COVERED', 'WINDOWS_RESERVED_NAME']::TEXT[]);
