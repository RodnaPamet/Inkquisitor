-- Phase 5.H-a, the owner's addendum to D36 (2026-11-27), decision D: chapters and parts are restorable. A row hidden
-- because the chapter or part above it was deleted records WHICH deletion took it, so restoring that chapter or part
-- brings back exactly what it took and nothing deleted on its own. In its own migration (an enum value must commit
-- before a statement may use it).

-- CreateEnum
CREATE TYPE "ManuscriptDeletedWith" AS ENUM ('CHAPTER', 'PART');
