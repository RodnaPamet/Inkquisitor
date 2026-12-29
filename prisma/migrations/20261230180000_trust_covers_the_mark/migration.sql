-- Phase 13.3, step 5 (D78): the yes to "I trust the files of this project" now also lets a mark of ours be written into
-- the project's `.git`, and its words say so. A yes given before those words is no yes to that, so it is asked again; until
-- then Git is not started on the project and every file is copied. Nothing else of the link changes. Forward only: the
-- release before reads the same column, and asks again too.

UPDATE "GameProjectLink" SET "filesTrusted" = false WHERE "filesTrusted";
