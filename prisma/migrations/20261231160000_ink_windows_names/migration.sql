-- Phase 12.9, the owner's answer of 2026-12-30: a quest whose file in a game's ink source has a name Windows keeps for a
-- device (`quests/con.ink`, `quests/lpt1.ink`; Microsoft's "Naming Files, Paths, and Namespaces") is said on the Exports
-- page, the file kept as it is. The export carries the non-failing warning WINDOWS_RESERVED_NAME, the quests by id and, beside each, the device name its file holds.
--
-- A column with a constant default, so no row is rewritten, and the release before reads every row as it did: it selects
-- neither the column nor a warning it does not know (its page shows only the warnings of its own list).

ALTER TABLE "Export" ADD COLUMN "windowsReservedQuestIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
-- Beside each id, in the same order, the name its file holds in THIS export (`con` for `quests/con.ink`): the page names the
-- file the export holds from it, never from the quest's address as it stands later (which may have moved to another such
-- name). One of the 22 device names a slug can be, in lower case: a code of a closed list, never author text.
ALTER TABLE "Export" ADD COLUMN "windowsReservedNames" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Slugs are unique in a game and lower case: 22 of Windows' names can be a slug (`WINDOWS_RESERVED_SLUGS_MAX`).
ALTER TABLE "Export" ADD CONSTRAINT "Export_windows_reserved_bounded" CHECK (cardinality("windowsReservedQuestIds") <= 22);
-- One name an id, each of the 22 (`WINDOWS_RESERVED_NAMES` that `SLUG_PATTERN` admits, in lower case; a unit test holds them equal).
ALTER TABLE "Export" ADD CONSTRAINT "Export_windows_reserved_names" CHECK (
    coalesce(cardinality("windowsReservedNames"), 0) = coalesce(cardinality("windowsReservedQuestIds"), 0)
    AND coalesce("windowsReservedNames", ARRAY[]::TEXT[]) <@ ARRAY[
        'con', 'prn', 'aux', 'nul',
        'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
        'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'
    ]::TEXT[]
);
-- An ink source's alone, and named by the warning exactly when it holds a quest.
ALTER TABLE "Export" ADD CONSTRAINT "Export_windows_reserved_named" CHECK (
    (coalesce(cardinality("windowsReservedQuestIds"), 0) = 0 AND NOT ('WINDOWS_RESERVED_NAME' = ANY (coalesce("warnings", ARRAY[]::TEXT[]))))
    OR (cardinality("windowsReservedQuestIds") > 0 AND 'WINDOWS_RESERVED_NAME' = ANY ("warnings") AND "kind"::text = 'INK_SOURCE')
);

-- The warnings an export may carry, as `EXPORT_WARNINGS` in src/lib/export/options.ts lists them: a new one widens this in
-- the change that adds it. Every row written so far holds GLYPHS_NOT_COVERED or nothing (the only warning there was).
ALTER TABLE "Export" ADD CONSTRAINT "Export_warnings_known" CHECK ("warnings" <@ ARRAY['GLYPHS_NOT_COVERED', 'WINDOWS_RESERVED_NAME']::TEXT[]);
