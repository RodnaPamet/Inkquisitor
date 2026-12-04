-- The 5.H-b review: the owner's decisions of 2026-12-03 (the D37 addendum) and the held-out usefulness evaluation.
--
--   ProseCheckSettings.rulesOn  the OPT-IN rules an author turned on for a book (a rule whose usefulness on held-out
--                               prose was under the bar is computed, and shown only once turned on)
--   StyleSheetPart              decision A: the manuscript parts a part-scoped STYLE sheet covers. A scene in such a
--                               part is checked under that sheet; every other scene under the whole-book sheet. One
--                               part sheet a part at most (the unique key; 409 STYLE_PART_TAKEN at save).

-- ═══ Opt-in rules ══════════════════════════════════════════════════════════════════════════════════════════════════

ALTER TABLE "ProseCheckSettings" ADD COLUMN "rulesOn" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ProseCheckSettings" ADD CONSTRAINT "ProseCheckSettings_rules_on_bounded" CHECK (cardinality("rulesOn") <= 40);

-- ═══ StyleSheetPart ════════════════════════════════════════════════════════════════════════════════════════════════

CREATE TABLE "StyleSheetPart" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "styleElementId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StyleSheetPart_pkey" PRIMARY KEY ("id")
);

-- One part sheet a part (whichever sheet names it first keeps it); the read of a book's links leads with the book.
CREATE UNIQUE INDEX "StyleSheetPart_workspaceId_bookId_partId_key" ON "StyleSheetPart"("workspaceId", "bookId", "partId");
CREATE INDEX "StyleSheetPart_workspaceId_bookId_styleElementId_idx" ON "StyleSheetPart"("workspaceId", "bookId", "styleElementId");
CREATE INDEX "StyleSheetPart_bookId_styleElementId_idx" ON "StyleSheetPart"("bookId", "styleElementId");

-- The book travels in both keys: a sheet of one book never names another book's part. A deleted (soft) part keeps
-- its link, so a restore brings its sheet back; the purge's hard delete takes the link with the part, as an
-- element's deletion takes its own.
ALTER TABLE "StyleSheetPart" ADD CONSTRAINT "StyleSheetPart_bookId_styleElementId_fkey" FOREIGN KEY ("bookId", "styleElementId") REFERENCES "BibleElement"("bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StyleSheetPart" ADD CONSTRAINT "StyleSheetPart_workspaceId_bookId_partId_fkey" FOREIGN KEY ("workspaceId", "bookId", "partId") REFERENCES "ManuscriptPart"("workspaceId", "bookId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StyleSheetPart" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StyleSheetPart" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON "StyleSheetPart";
CREATE POLICY workspace_isolation ON "StyleSheetPart"
    USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
    WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
DROP POLICY IF EXISTS superuser_bypass ON "StyleSheetPart";
CREATE POLICY superuser_bypass ON "StyleSheetPart"
    USING (current_setting('role') != 'app_user');
