-- Phase 13.6 (D77; Q14): version control of a linked project. The author is asked once per project whether its files are
-- to be trusted; no until they say so, and until then Git is never started on it. What the tool host read is a text of
-- counts and file names (encrypted), with the moment it was read. Forward only: the release before reads none of them.

ALTER TABLE "GameProjectLink"
    ADD COLUMN "filesTrusted" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "versionControl" TEXT,
    ADD COLUMN "versionControlReadAt" TIMESTAMP(3);

ALTER TABLE "GameProjectLink" ADD CONSTRAINT "GameProjectLink_version_control_dated" CHECK (("versionControl" IS NULL) = ("versionControlReadAt" IS NULL));
